// End-to-end API test: starts a real server on a temporary database and walks through the main flows.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './helpers/port.js';
import { L, localize } from '../src/core/i18n.js';
import fr from '../src/core/locales/fr.js';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-test-'));
let proc;

class Client {
  constructor() {
    this.cookie = '';
    this.headers = {};
  }
  async req(method, url, body) {
    const res = await fetch(BASE + url, {
      method,
      headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie: this.cookie, ...this.headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, data, headers: res.headers };
  }
  get(u) {
    return this.req('GET', u);
  }
  post(u, b = {}) {
    return this.req('POST', u, b);
  }
  put(u, b = {}) {
    return this.req('PUT', u, b);
  }
  del(u) {
    return this.req('DELETE', u);
  }
}

before(async () => {
  proc = spawn(process.execPath, ['server.js'], { env: { ...process.env, CYPHER_RISK_PORT: String(PORT), CYPHER_RISK_DATA: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] });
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
});

after(async () => {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
  }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const admin = new Client();
const ana = new Client();
const anon = new Client();
const PW = 'Correct-Horse-42!';
let register;
let anaId;

test('first run requires setup, then refuses a second setup', async () => {
  assert.equal((await anon.get('/api/auth/status')).data.setupRequired, true);
  assert.equal((await anon.get('/api/registers')).status, 401);
  const weak = await admin.post('/api/auth/setup', { username: 'admin', password: 'short' });
  assert.equal(weak.status, 400);
  const ok = await admin.post('/api/auth/setup', { username: 'admin', displayName: 'Ada Admin', password: PW, orgName: 'Acme' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await anon.post('/api/auth/setup', { username: 'x2', password: PW })).status, 409);
});

test('the logo and the icon are shown before signing in', async () => {
  for (const f of ['brand/logo-on-light.svg', 'brand/logo-on-dark.svg', 'brand/shield.svg', 'favicon.svg']) {
    const r = await fetch(`${BASE}/${f}`);
    assert.equal(r.status, 200, f);
    assert.equal(r.headers.get('content-type'), 'image/svg+xml');
    assert.match(await r.text(), /^<svg /);
  }
});

test('writes without the CSRF header are refused', async () => {
  const res = await fetch(`${BASE}/api/registers`, { method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
});

test('admin creates a user and a register, then shares it', async () => {
  const u = await admin.post('/api/admin/users', { username: 'ana', displayName: 'Ana Analyst', password: PW, role: 'member', mustChangePassword: false });
  assert.equal(u.status, 200, JSON.stringify(u.data));
  anaId = u.data.id;
  const r = await admin.post('/api/registers', { name: 'Payments', methodologyId: 'ebios-rm' });
  assert.equal(r.status, 200);
  register = r.data;
  // Ana cannot see it before it is shared
  assert.equal((await ana.post('/api/auth/login', { username: 'ana', password: PW })).status, 200);
  assert.equal((await ana.get(`/api/registers/${register.id}`)).status, 404);
  assert.equal((await ana.get('/api/registers')).data.length, 0);
  const share = await admin.put(`/api/registers/${register.id}/members`, { type: 'user', id: anaId, role: 'contributor' });
  assert.equal(share.status, 200);
  assert.equal((await ana.get('/api/registers')).data.length, 1);
  assert.equal((await ana.get('/api/notifications')).data.unread, 1);
});

test('members cannot create registers or reach admin endpoints', async () => {
  assert.equal((await ana.post('/api/registers', { name: 'Nope', methodologyId: 'fair' })).status, 403);
  assert.equal((await ana.get('/api/admin/users')).status, 403);
});

test('risks are scored, versioned and conflicts are detected', async () => {
  const created = await ana.post(`/api/registers/${register.id}/risks`, {
    title: 'Ransomware via supplier VPN',
    owner_id: anaId,
    data: { description: 'Attack through a supplier', risk_origin: 'Organized crime' },
    inherent: { likelihood: 3, gravity: 4 },
  });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const risk = created.data;
  assert.equal(risk.ref, 'R-001');
  assert.equal(risk.inherent_result.band.id, 'high');
  assert.equal(risk.version, 1);

  const v2 = await admin.put(`/api/risks/${risk.id}`, { ...risk, title: 'Ransomware via supplier VPN access', version: 1 });
  assert.equal(v2.status, 200);
  assert.equal(v2.data.version, 2);
  const stale = await ana.put(`/api/risks/${risk.id}`, { ...risk, title: 'Stale edit', version: 1 });
  assert.equal(stale.status, 409);
  assert.match(stale.data.error, /Ada Admin/);
});

test('contributors cannot edit risks they do not own', async () => {
  const other = await admin.post(`/api/registers/${register.id}/risks`, { title: 'Insider fraud', data: { description: 'x' } });
  const res = await ana.put(`/api/risks/${other.data.id}`, { title: 'hijack', version: other.data.version });
  assert.equal(res.status, 403);
  assert.equal((await ana.del(`/api/risks/${other.data.id}`)).status, 403);
});

test('comments notify mentioned people', async () => {
  const risks = (await admin.get(`/api/registers/${register.id}`)).data.risks;
  const before = (await ana.get('/api/notifications')).data.unread;
  const c = await admin.post(`/api/registers/${register.id}/comments`, { riskId: risks[1].id, body: `@[Ana Analyst](${anaId}) can you look at this?` });
  assert.equal(c.status, 200);
  assert.equal((await ana.get('/api/notifications')).data.unread, before + 1);
  const list = await ana.get(`/api/registers/${register.id}/comments?riskId=${risks[1].id}`);
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].user_name, 'Ada Admin');
});

test('reports and exports are produced for viewers', async () => {
  const rep = await ana.get(`/api/registers/${register.id}/report`);
  assert.equal(rep.status, 200);
  assert.match(rep.data, /Risk Assessment Report/);
  assert.match(rep.data, /<svg/);
  assert.match(rep.data, /Acme/);
  const csv = await ana.get(`/api/registers/${register.id}/export?format=csv`);
  assert.match(csv.data, /R-001/);
});

test('each person sees the interface, methodology and messages in their language', async () => {
  const overlay = JSON.parse(fs.readFileSync(new URL('../methodologies/i18n/fr/ebios-rm.json', import.meta.url), 'utf8'));
  const me = await ana.put('/api/me/lang', { lang: 'fr' });
  assert.equal(me.status, 200);
  assert.equal(me.data.lang, 'fr');
  assert.equal((await ana.put('/api/me/lang', { lang: 'xx' })).status, 400);

  // Saved choice applies without any header.
  const reg = (await ana.get(`/api/registers/${register.id}`)).data;
  const phase = reg.methodology.components.process.phases[0];
  assert.equal(phase.name, overlay.phases[phase.id].name);
  const r1 = reg.risks.find((r) => r.ref === 'R-001');
  assert.equal(r1.inherent_result.band.label, overlay.levels.bands.high.label);
  assert.equal((await ana.get('/api/methodologies/ebios-rm')).data.name, overlay.name);

  // Errors and notifications are in French.
  const missing = await ana.get('/api/risks/00000000-0000-0000-0000-000000000000');
  assert.equal(missing.data.error, fr['Risk not found']);
  const notes = (await ana.get('/api/notifications')).data.items;
  const shared = L('{name} gave you {role} access to "{register}"', { name: 'Ada Admin', role: L('contributor'), register: 'Payments' });
  assert.ok(notes.some((n) => n.title === localize('fr', shared)), JSON.stringify(notes.map((n) => n.title)));

  // The language shown on the page wins (header), e.g. right after switching.
  ana.headers = { 'x-cypher-risk-lang': 'en' };
  const english = (await admin.get(`/api/registers/${register.id}`)).data.methodology.components.process.phases[0].name;
  assert.notEqual(english, phase.name);
  assert.equal((await ana.get(`/api/registers/${register.id}`)).data.methodology.components.process.phases[0].name, english);
  assert.equal((await ana.get('/api/risks/00000000-0000-0000-0000-000000000000')).data.error, 'Risk not found');
  ana.headers = {};

  // Reports can be produced in either language.
  const repFr = await ana.get(`/api/registers/${register.id}/report?lang=fr`);
  assert.match(repFr.data, /<html lang="fr"/);
  const repEn = await ana.get(`/api/registers/${register.id}/report?lang=en`);
  assert.match(repEn.data, /<html lang="en"/);
  assert.match(repEn.data, /Risk Assessment Report/);

  // Before signing in, the browser's languages decide.
  anon.headers = { 'accept-language': 'fr-FR,fr;q=0.9' };
  const bad = await anon.post('/api/auth/login', { username: 'nobody-here', password: 'wrong-password-1' });
  assert.equal(bad.data.error, fr['Incorrect username or password']);
  anon.headers = {};
  assert.equal((await ana.put('/api/me/lang', { lang: null })).data.lang, null);
});

test('failed logins lock the account temporarily', async () => {
  const c = new Client();
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/login', { username: 'ana', password: 'wrong-password' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { username: 'ana', password: PW })).status, 429);
});

test('unexpected Host headers are refused', async () => {
  const res = await new Promise((resolve) => {
    import('node:http').then(({ request }) => {
      const r = request({ host: '127.0.0.1', port: PORT, path: '/api/health', headers: { host: 'evil.example', connection: 'close' } }, (res) => {
        res.resume();
        res.on('end', () => resolve(res));
      });
      r.on('error', () => {});
      r.end();
    });
  });
  assert.equal(res.statusCode, 421);
});
