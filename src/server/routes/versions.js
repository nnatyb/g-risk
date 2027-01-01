// Frozen versions of a register: save the register as it stands, compare versions, report from one.
import { HttpError, rawResponse } from '../http.js';
import { compareRegisters } from '../../core/compare.js';

const str = (v, n) => String(v ?? '').trim().slice(0, n);

/** Everything a report needs, as it stands now. */
export function versionDoc(store, reg, suppliers = []) {
  const { id, name, description, scope, owner, summary, config, asset_register_id, methodology } = reg;
  return {
    format: 'cypher-risk-version/1',
    register: { id, name, description, scope, owner, summary, config, asset_register_id },
    methodology,
    risks: store.listRisks(id).map(({ comment_count, ...r }) => r),
    compliance: store.listCompliance(id),
    indicators: store.listIndicators(id, { values: 24 }),
    suppliers,
  };
}

export function versionRoutes(router, ctx) {
  const { store, events } = ctx;
  const publish = (reg, auth) => events.publish('version', { registerId: reg.id, by: auth.user.display_name, byId: auth.user.id }, store.registerUserIds(reg.id));
  ctx.freeze = (reg, name, note = '', userId = null) => {
    const id = store.saveVersion({ register_id: reg.id, name, note, doc: versionDoc(store, reg, ctx.suppliers.forRegister(reg)), created_by: userId });
    store.audit({ userId, registerId: reg.id, entity: 'version', entityId: id, action: 'create', summary: name });
    return id;
  };
  ctx.loadVersion = (auth, id, registerId = null) => {
    const v = store.getVersion(id);
    if (!v || (registerId && v.register_id !== registerId)) throw new HttpError(404, 'Version not found');
    const { reg, role } = ctx.registerAccess(auth, v.register_id, 'viewer');
    if (!v.intact || !v.doc) throw new HttpError(409, 'The content of this version no longer matches its fingerprint: it was changed outside CYPHER-Risk');
    return { v, reg, role };
  };

  router.get('/api/registers/:id/versions', ({ params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer');
    return { versions: store.listVersions(reg.id), auto: reg.config?.autoVersion ?? 'off' };
  });
  router.post('/api/registers/:id/versions', async ({ params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'editor');
    const b = await body();
    const name = str(b.name, 120);
    if (!name) throw new HttpError(400, 'Give the version a name, such as “Committee of June”');
    if (store.listVersions(reg.id).length >= 200) throw new HttpError(400, 'A register keeps at most 200 versions: delete some first');
    const id = ctx.freeze(reg, name, str(b.note, 2000), auth.user.id);
    publish(reg, auth);
    return { id };
  });
  router.get('/api/versions/:id/compare', ({ req, params, auth, url }) => {
    const { v, reg } = ctx.loadVersion(auth, params.id);
    const lang = ctx.lang(req, auth);
    const other = url.searchParams.get('with') ?? 'now';
    const side = (doc) => {
      const methodology = ctx.localizeMethod(doc.methodology, lang);
      return { methodology, risks: doc.risks.map((r) => ctx.localizeRisk(r, methodology)) };
    };
    const o = other === 'now' ? null : ctx.loadVersion(auth, other, reg.id).v;
    let [a, b] = [{ name: v.name, at: v.created_at, ...side(v.doc) }, o ? { name: o.name, at: o.created_at, ...side(o.doc) } : { name: '', at: new Date().toISOString(), ...side({ methodology: reg.methodology, risks: store.listRisks(reg.id) }) }];
    if (a.at > b.at) [a, b] = [b, a];
    return { from: { name: a.name, at: a.at }, to: { name: b.name, at: b.at, now: !o }, treatments: Object.fromEntries(b.methodology.components.treatment.options.map((x) => [x.id, x.label])), currency: b.methodology.components.scoring.params?.currency ?? null, bands: b.methodology.components.levels.bands, ...compareRegisters(a, b) };
  });
  router.get('/api/versions/:id/export', ({ params, auth }) => {
    const { v, reg } = ctx.loadVersion(auth, params.id);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'version', entityId: v.id, action: 'export', summary: v.name });
    return rawResponse(v.text, 'application/json', { file: `${`${reg.name}-${v.name}`.replace(/[^\w.-]+/g, '_').slice(0, 80)}.json`, headers: { 'x-content-sha256': v.sha256 } });
  });
  router.del('/api/versions/:id', ({ params, auth }) => {
    const v = store.getVersion(params.id);
    if (!v) throw new HttpError(404, 'Version not found');
    const { reg } = ctx.registerAccess(auth, v.register_id, 'owner');
    if (ctx.hub.uses(v.id)) throw new HttpError(409, 'The GRC Hub shows this version, or is about to receive it. Send a newer one first.');
    store.deleteVersion(v.id);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'version', entityId: v.id, action: 'delete', summary: `${v.name} (${v.sha256.slice(0, 12)})` });
    publish(reg, auth);
    return { ok: true };
  });

  /** Registers set to keep a version every month or quarter: made once the period is over. */
  ctx.autoVersions = (now = new Date()) => {
    for (const { id } of store.listRegisters()) {
      const reg = store.getRegister(id);
      const every = reg.config?.autoVersion;
      if (!['month', 'quarter'].includes(every)) continue;
      const [y, m] = [now.getFullYear(), now.getMonth()];
      const name = every === 'month' ? `${y}-${String(m + 1).padStart(2, '0')}` : `${y} Q${Math.floor(m / 3) + 1}`;
      if (reg.config.autoVersionLast === name) continue;
      try {
        ctx.freeze(reg, name, '', null);
        store.db.prepare("UPDATE registers SET config = json_set(config, '$.autoVersionLast', ?) WHERE id = ?").run(name, id);
      } catch (e) {
        console.error(`  ! Version of register ${id}: ${e.message}`);
      }
    }
  };
}
