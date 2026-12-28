#!/usr/bin/env node
// Sets a new password for a local CYPHER-Risk account, for example when the only administrator has forgotten
// theirs. Passwords are stored only as scrypt hashes and cannot be read back, so they are replaced, never
// recovered. Every register, risk, asset and setting is kept.
//
// It works on the data folder directly, so only someone who may read and write that folder on the server
// can use it. Run it from the CYPHER-Risk folder:
//
//   node scripts/reset-password.mjs                list the local accounts (to find your username)
//   node scripts/reset-password.mjs admin          set a new password for "admin" (you type it, hidden)
//   node scripts/reset-password.mjs admin --no-mfa also turn off two-step sign-in (lost authenticator)
//   --data FOLDER   another data folder (default: CYPHER_RISK_DATA from cypher-risk.env, else ./data)
//
// Linux service install: sudo -u cypher-risk node scripts/reset-password.mjs admin
// CYPHER-Risk may keep running; the account's open sessions are signed out.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { openDatabase, Store } from '../src/server/db.js';
import { databaseFile, hasDatabase, modernSettings, readSettings } from '../src/server/legacy.js';
import { homeOf } from '../src/server/startup.js';
import { hashPassword, passwordProblems } from '../src/server/iam/crypto.js';

const ROOT = homeOf(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const say = (...lines) => console.log(lines.map((l) => (l ? `  ${l}` : '')).join('\n'));
const fail = (msg) => {
  console.error(`\n  ${msg}\n`);
  process.exit(1);
};

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: { data: { type: 'string' }, 'no-mfa': { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false } },
});
if (opts.help) {
  say('', 'node scripts/reset-password.mjs                list the local accounts', 'node scripts/reset-password.mjs USERNAME       set a new password', 'node scripts/reset-password.mjs USERNAME --no-mfa   also turn off two-step sign-in', '--data FOLDER                                  another data folder', '');
  process.exit(0);
}

// The same data folder the server uses: --data, then CYPHER_RISK_DATA (environment or cypher-risk.env), then ./data.
let envData = modernSettings(process.env).CYPHER_RISK_DATA;
if (!envData) {
  try {
    envData = readSettings(ROOT)?.CYPHER_RISK_DATA;
  } catch {
    /* unreadable settings: fall back to the default folder */
  }
}
const dataDir = path.resolve(ROOT, opts.data || envData || 'data');
const dbFile = databaseFile(dataDir);
if (!hasDatabase(dataDir)) fail(`No CYPHER-Risk database in ${dataDir}. Run this from the CYPHER-Risk folder, or pass --data FOLDER.`);

let store;
try {
  fs.accessSync(dataDir, fs.constants.W_OK);
  store = new Store(openDatabase(dataDir));
} catch (e) {
  fail(`Cannot open ${dbFile}: ${e.message}\n  Run it as the account that runs CYPHER-Risk (Linux service: sudo -u cypher-risk node scripts/reset-password.mjs ...).`);
}

const local = store.listUsers().filter((u) => u.source === 'local');
if (!positionals.length) {
  say('', `Local accounts in ${dataDir}:`, '');
  for (const u of local) say(`${u.username.padEnd(24)} ${u.role.padEnd(8)} ${u.display_name}${u.disabled ? '  (disabled)' : ''}${u.mfa_enabled ? '  (two-step sign-in)' : ''}`);
  if (!local.length) say('(none: accounts come from a directory such as LDAP or Microsoft 365)');
  say('', 'To set a new password:  node scripts/reset-password.mjs USERNAME', '');
  process.exit(0);
}

const username = positionals[0];
const user = store.getUserByUsername(username);
if (!user) fail(`No account "${username}". Run the command without a username to list the accounts.`);
if (user.source !== 'local') fail(`"${username}" signs in through ${user.source}: change the password there.`);

// Piped input (scripted use): one line per answer; the end of the input answers with nothing.
let piped = null;
function pipedLine() {
  if (!piped) {
    piped = { buf: '', ended: false, waiting: null };
    process.stdin.setEncoding('utf8');
    const flush = () => {
      if (!piped.waiting) return;
      const i = piped.buf.indexOf('\n');
      if (i >= 0 || piped.ended) {
        const line = i >= 0 ? piped.buf.slice(0, i) : piped.buf;
        piped.buf = i >= 0 ? piped.buf.slice(i + 1) : '';
        const done = piped.waiting;
        piped.waiting = null;
        done(i >= 0 || line ? line.replace(/\r$/, '') : null);
      }
    };
    process.stdin.on('data', (d) => {
      piped.buf += d;
      flush();
    });
    process.stdin.on('end', () => {
      piped.ended = true;
      flush();
    });
    piped.flush = flush;
  }
  return new Promise((resolve) => {
    piped.waiting = resolve;
    piped.flush();
  });
}

// Reads a line without showing it on a terminal.
function ask(question) {
  if (!process.stdin.isTTY) return pipedLine().then((line) => line ?? fail('No more input: nothing was changed.'));
  return new Promise((resolve) => {
    const input = process.stdin;
    process.stdout.write(`  ${question}`);
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.resume();
    let value = '';
    const onKey = (s) => {
      for (const ch of s) {
        if (ch === '\r' || ch === '\n') {
          input.setRawMode(false);
          input.pause();
          input.off('data', onKey);
          process.stdout.write('\n');
          return resolve(value);
        }
        if (ch === '\u0003') {
          process.stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    input.on('data', onKey);
  });
}

say('', `New password for ${user.display_name} (${user.username}, ${user.role}).`, 'At least 12 characters mixing upper case, lower case, digits and symbols, or a passphrase of 20+ characters.', '');
let password;
for (let attempt = 0; attempt < 3 && !password; attempt++) {
  const first = await ask('New password: ');
  const problems = passwordProblems(first, { username: user.username });
  if (problems.length) {
    say(`Too weak: ${problems.join('; ')}.`, '');
    continue;
  }
  const second = await ask('Repeat it:    ');
  if (first !== second) {
    say('The two entries differ.', '');
    continue;
  }
  password = first;
}
if (!password) fail('Nothing was changed.');

const changes = { password_hash: hashPassword(password), must_change_password: 0, disabled: 0 };
if (opts['no-mfa']) Object.assign(changes, { mfa_enabled: 0, mfa_secret: null });
store.updateUser(user.id, changes);
store.deleteUserSessions(user.id);
store.db.prepare('DELETE FROM api_tokens WHERE user_id = ?').run(user.id);
store.audit({ userId: null, entity: 'user', entityId: user.id, action: 'password-reset', summary: `Password reset from the server console${opts['no-mfa'] ? ', two-step sign-in turned off' : ''}` });

// Run as root by mistake? Give any file it created back to the account that owns the data folder.
if (typeof process.getuid === 'function' && process.getuid() === 0) {
  const { uid, gid } = fs.statSync(dataDir);
  for (const f of fs.readdirSync(dataDir).filter((n) => n.startsWith('cypher-risk.db'))) {
    try {
      fs.chownSync(path.join(dataDir, f), uid, gid);
    } catch {
      /* best effort */
    }
  }
}

say('', `Done. ${user.username} can sign in with the new password${user.disabled ? ' (the account was disabled and is enabled again)' : ''}${opts['no-mfa'] ? ', without two-step sign-in' : ''}.`, 'Registers, risks and settings are unchanged. Open sessions of this account were signed out.', 'If sign-in says there were too many failed attempts, wait 15 minutes or restart CYPHER-Risk.', '');
process.exit(0);
