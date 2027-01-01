// Access tokens of each person, the administrators' overview, and the machine-readable description.
import { openApi } from '../../core/api-doc.js';
import { makeT } from '../../core/i18n.js';

export function tokenRoutes(router, ctx) {
  const { tokens } = ctx;
  router.get('/api/me/tokens', ({ auth }) => ({ allowed: tokens.mayUse(auth.user), tokens: tokens.list(auth.user.id) }));
  router.post('/api/me/tokens', async ({ auth, body }) => tokens.create(auth.user, await body()));
  router.del('/api/me/tokens/:id', ({ auth, params }) => {
    tokens.revoke(params.id, auth.user.id, auth.user.id);
    return { ok: true };
  });

  router.get('/api/admin/tokens', { auth: 'admin' }, () => tokens.list());
  router.del('/api/admin/tokens/:id', { auth: 'admin' }, ({ auth, params }) => {
    tokens.revoke(params.id, auth.user.id);
    return { ok: true };
  });

  router.get('/api/openapi.json', ({ req, auth }) => openApi({ t: makeT(ctx.lang(req, auth)), version: ctx.pkg.version, url: ctx.config.publicUrl }));
}
