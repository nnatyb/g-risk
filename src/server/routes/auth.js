import { HttpError, redirect } from '../http.js';
import { AuthError, publicUser } from '../iam/iam.js';
import { normalizeLang, makeT, localize } from '../../core/i18n.js';
import { passwordProblems, verifyPassword, hashPassword, newTotpSecret, totpUri, verifyTotp } from '../iam/crypto.js';
import { startLogin, takeFlow, finishLogin } from '../iam/oidc.js';

const safeReturn = (s) => (typeof s === 'string' && s.startsWith('/') && !s.startsWith('//') ? s.slice(0, 300) : '/');

export function authRoutes(router, ctx) {
  const { store, iam } = ctx;

  const loginProviders = (t) =>
    store
      .listProviders()
      .filter((p) => p.enabled)
      .map((p) => ({ id: p.id, type: p.type, name: p.name, buttonLabel: p.config.buttonLabel || t('Sign in with {name}', { name: p.name }) }));

  // "Password: …" with each problem in the reader's language.
  const passwordError = (req, auth, prefix, problems) => {
    const t = makeT(ctx.lang(req, auth));
    const list = problems.map((p) => t(p)).join('; ');
    return new HttpError(400, prefix === 'new' ? t('New password: {problems}', { problems: list }) : t('Password: {problems}', { problems: list }));
  };

  router.get('/api/auth/status', { auth: 'none' }, ({ auth, req }) => ({
    setupRequired: store.countUsers() === 0,
    setupCodeRequired: store.countUsers() === 0 && ctx.setup.required,
    providers: loginProviders(makeT(ctx.lang(req, auth))),
    localLogin: iam.security().allowLocalLogin,
    user: auth && !auth.session.mfa_pending ? publicUser(auth.user) : null,
    mfaPending: Boolean(auth?.session.mfa_pending),
    orgName: store.getSetting('branding', {})?.orgName ?? '',
  }));

  // First run: create the first administrator. Refused once any user exists.
  router.post('/api/auth/setup', { auth: 'none' }, async ({ body, req, res }) => {
    if (store.countUsers() > 0) throw new HttpError(409, 'Setup has already been completed');
    const b = await body();
    if (!ctx.setup.check(b.setupCode)) {
      throw new HttpError(403, 'The setup code is not correct. It is shown in the window where G-Risk started, in its log file, and in setup-code.txt in the data folder.');
    }
    const username = String(b.username ?? '').trim();
    if (!/^[\w.@-]{3,64}$/.test(username)) throw new HttpError(400, 'Username: 3–64 letters, digits, dots, dashes, underscores or @');
    const problems = passwordProblems(b.password, { username });
    if (problems.length) throw passwordError(req, null, 'password', problems);
    const user = store.tx(() => {
      if (store.countUsers() > 0) throw new HttpError(409, 'Setup has already been completed');
      return iam.createLocalUser({ username, displayName: String(b.displayName ?? '').trim() || username, email: String(b.email ?? '').trim(), password: b.password, role: 'admin' });
    });
    if (b.orgName) store.setSetting('branding', { ...store.getSetting('branding', {}), orgName: String(b.orgName).slice(0, 200) }, user.id);
    store.audit({ userId: user.id, entity: 'user', entityId: user.id, action: 'setup', summary: 'First administrator created' });
    ctx.setup.done();
    const { token } = iam.completeExternalLogin(user, req);
    res.setHeader('set-cookie', iam.sessionCookie(token));
    return { user: publicUser(user) };
  });

  router.post('/api/auth/login', { auth: 'none' }, async ({ body, req, res }) => {
    const b = await body();
    try {
      const { token, user, mfaRequired } = await iam.login(b, req);
      res.setHeader('set-cookie', iam.sessionCookie(token));
      return { user: mfaRequired ? null : publicUser(user), mfaRequired };
    } catch (e) {
      if (e instanceof AuthError) throw new HttpError(e.status, e.msg);
      throw e;
    }
  });

  router.post('/api/auth/mfa', { auth: 'session' }, async ({ body, auth, req }) => {
    try {
      iam.verifyMfa(auth, (await body()).code, req);
    } catch (e) {
      if (e instanceof AuthError) throw new HttpError(e.status, e.msg);
      throw e;
    }
    return { user: publicUser(auth.user) };
  });

  router.post('/api/auth/logout', { auth: 'session' }, ({ auth, res }) => {
    store.deleteSession(auth.tokenHash);
    store.audit({ userId: auth.user.id, entity: 'auth', entityId: auth.user.id, action: 'logout' });
    res.setHeader('set-cookie', iam.clearCookie());
    return { ok: true };
  });

  // ----- OpenID Connect -----
  const redirectUri = (req, id) => `${ctx.publicUrl(req)}/api/auth/oidc/${encodeURIComponent(id)}/callback`;

  router.get('/api/auth/oidc/:id/start', { auth: 'none' }, async ({ params, req, url }) => {
    const p = store.getProvider(params.id);
    if (!p || p.type !== 'oidc' || !p.enabled) throw new HttpError(404, 'Unknown sign-in provider');
    return redirect(await startLogin(p, redirectUri(req, p.id), safeReturn(url.searchParams.get('returnTo'))));
  });

  router.get('/api/auth/oidc/:id/callback', { auth: 'none' }, async ({ params, req, res, url }) => {
    const lang = ctx.lang(req);
    const t = makeT(lang);
    const fail = (msg) => redirect(`/#/login?error=${encodeURIComponent(msg)}`);
    if (url.searchParams.get('error')) return fail(url.searchParams.get('error_description') || url.searchParams.get('error'));
    const flow = takeFlow(url.searchParams.get('state') ?? '');
    const p = store.getProvider(params.id);
    if (!flow || !p || flow.providerId !== p.id) return fail(t('Sign-in expired or was started elsewhere. Please try again.'));
    try {
      const profile = await finishLogin(p, flow, url.searchParams.get('code') ?? '', redirectUri(req, p.id));
      if (profile.groupsOverage) console.warn(`OIDC "${p.name}": user is in too many groups for the token; group mapping may be incomplete.`);
      const user = iam.provision(p, profile);
      if (user.disabled) return fail(t('Your G-Risk account is disabled.'));
      const { token } = iam.completeExternalLogin(user, req);
      res.setHeader('set-cookie', iam.sessionCookie(token));
      return redirect(flow.returnTo || '/');
    } catch (e) {
      store.audit({ entity: 'auth', entityId: p.id, action: 'sso-failed', summary: e.message.slice(0, 300) });
      return fail(e instanceof AuthError ? localize(lang, e.msg) : t('Single sign-on failed: {error}', { error: localize(lang, e.msg ?? e.message) }));
    }
  });

  // ----- current user -----
  router.get('/api/me', ({ auth }) => {
    const sec = iam.security();
    return {
      user: publicUser(auth.user),
      unread: store.unreadCount(auth.user.id),
      mustSetupMfa: sec.requireMfaForLocal && auth.user.source === 'local' && !auth.user.mfa_enabled,
      canCreateRegisters: ['admin', 'manager'].includes(auth.user.role),
      canManageMethodologies: ['admin', 'manager'].includes(auth.user.role),
      isAdmin: auth.user.role === 'admin',
      mailEnabled: Boolean(ctx.mailer?.enabled),
    };
  });

  router.put('/api/me', async ({ auth, body }) => {
    if (auth.user.source !== 'local') throw new HttpError(400, 'Your profile is managed by your organization directory');
    const b = await body();
    const user = store.updateUser(auth.user.id, {
      display_name: String(b.displayName ?? auth.user.display_name).trim().slice(0, 120) || auth.user.display_name,
      email: String(b.email ?? auth.user.email).trim().slice(0, 200),
    });
    return publicUser(user);
  });

  // Whether notifications also arrive by email (when the organization set up a mail server).
  router.put('/api/me/notifications', async ({ auth, body }) => {
    const b = await body();
    return publicUser(store.updateUser(auth.user.id, { notify_email: b.email === false ? 0 : 1 }));
  });

  // Interface language: anyone may choose it, including people whose profile comes from a directory.
  router.put('/api/me/lang', { auth: 'session' }, async ({ auth, body }) => {
    const b = await body();
    const lang = b.lang === null || b.lang === '' ? null : normalizeLang(b.lang);
    if (b.lang && !lang) throw new HttpError(400, 'Unsupported language');
    return publicUser(store.updateUser(auth.user.id, { lang }));
  });

  router.post('/api/me/password', async ({ auth, body, req }) => {
    if (auth.user.source !== 'local') throw new HttpError(400, 'Your password is managed by your organization directory');
    const b = await body();
    if (!verifyPassword(b.current ?? '', auth.user.password_hash)) throw new HttpError(400, 'Your current password is incorrect');
    const problems = passwordProblems(b.next, { username: auth.user.username });
    if (problems.length) throw passwordError(req, auth, 'new', problems);
    store.updateUser(auth.user.id, { password_hash: hashPassword(b.next), must_change_password: 0 });
    store.deleteUserSessions(auth.user.id, auth.tokenHash);
    store.audit({ userId: auth.user.id, entity: 'user', entityId: auth.user.id, action: 'password-changed' });
    return { ok: true };
  });

  router.post('/api/me/mfa/setup', ({ auth }) => {
    if (auth.user.source !== 'local') throw new HttpError(400, 'Two-factor authentication is handled by your organization sign-in');
    if (auth.user.mfa_enabled) throw new HttpError(400, 'Two-factor authentication is already on');
    const secret = newTotpSecret();
    store.updateUser(auth.user.id, { mfa_secret: secret });
    return { secret, uri: totpUri(secret, auth.user.username, store.getSetting('branding', {})?.orgName ? `G-Risk (${store.getSetting('branding', {}).orgName})` : 'G-Risk') };
  });

  router.post('/api/me/mfa/enable', async ({ auth, body }) => {
    const user = store.getUser(auth.user.id);
    if (!user.mfa_secret || !verifyTotp(user.mfa_secret, (await body()).code)) throw new HttpError(400, 'That code is not valid. Try the next one your app shows.');
    store.updateUser(user.id, { mfa_enabled: 1 });
    store.audit({ userId: user.id, entity: 'user', entityId: user.id, action: 'mfa-enabled' });
    return { ok: true };
  });

  router.post('/api/me/mfa/disable', async ({ auth, body }) => {
    const b = await body();
    if (!verifyPassword(b.password ?? '', auth.user.password_hash)) throw new HttpError(400, 'Your password is incorrect');
    if (iam.security().requireMfaForLocal) throw new HttpError(400, 'Your administrator requires two-factor authentication');
    store.updateUser(auth.user.id, { mfa_enabled: 0, mfa_secret: null });
    store.audit({ userId: auth.user.id, entity: 'user', entityId: auth.user.id, action: 'mfa-disabled' });
    return { ok: true };
  });

  router.post('/api/me/logout-everywhere', ({ auth }) => {
    store.deleteUserSessions(auth.user.id, auth.tokenHash);
    return { ok: true };
  });
}
