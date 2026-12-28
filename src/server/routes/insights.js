// The shared analysis map of a risk, quick updates of treatment actions, and the dashboard: one portfolio
// request for all its widgets, personal and organization layouts, and daily counts for the trend.
import crypto from 'node:crypto';
import { indicatorState } from '../../core/indicators.js';
import { registerCompliance } from './compliance.js';
import { HttpError } from '../http.js';
import { L } from '../../core/i18n.js';
import { cleanRisk, inLanguage, commitRisk, assetRegisterView, assetSummary, ACTION_STATUSES } from '../services.js';
import { normalizeAnalysis, validKey, STAGES } from '../../core/kb/analysis.js';
import { cleanLayout, dailyCounts, DEFAULT_LAYOUT } from '../../core/portfolio.js';
import { DEFAULT_COMPARISON } from '../../core/money.js';
import { isOpenFinding } from '../../core/questionnaire.js';
import { cleanDone, lessonById } from '../../core/learn.js';
import { recentIncidents } from '../../core/supplierlife.js';
import { publicRun } from '../assetsync.js';

const MAX_NODES = 600;

export function insightRoutes(router, ctx) {
  const { store, iam, events, notifier } = ctx;
  const publish = (registerId, type, data) => events.publish(type, { registerId, ...data }, store.registerUserIds(registerId));
  const load = (auth, id, needed = 'viewer') => {
    const risk = store.getRisk(id);
    if (!risk) throw new HttpError(404, 'Risk not found');
    const { reg, role } = ctx.registerAccess(auth, risk.register_id, needed);
    return { risk, reg, role, canEdit: iam.canEditRisk(auth.user, role, risk) };
  };

  // ----- analysis map -----
  router.get('/api/risks/:id/analysis', ({ params, auth }) => {
    const { risk, canEdit } = load(auth, params.id);
    return { analysis: normalizeAnalysis(risk.analysis), canEdit };
  });

  /**
   * Changes are sent as small operations and merged here, so several people can work on the map at once:
   *   { op: 'set', keys, on }       select or clear items            (people who may edit the risk)
   *   { op: 'own', stage, label }   add an item; a proposal, not selected, when the person may not edit
   *   { op: 'remove', key }         remove an added item             (its author, or people who may edit)
   *   { op: 'vote', key }           "this applies to us", on or off  (everyone in the register)
   *   { op: 'remark', key, text }   why it applies, evidence         (people who may edit)
   *   { op: 'included', lines }     the selection was written into the risk
   */
  router.post('/api/risks/:id/analysis', async ({ params, auth, body }) => {
    const { risk, reg, role, canEdit } = load(auth, params.id);
    const b = await body();
    const ops = Array.isArray(b.ops) ? b.ops.slice(0, 50) : [];
    const an = normalizeAnalysis(risk.analysis);
    const me = auth.user.id;
    const at = new Date().toISOString();
    const needEdit = () => {
      if (!canEdit) throw new HttpError(403, 'You can vote and propose items, but only people who may edit this risk can change the selection');
    };
    const assetIds = reg.asset_register_id ? new Set(store.listAssets(reg.asset_register_id).map((a) => a.id)) : new Set();
    const checked = (key) => {
      if (!validKey(key) || (key.startsWith('own:') && !an.nodes[key]) || (key.startsWith('as:') && !assetIds.has(key.slice(3)))) throw new HttpError(400, 'Unknown item');
      return key;
    };
    const created = [];
    const notes = [];
    for (const o of ops) {
      if (o?.op === 'set') {
        needEdit();
        for (const key of (Array.isArray(o.keys) ? o.keys : []).slice(0, MAX_NODES)) {
          checked(key);
          const cur = an.nodes[key];
          if (o.on) an.nodes[key] = { ...(cur ?? {}), on: true, by: me, at };
          else if (cur?.label || cur?.remark) an.nodes[key] = { ...cur, on: false };
          else delete an.nodes[key];
        }
      } else if (o?.op === 'own') {
        if (!iam.atLeast(role, 'contributor')) throw new HttpError(403, 'Viewers can vote, but not add items');
        const label = String(o.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
        if (!STAGES.includes(o.stage) || !label) throw new HttpError(400, 'Write what you want to add');
        const key = `own:${o.stage}:${crypto.randomBytes(5).toString('hex')}`;
        an.nodes[key] = { on: canEdit, label, by: me, at };
        created.push(key);
        notes.push(label);
      } else if (o?.op === 'remove') {
        checked(o.key);
        if (!o.key.startsWith('own:')) throw new HttpError(400, 'Only added items can be removed');
        if (an.nodes[o.key].by !== me) needEdit();
        delete an.nodes[o.key];
        delete an.votes[o.key];
      } else if (o?.op === 'vote') {
        checked(o.key);
        const v = { ...(an.votes[o.key] ?? {}) };
        if (v[me]) delete v[me];
        else v[me] = 1;
        if (Object.keys(v).length) an.votes[o.key] = v;
        else delete an.votes[o.key];
      } else if (o?.op === 'remark') {
        needEdit();
        checked(o.key);
        const remark = String(o.text ?? '').trim().slice(0, 1000);
        const cur = { ...(an.nodes[o.key] ?? { on: false }) };
        if (remark) cur.remark = remark;
        else delete cur.remark;
        if (cur.on || cur.remark || cur.label) an.nodes[o.key] = cur;
        else delete an.nodes[o.key];
      } else if (o?.op === 'included') {
        needEdit();
        const lines = {};
        for (const [k, v] of Object.entries(o.lines ?? {}).slice(0, 30)) if (/^[\w-]{1,60}$/.test(k) && Array.isArray(v)) lines[k] = v.slice(0, 200).map((x) => String(x).slice(0, 400));
        an.included = { at, by: me, name: auth.user.display_name };
        an.lines = lines;
        notes.push('included');
      } else throw new HttpError(400, 'Unknown change');
    }
    if (Object.keys(an.nodes).length > MAX_NODES || Object.keys(an.votes).length > MAX_NODES) throw new HttpError(400, 'This analysis has too many items');
    store.saveAnalysis(risk.id, an);
    if (notes.length) store.audit({ userId: me, registerId: reg.id, entity: 'risk', entityId: risk.id, action: 'analysis', summary: `${risk.ref}: ${notes.join(', ')}`.slice(0, 300) });
    publish(reg.id, 'analysis', { riskId: risk.id, by: auth.user.display_name, byId: me, analysis: an });
    return { analysis: an, created, canEdit };
  });

  // Ask colleagues to look at the map; only people who can open the register.
  router.post('/api/risks/:id/invite', async ({ params, auth, body }) => {
    const { risk, reg } = load(auth, params.id, 'contributor');
    const b = await body();
    const allowed = new Set(store.registerUserIds(reg.id));
    const ids = (Array.isArray(b.user_ids) ? b.user_ids.map(String) : []).filter((id) => allowed.has(id) && id !== auth.user.id).slice(0, 50);
    if (!ids.length) throw new HttpError(400, 'Choose at least one person who has access to this register');
    notifier.send(ids, { type: 'invite', title: L('{name} asks for your input on the analysis of {ref} "{title}"', { name: auth.user.display_name, ref: risk.ref, title: risk.title }), link: `#/registers/${reg.id}/risks/${risk.id}?studio=map`, actorId: auth.user.id });
    return { sent: ids.length };
  });

  // ----- one treatment action, from the dashboard or a list -----
  router.put('/api/risks/:id/actions/:action', async ({ params, auth, body }) => {
    const { risk, reg, canEdit } = load(auth, params.id);
    const actions = risk.treatment?.actions ?? [];
    const a = actions.find((x) => x.id === params.action);
    if (!a) throw new HttpError(404, 'Action not found');
    if (!canEdit && a.owner_id !== auth.user.id) throw new HttpError(403, 'Only the owner of the action, or people who may edit the risk, can update it');
    const b = await body();
    if (!ACTION_STATUSES.includes(b.status)) throw new HttpError(400, 'Unknown status');
    const next = cleanRisk(store, { treatment: { ...risk.treatment, actions: actions.map((x) => (x.id === a.id ? { ...x, status: b.status } : x)) } }, risk, reg, { actor: auth.user });
    const { saved, ended } = commitRisk(store, reg, next, risk, auth.user.id);
    if (ended) ctx.acceptanceEnded(reg, saved, ended, auth.user.id);
    if (b.status === 'done' && risk.owner_id && risk.owner_id !== auth.user.id) {
      const left = saved.treatment.actions.filter((x) => !['done', 'cancelled'].includes(x.status)).length;
      notifier.send([risk.owner_id], { type: 'action', title: left ? L('{name} finished "{action}" on {ref}; {n} left', { name: auth.user.display_name, action: a.title, ref: risk.ref, n: left }) : L('{name} finished the last action on {ref}: confirm the residual risk', { name: auth.user.display_name, ref: risk.ref }), link: `#/registers/${reg.id}/risks/${risk.id}`, actorId: auth.user.id });
    }
    publish(reg.id, 'risk', { riskId: risk.id, action: 'updated', version: saved.version, by: auth.user.display_name, byId: auth.user.id });
    return { treatment: saved.treatment, version: saved.version };
  });

  // ----- dashboard -----
  const today = () => new Date().toISOString().slice(0, 10);
  const snapshot = (reg) => store.saveSnapshot(today(), reg.id, dailyCounts(reg.methodology, store.listRisks(reg.id)));
  // Keep one record a day for every register, even when nobody opens the dashboard.
  ctx.snapshotAll = () => {
    for (const r of store.listRegisters()) {
      try {
        snapshot(store.getRegister(r.id));
      } catch (e) {
        console.error(`  ! Daily figures of register ${r.id}: ${e.message}`);
      }
    }
  };

  // The last seven days by severity, and the latest events worth a look.
  const watchEvents = () => {
    const from = new Date(Date.now() - 7 * 86400_000).toISOString();
    const { total, items } = store.findEvents({ from, severity: 'warning' }, { limit: 30 });
    const { total: errors, items: failed } = store.findEvents({ from, severity: 'error' }, { limit: 30 });
    return { week: store.findEvents({ from }, { limit: 1 }).total, warnings: total, errors, items: [...items, ...failed].sort((a, b) => b.id - a.id).slice(0, 30).map(({ id, at, actor, user_id, entity, entity_id, action, severity, summary }) => ({ id, at, actor, user_id, entity, entity_id, action, severity, summary })) };
  };

  router.get('/api/portfolio', ({ req, auth }) => {
    const ids = iam.accessibleRegisterIds(auth.user);
    const lang = ctx.lang(req, auth);
    const all = store.listRegisters().filter((r) => !ids || ids.has(r.id));
    const registers = all.slice(0, 200).map((x) => {
      const reg = ctx.localizeRegister(store.getRegister(x.id), lang);
      const view = reg.asset_register_id ? assetRegisterView(store, reg.asset_register_id) : null;
      // The loss curve of quantitative results is only needed on the risk page.
      const slim = (res) => (res?.fair ? { ...res, fair: { currency: res.fair.currency, mean: res.fair.mean } } : res);
      const risks = store.listRisks(x.id).map((r) => ctx.localizeRisk({ ...inLanguage(r, lang), inherent_result: slim(r.inherent_result), residual_result: slim(r.residual_result) }, reg.methodology));
      return { id: reg.id, name: reg.name, config: reg.config, methodology: reg.methodology, risks, myRole: iam.registerRole(auth.user, x.id), assetRegister: view ? { id: view.reg.id, assets: view.assets.map(assetSummary) } : null };
    });
    for (const r of all) snapshot(store.getRegister(r.id));
    const allowed = new Set(all.map((r) => r.id));
    const assetViews = new Map();
    const visible = new Set(registers.flatMap((r) => r.risks.map((x) => x.id)));
    return {
      registers,
      comparison: { ...DEFAULT_COMPARISON, ...store.getSetting('comparison', {}) },
      hidden: Math.max(0, all.length - registers.length),
      newVulns: Object.fromEntries(Object.entries(store.newVulnCounts()).filter(([id]) => visible.has(id))),
      trend: store.listSnapshots(new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10)).filter((x) => allowed.has(x.register_id)),
      sources: store.listAssetSources().filter((s) => !ids || ids.has(s.register_id)).map((s) => ({ id: s.id, register_id: s.register_id, register_name: store.getRegister(s.register_id)?.name ?? '', kind: s.kind, name: s.name, enabled: s.enabled, ...ctx.sync.status(s), last: publicRun(ctx.sync.status(s).last, lang) })),
      suppliers: ctx.suppliers.list(auth.user, lang, { cache: assetViews }).filter((s) => s.status !== 'ended').map((s) => ({ id: s.id, ref: s.ref, name: s.name, status: s.status, tier: s.tier, owner: s.owner, exit_plan: s.exit_plan, review_date: s.review_date, gaps: s.gaps, approval: s.approval, findings: s.findings.filter(isOpenFinding).map(({ id, text, severity, due, status }) => ({ id, text, severity, due, status })), contracts: s.contracts.map(({ id, title, end, renewal, notice_days, country, data_country }) => ({ id, title, end, renewal, notice_days, country, data_country })), reassess: s.reassess, incidents: recentIncidents(s).map(({ id, title, severity, status, date }) => ({ id, title, severity, status, date })), parent: s.parent, country: s.country, subcontractors: s.subcontractors.map(({ name, service, country }) => ({ name, service, country })), risks: s.risks.map((r) => r.id), services: ctx.suppliers.failure({ ...s, risks: [] }, lang, assetViews).registers.flatMap((r) => r.assets.filter((a) => a.category === 'primary').map((a) => ({ id: a.id, name: a.name, top: a.top }))) })),
      indicators: registers.flatMap((r) => store.listIndicators(r.id, { values: 12 }).map((x) => ({ id: x.id, register_id: r.id, name: x.name, unit: x.unit, values: x.values.map((v) => v.value), ...indicatorState(x) }))),
      compliance: registers.flatMap((r) => {
        const reg = store.getRegister(r.id);
        return reg.config?.frameworks?.length ? registerCompliance(store, reg, store.listRisks(reg.id), lang).map((f) => ({ register_id: reg.id, framework: f.id, name: f.name, score: f.score, counts: f.counts, inScope: f.inScope })) : [];
      }),
      events: auth.user.role === 'admin' && !auth.api ? watchEvents() : null,
      activity: store.listAudit({ limit: 400 }).filter((a) => allowed.has(a.register_id) && a.user_id).slice(0, 60),
    };
  });

  router.get('/api/dashboard', ({ auth }) => {
    const own = store.getPref(auth.user.id, 'dashboard');
    const org = store.getSetting('dashboard', null);
    return { widgets: cleanLayout(own) ?? cleanLayout(org) ?? DEFAULT_LAYOUT, personal: Boolean(own), canPublish: iam.isGlobal(auth.user, 'admin', 'manager') };
  });
  router.put('/api/dashboard', async ({ auth, body }) => {
    const widgets = cleanLayout((await body()).widgets);
    if (!widgets) throw new HttpError(400, 'This dashboard could not be read');
    store.setPref(auth.user.id, 'dashboard', widgets);
    return { widgets, personal: true };
  });
  // Back to the organization's dashboard (or the built-in one).
  router.del('/api/dashboard', ({ auth }) => {
    store.setPref(auth.user.id, 'dashboard', null);
    return { widgets: cleanLayout(store.getSetting('dashboard', null)) ?? DEFAULT_LAYOUT, personal: false };
  });
  // The lessons a person has done.
  router.get('/api/learn', ({ auth }) => ({ done: cleanDone(store.getPref(auth.user.id, 'learn')) }));
  router.put('/api/learn', async ({ auth, body }) => {
    const { lesson, done } = await body();
    if (!lessonById(lesson)) throw new HttpError(400, 'Unknown lesson');
    const others = cleanDone(store.getPref(auth.user.id, 'learn')).filter((id) => id !== lesson);
    const list = cleanDone(done ? [...others, lesson] : others);
    store.setPref(auth.user.id, 'learn', list);
    return { done: list };
  });
  // Make a layout the starting dashboard of everyone who has not arranged their own.
  router.put('/api/dashboard/default', async ({ auth, body }) => {
    if (!iam.isGlobal(auth.user, 'admin', 'manager')) throw new HttpError(403, 'Only administrators and risk managers can do this');
    const widgets = cleanLayout((await body()).widgets);
    if (!widgets) throw new HttpError(400, 'This dashboard could not be read');
    store.setSetting('dashboard', widgets, auth.user.id);
    return { ok: true };
  });
}
