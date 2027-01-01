// The life of a supplier after its approval: incidents, service levels, reassessment, subcontractors, leaving.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startApp } from './helpers/app.js';
import { supplierGaps } from '../src/core/suppliers.js';
import { companyKey, exitSteps, hiddenDependencies, levelState, noticeDays, reassessReasons, sharedAmong } from '../src/core/supplierlife.js';

const inDays = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const at = (n) => new Date(Date.now() + n * 86400_000).toISOString();
let app;
let admin;
before(async () => {
  app = await startApp();
  admin = app.admin;
});
after(() => app.stop());
const ok = (r) => (assert.equal(r.status, 200, JSON.stringify(r.data)), r.data);

test('what calls for a new assessment, and what makes it go away', () => {
  const s = { status: 'active', tier: 2, decisions: [{ state: 'approved', at: at(-30), tier: 2, until: inDays(300) }], reviews: [], assessments: [], findings: [], contracts: [], documents: [], incidents: [], levels: [], subcontractors: [], exploited: [] };
  const keys = (x) => reassessReasons({ ...s, ...x }).map((r) => r.key.split(':')[0]);
  assert.deepEqual(keys({}), []);
  const incident = { id: 'i', title: 'Down', severity: 'medium', status: 'closed', date: inDays(-3), at: at(-3) };
  assert.deepEqual(keys({ incidents: [incident] }), ['incident']);
  assert.deepEqual(keys({ tier: 3, decisions: [{ ...s.decisions[0], tier: 3 }], incidents: [incident] }), [], 'a medium incident at a moderate supplier does not');
  assert.deepEqual(keys({ incidents: [{ ...incident, at: at(-40) }] }), [], 'known when it was approved');
  assert.deepEqual(keys({ incidents: [incident], reviews: [{ at: at(-1), tier: 2 }] }), [], 'reviewed since');
  assert.deepEqual(keys({ tier: 1 }), ['tier']);
  assert.deepEqual(keys({ documents: [{ id: 'd', name: 'ISO', until: inDays(-2) }] }), ['document']);
  assert.deepEqual(keys({ subcontractors: [{ id: 'x', name: 'Sub', key: true, at: at(-1) }, { id: 'y', name: 'Other', key: false, at: at(-1) }] }), ['sub']);
  assert.deepEqual(keys({ exploited: [{ id: 'CVE-1', at: at(-1) }] }), ['vuln']);
  const level = (...v) => ({ id: 'l', name: 'Uptime', direction: 'min', target: 99.9, values: v.map((value, i) => ({ day: inDays(i - 5), value, at: at(-1) })) });
  assert.deepEqual([levelState(level()), levelState(level(99.95)), levelState(level(99.95, 98)), levelState(level(97, 98))], ['none', 'met', 'missed', 'again']);
  assert.equal(levelState({ ...level(5), direction: 'max', target: 4 }), 'missed');
  assert.deepEqual(keys({ levels: [level(97, 98)] }), ['level']);
  assert.deepEqual(keys({ decisions: [] }), []);
  assert.ok(supplierGaps({ ...s, incidents: [incident] }).some((g) => g.id === 'reassess' && g.level === 'alert'));
  assert.equal(noticeDays({ date: '2026-03-01', told: '2026-03-04' }), 3);
});

test('companies and countries behind several suppliers, whatever the spelling', () => {
  assert.equal(companyKey('Nimbus Cloud, Inc.'), companyKey('NIMBUS CLOUD S.A.'));
  assert.equal(companyKey('Société Générale'), 'societe generale');
  assert.equal(companyKey('Co'), 'co');
  const s = (id, x) => ({ id, ref: id, name: id, status: 'active', tier: 3, contracts: [], subcontractors: [], services: [], risks: [], ...x });
  const list = [
    s('Alpha', { tier: 1, subcontractors: [{ name: 'Nimbus Inc', service: 'hosting', country: 'Ireland' }], services: [{ id: 1, name: 'Shop', top: true }], risks: ['r1'] }),
    s('Beta', { subcontractors: [{ name: 'nimbus', service: 'backup' }], services: [{ id: 1, name: 'Shop', top: true }, { id: 2, name: 'Pay' }], risks: ['r1', 'r2'] }),
    s('Nimbus Ltd', { country: 'IRELAND' }),
    s('Gone', { status: 'ended', subcontractors: [{ name: 'Nimbus' }] }),
  ];
  const [company, country, ...rest] = sharedAmong(list);
  assert.equal(rest.length, 0);
  assert.deepEqual([company.kind, company.suppliers.map((x) => x.id), company.services, company.top, company.risks, company.critical], ['company', ['Alpha', 'Beta', 'Nimbus Ltd'], ['Shop', 'Pay'], 1, 2, 1]);
  assert.deepEqual([country.kind, country.suppliers.length], ['country', 2]);
  assert.equal(hiddenDependencies([company, country]).length, 1);
  assert.ok(!exitSteps({ data: 'none', access: 'none' }, inDays(100)).some((x) => ['copy', 'erase', 'access'].includes(x.id)));
  assert.ok(exitSteps({}, inDays(10)).every((x) => x.due >= inDays(0)));
});

test('incidents, service levels, subcontractors and leaving, through the server and a backup', async () => {
  const zoe = await app.person('zoe');
  const moe = await app.person('moe');
  const made = ok(await admin('POST', '/api/suppliers', { name: 'Alpha', critical: true, exit_plan: 'draft', data: 'confidential', access: 'limited', owner_id: moe.id }));
  const url = `/api/suppliers/${made.id}`;
  const get = async (who = admin) => ok(await who('GET', url));
  ok(await admin('POST', `${url}/reviewed`, { note: 'Fine' }));

  // A serious incident: people are told, the finding hits the controls it puts in doubt, and a new look is due.
  assert.equal((await admin('POST', `${url}/incidents`, { title: 'x', date: inDays(2) })).status, 400);
  assert.equal((await admin('POST', `${url}/incidents`, { title: 'x', date: inDays(-2), told: inDays(-4) })).status, 400);
  const i = ok(await admin('POST', `${url}/incidents`, { title: 'Two-day outage', kind: 'outage', severity: 'high', date: inDays(-2), told: inDays(-1), fix: 'Show a tested recovery plan' }));
  let s = await get();
  assert.ok(s.findings[0].controls.length && s.incidents[0].finding === s.findings[0].id);
  assert.deepEqual(s.reassess.map((r) => r.key), [`incident:${i.id}`]);
  assert.ok(JSON.stringify(ok(await moe('GET', '/api/notifications'))).includes('Two-day outage'));
  assert.equal((await zoe('POST', `${url}/incidents`, { title: 'x' })).status, 404);
  ok(await moe('PUT', `${url}/incidents/${i.id}`, { status: 'closed' }));
  s = await get();
  assert.equal(s.incidents[0].end, inDays(0));
  assert.equal(s.reassess.length, 1, 'resolving it is not a review');
  await new Promise((r) => setTimeout(r, 5));
  ok(await admin('POST', `${url}/reviewed`, { note: 'Looked at the outage' }));
  assert.equal((await get()).reassess.length, 0);

  const l = ok(await admin('POST', `${url}/levels`, { name: 'Availability', unit: '%', direction: 'min', target: '99.9' }));
  assert.equal((await admin('POST', `${url}/levels/${l.id}/values`, { value: 'abc' })).status, 400);
  for (const [n, value] of [[-40, 99], [-10, 98], [-10, 97]]) ok(await admin('POST', `${url}/levels/${l.id}/values`, { day: inDays(n), value }));
  s = await get();
  assert.deepEqual(s.levels[0].values.map((v) => v.value), [99, 97], 'one value a day');
  assert.equal(s.reassess[0].key, `level:${l.id}`);

  // Another supplier relies on the same company.
  ok(await admin('POST', `${url}/subcontractors`, { name: 'Nimbus Inc.', service: 'hosting', key: true }));
  const other = ok(await admin('POST', '/api/suppliers', { name: 'Beta' }));
  ok(await admin('POST', `/api/suppliers/${other.id}/subcontractors`, { name: 'NIMBUS' }));
  assert.deepEqual(ok(await admin('GET', '/api/suppliers/shared'))[0].suppliers.map((x) => x.name), ['Alpha', 'Beta']);
  assert.equal(ok(await moe('GET', '/api/suppliers/shared')).length, 0, 'only among the suppliers someone sees');

  // Leaving: a checklist, a step for someone else, and no end before the steps are settled.
  assert.equal(ok(await admin('POST', `${url}/exit-tests`, { result: 'ok' })).exit_plan, 'tested');
  assert.equal(ok(await admin('POST', `${url}/exit-tests`, { result: 'failed' })).exit_plan, 'draft');
  assert.equal((await admin('POST', `${url}/exit`, {})).status, 400);
  s = ok(await admin('POST', `${url}/exit`, { date: inDays(60) }));
  assert.equal(s.status, 'exiting');
  assert.ok(s.exit_tasks.length >= 8);
  const step = s.exit_tasks[0];
  assert.equal((await zoe('GET', url)).status, 404);
  ok(await admin('PUT', `${url}/exit-steps/${step.id}`, { owner_id: zoe.id }));
  assert.equal((await zoe('PUT', `${url}/exit-steps/${s.exit_tasks[1].id}`, { status: 'done' })).status, 403);
  const done = ok(await zoe('PUT', `${url}/exit-steps/${step.id}`, { status: 'done', text: 'Changed', note: 'Sent' }));
  assert.deepEqual([done.status, done.text, done.done_by !== ''], ['done', step.text, true]);
  assert.equal((await admin('PUT', url, { status: 'ended' })).status, 409);

  // Everything comes back from a backup.
  const parts = (x) => Object.fromEntries(['incidents', 'levels', 'subcontractors', 'exit_tasks', 'exit_tests', 'exit_date', 'reviews'].map((k) => [k, x[k]]));
  const before = parts(await get());
  const doc = ok(await admin('GET', '/api/backup'));
  ok(await admin('DELETE', url));
  ok(await admin('POST', '/api/restore', doc));
  assert.deepEqual(parts(await get()), before);

  for (const x of s.exit_tasks.slice(1)) ok(await admin('PUT', `${url}/exit-steps/${x.id}`, { status: 'na' }));
  assert.equal(ok(await admin('PUT', url, { status: 'ended' })).status, 'ended');
});

test('reminders, reports and frozen versions follow the life of a supplier', async () => {
  // Only the person in charge hears that a supplier has to be assessed again, once.
  const ann = await app.person('ann');
  const g = ok(await admin('POST', '/api/suppliers', { name: 'Gamma', owner_id: ann.id, critical: true, exit_plan: 'tested', review_date: inDays(300) }));
  ok(await admin('POST', `/api/suppliers/${g.id}/reviewed`, { note: 'x' }));
  await new Promise((r) => setTimeout(r, 5));
  ok(await admin('POST', `/api/suppliers/${g.id}/incidents`, { title: 'Late again', severity: 'medium' }));
  const heard = async () => JSON.stringify(ok(await ann('GET', '/api/notifications'))).split('Gamma: assess this supplier again').length - 1;
  assert.equal(await heard(), 0);
  ok(await admin('POST', '/api/settings/reminders/run'));
  const once = await heard();
  assert.ok(once > 0);
  ok(await admin('POST', '/api/settings/reminders/run'));
  assert.equal(await heard(), once);
  const reg = ok(await admin('POST', '/api/registers/demo', { company: 'shop' }));
  const p = ok(await admin('GET', '/api/portfolio'));
  const { metricRows, incidentRows, sharedRows } = await import('../src/core/portfolio.js');
  assert.equal(metricRows('reassess', [], { suppliers: p.suppliers }).length >= 1, true);
  assert.ok(incidentRows(p.suppliers).some(({ x }) => x.severity === 'high'));
  assert.ok(sharedRows(p.suppliers).some((g) => g.suppliers.length > 1));
  const page = async (q = '') => {
    const r = await admin('GET', `/api/registers/${reg.id}/report?format=html&lang=en${q}`);
    return r.buffer?.toString('utf8') ?? String(r.data);
  };
  const html = await page();
  assert.ok(html.includes('Shop unreachable for five hours') && html.includes('What these suppliers have in common') && html.includes('Example Data Centres Ltd stands behind'));
  const s = p.suppliers.find((x) => x.reassess.length);
  ok(await admin('POST', `/api/suppliers/${s.id}/exit`, { date: inDays(3) }));
  assert.ok((await page()).includes('Suppliers being replaced'));
  // A frozen version keeps what was known that day.
  const v = ok(await admin('POST', `/api/registers/${reg.id}/versions`, { name: 'Before' }));
  for (const i of ok(await admin('GET', `/api/suppliers/${s.id}`)).incidents) ok(await admin('DELETE', `/api/suppliers/${s.id}/incidents/${i.id}`));
  assert.ok(!(await page()).includes('Shop unreachable') && (await page(`&version=${v.id}`)).includes('Shop unreachable'));
});
