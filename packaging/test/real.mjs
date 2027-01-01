#!/usr/bin/env node
// Installs the real package ON THIS COMPUTER, uses it, updates it, makes an update fail, repairs and removes it.
// Only for a computer made for tests (.github/workflows/installers.yml): it needs administrator rights and ends by
// deleting the data of CYPHER-Risk. It refuses to run elsewhere.
//   packages: dist/installers (this version), build/next (a later one), build/broken (a later one that cannot start)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CYPHER_RISK_TEST_COMPUTER !== 'this computer is only for tests') {
  console.error('This test installs CYPHER-Risk on this computer and deletes its data. It only runs on a test computer: see the top of the file.');
  process.exit(2);
}
const win = process.platform === 'win32';
const mac = process.platform === 'darwin';
const sh = (cmd, ...args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', env: { ...process.env, COMMAND_LINE_INSTALL: '1' } });
  console.log(`$ ${path.basename(cmd)} ${args.join(' ')} -> ${r.status}\n${r.stdout ?? ''}${r.stderr ?? ''}`.trimEnd());
  return r.status;
};
const pick = (dir) => path.resolve(dir, fs.readdirSync(dir).find((f) => f.endsWith(win ? '-setup.exe' : mac ? '.pkg' : '.deb')));
const install = (dir, ...more) => (win ? sh(pick(dir), '/silent', '/noopen', ...more) : mac ? sh('installer', '-pkg', pick(dir), '-target', '/') : sh('apt-get', 'install', '-y', '--allow-downgrades', pick(dir)));
const HOME = win ? 'C:\\ProgramData\\CYPHER-Risk' : mac ? '/Library/Application Support/CYPHER-Risk' : '/var/lib/cypher-risk';
const PROGRAM = win ? 'C:\\Program Files\\CYPHER-Risk' : mac ? `${HOME}/program` : '/usr/lib/cypher-risk';
const U = 'http://localhost:4380';
let cookie = '';
// A new connection each time: this script is blocked while a package installs, and would not see that the stopped version closed the old one.
const call = async (p, body) => {
  const r = await fetch(U + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie, connection: 'close' }, body: body && JSON.stringify(body) });
  const c = r.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
  if (c) cookie = c;
  assert.ok(r.ok, `${p}: ${r.status}`);
  return r.json();
};
const same = async (version) => {
  assert.equal((await call('/api/health')).version, version);
  const [g] = await call('/api/registers');
  assert.equal((await call(`/api/registers/${g.id}`)).risks[0].title, 'Keep me');
};
const step = (name) => console.log(`\n=== ${name}`);
const { version } = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

try {
  step('install');
  assert.equal(install('dist/installers'), 0);
  await call('/api/auth/setup', { username: 'demo', displayName: 'Camille', orgName: 'Corp', password: 'Violet-Harbor-Tram-58' });
  const g = await call('/api/registers', { name: 'Main', methodologyId: 'iso-27005' });
  await call(`/api/registers/${g.id}/risks`, { title: 'Keep me' });
  await same(version);
  step('rights: other people can read neither the data nor the settings');
  if (win) {
    for (const f of ['data', 'cypher-risk.env']) { // icacls takes one path at a time
      const r = spawnSync('icacls', [path.join(HOME, f)], { encoding: 'utf8' });
      console.log(`${r.stdout}${r.stderr}`);
      assert.equal(r.status, 0);
      assert.match(r.stdout, /NT SERVICE\\CYPHER-Risk/);
      assert.doesNotMatch(r.stdout, /BUILTIN\\Users|Everyone|Authenticated Users/);
    }
    assert.match(spawnSync('sc', ['qc', 'CYPHER-Risk'], { encoding: 'utf8' }).stdout, /NT SERVICE\\CYPHER-Risk/);
    assert.equal(sh('reg', 'query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\CYPHER-Risk', '/reg:64'), 0);
  } else assert.equal(fs.statSync(mac ? `${HOME}/data` : HOME).mode & 0o007, 0);
  step('the process is ended by force: it comes back by itself');
  const listening = () => (win ? spawnSync('powershell', ['-NoProfile', '-Command', '(Get-NetTCPConnection -State Listen -LocalPort 4380).OwningProcess'], { encoding: 'utf8' }) : mac ? spawnSync('lsof', ['-nP', '-tiTCP:4380', '-sTCP:LISTEN'], { encoding: 'utf8' }) : spawnSync('systemctl', ['show', '-P', 'MainPID', 'cypher-risk'], { encoding: 'utf8' })).stdout.trim().split(/\s+/)[0];
  const before = listening();
  assert.match(before, /^[1-9]\d*$/);
  process.kill(Number(before), 'SIGKILL');
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => { setTimeout(r, 1000); });
    if (listening() !== before && (await fetch(`${U}/api/health`, { headers: { connection: 'close' } }).catch(() => null))?.ok) break;
  }
  assert.notEqual(listening(), before);
  await same(version);
  if (mac) {
    step('the applications, as the person who uses this Mac');
    const person = process.env.SUDO_USER ?? 'root';
    for (const a of ['CYPHER-Risk', 'CYPHER-Risk Settings']) {
      assert.equal(sh('codesign', '--verify', '--strict', `/Applications/${a}.app`), 0);
      assert.match(spawnSync('lipo', ['-archs', `/Applications/${a}.app/Contents/MacOS/CYPHER-Risk`], { encoding: 'utf8' }).stdout, /(?=.*x86_64)(?=.*arm64)/);
    }
    assert.match(spawnSync('lipo', ['-archs', `${PROGRAM}/bin/node`], { encoding: 'utf8' }).stdout, /(?=.*x86_64)(?=.*arm64)/);
    assert.equal(sh('sudo', '-u', person, '/Applications/CYPHER-Risk.app/Contents/MacOS/CYPHER-Risk'), 0);
    // Its first window waits for an answer: if it ends at once, it is wrong.
    const w = spawn('sudo', ['-u', person, '/Applications/CYPHER-Risk Settings.app/Contents/MacOS/CYPHER-Risk'], { stdio: 'inherit' });
    await new Promise((r) => { setTimeout(r, 8000); });
    const open = spawnSync('pgrep', ['-x', 'osascript']).status === 0;
    spawnSync('pkill', ['-x', 'osascript']);
    w.kill();
    assert.ok(open, 'the settings window is open');
  }
  step('update');
  assert.equal(install('build/next'), 0);
  await same('90.0.0');
  step('an update that cannot start goes back by itself');
  assert.notEqual(install('build/broken'), 0);
  await same('90.0.0');
  step('repair');
  fs.rmSync(path.join(PROGRAM, 'app', 'public', 'index.html'));
  assert.equal(install('build/next'), 0);
  await same('90.0.0');
  assert.ok(fs.existsSync(path.join(PROGRAM, 'app', 'public', 'index.html')));
  step('an earlier version is refused');
  assert.notEqual(install('dist/installers'), 0);
  await same('90.0.0');
  step('remove, keeping the data');
  const remove = (...more) => (win ? sh(path.join(PROGRAM, 'setup.exe'), '/uninstall', '/silent', ...more) : mac ? sh('/usr/local/bin/cypher-risk', 'uninstall') : sh('apt-get', more.length ? 'purge' : 'remove', '-y', 'cypher-risk'));
  assert.equal(remove(), 0);
  assert.ok(!fs.existsSync(path.join(PROGRAM, 'app')));
  if (mac) assert.deepEqual(fs.readdirSync('/Applications').filter((f) => f.startsWith('CYPHER-Risk')), []);
  await assert.rejects(fetch(U));
  step('install again: the data is there');
  assert.equal(install('build/next'), 0);
  await same('90.0.0');
  if (win) {
    step('shared, with the temporary certificate: a browser on this computer opens it once Windows trusts it');
    const name = os.hostname().toLowerCase();
    const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].map((d) => path.join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find((f) => fs.existsSync(f));
    const chrome = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].map((d) => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')).find((f) => fs.existsSync(f));
    const browsers = [edge, chrome].filter(Boolean);
    assert.ok(browsers.length);
    const opens = (exe) => {
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-'));
      const r = spawnSync(exe, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, '--dump-dom', `https://${name}:8443/api/health`], { encoding: 'utf8', timeout: 60_000 });
      console.log(`${path.basename(exe)}: ${r.stdout.slice(0, 200)}`);
      return r.stdout.includes('CYPHER-Risk') && r.stdout.includes('90.0.0');
    };
    const shared = ['/mode=shared', `/name=${name}`, '/port=8443'];
    assert.equal(install('build/next', ...shared), 0);
    for (const b of browsers) assert.ok(!opens(b), 'refused before');
    assert.equal(install('build/next', '/trust'), 0);
    for (const b of browsers) assert.ok(opens(b), 'accepted after');
    const ours = () => spawnSync('powershell', ['-NoProfile', '-Command', "@(Get-ChildItem Cert:\\LocalMachine\\Root | Where-Object Subject -like '*CYPHER-Risk*').Count"], { encoding: 'utf8', env: { ...process.env, PSModulePath: undefined } }).stdout.trim();
    assert.equal(ours(), '1');
    assert.equal(install('build/next', ...shared), 0);
    assert.equal(ours(), '1', 'a new certificate takes the place of the earlier one');
    for (const b of browsers) assert.ok(opens(b), 'the new one is accepted');
    assert.equal(remove(), 0);
    assert.equal(ours(), '0');
    assert.equal(install('build/next'), 0);
  }
  step('remove with the data');
  if (mac) assert.equal(sh('/usr/local/bin/cypher-risk', 'delete-data', '--yes'), 0);
  assert.equal(remove('/deletedata'), 0);
  assert.ok(!fs.existsSync(mac ? `${HOME}/data` : HOME));
  console.log('\nAll steps passed');
} catch (e) {
  console.error(`\nFAILED: ${e.stack}`);
  if (e.cause) console.error('because:', e.cause);
  if (process.platform === 'linux') for (const a of [['systemctl', 'status', 'cypher-risk', '--no-pager', '-l'], ['journalctl', '-u', 'cypher-risk', '--no-pager', '-n', '60']]) sh(...a);
  for (const f of [path.join(HOME, 'logs', 'install.log'), path.join(HOME, 'logs', 'service.log'), '/var/log/cypher-risk/install.log', '/Library/Logs/CYPHER-Risk/install.log', '/Library/Logs/CYPHER-Risk/service.log']) if (fs.existsSync(f)) console.error(`--- ${f}\n${fs.readFileSync(f, 'utf8').slice(-6000)}`);
  process.exit(1);
}
