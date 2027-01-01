#!/usr/bin/env node
// Tests the Windows setup program on any Windows, without administrator rights and without changing the computer:
// the test build (packaging/build.mjs windows --test) puts everything in a temporary folder, runs the real service
// program without the service manager, uses a private registry file, and only writes down the commands it would give
// to sc.exe, netsh.exe and schtasks.exe. The real setup is tested by .github/workflows/installers.yml.
//
//   node packaging/test/windows.mjs FOLDER [name…]     FOLDER: the test setups; FOLDER/next: a later version;
//                                                      FOLDER/broken: a later version that cannot start
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const [dir, ...only] = process.argv.slice(2);
const setup = (d) => path.join(path.resolve(dir), d, fs.readdirSync(path.join(dir, d)).find((f) => /^TEST-.*setup\.exe$/.test(f)));
const NOW = setup('.');
const NEXT = setup('next');
const BROKEN = setup('broken');
const v = (f) => /Risk-([\d.]+)-windows/.exec(f)[1];
const PASSWORD = 'Violet-Harbor-Tram-58';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

class Computer {
  constructor() {
    this.root = fs.mkdtempSync(path.join(os.tmpdir(), 'crisk-win-'));
    this.program = path.join(this.root, 'Program Files', 'CYPHER-Risk');
    this.home = path.join(this.root, 'ProgramData', 'CYPHER-Risk');
    this.cookie = '';
  }
  run(file, args = [], { fail, env } = {}) {
    return new Promise((ok) => {
      const p = spawn(file, args, { env: { ...process.env, CYPHER_RISK_TEST_ROOT: this.root, CYPHER_RISK_TEST_FAIL: fail ?? '', TEMP: this.root, TMP: this.root, ...env }, stdio: 'ignore' });
      p.on('exit', ok);
    });
  }
  setup(file, args = [], more) { return this.run(file, ['/silent', '/lang=en', '/noopen', ...args], more); }
  has(...p) { return fs.existsSync(path.join(this.root, ...p)); }
  text(...p) { return this.has(...p) ? fs.readFileSync(path.join(this.root, ...p), 'utf8') : ''; }
  get log() { return this.text('ProgramData', 'CYPHER-Risk', 'logs', 'install.log') + this.text('CYPHER-Risk-setup.log'); }
  get commands() { return this.text('commands.txt'); }
  get url() { return `http://127.0.0.1:${this.text('ProgramData', 'CYPHER-Risk', 'public', 'port.txt').trim()}`; }
  async call(p, body) {
    const r = await fetch(this.url + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie: this.cookie }, body: body && JSON.stringify(body) });
    const c = r.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
    if (c) this.cookie = c;
    if (!r.ok) throw new Error(`${p}: ${r.status} ${await r.text()}`);
    return r.json();
  }
  async fill() {
    await this.call('/api/auth/setup', { username: 'demo', displayName: 'Camille', orgName: 'Corp', password: PASSWORD });
    const g = await this.call('/api/registers', { name: 'Main', methodologyId: 'iso-27005' });
    await this.call(`/api/registers/${g.id}/risks`, { title: 'Keep me' });
  }
  async same(version) {
    assert.equal((await this.call('/api/health')).version, version);
    const [g] = await this.call('/api/registers');
    assert.equal(g.name, 'Main');
    assert.equal((await this.call(`/api/registers/${g.id}`)).risks[0].title, 'Keep me');
  }
  get up() { return fetch(`${this.url}/api/health`).then((r) => r.ok, () => false); }
  tidy() { for (const p of ['new', 'old', 'setup.exe.old']) assert.ok(!fs.existsSync(path.join(this.program, p)), `${p} is left over`); }
  async stop() {
    fs.writeFileSync(path.join(this.root, 'service.stop'), '');
    for (let i = 0; i < 40 && (await this.up); i++) await wait(100);
    await wait(300);
    for (let i = 0; i < 20; i++) try { fs.rmSync(this.root, { recursive: true, force: true }); return; } catch { await wait(200); }
  }
}

const tests = {
  async 'install, update, failed update, repair, downgrade, remove'(c) {
    const port = await freePort();
    assert.equal(await c.setup(NOW, [`/port=${port}`, '/desktop']), 0, c.log);
    assert.ok(await c.up);
    await c.fill();
    c.tidy();
    for (const f of ['CYPHER-Risk.lnk', 'CYPHER-Risk settings and repair.lnk', 'CYPHER-Risk support file.lnk']) assert.ok(c.has('Start Menu', 'CYPHER-Risk', f), f);
    assert.ok(c.has('Desktop', 'CYPHER-Risk.lnk'));
    assert.match(c.commands, /sc\.exe create CYPHER-Risk binPath= "\\".*cypher-risk-service\.exe\\"" start= auto obj= "NT SERVICE\\CYPHER-Risk"/);
    assert.doesNotMatch(c.commands, /firewall add/, 'personal use opens nothing');
    assert.equal(await c.run(path.join(c.program, 'CYPHER-Risk.exe'), ['/check']), 0, 'the launcher finds it');

    assert.equal(await c.setup(NEXT), 0, c.log);
    await c.same(v(NEXT));
    c.tidy();
    assert.ok(c.has('Desktop', 'CYPHER-Risk.lnk'), 'the desktop shortcut stays');
    const [backup] = fs.readdirSync(path.join(c.home, 'backups'));
    assert.match(backup, new RegExp(`^${v(NOW)}-`));
    const db = new DatabaseSync(path.join(c.home, 'backups', backup, 'data', 'cypher-risk.db'), { readOnly: true });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
    db.close();

    const settings = fs.readFileSync(path.join(c.home, 'cypher-risk.env'), 'utf8');
    assert.equal(await c.setup(BROKEN), 512);
    await c.same(v(NEXT));
    c.tidy();
    assert.equal(fs.readFileSync(path.join(c.home, 'cypher-risk.env'), 'utf8'), settings);
    assert.match(c.log, /was put back, with your data and settings as they were before, and it is running/);

    fs.rmSync(path.join(c.program, 'app', 'public'), { recursive: true });
    fs.rmSync(path.join(c.root, 'Start Menu'), { recursive: true });
    assert.equal(await c.setup(NEXT), 0, 'repair');
    await c.same(v(NEXT));
    assert.ok(c.has('Program Files', 'CYPHER-Risk', 'app', 'public', 'index.html') && c.has('Start Menu', 'CYPHER-Risk', 'CYPHER-Risk.lnk'));

    assert.equal(await c.setup(NOW), 507, 'downgrade');
    await c.same(v(NEXT));

    // From "Installed apps": the copy of the setup in the program folder removes the program and itself.
    fs.writeFileSync(path.join(c.program, 'mine.txt'), 'a file of someone else');
    assert.equal(await c.run(path.join(c.program, 'setup.exe'), ['/uninstall', '/silent']), 0, c.log);
    assert.deepEqual(fs.readdirSync(c.program), ['mine.txt']);
    assert.ok(!c.has('Start Menu', 'CYPHER-Risk') && !c.has('Desktop', 'CYPHER-Risk.lnk') && !c.has('service.txt'));
    assert.ok(c.has('ProgramData', 'CYPHER-Risk', 'data', 'cypher-risk.db'));
    assert.equal(await c.setup(NEXT, ['/uninstall']), 519, 'nothing left to remove');
    fs.rmSync(path.join(c.program, 'mine.txt'));

    assert.equal(await c.setup(NEXT), 0, 'installed again');
    await c.same(v(NEXT));
    assert.equal(await c.setup(NEXT, ['/uninstall', '/deletedata']), 0);
    assert.ok(!fs.existsSync(c.program) && !fs.existsSync(c.home));
  },
  async 'every check refuses before any change'(c) {
    for (const [fail, code] of [['rights', 501], ['os', 502], ['arch', 0], ['disk', 504]]) {
      if (!code) continue; // the x64 setup also runs on ARM computers
      assert.equal(await c.setup(NOW, [], { fail }), code);
      assert.ok(!fs.existsSync(c.program) && !fs.existsSync(c.home), fail);
      assert.match(c.log, new RegExp(`CR-${code} `));
    }
    for (const args of [['/mode=other'], ['/unknown'], ['/deletedata'], ['/mode=shared'], ['/mode=shared', '/name=bad name'], ['/mode=shared', '/name=a.b', '/pfx=C:\\none.pfx']]) assert.equal(await c.setup(NOW, args), 516, args.join(' '));
    const full = path.join(c.root, 'full');
    fs.mkdirSync(full);
    fs.writeFileSync(path.join(full, 'x'), '');
    for (const d of [full, 'C:\\', '\\\\server\\share\\x']) assert.equal(await c.setup(NOW, [`/dir=${d}`]), 517, d);
    assert.ok(!fs.existsSync(c.program) && !fs.existsSync(c.home));
  },
  async 'failures on a first installation leave nothing behind'(c) {
    const port = await freePort();
    for (const [fail, code] of [['damaged', 508], ['copy', 510], ['service', 511]]) {
      assert.equal(await c.setup(NOW, [`/port=${port}`], { fail }), code, `${fail}: ${c.log}`);
      assert.ok(!fs.existsSync(c.program), `${fail}: program folder`);
      assert.ok(!fs.existsSync(c.home), `${fail}: data folder`);
      assert.ok(!c.has('service.txt') && !c.has('Start Menu', 'CYPHER-Risk'), fail);
    }
    assert.equal(await c.setup(BROKEN, [`/port=${port}`]), 512);
    assert.ok(!fs.existsSync(c.program) && !fs.existsSync(c.home));
    assert.match(c.log, /Everything was put back as it was/);
  },
  async 'failures during an update bring the earlier version back'(c) {
    const port = await freePort();
    assert.equal(await c.setup(NOW, [`/port=${port}`]), 0, c.log);
    await c.fill();
    for (const [fail, code] of [['damaged', 508], ['stop', 506], ['backup', 509], ['copy', 510]]) {
      assert.equal(await c.setup(NEXT, [], { fail }), code, fail);
      await c.same(v(NOW));
      c.tidy();
    }
  },
  async 'a port in use'(c) {
    const s = net.createServer().listen(0, '0.0.0.0');
    await new Promise((r) => s.once('listening', r));
    const { port } = s.address();
    assert.equal(await c.setup(NOW, [`/port=${port}`]), 505);
    assert.match(c.log, /Choose another port, for example \d+/);
    assert.ok(!fs.existsSync(c.home));
    s.close();
    assert.equal(await c.setup(NOW, []), 0, c.log); // 4380, or the next free one
    assert.ok(await c.up);
    // Someone takes the port while CYPHER-Risk is stopped: a few tries, then slower ones, and it says why.
    const mine = Number(new URL(c.url).port);
    fs.writeFileSync(path.join(c.root, 'service.stop'), '');
    for (let i = 0; i < 50 && (await c.up); i++) await wait(100);
    await wait(500);
    const t = net.createServer((x) => x.destroy()).listen(mine, '127.0.0.1');
    await new Promise((r) => t.once('listening', r));
    fs.rmSync(path.join(c.root, 'service.stop'));
    const code = await c.run(path.join(c.program, 'cypher-risk-service.exe'), ['/console']);
    assert.equal(code, 71, 'after a day (two slow tries in this build)');
    const events = c.text('events.txt');
    assert.equal(events.match(/started again in/g).length, 4);
    assert.match(events, /ERROR .*already in use[\s\S]*CR-101[\s\S]*every ten minutes[\s\S]*stays stopped/);
    assert.match(c.text('ProgramData', 'CYPHER-Risk', 'public', 'last-problem.json'), /CR-101/);
    // The port is free again during the slow tries: CYPHER-Risk comes back without anyone.
    const again = c.run(path.join(c.program, 'cypher-risk-service.exe'), ['/console']);
    for (let i = 0; i < 300 && (c.text('events.txt').match(/every ten minutes/g).length < 2); i++) await wait(100);
    t.close();
    for (let i = 0; i < 150 && !(await c.up); i++) await wait(100);
    assert.ok(await c.up, 'back by itself');
    // Ended by force: started again, with the data of before.
    const pid = Number(/^pid=(\d+)/m.exec(execFileSync('powershell', ['-NoProfile', '-Command', `"pid=" + (Get-NetTCPConnection -State Listen -LocalPort ${mine}).OwningProcess`], { encoding: 'utf8' }))[1]);
    process.kill(pid);
    for (let i = 0; i < 30 && (await c.up); i++) await wait(50);
    for (let i = 0; i < 150 && !(await c.up); i++) await wait(100);
    assert.ok(await c.up, 'started again after a crash');
    fs.writeFileSync(path.join(c.root, 'service.stop'), '');
    assert.equal(await again, 0);
  },
  async 'a cause that starting again cannot cure stops the service at once'(c) {
    const port = await freePort();
    assert.equal(await c.setup(NOW, [`/port=${port}`]), 0, c.log);
    fs.writeFileSync(path.join(c.root, 'service.stop'), '');
    for (let i = 0; i < 50 && (await c.up); i++) await wait(100);
    await wait(500);
    fs.rmSync(path.join(c.root, 'service.stop'));
    for (const f of fs.readdirSync(path.join(c.home, 'data')).filter((x) => x.startsWith('cypher-risk.db'))) fs.rmSync(path.join(c.home, 'data', f));
    fs.writeFileSync(path.join(c.home, 'data', 'cypher-risk.db'), Buffer.alloc(9000, 'x'));
    assert.equal(await c.run(path.join(c.program, 'cypher-risk-service.exe'), ['/console']), 75);
    assert.doesNotMatch(c.text('events.txt'), /started again/);
    const picture = path.join(c.root, 'problem.png');
    assert.equal(await c.run(path.join(c.program, 'CYPHER-Risk.exe'), ['/screen', picture]), 0);
    if (process.env.KEEP_PICTURES) fs.copyFileSync(picture, path.join(process.env.KEEP_PICTURES, 'problem.png'));
    const support = path.join(c.root, 'support.txt');
    assert.equal(await c.run(path.join(c.program, 'CYPHER-Risk.exe'), ['/support-write', support]), 0);
    assert.match(fs.readFileSync(support, 'utf8'), /CR-202/);
    assert.equal(await c.run(path.join(c.program, 'CYPHER-Risk.exe'), ['/support-write', support]), 1, 'never replaces a file');
    assert.equal(await c.run(path.join(c.program, 'CYPHER-Risk.exe'), ['/recover-write']), 1, 'no copy yet: nothing is changed');
  },
  async 'shared use, then a change back'(c) {
    const port = await freePort();
    assert.equal(await c.setup(NOW, ['/mode=shared', '/name=risk.example.com', `/port=${port}`]), 0, c.log);
    assert.equal(c.text('ProgramData', 'CYPHER-Risk', 'public', 'address.txt'), `https://risk.example.com:${port}`);
    assert.match(c.commands, new RegExp(`firewall add rule "name=CYPHER-Risk \\(setup\\)" dir=in action=allow protocol=TCP localport=${port} "program=.*node.exe" profile=domain,private`));
    assert.equal(await c.run(path.join(c.program, 'CYPHER-Risk.exe'), ['/check']), 0, 'the launcher accepts HTTPS on this computer');
    assert.ok(c.has('ProgramData', 'CYPHER-Risk', 'data', 'setup-code.txt'));
    // Trust in the temporary certificate: only when asked for; it follows the certificate and leaves with it.
    const trusted = () => (c.has('trusted') ? fs.readdirSync(path.join(c.root, 'trusted')).map((f) => f.replace('.cer', '')) : []);
    const used = () => new crypto.X509Certificate(fs.readFileSync(path.join(c.home, 'certs', 'cypher-risk.crt'))).fingerprint.replaceAll(':', '');
    assert.deepEqual(trusted(), []);
    assert.equal(await c.setup(NOW, ['/trust'], { fail: 'trust' }), 524, 'it works, without trust');
    assert.equal(await c.run(path.join(c.program, 'CYPHER-Risk.exe'), ['/check']), 0);
    assert.equal(await c.setup(NOW, ['/trust']), 0, c.log);
    const first = used();
    assert.deepEqual(trusted(), [first]);
    fs.writeFileSync(path.join(c.root, 'trusted', `${'A'.repeat(40)}.cer`), 'someone else trusts this');
    assert.equal(await c.setup(NOW, []), 0, 'a repair keeps it');
    assert.deepEqual(trusted(), [first, 'A'.repeat(40)].sort());
    // The setup cannot read the certificate this once: trust that was given stays.
    assert.equal(await c.setup(NOW, [], { fail: 'certificate' }), 0, c.log);
    assert.deepEqual(trusted(), [first, 'A'.repeat(40)].sort());
    assert.equal(await c.setup(NOW, ['/mode=shared', '/name=risk.example.com', `/port=${port}`]), 0, c.log);
    assert.notEqual(used(), first);
    assert.deepEqual(trusted(), [used(), 'A'.repeat(40)].sort(), 'the new certificate instead of the earlier one');
    // A certificate that does not open: the settings of before come back.
    const bad = path.join(c.root, 'bad.pfx');
    const secret = path.join(c.root, 'pw.txt');
    fs.writeFileSync(bad, 'not a certificate');
    fs.writeFileSync(secret, 'S3cret-Pfx-Word');
    const code = await c.setup(NOW, ['/mode=shared', '/name=other.example.com', `/port=${port}`, `/pfx=${bad}`, `/pfxpasswordfile=${secret}`]);
    assert.ok([512, 516].includes(code), `${code}`);
    assert.equal(c.text('ProgramData', 'CYPHER-Risk', 'public', 'address.txt'), `https://risk.example.com:${port}`);
    assert.equal(await c.run(path.join(c.program, 'CYPHER-Risk.exe'), ['/check']), 0);
    assert.doesNotMatch(c.log, /S3cret-Pfx-Word/, 'no password in the log');
    assert.equal(await c.setup(NOW, ['/mode=personal', `/port=${port}`]), 0, c.log);
    assert.ok(await c.up);
    assert.match(c.commands.split('firewall add').at(-1), /firewall delete rule/);
    assert.deepEqual(trusted(), ['A'.repeat(40)], 'only what the setup added is removed');
    assert.equal(await c.setup(NOW, ['/mode=personal', `/port=${port}`, '/trust']), 516);
    assert.equal(await c.setup(NOW, ['/mode=shared', '/name=risk.example.com', `/port=${port}`, '/trust']), 0, c.log);
    assert.equal(trusted().length, 2);
    assert.equal(await c.setup(NOW, ['/uninstall']), 0, c.log);
    assert.deepEqual(trusted(), ['A'.repeat(40)], 'removal takes it away');
  },
  async 'takes over an earlier installation, and gives it back when it fails'(c) {
    const from = path.join(c.root, 'Old G-Risk');
    fs.mkdirSync(path.join(from, 'data'), { recursive: true });
    const port = await freePort();
    // Real data, under the names of the earlier version.
    const first = new Computer();
    try {
      assert.equal(await first.setup(NOW, [`/port=${port}`]), 0, first.log);
      await first.fill();
      c.cookie = first.cookie;
      assert.equal(await first.setup(NOW, ['/uninstall']), 0);
      const db = new DatabaseSync(path.join(first.home, 'data', 'cypher-risk.db'));
      db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE; PRAGMA user_version = 0');
      db.close();
      fs.copyFileSync(path.join(first.home, 'data', 'cypher-risk.db'), path.join(from, 'data', 'g-risk.db'));
    } finally { await first.stop(); }
    fs.writeFileSync(path.join(from, 'server.js'), '');
    fs.writeFileSync(path.join(from, 'package.json'), '{"name":"g-risk","version":"0.1.0"}');
    fs.writeFileSync(path.join(from, 'g-risk.env'), `GRISK_PORT=${port}\nGRISK_HOST=127.0.0.1\nGRISK_BACKUP_KEEP=9\n`);
    fs.writeFileSync(path.join(c.root, 'task-G-Risk.xml'), `<?xml version="1.0"?><Task><Actions><Exec><Command>node.exe</Command><WorkingDirectory>${from}</WorkingDirectory></Exec></Actions></Task>`);
    const before = fs.readdirSync(from, { recursive: true }).sort().join();

    assert.equal(await c.setup(BROKEN), 512);
    assert.ok(!fs.existsSync(c.program) && !fs.existsSync(c.home));
    assert.match(c.commands, /schtasks\.exe \/change \/tn G-Risk \/disable[\s\S]*schtasks\.exe \/change \/tn G-Risk \/enable\r\nschtasks\.exe \/run \/tn G-Risk/);

    assert.equal(await c.setup(NOW), 0, c.log);
    assert.equal(new URL(c.url).port, String(port));
    await c.same(v(NOW)).catch(async () => { // the session cookie had the earlier name
      await c.call('/api/auth/login', { username: 'demo', password: PASSWORD });
      await c.same(v(NOW));
    });
    assert.match(fs.readFileSync(path.join(c.home, 'cypher-risk.env'), 'utf8'), /CYPHER_RISK_BACKUP_KEEP=9/);
    assert.equal(fs.readdirSync(from, { recursive: true }).sort().join(), before, 'the earlier folder is untouched');
    assert.equal(await c.setup(NEXT, []), 0);
    const empty = path.join(c.root, 'empty');
    fs.mkdirSync(empty);
    const other = new Computer();
    try { assert.equal(await other.setup(NOW, [`/import=${empty}`]), 513, other.log); assert.ok(!fs.existsSync(other.home)); } finally { await other.stop(); }
  },
  async 'moves from Linux inside Windows, comes back when it fails, returns and moves again'(c) {
    // A real CYPHER-Risk in a folder that stands for Ubuntu, with its own systemctl.
    const root = path.join(c.root, 'Ubuntu');
    const home = path.join(root, 'opt');
    const port = await freePort();
    fs.mkdirSync(path.join(home, 'certs'), { recursive: true });
    fs.copyFileSync(path.join(REPO, 'package.json'), path.join(home, 'package.json'));
    fs.writeFileSync(path.join(home, 'server.js'), '');
    const { createSelfSignedCertificate } = await import('../../src/server/selfsigned.js');
    const made = createSelfSignedCertificate({ names: ['localhost', '127.0.0.1'] });
    fs.writeFileSync(path.join(home, 'certs', 'a.crt'), made.cert);
    fs.writeFileSync(path.join(home, 'certs', 'a.key'), made.key);
    const address = `http://127.0.0.1:${port}`;
    fs.writeFileSync(path.join(home, 'cypher-risk.env'), `CYPHER_RISK_PORT=${port}\nCYPHER_RISK_HOST=127.0.0.1\nCYPHER_RISK_DATA=./data\nCYPHER_RISK_PUBLIC_URL=${address}\nCYPHER_RISK_BACKUP_KEEP=9\n`);
    fs.writeFileSync(path.join(root, 'unit.json'), JSON.stringify({ unit: 'cypher-risk', home, node: 'node', env: 'cypher-risk.env', server: path.join(REPO, 'server.js') }));
    const env = { FAKE_LINUX: root, FAKE_LINUX_NODE: process.execPath, CYPHER_RISK_TEST_LINUX: 'Ubuntu', CYPHER_RISK_TEST_WSL: path.join(REPO, 'test', 'helpers', 'fake-wsl.mjs') };
    const ctl = (...a) => spawnSync(process.execPath, [env.CYPHER_RISK_TEST_WSL, 'systemctl', ...a], { env: { ...process.env, ...env } });
    const inLinux = () => fs.existsSync(path.join(root, 'pid'));
    const onLinux = () => fs.existsSync(path.join(root, 'enabled'));
    const answers = async () => { for (let i = 0; i < 100; i++) { if (await fetch(`${address}/api/health`).then((r) => r.ok, () => false)) return true; await wait(100); } return false; };
    try {
      ctl('enable', 'cypher-risk');
      ctl('start', 'cypher-risk');
      assert.ok(await answers());
      fs.mkdirSync(path.join(c.home, 'public'), { recursive: true });
      fs.writeFileSync(path.join(c.home, 'public', 'port.txt'), String(port));
      await c.fill();
      fs.rmSync(c.home, { recursive: true });
      // Each failure leaves nothing here, and CYPHER-Risk runs in Linux as before.
      for (const [file, fail, code] of [[NOW, 'linux', 522], [NOW, 'service', 511], [BROKEN, '', 512]]) {
        assert.equal(await c.setup(file, ['/from-linux=Ubuntu'], { fail, env }), code, `${fail}: ${c.log}`);
        assert.ok(!fs.existsSync(c.program) && !fs.existsSync(c.home), fail);
        assert.ok(inLinux() && onLinux() && (await answers()), `${fail}: Linux runs again`);
      }
      assert.equal(await c.setup(NOW, ['/from-linux=Ubuntu'], { env: { ...env, FAKE_LINUX_FAIL: 'tar' } }), 522);
      assert.ok(inLinux() && (await answers()));
      assert.equal(await c.setup(NOW, ['/from-linux=-x'], { env }), 516);
      // An empty installation for colleagues was made first, by mistake: the move replaces it, and closes the firewall.
      const other = await freePort();
      assert.equal(await c.setup(NOW, ['/mode=shared', '/name=risk.example.com', `/port=${other}`], { env }), 0, c.log);
      assert.ok(inLinux());
      assert.equal(await c.setup(NOW, ['/from-linux=Ubuntu'], { fail: 'linux', env }), 522);
      assert.ok(inLinux() && (await answers()) && c.text('ProgramData', 'CYPHER-Risk', 'public', 'port.txt') === String(other));

      assert.equal(await c.setup(NOW, ['/from-linux=Ubuntu'], { env }), 0, c.log);
      assert.ok(!inLinux() && !onLinux());
      await c.same(v(NOW));
      assert.match(c.commands.split('firewall add').at(-1), /firewall delete rule/, 'only this computer');
      assert.equal(c.text('ProgramData', 'CYPHER-Risk', 'public', 'address.txt'), address);
      assert.match(c.log, /\d+ tables, \d+ rows and \d+ files were copied from Ubuntu and compared: all identical/);
      assert.match(c.text('ProgramData', 'CYPHER-Risk', 'cypher-risk.env'), /BACKUP_KEEP=9/);
      assert.ok(fs.existsSync(path.join(home, 'data', 'cypher-risk.db')), 'the files in Linux stay');
      assert.ok(!fs.existsSync(path.join(c.home, 'from-linux')), 'no second copy is left');

      // Back to Linux: first one that fails, then one that works.
      assert.equal(await c.setup(NOW, ['/back-to-linux'], { env: { ...env, FAKE_LINUX_FAIL: 'start' } }), 522);
      await c.same(v(NOW));
      assert.equal(await c.setup(NOW, ['/back-to-linux'], { env }), 0, c.log);
      assert.ok(inLinux() && onLinux() && (await answers()));
      assert.match(c.commands, /start= disabled/);
      assert.equal(await c.setup(NEXT, [], { env }), 523, 'an update does not start a second one');
      // And here again, with what was changed in Linux meanwhile.
      await c.call('/api/registers', { name: 'Second', methodologyId: 'iso-27005' });
      assert.equal(await c.setup(BROKEN, ['/from-linux=Ubuntu'], { env }), 512);
      assert.ok(inLinux() && onLinux() && (await answers()), 'a second move that fails: Linux goes on');
      assert.match(c.commands.trim().split(/\r?\n/).filter((l) => l.includes('start= ')).at(-1), /disabled/, 'and nothing starts here');
      assert.ok(fs.existsSync(path.join(c.home, 'data', 'cypher-risk.db')));
      assert.equal(await c.setup(NEXT, ['/from-linux=Ubuntu'], { env }), 0, c.log);
      assert.equal((await c.call('/api/registers')).length, 2);
      assert.ok(!inLinux() && !onLinux());
      assert.ok(fs.readdirSync(c.home).some((f) => f.startsWith('data-before-')), 'the data that was here is set aside');
      assert.equal(await c.run(path.join(c.program, 'CYPHER-Risk.exe'), ['/check']), 0);
    } finally {
      ctl('stop', 'cypher-risk');
    }
  },
  async 'two setups at once, and one that was interrupted'(c) {
    const port = await freePort();
    const codes = await Promise.all([c.setup(NOW, [`/port=${port}`]), c.setup(NOW, [`/port=${port}`])]);
    assert.deepEqual(codes.sort(), [0, 514], c.log);
    await c.fill();
    // The power goes out in the middle of an update: the program is in "old".
    fs.writeFileSync(path.join(c.root, 'service.stop'), '');
    for (let i = 0; i < 50 && (await c.up); i++) await wait(100);
    await wait(500);
    fs.mkdirSync(path.join(c.program, 'old'));
    for (const f of ['app', 'runtime', 'CYPHER-Risk.exe', 'cypher-risk-service.exe', 'manifest.txt']) fs.renameSync(path.join(c.program, f), path.join(c.program, 'old', f));
    assert.equal(await c.setup(NEXT), 0, c.log);
    await c.same(v(NEXT));
    c.tidy();
  },
};

let failed = 0;
const names = Object.keys(tests).filter((n) => !only.length || only.some((o) => n.includes(o)));
await Promise.all(names.map(async (name) => {
  const c = new Computer();
  const t = Date.now();
  try {
    await tests[name](c);
    console.log(`ok    ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n${e.stack}\n--- end of the log\n${c.log.split(/\r?\n/).slice(-45).join('\n')}`);
  } finally {
    await c.stop();
  }
}));
console.log(`${names.length - failed} of ${names.length} passed`);
process.exit(failed ? 1 : 0);
