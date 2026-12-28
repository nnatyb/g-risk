// Moving to another computer with a downloaded backup, the daily copies, the demo register and compressed answers.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_COMPANIES } from '../src/core/demo.js';
import { LAYOUTS, cleanLayout } from '../src/core/portfolio.js';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { freePort } from './helpers/port.js';
import { DailyBackup } from '../src/server/backup.js';
import { riskTasks } from '../src/core/mindmaps.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const password = () => `Aa1!${randomBytes(16).toString('hex')}`;
const cleanup = [];
after(async () => {
  for (const f of cleanup.reverse()) await f();
});

const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-backup-'));
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return dir;
};

async function startServer() {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, CYPHER_RISK_PORT: String(port), CYPHER_RISK_DATA: tempDir(), CYPHER_RISK_LOG: '' }, stdio: 'ignore' });
  cleanup.push(async () => {
    const exited = new Promise((r) => proc.once('exit', r));
    if (proc.exitCode === null && proc.kill()) await exited;
  });
  let up = false;
  for (let i = 0; i < 100 && !up; i++) {
    up = await fetch(`${base}/api/health`).then((r) => r.ok, () => false);
    if (!up) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(up, 'server did not start');
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (url === '/api/auth/setup') cookie = res.headers.get('set-cookie').split(';')[0];
    return { status: res.status, headers: res.headers, data: /^[[{]/.test(text) ? JSON.parse(text) : text };
  };
  assert.equal((await call('POST', '/api/auth/setup', { username: 'admin', displayName: 'Ada', password: password() })).status, 200);
  return { call, base };
}

test('a backup restored on another computer keeps owners, groups, access and settings, without any secret', async () => {
  const a = (await startServer()).call;
  const secret = `secret-${randomBytes(8).toString('hex')}`;
  const user = (username, role) => a('POST', '/api/admin/users', { username, displayName: `Name ${username}`, email: `${username}@corp.test`, role, password: password() });
  const bea = (await user('bea', 'member')).data;
  const carl = (await user('carl', 'admin')).data;
  assert.ok(bea.id && carl.id);
  const group = (await a('POST', '/api/admin/groups', { name: 'Finance' })).data;
  assert.equal((await a('POST', `/api/admin/groups/${group.id}/members`, { userId: bea.id })).status, 200);
  const reg = (await a('POST', '/api/registers', { name: 'Main', methodologyId: 'iso-27005' })).data;
  const risk = (await a('POST', `/api/registers/${reg.id}/risks`, { title: 'Owned by Bea', owner_id: bea.id })).data;
  assert.equal(risk.owner_id, bea.id);
  assert.equal((await a('PUT', `/api/registers/${reg.id}/members`, { type: 'group', id: group.id, role: 'editor' })).status, 200);
  assert.equal((await a('PUT', '/api/settings/ai', { provider: 'openai-compatible', baseUrl: 'https://ai.corp.test/v1', model: 'm', apiKey: secret })).status, 200);
  const provider = await a('POST', '/api/admin/providers', { type: 'ldap', name: 'Corp', enabled: true, config: { url: 'ldaps://dc.corp.test', baseDn: 'DC=corp', bindDn: 'CN=svc', userFilter: '(uid={username})', bindPassword: secret } });
  assert.equal(provider.status, 200, JSON.stringify(provider.data));

  const backup = (await a('GET', '/api/backup')).data;
  assert.ok(!JSON.stringify(backup).includes(secret), 'no secret in the file');

  const b = (await startServer()).call;
  const r = await b('POST', '/api/restore', backup);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.accounts.map((x) => [x.name, x.local, x.wasAdmin]).sort(), [['Name bea', true, false], ['Name carl', true, true]]);
  assert.deepEqual(r.data.settings.map((x) => x.kind).sort(), ['ai', 'sign-in']);

  const users = (await b('GET', '/api/admin/users')).data;
  assert.equal(users.filter((u) => u.username === 'admin').length, 1, 'the administrator of this installation stays alone');
  assert.equal(users.find((u) => u.username === 'carl').role, 'manager', 'a file never makes an administrator');
  const there = (await b('GET', `/api/registers/${reg.id}`)).data;
  assert.equal(there.risks[0].owner_id, users.find((u) => u.username === 'bea').id);
  assert.ok(there.members.some((m) => m.principal_type === 'group' && m.name === 'Finance' && m.role === 'editor'));
  const here = users.find((u) => u.username === 'admin').id;
  assert.ok(there.members.some((m) => m.principal_id === here && m.role === 'owner'), 'same user name, same person');
  const restoredProvider = (await b('GET', '/api/admin/providers')).data[0];
  assert.deepEqual([restoredProvider.id, Boolean(restoredProvider.enabled)], [provider.data.id, false]);
  assert.equal((await b('POST', '/api/auth/login', { username: 'bea', password: '' })).status >= 400, true);

  assert.equal((await b('GET', '/api/settings/ai')).data.settings.provider, 'none', 'AI stays off until an administrator turns it on');

  // A second time nothing is created again, and settings made here are left alone.
  const again = await b('POST', '/api/restore', backup);
  assert.deepEqual([again.data.accounts.length, again.data.settings.length], [0, 0]);
});

test('the daily copy is a complete database, made once a day, and old ones are removed', () => {
  const dataDir = tempDir();
  const db = new DatabaseSync(path.join(dataDir, 'cypher-risk.db'));
  db.exec("CREATE TABLE x (v TEXT); INSERT INTO x VALUES ('kept')");
  const daily = new DailyBackup({ db, dataDir, keep: 2 });
  const day = (d) => new Date(2026, 0, d, 12);
  assert.equal(daily.run(day(1)), 'cypher-risk-2026-01-01.db');
  assert.equal(daily.run(day(1)), null);
  fs.writeFileSync(path.join(dataDir, 'backups', 'mine.db'), 'not ours');
  daily.run(day(2));
  daily.run(day(3));
  assert.deepEqual(daily.list().map((f) => f.name), ['cypher-risk-2026-01-03.db', 'cypher-risk-2026-01-02.db']);
  assert.ok(fs.existsSync(path.join(dataDir, 'backups', 'mine.db')), 'other files are left alone');
  const copy = new DatabaseSync(path.join(dataDir, 'backups', 'cypher-risk-2026-01-03.db'));
  assert.equal(copy.prepare('SELECT v FROM x').get().v, 'kept');
  copy.close();
  db.close();
  assert.equal(new DailyBackup({ db: null, dataDir, keep: 0 }).run(), null);
});

test('the demo register has risks at every stage, and large answers are compressed', async () => {
  const { call } = await startServer();
  const reg = await call('POST', '/api/registers/demo', {});
  assert.equal(reg.status, 200, JSON.stringify(reg.data));
  const full = await call('GET', `/api/registers/${reg.data.id}`);
  assert.equal(full.headers.get('content-encoding'), 'gzip');
  assert.equal(full.data.risks.length, 10);
  assert.ok(full.data.risks.every((r) => r.inherent_result?.complete));
  assert.ok(full.data.risks.some((r) => r.treatment.actions?.length && r.residual_result?.complete));
  const reviewed = full.data.risks.find((r) => r.status === 'monitoring');
  assert.equal(riskTasks(reviewed, full.data.methodology).find((x) => x.id === 'plan').status, 'done', 'finished actions are not overdue');

  // The other companies, each with another method, its assets, indicators and frameworks.
  const methods = new Set([full.data.methodology.id]);
  for (const company of Object.keys(DEMO_COMPANIES).filter((k) => k !== 'shop')) {
    const made = await call('POST', '/api/registers/demo', { company });
    assert.equal(made.status, 200, `${company}: ${JSON.stringify(made.data)}`);
    const r = (await call('GET', `/api/registers/${made.data.id}`)).data;
    assert.equal(r.risks.length, DEMO_COMPANIES[company].risks.length);
    assert.ok(r.risks.every((x) => x.inherent_result?.complete), company);
    assert.ok(r.risks.every((x) => !/accept|retain/.test(x.treatment?.option ?? '')), `${company}: actions go with a treatment that reduces`);
    assert.equal(r.assetRegister.assets.length, DEMO_COMPANIES[company].assets.length);
    assert.equal(r.assetRegister.assets.filter((a) => a.criticality > 0 || a.criticality?.value > 0).length, r.assetRegister.assets.length, company);
    methods.add(r.methodology.id);
  }
  assert.equal(methods.size, 4);
  assert.equal((await call('POST', '/api/registers/demo', { company: 'constructor' })).status, 400);
  const p = (await call('GET', '/api/portfolio')).data;
  assert.equal(p.indicators.length, 8);
  assert.ok(p.indicators.some((x) => x.state === 'alert') && p.indicators.some((x) => x.state === 'ok'));
  assert.equal(p.compliance.length, 6);
  assert.ok(p.compliance.every((x) => x.score > 0 && x.score < 100), JSON.stringify(p.compliance.map((x) => x.score)));
  for (const l of Object.values(LAYOUTS)) assert.deepEqual(cleanLayout(l.widgets), l.widgets);
});
