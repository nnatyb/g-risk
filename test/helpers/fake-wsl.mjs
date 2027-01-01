// Stands in for wsl.exe in the tests: a "Linux" in a folder, with a small systemctl and the shell of this computer.
// FAKE_LINUX: that folder. unit.json: { unit, home, node }. Everything the scripts of CYPHER-Risk run there is real.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.FAKE_LINUX;
const state = (f) => path.join(root, f);
const posix = (p) => (process.platform === 'win32' ? p.replace(/^([A-Za-z]):/, (m, d) => `/${d.toLowerCase()}`).replaceAll('\\', '/') : p);
const unit = JSON.parse(fs.readFileSync(state('unit.json'), 'utf8'));

export function systemctl([command, ...args]) {
  const name = args.filter((a) => !a.startsWith('-')).at(-1);
  const active = fs.existsSync(state('pid'));
  const enabled = fs.existsSync(state('enabled'));
  fs.appendFileSync(state('systemctl.txt'), `${command} ${name}\n`);
  if (command === 'show') {
    if (name !== unit.unit) return 0;
    const value = { FragmentPath: '/etc/systemd/system/x.service', WorkingDirectory: posix(unit.home), Environment: '', ExecStart: `{ path=${unit.node} ; argv[]=node server.js ; }` }[args[args.indexOf('-p') + 1]];
    console.log(value);
    return 0;
  }
  if (name !== unit.unit) return 5;
  if (command === 'is-active') { console.log(active ? 'active' : 'inactive'); return active ? 0 : 3; }
  if (command === 'is-enabled') { console.log(enabled ? 'enabled' : 'disabled'); return enabled ? 0 : 1; }
  if (command === 'enable') fs.writeFileSync(state('enabled'), '');
  if (command === 'disable') fs.rmSync(state('enabled'), { force: true });
  if (command === 'stop' && active) {
    // As hard as it gets: nothing is closed, and the write-ahead log of the database stays.
    try { process.kill(Number(fs.readFileSync(state('pid'), 'utf8')), 'SIGKILL'); } catch { /* it had ended */ }
    fs.rmSync(state('pid'));
  }
  if (command === 'start' && !active) {
    if (process.env.FAKE_LINUX_FAIL === 'start') return 1;
    let pid = 0;
    if (unit.server) {
      const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('CYPHER_RISK_')));
      // Not the Node.js of the setup under test, which could then not be removed.
      const p = spawn(process.env.FAKE_LINUX_NODE ?? process.execPath, [`--env-file-if-exists=${path.join(unit.home, unit.env)}`, unit.server], { cwd: path.dirname(unit.server), env: { ...clean, CYPHER_RISK_HOME: unit.home }, detached: true, stdio: 'ignore', windowsHide: true });
      p.unref();
      pid = p.pid;
    }
    fs.writeFileSync(state('pid'), String(pid || 999999));
  }
  return 0;
}

if (process.argv[2] === 'systemctl') process.exit(systemctl(process.argv.slice(3)));
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = process.platform === 'win32' ? path.join(spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim(), '..', '..', '..', 'usr', 'bin') : '';
  const bin = state('bin');
  fs.mkdirSync(bin, { recursive: true });
  const me = posix(fileURLToPath(import.meta.url));
  fs.writeFileSync(path.join(bin, 'systemctl'), `#!/bin/sh\nexec '${posix(process.execPath)}' '${me}' systemctl "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'node'), `#!/bin/sh\nexec '${posix(process.execPath)}' "$@"\n`, { mode: 0o755 });
  if (process.env.FAKE_LINUX_FAIL === 'tar') fs.writeFileSync(path.join(bin, 'tar'), '#!/bin/sh\nhead -c 3000 /dev/zero | tr "\\0" x\nexit 2\n', { mode: 0o755 });
  else fs.rmSync(path.join(bin, 'tar'), { force: true });
  const p = spawn(path.join(git, process.platform === 'win32' ? 'sh.exe' : 'sh').replace(/^sh$/, '/bin/sh'), ['-s'], { stdio: 'inherit', env: { ...process.env, TMPDIR: posix(root), PATH: [bin, git, process.env.PATH].filter(Boolean).join(path.delimiter) } });
  p.on('exit', (c) => process.exit(c ?? 1));
}
