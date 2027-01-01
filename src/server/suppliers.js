// Third parties as a person sees them: who may open which supplier, its tier worked out from the assets that rely
// on it, the risks tied to it, and what stops when it fails.
//
// A supplier can serve several registers. Someone sees it when they answer for it, added it, or can open a register
// it is linked to; inside it, they only see the assets and risks of the registers shared with them.
import crypto from 'node:crypto';
import { HttpError } from './http.js';
import { assetRegisterView } from './services.js';
import { ACCESS, CLAUSES, CLAUSE_STATES, DATA, EXIT_PLANS, KINDS, QUESTIONS, RENEWALS, REPLACE, SUPPLIER_STATUSES, TIERS, byTier, effectiveTier, reached, supplierGaps, tierOf } from '../core/suppliers.js';
import { levelOf, portfolioRows } from '../core/portfolio.js';
import { currentResult, formatMoney } from '../core/stats.js';
import { exposureOf } from '../core/money.js';
import { makeT } from '../core/i18n.js';
import { approvalOf } from '../core/questionnaire.js';
import { reassessReasons, recentIncidents } from '../core/supplierlife.js';
import { assessmentBrief, EMPTY, KEPT } from './assessments.js';

const str = (v, n) => String(v ?? '').trim().slice(0, n);
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? '') && !Number.isNaN(Date.parse(v)) ? v : '');
const web = (v) => (/^https?:\/\/[^\s<>"]+$/i.test(str(v, 500)) ? str(v, 500) : '');
const pick = (v, map, def = '') => (Object.hasOwn(map, String(v)) ? String(v) : def);

/** A supplier as it will be stored. The tier people set and the reviews are changed by their own operations. */
export function cleanSupplier(b, existing = {}) {
  const v = (k) => b[k] ?? existing?.[k];
  const name = str(v('name'), 200);
  if (!name) throw new HttpError(400, 'A supplier name is required');
  return {
    id: existing?.id ?? crypto.randomUUID(),
    ref: existing?.ref,
    created_by: existing?.created_by,
    created_at: existing?.created_at,
    name,
    status: pick(v('status'), SUPPLIER_STATUSES, 'active'),
    kind: pick(v('kind'), KINDS, 'other'),
    description: str(v('description'), 5000),
    country: str(v('country'), 100),
    website: web(v('website')),
    contact: str(v('contact'), 200),
    contact_email: str(v('contact_email'), 200),
    lei: str(v('lei'), 40).toUpperCase(),
    parent: str(v('parent'), 200),
    ...Object.fromEntries(QUESTIONS.map(([f, , map]) => [f, pick(v(f), map)])),
    critical: v('critical') === true || v('critical') === 'true',
    critical_function: str(v('critical_function'), 500),
    exit_plan: pick(v('exit_plan'), EXIT_PLANS, 'none'),
    exit_note: str(v('exit_note'), 5000),
    alternative: str(v('alternative'), 300),
    notes: str(v('notes'), 10000),
    review_date: day(v('review_date')),
    ...Object.fromEntries(KEPT.map((k) => [k, existing?.[k] ?? EMPTY(k)])),
    ...(existing?.demo ? { demo: existing.demo } : {}), // goes away with the demo it came with
  };
}

export function cleanContract(b, existing = {}) {
  const v = (k) => b[k] ?? existing?.[k];
  const title = str(v('title'), 200);
  if (!title) throw new HttpError(400, 'A contract title is required');
  const start = day(v('start'));
  const end = day(v('end'));
  if (start && end && end < start) throw new HttpError(400, 'The contract cannot end before it starts');
  const renewal = pick(v('renewal'), RENEWALS, end ? 'manual' : 'open');
  if (renewal !== 'open' && !end) throw new HttpError(400, 'Enter the end date, or choose "No end date"');
  const number = (x, max) => (x === '' || x === null || x === undefined || !(Number(x) >= 0) ? null : Math.min(max, Number(x)));
  return {
    id: existing?.id ?? crypto.randomUUID(),
    supplier_id: existing?.supplier_id,
    created_at: existing?.created_at,
    title,
    number: str(v('number'), 100),
    start,
    end: renewal === 'open' ? '' : end,
    renewal,
    notice_days: Math.round(number(v('notice_days'), 1100) ?? 0),
    amount: number(v('amount'), 1e13),
    currency: /^[A-Z]{3}$/.test(str(v('currency'), 3).toUpperCase()) ? str(v('currency'), 3).toUpperCase() : '',
    service: str(v('service'), 500),
    country: str(v('country'), 100),
    data_country: str(v('data_country'), 100),
    law: str(v('law'), 100),
    link: web(v('link')),
    note: str(v('note'), 5000),
    clauses: Object.fromEntries(Object.keys(CLAUSES).map((k) => [k, pick(v('clauses')?.[k], CLAUSE_STATES, 'no')])),
  };
}

export class Suppliers {
  constructor(ctx) {
    this.ctx = ctx;
  }

  mayCreate(user) {
    return this.ctx.iam.isGlobal(user, 'admin', 'manager');
  }

  /** Suppliers a person sees, with tier, gaps, assets and risks; user null = everything, for the server itself. */
  list(user, lang, { only = null, cache = new Map() } = {}) {
    const { store, iam } = this.ctx;
    const t = makeT(lang);
    const ids = user ? iam.accessibleRegisterIds(user) : null;
    const everything = !user || this.ctx.visibility.all(user);
    const may = (registerId) => !ids || ids.has(registerId);
    const group = (list) => Map.groupBy(list, (x) => x.supplier_id);
    const assetLinks = group(store.supplierAssetLinks());
    const riskLinks = group(store.supplierRiskLinks());
    const contracts = group(store.listContracts());
    const assessments = group(store.listAssessments().map(assessmentBrief));
    const findings = group(store.listFindings());
    const exploited = group(store.supplierFlaws());
    const names = new Map(store.listUsers().map((u) => [u.id, u.display_name]));
    const view = (id) => this.#view(id, cache);
    const registers = new Map();
    const register = (id) => registers.get(id) ?? registers.set(id, this.ctx.localizeRegister(store.getRegister(id), lang)).get(id);

    const out = [];
    for (const s of only ? [store.getSupplier(only)].filter(Boolean) : store.listSuppliers()) {
      const linked = assetLinks.get(s.id) ?? [];
      const tied = riskLinks.get(s.id) ?? [];
      const toFix = findings.get(s.id) ?? [];
      // Whoever decides on suppliers has to see those waiting for a decision, before any register uses them.
      const mine = user && (s.owner_id === user.id || s.created_by === user.id || toFix.some((f) => f.owner_id === user.id) || (s.status === 'exiting' && s.exit_tasks?.some((x) => x.owner_id === user.id)) || (this.mayCreate(user) && (s.request || s.decisions?.length)));
      if (!everything && !mine && ![...linked, ...tied].some((x) => may(x.register_id))) continue;
      // The tier counts every register: hiding part of the reasons must not make a supplier look less critical.
      let reliance = null;
      const assets = [];
      for (const l of linked) {
        const v = view(l.register_id);
        const a = v.byId.get(l.asset_id);
        if (a.status === 'retired') continue;
        const max = v.config.scale.length;
        if (a.effective_criticality) reliance = Math.max(reliance ?? 0, a.effective_criticality / max);
        if (may(l.register_id)) assets.push({ id: a.id, ref: a.ref, name: a.name, register_id: l.register_id, register_name: v.reg.name, typeLabel: t(v.config.types.find((x) => x.id === a.type)?.label ?? ''), level: a.effective_criticality ? t(v.config.scale[a.effective_criticality - 1].label) : '' });
      }
      const risks = tied.filter((x) => may(x.register_id)).map((x) => this.#risk(x, register(x.register_id))).filter((r) => r.status !== 'closed');
      const calc = tierOf(s, reliance, t);
      const full = { ...s, tier_calculated: calc.tier, tier_reasons: calc.reasons, tier: effectiveTier(s, calc.tier), contracts: contracts.get(s.id) ?? [], assessments: assessments.get(s.id) ?? [], findings: toFix, decisions: s.decisions ?? [], documents: s.documents ?? [], reviews: s.reviews ?? [], incidents: s.incidents ?? [], subcontractors: s.subcontractors ?? [], levels: s.levels ?? [], exit_tests: s.exit_tests ?? [], exit_tasks: (s.exit_tasks ?? []).map((x) => ({ ...x, owner: names.get(x.owner_id) ?? '' })), exploited: (exploited.get(s.id) ?? []).filter((x) => may(x.register_id)).map(({ id, at }) => ({ id, at })), assets, risks, hidden: linked.some((x) => !may(x.register_id)) };
      full.reassess = reassessReasons(full, t);
      full.approval = approvalOf(full).state;
      out.push({ ...full, gaps: supplierGaps(full, t), canEdit: Boolean(user) && (user.role === 'admin' || user.role === 'manager' || s.owner_id === user.id), canDelete: Boolean(user) && this.mayCreate(user) });
    }
    return out.sort(byTier);
  }

  /** An asset register with its values; `cache` keeps it for the other suppliers of the same request. */
  #view(id, cache) {
    if (!cache.has(id)) {
      const v = assetRegisterView(this.ctx.store, id);
      cache.set(id, { ...v, byId: new Map(v.assets.map((a) => [a.id, a])) });
    }
    return cache.get(id);
  }

  #risk(link, reg) {
    const r = this.ctx.localizeRisk(this.ctx.store.getRisk(link.risk_id), reg.methodology);
    const res = currentResult(r);
    const level = levelOf(reg.methodology, res);
    return { id: r.id, ref: r.ref, title: r.title, status: r.status, register_id: reg.id, register_name: reg.name, direct: Boolean(link.direct), band: res?.band ?? null, above: Boolean(level?.above), pos: level?.pos ?? -1 };
  }

  get(user, id, lang) {
    const s = this.list(user, lang, { only: id })[0];
    if (!s) throw new HttpError(404, 'Supplier not found, or not shared with you');
    return s;
  }

  editable(user, id, lang) {
    const s = this.get(user, id, lang);
    if (!s.canEdit) throw new HttpError(403, 'Only administrators, risk managers and the person responsible for this supplier can change it');
    return s;
  }

  /** What stops when it fails. `s` comes from list() or get(), so it only holds what the person asking may see. */
  failure(s, lang, cache = new Map()) {
    const { store } = this.ctx;
    const t = makeT(lang);
    const registers = [...Map.groupBy(s.assets, (a) => a.register_id)].map(([id, list]) => {
      const v = this.#view(id, cache);
      const byId = new Map(v.assets.filter((a) => a.status !== 'retired').map((a) => [a.id, a]));
      const hit = reached(list.map((a) => a.id), v.supports.filter((x) => byId.has(x.asset_id) && byId.has(x.supported_by)));
      const top = v.config.scale.length;
      return {
        id,
        name: v.reg.name,
        assets: [...hit].map(([aid, h]) => {
          const a = byId.get(aid);
          return { id: a.id, ref: a.ref, name: a.name, category: a.category, typeLabel: t(v.config.types.find((x) => x.id === a.type)?.label ?? ''), level: a.effective_criticality ? t(v.config.scale[a.effective_criticality - 1].label) : '', value: a.effective_criticality / top, top: a.effective_criticality === top, ...h };
        }).sort((a, b) => a.depth - b.depth || b.value - a.value),
      };
    });
    const rows = [...Map.groupBy(s.risks, (r) => r.register_id)].flatMap(([id, list]) => {
      const reg = store.getRegister(id);
      return portfolioRows([{ ...reg, risks: list.map((r) => store.getRisk(r.id)) }]);
    });
    const x = exposureOf(rows, { ...this.ctx.comparison() });
    return { registers, risks: s.risks, loss: x.count && !Object.keys(x.left).length ? t('Expected yearly loss of these risks: {amount}', { amount: formatMoney(x.total, x.currency, t) }) : '' };
  }

  /** The suppliers tied to a risk register, for its report and its frozen versions: figures and names, no texts. */
  forRegister(reg) {
    const cache = new Map();
    return this.list(null, 'en', { cache })
      .map((s) => ({ ...s, risks: s.risks.filter((r) => r.register_id === reg.id), assets: s.assets.filter((a) => a.register_id === reg.asset_register_id) }))
      .filter((s) => s.status !== 'ended' && (s.risks.length || s.assets.length))
      .map((s) => {
        const v = s.assets.length ? this.failure({ ...s, risks: [] }, 'en', cache) : { registers: [] };
        return {
          id: s.id, ref: s.ref, name: s.name, status: s.status, kind: s.kind, country: s.country, tier: s.tier, tier_set: s.tier_set ? { tier: s.tier_set.tier } : null, owner: s.owner, owner_id: s.owner_id,
          exit_plan: s.exit_plan, alternative: s.alternative, review_date: s.review_date,
          request: s.request ? { closed: s.request.closed } : null,
          decisions: s.decisions.slice(0, 1).map(({ state, until, at, by, tier, conditions }) => ({ state, until, at, by, tier, conditions })),
          parent: s.parent, reviews: s.reviews.slice(0, 1).map(({ at, tier }) => ({ at, tier })), exploited: s.exploited,
          incidents: recentIncidents(s).map(({ id, title, kind, severity, status, date, told, end, at }) => ({ id, title, kind, severity, status, date, told, end, at })),
          subcontractors: s.subcontractors.map(({ id, name, service, country, key, data, at }) => ({ id, name, service, country, key, data, at })),
          levels: s.levels.map(({ id, name, unit, direction, target, values }) => ({ id, name, unit, direction, target, values: values.slice(-2) })),
          exit_date: s.exit_date, exit_tasks: s.exit_tasks.map(({ status, due }) => ({ status, due })), exit_tests: s.exit_tests.slice(0, 1).map(({ at, result }) => ({ at, result })),
          documents: s.documents.map(({ id, name, kind, until }) => ({ id, name, kind, until })),
          assessments: s.assessments.map(({ id, status, set, due, closed_at, tier, result }) => ({ id, status, set, due, closed_at, tier, result })),
          findings: s.findings.map(({ id, text, severity, status, due, owner, controls }) => ({ id, text, severity, status, due, owner, controls })),
          contracts: s.contracts.map(({ id, title, end, renewal, notice_days, clauses, country, data_country }) => ({ id, title, end, renewal, notice_days, clauses, country, data_country })),
          services: v.registers.flatMap((r) => r.assets.filter((a) => a.category === 'primary').map((a) => a.name)),
          risks: s.risks.map((r) => r.id),
        };
      });
  }

  /** People who see a supplier, to tell their open pages that it changed. */
  audience(id) {
    const { store } = this.ctx;
    const s = store.getSupplier(id);
    const regs = new Set([...store.supplierAssetLinks(), ...store.supplierRiskLinks()].filter((x) => x.supplier_id === id).map((x) => x.register_id));
    const asked = Boolean(s?.request || s?.decisions?.length);
    const always = store.listUsers().filter((u) => ['admin', 'auditor'].includes(u.role) || (asked && u.role === 'manager')).map((u) => u.id);
    return [...new Set([...always, s?.owner_id, s?.created_by, ...store.listFindings(id).map((f) => f.owner_id), ...(s?.status === 'exiting' ? s.exit_tasks ?? [] : []).map((x) => x.owner_id), ...[...regs].flatMap((r) => store.registerUserIds(r))].filter(Boolean))];
  }
}
