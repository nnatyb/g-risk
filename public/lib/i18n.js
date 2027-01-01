// The interface language in the browser.
//
// Views import `t` and call it while rendering: t('Save'), t('{n} risks', { n }), t.n(count, '{n} risk', '{n} risks').
// `t` is a live binding: after setLang() every module sees the new language, and the app re-renders the
// current page in place (same page, same tab, no reload).
import './legacy.js';
import { makeT, LANGS, DEFAULT_LANG, normalizeLang, langFromAcceptLanguage } from '/core/i18n.js';

export { LANGS };
const KEY = 'cypher-risk:lang';

function readCookie() {
  return document.cookie.split(';').map((c) => c.trim().split('=')).find(([k]) => k === 'cypher_risk_lang')?.[1];
}

// A choice made on this device, if any.
export function storedLang() {
  try {
    return normalizeLang(localStorage.getItem(KEY)) ?? normalizeLang(readCookie());
  } catch {
    return normalizeLang(readCookie());
  }
}

function browserLang() {
  return (navigator.languages ?? [navigator.language]).map(normalizeLang).find(Boolean) ?? langFromAcceptLanguage(navigator.language);
}

/** Language to start with: this device's choice, else the organization default, else the browser's languages. */
export function initialLang(orgDefault) {
  return storedLang() ?? normalizeLang(orgDefault === 'auto' ? null : orgDefault) ?? browserLang() ?? DEFAULT_LANG;
}

let current = DEFAULT_LANG;
export let t = makeT(current);
export const getLang = () => current;

const listeners = new Set();
export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function apply(lang) {
  current = lang;
  t = makeT(lang);
  document.documentElement.lang = lang;
}

/** Use `lang` from now on. remember: save it on this device (cookie also tells the server, for downloads). */
export function setLang(lang, { remember = true, notify = true } = {}) {
  const l = normalizeLang(lang) ?? DEFAULT_LANG;
  const changed = l !== current;
  apply(l);
  if (remember) {
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* private mode: the cookie is enough */
    }
    document.cookie = `cypher_risk_lang=${l}; path=/; max-age=31536000; samesite=lax`;
  }
  if (changed && notify) for (const fn of listeners) fn(l);
  return changed;
}

// Pages register a check here while they hold unsaved edits; switching language waits for them.
const unsavedChecks = new Set();
export function guardUnsaved(fn) {
  unsavedChecks.add(fn);
  return () => unsavedChecks.delete(fn);
}
export const hasUnsaved = () => [...unsavedChecks].some((fn) => fn());

/** Small EN | FR switch. onPick(lang) is called when the person picks a language. */
export function langSwitchHtml(extraClass = '') {
  return `<div class="lang-switch ${extraClass}" role="group" aria-label="Language / Langue">${Object.entries(LANGS)
    .map(([id, l]) => `<button type="button" data-lang="${id}" lang="${id}" title="${l.label}" aria-pressed="${id === current}" class="${id === current ? 'on' : ''}">${l.short}</button>`)
    .join('')}</div>`;
}
