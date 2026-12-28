#!/usr/bin/env node
// Installs the real package ON THIS COMPUTER, uses it, updates it, makes an update fail, repairs and removes it.
// Only for a computer made for tests (.github/workflows/installers.yml): it needs administrator rights and ends by
// deleting the data of CYPHER-Risk. It refuses to run elsewhere.
//   packages: dist/installers (this version), build/next (a later one), build/broken (a later one that cannot start)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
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
const call = async (p, body) => {
  const r = await fetch(U + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie }, body: body && JSON.stringify(body) });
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
    const acl = spawnSync('icacls', [`${HOME}\\data`, `${HOME}\\cypher-risk.env`], { encoding: 'utf8' }).stdout;
    console.log(acl);
    assert.match(acl, /NT SERVICE\\CYPHER-Risk/);
    assert.doesNotMatch(acl, /BUILTIN\\Users|Everyone|Authenticated Users/);
    assert.match(spawnSync('sc', ['qc', 'CYPHER-Risk'], { encoding: 'utf8' }).stdout, /NT SERVICE\\CYPHER-Risk/);
    assert.equal(sh('reg', 'query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\CYPHER-Risk', '/reg:64'), 0);
  } else assert.equal(fs.statSync(mac ? `${HOME}/data` : HOME).mode & 0o007, 0);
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
  await assert.rejects(fetch(U));
  step('install again: the data is there');
  assert.equal(install('build/next'), 0);
  await same('90.0.0');
  step('remove with the data');
  if (mac) assert.equal(sh('/usr/local/bin/cypher-risk', 'delete-data', '--yes'), 0);
  assert.equal(remove('/deletedata'), 0);
  assert.ok(!fs.existsSync(mac ? `${HOME}/data` : HOME));
  console.log('\nAll steps passed');
} catch (e) {
  console.error(`\nFAILED: ${e.stack}`);
  for (const f of [path.join(HOME, 'logs', 'install.log'), path.join(HOME, 'logs', 'service.log'), '/var/log/cypher-risk/install.log', '/Library/Logs/CYPHER-Risk/install.log', '/Library/Logs/CYPHER-Risk/service.log']) if (fs.existsSync(f)) console.error(`--- ${f}\n${fs.readFileSync(f, 'utf8').slice(-6000)}`);
  process.exit(1);
}
