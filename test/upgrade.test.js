// The application was called G-Risk up to version 0.1. An installation, a file, a script or a browser from that time
// keeps working: nothing is lost, nothing has to be entered again.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { parseEnv } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './helpers/port.js';
import { adoptDatabase, loadSettings, modernRequest, modernSettings, upgradeSettingsFile } from '../src/server/legacy.js';
import { DailyBackup } from '../src/server/backup.js';
import { reviveMsg } from '../src/core/i18n.js';
import { validateLibrary } from '../src/core/libraries.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const password = `Aa1!${randomBytes(16).toString('hex')}`;
const cleanup = [];
after(async () => {
  for (const f of cleanup.reverse()) await f();
});
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-upgrade-'));
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return dir;
};

/** Starts the server with settings under a prefix. header: the one that a page or a script sends. */
async function start(dataDir, prefix = 'CYPHER_RISK_', header = 'x-cypher-risk') {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GRISK|CYPHER_RISK)_/.test(k)));
  const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...clean, [`${prefix}PORT`]: String(port), [`${prefix}DATA`]: dataDir, [`${prefix}LOG`]: '' }, stdio: 'ignore' });
  const stop = async () => {
    const gone = new Promise((r) => proc.once('exit', r));
    if (proc.exitCode === null && proc.kill()) await gone;
  };
  cleanup.push(stop);
  let up = false;
  for (let i = 0; i < 100 && !up; i++) {
    up = await fetch(`${base}/api/health`).then((r) => r.ok, () => false);
    if (!up) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(up, 'server did not start');
  const jar = { cookie: '' };
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', [header]: '1', cookie: jar.cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    const set = res.headers.getSetCookie()[0];
    if (set) jar.cookie = set.split(';')[0];
    return { status: res.status, data: /^[[{]/.test(text) ? JSON.parse(text) : text };
  };
  return { call, stop, jar, base };
}

test('a G-Risk installation starts under the new name with its data, sessions, tokens and scripts', async () => {
  const dir = tempDir();
  const a = await start(dir);
  assert.equal((await a.call('POST', '/api/auth/setup', { username: 'admin', displayName: 'Ada', orgName: 'Corp', password })).status, 200);
  const reg = (await a.call('POST', '/api/registers', { name: 'Main', methodologyId: 'iso-27005' })).data;
  const risk = (await a.call('POST', `/api/registers/${reg.id}/risks`, { title: 'Kept' })).data;
  assert.equal((await a.call('PUT', '/api/settings/reminders', { enabled: true, days: 9, every: 4 })).status, 200);
  assert.equal((await a.call('POST', '/api/me/tokens', { name: 'script', scope: 'read', days: 30, password })).status, 200);
  const backup = (await a.call('GET', '/api/backup')).data;
  await a.stop();

  // The same folder as version 0.1 left it: old file names, an old token, the old name where it was the default.
  const old = path.join(dir, 'g-risk.db');
  const token = `grisk_${randomBytes(24).toString('base64url')}`;
  {
    const db = new DatabaseSync(path.join(dir, 'cypher-risk.db'));
    db.exec('PRAGMA journal_mode = DELETE');
    db.prepare('UPDATE api_tokens SET hash = ?').run(createHash('sha256').update(token).digest('hex'));
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('mail', JSON.stringify({ host: 'smtp.corp.test', fromName: 'G-Risk' }));
    db.close();
    fs.renameSync(path.join(dir, 'cypher-risk.db'), old);
  }
  const b = await start(dir, 'GRISK_', 'x-grisk');
  assert.ok(!fs.existsSync(old) && fs.existsSync(path.join(dir, 'cypher-risk.db')), 'the database has its new name');
  // A page left open: old cookie, old header.
  b.jar.cookie = a.jar.cookie.replace('cypher_risk_', 'grisk_');
  assert.match(b.jar.cookie, /^grisk_sid=/);
  assert.equal((await b.call('GET', '/api/me')).data.user?.username, 'admin', 'still signed in');
  assert.equal((await b.call('PUT', `/api/risks/${risk.id}`, { version: risk.version, title: 'Kept and edited' })).status, 200, 'the old header is accepted');
  assert.equal((await b.call('GET', `/api/registers/${reg.id}`)).data.risks[0].title, 'Kept and edited');
  const rem = JSON.stringify((await b.call('GET', '/api/settings/reminders')).data);
  assert.match(rem, /"days":9/);
  assert.equal((await b.call('GET', '/api/admin/mail')).data.fromName, 'CYPHER-Risk');
  assert.equal((await b.call('GET', '/api/admin/mail')).data.host, 'smtp.corp.test');
  const api = await fetch(`${b.base}/api/registers`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(api.status, 200, 'an old token still works');
  assert.equal((await api.json())[0].name, 'Main');
  await b.stop();

  // And the password still opens the account after another start, with the new names only.
  const c = await start(dir);
  assert.equal((await c.call('POST', '/api/auth/login', { username: 'admin', password })).status, 200);
  assert.equal((await c.call('GET', `/api/registers/${reg.id}`)).data.risks.length, 1);

  // A backup downloaded from G-Risk is restored in a new installation.
  const named = JSON.parse(JSON.stringify(backup).replaceAll('cypher-risk', 'g-risk').replaceAll('CYPHER-Risk', 'G-Risk'));
  assert.notDeepEqual(named, backup, 'the file carries the name');
  const d = await start(tempDir());
  assert.equal((await d.call('POST', '/api/auth/setup', { username: 'root', displayName: 'Root', password })).status, 200);
  const r = await d.call('POST', '/api/restore', named);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok((await d.call('GET', '/api/registers')).data.some((x) => x.name === 'Main'));
});

test('the database takes its new name with its last changes, and never while the old version runs', () => {
  const dir = tempDir();
  const old = path.join(dir, 'g-risk.db');
  const db = new DatabaseSync(old);
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE x (v); INSERT INTO x VALUES (1)');
  assert.throws(() => adoptDatabase(dir), /Stop it first/);
  assert.ok(fs.existsSync(old), 'left as it was');
  // As after a power cut: the last changes are only in the -wal file.
  const crash = tempDir();
  for (const f of ['g-risk.db', 'g-risk.db-wal']) fs.copyFileSync(path.join(dir, f), path.join(crash, f));
  db.close();
  assert.equal(adoptDatabase(crash), true);
  assert.deepEqual(fs.readdirSync(crash), ['cypher-risk.db']);
  const now = new DatabaseSync(path.join(crash, 'cypher-risk.db'));
  assert.equal(now.prepare('SELECT v FROM x').get().v, 1);
  now.close();
  assert.equal(adoptDatabase(crash), false, 'nothing more to do');
  // Two databases: the one with the new name is in use, the other is left alone.
  fs.copyFileSync(old, path.join(crash, 'g-risk.db'));
  assert.equal(adoptDatabase(crash), false);
  assert.ok(fs.existsSync(path.join(crash, 'g-risk.db')));
});

test('settings: old names are understood, new ones win, and the file is rewritten without changing a value', () => {
  assert.deepEqual(modernSettings({ GRISK_PORT: '1', GRISK_HOST: 'h', CYPHER_RISK_PORT: '2' }), { GRISK_PORT: '1', GRISK_HOST: 'h', CYPHER_RISK_PORT: '2', CYPHER_RISK_HOST: 'h' });

  const dir = tempDir();
  const text = '# Settings of G-Risk (g-risk.env)\r\nGRISK_PORT=4999\r\n# GRISK_LOG=./x.log\r\nGRISK_DATA=/srv/g-risk/GRISK_data\r\nGRISK_PUBLIC_URL="https://g-risk.corp.test"\r\n';
  fs.writeFileSync(path.join(dir, 'g-risk.env'), text);
  // The service still names the new file on its command line, or the old one: both find these settings.
  for (const name of ['cypher-risk.env', 'g-risk.env']) {
    const env = name === 'g-risk.env' ? parseEnv(text) : {};
    assert.equal(loadSettings(dir, env, [`--env-file-if-exists=${name}`]).CYPHER_RISK_PORT, '4999', name);
  }
  assert.equal(upgradeSettingsFile(dir), path.join(dir, 'cypher-risk.env'));
  const now = fs.readFileSync(path.join(dir, 'cypher-risk.env'), 'utf8');
  assert.deepEqual({ ...parseEnv(now) }, { CYPHER_RISK_PORT: '4999', CYPHER_RISK_DATA: '/srv/g-risk/GRISK_data', CYPHER_RISK_PUBLIC_URL: 'https://g-risk.corp.test' });
  assert.match(now, /# CYPHER_RISK_LOG/);
  assert.equal(fs.readFileSync(path.join(dir, 'g-risk.env.old'), 'utf8'), text, 'the old file is kept');
  assert.equal(upgradeSettingsFile(dir), null);
  // A service that was not installed again still asks for the old file.
  assert.equal(loadSettings(dir, {}, ['--env-file-if-exists=g-risk.env']).CYPHER_RISK_PORT, '4999');

  // The command the install scripts run.
  const copy = tempDir();
  for (const p of ['scripts', 'src', 'cypher-risk.env.example', 'package.json']) fs.cpSync(path.join(ROOT, p), path.join(copy, p), { recursive: true });
  fs.writeFileSync(path.join(copy, 'g-risk.env'), text);
  const r = spawnSync(process.execPath, ['scripts/setup.mjs', '--upgrade'], { cwd: copy, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(copy, 'cypher-risk.env')) && fs.existsSync(path.join(copy, 'g-risk.env.old')));
});

test('requests, saved messages, daily copies and library packs of the old name are understood', () => {
  const h = { 'x-grisk': '1', 'x-grisk-lang': 'fr', cookie: 'grisk_sid=abc; other=1; grisk_lang=fr; cypher_risk_lang=en' };
  modernRequest(h);
  assert.equal(h['x-cypher-risk'], '1');
  assert.equal(h['x-cypher-risk-lang'], 'fr');
  assert.match(h.cookie, /cypher_risk_sid=abc/);
  assert.ok(!h.cookie.includes('cypher_risk_lang=fr'), 'a new cookie wins over an old one');
  const plain = { cookie: 'a=1' };
  modernRequest(plain);
  assert.deepEqual(plain, { cookie: 'a=1' });

  const msg = reviveMsg({ key: 'Welcome to G-Risk', params: {} });
  assert.equal(String(msg), 'Welcome to CYPHER-Risk');

  const dir = tempDir();
  fs.mkdirSync(path.join(dir, 'backups'));
  for (const f of ['g-risk-2026-01-02.db', 'cypher-risk-2026-01-03.db', 'g-risk-2026-01-01.db', 'notes.db']) fs.writeFileSync(path.join(dir, 'backups', f), 'x');
  const copies = new DailyBackup({ dataDir: dir, keep: 7 }).list().map((x) => x.name);
  assert.deepEqual(copies, ['cypher-risk-2026-01-03.db', 'g-risk-2026-01-02.db', 'g-risk-2026-01-01.db'], 'by date, not by name');

  const pack = JSON.parse(fs.readFileSync(path.join(ROOT, 'libraries', fs.readdirSync(path.join(ROOT, 'libraries')).find((f) => f.endsWith('.json'))), 'utf8'));
  assert.deepEqual(validateLibrary({ ...pack, format: pack.format.replace('cypher-risk', 'g-risk') }), []);
  assert.notDeepEqual(validateLibrary({ ...pack, format: 'other' }), []);
});
