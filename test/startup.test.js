// CYPHER-Risk never stops without saying why: each cause has its code, exit code and message, and the data stays as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_VERSION, openDatabase } from '../src/server/db.js';
import { createSelfSignedCertificate } from '../src/server/selfsigned.js';
import { PROBLEMS, explain, problemOf } from '../src/server/startup.js';
import { redact } from '../scripts/manage.mjs';
import { freePort } from './helpers/port.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GRISK|CYPHER_RISK)_/.test(k)));

async function home(t, settings = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-home-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const port = await freePort();
  fs.writeFileSync(path.join(dir, 'cypher-risk.env'), Object.entries({ PORT: port, HOST: '127.0.0.1', DATA: './data', LOG: './logs/app.log', ...settings }).map(([k, v]) => `CYPHER_RISK_${k}=${v}\n`).join(''));
  return { dir, port, env: { ...clean, CYPHER_RISK_HOME: dir } };
}
const args = (h) => [`--env-file-if-exists=${path.join(h.dir, 'cypher-risk.env')}`, 'server.js'];
const start = (h, extra = {}) => spawnSync(process.execPath, args(h), { cwd: ROOT, env: { ...h.env, ...extra }, encoding: 'utf8', timeout: 20_000 });
const manage = (h, ...a) => spawnSync(process.execPath, ['scripts/manage.mjs', ...a, '--json'], { cwd: ROOT, env: h.env, encoding: 'utf8' });
async function running(h, use) {
  const p = spawn(process.execPath, args(h), { cwd: ROOT, env: { ...h.env, CYPHER_RISK_STOP_ON_INPUT_END: '1' }, stdio: ['pipe', 'ignore', 'inherit'] });
  const gone = new Promise((r) => p.once('exit', r));
  try {
    assert.equal(manage(h, 'wait', '--seconds', '15').status, 0);
    await use(p);
  } finally {
    p.stdin.end();
    assert.equal(await gone, 0, 'closing the input stops it properly');
  }
}
function stopsWith(h, id, extra) {
  const r = start(h, extra);
  assert.equal(r.status, PROBLEMS[id].exit, r.stdout + r.stderr);
  assert.ok(r.stderr.includes(`(${PROBLEMS[id].code})`), r.stderr);
  assert.doesNotMatch(r.stderr, /\n\s+at /, 'no program code in the message');
  const p = JSON.parse(manage(h, 'problem').stdout);
  assert.equal(p.id, id);
  assert.ok(fs.readFileSync(path.join(h.dir, 'logs', 'app.log'), 'utf8').includes(PROBLEMS[id].code), 'the log says it too');
  return r;
}

test('every problem has its own codes and complete texts in both languages', () => {
  const codes = Object.values(PROBLEMS);
  assert.equal(new Set(codes.map((p) => p.code)).size, codes.length);
  assert.equal(new Set(codes.filter((p) => p.exit).map((p) => p.exit)).size, codes.filter((p) => p.exit).length);
  const names = (list) => list.join().match(/\{\w+\}/g)?.sort().join() ?? '';
  for (const [id, p] of Object.entries(PROBLEMS)) {
    assert.equal(p.en.length, 3, id);
    assert.equal(names(p.en), names(p.fr), id);
    assert.ok(!p.exit || (p.exit > 69 && p.exit < 90), 'away from the codes of Node.js and of signals');
    assert.ok(explain(id, {}, 'fr').fix);
  }
  assert.equal(problemOf({ code: 'ENOSPC', message: '' }), 'diskFull');
  assert.equal(problemOf({ errstr: 'database or disk is full', message: 'x' }), 'diskFull');
  assert.equal(problemOf({ message: 'attempt to write a readonly database' }), 'dataDenied');
  assert.equal(problemOf({ message: 'database is locked' }), 'dataLocked');
});

test('a port already in use', async (t) => {
  const h = await home(t);
  const srv = net.createServer().listen(h.port, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  t.after(() => srv.close());
  stopsWith(h, 'portUsed');
  const fr = start(h, { CYPHER_RISK_LANG: 'fr' });
  assert.match(fr.stderr, /est déjà utilisé/);
});

test('settings and network addresses that cannot work', async (t) => {
  stopsWith(await home(t, { PORT: '99999' }), 'settings');
  stopsWith(await home(t, { PUBLIC_URL: 'not an address' }), 'settings');
  stopsWith(await home(t, { HOST: '203.0.113.7' }), 'address');
});

test('a damaged database, one from a newer version, and one in use', async (t) => {
  const damaged = await home(t);
  fs.mkdirSync(path.join(damaged.dir, 'data'));
  const file = path.join(damaged.dir, 'data', 'cypher-risk.db');
  const junk = crypto.randomBytes(20_000);
  fs.writeFileSync(file, junk);
  stopsWith(damaged, 'dataDamaged');
  assert.ok(fs.readFileSync(file).equals(junk), 'the damaged file is left as it is');

  const newer = await home(t);
  openDatabase(path.join(newer.dir, 'data')).close();
  const db = new DatabaseSync(path.join(newer.dir, 'data', 'cypher-risk.db'));
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, DATA_VERSION);
  db.exec(`PRAGMA user_version = ${DATA_VERSION + 1}`);
  db.close();
  stopsWith(newer, 'dataNewer');

  const locked = await home(t);
  openDatabase(path.join(locked.dir, 'data')).close();
  const other = new DatabaseSync(path.join(locked.dir, 'data', 'cypher-risk.db'));
  other.exec('PRAGMA journal_mode = DELETE; PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE');
  stopsWith(locked, 'dataLocked');
  other.close();
});

test('a data folder that cannot be written', async (t) => {
  const h = await home(t);
  fs.writeFileSync(path.join(h.dir, 'data'), ''); // a file where the folder should be: refused on every system, even to root
  const r = start(h);
  assert.notEqual(r.status, 0);
  if (process.platform !== 'win32' && process.getuid() !== 0) {
    const ro = await home(t);
    fs.mkdirSync(path.join(ro.dir, 'data'), { mode: 0o500 });
    stopsWith(ro, 'dataDenied');
  }
});

test('certificates: missing, not matching, and expired (it still starts, and renews one made by the setup)', async (t) => {
  stopsWith(await home(t, { TLS_CERT: './certs/a.crt', TLS_KEY: './certs/a.key' }), 'certMissing');
  const h = await home(t, { TLS_CERT: './a.crt', TLS_KEY: './a.key' });
  const [a, b] = [createSelfSignedCertificate({ names: ['localhost'] }), createSelfSignedCertificate({ names: ['localhost'] })];
  fs.writeFileSync(path.join(h.dir, 'a.crt'), a.cert);
  fs.writeFileSync(path.join(h.dir, 'a.key'), b.key);
  stopsWith(h, 'certInvalid');
  const old = createSelfSignedCertificate({ names: ['localhost'], days: 10, now: new Date(Date.now() - 20 * 86400_000) });
  // The same under the name of an organization: CYPHER-Risk may not replace that one.
  const der = Buffer.from(old.cert.replace(/-----[^-]+-----|\s/g, ''), 'base64').toString('latin1').replaceAll('CYPHER-Risk (temporary', 'Corporation (not ours,');
  fs.writeFileSync(path.join(h.dir, 'a.crt'), `-----BEGIN CERTIFICATE-----\n${Buffer.from(der, 'latin1').toString('base64')}\n-----END CERTIFICATE-----\n`);
  fs.writeFileSync(path.join(h.dir, 'a.key'), old.key);
  await running(h, () => assert.match(fs.readFileSync(path.join(h.dir, 'logs', 'app.log'), 'utf8'), /CR-303/));
  assert.ok(!fs.existsSync(path.join(h.dir, 'data', 'certificate')));
  fs.writeFileSync(path.join(h.dir, 'a.crt'), old.cert);
  fs.rmSync(path.join(h.dir, 'logs'), { recursive: true });
  await running(h, () => assert.doesNotMatch(fs.readFileSync(path.join(h.dir, 'logs', 'app.log'), 'utf8'), /CR-303/));
  assert.ok(fs.existsSync(path.join(h.dir, 'data', 'certificate', 'server.crt')));
});

test('an installed copy: settings, data, copies and support file live outside the program', async (t) => {
  const h = await home(t);
  await running(h, async () => {
    const base = `http://127.0.0.1:${h.port}`;
    const res = await fetch(`${base}/api/auth/setup`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-cypher-risk': '1' }, body: JSON.stringify({ username: 'admin', displayName: 'Ada Secretname', password: `Aa1!${crypto.randomBytes(12).toString('hex')}` }) });
    assert.equal(res.status, 200);
    assert.notEqual(manage(h, 'backup', '--to', path.join(h.dir, 'no')).status, 0, 'no copy of files in use');
  });
  assert.equal(JSON.parse(manage(h, 'status').stdout).running, false);
  assert.equal(JSON.parse(manage(h, 'problem').stdout), null, 'a good start forgets the earlier problem');
  const copy = path.join(h.dir, 'copy');
  assert.equal(manage(h, 'backup', '--to', copy).status, 0);
  const file = path.join(h.dir, 'data', 'cypher-risk.db');
  fs.writeFileSync(file, 'broken');
  assert.equal(manage(h, 'restore', '--from', copy).status, 0);
  const db = new DatabaseSync(file);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 1);
  db.close();

  // Taking over that copy from another folder.
  const other = await home(t);
  fs.rmSync(path.join(other.dir, 'cypher-risk.env'));
  const r = manage(other, 'import', '--from', h.dir, '--log', './logs/app.log');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).tables.users, 1);
  assert.match(fs.readFileSync(path.join(other.dir, 'cypher-risk.env'), 'utf8'), new RegExp(`PORT=${h.port}`));
  assert.notEqual(manage(other, 'import', '--from', h.dir).status, 0, 'never over existing data');

  fs.appendFileSync(path.join(h.dir, 'logs', 'app.log'), 'code ABCD-EFGH-JK23 for ada@corp.example from 10.1.2.3 password=hunter2\n');
  fs.appendFileSync(path.join(h.dir, 'cypher-risk.env'), 'CYPHER_RISK_TLS_PFX_PASSWORD=topsecret\n');
  const support = path.join(h.dir, 'support.txt');
  assert.equal(manage(h, 'support', '--out', support).status, 0);
  const text = fs.readFileSync(support, 'utf8');
  for (const secret of ['ABCD-EFGH', 'ada@', '10.1.2.3', 'hunter2', 'topsecret', 'Secretname', os.hostname()]) assert.ok(!text.includes(secret), secret);
  assert.match(text, /users 1/);
  assert.equal(redact('Authorization: Bearer abcdefghijkl'), 'Authorization: <hidden> <hidden>');
});
