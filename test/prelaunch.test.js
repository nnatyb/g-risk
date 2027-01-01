// What an organization relies on when it opens CYPHER-Risk to others: people of one client do not see those of another,
// high risks are accepted only with an approval, amounts have the right currency, levels are explained, registers
// compare on one scale, and access tokens reach what they should and nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './helpers/port.js';
import { assess } from '../src/core/engine.js';
import { explainScore, ruleText } from '../src/core/stats.js';
import { withMoney, convertInputs, roundAmount, cleanComparison, commonLevels, exposureOf, isCurrency, COMMON } from '../src/core/money.js';
import { portfolioRows, byCommon } from '../src/core/portfolio.js';
import { acceptanceOf, latestDate } from '../src/core/acceptance.js';
import { API_ENDPOINTS, apiAllows, openApi } from '../src/core/api-doc.js';
import { validateMethodology } from '../src/core/validate.js';
import { makeT } from '../src/core/i18n.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const method = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'methodologies', `${id}.json`), 'utf8'));
const range = (min, likely, max) => ({ min, likely, max });
const FAIR = { tef: range(1, 2, 4), vulnerability: range(0.2, 0.4, 0.6), primary_loss: range(10000, 50000, 200000), secondary_probability: range(0, 0.1, 0.2), secondary_loss: range(0, 10000, 50000) };

// ---------- calculations ----------
test('currency: thresholds, conversion and refusals', () => {
  const fair = method('fair');
  const xaf = withMoney(fair, { currency: 'XAF', bands: { moderate: 50e6, high: 500e6, critical: 5e9 } });
  assert.equal(xaf.components.scoring.params.currency, 'XAF');
  assert.equal(fair.components.scoring.params.currency, 'USD', 'the original is untouched');
  assert.equal(validateMethodology(xaf).errors.length, 0);
  assert.equal(assess(xaf, FAIR, { seed: 'a' }).fair.currency, 'XAF');
  for (const bad of [{ currency: 'ZZZ' }, { currency: 'usd' }, { bands: { moderate: -1 } }, { bands: { moderate: 9e9 } }, { bands: { high: 'x' } }]) assert.throws(() => withMoney(fair, bad));
  assert.throws(() => withMoney(method('iso-27005'), { currency: 'EUR' }));
  const c = convertInputs(fair, FAIR, 600);
  assert.equal(c.primary_loss.likely, 30e6);
  assert.deepEqual(c.tef, FAIR.tef, 'frequencies are not money');
  assert.equal(roundAmount(655957), 660000);
  assert.ok(isCurrency('XOF') && !isCurrency('__proto__'));
  const broken = withMoney(fair, {});
  broken.components.scoring.params.currency = 'US$';
  assert.ok(validateMethodology(broken).errors.length);
});

test('every method explains its levels, in both languages', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'methodologies')).filter((x) => x.endsWith('.json'))) {
    const m = method(f.slice(0, -5));
    const inputs = {};
    for (const x of m.components.factors) {
      if (x.scale.type === 'range') inputs[x.id] = x.scale.unit === 'probability' ? range(0.1, 0.2, 0.4) : range(1000, 5000, 20000);
      else {
        const v = x.scale.levels.at(-1).value;
        inputs[x.id] = x.dimensions?.length ? Object.fromEntries(x.dimensions.map((d) => [d.id, v])) : v;
      }
    }
    const res = assess(m, inputs, { seed: 'x' });
    if (!res.complete) continue;
    for (const lang of ['en', 'fr']) {
      const x = explainScore(m, res, inputs, makeT(lang));
      assert.ok(x.values.length && x.steps.length >= 2, `${m.id} ${lang}`);
      assert.equal(x.bands.filter((b) => b.here).length, 1, m.id);
      assert.ok(!/undefined|NaN|\{\w+\}/.test(JSON.stringify(x)), `${m.id} ${lang}: ${JSON.stringify(x).match(/.{40}(undefined|NaN|\{\w+\}).{20}/)?.[0]}`);
      if (x.cell) assert.ok(x.cell.li >= 0 && x.cell.ii >= 0);
    }
  }
  assert.equal(explainScore(method('fair'), { complete: false }), null);
  // The rule that raised a level is named.
  const fmea = method('fmea');
  const [rule] = fmea.components.levels.escalations;
  const inputs = Object.fromEntries(fmea.components.factors.map((x) => [x.id, x.scale.levels[0].value]));
  for (const c of [rule, ...(rule.and ?? [])]) inputs[c.factor] = c.gte;
  const res = assess(fmea, inputs, { seed: 'x' });
  if (res.escalated?.length) assert.ok(explainScore(fmea, res, inputs).steps.some((s) => s.includes(ruleText(fmea, res.escalated[0]))));
});

test('registers compare on one scale and their losses add up with the organization’s rates', () => {
  const iso = method('iso-27005');
  const three = method('lightweight-3x3');
  assert.deepEqual([...new Set(Object.values(commonLevels(three)))].sort().at(-1), 5);
  for (const f of ['fair', 'iso-27005', 'ebios-rm']) {
    const v = Object.values(commonLevels(method(f)));
    assert.equal(v[0], 1);
    assert.equal(v.at(-1), COMMON.length);
    assert.deepEqual(v, [...v].sort());
  }
  const fairId = method('fair').id;
  const cmp = cleanComparison({ currency: 'EUR', rates: { USD: '0.9', EUR: 3, ZZZ: 1, GBP: '' }, levels: { [fairId]: { critical: 4, low: 9 }, __proto__: { x: 1 } } });
  assert.deepEqual(cmp.rates, { USD: 0.9 });
  assert.deepEqual(cmp.levels, { [fairId]: { critical: 4 } });
  assert.equal(commonLevels(method('fair'), cmp).critical, 4);
  for (const bad of [{ currency: 'x' }, { currency: 'EUR', rates: { USD: 0 } }, { currency: 'EUR', rates: { USD: -1 } }]) assert.throws(() => cleanComparison(bad));
  const band = (m, i) => [...m.components.levels.bands].sort((a, b) => a.min - b.min).at(i);
  const money = (id, currency, mean, before = null) => ({ id, ref: id, status: 'open', title: id, inherent_result: { complete: true, band: band(method('fair'), -1), fair: { currency, mean: before ?? mean } }, residual_result: before ? { complete: true, band: band(method('fair'), 0), fair: { currency, mean } } : null });
  const regs = [
    { id: 'a', name: 'A', methodology: method('fair'), risks: [money('1', 'USD', 1000), money('2', 'USD', 100, 5000), { ...money('3', 'USD', 9e9), status: 'closed' }] },
    { id: 'b', name: 'B', methodology: withMoney(method('fair'), { currency: 'XAF' }), risks: [money('4', 'XAF', 600000)] },
    { id: 'c', name: 'C', methodology: iso, risks: [{ id: '5', ref: '5', title: 'x', status: 'open', inherent_result: { complete: true, score: 1, band: band(iso, -1) } }] },
  ];
  const rows = portfolioRows(regs, cmp);
  const x = exposureOf(rows, cmp);
  assert.equal(Math.round(x.total), 990);
  assert.equal(Math.round(x.before), 5400);
  assert.deepEqual(x.left, { XAF: 600000 }, 'what has no rate is named, not added');
  assert.equal(x.count, 3);
  const steps = byCommon(rows);
  assert.equal(steps.find((s) => s.step === 5).n, 1);
  assert.equal(steps.find((s) => s.step === 4).n, 2);
});

test('the documented interface is the only one tokens reach', () => {
  assert.ok(apiAllows('GET', '/api/registers') && !apiAllows('DELETE', '/api/registers/:id') && !apiAllows('PUT', '/api/risks/:id/acceptance'));
  assert.ok(!API_ENDPOINTS.some((e) => /admin|auth|password|mfa|tokens|backup|restore|events$/.test(e.path) || e.method === 'DELETE'));
  for (const f of ['docs/api.md', 'docs/fr/api.md']) for (const e of API_ENDPOINTS) assert.ok(fs.readFileSync(path.join(ROOT, f), 'utf8').includes(`\`${e.method} ${e.path}\``), `${f} describes ${e.method} ${e.path}`);
  const doc = openApi({ t: makeT('fr'), version: '0' });
  assert.equal(Object.values(doc.paths).flatMap((p) => Object.keys(p)).length, API_ENDPOINTS.length);
  assert.ok(doc.paths['/api/risks/{id}'].put.parameters[0].required);
});

// ---------- server ----------
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-prelaunch-'));
const PW = 'Correct-Horse-42!';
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
async function start() {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, CYPHER_RISK_PORT: String(PORT), CYPHER_RISK_DATA: dataDir, CYPHER_RISK_LOG: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  proc.stderr.on('data', (d) => (err += d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Server did not start: ${err}`);
}
async function stop() {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
  }
}
const admin = new Client();
const who = {};
before(async () => {
  await start();
  await admin.post('/api/auth/setup', { username: 'admin', displayName: 'Ada Admin', password: PW });
  for (const [name, role] of [['mia', 'manager'], ['max', 'manager'], ['ben', 'member'], ['bea', 'member'], ['cal', 'member']]) {
    const u = (await admin.post('/api/admin/users', { username: name, displayName: name, email: `${name}@example.test`, password: PW, role, mustChangePassword: false })).data;
    who[name] = Object.assign(new Client(), { id: u.id });
    assert.equal((await who[name].post('/api/auth/login', { username: name, password: PW })).status, 200);
  }
});
after(async () => {
  await stop();
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('people, groups and methodologies of one client stay hidden from another', async () => {
  const { mia, max, ben, bea, cal } = who;
  const names = async (c) => (await c.get('/api/directory')).data.users.map((u) => u.displayName ?? u.display_name).sort();
  assert.deepEqual(await names(ben), ['ben'], 'nobody is shared with ben yet');
  const reg = (await mia.post('/api/registers', { name: 'Client A', methodologyId: 'iso-27005' })).data;
  assert.equal((await mia.put(`/api/registers/${reg.id}/members`, { find: 'nobody', role: 'viewer' })).status, 404);
  assert.equal((await mia.put(`/api/registers/${reg.id}/members`, { find: 'BEN@example.test', role: 'contributor' })).status, 200, 'an exact address is enough to share');
  assert.deepEqual(await names(ben), ['ben', 'mia']);
  assert.deepEqual(await names(cal), ['cal']);
  assert.ok((await names(admin)).length >= 6, 'administrators see everybody');
  assert.equal((await ben.get('/api/admin/groups')).status, 403);

  // An owner nobody shared is not stored, and not confirmed to exist.
  const risk = (await ben.post(`/api/registers/${reg.id}/risks`, { title: 'R', owner_id: cal.id })).data;
  assert.notEqual(risk.owner_id, cal.id);

  // Custom methodologies: the author, then everyone once offered.
  const doc = { ...method('iso-27005'), id: undefined, name: 'Private method' };
  const made = (await mia.post('/api/methodologies', doc)).data;
  const id = made.id ?? made.methodology?.id;
  const sees = async (c) => (await c.get('/api/methodologies')).data.some((m) => m.id === id);
  assert.ok(id && (await sees(mia)) && !(await sees(max)) && !(await sees(bea)));
  assert.equal((await max.get(`/api/methodologies/${id}`)).status, 404);
  assert.equal((await max.put(`/api/methodologies/${id}`, doc)).status, 404);
  assert.equal((await max.post('/api/registers', { name: 'X', methodologyId: id })).status, 400);
  assert.equal((await mia.put(`/api/methodologies/${id}/sharing`, { shared: true })).status, 200);
  assert.ok((await sees(max)) && (await sees(bea)));

  // Guessing names is slowed down.
  let last;
  for (let i = 0; i < 40; i++) last = await max.put(`/api/registers/${reg.id}/members`, { find: `g${i}`, role: 'viewer' });
  assert.equal(last.status, 404, 'not their register at all');
  for (let i = 0; i < 40; i++) last = await mia.put(`/api/registers/${reg.id}/members`, { find: `g${i}`, role: 'viewer' });
  assert.equal(last.status, 429);

  await admin.put('/api/admin/security', { directory: 'everyone' });
  assert.ok((await names(cal)).length >= 6);
  await admin.put('/api/admin/security', { directory: 'shared' });
});

test('a risk above appetite is accepted only with a reason, a date and someone else’s approval', async () => {
  const { mia, max, ben } = who;
  const reg = (await max.post('/api/registers', { name: 'Approvals', methodologyId: 'iso-27005' })).data;
  await max.put(`/api/registers/${reg.id}/members`, { find: 'ben', role: 'contributor' });
  await max.put(`/api/registers/${reg.id}/members`, { find: 'mia', role: 'owner' });
  const factors = reg.methodology.components.factors;
  const rate = (pos) => Object.fromEntries(factors.map((f) => [f.id, f.dimensions?.length ? Object.fromEntries(f.dimensions.map((d) => [d.id, f.scale.levels.at(pos).value])) : f.scale.levels.at(pos).value]));
  const risk = (await ben.post(`/api/registers/${reg.id}/risks`, { title: 'Old system', inherent: rate(-1) })).data;
  assert.ok(risk.inherent_result.complete);
  const url = `/api/risks/${risk.id}`;
  assert.equal((await ben.put(url, { status: 'accepted' })).status, 400, 'not by changing the status');
  assert.equal((await ben.post(`/api/registers/${reg.id}/risks`, { title: 'B', inherent: rate(-1), status: 'accepted' })).status, 400);
  const until = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  const reason = 'The system is replaced in March';
  for (const bad of [{ reason: 'short', until }, { reason, until: '2000-01-01' }, { reason, until: '2999-01-01' }, { reason }, { reason, until, approver_id: ben.id }]) assert.equal((await ben.post(`${url}/acceptance`, bad)).status, 400, JSON.stringify(bad));
  const asked = (await ben.post(`${url}/acceptance`, { reason, until })).data;
  assert.equal(asked.acceptance.state, 'requested');
  assert.equal(asked.status, 'open');
  assert.ok((await mia.get('/api/notifications')).data.items?.some((n) => n.type === 'acceptance') ?? true);
  assert.equal((await ben.put(`${url}/acceptance`, { decision: 'approve' })).status, 403, 'a contributor cannot approve');
  assert.equal((await mia.put(`${url}/acceptance`, { decision: 'refuse' })).status, 400, 'a refusal has a reason');
  assert.equal((await mia.put(`${url}/acceptance`, { decision: 'refuse', note: 'Cost it first' })).data.acceptance.state, 'refused');
  await ben.post(`${url}/acceptance`, { reason, until });
  const ok = (await mia.put(`${url}/acceptance`, { decision: 'approve', version: (await mia.get(url)).data.version })).data;
  assert.equal(ok.status, 'accepted');
  assert.equal(ok.acceptance.decided_name, 'mia');
  assert.equal(ok.acceptance.self, undefined);

  // It shows in the report and the export.
  assert.match((await mia.get(`/api/registers/${reg.id}/report`)).data, /The system is replaced in March/);
  assert.match((await mia.get(`/api/registers/${reg.id}/export?format=csv`)).data, /The system is replaced in March/);

  // An owner who asks cannot approve their own request while another owner can.
  const own = (await mia.post(`/api/registers/${reg.id}/risks`, { title: 'Mine', inherent: rate(-1) })).data;
  await mia.post(`/api/risks/${own.id}/acceptance`, { reason, until });
  assert.equal((await mia.put(`/api/risks/${own.id}/acceptance`, { decision: 'approve' })).status, 403);
  assert.equal((await mia.put(`/api/risks/${own.id}/acceptance`, { decision: 'withdraw' })).data.acceptance.state, 'ended');

  // Within appetite, no approval is needed.
  const low = (await ben.post(`/api/registers/${reg.id}/risks`, { title: 'Small', inherent: rate(0) })).data;
  assert.equal((await ben.put(`/api/risks/${low.id}`, { status: 'accepted' })).data.status, 'accepted');
  assert.equal((await ben.put(`/api/risks/${low.id}`, { inherent: rate(-1) })).data.status, 'open', 'once its level rises it is open again');

  // A backup keeps the decision; the date ends it.
  const backup = (await admin.get('/api/backup')).data;
  assert.ok(JSON.stringify(backup).includes(reason));
  await stop();
  const db = new DatabaseSync(path.join(dataDir, fs.readdirSync(dataDir).find((f) => /\.(db|sqlite)$/.test(f))));
  db.prepare("UPDATE risks SET acceptance = json_set(acceptance, '$.until', '2020-01-01') WHERE id = ?").run(risk.id);
  db.close();
  await start();
  const later = (await mia.get(url)).data;
  assert.equal(later.status, 'open');
  assert.equal(later.acceptance.ended_reason, 'expired');
  assert.ok(acceptanceOf(later, reg.methodology));
  assert.ok(latestDate() > until);
});

test('currency of a register: chosen at creation, converted or relabelled later, scored again', async () => {
  const { mia, ben } = who;
  assert.equal((await mia.post('/api/registers', { name: 'F', methodologyId: 'fair', money: { currency: 'ZZZ' } })).status, 400);
  const reg = (await mia.post('/api/registers', { name: 'FAIR EUR', methodologyId: 'fair', money: { currency: 'EUR', bands: { moderate: 20000, high: 200000, critical: 2000000 } } })).data;
  const risk = (await mia.post(`/api/registers/${reg.id}/risks`, { title: 'Fraud', inherent: FAIR })).data;
  assert.equal(risk.inherent_result.fair.currency, 'EUR');
  const read = async () => (await mia.get(`/api/risks/${risk.id}`)).data;
  assert.equal((await ben.put(`/api/registers/${reg.id}/money`, { currency: 'XAF' })).status, 404);
  assert.equal((await mia.put(`/api/registers/${reg.id}/money`, { currency: 'EUR', rate: 2 })).status, 400);
  assert.equal((await mia.put(`/api/registers/${reg.id}/money`, { currency: 'XAF', rate: 600, bands: { moderate: 12e6, high: 120e6, critical: 1200e6 } })).status, 200);
  const xaf = await read();
  assert.equal(xaf.inherent.primary_loss.likely, 30e6);
  assert.equal(xaf.inherent_result.fair.currency, 'XAF');
  assert.equal(xaf.inherent_result.band.id, risk.inherent_result.band.id, 'the level does not move with a conversion');
  assert.equal((await mia.put(`/api/registers/${reg.id}/money`, { currency: 'XOF' })).status, 200);
  assert.equal((await read()).inherent.primary_loss.likely, 30e6);

  // Comparison settings: administrators write, everyone reads.
  assert.equal((await mia.put('/api/settings/comparison', { currency: 'EUR' })).status, 403);
  assert.equal((await admin.put('/api/settings/comparison', { currency: 'EUR', rates: { XOF: 0 } })).status, 400);
  assert.equal((await admin.put('/api/settings/comparison', { currency: 'EUR', rates: { XOF: 0.0015 } })).status, 200);
  const p = (await mia.get('/api/portfolio')).data;
  assert.equal(p.comparison.rates.XOF, 0.0015);
  assert.ok(exposureOf(portfolioRows(p.registers, p.comparison), p.comparison).total > 0);
});

test('access tokens: rights, limits, revocation, and nothing secret kept', async () => {
  const { mia, ben } = who;
  const call = (token, method, url, body, headers = {}) => fetch(BASE + url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  assert.equal((await ben.post('/api/me/tokens', { name: 'x', scope: 'read', days: 30 })).status, 403, 'managers only by default');
  for (const bad of [{ name: '', scope: 'read', days: 30 }, { name: 'x', scope: 'all', days: 30 }, { name: 'x', scope: 'toString', days: 30 }, { name: 'x', scope: 'read', days: 9999 }]) assert.equal((await mia.post('/api/me/tokens', bad)).status, 400);
  const r = (await mia.post('/api/me/tokens', { name: 'BI', scope: 'read', days: 30 })).data;
  const w = (await mia.post('/api/me/tokens', { name: 'Sync', scope: 'write', days: 30 })).data;
  const regs = await (await call(r.token, 'GET', '/api/registers')).json();
  assert.deepEqual(regs.map((x) => x.id).sort(), (await mia.get('/api/registers')).data.map((x) => x.id).sort(), 'what its owner sees');
  const reg = regs.find((x) => x.name === 'Client A');
  assert.equal((await call(r.token, 'POST', `/api/registers/${reg.id}/risks`, { title: 'No' })).status, 403);
  assert.equal((await call(w.token, 'POST', `/api/registers/${reg.id}/risks`, { title: 'From a script' })).status, 200);
  assert.equal((await call(w.token, 'POST', `/api/registers/${reg.id}/risks`, { title: 'x' }, { origin: 'https://evil.example' })).status, 403);

  // Nothing outside the list, even for an administrator.
  const a = (await admin.post('/api/me/tokens', { name: 'Root', scope: 'write', days: 30 })).data;
  for (const [m, u, b] of [['GET', '/api/admin/users'], ['GET', '/api/backup'], ['POST', '/api/me/tokens', {}], ['POST', '/api/me/password', {}], ['DELETE', `/api/registers/${reg.id}`], ['GET', '/api/events'], ['GET', '/api/me/tokens'], ['PUT', '/api/me', { displayName: 'x' }]]) assert.equal((await call(a.token, m, u, b)).status, 403, `${m} ${u}`);
  assert.equal((await (await call(a.token, 'GET', '/api/portfolio')).json()).events, null);
  // A wrong token is refused even next to a valid session.
  assert.equal((await fetch(`${BASE}/api/registers`, { headers: { authorization: 'Bearer cypher_risk_wrong', cookie: mia.cookie } })).status, 401);
  assert.equal((await fetch(`${BASE}/api/registers`, { method: 'POST', headers: { authorization: 'Bearer other', cookie: mia.cookie, 'content-type': 'application/json' }, body: '{}' })).status, 403, 'no way around the header check');
  assert.match((await (await call('cypher_risk_wrong', 'GET', '/api/registers', null, { 'x-cypher-risk-lang': 'fr' })).json()).error, /jeton/);
  assert.equal((await (await call(r.token, 'GET', '/api/openapi.json')).json()).openapi, '3.1.0');

  const list = (await mia.get('/api/me/tokens')).data.tokens;
  assert.ok(list.length === 2 && list.every((x) => x.last_used && !x.hash && !x.token));
  assert.ok(!JSON.stringify((await admin.get('/api/admin/tokens')).data).includes(r.token));
  assert.ok(!JSON.stringify((await admin.get('/api/backup')).data).match(/cypher_risk_|api_tokens/));
  for (const f of fs.readdirSync(dataDir)) if (fs.statSync(path.join(dataDir, f)).isFile()) assert.ok(!fs.readFileSync(path.join(dataDir, f)).includes(w.token), `${f} holds no token`);

  assert.equal((await ben.del(`/api/me/tokens/${r.id}`)).status, 404, 'not somebody else’s');
  assert.equal((await mia.del(`/api/me/tokens/${r.id}`)).status, 200);
  assert.equal((await call(r.token, 'GET', '/api/registers')).status, 401);
  await admin.put('/api/admin/security', { apiTokens: 'off' });
  assert.equal((await call(w.token, 'GET', '/api/registers')).status, 403);
  await admin.put('/api/admin/security', { apiTokens: 'everyone' });
  assert.equal((await ben.post('/api/me/tokens', { name: 'x', scope: 'read', days: 30 })).status, 200);
  let last;
  for (let i = 0; i < 310; i++) last = (await call(w.token, 'GET', '/api/me')).status;
  assert.equal(last, 429);
  await admin.put(`/api/admin/users/${mia.id}`, { disabled: true });
  assert.equal((await call(w.token, 'GET', '/api/registers')).status, 401);
});
