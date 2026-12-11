// Shared server logic used by several route modules: scoring, input cleaning, permissions, notifications.
import { localize } from '../core/i18n.js';
import crypto from 'node:crypto';
import { assess } from '../core/engine.js';
import { HttpError } from './http.js';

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
    },
  };
}

export class Notifier {
  // lang(): the organization's default language, for people who have not chosen one.
  constructor(store, events, lang) {
    this.store = store;
    this.events = events;
    this.lang = lang;
  }
  send(userIds, { type, title, link, actorId }) {
    const unique = [...new Set(userIds)].filter((u) => u && u !== actorId);
    for (const userId of unique) {
      this.store.notify({ userId, type, title, link, actorId });
      const lang = this.store.getUser(userId)?.lang || this.lang?.() || 'en';
      this.events.publish('notification', { unread: this.store.unreadCount(userId), title: localize(lang, title) }, [userId]);
    }
  }
}

// "@[Jane Doe](user-id)" tokens inserted by the mention picker.
export function mentionedUserIds(text) {
  return [...String(text).matchAll(/@\[[^\]]{1,120}\]\(([0-9a-f-]{36})\)/g)].map((m) => m[1]);
}
