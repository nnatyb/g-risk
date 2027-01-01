// Third parties: the directory, tiers, contracts, links to assets and risks, and the failure of a supplier.
import { HttpError, rawResponse } from '../http.js';
import { L, makeT, normalizeLang } from '../../core/i18n.js';
import { csvFile } from '../csv.js';
import { Suppliers, cleanContract, cleanSupplier } from '../suppliers.js';
import { APPROVAL_STATES, approvalOf, isOpenFinding, lastCompleted } from '../../core/questionnaire.js';
import { recentIncidents } from '../../core/supplierlife.js';
import { assessmentRoutes } from './assessments.js';
import { supplierLifeRoutes } from './supplierlife.js';
import { EXIT_PLANS, KINDS, SUPPLIER_STATUSES, TIERS, contractState, nextReview, supplierFigures } from '../../core/suppliers.js';

const str = (v, n) => String(v ?? '').trim().slice(0, n);
const HISTORY = 40;

export function supplierRoutes(router, ctx) {
  const { store, iam, events, notifier } = ctx;
  const all = (ctx.suppliers = new Suppliers(ctx));
  const changed = (auth, id, people = all.audience(id)) => events.publish('suppliers', { supplierId: id, by: auth.user.display_name, byId: auth.user.id }, people);
  const log = (auth, s, action, more = '') => store.audit({ userId: auth.user.id, entity: 'supplier', entityId: s.id, action, summary: `${s.ref} ${s.name}${more ? `: ${more}` : ''}` });
  const roleIn = (auth, registerId) => iam.registerRole(auth.user, registerId);

  function checkOwner(auth, id, existing = null) {
    if (!id || id === existing?.owner_id) return;
    if (!store.getUser(id) || !ctx.visibility.seer(auth.user)(id)) throw new HttpError(400, 'Unknown person');
  }
  function tellOwner(auth, s) {
    if (s.owner_id) notifier.send([s.owner_id], { type: 'assign', title: L('{name} made you responsible for the supplier {supplier}', { name: auth.user.display_name, supplier: s.name }), link: `#/suppliers/${s.id}`, actorId: auth.user.id });
  }

  assessmentRoutes(router, ctx, { changed, log, checkOwner });
  supplierLifeRoutes(router, ctx, { changed, log, checkOwner });

  /** Assets of type "supplier" that nobody has put in the directory yet, in registers this person can edit. */
  const unlinked = (auth) => {
    const taken = new Set(store.supplierAssetLinks().map((x) => x.asset_id));
    return store.db
      .prepare("SELECT a.id, a.ref, a.name, a.register_id, r.name AS register_name FROM assets a JOIN registers r ON r.id = a.register_id WHERE a.type = 'supplier' AND a.status != 'retired' ORDER BY a.name COLLATE NOCASE LIMIT 2000")
      .all()
      .filter((a) => !taken.has(a.id) && iam.atLeast(roleIn(auth, a.register_id), 'contributor'));
  };

  /**
   * Sets which assets or risks a supplier is tied to. Only links in registers this person works in are changed;
   * the others stay, whether they can be seen or not.
   */
  function setLinks(auth, supplierId, kind, wanted) {
    const ids = [...new Set(wanted.map(String))];
    const current = (kind === 'asset' ? store.supplierAssetLinks() : store.supplierRiskLinks().filter((x) => x.direct)).filter((x) => x.supplier_id === supplierId);
    const has = new Map(current.map((x) => [x[`${kind}_id`], x.register_id]));
    const mayWrite = (registerId) => iam.atLeast(roleIn(auth, registerId), 'contributor');
    for (const id of ids) {
      if (has.has(id)) continue;
      const x = kind === 'asset' ? store.getAsset(id) : store.getRisk(id);
      if (!x || !roleIn(auth, x.register_id)) throw new HttpError(400, kind === 'asset' ? 'Unknown asset' : 'Unknown risk');
      if (!mayWrite(x.register_id)) throw new HttpError(403, 'You need to be a contributor of the register to link its assets and risks');
      store.linkSupplier(kind, supplierId, id, true);
    }
    // Retired assets and closed risks are not offered for choice, so their absence is not a decision to unlink them.
    const shown = (id) => !['retired', 'closed'].includes((kind === 'asset' ? store.getAsset(id) : store.getRisk(id)).status);
    for (const [id, registerId] of has) if (!ids.includes(id) && mayWrite(registerId) && shown(id)) store.linkSupplier(kind, supplierId, id, false);
  }

  router.get('/api/suppliers', ({ req, auth }) => {
    const suppliers = all.list(auth.user, ctx.lang(req, auth));
    const canCreate = all.mayCreate(auth.user);
    return { suppliers, figures: supplierFigures(suppliers), canCreate, unlinked: canCreate ? unlinked(auth) : [] };
  });

  router.get('/api/suppliers/export', ({ req, auth, url }) => {
    const lang = normalizeLang(url.searchParams.get('lang')) ?? ctx.lang(req, auth);
    const t = makeT(lang);
    const head = [t('Ref'), t('Name'), t('Tier'), t('Why this tier'), t('Status'), t('Kind of service'), t('Description'), t('Country'), t('LEI'), t('Parent company'), t('Person in charge'), t('Assets'), t('Risks'), t('Approval'), t('Valid until'), t('Questionnaire'), t('Open findings'), t('Incidents'), t('Subcontractors'), t('Exit plan'), t('Alternative'), t('Next review'), t('Contracts'), t('Next contract date'), t('To look at')];
    const score = (s) => (lastCompleted(s)?.result.score ?? null) === null ? '' : `${Math.round(lastCompleted(s).result.score * 100)} %`;
    const rows = all.list(auth.user, lang).map((s) => [
      s.ref, s.name, s.tier ? t(TIERS[s.tier].label) : '', s.tier_set ? s.tier_set.reason : s.tier_reasons.join('; '), t(SUPPLIER_STATUSES[s.status]), t(KINDS[s.kind]), s.description, s.country, s.lei, s.parent, s.owner,
      s.assets.map((a) => `${a.ref} ${a.name}`).join('; '), s.risks.map((r) => `${r.ref} ${r.title}`).join('; '), t(APPROVAL_STATES[s.approval].label), approvalOf(s).d?.until ?? '', score(s), s.findings.filter(isOpenFinding).map((f) => f.text).join('; '), recentIncidents(s).map((x) => `${x.date} ${x.title}`).join('; '), s.subcontractors.map((x) => x.name).join('; '), t(EXIT_PLANS[s.exit_plan]), s.alternative, s.review_date,
      s.contracts.map((c) => c.title).join('; '), s.contracts.map((c) => contractState(c)).filter((c) => c.decide && c.state !== 'ended').map((c) => c.decide).sort()[0] ?? '', s.gaps.map((g) => g.text).join('; '),
    ]);
    store.audit({ userId: auth.user.id, entity: 'supplier', entityId: 'all', action: 'export', summary: 'csv' });
    return rawResponse(csvFile([head, ...rows], t), 'text/csv; charset=utf-8', { file: 'suppliers.csv' });
  });

  router.post('/api/suppliers', async ({ req, auth, body }) => {
    if (!all.mayCreate(auth.user)) throw new HttpError(403, 'Only risk managers and administrators can add suppliers');
    const b = await body();
    checkOwner(auth, b.owner_id);
    const s = store.tx(() => {
      const saved = store.saveSupplier({ ...cleanSupplier(b, null), owner_id: b.owner_id || null }, auth.user.id);
      if (Array.isArray(b.asset_ids)) setLinks(auth, saved.id, 'asset', b.asset_ids);
      return saved;
    });
    log(auth, s, 'create');
    tellOwner(auth, s);
    changed(auth, s.id);
    return all.get(auth.user, s.id, ctx.lang(req, auth));
  });

  // One supplier for each chosen asset; assets with the same name make one supplier.
  router.post('/api/suppliers/from-assets', async ({ auth, body }) => {
    if (!all.mayCreate(auth.user)) throw new HttpError(403, 'Only risk managers and administrators can add suppliers');
    const wanted = new Set(((await body()).asset_ids ?? []).map(String));
    const byName = Map.groupBy(unlinked(auth).filter((a) => wanted.has(a.id)), (a) => a.name.trim().toLowerCase());
    if (!byName.size) throw new HttpError(400, 'Choose at least one asset');
    const made = store.tx(() =>
      [...byName.values()].map((list) => {
        const asset = store.getAsset(list[0].id);
        const s = store.saveSupplier({ ...cleanSupplier({ name: asset.name, description: asset.description, country: '', status: asset.status === 'planned' ? 'candidate' : 'active' }, null), owner_id: asset.owner_id ?? null }, auth.user.id);
        for (const a of list) store.linkSupplier('asset', s.id, a.id, true);
        return s;
      }),
    );
    for (const s of made) log(auth, s, 'create');
    changed(auth, made[0].id);
    return { created: made.length };
  });

  router.get('/api/suppliers/:id', ({ req, params, auth }) => {
    const s = all.get(auth.user, params.id, ctx.lang(req, auth));
    const history = store.db
      .prepare("SELECT at, actor, action, summary FROM audit WHERE entity = 'supplier' AND entity_id = ? ORDER BY id DESC LIMIT ?")
      .all(s.id, HISTORY);
    // The same name twice in the directory, under what this person sees.
    const twins = all.list(auth.user, ctx.lang(req, auth)).filter((x) => x.id !== s.id && x.name.trim().toLowerCase() === s.name.trim().toLowerCase()).map((x) => ({ id: x.id, ref: x.ref, name: x.name }));
    return { ...s, history, twins };
  });

  router.put('/api/suppliers/:id', async ({ req, params, auth, body }) => {
    const lang = ctx.lang(req, auth);
    const s = all.editable(auth.user, params.id, lang);
    const existing = store.getSupplier(s.id);
    const b = await body();
    if (b.version !== undefined && Number(b.version) !== existing.version) {
      const by = existing.updated_by ? store.getUser(existing.updated_by)?.display_name : null;
      throw new HttpError(409, by ? L('{name} saved this supplier while you were editing it. Reload the page to see the changes.', { name: by }) : 'Someone saved this supplier while you were editing it. Reload the page to see the changes.');
    }
    const ownerId = b.owner_id !== undefined ? b.owner_id || null : existing.owner_id;
    checkOwner(auth, ownerId, existing);
    const before = all.audience(s.id);
    const next = cleanSupplier(b, existing);
    if (existing.status === 'candidate' && next.status === 'active' && !all.mayCreate(auth.user)) throw new HttpError(403, 'This supplier has to be approved before it is used: ask for a decision');
    if (next.status === 'ended' && existing.status === 'exiting' && existing.exit_tasks?.some((x) => x.status === 'todo')) throw new HttpError(409, 'Some exit steps are still to do. Finish them, or mark them as not needed.');
    const saved = store.saveSupplier({ ...next, owner_id: ownerId }, auth.user.id);
    const fields = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(existing[k]));
    if (ownerId !== existing.owner_id) fields.push('owner');
    if (fields.length) log(auth, saved, 'update', fields.join(', '));
    if (saved.owner_id !== existing.owner_id) tellOwner(auth, saved);
    changed(auth, s.id, [...new Set([...before, ...all.audience(s.id)])]);
    // Someone who hands a supplier over may no longer see it.
    return all.list(auth.user, lang, { only: s.id })[0] ?? { id: s.id, gone: true };
  });

  router.del('/api/suppliers/:id', ({ req, params, auth }) => {
    const s = all.editable(auth.user, params.id, ctx.lang(req, auth));
    if (!all.mayCreate(auth.user)) throw new HttpError(403, 'Only risk managers and administrators can delete suppliers');
    const people = all.audience(s.id);
    store.deleteSupplier(s.id);
    log(auth, s, 'delete');
    changed(auth, s.id, people);
    return { ok: true };
  });

  // Another tier than the calculated one needs a reason; without a tier, the calculated one counts again.
  router.put('/api/suppliers/:id/tier', async ({ req, params, auth, body }) => {
    const lang = ctx.lang(req, auth);
    const s = all.editable(auth.user, params.id, lang);
    const b = await body();
    const tier = Object.hasOwn(TIERS, String(b.tier)) ? Number(b.tier) : null;
    const reason = str(b.reason, 1000);
    if (tier && !reason) throw new HttpError(400, 'Say why you set another tier');
    const existing = store.getSupplier(s.id);
    store.saveSupplier({ ...existing, tier_set: tier ? { tier, reason, calculated: s.tier_calculated, by: auth.user.display_name, at: new Date().toISOString() } : null }, auth.user.id);
    log(auth, s, 'update', tier ? `tier ${tier} (${reason})` : 'tier calculated');
    changed(auth, s.id);
    return all.get(auth.user, s.id, lang);
  });

  router.put('/api/suppliers/:id/links', async ({ req, params, auth, body }) => {
    const lang = ctx.lang(req, auth);
    const s = all.editable(auth.user, params.id, lang);
    const b = await body();
    const before = all.audience(s.id);
    store.tx(() => {
      if (Array.isArray(b.asset_ids)) setLinks(auth, s.id, 'asset', b.asset_ids);
      if (Array.isArray(b.risk_ids)) setLinks(auth, s.id, 'risk', b.risk_ids);
    });
    log(auth, s, 'update', [Array.isArray(b.asset_ids) && 'assets', Array.isArray(b.risk_ids) && 'risks'].filter(Boolean).join(', '));
    changed(auth, s.id, [...new Set([...before, ...all.audience(s.id)])]);
    return all.list(auth.user, lang, { only: s.id })[0] ?? { id: s.id, gone: true };
  });

  router.post('/api/suppliers/:id/reviewed', async ({ req, params, auth, body }) => {
    const lang = ctx.lang(req, auth);
    const s = all.editable(auth.user, params.id, lang);
    const note = str((await body()).note, 2000);
    const existing = store.getSupplier(s.id);
    store.saveSupplier({ ...existing, review_date: nextReview(s.tier), reviews: [{ at: new Date().toISOString(), by: auth.user.display_name, tier: s.tier, note }, ...(existing.reviews ?? [])].slice(0, 50) }, auth.user.id);
    log(auth, s, 'review', note.slice(0, 200));
    changed(auth, s.id);
    return all.get(auth.user, s.id, lang);
  });

  router.get('/api/suppliers/:id/failure', ({ req, params, auth }) => {
    const lang = ctx.lang(req, auth);
    const s = all.get(auth.user, params.id, lang);
    return { supplier: s, impact: all.failure(s, lang) };
  });

  // ----- contracts -----
  router.post('/api/suppliers/:id/contracts', async ({ req, params, auth, body }) => {
    const s = all.editable(auth.user, params.id, ctx.lang(req, auth));
    const c = store.saveContract({ ...cleanContract(await body(), null), supplier_id: s.id });
    log(auth, s, 'update', `contract ${c.title}`);
    changed(auth, s.id);
    return c;
  });
  const contractOf = (req, auth, id) => {
    const c = store.getContract(id);
    if (!c) throw new HttpError(404, 'Contract not found');
    return { c, s: all.editable(auth.user, c.supplier_id, ctx.lang(req, auth)) };
  };
  router.put('/api/supplier-contracts/:id', async ({ req, params, auth, body }) => {
    const { c, s } = contractOf(req, auth, params.id);
    const saved = store.saveContract(cleanContract(await body(), c));
    log(auth, s, 'update', `contract ${saved.title}`);
    changed(auth, s.id);
    return saved;
  });
  router.del('/api/supplier-contracts/:id', ({ req, params, auth }) => {
    const { c, s } = contractOf(req, auth, params.id);
    store.deleteContract(c.id);
    log(auth, s, 'update', `contract ${c.title} deleted`);
    changed(auth, s.id);
    return { ok: true };
  });

  // ----- seen from a risk or an asset -----
  const brief = (s, risk) => ({ id: s.id, ref: s.ref, name: s.name, tier: s.tier, status: s.status, exit_plan: s.exit_plan, gaps: s.gaps, direct: Boolean(s.risks.find((r) => r.id === risk)?.direct), viaAsset: s.assets.filter((a) => store.getRisk(risk)?.asset_ids?.includes(a.id)).map((a) => a.ref) });
  const ofRisk = (auth, id, lang) => {
    const risk = store.getRisk(id);
    if (!risk) throw new HttpError(404, 'Risk not found');
    const { reg, role } = ctx.registerAccess(auth, risk.register_id, 'viewer');
    const list = all.list(auth.user, lang);
    const tied = new Set(store.supplierRiskLinks().filter((x) => x.risk_id === id).map((x) => x.supplier_id));
    const canEdit = iam.canEditRisk(auth.user, role, risk);
    return { risk, reg, canEdit, list, out: { suppliers: list.filter((s) => tied.has(s.id)).map((s) => brief(s, id)), available: canEdit ? list.filter((s) => s.status !== 'ended').map(({ id: x, ref, name, tier }) => ({ id: x, ref, name, tier })) : [], canEdit } };
  };
  router.get('/api/risks/:id/suppliers', ({ req, params, auth }) => ofRisk(auth, params.id, ctx.lang(req, auth)).out);
  router.put('/api/risks/:id/suppliers', async ({ req, params, auth, body }) => {
    const lang = ctx.lang(req, auth);
    const { risk, reg, canEdit, list } = ofRisk(auth, params.id, lang);
    if (!canEdit) throw new HttpError(403, 'You may not edit this risk');
    const wanted = new Set(((await body()).supplier_ids ?? []).map(String));
    const known = new Set(list.map((s) => s.id));
    if ([...wanted].some((id) => !known.has(id))) throw new HttpError(400, 'Unknown supplier');
    store.tx(() => {
      for (const s of list) store.linkSupplier('risk', s.id, risk.id, wanted.has(s.id));
    });
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'risk', entityId: risk.id, action: 'update', summary: `${risk.ref} ${risk.title}: suppliers` });
    for (const s of list) if (wanted.has(s.id) || s.risks.some((r) => r.id === risk.id)) changed(auth, s.id);
    return ofRisk(auth, risk.id, lang).out;
  });
  router.get('/api/assets/:id/suppliers', ({ req, params, auth }) => {
    const a = store.getAsset(params.id);
    if (!a) throw new HttpError(404, 'Asset not found');
    ctx.registerAccess(auth, a.register_id, 'viewer', 'asset');
    return all.list(auth.user, ctx.lang(req, auth)).filter((s) => s.assets.some((x) => x.id === a.id)).map(({ id, ref, name, tier, status, exit_plan }) => ({ id, ref, name, tier, status, exit_plan }));
  });
}
