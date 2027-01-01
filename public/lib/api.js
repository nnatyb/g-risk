// JSON API client. Write requests carry the X-Cypher-Risk header the server requires (CSRF protection),
// and every request says which language the page is showing, so answers and errors match it.
import { getLang, onLangChange, t } from './i18n.js';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// A connection can drop for a moment (server restart, network change). Reading again is harmless, so reads are
// tried again before giving up. Writes are not: the server may have received the first one.
const RETRY = [400, 1200, 3000];

async function request(method, url, body) {
  for (let i = 0; ; i++) {
    try {
      return await attempt(method, url, body);
    } catch (e) {
      if (e.status) throw e;
      if (method !== 'GET' || i >= RETRY.length) {
        const err = new Error(
          method === 'GET'
            ? t('CYPHER-Risk cannot be reached. Check that it is running, then try again.')
            : t('The connection was lost. Check whether your change was saved before trying again.'),
        );
        err.offline = true;
        throw err;
      }
      await pause(RETRY[i]);
    }
  }
}

async function attempt(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', 'x-cypher-risk-lang': getLang() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const err = new Error(data?.error ?? `Request failed (${res.status})`);
    err.details = data?.details;
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  get: (u) => request('GET', u),
  post: (u, b) => request('POST', u, b ?? {}),
  put: (u, b) => request('PUT', u, b ?? {}),
  del: (u) => request('DELETE', u),
};

// Small cache for the methodology library, refreshed after edits.
let libCache = null;
export async function getLibrary(force = false) {
  if (!libCache || force) libCache = await api.get('/api/methodologies');
  return libCache;
}
export function invalidateLibrary() {
  libCache = null;
}
onLangChange(() => invalidateLibrary());

let brandCache = null;
export async function getBranding(force = false) {
  if (!brandCache || force) brandCache = await api.get('/api/settings/branding');
  return brandCache;
}
