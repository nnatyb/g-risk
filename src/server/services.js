// Shared server logic used by several route modules: scoring, input cleaning, permissions, notifications.
import { localize, makeT } from '../core/i18n.js';
import crypto from 'node:crypto';
import { assess } from '../core/engine.js';
import { HttpError } from './http.js';
import { normalizeAssetConfig, effectiveValuations, criticality } from '../core/assets.js';
import { CATEGORIES, RISK_SOURCES, CONTROL_TYPES, STRATEGIES, CONTROLS, SCENARIOS } from '../core/kb/index.js';

const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));
const SOURCE_IDS = new Set(RISK_SOURCES.map((c) => c.id));
const CONTROL_IDS = new Set(CONTROLS.map((c) => c.id));
const SCENARIO_IDS = new Set(SCENARIOS.map((c) => c.id));
const CONTROL_TYPE_IDS = new Set(Object.keys(CONTROL_TYPES));
const STRATEGY_IDS = new Set(Object.keys(STRATEGIES));

export const STATUSES = ['open', 'in treatment', 'monitoring', 'accepted', 'closed'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function hasInputs(obj) {
  return Object.values(obj ?? {}).some((v) => v !== null && v !== '' && (typeof v !== 'object' || Object.values(v).some((x) => x !== null && x !== '')));
}

export function scoreRisk(method, risk) {
  risk.inherent_result = hasInputs(risk.inherent) ? assess(method, risk.inherent, { seed: `${risk.id}:inherent` }) : null;
  risk.residual_result = hasInputs(risk.residual) ? assess(method, risk.residual, { seed: `${risk.id}:residual` }) : null;
  return risk;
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

export function cleanRisk(store, body, existing, register) {
  const method = register.methodology;
  const title = String(body.title ?? existing?.title ?? '').trim();
  if (!title) throw new HttpError(400, 'A risk title is required');
  const fieldIds = new Set(method.components.fields.map((f) => f.id));
  const data = {};
  for (const [k, v] of Object.entries(body.data ?? existing?.data ?? {})) if (fieldIds.has(k)) data[k] = String(v ?? '').slice(0, 20000);
  const t = body.treatment ?? existing?.treatment ?? {};
  const userName = (id) => (id ? store.getUser(id)?.display_name ?? null : null);
  const ownerId = body.owner_id !== undefined ? body.owner_id || null : existing?.owner_id ?? null;
  if (ownerId && !store.getUser(ownerId)) throw new HttpError(400, 'Unknown risk owner');
  const tOwnerId = t.owner_id || null;
  if (tOwnerId && !store.getUser(tOwnerId)) throw new HttpError(400, 'Unknown action owner');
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
      actions: cleanActions(store, t.actions),
    },
    meta: cleanMeta(body.meta ?? existing?.meta),
  };
}

export const ACTION_STATUSES = ['planned', 'in progress', 'done', 'cancelled'];

// Treatment actions: the controls chosen to treat the risk, each with an owner, a due date and a status.
function cleanActions(store, list) {
  if (!Array.isArray(list)) return [];
  if (list.length > 100) throw new HttpError(400, 'A risk can have at most 100 treatment actions');
  return list
    .map((a) => {
      const ownerId = a?.owner_id || null;
      if (ownerId && !store.getUser(ownerId)) throw new HttpError(400, 'Unknown action owner');
      return {
        id: /^[\w-]{1,40}$/.test(a?.id ?? '') ? a.id : crypto.randomUUID().slice(0, 8),
        control: CONTROL_IDS.has(a?.control) ? a.control : '',
        title: String(a?.title ?? '').trim().slice(0, 300),
        type: CONTROL_TYPE_IDS.has(a?.type) ? a.type : '',
        strategy: STRATEGY_IDS.has(a?.strategy) ? a.strategy : '',
        owner_id: ownerId,
        owner: ownerId ? store.getUser(ownerId)?.display_name ?? '' : '',
        due: DATE_RE.test(a?.due ?? '') ? a.due : '',
        status: ACTION_STATUSES.includes(a?.status) ? a.status : 'planned',
        note: String(a?.note ?? '').slice(0, 2000),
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
  return {
    reg,
    config,
    supports,
    assets: assets.map((a) => {
      const e = eff.get(a.id);
      return {
        ...a,
        supported_by: supports.filter((s) => s.asset_id === a.id).map((s) => s.supported_by),
        criticality: criticality(a.valuation, config),
        effective: e.valuation,
        inherited: e.inheritedFrom,
        effective_criticality: criticality(e.valuation, config),
      };
    }),
  };
}

// The few asset properties a risk register shows.
export const assetSummary = (a) => ({ id: a.id, ref: a.ref, name: a.name, type: a.type, category: a.category, status: a.status, criticality: a.criticality, effective_criticality: a.effective_criticality, effective: a.effective });
