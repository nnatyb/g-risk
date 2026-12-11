// JSON API client. Write requests carry the X-GRisk header the server requires (CSRF protection),
// and every request says which language the page is showing, so answers and errors match it.
import { getLang, onLangChange } from './i18n.js';

async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', 'x-grisk': '1', 'x-grisk-lang': getLang() },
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
