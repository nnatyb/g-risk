// Third parties: tiers, failure, contracts, access rights, reports, frozen versions, backup and restore.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { contractState, effectiveTier, failureMap, nextReview, reached, supplierGaps, tierOf } from '../src/core/suppliers.js';
import { contractRows, metricRows, portfolioRows, suppliersIn } from '../src/core/portfolio.js';
import { makeT } from '../src/core/i18n.js';
import { startApp } from './helpers/app.js';

const inDays = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

test('a tier follows from what relies on the supplier and from the answers', () => {
  const tier = (s, r) => tierOf(s, r).tier;
  assert.equal(tier({}, null), null);
  assert.equal(tier({}, 1), 1);
  assert.equal(tier({ replace: 'easy' }, 1), 2);
  assert.equal(tier({}, 0.75), 2);
  assert.equal(tier({ replace: 'hard' }, 0.75), 1);
  assert.equal(tier({ data: 'internal' }, null), 3);
  assert.equal(tier({ data: 'sensitive', access: 'privileged' }, null), 1);
  assert.equal(tier({ data: 'none', access: 'none', replace: 'hard' }, null), 4);
  assert.equal(tier({ critical: true, replace: 'easy' }, 0.1), 1);
  assert.ok(tierOf({ critical: true }).reasons.length);
  assert.equal(effectiveTier({ tier_set: { tier: 3 } }, 1), 3);
  assert.equal(nextReview(1, '2028-02-29'), '2029-02-28');
});

test('contracts: the notice date counts when the contract renews by itself', () => {
  const at = { now: '2027-01-01' };
  const s = (c) => contractState(c, at).state;
  assert.equal(s({ end: '2027-03-01', renewal: 'auto', notice_days: 90 }), 'late');
  assert.equal(s({ end: '2027-05-01', renewal: 'auto', notice_days: 60 }), 'soon');
  assert.equal(s({ end: '2027-12-01', renewal: 'auto', notice_days: 60 }), 'running');
  assert.equal(s({ end: '2027-03-01', renewal: 'manual', notice_days: 90 }), 'soon');
  assert.equal(s({ end: '2026-12-01', renewal: 'manual' }), 'ended');
  assert.equal(s({ end: '2026-12-01', renewal: 'auto' }), 'renewed');
  assert.equal(s({ renewal: 'open' }), 'open');
  assert.deepEqual(supplierGaps({ status: 'ended', tier: 1 }), []);
});

test('failure spreads along the dependencies, loops included', () => {
  const hit = reached(['a'], [{ asset_id: 'b', supported_by: 'a' }, { asset_id: 'c', supported_by: 'b' }, { asset_id: 'a', supported_by: 'c' }, { asset_id: 'z', supported_by: 'y' }]);
  assert.deepEqual([...hit].map(([id, h]) => [id, h.depth]), [['a', 0], ['b', 1], ['c', 2]]);
  const map = failureMap({ name: 'X', tier: 1, exit_plan: 'none' }, { registers: [], risks: [], loss: '' }, makeT('fr'));
  assert.ok(map.children.some((c) => c.id === 'ready' && c.children.some((x) => x.status === 'alert')));
});

let app;
let member;
before(async () => {
  app = await startApp();
  member = await app.person('mia');
});
after(() => app.stop());
const ok = async (p, status = 200) => {
  const r = await p;
  assert.equal(r.status, status, JSON.stringify(r.data).slice(0, 400));
  return r.data;
};

test('the demo comes with suppliers, and takes them away when it is deleted', async () => {
  const demo = await ok(app.admin('POST', '/api/registers/demo', { company: 'bank' }));
  const { suppliers, figures } = await ok(app.admin('GET', '/api/suppliers'));
  assert.equal(suppliers.length, 2);
  assert.equal(suppliers[0].tier, 1);
  assert.deepEqual(suppliers.map((s) => s.reassess.map((r) => r.key.split(':')[0])), [['incident'], []]);
  assert.equal((await ok(app.admin('GET', '/api/suppliers/shared')))[0].suppliers.length, 2);
  assert.ok(suppliers[0].risks.length && suppliers[0].assets.length && suppliers[0].gaps.length);
  assert.equal(figures.total, 2);
  const { impact } = await ok(app.admin('GET', `/api/suppliers/${suppliers[0].id}/failure`));
  assert.ok(impact.registers[0].assets.some((a) => a.depth > 1 && a.category === 'primary'), 'services further up the chain are found');

  // The report has its chapter, the later ones move by one; a frozen version keeps the suppliers of its day.
  const reg = demo.id;
  const html = async (q = '') => (await ok(app.admin('GET', `/api/registers/${reg}/report?format=html&lang=en${q}`)));
  const live = await html();
  assert.match(live, /5\. Third parties/);
  assert.match(live, /6\. Top risks/);
  assert.match(live, /9\. Approval/);
  const v = await ok(app.admin('POST', `/api/registers/${reg}/versions`, { name: 'V1' }));
  const name = suppliers[0].name;
  await ok(app.admin('PUT', `/api/suppliers/${suppliers[0].id}`, { version: suppliers[0].version, name: 'Renamed Ltd' }));
  assert.match(await html(), /Renamed Ltd/);
  const old = await html(`&version=${v.id}`);
  assert.ok(old.includes(name) && !old.includes('Renamed Ltd'));

  // The dashboard rows know the suppliers.
  const p = await ok(app.admin('GET', '/api/portfolio'));
  const rows = portfolioRows(p.registers, p.comparison, p.suppliers);
  assert.ok(rows.some((r) => r.suppliers.includes(suppliers[0].id)));
  assert.equal(suppliersIn(p.suppliers, rows.filter((r) => r.suppliers.includes(suppliers[0].id)), true)[0].id, suppliers[0].id);
  assert.equal(metricRows('suppliers', rows, { suppliers: p.suppliers }).length, p.suppliers.filter((s) => s.tier === 1).length);
  assert.ok(contractRows(p.suppliers).length);

  // Restoring a backup replaces registers; the links come back, also from a backup without suppliers.
  const backup = await ok(app.admin('GET', '/api/backup'));
  const doc = typeof backup === 'string' ? JSON.parse(backup) : backup;
  assert.equal(doc.suppliers.length, 2);
  const linksOf = async () => (await ok(app.admin('GET', '/api/suppliers'))).suppliers.map((s) => [s.id, s.assets.length, s.risks.length, s.contracts.length]).sort();
  const was = await linksOf();
  const { suppliers: _a, supplierLinks: _b, ...older } = doc;
  await ok(app.admin('POST', '/api/restore', older));
  assert.deepEqual(await linksOf(), was);
  await ok(app.admin('DELETE', `/api/suppliers/${suppliers[1].id}`));
  await ok(app.admin('POST', '/api/restore', doc));
  assert.deepEqual(await linksOf(), was);

  const registers = await ok(app.admin('GET', '/api/asset-registers'));
  await ok(app.admin('DELETE', `/api/registers/${reg}`));
  await ok(app.admin('DELETE', `/api/asset-registers/${registers[0].id}`));
  assert.equal((await ok(app.admin('GET', '/api/suppliers'))).suppliers.length, 0);
});

test('people see the suppliers of the registers shared with them, and nothing of the others', async () => {
  const { admin } = app;
  const ar = await ok(admin('POST', '/api/asset-registers', { name: 'Shared' }));
  const hidden = await ok(admin('POST', '/api/asset-registers', { name: 'Private' }));
  const a = await ok(admin('POST', `/api/asset-registers/${ar.id}/assets`, { name: 'Host', type: 'supplier' }));
  const secret = await ok(admin('POST', `/api/asset-registers/${hidden.id}/assets`, { name: 'Secret vault', type: 'supplier' }));
  assert.equal((await member('POST', '/api/suppliers', { name: 'X' })).status, 403);
  const made = await ok(admin('POST', '/api/suppliers/from-assets', { asset_ids: [a.id, secret.id] }));
  assert.equal(made.created, 2);
  const list = (await ok(admin('GET', '/api/suppliers'))).suppliers;
  const host = list.find((s) => s.name === 'Host');
  const vault = list.find((s) => s.name === 'Secret vault');
  assert.equal((await ok(member('GET', '/api/suppliers'))).suppliers.length, 0);
  assert.equal((await member('GET', `/api/suppliers/${host.id}`)).status, 404);

  await ok(admin('PUT', `/api/registers/${ar.id}/members`, { type: 'user', id: member.id, role: 'viewer' }));
  // The host also serves the private register: counted, never shown.
  await ok(admin('PUT', `/api/suppliers/${host.id}/links`, { asset_ids: [a.id, secret.id] }));
  const seen = await ok(member('GET', `/api/suppliers/${host.id}`));
  assert.equal(seen.assets.length, 1);
  assert.equal(seen.hidden, true);
  assert.ok(!JSON.stringify(seen.assets).includes('Secret vault') && !JSON.stringify(await ok(member('GET', `/api/suppliers/${host.id}/failure`))).includes('Secret vault'));
  assert.equal((await member('GET', `/api/suppliers/${vault.id}`)).status, 404);
  assert.equal((await member('PUT', `/api/suppliers/${host.id}`, { name: 'Mine' })).status, 403);
  assert.equal((await member('POST', `/api/suppliers/${host.id}/contracts`, { title: 'X' })).status, 403);
  assert.ok((await ok(member('GET', '/api/search?q=host'))).suppliers.length === 1);
  assert.ok((await ok(member('GET', '/api/search?q=vault'))).suppliers.length === 0);

  // Made responsible, they can edit it but not link what they may not change, nor remove links they cannot see.
  await ok(admin('PUT', `/api/suppliers/${host.id}`, { version: host.version, owner_id: member.id }));
  assert.equal((await member('PUT', `/api/suppliers/${host.id}/links`, { asset_ids: [a.id, 'nope'] })).status, 400);
  await ok(member('PUT', `/api/suppliers/${host.id}/links`, { asset_ids: [] }));
  assert.equal((await ok(admin('GET', `/api/suppliers/${host.id}`))).assets.length, 2, 'a viewer changes no link');
  assert.equal((await member('DELETE', `/api/suppliers/${host.id}`)).status, 403);
  assert.equal((await admin('PUT', `/api/suppliers/${host.id}`, { version: 1, name: 'Late' })).status, 409);
});

test('tier by hand, contracts, reviews, reminders and export', async () => {
  const { admin } = app;
  const s = await ok(admin('POST', '/api/suppliers', { name: '=cmd()', data: 'sensitive', access: 'privileged', website: 'javascript:alert(1)' }));
  assert.equal(s.website, '');
  assert.equal(s.tier, 1);
  assert.equal((await admin('PUT', `/api/suppliers/${s.id}/tier`, { tier: 3 })).status, 400);
  const set = await ok(admin('PUT', `/api/suppliers/${s.id}/tier`, { tier: '3', reason: 'Pilot only' }));
  assert.equal(set.tier, 3);
  assert.equal(set.tier_calculated, 1);
  assert.equal((await ok(admin('PUT', `/api/suppliers/${s.id}/tier`, { tier: '' }))).tier, 1);
  assert.equal((await admin('POST', `/api/suppliers/${s.id}/contracts`, { title: 'A', start: '2027-02-01', end: '2027-01-01' })).status, 400);
  assert.equal((await admin('POST', `/api/suppliers/${s.id}/contracts`, { title: 'A', renewal: 'auto' })).status, 400);
  const c = await ok(admin('POST', `/api/suppliers/${s.id}/contracts`, { title: 'Support', end: inDays(30), renewal: 'auto', notice_days: '60', amount: '1200', currency: 'eur' }));
  assert.equal(c.currency, 'EUR');
  const now = await ok(admin('GET', `/api/suppliers/${s.id}`));
  assert.ok(now.gaps.some((g) => g.id === 'contract' && g.level === 'alert') && now.history.length >= 4);
  const done = await ok(admin('POST', `/api/suppliers/${s.id}/reviewed`, { note: 'Certificate checked' }));
  assert.equal(done.review_date, nextReview(1));
  assert.equal(done.reviews.length, 1);
  // The person in charge hears about the notice date.
  await ok(admin('PUT', `/api/suppliers/${s.id}`, { version: done.version, owner_id: member.id }));
  await ok(admin('POST', '/api/settings/reminders/run'));
  const inbox = JSON.stringify(await ok(member('GET', '/api/notifications')));
  assert.ok(inbox.includes(`#/suppliers/${s.id}`) && inbox.includes('Support'), inbox.slice(0, 600));
  const csv = await ok(admin('GET', '/api/suppliers/export?lang=fr'));
  assert.ok(csv.includes("'=cmd()"), 'a name cannot become a formula');
  await ok(admin('DELETE', `/api/supplier-contracts/${c.id}`));
  await ok(admin('DELETE', `/api/suppliers/${s.id}`));
  assert.equal((await admin('GET', `/api/suppliers/${s.id}`)).status, 404);
});

test('suppliers of a risk: chosen on the risk, or through its assets', async () => {
  const { admin } = app;
  await ok(admin('POST', '/api/registers/demo', { company: 'saas' }));
  const { suppliers } = await ok(admin('GET', '/api/suppliers'));
  const model = suppliers.find((s) => s.assets.length && s.replace === 'easy');
  const via = model.risks[0];
  const reg = await ok(admin('GET', `/api/registers/${via.register_id}`));
  const free = reg.risks.find((r) => !model.risks.some((x) => x.id === r.id));
  assert.equal((await ok(admin('GET', `/api/risks/${via.id}/suppliers`))).suppliers.find((s) => s.id === model.id).direct, false);
  const r = await ok(admin('PUT', `/api/risks/${free.id}/suppliers`, { supplier_ids: [model.id] }));
  assert.ok(r.suppliers.find((s) => s.id === model.id).direct);
  assert.equal((await member('GET', `/api/risks/${free.id}/suppliers`)).status, 404);
  const off = await ok(admin('PUT', `/api/risks/${free.id}/suppliers`, { supplier_ids: [] }));
  assert.ok(!off.suppliers.some((s) => s.id === model.id));
});
