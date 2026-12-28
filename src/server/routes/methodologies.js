import crypto from 'node:crypto';
import { HttpError } from '../http.js';
import { validateMethodology } from '../../core/validate.js';
import { composeMethodology } from '../../core/compose.js';
import { localizeQuestions, recommend } from '../../core/recommend.js';
import { makeT } from '../../core/i18n.js';

const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'method';

export function methodologyRoutes(router, ctx) {
  const { store, iam } = ctx;
  const isBuiltin = (id) => ctx.builtins.some((b) => b.id === id);
  const requireManager = (auth) => {
    if (!iam.isGlobal(auth.user, 'admin', 'manager')) throw new HttpError(403, 'Only risk managers and administrators can manage methodologies');
  };

  const owned = (auth, id) => {
    if (!ctx.findMethodology(id, auth.user)) throw new HttpError(404, 'Methodology not found');
    if (!ctx.visibility.canManageMethodology(auth.user, id)) throw new HttpError(403, 'Only the author of this methodology and administrators can change it. Customize a copy instead.');
  };

  // Everything is returned in the reader's language; ?lang=source returns custom methodologies as written.
  const tr = (req, auth) => makeT(ctx.lang(req, auth));
  const lib = (req, auth) => ctx.library(auth.user).map((m) => ctx.localizeMethod(m, ctx.lang(req, auth)));
  // With each custom methodology: whether everyone is offered it, and whether this person may change it.
  const access = (auth, id) => ({ shared: ctx.visibility.all({ role: 'member' }) || Boolean(store.methodologyMeta(id)[0]?.shared), canEdit: ctx.visibility.canManageMethodology(auth.user, id) });
  router.get('/api/methodologies', ({ req, auth }) => lib(req, auth).map((m) => (m.kind === 'builtin' ? m : { ...m, access: access(auth, m.id) })));
  router.get('/api/methodologies/:id', ({ req, params, auth, url }) => {
    const m = ctx.findMethodology(params.id, auth.user);
    if (!m) throw new HttpError(404, 'Methodology not found');
    return url.searchParams.get('lang') === 'source' ? m : ctx.localizeMethod(m, ctx.lang(req, auth));
  });
  router.post('/api/methodologies/validate', async ({ req, auth, body }) => validateMethodology(await body(), tr(req, auth)));
  router.post('/api/methodologies/compose', async ({ req, auth, body }) => {
    let doc;
    try {
      doc = composeMethodology(await body(), lib(req, auth), tr(req, auth));
    } catch (e) {
      throw new HttpError(400, e.msg ?? e.message);
    }
    return { doc, validation: validateMethodology(doc, tr(req, auth)) };
  });

  function save(doc, id, auth, t) {
    doc.kind = 'custom';
    doc.id = id;
    doc.version ||= '1.0.0';
    delete doc.fit;
    delete doc.access;
    const v = validateMethodology(doc, t);
    if (!v.valid) throw new HttpError(422, 'The methodology has errors', v);
    doc.author = doc.author || auth.user.display_name;
    return store.saveMethodology(doc, auth.user.id);
  }

  router.post('/api/methodologies', async ({ auth, body, req }) => {
    requireManager(auth);
    const doc = await body();
    let id = `${slug(doc.name ?? 'custom')}-${crypto.randomBytes(3).toString('hex')}`;
    if (isBuiltin(id)) id += '-c';
    return save(doc, id, auth, tr(req, auth));
  });
  router.put('/api/methodologies/:id', async ({ params, auth, body, req }) => {
    requireManager(auth);
    if (isBuiltin(params.id)) throw new HttpError(403, 'Built-in methodologies cannot be changed. Customize a copy instead.');
    owned(auth, params.id);
    return save(await body(), params.id, auth, tr(req, auth));
  });
  router.del('/api/methodologies/:id', ({ params, auth }) => {
    requireManager(auth);
    if (isBuiltin(params.id)) throw new HttpError(403, 'Built-in methodologies cannot be deleted');
    owned(auth, params.id);
    if (!store.deleteMethodology(params.id, auth.user.id)) throw new HttpError(404, 'Methodology not found');
    return { ok: true };
  });

  // Offer a custom methodology to everyone, or keep it to its author and the registers that use it.
  router.put('/api/methodologies/:id/sharing', async ({ params, auth, body }) => {
    requireManager(auth);
    if (isBuiltin(params.id)) throw new HttpError(400, 'Built-in methodologies are offered to everyone');
    owned(auth, params.id);
    store.shareMethodology(params.id, Boolean((await body()).shared), auth.user.id);
    return access(auth, params.id);
  });

  router.get('/api/recommend/questions', ({ req, auth }) => localizeQuestions(tr(req, auth)));
  router.post('/api/recommend', async ({ req, auth, body }) => recommend((await body()).answers ?? {}, lib(req, auth), tr(req, auth)));
}
