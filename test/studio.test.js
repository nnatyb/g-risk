// The analysis map (assets, vulnerabilities, threats, consequences) from the possibilities to the treatment,
// its shared editing, links between risks, and the dashboard: layouts, figures, filters and quick updates.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './helpers/port.js';
import { assess } from '../src/core/engine.js';
import { bandsOf } from '../src/core/stats.js';
import fr from '../src/core/locales/fr.js';
import { SCENARIOS, CATEGORIES, controlById, riskFromScenario, scenarioById } from '../src/core/kb/index.js';
import {
  CONSEQUENCES, IMPACT_AREAS, STAGES, buildGraph, gaps, connected, suggestRatings, rankControls, controlPackages, coverage, compareOptions, applyAnalysis, analysisFields, relatedRisks, validKey, stageOf,
} from '../src/core/kb/analysis.js';
import { cleanLayout, DEFAULT_LAYOUT, WIDGETS, portfolioRows, matches, byLevel, byControl, actionRows, trendSeries, waitingOn, metricValue } from '../src/core/portfolio.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const methods = fs.readdirSync(path.join(ROOT, 'methodologies')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'methodologies', f), 'utf8')));
const iso = methods.find((m) => m.id === 'iso-27005');
const on = (keys) => ({ nodes: Object.fromEntries(keys.map((k) => [k, { on: true }])) });

test('consequences: valid references, translated, every category covered', () => {
  const cats = new Set(CATEGORIES.map((c) => c.id));
  assert.equal(new Set(CONSEQUENCES.map((c) => c.id)).size, CONSEQUENCES.length);
  for (const c of CONSEQUENCES) {
    assert.ok(IMPACT_AREAS[c.area], c.id);
    assert.ok(c.severity >= 1 && c.severity <= 5 && c.dims.length, c.id);
    for (const x of c.controls) assert.ok(controlById.has(x), `${c.id} control ${x}`);
    for (const x of c.cats) assert.ok(cats.has(x), `${c.id} category ${x}`);
    assert.ok(fr[c.label] && fr[c.description], `${c.id} has French`);
  }
  for (const id of cats) assert.ok(CONSEQUENCES.filter((c) => c.cats.includes(id)).length >= 3, `${id} has consequences`);
});

test('the map offers possibilities in every stage for every library scenario and methodology', () => {
  for (const s of SCENARIOS) {
    const g = buildGraph({ risk: { ...riskFromScenario(iso, s), id: 'r' } });
    for (const stage of STAGES) assert.ok(stage === 'weakness' && !s.vulnerability && !s.types?.length ? true : g.nodes.some((n) => n.stage === stage), `${s.id}: ${stage}`);
    assert.ok(g.nodes.every((n) => validKey(n.key) && n.label && STAGES.includes(stageOf(n.key))), s.id);
    const keys = new Set(g.nodes.map((n) => n.key));
    assert.ok(g.edges.every(([a, b]) => keys.has(a) && keys.has(b)));
    assert.ok(g.suggested.includes(`ev:${s.id}`), `${s.id} suggests itself`);
  }
  for (const m of methods) {
    const risk = { ...riskFromScenario(m, scenarioById.get('cyb-ransomware'), { ratings: false }), id: 'r', treatment: {} };
    const g = buildGraph({ risk, analysis: on(buildGraph({ risk }).suggested) });
    assert.deepEqual(gaps(g).empty, [], m.id);
    assert.ok(gaps(g).paths > 0, m.id);
    const { ratings, reasons } = suggestRatings(g, m);
    assert.ok(reasons.likelihood.length && reasons.impact.length);
    const ordinal = m.components.factors.filter((f) => f.inScore !== false).every((f) => f.scale.type !== 'range' && ['likelihood', 'occurrence', 'impact'].includes(f.role));
    if (ordinal) assert.ok(assess(m, ratings).complete, `${m.id} is fully rated`);
    const ranked = rankControls(g, { risk, method: m });
    const packs = controlPackages(ranked);
    assert.equal(coverage(ranked, packs.balanced).missing.length, 0, `${m.id}: the balanced package covers the selection`);
    assert.ok(packs.quick.every((id) => controlById.get(id).effort === 1));
    assert.ok(packs.strong.length >= packs.balanced.length);
    const cmp = compareOptions({ method: m, ranked, inherent: ratings });
    assert.equal(cmp.options.length, m.components.treatment.options.length);
    assert.equal(cmp.options.filter((o) => o.recommended).length, 1);
  }
});

test('assets, votes, own items and vulnerabilities appear, and drive the ratings', () => {
  const risk = { id: 'r', title: 'Website compromised', data: {}, meta: {}, treatment: {} };
  const assets = [{ id: 'a1', ref: 'A-001', name: 'Website', type: 'application', effective_criticality: 4, linked: true }, { id: 'a2', ref: 'A-002', name: 'Laptop', type: 'hardware', linked: false }, { id: 'a3', ref: 'A-003', name: 'Old', type: 'hardware', status: 'retired' }];
  const weak = { assets: [{ asset: { id: 'a1' }, weaknesses: [{ id: 'wk-no-backup', status: '' }], vulns: [{ id: 'CVE-2099-1', title: 'Flaw', severity: 'high', kev: true, status: 'new', description: '', fix: 'Update', due: '2000-01-01' }] }] };
  const analysis = { ...on(['as:a1', 'vu:CVE-2099-1', 'th:malware', 'co:productivity-loss', 'own:threat:abcd1234']), votes: { 'th:malware': { u1: 1, u2: 1 } } };
  analysis.nodes['own:threat:abcd1234'].label = 'Our own threat';
  const g = buildGraph({ risk, assets, weak, analysis });
  const node = (k) => g.nodes.find((n) => n.key === k);
  assert.ok(!node('as:a3'), 'retired assets are left out');
  assert.ok(!g.nodes.some((n) => n.key.startsWith('ty:')), 'with linked assets, no generic kinds');
  assert.deepEqual(node('th:malware').votes, ['u1', 'u2']);
  assert.equal(node('own:threat:abcd1234').label, 'Our own threat');
  assert.ok(g.edges.some(([a, b]) => a === 'as:a1' && b === 'vu:CVE-2099-1'));
  assert.ok(connected(g, 'vu:CVE-2099-1').has('as:a1') && connected(g, 'vu:CVE-2099-1').has('th:exploited-vulnerability'));
  const r = suggestRatings(g, iso);
  assert.equal(r.likelihood, 5, 'a vulnerability already exploited makes the event very likely');
  assert.ok(r.impact > 2, 'a critical asset raises a mild consequence');
  // The fix of the vulnerability becomes an action; a past due date is not kept.
  const out = applyAnalysis(risk, g, iso, { ratings: r.ratings, treat: true, option: 'modify', controls: ['sec-waf'], residual: true, due: '2099-01-01' }, { now: '2026-12-16' });
  assert.deepEqual(out.risk.asset_ids, ['a1']);
  assert.deepEqual(out.risk.treatment.actions.map((a) => [a.title.includes('CVE-2099-1'), a.due]), [[false, '2099-01-01'], [true, '2099-01-01']]);
  assert.equal(out.risk.status, 'in treatment');
  assert.equal(out.risk.stage, 'treat');
  assert.ok(assess(iso, out.risk.residual).score < assess(iso, out.risk.inherent).score);
  // Accepting adds no control.
  assert.equal(applyAnalysis(risk, g, iso, { treat: true, option: 'retain', controls: ['sec-waf'] }).risk.treatment.actions.length, 0);
});

test('the text fields keep what people wrote and replace what the map wrote', () => {
  const risk = { id: 'r', title: 'x', data: { vulnerability: 'Written by hand', threat: '' }, meta: {} };
  const g1 = buildGraph({ risk, analysis: on(['wk:wk-no-backup', 'th:malware', 'th:outage']) });
  const one = analysisFields(g1, iso, risk.data);
  assert.match(one.data.vulnerability, /^Written by hand\n• /);
  assert.ok(!one.data.threat.includes('•') && one.data.threat.includes('; '), 'one-line fields are separated by semicolons');
  const g2 = buildGraph({ risk, analysis: on(['th:malware']) });
  const two = analysisFields(g2, iso, one.data, one.lines);
  assert.equal(two.data.vulnerability, 'Written by hand');
  assert.ok(!two.data.threat.includes(';'));
});

test('risks are linked by assets, threats and controls', () => {
  const r = (id, x) => ({ id, ref: id, title: id, status: 'open', ...x });
  const a = r('A', { asset_ids: ['s1'], analysis: on(['th:malware']), treatment: { actions: [{ control: 'iam-mfa', status: 'planned' }] } });
  const list = relatedRisks(a, [a, r('B', { asset_ids: ['s1'] }), r('C', { treatment: { actions: [{ control: 'iam-mfa', status: 'done' }] } }), r('D', { asset_ids: ['s9'] }), r('E', { asset_ids: ['s1'], status: 'closed' })]);
  assert.deepEqual(list.map((x) => x.risk.id), ['B', 'C']);
  assert.deepEqual(list[1].shared, ['ct:iam-mfa']);
});

test('dashboard: layouts are cleaned, rows grouped and cross-filtered', () => {
  assert.deepEqual(cleanLayout(DEFAULT_LAYOUT).map((w) => w.type), DEFAULT_LAYOUT.map((w) => w.type));
  for (const w of Object.values(WIDGETS)) assert.ok(fr[w.label] && fr[w.help], `${w.label} has French`);
  const [w] = cleanLayout([{ id: '<b>', type: 'top', size: 'huge', title: 'T'.repeat(200), settings: { count: 999, text: 'x' } }, { type: 'evil' }]);
  assert.equal(w.size, 'm');
  assert.equal(w.title.length, 80);
  assert.deepEqual(w.settings, {});
  assert.match(w.id, /^[\w-]+$/);
  assert.equal(cleanLayout('x'), null);

  const band = (i) => bandsOf(iso)[i];
  const top = bandsOf(iso).length - 1;
  const risk = (id, i, x = {}) => ({ id, ref: id, title: id, status: 'open', owner_id: 'u1', owner: 'Ada', meta: { category: 'cyber' }, inherent_result: i === null ? null : { complete: true, band: band(i), score: i }, ...x });
  const actions = [{ id: '1', title: 'a', control: 'iam-mfa', status: 'planned', due: '2000-01-01', owner_id: 'u2' }, { id: '2', title: 'b', control: 'iam-mfa', status: 'done' }, { id: '3', title: 'c', status: 'cancelled' }];
  const rows = portfolioRows([{ id: 'g', name: 'G', methodology: iso, risks: [risk('R1', top, { treatment: { actions } }), risk('R2', 0, { meta: { category: 'financial' } }), risk('R3', null), risk('R4', top, { status: 'closed' })] }]);
  assert.equal(rows.length, 3, 'closed risks are left out');
  assert.equal(rows.filter((x) => x.level?.above).length, 1);
  assert.equal(byLevel(rows).find((x) => x.label === band(top).label).n, 1);
  assert.equal(byLevel(rows).length, bandsOf(iso).length + 1, 'empty levels and "not assessed" are shown');
  assert.deepEqual(byControl(rows).map((x) => [x.id, x.n, x.done, x.total]), [['iam-mfa', 1, 1, 2]]);
  assert.deepEqual(actionRows(rows).map((x) => x.state), ['late', 'done']);
  const f = { category: { value: 'cyber' } };
  assert.deepEqual(rows.filter((x) => matches(x, f)).map((x) => x.r.id), ['R1', 'R3']);
  assert.equal(rows.filter((x) => matches(x, f, 'category')).length, 3, 'a widget keeps all values of its own dimension');
  const ctx = { userId: 'u2', tasksOf: () => [], newVulns: { R1: 4 } };
  assert.equal(waitingOn(rows, 'u2', () => [])[0].urgent, true);
  assert.deepEqual(['risks', 'above', 'lateActions', 'newVulns', 'mine'].map((m) => metricValue(m, rows, ctx)), [3, 1, 1, 4, 1]);
  // The trend carries the last known counts over days without a record.
  const pts = trendSeries([{ day: '2026-01-01', register_id: 'g', open: 2, above: 1 }, { day: '2026-01-03', register_id: 'g', open: 4, above: 0 }, { day: '2026-01-03', register_id: 'h', open: 9, above: 9 }], ['g'], 30, '2026-01-04');
  assert.deepEqual(pts.map((p) => [p.open, p.above]), [[2, 1], [2, 1], [4, 0], [4, 0]]);
});

// ---------- API ----------
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-studio-'));
let proc;
class Client {
  cookie = '';
  async req(method, url, body) {
    const res = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    try {
      return { status: res.status, data: JSON.parse(text) };
    } catch {
      return { status: res.status, data: text };
    }
  }
  get = (u) => this.req('GET', u);
  post = (u, b = {}) => this.req('POST', u, b);
  put = (u, b = {}) => this.req('PUT', u, b);
  del = (u) => this.req('DELETE', u);
}
before(async () => {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, CYPHER_RISK_PORT: String(PORT), CYPHER_RISK_DATA: dataDir, CYPHER_RISK_LOG: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  proc.stderr.on('data', (d) => (err += d));
  for (let i = 0; i < 600; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Server did not start: ${err}`);
});
after(async () => {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
  }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('several people work on one map, actions are updated from the dashboard, layouts are personal', async () => {
  const admin = new Client();
  const PW = 'Correct-Horse-42!';
  await admin.post('/api/auth/setup', { username: 'admin', displayName: 'Ada Admin', password: PW });
  const person = async (username, role = 'member') => {
    const u = (await admin.post('/api/admin/users', { username, displayName: username, password: PW, role, mustChangePassword: false })).data;
    const c = new Client();
    await c.post('/api/auth/login', { username, password: PW });
    return Object.assign(c, { id: u.id });
  };
  const [bob, vera, out] = [await person('bob'), await person('vera'), await person('outsider')];
  const ar = (await admin.post('/api/asset-registers', { name: 'IT' })).data;
  const asset = (await admin.post(`/api/asset-registers/${ar.id}/assets`, { name: 'Server', type: 'hardware' })).data;
  const reg = (await admin.post('/api/registers', { name: 'ISMS', methodologyId: 'iso-27005', assetRegisterId: ar.id })).data;
  await admin.put(`/api/registers/${reg.id}/members`, { type: 'user', id: bob.id, role: 'contributor' });
  await admin.put(`/api/registers/${reg.id}/members`, { type: 'user', id: vera.id, role: 'viewer' });
  const risk = (await admin.post(`/api/registers/${reg.id}/risks`, { title: 'Ransomware', treatment: { option: 'modify', actions: [{ title: 'MFA', control: 'iam-mfa', owner_id: vera.id, status: 'planned' }, { title: 'Backups', status: 'planned' }] } })).data;
  const url = `/api/risks/${risk.id}/analysis`;

  // The owner selects; a contributor proposes and votes; a viewer votes; an outsider sees nothing.
  assert.equal((await admin.post(url, { ops: [{ op: 'set', keys: ['th:malware', `as:${asset.id}`, 'co:data-loss'], on: true }, { op: 'remark', key: 'th:malware', text: 'Seen last year' }] })).status, 200);
  assert.equal((await bob.post(url, { ops: [{ op: 'set', keys: ['th:outage'], on: true }] })).status, 403);
  const prop = (await bob.post(url, { ops: [{ op: 'own', stage: 'threat', label: ' A  <b>local</b> threat ' }, { op: 'vote', key: 'th:malware' }] })).data;
  assert.equal(prop.analysis.nodes[prop.created[0]].on, false, 'a proposal is not selected');
  assert.equal(prop.analysis.nodes[prop.created[0]].label, 'A <b>local</b> threat');
  assert.equal((await vera.post(url, { ops: [{ op: 'own', stage: 'threat', label: 'x' }] })).status, 403);
  const voted = (await vera.post(url, { ops: [{ op: 'vote', key: 'th:malware' }] })).data.analysis;
  assert.deepEqual(Object.keys(voted.votes['th:malware']).sort(), [bob.id, vera.id].sort());
  assert.equal((await out.get(url)).status, 404);
  for (const bad of [{ op: 'set', keys: ['as:other'], on: true }, { op: 'set', keys: ['__proto__'], on: true }, { op: 'own', stage: 'nope', label: 'x' }, { op: 'remove', key: 'th:malware' }, { op: 'what' }]) assert.equal((await admin.post(url, { ops: [bad] })).status, 400, JSON.stringify(bad));
  assert.equal((await vera.post(url, { ops: [{ op: 'remove', key: prop.created[0] }] })).status, 403);
  assert.equal((await bob.post(url, { ops: [{ op: 'remove', key: prop.created[0] }] })).status, 200, 'authors can withdraw a proposal');
  // Selecting does not disturb someone editing the risk form; unselecting keeps the remark.
  assert.equal((await admin.get(`/api/risks/${risk.id}`)).data.version, risk.version);
  const off = (await admin.post(url, { ops: [{ op: 'set', keys: ['th:malware', 'co:data-loss'], on: false }, { op: 'set', keys: ['co:data-loss'], on: true }] })).data.analysis;
  assert.deepEqual([off.nodes['th:malware'].on, off.nodes['th:malware'].remark, off.nodes['co:data-loss'].on], [false, 'Seen last year', true]);

  // Invitations only reach members.
  assert.equal((await admin.post(`/api/risks/${risk.id}/invite`, { user_ids: [out.id] })).status, 400);
  assert.equal((await admin.post(`/api/risks/${risk.id}/invite`, { user_ids: [bob.id, out.id] })).data.sent, 1);
  assert.ok((await bob.get('/api/notifications')).data.items.some((n) => n.type === 'invite' && n.link.includes('studio=map')));

  // Vera owns an action: she can finish it although she is a viewer, but not the other one.
  const [mfa, bak] = risk.treatment.actions;
  assert.equal((await vera.put(`/api/risks/${risk.id}/actions/${bak.id}`, { status: 'done' })).status, 403);
  const done = await vera.put(`/api/risks/${risk.id}/actions/${mfa.id}`, { status: 'done' });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.deepEqual(done.data.treatment.actions.map((a) => a.status), ['done', 'planned']);
  assert.equal((await vera.put(`/api/risks/${risk.id}/actions/${mfa.id}`, { status: 'weird' })).status, 400);

  // The dashboard: everyone sees their registers only, arranges their own, and managers publish a default.
  const pf = (await vera.get('/api/portfolio')).data;
  assert.deepEqual(pf.registers.map((r) => r.id), [reg.id]);
  assert.equal(pf.trend.length, 1);
  const nothing = (await out.get('/api/portfolio')).data;
  assert.deepEqual([nothing.registers, nothing.trend, nothing.activity, nothing.newVulns], [[], [], [], {}]);
  assert.equal((await vera.get('/api/dashboard')).data.personal, false);
  const note = [{ id: 'n1', type: 'note', size: 's', title: 'Goals', settings: { text: 'Hello' } }];
  assert.equal((await vera.put('/api/dashboard', { widgets: note })).data.widgets.length, 1);
  assert.equal((await vera.put('/api/dashboard/default', { widgets: note })).status, 403);
  assert.equal((await admin.put('/api/dashboard/default', { widgets: note })).status, 200);
  assert.equal((await bob.get('/api/dashboard')).data.widgets[0].title, 'Goals');
  assert.equal((await vera.del('/api/dashboard')).data.personal, false);

  // Backup, restore and the report keep the analysis.
  const backup = (await admin.get('/api/backup')).data;
  assert.equal((await admin.post('/api/restore', backup)).status, 200);
  const back = (await admin.get(url)).data.analysis;
  assert.equal(back.nodes['co:data-loss'].on, true);
  assert.equal(Object.keys(back.votes['th:malware']).length, 2);
  assert.match((await admin.get(`/api/registers/${reg.id}/report?lang=en`)).data, /Permanent loss of data/);
});
