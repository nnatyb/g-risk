import { TOKEN_MODES } from '../../core/api-doc.js';
import crypto from 'node:crypto';
import { HttpError } from '../http.js';
import { DIRECTORY_MODES } from '../visibility.js';
import { GLOBAL_ROLES, REGISTER_ROLES, DEFAULT_SECURITY } from '../iam/iam.js';
import { passwordProblems, hashPassword } from '../iam/crypto.js';
import { LDAP_PRESETS, ldapTest, ldapAuthenticate } from '../iam/ldap.js';
import { OIDC_PRESETS, oidcTest } from '../iam/oidc.js';
import { SAML_PRESETS, readCertificates, readMetadata, samlTest } from '../iam/saml.js';
import { makeT, localize } from '../../core/i18n.js';
import { sameServer } from '../net.js';

export const SECRET_FIELDS = { ldap: ['bindPassword'], oidc: ['clientSecret'], saml: [] };
const MASK = '••••••••';

export function maskProvider(p) {
  const config = { ...p.config };
  for (const k of SECRET_FIELDS[p.type] ?? []) if (config[k]) config[k] = MASK;
  return { ...p, config };
}

export function cleanProviderConfig(type, input, previous = {}) {
  const str = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
  const mappings = (Array.isArray(input.groupMappings) ? input.groupMappings : [])
    .map((m) => ({ match: str(m.match, 500), role: GLOBAL_ROLES[m.role] ? m.role : '', groupId: str(m.groupId, 100) }))
    .filter((m) => m.match && (m.role || m.groupId));
  const common = {
    buttonLabel: str(input.buttonLabel, 100),
    defaultRole: GLOBAL_ROLES[input.defaultRole] ? input.defaultRole : 'member',
    autoProvision: input.autoProvision !== false,
    requireGroup: Boolean(input.requireGroup),
    linkByEmail: Boolean(input.linkByEmail),
    groupMappings: mappings,
  };
  // A stored secret was given for one server: after a change of address it must be typed again.
  const keepSecret = (k, address, before) => {
    if (input[k] && input[k] !== MASK) return String(input[k]);
    if (input[k] && previous[k] && !sameServer(address, before)) throw new HttpError(400, 'The server address changed: enter the password or secret again. A saved one is only sent to the server it was given for.');
    return input[k] === '' ? '' : previous[k] ?? '';
  };
  if (type === 'ldap') {
    const url = str(input.url, 300);
    if (!/^ldaps?:\/\/[^\s/]+/i.test(url)) throw new HttpError(400, 'Directory URL must look like ldaps://dc01.corp.local:636');
    if (!str(input.baseDn)) throw new HttpError(400, 'A base DN is required');
    if (!str(input.userFilter).includes('{username}')) throw new HttpError(400, 'The user filter must contain {username}');
    return {
      ...common,
      url,
      startTls: Boolean(input.startTls),
      rejectUnauthorized: input.rejectUnauthorized !== false,
      caCert: str(input.caCert, 20000),
      bindDn: str(input.bindDn, 500),
      bindPassword: keepSecret('bindPassword', url, previous.url),
      baseDn: str(input.baseDn, 500),
      groupBaseDn: str(input.groupBaseDn, 500),
      userFilter: str(input.userFilter, 1000),
      nestedGroups: Boolean(input.nestedGroups),
      timeoutSec: Math.min(Math.max(Number(input.timeoutSec) || 10, 2), 60),
      attributes: {
        username: str(input.attributes?.username, 60) || 'uid',
        email: str(input.attributes?.email, 60) || 'mail',
        displayName: str(input.attributes?.displayName, 60) || 'cn',
        groups: str(input.attributes?.groups, 60) || 'memberOf',
        id: str(input.attributes?.id, 60) || 'entryUUID',
      },
    };
  }
  if (type === 'saml') {
    const read = (fn) => {
      try {
        return fn();
      } catch (e) {
        throw new HttpError(400, e.msg ?? e.message);
      }
    };
    // The metadata of the provider, when pasted, fills the three values it holds.
    const from = str(input.metadata, 500_000) ? read(() => readMetadata(input.metadata)) : {};
    const ssoUrl = from.ssoUrl || str(input.ssoUrl, 1000);
    const idpEntityId = from.idpEntityId || str(input.idpEntityId, 1000);
    const certificates = read(() => readCertificates(from.certificates || str(input.certificates, 50_000))).join('\n');
    if (!/^https:\/\/[^\s/]+/i.test(ssoUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(ssoUrl)) throw new HttpError(400, 'The sign-in address of the provider must be an https:// URL');
    if (!idpEntityId || !certificates) throw new HttpError(400, 'Paste the metadata of the provider, or enter its identifier and its signing certificate');
    const claim = (k) => str(input.claims?.[k], 300);
    return { ...common, linkByEmail: false, ssoUrl, idpEntityId, certificates, spEntityId: str(input.spEntityId, 1000), claims: { username: claim('username'), email: claim('email'), name: claim('name'), groups: claim('groups'), id: claim('id') } };
  }
  const issuer = str(input.issuer, 300).replace(/\/+$/, '');
  if (!/^https:\/\/[^\s]+$/i.test(issuer) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(issuer)) throw new HttpError(400, 'The issuer must be an https:// URL');
  if (issuer.includes('<')) throw new HttpError(400, 'Replace the <placeholder> in the issuer URL with your own value');
  if (!str(input.clientId)) throw new HttpError(400, 'A client ID is required');
  return {
    ...common,
    issuer,
    clientId: str(input.clientId, 300),
    clientSecret: keepSecret('clientSecret', issuer, previous.issuer),
    tokenAuthMethod: input.tokenAuthMethod === 'client_secret_basic' ? 'client_secret_basic' : 'client_secret_post',
    scopes: str(input.scopes, 300) || 'openid profile email',
    prompt: ['login', 'select_account', 'consent', ''].includes(input.prompt) ? input.prompt : '',
    domainHint: str(input.domainHint, 200),
    // Accepted by an administrator for the GRC Hub (see hub.js); never taken from what was sent here.
    ...(previous.cert && previous.issuer === issuer ? { cert: previous.cert } : {}),
    claims: {
      username: str(input.claims?.username, 60) || 'preferred_username',
      email: str(input.claims?.email, 60) || 'email',
      name: str(input.claims?.name, 60) || 'name',
      groups: str(input.claims?.groups, 60),
    },
  };
}

export function adminRoutes(router, ctx) {
  const { store, iam } = ctx;
  const A = { auth: 'admin' };
  const audit = (auth, entity, entityId, action, summary = '') => store.audit({ userId: auth.user.id, entity, entityId, action, summary });

  // Role names, descriptions and provider presets in the reader's language.
  const localized = (table, t) => Object.fromEntries(Object.entries(table).map(([id, v]) => [id, { ...v, ...(v.label ? { label: t(v.label) } : {}), ...(v.description ? { description: t(v.description) } : {}), ...(v.note ? { note: t(v.note) } : {}) }]));
  const passwordError = (req, auth, problems) => {
    const t = makeT(ctx.lang(req, auth));
    return new HttpError(400, t('Password: {problems}', { problems: problems.map((p) => t(p)).join('; ') }));
  };

  router.get('/api/admin/meta', A, ({ req, auth }) => {
    const t = makeT(ctx.lang(req, auth));
    return {
      roles: localized(GLOBAL_ROLES, t),
      registerRoles: localized(REGISTER_ROLES, t),
      ldapPresets: localized(LDAP_PRESETS, t),
      oidcPresets: localized(OIDC_PRESETS, t),
      samlPresets: localized(SAML_PRESETS, t),
      samlBase: `${ctx.publicUrl(req)}/api/auth/saml/`,
      callbackBase: `${ctx.publicUrl(req)}/api/auth/oidc/`,
    };
  });

  // ----- users -----
  router.get('/api/admin/users', A, () => store.listUsers());

  router.post('/api/admin/users', A, async ({ auth, body, req }) => {
    const b = await body();
    const username = String(b.username ?? '').trim();
    if (!/^[\w.@-]{3,64}$/.test(username)) throw new HttpError(400, 'Username: 3–64 letters, digits, dots, dashes, underscores or @');
    if (store.getUserByUsername(username)) throw new HttpError(409, 'That username is taken');
    const problems = passwordProblems(b.password, { username });
    if (problems.length) throw passwordError(req, auth, problems);
    const user = iam.createLocalUser({
      username,
      displayName: String(b.displayName ?? '').trim() || username,
      email: String(b.email ?? '').trim(),
      password: b.password,
      role: GLOBAL_ROLES[b.role] ? b.role : 'member',
      mustChange: b.mustChangePassword !== false,
    });
    audit(auth, 'user', user.id, 'create', user.display_name);
    return { id: user.id };
  });

  router.put('/api/admin/users/:id', A, async ({ params, auth, body }) => {
    const u = store.getUser(params.id);
    if (!u) throw new HttpError(404, 'User not found');
    const b = await body();
    const fields = {};
    if (b.role !== undefined) {
      if (!GLOBAL_ROLES[b.role]) throw new HttpError(400, 'Unknown role');
      if (u.role === 'admin' && b.role !== 'admin' && store.countAdmins() <= 1) throw new HttpError(400, 'Keep at least one active administrator');
      fields.role = b.role;
      fields.role_source = b.roleFromDirectory && u.source !== 'local' ? 'idp' : 'manual';
    }
    if (b.disabled !== undefined) {
      if (b.disabled && u.id === auth.user.id) throw new HttpError(400, 'You cannot disable your own account');
      if (b.disabled && u.role === 'admin' && store.countAdmins() <= 1) throw new HttpError(400, 'Keep at least one active administrator');
      fields.disabled = b.disabled ? 1 : 0;
      if (b.disabled) {
        store.deleteUserSessions(u.id);
        ctx.events.sweep();
      }
    }
    if (u.source === 'local') {
      if (typeof b.displayName === 'string' && b.displayName.trim()) fields.display_name = b.displayName.trim().slice(0, 120);
      if (typeof b.email === 'string') fields.email = b.email.trim().slice(0, 200);
    }
    if (b.resetMfa) Object.assign(fields, { mfa_enabled: 0, mfa_secret: null });
    store.updateUser(u.id, fields);
    audit(auth, 'user', u.id, 'update', Object.keys(fields).join(', '));
    return { ok: true };
  });

  router.post('/api/admin/users/:id/password', A, async ({ params, auth, body, req }) => {
    const u = store.getUser(params.id);
    if (!u || u.source !== 'local') throw new HttpError(400, 'Only local accounts have a password here');
    const b = await body();
    const problems = passwordProblems(b.password, { username: u.username });
    if (problems.length) throw passwordError(req, auth, problems);
    store.updateUser(u.id, { password_hash: hashPassword(b.password), must_change_password: 1 });
    store.deleteUserSessions(u.id);
    ctx.tokens.revokeAll(u.id);
    ctx.events.sweep();
    audit(auth, 'user', u.id, 'password-reset');
    return { ok: true };
  });

  router.del('/api/admin/users/:id', A, ({ params, auth }) => {
    const u = store.getUser(params.id);
    if (!u) throw new HttpError(404, 'User not found');
    if (u.id === auth.user.id) throw new HttpError(400, 'You cannot delete your own account');
    if (u.role === 'admin' && store.countAdmins() <= 1) throw new HttpError(400, 'Keep at least one active administrator');
    store.db.prepare("DELETE FROM register_members WHERE principal_type = 'user' AND principal_id = ?").run(u.id);
    store.deleteUser(u.id);
    ctx.events.sweep();
    audit(auth, 'user', u.id, 'delete', u.display_name);
    return { ok: true };
  });

  // ----- groups -----
  router.get('/api/admin/groups', A, () => store.listGroups());
  router.post('/api/admin/groups', A, async ({ auth, body }) => {
    const b = await body();
    const name = String(b.name ?? '').trim().slice(0, 100);
    if (!name) throw new HttpError(400, 'A group name is required');
    if (store.listGroups().some((g) => g.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, 'A group with that name exists');
    const g = store.createGroup({ id: crypto.randomUUID(), name, description: String(b.description ?? '').slice(0, 500) });
    audit(auth, 'group', g.id, 'create', name);
    return g;
  });
  router.put('/api/admin/groups/:id', A, async ({ params, auth, body }) => {
    if (!store.getGroup(params.id)) throw new HttpError(404, 'Group not found');
    const b = await body();
    const g = store.updateGroup(params.id, { name: String(b.name ?? '').trim().slice(0, 100), description: String(b.description ?? '').slice(0, 500) });
    audit(auth, 'group', g.id, 'update', g.name);
    return g;
  });
  router.del('/api/admin/groups/:id', A, ({ params, auth }) => {
    if (!store.deleteGroup(params.id)) throw new HttpError(404, 'Group not found');
    audit(auth, 'group', params.id, 'delete');
    return { ok: true };
  });
  router.get('/api/admin/groups/:id/members', A, ({ params }) => store.groupMembers(params.id));
  router.post('/api/admin/groups/:id/members', A, async ({ params, auth, body }) => {
    const { userId } = await body();
    if (!store.getGroup(params.id) || !store.getUser(userId)) throw new HttpError(404, 'Group or user not found');
    store.addGroupMember(params.id, userId, 'manual');
    audit(auth, 'group', params.id, 'add-member', store.getUser(userId).display_name);
    return { ok: true };
  });
  router.del('/api/admin/groups/:id/members/:userId', A, ({ params, auth }) => {
    store.removeGroupMember(params.id, params.userId);
    audit(auth, 'group', params.id, 'remove-member', params.userId);
    return { ok: true };
  });

  // ----- identity providers -----
  router.get('/api/admin/providers', A, () => store.listProviders().map(maskProvider));
  router.post('/api/admin/providers', A, async ({ auth, body }) => {
    const b = await body();
    if (!['ldap', 'oidc', 'saml'].includes(b.type)) throw new HttpError(400, 'Type must be ldap, oidc or saml');
    const name = String(b.name ?? '').trim().slice(0, 100);
    if (!name) throw new HttpError(400, 'A name is required');
    const id = `${b.type}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'idp'}-${crypto.randomBytes(2).toString('hex')}`;
    const p = store.saveProvider({ id, type: b.type, name, enabled: b.enabled !== false, config: cleanProviderConfig(b.type, b.config ?? {}) });
    audit(auth, 'identity-provider', id, 'create', name);
    return maskProvider(p);
  });
  router.put('/api/admin/providers/:id', A, async ({ params, auth, body }) => {
    const cur = store.getProvider(params.id);
    if (!cur) throw new HttpError(404, 'Provider not found');
    const b = await body();
    const p = store.saveProvider({
      id: cur.id,
      type: cur.type,
      name: String(b.name ?? cur.name).trim().slice(0, 100) || cur.name,
      enabled: b.enabled !== false,
      config: cleanProviderConfig(cur.type, b.config ?? cur.config, cur.config),
    });
    audit(auth, 'identity-provider', cur.id, 'update', p.name);
    return maskProvider(p);
  });
  router.del('/api/admin/providers/:id', A, ({ params, auth }) => {
    if (!store.deleteProvider(params.id)) throw new HttpError(404, 'Provider not found');
    audit(auth, 'identity-provider', params.id, 'delete');
    return { ok: true };
  });
  router.post('/api/admin/providers/:id/test', A, async ({ params, body, req, auth }) => {
    const lang = ctx.lang(req, auth);
    const t = makeT(lang);
    const p = store.getProvider(params.id);
    if (!p) throw new HttpError(404, 'Provider not found');
    const b = await body();
    try {
      if (p.type === 'saml') {
        const r = samlTest(p.config);
        return { ...r, message: localize(lang, r.message) };
      }
      if (p.type === 'oidc') {
        const r = await oidcTest(p.config);
        return { ...r, message: localize(lang, r.message) };
      }
      if (b.username && b.password) {
        const profile = await ldapAuthenticate(p.config, b.username, b.password);
        const norm = (s) => s.toLowerCase();
        const matched = (p.config.groupMappings ?? []).filter((m) => profile.groups.map(norm).includes(norm(m.match)));
        return {
          ok: true,
          message: t('Signed in as {name} ({email}). {groups} directory group(s); {rules} mapping rule(s) match.', { name: profile.displayName, email: profile.email || t('no email'), groups: profile.groups.length, rules: matched.length }),
          groups: profile.groups.slice(0, 50),
        };
      }
      const r = await ldapTest(p.config, b.username ?? '');
      return { ...r, message: localize(lang, r.message) };
    } catch (e) {
      return { ok: false, message: localize(lang, e.msg ?? e.message) };
    }
  });

  // ----- security policy -----
  router.get('/api/admin/security', A, () => iam.security());
  router.put('/api/admin/security', A, async ({ auth, body }) => {
    const b = await body();
    const num = (v, lo, hi, d) => Math.min(Math.max(Number(v) || d, lo), hi);
    const s = {
      sessionHours: num(b.sessionHours, 1, 720, DEFAULT_SECURITY.sessionHours),
      idleMinutes: num(b.idleMinutes, 5, 1440, DEFAULT_SECURITY.idleMinutes),
      requireMfaForLocal: Boolean(b.requireMfaForLocal),
      allowLocalLogin: b.allowLocalLogin !== false,
      maxFailedLogins: num(b.maxFailedLogins, 3, 20, DEFAULT_SECURITY.maxFailedLogins),
      lockoutMinutes: num(b.lockoutMinutes, 1, 1440, DEFAULT_SECURITY.lockoutMinutes),
      apiTokens: Object.hasOwn(TOKEN_MODES, String(b.apiTokens)) ? b.apiTokens : iam.security().apiTokens,
      directory: DIRECTORY_MODES.includes(b.directory) ? b.directory : iam.security().directory,
    };
    store.setSetting('security', s, auth.user.id);
    return s;
  });

  router.get('/api/admin/audit', A, () => store.listAudit({ limit: 500 }));
}
