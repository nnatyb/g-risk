// Takes over an installation made when the application had its first name (see src/core/legacy.js): settings,
// database, and the requests of scripts and browser tabs that still use the old names.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseEnv } from 'node:util';
import { APP_ID, APP_NAME } from '../core/app.js';
import { OLD, renamed } from '../core/legacy.js';

export const ENV_PREFIX = 'CYPHER_RISK_';
export const ENV_NAME = `${APP_ID}.env`;
const OLD_ENV_NAME = `${OLD.id}.env`;

/** Settings under their old names, added under the new ones. A setting that has its new name wins. */
export function modernSettings(env) {
  for (const [k, v] of Object.entries(env)) {
    if (!k.startsWith(OLD.env)) continue;
    const name = ENV_PREFIX + k.slice(OLD.env.length);
    if (env[name] === undefined) env[name] = v;
  }
  return env;
}

/** The settings file in use: today's, else the old one, else null. */
export function settingsFile(root) {
  return [ENV_NAME, OLD_ENV_NAME].map((f) => path.join(root, f)).find((f) => fs.existsSync(f)) ?? null;
}

/** The settings of the file in use, under today's names; null without a file. */
export function readSettings(root) {
  const file = settingsFile(root);
  return file ? modernSettings(parseEnv(fs.readFileSync(file, 'utf8'))) : null;
}

/**
 * Completes process.env when the server starts. Node.js loads the settings file named on its command line; when
 * that name is not the one of the file here (a service or a file from before the new name), it is read now.
 */
export function loadSettings(root, env = process.env, args = process.execArgv) {
  const asked = args.filter((a) => a.startsWith('--env-file')).join(' ');
  const file = asked && settingsFile(root);
  if (file && !new RegExp(`(^|[=/\\\\ ])${path.basename(file).replaceAll('.', '\\.')}( |$)`).test(asked)) {
    for (const [k, v] of Object.entries(parseEnv(fs.readFileSync(file, 'utf8')))) if (env[k] === undefined) env[k] = v;
  }
  return modernSettings(env);
}

/** Rewrites an old settings file under its new name. The old file is kept with .old at the end. Returns the new file, or null. */
export function upgradeSettingsFile(root) {
  const [now, before] = [ENV_NAME, OLD_ENV_NAME].map((f) => path.join(root, f));
  if (fs.existsSync(now) || !fs.existsSync(before)) return null;
  const text = fs.readFileSync(before, 'utf8').split(/(?<=\n)/).map((line) => {
    const setting = line.replace(new RegExp(`^(\\s*(?:#\\s*)?)${OLD.env}(?=[A-Z_]+\\s*=)`), `$1${ENV_PREFIX}`);
    return /^\s*#/.test(line) ? renamed(setting).replaceAll(OLD_ENV_NAME, ENV_NAME) : setting; // values stay as they are
  }).join('');
  fs.writeFileSync(now, text, { mode: 0o600 });
  fs.renameSync(before, `${before}.old`);
  return now;
}

export const databaseFile = (dataDir) => path.join(dataDir, `${APP_ID}.db`);
const oldDatabaseFile = (dataDir) => path.join(dataDir, `${OLD.id}.db`);
export const hasDatabase = (dataDir) => fs.existsSync(databaseFile(dataDir)) || fs.existsSync(oldDatabaseFile(dataDir));

/** Gives an old database its new name. Returns true when it did. */
export function adoptDatabase(dataDir) {
  const [now, before] = [databaseFile(dataDir), oldDatabaseFile(dataDir)];
  if (fs.existsSync(now) || !fs.existsSync(before)) return false;
  const db = new DatabaseSync(before);
  try {
    // Brings the last changes from the -wal file into the database. It needs the database for itself, so it also
    // refuses to go on while the earlier version is still running.
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = DELETE;');
  } catch (e) {
    throw new Error(/locked|busy/i.test(e.message) ? `the earlier version is still using ${before}. Stop it first` : e.message);
  } finally {
    db.close();
  }
  fs.renameSync(before, now);
  return true;
}

/** Settings saved in the database that hold the old name only because it was the default. */
export function modernStoredSettings(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'mail'").get();
  const mail = row && JSON.parse(row.value);
  if (mail?.fromName === OLD.name) db.prepare("UPDATE settings SET value = ? WHERE key = 'mail'").run(JSON.stringify({ ...mail, fromName: APP_NAME }));
}

/** Old names in the headers and cookies of a request, completed with the new ones. */
export function modernRequest(headers) {
  for (const h of ['', '-lang']) if (headers[OLD.header + h] !== undefined) headers[`x-${APP_ID}${h}`] ??= headers[OLD.header + h];
  const cookies = String(headers.cookie ?? '').split(';').map((c) => c.trim());
  const more = cookies.filter((c) => c.startsWith(OLD.cookie)).map((c) => `cypher_risk_${c.slice(OLD.cookie.length)}`).filter((c) => !cookies.some((x) => x.startsWith(c.slice(0, c.indexOf('=') + 1))));
  if (more.length) headers.cookie = [...cookies, ...more].join('; ');
}
