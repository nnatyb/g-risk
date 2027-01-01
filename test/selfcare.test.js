// CYPHER-Risk runs without anyone looking after it: copies that are checked, space, certificate, crashes, a program that
// hangs, and the move from a Linux inside Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { tar } from '../packaging/lib/archives.mjs';
import { contents, recover } from '../scripts/manage.mjs';
import { Linux, unpack } from '../scripts/wsl.mjs';
import { DailyBackup } from '../src/server/backup.js';
import { Care, VERY_LOW_DISK } from '../src/server/care.js';
import { Certificate } from '../src/server/certificate.js';
import { LogFile } from '../src/server/log.js';
import { openDatabase } from '../src/server/db.js';
import { createSelfSignedCertificate } from '../src/server/selfsigned.js';
import { PROBLEMS } from '../src/server/startup.js';
import { freePort } from './helpers/port.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const WSL = path.join(import.meta.dirname, 'helpers', 'fake-wsl.mjs');
const DAY = 86400_000;
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GRISK|CYPHER_RISK)_/.test(k)));
const open = [];
const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-care-'));
  t.after(() => {
    for (const db of open.splice(0)) if (db.isOpen) db.close(); // Windows cannot remove an open file
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  return dir;
};
const until = async (what, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await what()) return;
  assert.fail(`waited too long: ${what}`);
};
const quiet = (t) => { for (const k of ['log', 'warn', 'error']) t.mock.method(console, k, () => {}); };

function care(t, { free = 50e9, db, certificate, now } = {}) {
  const dataDir = folder(t);
  const d = db ?? openDatabase(dataDir);
  open.push(d);
  const sent = [];
  const disk = { free };
  const backups = new DailyBackup({ db: d, dataDir, keep: 3 });
  const make = () => new Care({ dataDir, backups, certificate, now, admins: () => ['a'], notifier: { send: (to, n) => sent.push(n) }, free: () => disk.free });
  return { dataDir, db: d, backups, sent, disk, make };
}

test('a daily copy only counts once it was opened and compared, and never fills the disk', (t) => {
  quiet(t);
  const c = care(t);
  const k = c.make();
  k.run();
  assert.equal(c.backups.list().length, 1);
  assert.match(String(k.report().find((x) => x.id === 'backup').text), /complete/);
  // The next day there is no room: no copy, no remains, and the administrators know.
  const file = c.backups.list()[0].name;
  fs.renameSync(path.join(c.backups.dir, file), path.join(c.backups.dir, file.replace(/\d{4}-\d\d-\d\d/, '2020-01-01')));
  c.disk.free = 10e6;
  k.run();
  k.run();
  assert.deepEqual(fs.readdirSync(c.backups.dir).filter((f) => !f.includes('2020-01-01')), []);
  assert.deepEqual(c.sent.map((n) => n.type), ['care', 'care'], 'once for the disk and once for the copy, not every hour');
  // Space again: everything is done without anyone.
  c.disk.free = 50e9;
  k.run();
  assert.equal(c.backups.list().length, 2);
  assert.ok(k.report().every((x) => x.level === 'ok'));
  c.disk.free = VERY_LOW_DISK - 1;
  k.run();
  assert.equal(c.sent.length, 3, 'a new shortage is told again');
});

test('a sudden stop is noticed at the next start, a proper one is not, and a cut file does no harm', (t) => {
  const c = care(t);
  c.make().started();
  const second = c.make();
  assert.ok(second.suddenStop);
  second.started();
  second.stopped();
  assert.equal(c.make().suddenStop, null);
  fs.writeFileSync(path.join(c.dataDir, 'care.json'), '{"running":"20');
  assert.equal(c.make().suddenStop, null);
});

test('after a sleep everything that was missed is done at once', (t) => {
  quiet(t);
  let now = Date.now();
  const c = care(t, { now: () => now });
  const k = c.make();
  let caughtUp = 0;
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  k.start([() => { throw new Error('one of them fails'); }, () => caughtUp++]);
  now += 30_000;
  assert.equal(k.look(), false);
  now += 9 * 3600_000;
  assert.equal(k.look(), true);
  assert.equal(caughtUp, 1);
  assert.equal(c.backups.list().length, 1);
});

test('our own certificate is renewed before it ends; one from an organization is only watched', (t) => {
  quiet(t);
  const dir = folder(t);
  const write = (name, made) => { fs.writeFileSync(path.join(dir, `${name}.crt`), made.cert); fs.writeFileSync(path.join(dir, `${name}.key`), made.key); return { cert: path.join(dir, `${name}.crt`), key: path.join(dir, `${name}.key`), dataDir: path.join(dir, 'data') }; };
  const names = ['localhost', 'risk.corp.test', '192.0.2.7'];
  const files = write('own', createSelfSignedCertificate({ names, days: 20 }));
  const c = new Certificate(files);
  c.load();
  assert.ok(c.current.own);
  const made = c.renew();
  assert.ok(made && c.daysLeft > 300);
  assert.deepEqual(made.names, names);
  assert.equal(c.renew(), null, 'not twice');
  // The next start takes the renewed one, even long after the first has expired.
  const later = new Certificate({ ...files, now: () => new Date(Date.now() + 100 * DAY) });
  assert.equal(later.load().cert, made.cert);
  // A pair cut in the middle is not used.
  fs.writeFileSync(path.join(files.dataDir, 'certificate', 'server.key'), createSelfSignedCertificate({ names, days: 9 }).key);
  assert.notEqual(new Certificate(files).load().cert, made.cert);

  // Issued by someone else: the name of the organization is not ours.
  const theirs = new Certificate(write('theirs', createSelfSignedCertificate({ names, days: 20 })));
  theirs.load();
  theirs.current.own = false;
  assert.equal(theirs.renew(), null);
  const k = care(t, { certificate: theirs }).make();
  assert.equal(k.report().find((x) => x.id === 'certificate').level, 'warn');
});

test('the log is renamed once it is large, also in the middle of a run', (t) => {
  const file = path.join(folder(t), 'logs', 'a.log');
  const log = new LogFile(file, { max: 2000 });
  for (let i = 0; i < 100; i++) log.write(`line ${i} ${'x'.repeat(50)}`);
  assert.ok(fs.statSync(file).size < 2200 && fs.existsSync(`${file}.old`));
  assert.match(fs.readFileSync(file, 'utf8'), /line 99 /);
});

test('the watchdog ends a program that hangs, and leaves a busy or sleeping one alone', async (t) => {
  const log = path.join(folder(t), 'w.log');
  const code = (rest) => `import { startWatchdog } from ${JSON.stringify(new URL('../src/server/watchdog.js', import.meta.url).href)}; startWatchdog({ every: 100, looks: 8, log: ${JSON.stringify(log)} }); ${rest}`;
  const run = (rest) => spawnSync(process.execPath, ['--input-type=module', '-e', code(rest)], { encoding: 'utf8', timeout: 20_000 });
  const hangs = run('setTimeout(() => { for (;;); }, 300);');
  assert.notEqual(hangs.status, 0);
  assert.match(fs.readFileSync(log, 'utf8'), /did not answer any more/);
  fs.rmSync(log);
  const busy = run('let n = 0; const i = setInterval(() => { const e = Date.now() + 200; while (Date.now() < e); if (++n > 8) { clearInterval(i); process.exit(0); } }, 20);');
  assert.equal(busy.status, 0, busy.stderr);
  assert.ok(!fs.existsSync(log));
});

test('a server with a certificate that has expired renews it at the start; killed, it loses nothing and starts again', async (t) => {
  const dir = folder(t);
  const port = await freePort();
  const old = createSelfSignedCertificate({ names: ['localhost', '127.0.0.1'], days: 5, now: new Date(Date.now() - 30 * DAY) });
  fs.mkdirSync(path.join(dir, 'certs'));
  fs.writeFileSync(path.join(dir, 'certs/a.crt'), old.cert);
  fs.writeFileSync(path.join(dir, 'certs/a.key'), old.key);
  const env = { ...clean, CYPHER_RISK_HOME: dir, CYPHER_RISK_PORT: String(port), CYPHER_RISK_HOST: '127.0.0.1', CYPHER_RISK_DATA: './data', CYPHER_RISK_LOG: './logs/a.log', CYPHER_RISK_TLS_CERT: './certs/a.crt', CYPHER_RISK_TLS_KEY: './certs/a.key', CYPHER_RISK_STOP_ON_INPUT_END: '1' };
  const ask = (p, { method = 'GET', body, cookie = '' } = {}) => new Promise((ok, no) => {
    const r = https.request({ host: '127.0.0.1', port, path: p, method, rejectUnauthorized: false, headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie } }, (res) => {
      const cert = res.socket.getPeerCertificate();
      let s = '';
      res.on('data', (d) => (s += d)).on('end', () => ok({ status: res.statusCode, data: JSON.parse(s), cert, cookie: res.headers['set-cookie']?.[0].split(';')[0] }));
    });
    r.on('error', no);
    r.end(body && JSON.stringify(body));
  });
  let p;
  const start = async () => {
    p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['pipe', 'ignore', 'pipe'] });
    await until(() => ask('/api/health').then((r) => r.status === 200, () => false));
  };
  await start();
  t.after(() => p.exitCode === null && p.kill('SIGKILL'));
  assert.ok(new Date((await ask('/api/health')).cert.valid_to) > new Date(Date.now() + 300 * DAY));
  const password = `Aa1!${crypto.randomBytes(12).toString('hex')}`;
  const { cookie } = await ask('/api/auth/setup', { method: 'POST', body: { username: 'admin', displayName: 'Ada', password } });
  // Killed while it writes: every register whose creation was confirmed is there afterwards.
  const confirmed = [];
  const writing = (async () => {
    for (let i = 0; ; i++) {
      const r = await ask('/api/registers', { method: 'POST', body: { name: `R${i}`, methodologyId: 'iso-27005' }, cookie });
      if (r.status === 200 || r.status === 201) confirmed.push(r.data.id);
    }
  })().catch(() => {});
  await until(() => confirmed.length >= 5);
  const gone = new Promise((r) => p.once('exit', r));
  p.kill('SIGKILL');
  await Promise.all([gone, writing]);
  await start();
  const there = new Set((await ask('/api/registers', { cookie })).data.map((r) => r.id));
  assert.deepEqual(confirmed.filter((id) => !there.has(id)), []);
  const s = (await ask('/api/system', { cookie })).data;
  assert.ok(s.care.items.some((x) => x.id === 'stop'), 'the sudden stop is shown');
  assert.ok(s.care.items.every((x) => typeof x.text === 'string' && x.text.length > 10));
  const end = new Promise((r) => p.once('exit', r));
  p.stdin.end();
  assert.equal(await end, 0);
});

test('a damaged database goes back to the latest copy that is complete, and nothing is deleted', (t) => {
  const home = folder(t);
  const data = path.join(home, 'data');
  fs.writeFileSync(path.join(home, 'cypher-risk.env'), 'CYPHER_RISK_DATA=./data\n');
  const db = openDatabase(data);
  db.exec("CREATE TABLE marker (v TEXT); INSERT INTO marker VALUES ('good')");
  new DailyBackup({ db, dataDir: data, keep: 3 }).run(new Date('2026-05-01T12:00:00Z'));
  db.close();
  assert.throws(() => recover(home), /not damaged/);
  fs.writeFileSync(path.join(data, 'backups', 'cypher-risk-2026-05-02.db'), 'cut by a full disk');
  const broken = Buffer.alloc(20_000, 'x');
  fs.writeFileSync(path.join(data, 'cypher-risk.db'), broken);
  const r = recover(home);
  assert.equal(r.day, '2026-05-01');
  assert.equal(contents(path.join(data, 'cypher-risk.db')).tables.marker, 1);
  assert.deepEqual(fs.readFileSync(path.join(r.aside, 'cypher-risk.db')), broken);
});

test('the service files know the causes that starting again cannot cure', () => {
  const permanent = Object.values(PROBLEMS).filter((p) => p.exit && !p.again).map((p) => p.exit).sort((a, b) => a - b).join(' ');
  assert.match(fs.readFileSync(path.join(ROOT, 'deploy/cypher-risk.service'), 'utf8'), new RegExp(`^RestartPreventExitStatus=${permanent}\\r?$`, 'm'));
});

// ---------- the move from a Linux inside Windows ----------
function linux(t, { fail = '' } = {}) {
  const root = folder(t);
  const home = path.join(root, 'opt');
  fs.mkdirSync(path.join(home, 'data', 'packs'), { recursive: true });
  fs.writeFileSync(path.join(home, 'server.js'), '');
  fs.writeFileSync(path.join(home, 'package.json'), '{"version":"0.2.0"}');
  const made = createSelfSignedCertificate({ names: ['localhost'] });
  fs.mkdirSync(path.join(home, 'certs'));
  fs.writeFileSync(path.join(home, 'certs', 'old.crt'), made.cert);
  fs.writeFileSync(path.join(home, 'certs', 'old.key'), made.key);
  fs.writeFileSync(path.join(home, 'cypher-risk.env'), 'CYPHER_RISK_PORT=4999\nCYPHER_RISK_HOST=0.0.0.0\nCYPHER_RISK_DATA=./data\nCYPHER_RISK_PUBLIC_URL=https://localhost:4999\nCYPHER_RISK_LOG=./data/x.log\nCYPHER_RISK_TLS_CERT=./certs/old.crt\nCYPHER_RISK_TLS_KEY=./certs/old.key\n');
  fs.writeFileSync(path.join(home, 'data', 'packs', 'é à.json'), '{}');
  fs.writeFileSync(path.join(home, 'data', 'secret.key'), crypto.randomBytes(5000));
  fs.writeFileSync(path.join(home, 'data', `${'long'.repeat(30)}.bin`), crypto.randomBytes(1_500_000));
  const db = openDatabase(path.join(home, 'data'));
  db.exec("CREATE TABLE big (n INTEGER, r REAL, t TEXT, b BLOB); INSERT INTO big VALUES (9007199254740993, 1.5, 'é', x'00ff'), (NULL, NULL, '', x'')");
  open.push(db);
  fs.writeFileSync(path.join(root, 'unit.json'), JSON.stringify({ unit: 'cypher-risk', home, node: 'node', env: 'cypher-risk.env' }));
  fs.writeFileSync(path.join(root, 'pid'), '999999');
  fs.writeFileSync(path.join(root, 'enabled'), '');
  process.env.FAKE_LINUX = root;
  process.env.FAKE_LINUX_FAIL = fail;
  const has = (f) => fs.existsSync(path.join(root, f));
  return { root, home, db, has, it: new Linux('Ubuntu', { program: WSL }) };
}
const filesIn = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).sort().join('\n');

test('the move from Linux copies and compares everything, and leaves Linux as it was', async (t) => {
  const l = linux(t);
  const seen = await l.it.look();
  assert.deepEqual([seen.port, seen.secure, seen.active, seen.version], [4999, true, true, '0.2.0']);
  const before = filesIn(l.home);
  // A rehearsal: nothing is stopped, and a table written at this very moment does not matter.
  const live = path.join(folder(t), 'live');
  const r1 = await l.it.copy(live, { live: true });
  assert.ok(l.has('pid'));
  assert.equal(r1.tables.big, 2);
  // The real one, with the log of the database still beside it.
  const to = path.join(folder(t), 'copy');
  const r = await l.it.copy(to);
  assert.ok(!l.has('pid') && l.has('enabled'));
  assert.deepEqual(r.digest, contents(path.join(l.home, 'data', 'cypher-risk.db'), { digest: true }).digest);
  assert.deepEqual(r1.digest, r.digest);
  assert.deepEqual(fs.readFileSync(path.join(to, 'data', 'packs', 'é à.json')), Buffer.from('{}'));
  assert.match(fs.readFileSync(path.join(to, 'cypher-risk.env'), 'utf8'), /DATA=\.\/data\n[\s\S]*TLS_CERT=\.\/certs\/old\.crt\n/);
  assert.equal(filesIn(l.home), before);

  // Into an installation that already has data: that data is set aside, and only this computer opens the result.
  const home = folder(t);
  fs.writeFileSync(path.join(home, 'cypher-risk.env'), 'CYPHER_RISK_PORT=4998\nCYPHER_RISK_DATA=./data\n');
  openDatabase(path.join(home, 'data')).close();
  const i = spawnSync(process.execPath, ['scripts/manage.mjs', 'import', '--home', home, '--from', to, '--replace', '--local', '--json'], { cwd: ROOT, env: clean, encoding: 'utf8' });
  assert.equal(i.status, 0, i.stderr);
  assert.deepEqual(contents(path.join(home, 'data', 'cypher-risk.db'), { digest: true }).digest, r.digest);
  assert.equal(fs.readdirSync(home).filter((f) => f.startsWith('data-before-')).length, 1);
  const env = fs.readFileSync(path.join(home, 'cypher-risk.env'), 'utf8');
  assert.match(env, /HOST=127\.0\.0\.1/);
  assert.match(env, /PUBLIC_URL=https:\/\/localhost:4999/);

  await l.it.retire();
  assert.ok(!l.has('enabled'));
  await l.it.start();
  assert.ok(l.has('enabled') && l.has('pid'), 'and back');
});

test('a move that fails starts CYPHER-Risk in Linux again', async (t) => {
  const l = linux(t, { fail: 'tar' });
  await assert.rejects(l.it.copy(path.join(folder(t), 'x')));
  assert.ok(l.has('pid') && l.has('enabled'));
  assert.throws(() => new Linux('--shutdown'), /Not a name/);
});

test('an archive cannot write outside of its folder, and names Windows cannot hold are refused', async (t) => {
  const dir = folder(t);
  const put = (p, more) => unpack(Readable.from([tar([{ path: p, type: 'file', mode: 0o644, data: Buffer.from('x'), ...more }], { mtime: 1 })]), path.join(dir, crypto.randomUUID()));
  assert.equal(await put('a/b.txt'), 1);
  for (const p of ['../x', 'a/../../x', '/etc/x', 'C:/x', 'a\\b', 'con', 'x.', 'a:b', 'NUL.txt']) await assert.rejects(put(p), undefined, p);
  const both = tar([{ path: 'A.txt', type: 'file', mode: 0o644, data: Buffer.from('1') }, { path: 'a.txt', type: 'file', mode: 0o644, data: Buffer.from('2') }], { mtime: 1 });
  await assert.rejects(unpack(Readable.from([both]), path.join(dir, 'two')), /two files/);
  await assert.rejects(unpack(Readable.from([both.subarray(0, 700)]), path.join(dir, 'cut')), /cut short/);
});
