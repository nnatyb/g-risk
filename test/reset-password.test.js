// The console password reset: lists local accounts, sets a new password, keeps the data, signs the
// account out, and refuses weak passwords or unknown accounts without changing anything.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, Store } from '../src/server/db.js';
import { hashPassword, verifyPassword } from '../src/server/iam/crypto.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const run = (args, input = '') => spawnSync(process.execPath, ['scripts/reset-password.mjs', ...args], { cwd: ROOT, input, encoding: 'utf8', env: { ...process.env, CYPHER_RISK_DATA: '' } });

test('console password reset keeps the data and replaces only the password', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-reset-'));
  try {
    const store = new Store(openDatabase(dir));
    const old = `Old-${crypto.randomUUID()}`;
    store.createUser({ id: 'u1', username: 'admin', display_name: 'Ada Admin', password_hash: hashPassword(old), role: 'admin' });
    store.updateUser('u1', { mfa_enabled: 1, mfa_secret: 'X', disabled: 1 });
    store.createUser({ id: 'u2', username: 'ldapuser', display_name: 'L', source: 'ldap', role: 'member' });
    store.db.exec("INSERT INTO sessions (token_hash, user_id, created_at, last_seen, expires_at) VALUES ('t', 'u1', '2026-01-01', '2026-01-01', '2099-01-01')");
    const users = store.db.prepare('SELECT count(*) AS n FROM users').get().n;
    store.db.close();

    const list = run(['--data', dir]);
    assert.equal(list.status, 0, list.stderr);
    assert.match(list.stdout, /admin\s+admin\s+Ada Admin/);
    assert.doesNotMatch(list.stdout, /ldapuser/, 'directory accounts are not listed');

    assert.equal(run(['nobody', '--data', dir]).status, 1);
    assert.match(run(['ldapuser', '--data', dir]).stderr, /signs in through ldap/);
    const weak = run(['admin', '--data', dir], 'short\nshort\nshort\n');
    assert.equal(weak.status, 1);

    const fresh = `New-${crypto.randomUUID()}`;
    const ok = run(['admin', '--no-mfa', '--data', dir], `${fresh}\n${fresh}\n`);
    assert.equal(ok.status, 0, ok.stderr);
    assert.doesNotMatch(ok.stdout, new RegExp(fresh), 'the password is never printed');

    const db = openDatabase(dir);
    const u = db.prepare("SELECT * FROM users WHERE username = 'admin'").get();
    assert.ok(verifyPassword(fresh, u.password_hash));
    assert.ok(!verifyPassword(old, u.password_hash));
    assert.deepEqual([u.mfa_enabled, u.disabled, u.mfa_secret], [0, 0, null]);
    assert.equal(db.prepare("SELECT count(*) AS n FROM sessions WHERE user_id = 'u1'").get().n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n, users);
    assert.equal(db.prepare("SELECT count(*) AS n FROM audit WHERE action = 'password-reset'").get().n, 1);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
