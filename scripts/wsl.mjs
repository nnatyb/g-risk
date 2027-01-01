// Takes over the CYPHER-Risk that runs in a Linux of this Windows (WSL), for example Ubuntu. Linux is asked through
// wsl.exe: nothing is installed there, no file is deleted there, and only its service is stopped or started. What
// comes back is treated as data: names are checked and every file is compared with its SHA-256.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { APP_ID } from '../src/core/app.js';
import { OLD } from '../src/core/legacy.js';
import { modernSettings } from '../src/server/legacy.js';
import { DATA_VERSION } from '../src/server/db.js';
import { parseEnv } from 'node:util';

const quote = (s) => `'${String(s).replaceAll("'", `'\\''`)}'`;
const DATABASE = new RegExp(`^(${APP_ID}|${OLD.id})\\.db(-wal|-shm)?$`);
// Files of the run there, not of the data.
const LEFT = new Set(['care.json', 'last-problem.json']);

const LOOK = `
for u in ${APP_ID} ${OLD.id}; do
  f=$(systemctl show -p FragmentPath --value "$u" 2>/dev/null) && [ -n "$f" ] || continue
  dir=$(systemctl show -p WorkingDirectory --value "$u"); dir=\${dir#!}
  [ -f "$dir/server.js" ] || continue
  home=$(systemctl show -p Environment --value "$u" | tr ' ' '\\n' | sed -n 's/^CYPHER_RISK_HOME=//p' | head -n 1)
  home=\${home:-$dir}
  echo "unit=$u"; echo "program=$dir"; echo "home=$home"
  echo "active=$(systemctl is-active "$u")"; echo "enabled=$(systemctl is-enabled "$u" 2>/dev/null)"
  echo "node=$(systemctl show -p ExecStart --value "$u" | sed -n 's/.*path=\\([^ ;]*\\).*/\\1/p' | head -n 1)"
  echo "package=$(base64 -w0 < "$dir/package.json")"
  for e in ${APP_ID}.env ${OLD.id}.env; do [ -f "$home/$e" ] && { echo "env=$e"; echo "settings=$(base64 -w0 < "$home/$e")"; break; }; done
  exit 0
done
exit 44
`;

/** Takes a tar stream apart into \`to\`: files and folders only, never outside of it. */
export async function unpack(stream, to, { refuse = (m) => new Error(m) } = {}) {
  const root = path.resolve(to);
  const it = stream[Symbol.asyncIterator]();
  let rest = Buffer.alloc(0);
  const more = async () => {
    const { value, done } = await it.next();
    if (done) return false;
    rest = rest.length ? Buffer.concat([rest, value]) : value;
    return true;
  };
  const take = async (n) => {
    while (rest.length < n) if (!(await more())) throw refuse('the copy was cut short');
    const b = rest.subarray(0, n);
    rest = rest.subarray(n);
    return b;
  };
  const number = (b) => (b[0] & 0x80 ? Number(BigInt(`0x${Buffer.concat([Buffer.from([b[0] & 0x7f]), b.subarray(1)]).toString('hex')}`)) : parseInt(b.toString('latin1').replace(/\0.*$/, '').trim() || '0', 8));
  const text = (b) => b.toString('utf8').replace(/\0[\s\S]*$/, '');
  let longName = null;
  let count = 0;
  const seen = new Set();
  for (;;) {
    const h = Buffer.from(await take(512));
    if (h.every((x) => x === 0)) break;
    const size = number(h.subarray(124, 136));
    const type = String.fromCharCode(h[156] || 48);
    const pad = (512 - (size % 512)) % 512;
    if (type === 'L' || type === 'x' || type === 'g') {
      if (size > 1048576) throw refuse('a name is too long');
      const body = Buffer.from(await take(size));
      await take(pad);
      if (type === 'L') longName = text(body);
      if (type === 'x') {
        for (let at = 0; at < body.length;) {
          const space = body.indexOf(32, at);
          const n = Number(body.toString('latin1', at, space));
          if (!(n > 0)) throw refuse('a header is damaged');
          const line = body.toString('utf8', space + 1, at + n - 1);
          if (line.startsWith('path=')) longName = line.slice(5);
          at += n;
        }
      }
      continue;
    }
    const prefix = h.toString('latin1', 257, 262) === 'ustar' && h[263] !== 32 ? text(h.subarray(345, 500)) : '';
    const name = (longName ?? (prefix ? `${prefix}/` : '') + text(h.subarray(0, 100))).replace(/^\.\//, '').replace(/\/$/, '');
    longName = null;
    if (name === '' || name === '.') continue;
    const parts = name.split('/');
    // Windows cannot hold these names, or would read them as another place.
    if (parts.some((p) => !p || p === '..' || p === '.' || /[<>:"\\|?*\u0000-\u001f]|[. ]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p))) throw refuse(`Windows cannot hold a file named "${name}"`);
    const target = path.join(root, ...parts);
    if (!target.startsWith(root + path.sep)) throw refuse(`"${name}" is outside of the folder`);
    if (type === '5') {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    if (type !== '0') throw refuse(`"${name}" is a link or a special file`);
    if (seen.has(target.toLowerCase())) throw refuse(`two files have the name "${name}" on Windows`);
    seen.add(target.toLowerCase());
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const fd = fs.openSync(target, 'wx', 0o600);
    try {
      for (let left = size; left > 0;) {
        if (!rest.length && !(await more())) throw refuse('the copy was cut short');
        const b = rest.subarray(0, left);
        fs.writeSync(fd, b);
        rest = rest.subarray(b.length);
        left -= b.length;
      }
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    const when = number(h.subarray(136, 148));
    fs.utimesSync(target, when, when);
    await take(pad);
    count++;
  }
  while (await more()) rest = Buffer.alloc(0); // the blocks after the end
  return count;
}

const sha = (file) => {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const b = Buffer.alloc(1048576);
  try {
    for (let n; (n = fs.readSync(fd, b)) > 0;) h.update(b.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
};
const filesOf = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll(path.sep, '/')).sort();

export class Linux {
  /** program: the full path of wsl.exe. */
  constructor(distro, { program, T = (en) => en } = {}) {
    if (!/^[\w.-]+( [\w.-]+)*$/.test(distro) || distro.startsWith('-')) throw new Error(`Not a name of a Linux: ${distro}`);
    this.distro = distro;
    this.T = T;
    this.command = program ?? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wsl.exe');
  }

  /** Runs a script as the administrator of that Linux. onOut: receives the output as a stream. */
  async run(script, { onOut, allow = [] } = {}) {
    const args = ['-d', this.distro, '-u', 'root', '--exec', '/bin/sh', '-s'];
    // Tests give a program of their own, written in JavaScript.
    const p = this.command.endsWith('.mjs') ? spawn(process.execPath, [this.command, ...args], { stdio: 'pipe', windowsHide: true }) : spawn(this.command, args, { stdio: 'pipe', windowsHide: true, env: { ...process.env, WSL_UTF8: '1' } });
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
    p.stdin.on('error', () => {}); // it ended before it read everything: the exit code says why
    const code = new Promise((ok, no) => p.on('close', ok).on('error', no));
    p.stdin.end(`${script}\n`);
    let out;
    try {
      if (onOut) out = await onOut(p.stdout);
      else {
        const parts = [];
        for await (const d of p.stdout) parts.push(d);
        out = Buffer.concat(parts).toString('utf8');
      }
    } catch (e) {
      p.stdout.resume();
      const ended = await Promise.race([code.catch(() => 1), new Promise((r) => setTimeout(r, 3000, null).unref())]);
      if (ended === null) p.kill();
      // What Linux says is the cause; a copy cut short is only what follows from it.
      if (ended && err.trim()) e.message += ` (${err.trim().slice(-500)})`;
      throw e;
    }
    const c = await code;
    if (c !== 0 && !allow.includes(c)) throw new Error(this.T(`${this.distro} answered with an error (${c}): `, `${this.distro} a répondu par une erreur (${c}) : `) + (err.trim() || out?.toString().trim().slice(-500)));
    return { code: c, out };
  }

  /** What is there. Changes nothing, but starts that Linux when it is stopped. */
  async look() {
    const { code, out } = await this.run(LOOK, { allow: [44] });
    if (code === 44) throw new Error(this.T(`There is no CYPHER-Risk service in ${this.distro}.`, `Il n’y a pas de service CYPHER-Risk dans ${this.distro}.`));
    const o = Object.fromEntries(out.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
    const decode = (s) => Buffer.from(s ?? '', 'base64').toString('utf8');
    const settings = modernSettings({ ...parseEnv(decode(o.settings)) });
    const at = (p) => path.posix.resolve(o.home, p);
    this.found = {
      unit: o.unit, home: o.home, node: o.node, active: o.active === 'active', enabled: o.enabled === 'enabled',
      version: JSON.parse(decode(o.package)).version, env: o.env ?? null, settingsText: decode(o.settings),
      data: at(settings.CYPHER_RISK_DATA || 'data'), port: Number(settings.CYPHER_RISK_PORT || 4380),
      secure: Boolean(settings.CYPHER_RISK_TLS_PFX || settings.CYPHER_RISK_TLS_CERT),
      certificates: Object.fromEntries(['CERT', 'KEY', 'PFX'].map((k) => `CYPHER_RISK_TLS_${k}`).filter((k) => settings[k]).map((k) => [k, at(settings[k])])),
    };
    const size = await this.run(`du -sk -- ${quote(this.found.data)} | cut -f1`);
    this.found.megabytes = Math.ceil(Number(size.out.trim()) / 1024);
    const { settingsText, ...shown } = this.found;
    void settingsText;
    return shown;
  }

  /**
   * Copies data, settings and certificates into the empty folder `to`, laid out like an installation.
   * live: the service keeps running there; the database is then copied by SQLite itself, in one consistent state.
   */
  async copy(to, { live = false } = {}) {
    await this.look();
    try {
      return await this.#copy(to, live);
    } catch (e) {
      if (!live && this.stopped && this.found.active) await this.start().catch(() => {}); // it goes on there
      throw e;
    }
  }
  async #copy(to, live) {
    const f = this.found;
    const refuse = (m) => new Error(this.T(`The copy from ${this.distro} stopped: ${m}.`, `La copie depuis ${this.distro} s’est arrêtée : ${m}.`));
    if (fs.existsSync(to) && fs.readdirSync(to).length) throw new Error(this.T(`The folder ${to} is not empty.`, `Le dossier ${to} n’est pas vide.`));
    const free = (() => { fs.mkdirSync(to, { recursive: true, mode: 0o700 }); const s = fs.statfsSync(to); return (s.bavail * s.bsize) / 1048576; })();
    if (free < f.megabytes * 3 + 200) throw Object.assign(new Error(this.T(`There is not enough free space: ${f.megabytes * 3 + 200} MB are needed.`, `Il n’y a pas assez de place : il faut ${f.megabytes * 3 + 200} Mo.`)), { code: 'ENOSPC' });
    const data = path.join(to, 'data');
    fs.mkdirSync(data);
    if (!live) await this.stop();

    const D = quote(f.data);
    // The names of everything that is not a plain file or folder: none is expected.
    const odd = (await this.run(`find ${D} ! -type f ! -type d | head -n 3`)).out.trim();
    if (odd) throw refuse(`"${odd.split('\n')[0]}" is a link or a special file`);
    const without = live ? "! -name '*.db' ! -name '*.db-wal' ! -name '*.db-shm' ! -name '*.log'" : '';
    const list = live ? `find . -type f \\( -path './backups/*' -o ${without} \\)` : 'find . -type f';
    const database = (await this.run(`cd ${D} && for d in ${APP_ID}.db ${OLD.id}.db; do [ -f "$d" ] && { echo "$d"; break; }; done; :`)).out.trim();
    if (!database) throw refuse('there is no database');

    const sums = new Map();
    const hashes = async (script) => {
      for (const l of (await this.run(script)).out.split('\0').filter(Boolean)) sums.set(l.slice(66).replace(/^\.\//, ''), l.slice(0, 64));
    };
    await hashes(`cd ${D} && ${list} -exec sha256sum -z {} +`);
    await this.run(`cd ${D} && ${list} -print0 | tar --null --no-recursion -T - -cf -`, { onOut: (s) => unpack(s, data, { refuse }) });
    if (live) {
      const snapshot = `T=$(mktemp -d "\${TMPDIR:-/var/tmp}/cypher-risk-copy.XXXXXX") || exit 1; trap 'rm -rf "$T"' EXIT; chmod 700 "$T"
SRC=${quote(path.posix.join(f.data, database))} DST="$T/${database}" ${quote(f.node)} --no-warnings --input-type=module -e 'import { DatabaseSync, backup } from "node:sqlite"; const d = new DatabaseSync(process.env.SRC, { readOnly: true }); await backup(d, process.env.DST); d.close(); const c = new DatabaseSync(process.env.DST); c.exec("PRAGMA journal_mode = DELETE"); c.close();' </dev/null >&2 || exit 1
cd "$T" && sha256sum < ${database} > sum && tar -cf - ${database} sum`;
      await this.run(snapshot, { onOut: (s) => unpack(s, data, { refuse }) });
      const sum = fs.readFileSync(path.join(data, 'sum'), 'utf8').slice(0, 64);
      fs.rmSync(path.join(data, 'sum'));
      if (sum !== sha(path.join(data, database))) throw refuse(`"${database}" is not identical`);
    }

    // Every file, both ways.
    const there = [...sums.keys()].sort();
    const here = filesOf(data).filter((x) => !live || x !== database);
    if (there.join('\n') !== here.join('\n')) throw refuse('the lists of files differ');
    for (const name of here) if (sha(path.join(data, name)) !== sums.get(name)) throw refuse(`"${name}" is not identical`);
    if (!live && (await this.run(`systemctl is-active ${f.unit} || :`)).out.trim() === 'active') throw refuse('the service was started again there');
    for (const x of LEFT) fs.rmSync(path.join(data, x), { force: true });

    // Settings and certificates, with places that exist in this layout.
    let text = f.settingsText.replace(/\r\n/g, '\n');
    const set = (key, value) => {
      const old = OLD.env + key.slice('CYPHER_RISK_'.length);
      const line = new RegExp(`^[ \\t]*(?:${key}|${old})[ \\t]*=.*$`, 'm');
      text = line.test(text) ? text.replace(line, (l) => `${l.split('=')[0].trim()}=${value}`) : `${text}\n${key}=${value}\n`;
    };
    set('CYPHER_RISK_DATA', './data');
    if (/^[ \t]*(CYPHER_RISK|GRISK)_LOG[ \t]*=/m.test(text)) set('CYPHER_RISK_LOG', './data/cypher-risk.log');
    const names = new Set();
    for (const [key, file] of Object.entries(f.certificates)) {
      const name = path.posix.basename(file).replace(/[^\w.-]/g, '_');
      if (names.has(name)) throw refuse(`two certificate files are named "${name}"`);
      names.add(name);
      fs.mkdirSync(path.join(to, 'certs'), { recursive: true });
      const body = Buffer.from((await this.run(`base64 -w0 < ${quote(file)}`)).out.trim(), 'base64');
      const sum = (await this.run(`sha256sum < ${quote(file)}`)).out.slice(0, 64);
      fs.writeFileSync(path.join(to, 'certs', name), body, { mode: 0o600 });
      if (!body.length || sha(path.join(to, 'certs', name)) !== sum) throw refuse(`"${name}" is not identical`);
      set(key, `./certs/${name}`);
    }
    fs.writeFileSync(path.join(to, f.env ?? `${APP_ID}.env`), text || `CYPHER_RISK_PORT=${f.port}\nCYPHER_RISK_DATA=./data\n`, { mode: 0o600 });

    const { contents, currentDatabase } = await import('./manage.mjs');
    const c = contents(currentDatabase(data), { digest: true });
    if (c.format > DATA_VERSION) throw refuse(this.T(`its data comes from a newer version (${f.version})`, `ses données viennent d’une version plus récente (${f.version})`));
    return { distro: this.distro, unit: f.unit, folder: f.home, version: f.version, port: f.port, secure: f.secure, wasActive: f.active, wasEnabled: f.enabled, files: here.length + (live ? 1 : 0), certificates: names.size, format: c.format, tableCount: Object.keys(c.tables).length, rowCount: Object.values(c.tables).reduce((a, b) => a + b, 0), tables: c.tables, digest: c.digest };
  }

  async #unit() {
    if (!this.found) await this.look();
    return this.found.unit;
  }
  async stop() {
    const u = await this.#unit();
    this.stopped = true;
    await this.run(`systemctl stop ${u} && [ "$(systemctl is-active ${u})" != active ]`);
    return { stopped: u };
  }
  /** As before the move: started, and with that Linux. */
  async start() {
    const u = await this.#unit();
    await this.run(`systemctl enable ${u} >/dev/null 2>&1; systemctl start ${u} && i=0; while [ "$(systemctl is-active ${u})" != active ]; do i=$((i+1)); [ $i -lt 20 ] || exit 1; sleep 0.5; done`);
    return { started: u, port: this.found.port, secure: this.found.secure };
  }
  /** After the move: stopped, and it stays stopped. Nothing is deleted. */
  async retire() {
    const u = await this.#unit();
    await this.run(`systemctl stop ${u}; systemctl disable ${u} >/dev/null 2>&1; [ "$(systemctl is-active ${u})" != active ] && [ "$(systemctl is-enabled ${u} 2>/dev/null)" != enabled ]`);
    return { retired: u, folder: this.found.home };
  }
}
