import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startApp } from './helpers/app.js';
import { SUPPLIER_QUESTIONS, chooseQuestions, effectOn, proposedFindings, scoreOf, approvalOf } from '../src/core/questionnaire.js';
import { supplierGaps } from '../src/core/suppliers.js';
import { controlById } from '../src/core/kb/index.js';
import { readXlsx } from '../src/server/xlsx.js';

let app;
let admin;
before(async () => {
  app = await startApp();
  admin = app.admin;
});
after(() => app.stop());

const ok = (r) => (assert.equal(r.status, 200, JSON.stringify(r.data)), r.data);
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64');
const inDays = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

test('questions fit the supplier, certificates stand in for some, and answers give a score and findings', () => {
  for (const q of SUPPLIER_QUESTIONS) for (const c of q.controls) assert.ok(controlById.has(c), `${q.id}: ${c}`);
  const ids = (s, o) => chooseQuestions(s, o).questions.map((q) => q.id);
  assert.ok(ids({ tier: 4 }).length < ids({ tier: 3 }).length && ids({ tier: 3 }).length < ids({ tier: 1 }).length);
  assert.ok(!ids({ tier: 1, kind: 'goods', data: 'none', access: 'none' }).some((x) => x.startsWith('dat-')));
  const iso = { kind: 'iso27001', name: 'ISO', until: inDays(10) };
  assert.ok(chooseQuestions({ tier: 1, documents: [iso] }).covered.some((q) => q.id === 'org-audit' && q.proof === 'ISO'));
  assert.equal(chooseQuestions({ tier: 1, documents: [{ ...iso, until: inDays(-1) }] }).covered.length, 0);

  const a = { questions: [{ id: 'con-backup' }, { id: 'sub-change' }, { id: 'org-lead' }, { id: 'dat-ai' }].map((q) => ({ ...q, text: q.id })), answers: { 'con-backup': { a: 'yes' }, 'sub-change': { a: 'partial' }, 'dat-ai': { a: 'na' } }, review: { 'con-backup': { a: 'no' } } };
  // The reviewer's judgment replaces the answer; no answer counts as a no; "not applicable" does not count.
  const r = scoreOf(a);
  assert.deepEqual([r.answered, r.no, r.partial, r.na, r.score], [3, 1, 1, 1, 0.5 / 6]);
  assert.deepEqual(proposedFindings(a).map((f) => [f.question, f.severity]), [['con-backup', 'high'], ['org-lead', 'medium'], ['sub-change', 'low']]);
});

test('where the approval stands, and what is late', () => {
  const s = { tier: 1, status: 'active', exit_plan: 'tested', contracts: [], assessments: [], findings: [], documents: [], decisions: [] };
  const ids = (x) => supplierGaps({ ...s, ...x }).filter((g) => ['approval', 'assessment', 'finding', 'document'].includes(g.id)).map((g) => `${g.id}:${g.level}`).sort();
  assert.deepEqual(ids({}), ['approval:warn', 'assessment:warn']);
  assert.equal(approvalOf({ decisions: [{ state: 'approved', until: inDays(-1) }] }).state, 'expired');
  const good = { decisions: [{ state: 'approved', until: inDays(90) }], assessments: [{ status: 'closed', closed_at: inDays(-5) }] };
  assert.deepEqual(ids(good), []);
  assert.deepEqual(ids({ ...good, findings: [{ status: 'open', due: inDays(-1) }], documents: [{ name: 'x', until: inDays(-1) }] }), ['document:warn', 'finding:alert']);
  assert.deepEqual(ids({ ...good, assessments: [...good.assessments, { status: 'sent', due: inDays(-1) }] }), ['assessment:alert']);
  assert.equal(supplierGaps({ ...s, status: 'ended', decisions: [] }).length, 0);
});

test('from the request to the decision: file for the supplier, answers, findings, risks, approval', async () => {
  const bo = await app.person('bob');
  const mo = await app.person('moe');
  const zoe = await app.person('zoe');
  ok(await admin('PUT', `/api/admin/users/${mo.id}`, { role: 'manager' }));
  assert.equal((await bo('POST', '/api/supplier-requests', { name: 'Nimbus' })).status, 400, 'a reason is needed');
  const s = ok(await bo('POST', '/api/supplier-requests', { name: 'Nimbus', kind: 'ict', data: 'confidential', access: 'privileged', replace: 'hard', why: 'Host our application' }));
  assert.equal(s.status, 'candidate');
  assert.equal(s.approval, 'requested');
  assert.equal((await bo('PUT', `/api/suppliers/${s.id}`, { name: 'Nimbus', status: 'active' })).status, 403, 'approval cannot be skipped');
  assert.equal((await bo('POST', `/api/suppliers/${s.id}/decision`, { state: 'approved', until: inDays(30), reason: 'x' })).status, 403);
  assert.equal((await zoe('GET', `/api/suppliers/${s.id}`)).status, 404);
  assert.ok(ok(await mo('GET', '/api/notifications')).items.some((n) => n.title.includes('Nimbus')));
  ok(await mo('GET', `/api/suppliers/${s.id}`)); // no register uses it, and it waits for them

  // The questionnaire, in the language of the supplier, with one question of our own.
  const a = ok(await bo('POST', `/api/suppliers/${s.id}/assessments`, { set: 'full', lang: 'fr', due: inDays(10), extra: ['Do you like </script><b>us</b>?'], message: '<i>Hello</i>' }));
  const page = await bo('GET', `/api/supplier-assessments/${a.id}/file`);
  assert.match(page.headers.get('content-disposition'), /\.html/);
  const htmlText = page.data;
  assert.ok(htmlText.includes('lang="fr"') && !htmlText.includes('<b>us</b>') && !htmlText.includes('<i>Hello</i>'));
  assert.ok(!/SUP-\d|"tier"|https?:\/\//i.test(htmlText), 'nothing internal and no link to the outside');
  assert.equal((await zoe('GET', `/api/supplier-assessments/${a.id}`)).status, 404);

  const send = (who, x, id = a.id) => who('POST', `/api/supplier-assessments/${id}/answers`, { content: b64(x) });
  assert.equal((await send(bo, htmlText)).status, 400);
  assert.equal((await send(bo, { format: 'cypher-risk-answers', assessment: s.id, answers: {} })).status, 400, 'another questionnaire');
  const answers = Object.fromEntries(a.questions.map((q) => [q.id, { a: 'yes', c: '' }]));
  Object.assign(answers, { 'con-backup': { a: 'no', c: '=cmd()' }, 'dat-ai': { a: 'hello', c: 'x'.repeat(9000) }, __proto__x: { a: 'yes' }, 'not-asked': { a: 'yes' } });
  const read = ok(await send(bo, { format: 'cypher-risk-answers', assessment: a.id, respondent: { name: 'Sam', email: 's@nimbus.test' }, answers }));
  assert.equal(read.status, 'answered');
  assert.equal(read.respondent.name, 'Sam');
  assert.equal(read.answers['dat-ai'].a, '');
  assert.equal(read.answers['dat-ai'].c.length, 4000);
  assert.ok(!read.answers['not-asked']);

  // The same through Excel, answers in the language of the file.
  const book = await bo('GET', `/api/supplier-assessments/${a.id}/file?format=xlsx`);
  const rows = readXlsx(book.buffer);
  assert.equal(rows.find((r) => r[0] === 'con-backup')[3], 'Non');
  assert.equal(ok(await bo('POST', `/api/supplier-assessments/${a.id}/answers`, { content: book.buffer.toString('base64') })).answers['con-backup'].a, 'no');

  // A risk counting on tested backups, on a supplier that has none.
  const reg = ok(await admin('POST', '/api/registers', { name: 'IT', methodologyId: 'iso-27005' }));
  ok(await admin('PUT', `/api/registers/${reg.id}/members`, { type: 'user', id: bo.id, role: 'editor' }));
  const factors = ok(await admin('GET', `/api/registers/${reg.id}`)).methodology.components.factors;
  const top = Object.fromEntries(factors.map((f) => { const v = Math.max(...f.scale.levels.map((l) => l.value)); return [f.id, f.dimensions?.length ? Object.fromEntries(f.dimensions.map((d) => [d.id, v])) : v]; }));
  const low = Object.fromEntries(factors.map((f) => { const v = Math.min(...f.scale.levels.map((l) => l.value)); return [f.id, f.dimensions?.length ? Object.fromEntries(f.dimensions.map((d) => [d.id, v])) : v]; }));
  const risk = ok(await admin('POST', `/api/registers/${reg.id}/risks`, { title: 'Data lost', owner_id: bo.id, inherent: top, residual: low, treatment: { actions: [{ control: 'data-backup', title: 'Backups', type: 'recovery', strategy: 'impact', status: 'done' }] } }));
  ok(await bo('PUT', `/api/suppliers/${s.id}/links`, { risk_ids: [risk.id] }));

  const full = ok(await bo('GET', `/api/supplier-assessments/${a.id}`));
  const wanted = full.proposed.map((f) => ({ question: f.question, text: f.text, severity: f.severity, due: f.due }));
  assert.deepEqual(wanted.map((f) => f.question), ['con-backup', 'dat-ai']);
  const closed = ok(await bo('POST', `/api/supplier-assessments/${a.id}/close`, { findings: wanted, note: 'Fine otherwise' }));
  assert.equal(closed.findings.length, 2);
  assert.equal((await send(bo, { format: 'cypher-risk-answers', assessment: a.id, answers })).status, 409);

  const [e] = ok(await bo('GET', `/api/suppliers/${s.id}/effects`));
  assert.equal(e.risk.id, risk.id);
  assert.ok(e.worse && e.now.id !== e.then.id);
  ok(await bo('POST', `/api/suppliers/${s.id}/effects/${risk.id}`, { level: true, actions: true }));
  const moved = ok(await admin('GET', `/api/risks/${risk.id}`));
  assert.equal(moved.residual_result.band.id, e.then.id);
  assert.equal(moved.treatment.actions.length, 2);
  assert.equal((await bo('POST', `/api/suppliers/${s.id}/effects/${risk.id}`, { level: true, actions: true })).status, 400, 'only once');
  const made = ok(await bo('POST', `/api/supplier-findings/${closed.findings[1].id}/risk`, { register_id: reg.id }));
  assert.ok(ok(await bo('GET', `/api/suppliers/${s.id}`)).risks.some((r) => r.id === made.id));

  // The decision, by someone else than who asked.
  assert.equal((await mo('POST', `/api/suppliers/${s.id}/decision`, { state: 'conditional', until: inDays(200), reason: 'ok' })).status, 400, 'conditions are needed');
  assert.equal((await mo('POST', `/api/suppliers/${s.id}/decision`, { state: 'approved', until: inDays(4000), reason: 'ok' })).status, 400);
  const done = ok(await mo('POST', `/api/suppliers/${s.id}/decision`, { state: 'conditional', until: inDays(200), reason: 'Needed', conditions: [{ text: 'Test the backups', due: inDays(20) }] }));
  assert.equal(done.status, 'active');
  assert.equal(done.approval, 'conditional');
  assert.equal(done.findings.length, 3);
  assert.ok(ok(await bo('GET', '/api/notifications')).items.some((n) => n.title.includes('moe approved')));
  ok(await mo('POST', `/api/suppliers/${s.id}/request`, {}));
  assert.equal((await mo('POST', `/api/suppliers/${s.id}/decision`, { state: 'approved', until: inDays(30), reason: 'x' })).status, 403, 'four eyes');

  // Findings: who is in charge of one sees the supplier, reports progress, and cannot close it.
  const f = done.findings[0];
  ok(await admin('PUT', `/api/supplier-findings/${f.id}`, { owner_id: zoe.id }));
  assert.equal(ok(await zoe('PUT', `/api/supplier-findings/${f.id}`, { status: 'doing', text: 'changed' })).text, f.text);
  assert.equal((await zoe('PUT', `/api/supplier-findings/${f.id}`, { status: 'done' })).status, 403);
  assert.equal((await zoe('PUT', `/api/supplier-findings/${done.findings[1].id}`, { status: 'doing' })).status, 403);
  assert.equal((await mo('PUT', `/api/supplier-findings/${f.id}`, { status: 'accepted' })).status, 400);
  assert.equal(ok(await mo('PUT', `/api/supplier-findings/${f.id}`, { status: 'done' })).closed_by, 'moe');

  // A certificate with its file; the backup brings everything back.
  const d = ok(await bo('POST', `/api/suppliers/${s.id}/documents`, { kind: 'iso27001', name: 'ISO', until: inDays(100), filename: 'ré"su\n.pdf', content: b64('hello') }));
  assert.equal((await bo('GET', `/api/suppliers/${s.id}/documents/${d.id}`)).data, 'hello');
  assert.equal((await zoe('POST', `/api/suppliers/${s.id}/documents`, { name: 'x' })).status, 403);
  const strip = (x) => ({ d: x.decisions, r: x.request, docs: x.documents, a: x.assessments.map(({ updated_at, ...y }) => y), f: x.findings.map(({ updated_at, ...y }) => y) });
  const was = strip(ok(await admin('GET', `/api/suppliers/${s.id}`)));
  const backup = ok(await admin('GET', '/api/backup'));
  ok(await admin('DELETE', `/api/suppliers/${s.id}`));
  const back = await admin('POST', '/api/restore', backup);
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.deepEqual(strip(ok(await admin('GET', `/api/suppliers/${s.id}`))), was);
});
