// Shared application state used by every view: who is signed in, live events, breadcrumbs, people.
import { api } from './api.js';
import { html, esc, raw, $ } from './dom.js';
import { t } from './i18n.js';
import { APP_NAME } from '/core/app.js';

export const state = { me: null, user: null, clientId: null, directory: null, online: new Set() };

// ---------- live events (Server-Sent Events relayed here) ----------
const listeners = new Map();
let scoped = [];
export function onLive(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type)?.delete(fn);
}
// Subscriptions that end when the user navigates away.
export function liveScoped(type, fn) {
  scoped.push(onLive(type, fn));
}
// Run `off` when the user leaves the current page.
export function onLeave(off) {
  scoped.push(off);
}
export function clearScoped() {
  scoped.forEach((off) => off());
  scoped = [];
}
export function emitLive(type, data) {
  for (const fn of listeners.get(type) ?? []) {
    try {
      fn(data);
    } catch (e) {
      console.error(e);
    }
  }
}

// ---------- navigation ----------
export function parseHash() {
  const h = location.hash.slice(1) || '/';
  const [path, qs = ''] = h.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(qs)) };
}
export function go(href) {
  if (location.hash === href) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = href;
}
export function setQuery(params) {
  const { path, query } = parseHash();
  const q = new URLSearchParams({ ...query, ...params });
  for (const [k, v] of [...q]) if (v === '' || v === 'null') q.delete(k);
  history.replaceState(null, '', `#${path}${q.toString() ? `?${q}` : ''}`);
}

export function setCrumbs(parts) {
  const el = $('#crumbs');
  if (!el) return;
  el.innerHTML = String(
    html`${parts.map((p, i) => (i === parts.length - 1 ? html`<b>${p.label}</b>` : html`<a href="${p.href}">${p.label}</a> <span class="muted">/</span> `))}`,
  );
  document.title = `${parts.at(-1)?.label ?? APP_NAME} · ${APP_NAME}`;
}

// ---------- people ----------
export async function getDirectory(force = false) {
  if (!state.directory || force) {
    const d = await api.get('/api/directory');
    state.directory = d;
    state.online = new Set(d.online);
  }
  return state.directory;
}
export function userName(id) {
  return state.directory?.users.find((u) => u.id === id)?.display_name ?? '';
}

const AV_COLORS = ['#2f6fdb', '#7b4bd6', '#1a7a61', '#b34d24', '#b5367d', '#3a7d2c', '#80651b', '#25718f', '#a33a3a', '#56619c'];
export function initials(name) {
  const parts = String(name ?? '?').trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts.at(-1)[0] : '')).toUpperCase();
}
export function avatar(name, id = name, cls = '') {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return html`<span class="avatar ${cls}" style="--c:${AV_COLORS[h % AV_COLORS.length]}" title="${name}">${initials(name)}</span>`;
}

// "@[Jane Doe](uuid)" → highlighted name. Text is escaped first.
export function renderMentions(text) {
  return raw(esc(text).replace(/@\[([^\]]{1,120})\]\(([0-9a-f-]{36})\)/g, (_, n) => `<span class="mention">@${n}</span>`));
}

export function timeAgo(iso) {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 45) return t('just now');
  if (s < 3600) return t.n(Math.round(s / 60), '{n} min ago', '{n} min ago');
  if (s < 86400) return t.n(Math.round(s / 3600), '{n} h ago', '{n} h ago');
  if (s < 7 * 86400) return t.n(Math.round(s / 86400), '{n} day ago', '{n} days ago');
  return new Date(iso).toLocaleDateString(t.locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

// ---------- presence ----------
let editing = false;
export function setEditing(on) {
  if (on === editing || !state.clientId) return;
  editing = on;
  api.post('/api/presence', { clientId: state.clientId, editing: on }).catch(() => {});
}
export function announcePath() {
  editing = false;
  if (!state.clientId) return;
  api.post('/api/presence', { clientId: state.clientId, path: `#${parseHash().path}` }).catch(() => {});
}

// Roles in a register, from lowest to highest.
const RANK = { viewer: 1, approver: 1.5, contributor: 2, editor: 3, owner: 4 };
export const can = (role, needed) => (RANK[role] ?? 0) >= RANK[needed];

// Views with tabs keep their state in the query string; this lets them react to tab changes
// without being re-rendered from scratch. The handler is dropped when the user leaves the page.
export function onQueryChange(fn) {
  window.__cypherRiskQueryHandler = fn;
}
