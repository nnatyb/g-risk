// Shared server logic used by several route modules: scoring, input cleaning, permissions, notifications.
import { followLinks } from '../core/links.js';
import { localize, makeT, L, LANGS } from '../core/i18n.js';
import crypto from 'node:crypto';
import { assess } from '../core/engine.js';
import { HttpError } from './http.js';
import { aboveAppetite, rankOf } from '../core/acceptance.js';
import { currentResult } from '../core/stats.js';
import { normalizeAssetConfig, effectiveValuations, criticality, ASSET_STATUSES } from '../core/assets.js';
import { cleanTech } from './vulnservice.js';
import { CATEGORIES, RISK_SOURCES, CONTROL_TYPES, STRATEGIES, controlById as CONTROL_IDS, scenarioById as SCENARIO_IDS } from '../core/kb/index.js';

const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));
const SOURCE_IDS = new Set(RISK_SOURCES.map((c) => c.id));
const CONTROL_TYPE_IDS = new Set(Object.keys(CONTROL_TYPES));
const STRATEGY_IDS = new Set(Object.keys(STRATEGIES));

export const STATUSES = ['open', 'in treatment', 'monitoring', 'accepted', 'closed'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function hasInputs(obj) {
  return Object.values(obj ?? {}).some((v) => v !== null && v !== '' && (typeof v !== 'object' || Object.values(v).some((x) => x !== null && x !== '')));
}

export function scoreRisk(method, risk) {
  risk.inherent_result = hasInputs(risk.inherent) ? assess(method, risk.inherent, { seed: risk.id }) : null;
  risk.residual_result = hasInputs(risk.residual) ? assess(method, risk.residual, { seed: risk.id }) : null;
  return risk;
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * The rule on accepting above appetite, applied whenever a risk is saved: it needs a valid approval, and the
 * approval no longer holds once the level is higher than what was approved. Changes `risk.status` when needed and
 * returns the acceptance to store, or null when it stays as it is. `existing` is the risk before, or null.
 */
export function settleAcceptance(method, risk, existing) {
  const res = currentResult(risk);
  const above = aboveAppetite(method, res);
  const before = existing?.acceptance ?? {};
  let ended = null;
  if (['requested', 'approved'].includes(before.state)) {
    const reason = !res || rankOf(method, res) > before.level.rank ? 'level' : before.until < today() ? 'expired' : null;
    if (reason) ended = { ...before, state: 'ended', ended_reason: reason, ended_at: new Date().toISOString() };
  }
  if (risk.status === 'accepted') {
    const was = existing?.status === 'accepted';
    if (!was && !res) throw new HttpError(400, 'Rate the risk before marking it as accepted');
    const approved = before.state === 'approved' && !ended;
    if (above && !approved) {
      if (!was) throw new HttpError(400, 'This risk is above your risk appetite: it can only be marked as accepted once someone has approved it. Ask for the approval in the Treatment section.');
      // Accepted before and now higher, or no longer approved. One accepted before this rule existed is only reported.
      if (ended || !aboveAppetite(method, currentResult(existing))) risk.status = 'open';
    }
  }
  return ended;
}

/** Scores and saves a risk, with the rule on acceptance. Returns { saved, ended }: the risk, and an approval that ended. */
export function commitRisk(store, reg, risk, existing, userId) {
  scoreRisk(reg.methodology, risk);
  const ended = settleAcceptance(reg.methodology, risk, existing);
  const saved = store.saveRisk(risk, userId);
  if (!ended) return { saved, ended: null };
  store.saveAcceptance(saved.id, ended);
  store.audit({ userId, registerId: reg.id, entity: 'risk', entityId: saved.id, action: 'accept-end', summary: `${saved.ref} ${saved.title}: ${ended.ended_reason}` });
  return { saved: store.getRisk(saved.id), ended };
}

/** People who may approve in a register: its owners, its approvers and the administrators. */
export function approversOf(store, iam, registerId) {
  return store.registerUserIds(registerId).map((id) => store.getUser(id)).filter((u) => u && iam.canApprove(u, registerId)).map((u) => ({ id: u.id, name: u.display_name }));
}

// Keep only numbers / {dimension: number} / {min, likely, max} for known factors.
function cleanInputs(method, input) {
  const out = {};
  for (const f of method.components.factors) {
    const v = input?.[f.id];
    if (v === undefined || v === null || v === '') continue;
    if (f.scale.type === 'range') {
      const r = {};
      for (const k of ['min', 'likely', 'max']) if (v[k] !== undefined && v[k] !== '' && Number.isFinite(Number(v[k]))) r[k] = Number(v[k]);
      if (Object.keys(r).length) out[f.id] = r;
    } else if (f.dimensions?.length) {
      const r = {};
      for (const d of f.dimensions) if (v?.[d.id] !== undefined && v[d.id] !== '' && Number.isFinite(Number(v[d.id]))) r[d.id] = Number(v[d.id]);
      if (Object.keys(r).length) out[f.id] = r;
    } else if (Number.isFinite(Number(v))) out[f.id] = Number(v);
  }
  return out;
}

// People who may be named on a risk or an asset: those with access to the register, those the editor sees, and
// those already named there. Anybody else is unknown, so that nobody learns a name by trying an identifier.
function nameable(store, registerId, existing, sees) {
  if (!sees) return (id) => Boolean(store.getUser(id));
  const named = new Set([existing?.owner_id, existing?.treatment?.owner_id, ...(existing?.treatment?.actions ?? []).map((a) => a.owner_id)]);
  let members = null;
  return (id) => Boolean(store.getUser(id)) && (named.has(id) || (members ??= new Set(store.registerUserIds(registerId))).has(id) || sees(id));
}

/**
 * `sees(id)`: whether the person editing may know about that account; left out when the server itself writes.
 * `actor`: who is editing, to remember who marked an action as done.
 */
export function cleanRisk(store, body, existing, register, { sees, actor = null } = {}) {
  const known = nameable(store, register.id, existing, sees);
  const method = register.methodology;
  const title = String(body.title ?? existing?.title ?? '').trim();
  if (!title) throw new HttpError(400, 'A risk title is required');
  const fieldIds = new Set(method.components.fields.map((f) => f.id));
  const data = {};
  for (const [k, v] of Object.entries(body.data ?? existing?.data ?? {})) if (fieldIds.has(k)) data[k] = String(v ?? '').slice(0, 20000);
  followLinks(method, data);
  const t = body.treatment ?? existing?.treatment ?? {};
  const userName = (id) => (id ? store.getUser(id)?.display_name ?? null : null);
  const ownerId = body.owner_id !== undefined ? body.owner_id || null : existing?.owner_id ?? null;
  if (ownerId && !known(ownerId)) throw new HttpError(400, 'Unknown risk owner');
  const tOwnerId = t.owner_id || null;
  if (tOwnerId && !known(tOwnerId)) throw new HttpError(400, 'Unknown action owner');
  const reviewDate = body.review_date !== undefined ? body.review_date : existing?.review_date ?? '';
  // Assets the risk affects: only assets of the register's asset register; unchanged when not sent.
  let assetIds;
  if (Array.isArray(body.asset_ids)) {
    const allowed = register.asset_register_id ? new Set(store.listAssets(register.asset_register_id).map((a) => a.id)) : new Set();
    assetIds = [...new Set(body.asset_ids.map(String))];
    if (assetIds.some((id) => !allowed.has(id))) throw new HttpError(400, 'Choose assets from the asset register linked to this risk register');
  }
  return {
    id: existing?.id ?? crypto.randomUUID(),
    register_id: register.id,
    ref: existing?.ref,
    title: title.slice(0, 300),
    status: STATUSES.includes(body.status) ? body.status : existing?.status ?? 'open',
    owner_id: ownerId,
    owner: userName(ownerId) ?? String(body.owner ?? existing?.owner ?? '').slice(0, 200),
    stage: String(body.stage ?? existing?.stage ?? '').slice(0, 100),
    review_date: DATE_RE.test(reviewDate ?? '') ? reviewDate : '',
    asset_ids: assetIds,
    data,
    inherent: cleanInputs(method, body.inherent ?? existing?.inherent),
    residual: cleanInputs(method, body.residual ?? existing?.residual),
    treatment: {
      option: method.components.treatment.options.some((o) => o.id === t.option) ? t.option : '',
      plan: String(t.plan ?? '').slice(0, 20000),
      owner_id: tOwnerId,
      owner: userName(tOwnerId) ?? String(t.owner ?? '').slice(0, 200),
      due: DATE_RE.test(t.due ?? '') ? t.due : '',
      cost: String(t.cost ?? '').slice(0, 100),
      actions: cleanActions(store, t.actions, known, existing?.treatment?.actions ?? [], actor),
    },
    meta: cleanMeta(body.meta ?? existing?.meta),
  };
}

/** Texts of a risk in the other languages: { fr: { title, data: { field: text }, plan } }. */
export function cleanTranslations(method, input) {
  const out = {};
  const ids = method.components.fields.map((f) => f.id);
  for (const lang of Object.keys(LANGS)) {
    const x = input?.[lang];
    if (!x || typeof x !== 'object') continue;
    const y = {};
    if (String(x.title ?? '').trim()) y.title = String(x.title).trim().slice(0, 300);
    if (String(x.plan ?? '').trim()) y.plan = String(x.plan).slice(0, 20000);
    const data = {};
    for (const id of ids) if (String(x.data?.[id] ?? '').trim()) data[id] = String(x.data[id]).slice(0, 20000);
    if (Object.keys(data).length) y.data = data;
    if (Object.keys(y).length) out[lang] = y;
  }
  return out;
}

/** A risk with the texts written in another language, where there are some. */
export function inLanguage(r, lang) {
  const x = lang && r.translations?.[lang];
  if (!x) return r;
  return { ...r, title: x.title || r.title, data: { ...r.data, ...x.data }, ...(x.plan ? { treatment: { ...r.treatment, plan: x.plan } } : {}) };
}

export const ACTION_STATUSES = ['planned', 'in progress', 'done', 'cancelled'];

// Treatment actions: the controls chosen to treat the risk, each with an owner, a due date, a cost and a status.
// Who finished an action and who checked it are never taken from what was sent: only `before` can carry them.
function cleanActions(store, list, known, before, actor) {
  if (!Array.isArray(list)) return [];
  if (list.length > 100) throw new HttpError(400, 'A risk can have at most 100 treatment actions');
  return list
    .map((a) => {
      const ownerId = a?.owner_id || null;
      if (ownerId && !known(ownerId)) throw new HttpError(400, 'Unknown action owner');
      const status = ACTION_STATUSES.includes(a?.status) ? a.status : 'planned';
      const was = before.find((x) => x.id === a?.id);
      const same = was?.status === status;
      const done = status !== 'done' ? {} : same ? { done_by: was.done_by ?? null, done_name: was.done_name ?? '', done_at: was.done_at ?? '' } : { done_by: actor?.id ?? null, done_name: actor?.display_name ?? '', done_at: new Date().toISOString() };
      const cost = a?.cost === '' || a?.cost === null || a?.cost === undefined ? NaN : Number(a.cost);
      return {
        id: /^[\w-]{1,40}$/.test(a?.id ?? '') ? a.id : crypto.randomUUID().slice(0, 8),
        control: CONTROL_IDS.has(a?.control) ? a.control : '',
        title: String(a?.title ?? '').trim().slice(0, 300),
        type: CONTROL_TYPE_IDS.has(a?.type) ? a.type : '',
        strategy: STRATEGY_IDS.has(a?.strategy) ? a.strategy : '',
        owner_id: ownerId,
        owner: ownerId ? store.getUser(ownerId)?.display_name ?? '' : '',
        due: DATE_RE.test(a?.due ?? '') ? a.due : '',
        status,
        note: String(a?.note ?? '').slice(0, 2000),
        ...(cost >= 0 && cost <= 1e13 ? { cost } : {}),
        ...done,
        ...(same && was.check ? { check: was.check } : {}),
      };
    })
    .filter((a) => a.title);
}

// Category, library scenario and risk source of a risk.
function cleanMeta(m) {
  const out = {};
  if (CATEGORY_IDS.has(m?.category)) out.category = m.category;
  if (SCENARIO_IDS.has(m?.scenario)) out.scenario = m.scenario;
  if (SOURCE_IDS.has(m?.source)) out.source = m.source;
  return out;
}

export class Notifier {
  // lang(): the organization's default language, for people who have not chosen one.
  // mailer: optional; when the organization set up a mail server, notifications also go out by email.
  constructor(store, events, lang, mailer = null) {
    this.store = store;
    this.events = events;
    this.lang = lang;
    this.mailer = mailer;
  }
  send(userIds, { type, title, link, actorId }) {
    const unique = [...new Set(userIds)].filter((u) => u && u !== actorId);
    for (const userId of unique) {
      this.store.notify({ userId, type, title, link, actorId });
      const user = this.store.getUser(userId);
      const lang = user?.lang || this.lang?.() || 'en';
      const text = localize(lang, title);
      this.events.publish('notification', { unread: this.store.unreadCount(userId), title: text }, [userId]);
      if (this.mailer?.enabled && user?.email && user.notify_email !== 0 && !user.disabled) {
        const t = makeT(lang);
        const { text: body, html } = this.mailer.compose({ title: text, link, lang, t });
        this.mailer.enqueue({ to: user.email, subject: text.length > 150 ? `${text.slice(0, 149)}…` : text, text: body, html });
      }
    }
  }
}

// "@[Jane Doe](user-id)" tokens inserted by the mention picker.
export function mentionedUserIds(text) {
  return [...String(text).matchAll(/@\[[^\]]{1,120}\]\(([0-9a-f-]{36})\)/g)].map((m) => m[1]);
}

// ---------- assets ----------
/**
 * An asset register's assets with their computed values: own criticality, and the effective valuation and
 * criticality inherited from the assets that rely on them.
 */
export function assetRegisterView(store, assetRegisterId) {
  const reg = store.getRegister(assetRegisterId);
  if (!reg || reg.kind !== 'asset') return null;
  const config = normalizeAssetConfig(reg.config);
  const assets = store.listAssets(reg.id);
  const supports = store.listSupports(reg.id);
  const eff = effectiveValuations(assets, supports, config);
  const supportedBy = new Map();
  for (const x of supports) (supportedBy.get(x.asset_id) ?? supportedBy.set(x.asset_id, []).get(x.asset_id)).push(x.supported_by);
  return {
    reg,
    config,
    supports,
    assets: assets.map((a) => {
      const e = eff.get(a.id);
      return {
        ...a,
        supported_by: supportedBy.get(a.id) ?? [],
        criticality: criticality(a.valuation, config),
        effective: e.valuation,
        inherited: e.inheritedFrom,
        effective_criticality: criticality(e.valuation, config),
      };
    }),
  };
}

const str = (v, n) => String(v ?? '').trim().slice(0, n);
/** An asset as it will be stored, from what was sent (`b`) and the stored one when it changes (`existing`). */
export function cleanAsset(store, b, existing, reg, config, { sees } = {}) {
  const name = str(b.name ?? existing?.name, 200);
  if (!name) throw new HttpError(400, 'An asset name is required');
  const ref = str(b.ref ?? existing?.ref ?? '', 40);
  if (ref) {
    const clash = store.db.prepare('SELECT id FROM assets WHERE register_id = ? AND lower(ref) = lower(?) AND id != ?').get(reg.id, ref, existing?.id ?? '');
    if (clash) throw new HttpError(400, L('Another asset already has the reference {ref}', { ref }));
  }
  const typeIn = b.type ?? existing?.type ?? '';
  const type = config.types.some((x) => x.id === typeIn) ? typeIn : '';
  const typeCategory = config.types.find((x) => x.id === type)?.category;
  const category = ['primary', 'supporting'].includes(b.category) ? b.category : existing?.category ?? typeCategory ?? 'supporting';
  const max = config.scale.length;
  const valIn = b.valuation ?? existing?.valuation ?? {};
  const valuation = {};
  for (const c of config.criteria) {
    const v = Math.round(Number(valIn[c.id]));
    if (Number.isFinite(v) && v > 0) valuation[c.id] = Math.min(max, v);
  }
  const dataIn = b.data ?? existing?.data ?? {};
  const data = {};
  for (const f of config.fields) if (dataIn[f.id] !== undefined && dataIn[f.id] !== '') data[f.id] = str(dataIn[f.id], 2000);
  const ownerId = b.owner_id !== undefined ? b.owner_id || null : existing?.owner_id ?? null;
  const owner = ownerId ? store.getUser(ownerId) : null;
  if (ownerId && !nameable(store, reg.id, existing, sees)(ownerId)) throw new HttpError(400, 'Unknown asset owner');
  let supportedBy;
  if (Array.isArray(b.supported_by)) {
    const ids = new Set(store.listAssets(reg.id).map((a) => a.id));
    supportedBy = [...new Set(b.supported_by.map(String))].filter((id) => ids.has(id) && id !== existing?.id);
  }
  return {
    id: existing?.id ?? crypto.randomUUID(),
    register_id: reg.id,
    ref,
    name,
    type,
    category,
    description: str(b.description ?? existing?.description, 10000),
    owner_id: ownerId,
    owner: owner?.display_name ?? str(b.owner ?? existing?.owner, 200),
    custodian: str(b.custodian ?? existing?.custodian, 200),
    location: str(b.location ?? existing?.location, 200),
    classification: str(b.classification ?? existing?.classification, 60),
    status: Object.hasOwn(ASSET_STATUSES, b.status) ? b.status : existing?.status ?? 'active',
    tags: str(b.tags ?? existing?.tags, 300),
    valuation,
    data,
    tech: cleanTech(b.tech, existing?.tech),
    supported_by: supportedBy,
  };
}

// The few asset properties a risk register shows.
export const assetSummary = (a) => ({ id: a.id, ref: a.ref, name: a.name, type: a.type, category: a.category, status: a.status, criticality: a.criticality, effective_criticality: a.effective_criticality, effective: a.effective });
