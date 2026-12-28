// Following risks up: compliance, evidence, checks, indicators, reminders, frozen versions, reasons, workshops,
// texts in two languages, documents, a newer version of the method, and all of it in a backup.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startApp } from './helpers/app.js';
import { compareRegisters, methodUpdate, reasonNeeded } from '../src/core/compare.js';
import { indicatorState, levelOfValue } from '../src/core/indicators.js';
import { followLinks, linkFields, linkGroups, tidyLinks } from '../src/core/links.js';
import { Simulation, actionKey } from '../src/core/simulate.js';
import { summarizeVotes, voteItems } from '../src/core/workshop.js';
import { validateMethodology } from '../src/core/validate.js';
import { docxFromHtml } from '../src/server/docx.js';
import { workbook } from '../src/server/xlsxwrite.js';
import { readXlsx, unzip } from '../src/server/xlsx.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const load = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'methodologies', `${id}.json`), 'utf8'));
const day = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
let app;
let reg;
let risks;
let ed;
let vi;
before(async () => {
  app = await startApp();
  reg = (await app.admin('POST', '/api/registers/demo', { company: 'saas' })).data;
  [ed, vi] = [await app.person('edith'), await app.person('victor')];
  for (const [p, role] of [[ed, 'editor'], [vi, 'viewer']]) assert.equal((await app.admin('PUT', `/api/registers/${reg.id}/members`, { type: 'user', id: p.id, role })).status, 200);
  risks = (await app.admin('GET', `/api/registers/${reg.id}`)).data.risks;
});
after(() => app.stop());
const at = (p) => `/api/registers/${reg.id}${p}`;
const files = (buf) => new Map([...unzip(buf)].map(([k, v]) => [k, v.toString('utf8')]));

test('compliance: states come from the actions and tests, answers are kept, exclusions need a reason', async () => {
  const c = (await vi('GET', at('/compliance'))).data;
  assert.deepEqual(c.frameworks.map((f) => f.id), ['nist-csf-2', 'iso-27001']);
  const iso = c.frameworks[1];
  const items = iso.groups.flatMap((g) => g.items);
  assert.equal(items.length, 93);
  const done = items.find((i) => i.state === 'partial' || i.state === 'implemented');
  assert.ok(done && done.refs.length && done.why, 'an item is in place through the risks its controls treat');
  const item = items.find((i) => i.state === 'none').id;
  const put = (who, body) => who('PUT', at('/compliance/items'), { framework: 'iso-27001', items: [item], ...body });
  assert.equal((await put(vi, { applicable: false, justification: 'x' })).status, 403);
  assert.equal((await put(ed, { applicable: false })).status, 400, 'an exclusion needs its reason');
  assert.equal((await put(ed, { applicable: false, justification: 'No software is developed here' })).status, 200);
  assert.equal((await ed('PUT', at('/compliance/items'), { framework: 'cis-8', items: ['CIS 1'] })).status, 400, 'not followed');
  // A failed test of a control shows in every framework.
  const control = done.byControl.find((x) => x.state !== 'none').id;
  assert.equal((await ed('PUT', at(`/compliance/controls/${control}`), { result: 'ineffective', note: 'Two servers missed', at: day(1) })).status, 400);
  assert.equal((await ed('PUT', at(`/compliance/controls/${control}`), { result: 'ineffective', note: 'Two servers missed' })).status, 200);
  const next = (await vi('GET', at('/compliance'))).data.frameworks;
  const find = (id) => next[1].groups.flatMap((g) => g.items).find((i) => i.id === id);
  assert.deepEqual([find(item).state, find(item).justification, find(done.id).state], ['na', 'No software is developed here', 'failed']);
  const soa = await vi('GET', at('/compliance/export?framework=iso-27001&lang=fr'));
  assert.equal(soa.status, 200);
  const rows = JSON.stringify(readXlsx(soa.buffer));
  assert.match(rows, /No software is developed here/);
  assert.match(rows, /Non/);
});

let evidenceId;
test('evidence: attached by those who may edit, downloaded as it was, and refused once altered', async () => {
  const body = { kind: 'risk', ref: risks[0].id, name: 'rapport été.pdf', content: Buffer.from('%PDF-1.7 proof').toString('base64'), note: 'June' };
  assert.equal((await vi('POST', at('/evidence'), body)).status, 403);
  const e = await ed('POST', at('/evidence'), body);
  assert.equal(e.status, 200, JSON.stringify(e.data));
  evidenceId = e.data.id;
  assert.equal((await ed('POST', at('/evidence'), { ...body, ref: 'nope' })).status, 404);
  assert.equal((await ed('POST', at('/evidence'), { ...body, kind: 'other' })).status, 400);
  assert.equal((await ed('POST', at('/evidence'), { ...body, content: '' })).status, 400);
  const got = await vi('GET', `/api/evidence/${e.data.id}`);
  assert.equal(got.buffer.toString(), '%PDF-1.7 proof');
  assert.match(got.headers.get('content-disposition'), /^attachment; filename="[\x20-\x7e]+"/);
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  const other = await app.person('stranger');
  assert.equal((await other('GET', `/api/evidence/${e.data.id}`)).status, 404, 'nobody outside the register');
  assert.equal((await vi('DELETE', `/api/evidence/${e.data.id}`)).status, 403);
  const bad = (await ed('POST', at('/evidence'), { ...body, name: 'b.txt', content: Buffer.from('to be altered').toString('base64') })).data;
  const all = fs.readdirSync(path.join(app.dataDir, 'evidence'), { recursive: true }).map((f) => path.join(app.dataDir, 'evidence', f)).filter((f) => fs.statSync(f).isFile());
  const file = all.find((f) => fs.readFileSync(f, 'utf8') === 'to be altered');
  assert.ok(file);
  fs.chmodSync(file, 0o600);
  fs.writeFileSync(file, 'altered later!');
  assert.equal((await vi('GET', `/api/evidence/${bad.id}`)).status, 409);
  assert.equal((await ed('DELETE', `/api/evidence/${bad.id}`)).status, 200);
});

test('a finished action is checked by someone else, or sent back', async () => {
  const r = risks.find((x) => x.status === 'monitoring');
  const a = r.treatment.actions[0];
  const url = `/api/risks/${r.id}/actions/${a.id}/check`;
  assert.equal((await app.admin('PUT', url, { ok: true })).status, 403, 'not by its owner');
  assert.equal((await ed('PUT', url, { ok: false })).status, 400, 'what is missing must be said');
  const back = await ed('PUT', url, { ok: false, note: 'One site is missing' });
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.equal(back.data.treatment.actions[0].status, 'in progress');
  assert.equal((await ed('PUT', url, { ok: true })).status, 409);
  const b = r.treatment.actions[1];
  const ok = (await ed('PUT', `/api/risks/${r.id}/actions/${b.id}/check`, { ok: true })).data.treatment.actions[1];
  assert.deepEqual([ok.status, ok.check.ok, ok.check.name], ['done', true, 'edith']);
  // Saving the risk cannot write a check of one's own.
  const cur = (await app.admin('GET', `/api/risks/${r.id}`)).data;
  const forged = cur.treatment.actions.map((x) => ({ ...x, check: { ok: true, name: 'Nobody', at: 'x' } }));
  const saved = (await app.admin('PUT', `/api/risks/${r.id}`, { version: cur.version, treatment: { ...cur.treatment, actions: forged } })).data;
  assert.ok(saved.treatment.actions.every((x) => x.check?.name !== 'Nobody'));
});

test('indicators: thresholds, values, alerts and who may enter them', async () => {
  assert.equal(levelOfValue({ direction: 'up', warn: 3, alert: 5 }, 4), 'warn');
  assert.equal(levelOfValue({ direction: 'down', warn: 95, alert: 90 }, 90), 'alert');
  assert.deepEqual(indicatorState({ every: 30, values: [{ day: '2026-01-01', value: 1 }], warn: 3, alert: 5, direction: 'up' }, '2026-03-01'), { state: 'ok', last: { day: '2026-01-01', value: 1 }, late: true });
  const body = { name: 'Failed logins', direction: 'up', warn: 10, alert: 20, every: 7, owner_id: vi.id };
  assert.equal((await ed('POST', at('/indicators'), { ...body, alert: 5 })).status, 400);
  const ind = (await ed('POST', at('/indicators'), body)).data;
  const add = (who, value, d) => who('POST', `/api/indicators/${ind.id}/values`, { value, day: d });
  assert.equal((await add(vi, 8, day(-2))).data.state, 'ok', 'the person in charge may enter values, whatever their role');
  assert.equal((await add(vi, 25, day(-1))).data.state, 'alert');
  assert.equal((await add(vi, 'x')).status, 400);
  assert.equal((await add(vi, 3, day(3))).status, 400);
  const notes = (await vi('GET', '/api/notifications')).data;
  assert.match(JSON.stringify(notes), /Failed logins/);
  assert.equal((await vi('PUT', `/api/indicators/${ind.id}`, { name: 'x' })).status, 403);
  assert.equal((await vi('DELETE', `/api/indicators/${ind.id}/values/${day(-1)}`)).status, 200);
});

test('reminders: one message a person, not repeated the same day', async () => {
  const first = (await app.admin('POST', '/api/settings/reminders/run')).data.people;
  assert.ok(first >= 1);
  assert.equal((await app.admin('POST', '/api/settings/reminders/run')).data.people, 0);
  assert.match(JSON.stringify((await app.admin('GET', '/api/notifications', undefined, { 'x-cypher-risk-lang': 'fr' })).data), /retard/);
  assert.equal((await ed('GET', '/api/settings/reminders')).status, 403);
});

test('versions, comparison and the reason of a change', async () => {
  assert.equal((await vi('POST', at('/versions'), { name: 'June' })).status, 403);
  const v = (await ed('POST', at('/versions'), { name: 'June', note: 'Committee' })).data;
  assert.equal((await ed('PUT', at(''), { reasons: 'require' })).status, 200);
  const r = (await ed('GET', `/api/risks/${risks[0].id}`)).data;
  const factor = reg.methodology.components.factors.find((f) => !f.dimensions?.length && f.scale.levels && f.inScore !== false);
  const low = { ...r.residual };
  for (const f of reg.methodology.components.factors) if (f.scale.levels && !f.dimensions?.length) low[f.id] = f.scale.levels.at(-1).value;
  assert.ok(factor);
  const change = { version: r.version, inherent: low, residual: low, status: 'open' };
  assert.equal((await ed('PUT', `/api/risks/${r.id}`, change)).status, 400, 'the reason is asked for');
  assert.equal((await ed('PUT', `/api/risks/${r.id}`, { ...change, reason: 'New attack seen in our sector' })).status, 200);
  assert.match(JSON.stringify((await vi('GET', at('/activity'))).data), /New attack seen in our sector/);
  const c = (await vi('GET', `/api/versions/${v.id}/compare`)).data;
  const row = c.rows.find((x) => x.id === r.id);
  assert.ok(row && row.kinds.length, JSON.stringify(c.counts));
  assert.equal(c.before.risks, c.after.risks);
  const exported = await vi('GET', `/api/versions/${v.id}/export`);
  assert.match(exported.headers.get('x-content-sha256'), /^[0-9a-f]{64}$/);
  const old = await vi('GET', at(`/report?version=${v.id}`));
  assert.equal(old.status, 200);
  assert.match(old.data, /June/);
  assert.equal((await ed('DELETE', `/api/versions/${v.id}`)).status, 403);
  await ed('PUT', at(''), { reasons: 'ask' });
  const same = { methodology: reg.methodology, risks };
  assert.equal(compareRegisters(same, same).rows.length, 0);
  assert.equal(reasonNeeded(null, risks[0]), false);
});

test('workshop: votes stay secret until they are shown', async () => {
  const voter = await app.person('wanda');
  await app.admin('PUT', `/api/registers/${reg.id}/members`, { type: 'user', id: voter.id, role: 'contributor' });
  assert.equal((await voter('POST', at('/workshop'), { risk_id: risks[0].id })).status, 403);
  assert.equal((await ed('POST', at('/workshop'), { risk_id: risks[0].id })).status, 200);
  assert.equal((await app.admin('POST', at('/workshop'), { risk_id: risks[0].id })).status, 409);
  const items = voteItems(reg.methodology);
  const pick = (n) => Object.fromEntries(items.map((i) => [i.key, i.levels.at(n).value]));
  assert.equal((await vi('POST', at('/workshop/vote'), { risk_id: risks[0].id, values: pick(0) })).status, 403);
  await voter('POST', at('/workshop/vote'), { risk_id: risks[0].id, values: pick(0) });
  await ed('POST', at('/workshop/vote'), { risk_id: risks[0].id, values: pick(-1) });
  const hidden = (await ed('GET', at('/workshop'))).data.session;
  assert.deepEqual([hidden.shown, hidden.votes, hidden.people.filter((p) => p.voted).length], [false, [], 2]);
  assert.equal((await voter('PUT', at('/workshop'), { shown: true })).status, 403);
  const shown = (await ed('PUT', at('/workshop'), { shown: true })).data.session;
  assert.equal(shown.votes.length, 2);
  assert.equal(summarizeVotes(items, shown.votes.map((v) => v.values)).get(items[0].key).apart, true);
  assert.equal((await voter('POST', at('/workshop/vote'), { risk_id: risks[0].id, values: pick(1) })).status, 409);
  const moved = (await ed('PUT', at('/workshop'), { risk_id: risks[1].id })).data.session;
  assert.deepEqual([moved.shown, moved.people.every((p) => !p.voted)], [false, true]);
  assert.equal((await ed('DELETE', at('/workshop'))).status, 200);
  assert.equal((await ed('GET', at('/workshop'))).data.session, null);
});

test('a risk written in two languages is read, listed and reported in each', async () => {
  const r = (await ed('GET', `/api/risks/${risks[2].id}`)).data;
  const field = reg.methodology.components.fields.find((f) => ['text', 'textarea'].includes(f.type) && r.data[f.id]).id;
  const put = await ed('PUT', `/api/risks/${r.id}/translations`, { translations: { fr: { title: 'Chaîne compromise', data: { [field]: 'Texte français', nope: 'x' } }, xx: { title: 'no' } } });
  assert.equal(put.status, 200, JSON.stringify(put.data));
  assert.deepEqual(Object.keys(put.data.translations), ['fr']);
  assert.equal(put.data.translations.fr.data.nope, undefined);
  assert.equal((await vi('PUT', `/api/risks/${r.id}/translations`, { translations: {} })).status, 403);
  assert.match((await vi('GET', at('/report?lang=fr'))).data, /Chaîne compromise/);
  const en = (await vi('GET', at('/report?lang=en'))).data;
  assert.ok(!en.includes('Chaîne compromise') && en.includes(r.title.slice(0, 20)));
  const p = (await ed('GET', '/api/portfolio', undefined, { 'x-cypher-risk-lang': 'fr' })).data;
  assert.ok(p.registers[0].risks.some((x) => x.title === 'Chaîne compromise'));
});

test('documents: Word, Excel and web, with their annexes; nothing typed becomes a formula or a tag', async () => {
  const evil = '=HYPERLINK("http://x")<script>alert(1)</script>';
  await ed('POST', at('/risks'), { title: evil });
  const word = await vi('GET', at('/report?format=docx&lang=en'));
  assert.equal(word.status, 200);
  const parts = files(word.buffer);
  assert.ok(parts.has('word/document.xml') && parts.has('[Content_Types].xml'));
  assert.match(parts.get('word/document.xml'), /Statement of Applicability/);
  assert.ok(!parts.get('word/document.xml').includes('<script>'));
  const book = await vi('GET', at('/report?format=xlsx&lang=fr'));
  const sheets = files(book.buffer);
  assert.ok([...sheets.keys()].filter((k) => /worksheets\/sheet\d+\.xml$/.test(k)).length >= 4);
  assert.ok([...sheets.values()].every((x) => !/<f>/.test(x)), 'no formula');
  assert.equal((await vi('GET', at('/export?format=xlsx'))).status, 200);
  assert.ok(unzip(docxFromHtml('<h1>A &amp; B</h1><table><tr><th>x</th></tr><tr><td>1</td></tr></table>', { title: 'T' })).size >= 5);
  assert.ok(unzip(workbook([{ name: 'A/B:C?', columns: [{ label: 'x' }], rows: [['1']] }])).size >= 5);
});

test('a register moves to a newer version of its method, and is frozen first', async () => {
  const m = load('iso-27005');
  const mine = (await app.admin('POST', '/api/methodologies', { ...m, name: 'Ours', version: '1.0.0' })).data;
  const r = (await app.admin('POST', '/api/registers', { name: 'M', methodologyId: mine.id })).data;
  const [gone, kept] = m.components.fields.filter((f) => f.type.startsWith('text') && !f.required);
  const risk = (await app.admin('POST', `/api/registers/${r.id}/risks`, { title: 'A', data: { [gone.id]: 'old', [kept.id]: 'stays' } })).data;
  const url = `/api/registers/${r.id}/methodology-update`;
  assert.equal((await app.admin('GET', url)).data.update, null);
  assert.equal((await app.admin('POST', url)).status, 409);
  const next = structuredClone(mine);
  next.version = '1.1.0';
  next.components.fields = next.components.fields.filter((f) => f.id !== gone.id).concat({ id: 'region', label: 'Region', type: 'text' });
  assert.equal((await app.admin('PUT', `/api/methodologies/${mine.id}`, next)).status, 200);
  const u = (await app.admin('GET', url)).data.update;
  assert.deepEqual([u.version, u.parts.fields.added, u.parts.fields.removed, u.scoring], ['1.1.0', ['Region'], [gone.label], false]);
  assert.equal((await app.admin('POST', url)).status, 200);
  const now = (await app.admin('GET', `/api/risks/${risk.id}`)).data;
  assert.equal(now.data[gone.id], undefined);
  assert.equal(now.data[kept.id], 'stays');
  assert.equal((await app.admin('GET', `/api/registers/${r.id}/versions`)).data.versions.length, 1);
  assert.equal(methodUpdate(next, mine), null, 'never back to an older one');
});

test('the organization’s own library packs are used, and a broken one is explained', async () => {
  const other = await startApp((dir) => {
    fs.mkdirSync(path.join(dir, 'libraries'));
    const doc = fs.readFileSync(path.join(ROOT, 'docs', 'libraries.md'), 'utf8').match(/```json\n([\s\S]*?)```/)[1];
    fs.writeFileSync(path.join(dir, 'libraries', 'acme.json'), doc);
    fs.writeFileSync(path.join(dir, 'libraries', 'broken.json'), '{"format":"cypher-risk-library/1","id":"x1"}');
  });
  try {
    const s = (await other.admin('GET', '/api/system')).data.libraries;
    assert.equal(s.packs.filter((p) => p.own).map((p) => p.name).join(), 'ACME security policy');
    assert.deepEqual(s.problems.map((p) => p.file), ['broken.json']);
    const r = (await other.admin('POST', '/api/registers', { name: 'A', methodologyId: 'iso-27005' })).data;
    assert.equal((await other.admin('PUT', `/api/registers/${r.id}/compliance/frameworks`, { ids: ['acme-policy'] })).status, 200);
    assert.equal((await other.admin('GET', `/api/registers/${r.id}/compliance`)).data.frameworks[0].groups[0].items[0].id, 'A-1');
  } finally {
    await other.stop();
  }
});

test('linked fields are asked once', () => {
  const m = load('bowtie');
  m.components.fields.push({ id: 'feared_event', label: 'Feared event', type: 'text' }, { id: 'cause', label: 'Cause', type: 'text' }, { id: 'threat', label: 'Threat', type: 'text' });
  for (const g of linkGroups(m)) assert.ok(g.fields.length > 1);
  const ids = [m.components.fields[0].id, 'feared_event'];
  const linked = linkFields(m, ids);
  assert.equal(linked.components.fields.find((f) => f.id === 'feared_event').same, ids[0]);
  assert.equal(validateMethodology(linked).errors.length, 0);
  assert.deepEqual(followLinks(linked, { [ids[0]]: 'Fire' }), { [ids[0]]: 'Fire', feared_event: 'Fire' });
  linked.components.fields.shift();
  assert.ok(validateMethodology(linked).errors.length);
  assert.equal(validateMethodology(tidyLinks(linked)).errors.length, 0);
});

test('simulation: more actions lower the risk, and the best choice fits the budget', () => {
  const list = structuredClone(risks);
  for (const r of list) (r.treatment?.actions ?? []).forEach((a, i) => (a.cost = 1000 * (i + 1)));
  const sim = new Simulation(reg.methodology, list);
  const every = new Set(sim.rows.flatMap((x) => x.actions.map((a) => actionKey(x.r, a))));
  const [none, all] = [sim.run(new Set()), sim.run(every)];
  assert.ok(all.weight[1] < none.weight[1]);
  const done = new Set(sim.rows.flatMap((x) => x.actions.filter((a) => a.status === 'done').map((a) => actionKey(x.r, a))));
  const best = sim.best(5000, done);
  const chosen = sim.run(best.selected ?? best);
  assert.ok(chosen.cost <= 5000 && chosen.weight[1] < sim.run(done).weight[1]);
});

test('a backup carries compliance, indicators, versions and texts, and can be restored over the same register', async () => {
  const before = (await app.admin('GET', at('/compliance'))).data.frameworks.map((f) => f.counts);
  const backup = (await app.admin('GET', '/api/backup')).data;
  assert.equal((await app.admin('DELETE', `/api/registers/${reg.id}`)).status, 200);
  const r = await app.admin('POST', '/api/restore', backup);
  assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500));
  assert.deepEqual((await app.admin('GET', at('/compliance'))).data.frameworks.map((f) => f.counts), before);
  assert.equal((await app.admin('GET', at('/versions'))).data.versions.length, 1);
  assert.equal((await app.admin('GET', at('/indicators'))).data.length, 3);
  assert.match((await app.admin('GET', at('/report?lang=fr'))).data, /Chaîne compromise/);
});
