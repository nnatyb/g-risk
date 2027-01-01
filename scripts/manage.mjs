#!/usr/bin/env node
// Looks after an installation of CYPHER-Risk. The installers use it, and so can an administrator:
//
//   node scripts/manage.mjs status               is it running, where, with which data
//   node scripts/manage.mjs wait [--seconds 60]  wait until it answers (exit code 1 if it does not)
//   node scripts/manage.mjs problem              why it did not start the last time
//   node scripts/manage.mjs support [--out FILE] make a support file, without secrets or risk data
//   node scripts/manage.mjs backup --to FOLDER   complete copy of data, settings and certificates (stop it first)
//   node scripts/manage.mjs restore --from FOLDER   put such a copy back (stop it first)
//   node scripts/manage.mjs inspect --from FOLDER   what another installation holds
//   node scripts/manage.mjs import --from FOLDER    take over its data, settings and certificates (stop it first)
//   node scripts/manage.mjs certificate          the temporary HTTPS certificate in use, for a program that trusts it
//   node scripts/manage.mjs port [--want 4380]   the first free port from this one
//   node scripts/manage.mjs recover              when the database is damaged: back to the latest good daily copy (stop it first)
//                     --stopped: whoever calls has stopped it; what answers at this address is another one
//   node scripts/manage.mjs wsl-look --distro Ubuntu                the CYPHER-Risk in a Linux of this Windows
//   node scripts/manage.mjs wsl-copy --distro Ubuntu --to FOLDER    stop it there and copy it, every file compared
//                                    (--live: a consistent copy without stopping it, for a rehearsal)
//   node scripts/manage.mjs wsl-start | wsl-retire --distro Ubuntu  start it there again, or switch it off for good
//
//   --home FOLDER   the folder of the settings (default: CYPHER_RISK_HOME, else the program's folder)
//   --json          answer for a program
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, backup as copyDatabase } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { APP_ID, APP_NAME } from '../src/core/app.js';
import { OLD } from '../src/core/legacy.js';
import { Certificate } from '../src/server/certificate.js';
import { DATA_VERSION } from '../src/server/db.js';
import { databaseFile, readSettings, upgradeSettingsFile } from '../src/server/legacy.js';
import { explain, homeOf, lastProblem, problemOf, systemLang } from '../src/server/startup.js';

const PROGRAM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(PROGRAM, 'package.json'), 'utf8')).version;
const lang = systemLang();
const T = (en, fr) => (lang === 'fr' ? fr : en);
const DATABASES = [`${APP_ID}.db`, `${OLD.id}.db`];
const isDatabase = (f) => DATABASES.some((d) => f === d || f === `${d}-wal` || f === `${d}-shm`);

/** Paths and address of the installation whose settings are in `home`. */
export function installation(home) {
  const s = readSettings(home) ?? {};
  const secure = Boolean(s.CYPHER_RISK_TLS_PFX || (s.CYPHER_RISK_TLS_CERT && s.CYPHER_RISK_TLS_KEY));
  const port = Number(s.CYPHER_RISK_PORT || 4380);
  return {
    home,
    settings: s,
    dataDir: path.resolve(home, s.CYPHER_RISK_DATA || 'data'),
    log: s.CYPHER_RISK_LOG ? path.resolve(home, s.CYPHER_RISK_LOG) : null,
    port,
    secure,
    shared: !['127.0.0.1', 'localhost', '::1'].includes(s.CYPHER_RISK_HOST || '127.0.0.1'),
    url: s.CYPHER_RISK_PUBLIC_URL || `${secure ? 'https' : 'http'}://localhost:${port}`,
  };
}

/** The answer of the health check, or null. */
export function health({ port, secure }) {
  return new Promise((resolve) => {
    const req = (secure ? https : http).get({ host: '127.0.0.1', port, path: '/api/health', rejectUnauthorized: false, timeout: 3000 }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => {
        try {
          const o = JSON.parse(body);
          resolve(o.ok && [APP_NAME, OLD.name].includes(o.name) ? o : null);
        } catch {
          resolve(null); // another program
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

async function freePort(want) {
  const { portFree } = await import('./setup.mjs');
  for (let p = want; p < want + 50 && p < 65536; p++) if ((await portFree(p, '0.0.0.0')) === true && (await portFree(p, '127.0.0.1')) === true) return p;
  return null;
}

/**
 * Rows of each table, and the format of the data. Throws when the database is damaged.
 * digest: also a fingerprint of the content of each table, whatever the order of its rows.
 */
export function contents(file, { digest = false } = {}) {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 3000');
    const state = Object.values(db.prepare('PRAGMA quick_check(1)').get())[0];
    if (state !== 'ok') throw new Error(`database disk image is malformed: ${state}`);
    const tables = {};
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) tables[name] = db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get().n;
    const out = { format: db.prepare('PRAGMA user_version').get().user_version, tables };
    if (digest) out.digest = Object.fromEntries(Object.keys(tables).map((name) => [name, fingerprint(db, name)]));
    return out;
  } finally {
    db.close();
  }
}
function fingerprint(db, table) {
  const q = db.prepare(`SELECT * FROM "${table.replaceAll('"', '""')}"`);
  q.setReadBigInts(true);
  let sum = 0n;
  for (const row of q.iterate()) {
    const h = crypto.createHash('sha256');
    for (const [k, v] of Object.entries(row)) {
      const b = v instanceof Uint8Array ? Buffer.from(v) : Buffer.from(String(v), 'utf8');
      h.update(`${k}:${v === null ? 'null' : typeof v}:${b.length}:`).update(b);
    }
    sum += BigInt(`0x${h.digest('hex')}`);
  }
  return (sum % (1n << 256n)).toString(16).padStart(64, '0');
}
export const currentDatabase = (dataDir) => DATABASES.map((f) => path.join(dataDir, f)).find((f) => fs.existsSync(f)) ?? null;

/** Copies a data folder and checks the copy. `skip`: names left out. A database that cannot be read is copied as it is. */
async function copyData(from, to, { skip = [] } = {}) {
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) if (!isDatabase(f) && !skip.includes(f)) fs.cpSync(path.join(from, f), path.join(to, f), { recursive: true, preserveTimestamps: true });
  const source = currentDatabase(from);
  if (!source) return { database: false };
  const target = path.join(to, path.basename(source));
  let before;
  try {
    before = contents(source, { digest: true });
  } catch (e) {
    if (problemOf(e) === 'dataLocked') throw e;
    for (const f of fs.readdirSync(from).filter(isDatabase)) fs.copyFileSync(path.join(from, f), path.join(to, f));
    return { database: true, damaged: e.message };
  }
  fs.rmSync(target, { force: true });
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    await copyDatabase(db, target);
  } finally {
    db.close();
  }
  const after = contents(target, { digest: true });
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error(T('The copy of the database is not complete.', 'La copie de la base de données est incomplète.'));
  return { database: true, ...after };
}

const SETTING_FILES = [`${APP_ID}.env`, `${OLD.id}.env`];

export async function backup(home, to) {
  const { dataDir } = installation(home);
  if (fs.existsSync(to) && fs.readdirSync(to).length) throw new Error(T(`The folder ${to} is not empty.`, `Le dossier ${to} n’est pas vide.`));
  fs.mkdirSync(to, { recursive: true, mode: 0o700 });
  // The daily copies stay where they are: an update does not touch them.
  const data = fs.existsSync(dataDir) ? await copyData(dataDir, path.join(to, 'data'), { skip: ['backups', 'logs', 'care.json'] }) : { database: false };
  for (const f of SETTING_FILES) if (fs.existsSync(path.join(home, f))) fs.copyFileSync(path.join(home, f), path.join(to, f));
  if (fs.existsSync(path.join(home, 'certs'))) fs.cpSync(path.join(home, 'certs'), path.join(to, 'certs'), { recursive: true });
  const about = { app: APP_ID, version: VERSION, at: new Date().toISOString(), dataDir, ...data };
  fs.writeFileSync(path.join(to, 'backup.json'), JSON.stringify(about, null, 1));
  return about;
}

export async function restore(home, from) {
  const about = JSON.parse(fs.readFileSync(path.join(from, 'backup.json'), 'utf8'));
  if (about.app !== APP_ID) throw new Error(T(`${from} is not a CYPHER-Risk backup.`, `${from} n’est pas une sauvegarde de CYPHER-Risk.`));
  const saved = path.join(from, 'data');
  // Read the copy before anything is replaced.
  if (about.database && !about.damaged && JSON.stringify(contents(currentDatabase(saved)).tables) !== JSON.stringify(about.tables)) throw new Error(T('The backup is not complete.', 'La sauvegarde est incomplète.'));
  for (const f of SETTING_FILES) {
    fs.rmSync(path.join(home, f), { force: true });
    if (fs.existsSync(path.join(from, f))) fs.copyFileSync(path.join(from, f), path.join(home, f));
  }
  if (fs.existsSync(path.join(from, 'certs'))) fs.cpSync(path.join(from, 'certs'), path.join(home, 'certs'), { recursive: true });
  const { dataDir } = installation(home);
  fs.mkdirSync(dataDir, { recursive: true });
  for (const f of fs.readdirSync(dataDir).filter(isDatabase)) fs.rmSync(path.join(dataDir, f), { force: true });
  if (fs.existsSync(saved)) fs.cpSync(saved, dataDir, { recursive: true });
  return about;
}

export async function inspect(folder) {
  const i = installation(folder);
  const file = currentDatabase(i.dataDir);
  const read = (f) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8'));
    } catch {
      return null;
    }
  };
  const pkg = read('package.json');
  const out = { folder, application: [APP_ID, OLD.id].includes(pkg?.name) ? pkg.version : null, dataDir: i.dataDir, port: i.port, secure: i.secure, shared: i.shared, url: i.url, database: Boolean(file), knownFormat: DATA_VERSION };
  if (file) {
    try {
      Object.assign(out, contents(file));
    } catch (e) {
      out.problem = problemOf(e);
    }
  }
  return out;
}

/** The certificate that our own setup made, or its renewal, as the server uses it. Null for any other one: that is not ours to trust. */
export function temporaryCertificate(home) {
  const { settings: s, dataDir } = installation(home);
  if (s.CYPHER_RISK_TLS_PFX || !s.CYPHER_RISK_TLS_CERT || !s.CYPHER_RISK_TLS_KEY) return null;
  const c = new Certificate({ cert: path.resolve(home, s.CYPHER_RISK_TLS_CERT), key: path.resolve(home, s.CYPHER_RISK_TLS_KEY), dataDir }).load();
  return c.own ? { names: c.names, until: c.until.toISOString(), der: new crypto.X509Certificate(c.cert).raw.toString('base64') } : null;
}

/**
 * Copies another installation into `home`. The other one is left as it is.
 * replace: data that is already here is set aside, in a folder of its own, instead of refusing.
 * local: only this computer opens it, whatever the other one allowed.
 */
export async function importFrom(home, from, { data, log, replaceEmpty, replace, local } = {}) {
  const old = installation(from);
  if (!currentDatabase(old.dataDir)) throw new Error(T(`There is no CYPHER-Risk data in ${from}.`, `Il n’y a pas de données CYPHER-Risk dans ${from}.`));
  const target = path.resolve(home, data ?? './data');
  // A new installation that nobody has used yet holds no account: it may be replaced.
  if (replaceEmpty && currentDatabase(target) && contents(currentDatabase(target)).tables.users === 0) {
    if (await health(installation(home))) throw new Error(T(`Stop ${APP_NAME} first.`, `Arrêtez d’abord ${APP_NAME}.`));
    for (const f of fs.readdirSync(target).filter(isDatabase)) fs.rmSync(path.join(target, f));
  }
  let aside = null;
  if (replace && currentDatabase(target)) {
    if (await health(installation(home))) throw new Error(T(`Stop ${APP_NAME} first.`, `Arrêtez d’abord ${APP_NAME}.`));
    aside = `${target}-before-${new Date().toISOString().replace(/[-:]|\..*/g, '').replace('T', '-')}`;
    fs.renameSync(target, aside);
  }
  if (currentDatabase(target)) throw new Error(T(`${target} already holds data. Nothing was replaced.`, `${target} contient déjà des données. Rien n’a été remplacé.`));
  if (await health(old)) throw new Error(T('The earlier installation is still running. Stop it first.', 'L’installation précédente fonctionne encore. Arrêtez-la d’abord.'));
  fs.mkdirSync(home, { recursive: true });
  const result = await copyData(old.dataDir, target, { skip: ['care.json'] });
  if (result.damaged) throw Object.assign(new Error(result.damaged), { problem: 'dataDamaged' });

  // Settings: the same file with today's names, and the places of this installation.
  const file = path.join(home, `${APP_ID}.env`);
  const name = SETTING_FILES.find((f) => fs.existsSync(path.join(from, f)));
  if (name) {
    // The settings of an unused installation give way to those of the earlier one.
    if (fs.existsSync(file)) fs.renameSync(file, `${file}.bak`);
    fs.copyFileSync(path.join(from, name), path.join(home, name));
    upgradeSettingsFile(home);
    fs.rmSync(path.join(home, `${OLD.id}.env.old`), { force: true });
  }
  let text = name ? fs.readFileSync(file, 'utf8') : `# CYPHER-Risk settings. Every setting is explained in ${APP_ID}.env.example. Restart CYPHER-Risk after a change.\nCYPHER_RISK_PORT=${old.port}\nCYPHER_RISK_HOST=127.0.0.1\n`;
  const setting = (key, value) => {
    const line = new RegExp(`^[ \\t]*${key}[ \\t]*=.*$`, 'm');
    text = line.test(text) ? text.replace(line, () => `${key}=${value}`) : `${text.replace(/\n*$/, '\n')}${key}=${value}\n`;
  };
  setting('CYPHER_RISK_DATA', data ?? './data');
  if (log) setting('CYPHER_RISK_LOG', log);
  if (local) setting('CYPHER_RISK_HOST', '127.0.0.1');
  for (const key of ['CYPHER_RISK_TLS_CERT', 'CYPHER_RISK_TLS_KEY', 'CYPHER_RISK_TLS_PFX']) {
    if (!old.settings[key]) continue;
    const source = path.resolve(from, old.settings[key]);
    if (path.relative(from, source).startsWith('..') || path.isAbsolute(path.relative(from, source))) continue; // kept elsewhere
    fs.mkdirSync(path.join(home, 'certs'), { recursive: true });
    fs.copyFileSync(source, path.join(home, 'certs', path.basename(source)));
    setting(key, `./certs/${path.basename(source)}`);
  }
  fs.writeFileSync(file, text, { mode: 0o600 });
  return { ...result, port: old.port, url: installation(home).url, aside };
}

/** A damaged database is set aside, and the latest daily copy that is complete takes its place. */
export function recover(home) {
  const { dataDir } = installation(home);
  const now = currentDatabase(dataDir);
  if (now) {
    try {
      contents(now);
      throw Object.assign(new Error(T('The database is not damaged: nothing was changed.', 'La base de données n’est pas endommagée : rien n’a été modifié.')), { fine: true });
    } catch (e) {
      if (e.fine || problemOf(e) !== 'dataDamaged') throw e;
    }
  }
  const dir = path.join(dataDir, 'backups');
  const copies = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^[\w-]+-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort((a, b) => b.slice(-13).localeCompare(a.slice(-13))) : [];
  const good = copies.find((f) => {
    try {
      return contents(path.join(dir, f)).format <= DATA_VERSION;
    } catch {
      return false;
    }
  });
  if (!good) throw new Error(T(`There is no complete daily copy in ${dir}. Nothing was changed.`, `Il n’y a pas de copie quotidienne complète dans ${dir}. Rien n’a été modifié.`));
  const aside = path.join(dataDir, `damaged-${new Date().toISOString().replace(/[-:]|\..*/g, '').replace('T', '-')}`);
  // The copy is complete under another name before anything moves.
  const next = path.join(dataDir, 'recovered.db.partial');
  fs.copyFileSync(path.join(dir, good), next);
  fs.mkdirSync(aside);
  for (const f of fs.readdirSync(dataDir).filter(isDatabase)) fs.renameSync(path.join(dataDir, f), path.join(aside, f));
  fs.renameSync(next, databaseFile(dataDir));
  return { day: good.slice(-13, -3), aside };
}

// ---------- support file ----------
const SHOWN = new Set(['PORT', 'HOST', 'DATA', 'LOG', 'BACKUP_KEEP', 'TRUST_PROXY'].map((k) => `CYPHER_RISK_${k}`));

/** Takes out of a text what identifies people or opens doors. */
export function redact(text) {
  const user = os.userInfo().username;
  return text
    .replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/g, '<setup code>')
    .replace(/\b(cypher_risk|grisk)_[A-Za-z0-9_-]{16,}/g, '<token>')
    .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi, '$1 <hidden>')
    .replace(/((?:password|passphrase|secret|token|api[-_ ]?key|authorization|cookie)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}]+)/gi, '$1<hidden>')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
    .replace(/(https?:\/\/)(?!localhost|127\.0\.0\.1|nodejs\.org|github\.com)[^\s/:"')]+/g, '$1<server>')
    .replace(/\b(?!127\.0\.0\.1|0\.0\.0\.0)\d{1,3}(\.\d{1,3}){3}\b/g, '<address>')
    .replaceAll(os.hostname(), '<computer>')
    .replace(new RegExp(`([\\\\/](?:Users|home)[\\\\/])${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'gi'), '$1<user>');
}

const quietly = (f, otherwise) => {
  try {
    return f();
  } catch (e) {
    return otherwise ?? `(${e.code ?? e.message})`;
  }
};
const run = (cmd, args) => quietly(() => execFileSync(cmd, args, { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim(), '(not available)');

export async function supportText(home) {
  const i = installation(home);
  const up = await health(i);
  const problem = lastProblem(home, i.dataDir);
  const file = currentDatabase(i.dataDir);
  const part = (title, body) => `== ${title}\n${body}\n`;
  const disk = quietly(() => {
    const s = fs.statfsSync(fs.existsSync(i.dataDir) ? i.dataDir : home);
    return `${Math.round((s.bavail * s.bsize) / 1048576)} MB free of ${Math.round((s.blocks * s.bsize) / 1048576)} MB`;
  });
  const database = file ? quietly(() => {
    const c = contents(file);
    return `size ${fs.statSync(file).size} bytes, format ${c.format} (this version: ${DATA_VERSION}), check ok\nrows: ${Object.entries(c.tables).map(([k, n]) => `${k} ${n}`).join(', ')}`;
  }) : 'none';
  const service = { linux: () => run('systemctl', ['status', APP_ID, '--no-pager', '-n', '0']), win32: () => run('sc.exe', ['query', APP_NAME]), darwin: () => run('launchctl', ['print', 'system/com.cypher-risk.server']).split('\n').slice(0, 20).join('\n') }[process.platform]?.() ?? '';
  const logs = [i.log, path.join(home, 'logs', 'install.log'), '/var/log/cypher-risk/install.log', '/Library/Logs/CYPHER-Risk/install.log'].filter((f, n, all) => f && all.indexOf(f) === n && fs.existsSync(f));
  return redact([
    `${APP_NAME} support file, ${new Date().toISOString()}\nMade on this computer and sent to nobody. It holds no password, key, name or risk. Read it before you send it.\n`,
    part('Version', `${APP_NAME} ${VERSION}, Node.js ${process.versions.node}, SQLite ${process.versions.sqlite}`),
    part('Computer', `${os.type()} ${os.release()} ${os.machine()}, ${os.version()}, ${Math.round(os.totalmem() / 1048576)} MB of memory, language ${lang}`),
    part('State', `${up ? `running (version ${up.version})` : 'not answering'} on port ${i.port}, ${i.secure ? 'HTTPS' : 'HTTP'}, ${i.shared ? 'shared' : 'this computer only'}`),
    part('Last problem', problem ? `${problem.at} ${problem.code}: ${problem.en.what}` : 'none'),
    part('Settings', Object.keys(i.settings).filter((k) => k.startsWith('CYPHER_RISK_')).map((k) => `${k}=${SHOWN.has(k) ? i.settings[k] : '<hidden>'}`).join('\n') || 'defaults'),
    part('Data folder', `${i.dataDir}\ndisk: ${disk}\n${quietly(() => fs.readdirSync(i.dataDir).map((f) => `  ${f}  ${fs.statSync(path.join(i.dataDir, f)).size}`).join('\n'))}`),
    part('Database', database),
    part('Service', service),
    ...logs.map((f) => part(`End of ${path.basename(f)}`, quietly(() => fs.readFileSync(f, 'utf8').split(/\r?\n/).slice(-200).join('\n')))),
  ].join('\n'));
}

// ---------- commands ----------
async function main() {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { home: { type: 'string' }, json: { type: 'boolean' }, seconds: { type: 'string' }, out: { type: 'string' }, to: { type: 'string' }, from: { type: 'string' }, want: { type: 'string' }, data: { type: 'string' }, log: { type: 'string' }, 'replace-empty': { type: 'boolean' }, replace: { type: 'boolean' }, local: { type: 'boolean' }, distro: { type: 'string' }, wsl: { type: 'string' }, live: { type: 'boolean' }, stopped: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
  const home = o.home ? path.resolve(o.home) : homeOf(PROGRAM);
  const need = (k) => o[k] ? path.resolve(o[k]) : (() => { throw new Error(T(`This command needs --${k} FOLDER.`, `Cette commande demande --${k} DOSSIER.`)); })();
  const say = (obj, ...lines) => console.log(o.json ? JSON.stringify(obj) : lines.map((l) => `  ${l}`).join('\n'));
  const command = positionals[0];
  if (o.help || !command) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0].replace(/^#!.*\n/, '').replace(/^\/\/ ?/gm, ''));
    return 0;
  }
  if (command === 'version') return say({ version: VERSION, dataVersion: DATA_VERSION }, `${APP_NAME} ${VERSION}`) ?? 0;
  const i = installation(home);
  if (command === 'status' || command === 'wait') {
    const end = Date.now() + 1000 * (command === 'wait' ? Number(o.seconds ?? 60) : 0);
    let up = await health(i);
    while (!up && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 400));
      up = await health(i);
    }
    const problem = up ? null : lastProblem(home, i.dataDir);
    const lines = up
      ? [T(`${APP_NAME} ${up.version} is running. Open ${i.url}`, `${APP_NAME} ${up.version} fonctionne. Ouvrez ${i.url}`)]
      : [T(`${APP_NAME} is not running.`, `${APP_NAME} ne fonctionne pas.`), ...(problem ? [problem[lang].what, problem[lang].data, problem[lang].fix, `(${problem.code})`] : [])];
    say({ running: Boolean(up), version: up?.version, url: i.url, port: i.port, dataDir: i.dataDir, log: i.log, problem }, ...lines, T(`Settings: ${home}`, `Paramètres : ${home}`), T(`Data: ${i.dataDir}`, `Données : ${i.dataDir}`));
    return up ? 0 : 1;
  }
  if (command === 'problem') {
    const p = lastProblem(home, i.dataDir);
    say(p, ...(p ? [p[lang].what, p[lang].data, p[lang].fix, `(${p.code}, ${p.at})`] : [T('No problem is recorded.', 'Aucun problème enregistré.')]));
    return 0;
  }
  if (command === 'port') {
    const p = await freePort(Number(o.want ?? 4380));
    console.log(o.json ? JSON.stringify({ port: p }) : (p ?? ''));
    return p ? 0 : 1;
  }
  if (command === 'support') {
    const file = path.resolve(o.out ?? `${APP_ID}-support-${new Date().toISOString().slice(0, 10)}.txt`);
    fs.writeFileSync(file, await supportText(home), { mode: 0o600 });
    say({ file }, T(`Support file: ${file}`, `Fichier d’assistance : ${file}`), T('It holds no password, key, name or risk. Read it, then send it to the person who helps you.', 'Il ne contient ni mot de passe, ni clé, ni nom, ni risque. Relisez-le, puis envoyez-le à la personne qui vous aide.'));
    return 0;
  }
  if (command === 'inspect') return say(await inspect(need('from')), JSON.stringify(await inspect(need('from')), null, 2)) ?? 0;
  if (command === 'certificate') {
    const c = temporaryCertificate(home);
    say(c ?? {}, c ? T(`Temporary certificate for ${c.names.join(', ')}, until ${c.until.slice(0, 10)}`, `Certificat provisoire pour ${c.names.join(', ')}, jusqu’au ${c.until.slice(0, 10)}`) : T('No temporary certificate is used.', 'Aucun certificat provisoire n’est utilisé.'));
    return 0;
  }
  if (command === 'backup' || command === 'restore') {
    if (!o.stopped && (await health(i))) throw new Error(T(`Stop ${APP_NAME} first.`, `Arrêtez d’abord ${APP_NAME}.`));
    const r = command === 'backup' ? await backup(home, need('to')) : await restore(home, need('from'));
    say(r, command === 'backup' ? T(`Backup made in ${o.to}`, `Sauvegarde faite dans ${o.to}`) : T(`Backup of ${r.at} put back`, `Sauvegarde du ${r.at} remise en place`));
    return 0;
  }
  if (command === 'import') {
    const r = await importFrom(home, need('from'), { data: o.data, log: o.log, replaceEmpty: o['replace-empty'], replace: o.replace, local: o.local });
    say(r, T(`Data, settings and certificates taken over from ${o.from}. That folder was not changed.`, `Données, paramètres et certificats repris de ${o.from}. Ce dossier n’a pas été modifié.`));
    return 0;
  }
  if (command === 'recover') {
    if (!o.stopped && (await health(i))) throw new Error(T(`Stop ${APP_NAME} first.`, `Arrêtez d’abord ${APP_NAME}.`));
    const r = recover(home);
    say(r, T(`The daily copy of ${r.day} is in place. Changes made after it are not in it.`, `La copie quotidienne du ${r.day} est en place. Les changements faits ensuite n’y sont pas.`), T(`The damaged file is kept in ${r.aside}`, `Le fichier endommagé est conservé dans ${r.aside}`));
    return 0;
  }
  if (command.startsWith('wsl-')) {
    const wsl = await import('./wsl.mjs');
    if (!o.distro) throw new Error(T('This command needs --distro NAME.', 'Cette commande demande --distro NOM.'));
    const linux = new wsl.Linux(o.distro, { program: o.wsl, T });
    const r = command === 'wsl-look' ? await linux.look() : command === 'wsl-copy' ? await linux.copy(need('to'), { live: o.live }) : command === 'wsl-start' ? await linux.start() : command === 'wsl-retire' ? await linux.retire() : null;
    if (r) {
      delete r.digest; // compared already
      console.log(JSON.stringify(r, null, o.json ? 0 : 1));
      return 0;
    }
  }
  throw new Error(T(`Unknown command: ${command}`, `Commande inconnue : ${command}`));
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      const id = problemOf(e);
      const m = id === 'unexpected' ? null : explain(id, { ...e.values, detail: e.message, dataDir: e.path ?? '', database: e.path ?? '', backups: 'backups', settings: `${APP_ID}.env` }, lang);
      if (process.argv.includes('--json')) console.log(JSON.stringify({ error: e.message, code: m?.code }));
      console.error(`\n  ${e.message}${m ? `\n  ${m.fix} (${m.code})` : ''}\n`);
      process.exit(1);
    },
  );
}
