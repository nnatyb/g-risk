// Currencies of the quantitative methods, and the figures that let an organization compare registers that use
// different methods: a common five-level scale and exchange rates. Shared by the server and the pages.
import { isMoneyModel } from './engine.js';
import { bandsOf, currentResult } from './stats.js';
import { N_, L } from './i18n.js';

const USUAL = ['USD', 'EUR', 'GBP', 'XAF', 'XOF', 'MAD', 'TND', 'DZD', 'NGN', 'GHS', 'KES', 'ZAR', 'CAD', 'CHF', 'AUD', 'JPY', 'CNY', 'INR', 'BRL'];
const KNOWN = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : USUAL;
export const isCurrency = (c) => typeof c === 'string' && KNOWN.includes(c);

/** [code, "EUR — euro"] for a list, the usual ones first. */
export function currencyList(locale = 'en', first = '') {
  let names = null;
  try {
    names = new Intl.DisplayNames([locale], { type: 'currency' });
  } catch {
    /* codes alone */
  }
  const top = [...new Set([first, ...USUAL].filter(isCurrency))];
  const entry = (c) => [c, names ? `${c} — ${names.of(c)}` : c];
  return { usual: top.map(entry), others: KNOWN.filter((c) => !top.includes(c)).map(entry) };
}

const fail = (msg) => {
  throw Object.assign(new Error(typeof msg === 'string' ? msg : msg.key), { msg });
};
export const currencyOf = (method) => method.components.scoring.params?.currency ?? 'USD';

/** A threshold after conversion, rounded to two digits: 655,957 becomes 660,000. */
export function roundAmount(x) {
  if (!(x > 0)) return 0;
  const p = 10 ** (Math.floor(Math.log10(x)) - 1);
  return Math.round(x / p) * p;
}

/** A copy of a money method in another currency and with other loss thresholds ({ levelId: amount }). */
export function withMoney(method, { currency, bands } = {}) {
  if (!isMoneyModel(method)) fail('This methodology does not calculate amounts of money');
  if (currency !== undefined && !isCurrency(currency)) fail('Choose a currency from the list');
  const doc = structuredClone(method);
  if (currency) doc.components.scoring.params = { ...doc.components.scoring.params, currency };
  if (bands && typeof bands === 'object') {
    const order = bandsOf(doc);
    let before = -1;
    order.forEach((b, i) => {
      const v = i ? Number(bands[b.id] ?? b.min) : 0; // the lowest level starts at nothing
      if (!Number.isFinite(v) || v < 0 || v <= before) fail(L('Each level must start at a higher amount than the one before it ({level})', { level: b.label }));
      doc.components.levels.bands.find((x) => x.id === b.id).min = v;
      before = v;
    });
  }
  return doc;
}

/** Ratings of a risk with their amounts multiplied by `rate`. */
export function convertInputs(method, inputs, rate) {
  const out = { ...inputs };
  for (const f of method.components.factors) {
    if (f.scale.unit !== 'currency' || !out[f.id] || typeof out[f.id] !== 'object') continue;
    out[f.id] = Object.fromEntries(Object.entries(out[f.id]).map(([k, v]) => [k, Number.isFinite(v) ? Math.round(v * rate * 100) / 100 : v]));
  }
  return out;
}

// ---------- comparing registers ----------
/** The common scale. A level of a method is placed by its position, unless the organization decided otherwise. */
export const COMMON = [
  { n: 1, label: N_('Very low'), color: '#4c8c5c' },
  { n: 2, label: N_('Low'), color: '#93b556' },
  { n: 3, label: N_('Moderate'), color: '#f0c419' },
  { n: 4, label: N_('High'), color: '#e67e22' },
  { n: 5, label: N_('Very high'), color: '#b42318' },
];
export const DEFAULT_COMPARISON = { currency: 'USD', rates: {}, levels: {} };

/** What was sent, checked: { currency, rates: { EUR: 1.08 } (value of one EUR in `currency`), levels: { method: { level: 1–5 } } }. */
export function cleanComparison(b) {
  if (!isCurrency(b?.currency)) fail('Choose a currency from the list');
  const rates = {};
  for (const [k, v] of Object.entries(b.rates ?? {})) {
    if (!isCurrency(k) || k === b.currency || v === '' || v === null) continue;
    if (!(Number(v) > 0) || !Number.isFinite(Number(v))) fail(L('The exchange rate of {currency} must be a number above 0', { currency: k }));
    rates[k] = Number(v);
  }
  const levels = {};
  for (const [m, map] of Object.entries(b.levels ?? {}).slice(0, 500)) {
    if (!/^[\w-]{1,80}$/.test(m) || ['__proto__', 'constructor', 'prototype'].includes(m)) continue;
    const own = {};
    for (const [id, n] of Object.entries(map ?? {}).slice(0, 20)) if (/^[\w-]{1,60}$/.test(id) && [1, 2, 3, 4, 5].includes(Number(n))) own[id] = Number(n);
    if (Object.keys(own).length) levels[m] = own;
  }
  return { currency: b.currency, rates, levels };
}

/** Where each level of a method sits on the common scale: { levelId: 1–5 }, from lowest to highest. */
export function commonLevels(method, comparison = DEFAULT_COMPARISON) {
  const own = comparison?.levels?.[method.id] ?? {};
  const bands = bandsOf(method);
  return Object.fromEntries(bands.map((b, i) => [b.id, own[b.id] ?? (bands.length > 1 ? Math.round(1 + (4 * i) / (bands.length - 1)) : 3)]));
}
export const commonOf = (method, res, comparison) => (res?.band ? commonLevels(method, comparison)[res.band.id] ?? null : null);

/**
 * Expected yearly loss of the risks rated in money: [{ r, reg }] -> { total, currency, count, parts, left }.
 * `parts` has one line per register; `left` is what could not be added, for want of an exchange rate.
 */
export function exposureOf(rows, comparison = DEFAULT_COMPARISON) {
  const currency = comparison?.currency ?? 'USD';
  const parts = new Map();
  for (const { r, reg } of rows) {
    if (!isMoneyModel(reg.methodology)) continue;
    const now = currentResult(r)?.fair;
    if (!now) continue;
    const cur = now.currency ?? currencyOf(reg.methodology);
    const key = `${reg.id} ${cur}`;
    const p = parts.get(key) ?? { id: reg.id, name: reg.name, currency: cur, rate: cur === currency ? 1 : comparison?.rates?.[cur] ?? null, n: 0, mean: 0, before: 0 };
    p.n++;
    p.mean += now.mean;
    p.before += (r.inherent_result?.complete ? r.inherent_result.fair?.mean : null) ?? now.mean;
    parts.set(key, p);
  }
  const list = [...parts.values()].map((p) => ({ ...p, value: p.rate === null ? null : p.mean * p.rate, valueBefore: p.rate === null ? null : p.before * p.rate })).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const left = {};
  for (const p of list) if (p.rate === null) left[p.currency] = (left[p.currency] ?? 0) + p.mean;
  const sum = (k) => list.reduce((s, p) => s + (p[k] ?? 0), 0);
  return { currency, total: sum('value'), before: sum('valueBefore'), count: list.reduce((s, p) => s + p.n, 0), parts: list, left };
}
