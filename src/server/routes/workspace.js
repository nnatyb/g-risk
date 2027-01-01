// Registers, their members, risks and comments: the collaborative workspace.
import crypto from 'node:crypto';
import { HttpError } from '../http.js';
import { L, makeT } from '../../core/i18n.js';
import { REGISTER_ROLES } from '../iam/iam.js';
import { DEMO_COMPANIES } from '../../core/demo.js';
import { registerStats } from '../../core/stats.js';
import { isMoneyModel } from '../../core/engine.js';
import { withMoney, convertInputs, currencyOf } from '../../core/money.js';
import { bandsOf } from '../../core/stats.js';
import { cleanRisk, scoreRisk, commitRisk, approversOf, mentionedUserIds, assetRegisterView, assetSummary } from '../services.js';
import { createDemo } from '../demo.js';
import { methodUpdate, reasonNeeded } from '../../core/compare.js';
import { THREATS, suggestImpact, fieldFill } from '../../core/assets.js';
import { DOMAINS, scenarioById, riskFromScenario, similar } from '../../core/kb/index.js';

const DOMAIN_IDS = new Set(DOMAINS.map((d) => d.id));
// Domains of activity of a risk register: they rank the library scenarios and control proposals.
const cleanDomains = (list) => (Array.isArray(list) ? [...new Set(list.map(String).filter((d) => DOMAIN_IDS.has(d)))].slice(0, 5) : []);

export function workspaceRoutes(router, ctx) {
  const { store, iam, events, notifier } = ctx;

  const publishRegister = (registerId, type, data) => events.publish(type, { registerId, ...data }, store.registerUserIds(registerId));

  // ----- registers -----
  router.get('/api/registers', ({ req, auth }) => {
    const ids = iam.accessibleRegisterIds(auth.user);
    const lang = ctx.lang(req, auth);
    return store
      .listRegisters()
      .filter((r) => !ids || ids.has(r.id))
      .map((r) => ({ ...r, methodology_name: ctx.catalog[lang]?.[r.methodology_id]?.name || r.methodology_name, asset_register_name: r.asset_register_id ? store.getRegister(r.asset_register_id)?.name ?? null : null, myRole: iam.registerRole(auth.user, r.id) }));
  });

  router.post('/api/registers', async ({ auth, body }) => {
    if (!iam.isGlobal(auth.user, 'admin', 'manager')) throw new HttpError(403, 'Only risk managers and administrators can create registers');
    const b = await body();
    if (!String(b.name ?? '').trim()) throw new HttpError(400, 'A register name is required');
    const m = ctx.findMethodology(b.methodologyId, auth.user);
    if (!m) throw new HttpError(400, 'Choose a methodology');
    const methodology = b.money && isMoneyModel(m) ? money(() => withMoney(m, b.money)) : m;
    const assetRegisterId = linkableAssetRegister(auth, b.assetRegisterId);
    return store.createRegister({
      assetRegisterId,
      id: crypto.randomUUID(),
      name: String(b.name).trim().slice(0, 200),
      description: String(b.description ?? '').slice(0, 5000),
      scope: String(b.scope ?? '').slice(0, 5000),
      owner: String(b.owner ?? auth.user.display_name).slice(0, 200),
      methodology,
      config: { domains: cleanDomains(b.domains) },
      userId: auth.user.id,
    });
  });

  router.post('/api/registers/demo', async ({ req, auth, body }) => {
    if (!iam.isGlobal(auth.user, 'admin', 'manager')) throw new HttpError(403, 'Only risk managers and administrators can create registers');
    const { company = 'shop' } = await body();
    if (!Object.hasOwn(DEMO_COMPANIES, company)) throw new HttpError(400, 'Unknown demo company');
    const demo = DEMO_COMPANIES[company];
    return createDemo(store, ctx.findMethodology(demo.method), auth.user, makeT(ctx.lang(req, auth)), demo);
  });

  // An asset register a risk register may work from: '' or null unlinks; otherwise the person must be able to read it.
  function linkableAssetRegister(auth, id) {
    if (!id) return null;
    ctx.registerAccess(auth, String(id), 'viewer', 'asset');
    return String(id);
  }

  // The linked asset register as risk register members see it: every asset's summary, the dependencies and settings.
  function assetContext(reg) {
    const view = reg.asset_register_id ? assetRegisterView(store, reg.asset_register_id) : null;
    if (!view) return null;
    // Which methodology fields assets and threats can fill (fields keep the marks of the built-in they come from).
    const fill = {};
    for (const f of reg.methodology.components.fields) {
      const kind = f.fill ?? builtinFill()[f.id];
      if (kind) fill[f.id] = kind;
    }
    return { id: view.reg.id, name: view.reg.name, config: view.config, assets: view.assets.map(assetSummary), supports: view.supports, fill };
  }
  let fillCache = null;
  function builtinFill() {
    if (!fillCache) {
      fillCache = {};
      for (const bi of ctx.builtins) for (const f of bi.components.fields) if (f.fill && !fillCache[f.id]) fillCache[f.id] = f.fill;
    }
    return fillCache;
  }

  router.get('/api/registers/:id', ({ req, params, auth }) => {
    const { reg, role } = ctx.registerAccess(auth, params.id, 'viewer');
    const lang = ctx.lang(req, auth);
    const local = ctx.localizeRegister(reg, lang);
    const risks = store.listRisks(reg.id).map((r) => ctx.localizeRisk(r, local.methodology));
    return { ...local, risks, stats: registerStats(local.methodology, risks, makeT(lang)), myRole: role, members: store.listMembers(reg.id), assetRegister: assetContext(reg) };
  });

  router.put('/api/registers/:id', async ({ params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'editor');
    const b = await body();
    const fields = {};
    for (const k of ['name', 'description', 'scope', 'owner', 'summary']) if (typeof b[k] === 'string') fields[k] = b[k].slice(0, 20000);
    const config = { ...(reg.config ?? {}) };
    if (b.domains !== undefined) config.domains = cleanDomains(b.domains);
    if (['off', 'ask', 'require'].includes(b.reasons)) config.reasons = b.reasons;
    if (['off', 'month', 'quarter'].includes(b.autoVersion)) config.autoVersion = b.autoVersion;
    if (JSON.stringify(config) !== JSON.stringify(reg.config ?? {})) fields.config = config;
    if (b.assetRegisterId !== undefined) {
      fields.asset_register_id = linkableAssetRegister(auth, b.assetRegisterId);
      // Links to assets of the previous asset register no longer apply.
      if (fields.asset_register_id !== reg.asset_register_id) store.db.prepare('DELETE FROM risk_assets WHERE risk_id IN (SELECT id FROM risks WHERE register_id = ?)').run(reg.id);
    }
    const out = store.updateRegister(reg.id, fields, auth.user.id);
    publishRegister(reg.id, 'register', { by: auth.user.display_name });
    return out;
  });

  const money = (fn) => {
    try {
      return fn();
    } catch (e) {
      throw new HttpError(400, e.msg ?? e.message);
    }
  };
  /**
   * Currency and loss thresholds of a quantitative register: { currency, bands, rate }. With `rate`, the amounts
   * of the risks are multiplied by it; without, they stay as typed. Every risk is then scored again.
   */
  router.put('/api/registers/:id/money', async ({ params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'owner');
    const b = await body();
    const method = money(() => withMoney(reg.methodology, b));
    const [from, to] = [currencyOf(reg.methodology), currencyOf(method)];
    const rate = b.rate === undefined || b.rate === null || b.rate === '' ? null : Number(b.rate);
    if (rate !== null && (!(rate > 0) || !Number.isFinite(rate) || from === to)) throw new HttpError(400, 'Enter an exchange rate above 0 to convert the amounts');
    const ended = [];
    store.tx(() => {
      const next = store.setRegisterMethodology(reg.id, method, auth.user.id, `${from === to ? to : `${from} > ${to}`}${rate ? ` × ${rate}` : ''}, ${bandsOf(method).map((x) => x.min).join(' / ')}`);
      for (const risk of store.listRisks(reg.id)) {
        const own = rate ? { inherent: convertInputs(method, risk.inherent, rate), residual: convertInputs(method, risk.residual, rate) } : {};
        const r = commitRisk(store, next, { ...risk, ...own, asset_ids: undefined }, risk, auth.user.id);
        if (r.ended) ended.push(r);
      }
    });
    for (const r of ended) ctx.acceptanceEnded(reg, r.saved, r.ended, auth.user.id);
    publishRegister(reg.id, 'register', { by: auth.user.display_name });
    return { ok: true, risks: store.listRisks(reg.id).length };
  });

  // A newer version of the methodology in the library: what it changes, and moving the register to it. The register
  // is frozen as a version first, so nothing that the new version no longer asks for is lost.
  const newer = (auth, reg) => {
    const doc = ctx.findMethodology(reg.methodology.id, auth.user);
    if (!doc || !methodUpdate(reg.methodology, doc)) return null;
    if (!isMoneyModel(doc) || !isMoneyModel(reg.methodology)) return doc;
    // The currency and the thresholds of the register stay.
    const mine = new Map(bandsOf(reg.methodology).map((b) => [b.id, b.min]));
    const bands = bandsOf(doc);
    return withMoney(doc, { currency: currencyOf(reg.methodology), ...(bands.every((b) => mine.has(b.id)) ? { bands: Object.fromEntries(bands.filter((b) => b.min > 0).map((b) => [b.id, mine.get(b.id)])) } : {}) });
  };
  router.get('/api/registers/:id/methodology-update', ({ req, params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer');
    const doc = newer(auth, reg);
    const lang = ctx.lang(req, auth);
    return { update: doc && { current: reg.methodology.version, ...methodUpdate(ctx.localizeMethod(reg.methodology, lang), ctx.localizeMethod(doc, lang)) } };
  });
  router.post('/api/registers/:id/methodology-update', async ({ req, params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'owner');
    const doc = newer(auth, reg);
    if (!doc) throw new HttpError(409, 'This register already uses the latest version of its methodology');
    const t = makeT(ctx.lang(req, auth));
    ctx.freeze(reg, t('Before moving to version {version} of the methodology', { version: doc.version }), '', auth.user.id);
    const ended = [];
    store.tx(() => {
      const next = store.setRegisterMethodology(reg.id, doc, auth.user.id, `${reg.methodology.version} > ${doc.version}`);
      for (const risk of store.listRisks(reg.id)) {
        const r = commitRisk(store, next, cleanRisk(store, {}, risk, next), risk, auth.user.id);
        if (r.ended) ended.push(r);
      }
    });
    for (const r of ended) ctx.acceptanceEnded(reg, r.saved, r.ended, auth.user.id);
    publishRegister(reg.id, 'register', { by: auth.user.display_name });
    return { ok: true, version: doc.version };
  });

  router.del('/api/registers/:id', ({ params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'owner');
    store.deleteRegister(reg.id, auth.user.id);
    return { ok: true };
  });

  router.get('/api/registers/:id/activity', ({ params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer', 'any');
    return store.listAudit({ registerId: reg.id, limit: 200 });
  });

  // ----- sharing -----
  router.get('/api/registers/:id/members', ({ params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer', 'any');
    return store.listMembers(reg.id);
  });

  router.put('/api/registers/:id/members', async ({ params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'owner', 'any');
    const b = await body();
    // Someone the owner does not see in the list: found by their exact name or address only.
    if (b.find) {
      const found = ctx.visibility.find(auth.user, b.find);
      if (found === 'wait') throw new HttpError(429, 'Too many searches without a result. Try again in an hour, or ask an administrator to share the register.');
      if (!found) throw new HttpError(404, 'No account or group has exactly this user name, email address or group name. Check it, or ask an administrator.');
      Object.assign(b, { type: found.type, id: found.target.id });
    }
    if (!['user', 'group'].includes(b.type) || !REGISTER_ROLES[b.role]) throw new HttpError(400, 'Choose a person or group and a role');
    const target = b.type === 'user' ? store.getUser(b.id) : store.getGroup(b.id);
    if (!target) throw new HttpError(404, 'Person or group not found');
    store.setMember(reg.id, b.type, b.id, b.role);
    const name = target.display_name ?? target.name;
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'member', entityId: b.id, action: 'share', summary: `${name} as ${b.role}` });
    const recipients = b.type === 'user' ? [b.id] : store.groupMembers(b.id).map((u) => u.id);
    notifier.send(recipients, { type: 'share', title: L('{name} gave you {role} access to "{register}"', { name: auth.user.display_name, role: L(REGISTER_ROLES[b.role].label.toLowerCase()), register: reg.name }), link: reg.kind === 'asset' ? `#/assets/${reg.id}` : `#/registers/${reg.id}`, actorId: auth.user.id });
    return store.listMembers(reg.id);
  });

  router.del('/api/registers/:id/members/:type/:principal', ({ params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'owner', 'any');
    const owners = store.listMembers(reg.id).filter((m) => m.role === 'owner');
    if (owners.length === 1 && owners[0].principal_id === params.principal) throw new HttpError(400, 'A register needs at least one owner');
    store.removeMember(reg.id, params.type, params.principal);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'member', entityId: params.principal, action: 'unshare' });
    return store.listMembers(reg.id);
  });

  // ----- risks -----
  function assignmentNotices(reg, before, after, actor) {
    const link = `#/registers/${reg.id}/risks/${after.id}`;
    if (after.owner_id && after.owner_id !== before?.owner_id) {
      notifier.send([after.owner_id], { type: 'assigned', title: L('{name} made you owner of {ref} "{title}"', { name: actor.display_name, ref: after.ref, title: after.title }), link, actorId: actor.id });
    }
    const actionOwner = after.treatment?.owner_id;
    if (actionOwner && actionOwner !== before?.treatment?.owner_id) {
      notifier.send([actionOwner], { type: 'assigned', title: L('{name} assigned you the treatment of {ref} "{title}"', { name: actor.display_name, ref: after.ref, title: after.title }), link, actorId: actor.id });
    }
  }

  // Risks are returned with level names in the reader's language.
  const localRisk = (req, auth, reg, risk) => ctx.localizeRisk(risk, ctx.localizeMethod(reg.methodology, ctx.lang(req, auth)));

  router.post('/api/registers/:id/risks', async ({ req, params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'contributor');
    const risk = cleanRisk(store, await body(), null, reg, { sees: ctx.visibility.seer(auth.user), actor: auth.user });
    const { saved } = commitRisk(store, reg, risk, null, auth.user.id);
    assignmentNotices(reg, null, saved, auth.user);
    publishRegister(reg.id, 'risk', { riskId: saved.id, action: 'created', version: saved.version, by: auth.user.display_name, byId: auth.user.id });
    return localRisk(req, auth, reg, saved);
  });

  router.get('/api/risks/:id', ({ req, params, auth }) => {
    const risk = store.getRisk(params.id);
    if (!risk) throw new HttpError(404, 'Risk not found');
    const { reg, role } = ctx.registerAccess(auth, risk.register_id, 'viewer');
    return { ...localRisk(req, auth, reg, risk), canEdit: iam.canEditRisk(auth.user, role, risk), approvers: approversOf(store, iam, reg.id) };
  });

  router.put('/api/risks/:id', async ({ req, params, auth, body }) => {
    const existing = store.getRisk(params.id);
    if (!existing) throw new HttpError(404, 'Risk not found');
    const { reg, role } = ctx.registerAccess(auth, existing.register_id, 'contributor');
    if (!iam.canEditRisk(auth.user, role, existing)) throw new HttpError(403, 'Contributors can only edit risks they own or are assigned');
    const b = await body();
    // Optimistic concurrency: refuse to overwrite someone else's newer changes.
    if (b.version !== undefined && Number(b.version) !== existing.version && !b.force) {
      const by = existing.updated_by ? store.getUser(existing.updated_by)?.display_name : null;
      throw new HttpError(409, by ? L('{name} saved this risk while you were editing it.', { name: by }) : L('Someone saved this risk while you were editing it.'), { current: localRisk(req, auth, reg, existing), updatedBy: by });
    }
    const risk = cleanRisk(store, b, existing, reg, { sees: ctx.visibility.seer(auth.user), actor: auth.user });
    risk.reason = String(b.reason ?? '').trim().slice(0, 1000);
    if (reg.config?.reasons === 'require' && !risk.reason && reasonNeeded(existing, scoreRisk(reg.methodology, risk))) throw new HttpError(400, 'This register asks for the reason of every change of level, decision or status', { reason: true });
    const { saved, ended } = commitRisk(store, reg, risk, existing, auth.user.id);
    if (ended) ctx.acceptanceEnded(reg, saved, ended, auth.user.id);
    assignmentNotices(reg, existing, saved, auth.user);
    publishRegister(reg.id, 'risk', { riskId: saved.id, action: 'updated', version: saved.version, by: auth.user.display_name, byId: auth.user.id });
    return localRisk(req, auth, reg, saved);
  });

  router.del('/api/risks/:id', ({ params, auth }) => {
    const existing = store.getRisk(params.id);
    if (!existing) throw new HttpError(404, 'Risk not found');
    const { reg } = ctx.registerAccess(auth, existing.register_id, 'editor');
    store.deleteRisk(existing.id, auth.user.id);
    publishRegister(reg.id, 'risk', { riskId: existing.id, action: 'deleted', by: auth.user.display_name, byId: auth.user.id });
    return { ok: true };
  });

  // ----- asset-based assessment -----
  // For each chosen asset and threat, a draft risk: fields filled from the assets and the threat, and the
  // inherent impact suggested from the assets' (effective) values. Pairs already analyzed are skipped.
  router.post('/api/registers/:id/assess-assets', async ({ req, params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'contributor');
    const view = reg.asset_register_id ? assetRegisterView(store, reg.asset_register_id) : null;
    if (!view) throw new HttpError(400, 'Link this risk register to an asset register first (Settings tab)');
    const b = await body();
    const t = makeT(ctx.lang(req, auth));
    const chosen = view.assets.filter((a) => (b.asset_ids ?? []).includes(a.id));
    if (!chosen.length) throw new HttpError(400, 'Choose at least one asset');
    const threats = [
      ...THREATS.filter((x) => (b.threats ?? []).includes(x.id)).map((x) => ({ label: t(x.label), criteria: x.criteria, types: x.types })),
      ...(b.custom_threats ?? []).map((x) => String(x ?? '').trim().slice(0, 200)).filter(Boolean).map((label) => ({ label, criteria: null, types: null })),
    ];
    if (!threats.length) throw new HttpError(400, 'Choose at least one threat');
    const groups = b.mode === 'threat' ? [chosen] : chosen.map((a) => [a]);
    // One risk per asset and threat: by default, each asset only meets the catalog threats that fit its type
    // (assets of a type of your own, and your own threats, meet all of them).
    const catalogTypes = new Set(THREATS.flatMap((x) => x.types));
    const fits = (group, th) => b.mode === 'threat' || b.relevant_only === false || !th.types || !catalogTypes.has(group[0].type) || th.types.includes(group[0].type);
    if (groups.reduce((n, g) => n + threats.filter((th) => fits(g, th)).length, 0) > 500) throw new HttpError(400, 'That would create more than 500 risks. Choose fewer assets or threats.');
    const method = reg.methodology;
    // Which fields to fill: the register's copy of the methodology, completed from the built-ins for registers
    // created before fields were marked.
    const fillOf = builtinFill();
    const fillMethod = { ...method, components: { ...method.components, fields: method.components.fields.map((f) => ({ ...f, fill: f.fill ?? fillOf[f.id] })) } };
    const phases = method.components.process.phases;
    const stage = (phases.find((p) => /ident|risk-id|scenario|threat|analy/i.test(p.id)) ?? phases[1] ?? phases[0])?.id ?? '';
    const typeLabel = (id) => t(view.config.types.find((x) => x.id === id)?.label ?? id);
    const existing = store.listRisks(reg.id);
    const key = (title, ids) => `${title.toLowerCase()}|${[...ids].sort().join(',')}`;
    const seen = new Set(existing.map((r) => key(r.title, r.asset_ids)));
    const created = [];
    let skipped = 0;
    store.tx(() => {
      for (const group of groups) {
        const names = group.map((a) => a.name).join(', ');
        for (const th of threats) {
          if (!fits(group, th)) continue;
          const title = t('{threat} – {assets}', { threat: th.label, assets: names }).slice(0, 300);
          const ids = group.map((a) => a.id);
          if (seen.has(key(title, ids))) {
            skipped++;
            continue;
          }
          seen.add(key(title, ids));
          const data = fieldFill(fillMethod, { assets: group, all: view.assets, supports: view.supports, threat: th.label, typeLabel });
          const inherent = b.prefill === false ? {} : suggestImpact(method, group.map((a) => a.effective), view.config, th.criteria);
          const owner = group.length === 1 && group[0].owner_id ? group[0].owner_id : null;
          const risk = cleanRisk(store, { title, data, inherent, stage, owner_id: owner, asset_ids: ids }, null, reg);
          created.push(store.saveRisk(scoreRisk(method, risk), auth.user.id));
        }
      }
    });
    if (created.length) publishRegister(reg.id, 'risk', { action: 'created', by: auth.user.display_name, byId: auth.user.id });
    return { created: created.length, skipped, risks: created.map((r) => r.id) };
  });

  // ----- risk library: new draft risks from library scenarios -----
  router.post('/api/registers/:id/from-library', async ({ req, params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'contributor');
    const b = await body();
    const t = makeT(ctx.lang(req, auth));
    const ids = [...new Set((b.scenario_ids ?? []).map(String))];
    const chosen = ids.map((id) => scenarioById.get(id)).filter(Boolean);
    if (chosen.length > 300) throw new HttpError(400, 'Choose at most 300 scenarios at a time');
    const custom = (b.custom ?? []).map((x) => ({ title: String(x?.title ?? '').trim().slice(0, 300), category: String(x?.category ?? ''), data: x?.data && typeof x.data === 'object' ? x.data : {} })).filter((x) => x.title).slice(0, 100);
    if (!chosen.length && !custom.length) throw new HttpError(400, 'Choose at least one scenario');
    const method = reg.methodology;
    const phases = method.components.process.phases;
    const stage = (phases.find((p) => /ident|risk-id|scenario|threat|analy|^risks$/i.test(p.id)) ?? phases[1] ?? phases[0])?.id ?? '';
    const existing = store.listRisks(reg.id);
    const created = [];
    const sees = ctx.visibility.seer(auth.user);
    let skipped = 0;
    store.tx(() => {
      const make = (draft) => {
        if (existing.some((r) => (draft.meta?.scenario && r.meta?.scenario === draft.meta.scenario) || similar(r.title, draft.title))) return skipped++;
        const risk = cleanRisk(store, { ...draft, stage, owner_id: b.owner_id || null }, null, reg, { sees });
        const saved = store.saveRisk(scoreRisk(method, risk), auth.user.id);
        existing.push(saved);
        created.push(saved);
      };
      for (const s of chosen) make(riskFromScenario(method, s, { t, ratings: b.ratings !== false }));
      for (const c of custom) make({ title: c.title, data: c.data, inherent: {}, meta: { category: c.category } });
    });
    if (created.length) publishRegister(reg.id, 'risk', { action: 'created', by: auth.user.display_name, byId: auth.user.id });
    return { created: created.length, skipped, risks: created.map((r) => r.id) };
  });

  // ----- comments (on a risk, or on the register when riskId is omitted) -----
  router.get('/api/registers/:id/comments', ({ params, auth, url }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer', 'any');
    return store.listComments(reg.id, url.searchParams.get('riskId'));
  });

  router.post('/api/registers/:id/comments', async ({ params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer', 'any');
    const b = await body();
    const text = String(b.body ?? '').trim();
    if (!text) throw new HttpError(400, 'Write a comment first');
    if (text.length > 10000) throw new HttpError(400, 'Comments are limited to 10,000 characters');
    let risk = null;
    if (b.riskId) {
      risk = store.getRisk(b.riskId);
      if (!risk || risk.register_id !== reg.id) throw new HttpError(404, 'Risk not found');
    }
    const c = store.addComment({ id: crypto.randomUUID(), registerId: reg.id, riskId: risk?.id, userId: auth.user.id, body: text });
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'comment', entityId: risk?.id ?? reg.id, action: 'comment', summary: risk ? `${risk.ref} ${risk.title}` : reg.name });
    const link = risk ? `#/registers/${reg.id}/risks/${risk.id}?tab=discussion` : reg.kind === 'asset' ? `#/assets/${reg.id}?view=discussion` : `#/registers/${reg.id}?view=discussion`;
    const allowed = new Set(store.registerUserIds(reg.id));
    const mentioned = mentionedUserIds(text).filter((id) => allowed.has(id));
    notifier.send(mentioned, { type: 'mention', title: risk ? L('{name} mentioned you on {ref} "{title}"', { name: auth.user.display_name, ref: risk.ref, title: risk.title }) : L('{name} mentioned you on "{register}"', { name: auth.user.display_name, register: reg.name }), link, actorId: auth.user.id });
    if (risk) {
      const followers = [risk.owner_id, risk.treatment?.owner_id, risk.created_by, ...store.listComments(reg.id, risk.id).map((x) => x.user_id)].filter((id) => id && allowed.has(id) && !mentioned.includes(id));
      notifier.send(followers, { type: 'comment', title: L('{name} commented on {ref} "{title}"', { name: auth.user.display_name, ref: risk.ref, title: risk.title }), link, actorId: auth.user.id });
    }
    publishRegister(reg.id, 'comment', { riskId: risk?.id ?? null, by: auth.user.display_name, byId: auth.user.id });
    return c;
  });

  // Edits and deletions of comments are part of the history too, with whose comment it was.
  const auditComment = (auth, c, action) => {
    const risk = c.risk_id ? store.getRisk(c.risk_id) : null;
    const author = c.user_id === auth.user.id ? '' : ` (${store.getUser(c.user_id)?.display_name ?? '?'})`;
    store.audit({ userId: auth.user.id, registerId: c.register_id, entity: 'comment', entityId: c.risk_id ?? c.register_id, action, summary: `${risk ? `${risk.ref} ${risk.title}` : store.getRegister(c.register_id)?.name ?? ''}${author}` });
  };

  router.put('/api/comments/:id', async ({ params, auth, body }) => {
    const c = store.getComment(params.id);
    if (!c) throw new HttpError(404, 'Comment not found');
    ctx.registerAccess(auth, c.register_id, 'viewer', 'any');
    if (c.user_id !== auth.user.id) throw new HttpError(403, 'You can only edit your own comments');
    const text = String((await body()).body ?? '').trim();
    if (!text) throw new HttpError(400, 'A comment cannot be empty');
    store.editComment(c.id, text.slice(0, 10000));
    auditComment(auth, c, 'comment-edited');
    publishRegister(c.register_id, 'comment', { riskId: c.risk_id, by: auth.user.display_name, byId: auth.user.id });
    return { ok: true };
  });

  router.del('/api/comments/:id', ({ params, auth }) => {
    const c = store.getComment(params.id);
    if (!c) throw new HttpError(404, 'Comment not found');
    const { role } = ctx.registerAccess(auth, c.register_id, 'viewer', 'any');
    if (c.user_id !== auth.user.id && !iam.atLeast(role, 'owner')) throw new HttpError(403, 'You can only delete your own comments');
    store.deleteComment(c.id);
    auditComment(auth, c, 'comment-deleted');
    publishRegister(c.register_id, 'comment', { riskId: c.risk_id, by: auth.user.display_name, byId: auth.user.id });
    return { ok: true };
  });
}
