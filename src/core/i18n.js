// Interface translations, shared by the server and the browser.
//
// Texts are written in English in the code and wrapped in a call to t. The English text is the key; each
// language file maps it to a translation. Missing translations fall back to English, so nothing ever
// shows a raw key. Placeholders use {name}: t('{n} risks', { n: 3 }).
// Keys must be literal strings so the coverage test (test/i18n.test.js) can find them all.
import fr from './locales/fr.js';
import { renamed } from './legacy.js';

export const LANGS = {
  en: { label: 'English', short: 'EN', locale: 'en-GB' },
  fr: { label: 'Français', short: 'FR', locale: 'fr-FR' },
};
export const DEFAULT_LANG = 'en';
const DICTS = { fr };

/** Adds the texts of a library pack. A text the application already translates keeps its translation. */
export function addTranslations(lang, dict) {
  const d = DICTS[lang];
  if (d) for (const [k, v] of Object.entries(dict)) if (!Object.hasOwn(d, k)) d[k] = v;
}

export function normalizeLang(value) {
  const s = String(value ?? '').toLowerCase().trim();
  if (LANGS[s]) return s;
  const base = s.split(/[-_;,]/)[0];
  return LANGS[base] ? base : null;
}

// First supported language in an Accept-Language header.
export function langFromAcceptLanguage(header) {
  for (const part of String(header ?? '').split(',')) {
    const l = normalizeLang(part.trim().split(';')[0]);
    if (l) return l;
  }
  return null;
}

function fill(s, params) {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (params[k] === undefined || params[k] === null ? m : String(params[k])));
}

export function translate(lang, key, params) {
  const s = (lang !== 'en' && DICTS[lang]?.[key]) || key;
  return fill(s, params);
}

// A translator bound to one language, with helpers for plurals and formatting.
export function makeT(lang) {
  const l = LANGS[lang] ? lang : DEFAULT_LANG;
  const t = (key, params) => translate(l, key, params);
  t.lang = l;
  t.locale = LANGS[l].locale;
  // Plural: t.n(count, '{n} risk', '{n} risks'). French treats 0 and 1 as singular.
  t.n = (n, one, other, params) => t((l === 'fr' ? n <= 1 : n === 1) ? one : other, { n, ...params });
  t.date = (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(t.locale, opts) : '');
  t.num = (x, opts) => (Number.isFinite(x) ? new Intl.NumberFormat(t.locale, opts).format(x) : '—');
  return t;
}

// Marks an English constant for translation where it is defined; translate it with t(x) where it is shown.
export const N_ = (s) => s;

// A message translated later, in the language of whoever reads it (errors, notifications).
export class Msg {
  constructor(key, params) {
    this.key = key;
    this.params = params;
  }
  in(lang) {
    const params = this.params && Object.fromEntries(Object.entries(this.params).map(([k, v]) => [k, v instanceof Msg ? v.in(lang) : v]));
    return translate(lang, this.key, params);
  }
  toString() {
    return this.in('en');
  }
}
export const L = (key, params) => new Msg(key, params);
/** A message stored as JSON ({ key, params }, perhaps with messages inside), as a Msg again. */
export function reviveMsg(x) {
  if (!x || typeof x !== 'object' || typeof x.key !== 'string') return x;
  return new Msg(renamed(x.key), x.params && Object.fromEntries(Object.entries(x.params).map(([k, v]) => [k, reviveMsg(v)])));
}

export function localize(lang, x) {
  if (x instanceof Msg) return x.in(lang);
  if (typeof x === 'string') return translate(lang, x);
  return x;
}
