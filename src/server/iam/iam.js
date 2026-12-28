// Identity & access management: roles, permissions, sessions, sign-in and provisioning.
import { hashPassword, checkPassword, DUMMY_HASH, newToken, hashToken, randomId, verifyTotp } from './crypto.js';
import { ldapAuthenticate } from './ldap.js';
import { L, N_ } from '../../core/i18n.js';

export const GLOBAL_ROLES = {
  admin: { rank: 4, label: N_('Administrator'), description: N_('Full control: users, groups, identity providers, settings and every register.') },
  manager: { rank: 3, label: N_('Risk manager'), description: N_('Creates registers and methodologies; works in registers shared with them.') },
  member: { rank: 2, label: N_('Member'), description: N_('Works in the registers shared with them, with the role given there.') },
  auditor: { rank: 1, label: N_('Auditor'), description: N_('Read-only access to every register, report and activity log.') },
};

export const REGISTER_ROLES = {
  viewer: { rank: 1, label: N_('Viewer'), description: N_('Reads the register, its reports and mind maps; can comment.') },
  approver: { rank: 1.5, label: N_('Approver'), description: N_('Reads the register, decides on the acceptance of risks above appetite and checks finished actions. Cannot change the risks.') },
  contributor: { rank: 2, label: N_('Contributor'), description: N_('Adds risks and edits the risks they own or are assigned.') },
  editor: { rank: 3, label: N_('Editor'), description: N_('Edits every risk and the register summary.') },
  owner: { rank: 4, label: N_('Owner'), description: N_('Everything, plus sharing and deleting the register.') },
};

export const DEFAULT_SECURITY = {
  sessionHours: 72,
  idleMinutes: 480,
  requireMfaForLocal: false,
  allowLocalLogin: true,
  maxFailedLogins: 5,
  lockoutMinutes: 15,
  // 'shared': people find those who share a register or group with them; 'everyone': they find everybody.
  directory: 'shared',
  // Who may create access tokens for other tools: 'off', 'managers' (and administrators) or 'everyone'.
  apiTokens: 'managers',
};

// Longer names or passwords are refused before any work is done or stored.
const MAX_USERNAME = 200;
const MAX_PASSWORD = 1000;
// Failed sign-ins allowed from one address, all names together, before it has to wait.
const ADDRESS_FAILURES = 100;

export class AuthError extends Error {
  constructor(status, message) {
    super(String(message));
    this.status = status;
    this.msg = message;
  }
}

export const COOKIE = 'cypher_risk_sid';

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(raw);
    } catch {
      out[part.slice(0, i).trim()] = raw; // badly encoded, perhaps on purpose: never a reason to fail
    }
  }
  return out;
}

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    displayName: u.display_name,
    source: u.source,
    role: u.role,
    mfaEnabled: Boolean(u.mfa_enabled),
    mustChangePassword: Boolean(u.must_change_password),
    lang: u.lang || null,
    notifyEmail: u.notify_email !== 0,
  };
}

export class Iam {
  constructor(store, { secureCookies = false } = {}) {
    this.store = store;
    this.secureCookies = secureCookies;
    this.failures = new Map();
  }

  security() {
    return { ...DEFAULT_SECURITY, ...this.store.getSetting('security', {}) };
  }

  // ---------- brute-force protection ----------
  #limitKey(ip, username) {
    return `${ip}|${String(username).toLowerCase()}`;
  }
  checkLock(ip, username) {
    const locks = [this.#limitKey(ip, username), this.#addressKey(ip)].map((k) => this.failures.get(k));
    const f = locks.find((x) => x?.until > Date.now());
    if (f) {
      throw new AuthError(429, L('Too many failed attempts. Try again in {n} minute(s).', { n: Math.ceil((f.until - Date.now()) / 60000) }));
    }
  }
  recordFailure(ip, username) {
    const s = this.security();
    this.#count(this.#limitKey(ip, username), s.maxFailedLogins, s.lockoutMinutes);
    this.#count(this.#addressKey(ip), ADDRESS_FAILURES, s.lockoutMinutes);
  }
  #addressKey = (ip) => `${ip}|`;
  // Failures are forgotten once the lockout time has passed without reaching the limit.
  #count(key, max, minutes) {
    const now = Date.now();
    let f = this.failures.get(key);
    if (!f || f.since + minutes * 60000 < now) f = { count: 0, since: now };
    if (++f.count >= max) {
      f.until = now + minutes * 60000;
      f.count = 0;
      f.since = now;
    }
    this.failures.delete(key); // the entries used last are kept longest
    this.failures.set(key, f);
    if (this.failures.size > 10000) this.failures.delete(this.failures.keys().next().value);
  }
  clearFailures(ip, username) {
    this.failures.delete(this.#limitKey(ip, username));
  }

  // ---------- sessions ----------
  createSession(user, req, { mfaPending = false } = {}) {
    const token = newToken();
    const s = this.security();
    this.store.createSession({
      token_hash: hashToken(token),
      user_id: user.id,
      expires_at: new Date(Date.now() + s.sessionHours * 3600_000).toISOString(),
      ip: clientIp(req),
      user_agent: String(req.headers['user-agent'] ?? '').slice(0, 300),
      mfa_pending: mfaPending,
    });
    this.store.updateUser(user.id, { last_login: new Date().toISOString() });
    return token;
  }

  cookieHeader(token, maxAgeSec) {
    const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
    if (this.secureCookies) parts.push('Secure');
    return parts.join('; ');
  }
  sessionCookie(token) {
    return this.cookieHeader(token, this.security().sessionHours * 3600);
  }
  clearCookie() {
    return this.cookieHeader('', 0);
  }

  // Returns { user, session, tokenHash } or null.
  readSession(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return null;
    const found = this.findSession(hashToken(token));
    // Avoid a write on every request: refresh last_seen at most once a minute.
    if (found && Date.now() - new Date(found.session.last_seen).getTime() > 60000) this.store.touchSession(found.tokenHash);
    return found;
  }

  // A session that is still valid, with its user. Expired sessions and those of disabled users are deleted.
  findSession(tokenHash) {
    const session = this.store.getSession(tokenHash);
    if (!session) return null;
    const s = this.security();
    const idleCutoff = Date.now() - s.idleMinutes * 60000;
    if (session.expires_at < new Date().toISOString() || new Date(session.last_seen).getTime() < idleCutoff) {
      this.store.deleteSession(tokenHash);
      return null;
    }
    const user = this.store.getUser(session.user_id);
    if (!user || user.disabled) {
      this.store.deleteSession(tokenHash);
      return null;
    }
    return { user, session, tokenHash };
  }

  // ---------- sign-in ----------
  async login({ username, password, providerId }, req) {
    const ip = clientIp(req);
    const uname = String(username ?? '').trim();
    if (!uname || !password) throw new AuthError(400, 'Enter your username and password');
    if (uname.length > MAX_USERNAME || String(password).length > MAX_PASSWORD) throw new AuthError(400, 'Incorrect username or password');
    this.checkLock(ip, uname);
    const check = { address: ip, before: () => this.checkLock(ip, uname) };
    const s = this.security();
    let user = null;
    try {
      const existing = this.store.getUserByUsername(uname);
      const ldapProviders = this.store.listProviders().filter((p) => p.type === 'ldap' && p.enabled);
      if (!providerId && existing?.source === 'local') {
        if (!s.allowLocalLogin && existing.role !== 'admin') throw new AuthError(401, 'Local accounts are disabled. Sign in with your organization account.');
        user = (await checkPassword(password, existing.password_hash, check)) ? existing : null;
      } else {
        await checkPassword(password, DUMMY_HASH, check); // equalize timing
        const candidates = providerId
          ? ldapProviders.filter((p) => p.id === providerId)
          : existing?.source?.startsWith('ldap:')
            ? ldapProviders.filter((p) => `ldap:${p.id}` === existing.source)
            : ldapProviders;
        for (const p of candidates) {
          try {
            const profile = await ldapAuthenticate(p.config, uname, password);
            user = this.provision(p, profile);
            break;
          } catch (e) {
            if (e instanceof AuthError) throw e;
            if (e.code !== 49) console.warn(`LDAP provider "${p.name}": ${e.message}`);
          }
        }
      }
    } catch (e) {
      if (e.status && e.status !== 401) throw e;
      user = null;
    }
    if (!user || user.disabled) {
      this.recordFailure(ip, uname);
      this.store.audit({ entity: 'auth', entityId: uname, action: 'login-failed', summary: ip });
      throw new AuthError(401, 'Incorrect username or password');
    }
    this.clearFailures(ip, uname);
    return this.#completeLogin(user, req);
  }

  #completeLogin(user, req) {
    const mfaPending = user.source === 'local' && Boolean(user.mfa_enabled);
    const token = this.createSession(user, req, { mfaPending });
    this.store.audit({ userId: user.id, entity: 'auth', entityId: user.id, action: mfaPending ? 'login-password-ok' : 'login', summary: clientIp(req) });
    return { token, user, mfaRequired: mfaPending };
  }

  completeExternalLogin(user, req) {
    return this.#completeLogin(user, req);
  }

  verifyMfa(ctx, code, req) {
    const ip = clientIp(req);
    this.checkLock(ip, `mfa:${ctx.user.id}`);
    const step = ctx.user.mfa_secret ? verifyTotp(ctx.user.mfa_secret, code, { after: ctx.user.mfa_step ?? 0 }) : 0;
    if (!step) {
      this.recordFailure(ip, `mfa:${ctx.user.id}`);
      this.store.audit({ userId: ctx.user.id, entity: 'auth', entityId: ctx.user.id, action: 'mfa-failed', summary: ip });
      throw new AuthError(401, 'That code is not valid. Check the time on your phone and try again.');
    }
    this.clearFailures(ip, `mfa:${ctx.user.id}`);
    this.store.updateUser(ctx.user.id, { mfa_step: step });
    this.store.clearMfaPending(ctx.tokenHash);
    this.store.audit({ userId: ctx.user.id, entity: 'auth', entityId: ctx.user.id, action: 'login-mfa' });
  }

  // ---------- just-in-time provisioning for directory / SSO users ----------
  provision(provider, profile) {
    const cfg = provider.config;
    const source = `${provider.type}:${provider.id}`;
    const norm = (s) => String(s).trim().toLowerCase();
    const external = new Set(profile.groups.map(norm));
    const rules = (cfg.groupMappings ?? []).filter((r) => r.match && external.has(norm(r.match)));
    if (cfg.requireGroup && !rules.length) throw new AuthError(403, 'Your account is not in a group that has access to CYPHER-Risk.');
    const mappedRole = rules
      .map((r) => r.role)
      .filter((r) => GLOBAL_ROLES[r])
      .sort((a, b) => GLOBAL_ROLES[b].rank - GLOBAL_ROLES[a].rank)[0];
    const role = mappedRole ?? (GLOBAL_ROLES[cfg.defaultRole] ? cfg.defaultRole : 'member');
    const groupIds = [...new Set(rules.map((r) => r.groupId).filter((g) => g && this.store.getGroup(g)))];

    let user = this.store.getUserByExternal(source, profile.externalId);
    // Only an account nobody has signed in to yet (restored from a backup, say), and only for an address the
    // provider has checked: otherwise whoever enters someone's address in their profile would get the account.
    if (!user && cfg.linkByEmail && profile.email && profile.emailVerified) {
      const byEmail = this.store.getUserByEmail(profile.email, source);
      if (byEmail && !byEmail.external_id) user = byEmail;
    }
    if (!user) {
      if (cfg.autoProvision === false) throw new AuthError(403, 'Your account has not been enabled in CYPHER-Risk yet. Ask an administrator.');
      let username = profile.username;
      if (this.store.getUserByUsername(username)) username = `${profile.username}@${provider.id}`;
      user = this.store.createUser({
        id: randomId(),
        username,
        email: profile.email,
        display_name: profile.displayName,
        source,
        external_id: profile.externalId,
        role,
        role_source: 'idp',
      });
      this.store.audit({ userId: user.id, entity: 'user', entityId: user.id, action: 'provisioned', summary: `${user.display_name} via ${provider.name}` });
    } else {
      const fields = { email: profile.email || user.email, display_name: profile.displayName || user.display_name, external_id: user.external_id ?? profile.externalId };
      if (user.role_source === 'idp') fields.role = role;
      user = this.store.updateUser(user.id, fields);
    }
    this.store.syncProviderGroups(user.id, `idp:${provider.id}`, groupIds);
    return user;
  }

  // ---------- local accounts ----------
  createLocalUser({ username, displayName, email, password, role = 'member', mustChange = false }) {
    return this.store.createUser({
      id: randomId(),
      username,
      email,
      display_name: displayName || username,
      source: 'local',
      password_hash: hashPassword(password),
      role,
      role_source: 'manual',
      must_change_password: mustChange,
    });
  }

  // ---------- permissions ----------
  registerRole(user, registerId) {
    if (!user) return null;
    if (user.role === 'admin') return 'owner';
    let best = user.role === 'auditor' ? 'viewer' : null;
    for (const r of this.store.memberRoles(user.id)) {
      if (r.register_id === registerId && (!best || REGISTER_ROLES[r.role].rank > REGISTER_ROLES[best].rank)) best = r.role;
    }
    return best;
  }

  accessibleRegisterIds(user) {
    if (user.role === 'admin' || user.role === 'auditor') return null; // all
    return new Set(this.store.memberRoles(user.id).map((r) => r.register_id));
  }

  atLeast(role, needed) {
    return Boolean(role) && REGISTER_ROLES[role].rank >= REGISTER_ROLES[needed].rank;
  }

  /** Who decides on acceptances: owners, administrators and approvers, whatever other role a group gives them. */
  canApprove(user, registerId) {
    return this.registerRole(user, registerId) === 'owner' || this.store.memberRoles(user.id).some((r) => r.register_id === registerId && r.role === 'approver');
  }

  canEditRisk(user, role, risk) {
    if (this.atLeast(role, 'editor')) return true;
    if (role !== 'contributor') return false;
    return [risk.owner_id, risk.created_by, risk.treatment?.owner_id].includes(user.id);
  }

  isGlobal(user, ...roles) {
    return roles.includes(user?.role);
  }
}

// Behind a trusted reverse proxy (CYPHER_RISK_TRUST_PROXY=1) the real client is the last X-Forwarded-For hop.
export function clientIp(req) {
  if (process.env.CYPHER_RISK_TRUST_PROXY === '1' && req.headers['x-forwarded-for']) {
    return String(req.headers['x-forwarded-for']).split(',').at(-1).trim();
  }
  return req.socket?.remoteAddress ?? '';
}
