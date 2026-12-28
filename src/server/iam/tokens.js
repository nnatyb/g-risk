// Access tokens: how scripts and other tools use CYPHER-Risk as a person, without their password.
// Only a fingerprint of a token is stored; the token itself is shown once, when it is created.
import crypto from 'node:crypto';
import { HttpError } from '../http.js';
import { hashToken, newToken } from './crypto.js';
import { clientIp } from './iam.js';
import { OLD } from '../../core/legacy.js';
import { apiAllows, TOKEN_DAYS, TOKEN_MODES, TOKEN_PREFIX, TOKEN_SCOPES, TOKENS_PER_PERSON } from '../../core/api-doc.js';

// People from a directory must have signed in lately: someone who left can no longer sign in, so their tokens stop too.
const DIRECTORY_DAYS = 30;
const PER_MINUTE = 300;

export class Tokens {
  constructor(store, iam) {
    this.store = store;
    this.iam = iam;
    this.calls = new Map();
  }
  get mode() {
    const m = this.iam.security().apiTokens;
    return TOKEN_MODES[m] ? m : 'managers';
  }
  mayUse(user) {
    return this.mode === 'everyone' || (this.mode === 'managers' && ['admin', 'manager'].includes(user.role));
  }

  /** The token of a request, or null when it carries none. */
  static of(req) {
    const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
    return m && [TOKEN_PREFIX, OLD.cookie].some((p) => m[1].startsWith(p)) ? m[1] : null;
  }

  /** The person behind a token, or an error that says why it is refused. */
  open(req, token) {
    const row = this.store.db.prepare('SELECT * FROM api_tokens WHERE hash = ?').get(hashToken(token));
    const user = row && this.store.getUser(row.user_id);
    if (!row || !user || user.disabled || row.expires_at < new Date().toISOString()) throw new HttpError(401, 'This access token is not valid, has expired or was revoked');
    if (!this.mayUse(user)) throw new HttpError(403, 'Your administrator has not opened the programming interface to you');
    if (user.source !== 'local' && !(Date.parse(user.last_login ?? 0) > Date.now() - DIRECTORY_DAYS * 86400000)) throw new HttpError(401, 'Sign in to CYPHER-Risk once: tokens of directory accounts stop 30 days after the last sign-in');
    this.#count(row.id);
    const ip = clientIp(req);
    if (row.last_ip !== ip || !row.last_used || Date.now() - Date.parse(row.last_used) > 60000) this.store.db.prepare('UPDATE api_tokens SET last_used = ?, last_ip = ? WHERE id = ?').run(new Date().toISOString(), ip, row.id);
    return { user, session: { mfa_pending: 0 }, tokenHash: null, api: { id: row.id, scope: row.scope } };
  }

  #count(id) {
    const minute = Math.floor(Date.now() / 60000);
    const c = this.calls.get(id);
    if (c?.minute === minute) {
      if (++c.n > PER_MINUTE) throw new HttpError(429, 'Too many requests: wait a minute');
      return;
    }
    this.calls.set(id, { minute, n: 1 });
    if (this.calls.size > 1000) for (const [k, v] of this.calls) if (v.minute !== minute) this.calls.delete(k);
  }

  /** Is this operation open to this token? */
  check(auth, route) {
    if (!apiAllows(route.method, route.pattern)) throw new HttpError(403, 'Access tokens cannot do this: sign in to CYPHER-Risk instead');
    if (route.method !== 'GET' && auth.api.scope !== 'write') throw new HttpError(403, 'This access token can only read');
  }

  create(user, { name, scope, days }) {
    if (!this.mayUse(user)) throw new HttpError(403, 'Your administrator has not opened the programming interface to you');
    const label = String(name ?? '').trim().slice(0, 80);
    if (!label) throw new HttpError(400, 'Give the token a name that says what uses it');
    if (!Object.hasOwn(TOKEN_SCOPES, String(scope))) throw new HttpError(400, 'Choose what the token may do');
    if (!TOKEN_DAYS.includes(Number(days))) throw new HttpError(400, 'Choose how long the token is valid');
    if (this.list(user.id).length >= TOKENS_PER_PERSON) throw new HttpError(400, 'You have too many tokens: revoke those you no longer use');
    const token = TOKEN_PREFIX + newToken();
    const row = { id: crypto.randomUUID(), user_id: user.id, name: label, hash: hashToken(token), hint: token.slice(-4), scope, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + Number(days) * 86400000).toISOString() };
    this.store.db.prepare('INSERT INTO api_tokens (id, user_id, name, hash, hint, scope, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...Object.values(row));
    this.store.audit({ userId: user.id, entity: 'token', entityId: row.id, action: 'create', summary: `${label} (${scope}, ${row.expires_at.slice(0, 10)})` });
    return { token, ...this.list(user.id).find((x) => x.id === row.id) };
  }

  list(userId = null) {
    const sql = `SELECT k.id, k.user_id, k.name, k.hint, k.scope, k.created_at, k.expires_at, k.last_used, k.last_ip, u.display_name AS user_name
      FROM api_tokens k JOIN users u ON u.id = k.user_id ${userId ? 'WHERE k.user_id = ?' : ''} ORDER BY k.created_at DESC`;
    const now = new Date().toISOString();
    return this.store.db.prepare(sql).all(...(userId ? [userId] : [])).map((x) => ({ ...x, expired: x.expires_at < now }));
  }

  /** Revoke one token; `owner` limits it to that person's own. */
  revoke(id, actorId, owner = null) {
    const row = this.store.db.prepare('SELECT * FROM api_tokens WHERE id = ?').get(id);
    if (!row || (owner && row.user_id !== owner)) throw new HttpError(404, 'Token not found');
    this.store.db.prepare('DELETE FROM api_tokens WHERE id = ?').run(id);
    this.store.audit({ userId: actorId, entity: 'token', entityId: id, action: 'delete', summary: row.name });
  }
  revokeAll(userId) {
    this.store.db.prepare('DELETE FROM api_tokens WHERE user_id = ?').run(userId);
  }
}
