// Tiny DOM toolkit: escaped HTML templates, toasts, modals. No framework, no build step.
import { t } from './i18n.js';

class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const raw = (s) => new Raw(String(s ?? ''));

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function fmt(v) {
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(fmt).join('');
  if (v === null || v === undefined || v === false) return '';
  return esc(v);
}

// Tagged template: every interpolation is escaped unless wrapped in raw() or produced by html``.
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i >= vals.length) return;
    // aria-pressed="${x}" and the like need the words "true" or "false"; elsewhere false shows nothing.
    out += typeof vals[i] === 'boolean' && /(aria-[a-z]+|draggable)="$/.test(s) ? String(vals[i]) : fmt(vals[i]);
  });
  return new Raw(out);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function mount(el, content) {
  el.innerHTML = fmt(content);
  return el;
}

// Delegated events: on(root, 'click', '[data-action=save]', handler)
export function on(root, type, selector, handler) {
  root.addEventListener(type, (e) => {
    const el = e.target.closest(selector);
    if (el && root.contains(el)) handler(e, el);
  });
}

export function textOn(hex) {
  const n = parseInt(String(hex ?? '#888888').slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#111' : '#fff';
}

export function chip(band, extra = '') {
  if (!band) return html`<span class="chip chip-empty">${t('Not assessed')}</span>`;
  return html`<span class="chip ${extra}" style="background:${band.color};color:${textOn(band.color)}">${band.label}</span>`;
}

// ---------- toasts ----------
export function toast(message, kind = 'ok') {
  let host = $('#toasts');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toasts';
    host.setAttribute('role', 'status');
    document.body.append(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.textContent = message;
  host.append(el);
  setTimeout(() => el.classList.add('out'), kind === 'error' ? 6000 : 3000);
  setTimeout(() => el.remove(), kind === 'error' ? 6500 : 3500);
}

// ---------- modal ----------
export function modal({ title, body, actions = [], wide = false, onMount }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = fmt(html`
      <div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${title}">
        <header class="modal-head"><h2>${title}</h2><button class="icon-btn" data-close aria-label="${t('Close')}">✕</button></header>
        <div class="modal-body">${body}</div>
        ${actions.length ? html`<footer class="modal-foot">${actions.map((a, i) => html`<button class="btn ${a.kind ?? ''}" data-i="${i}">${a.label}</button>`)}</footer>` : ''}
      </div>`);
    const close = (v) => {
      back.remove();
      document.removeEventListener('keydown', key);
      resolve(v);
    };
    const key = (e) => e.key === 'Escape' && close(null);
    document.addEventListener('keydown', key);
    back.addEventListener('mousedown', (e) => e.target === back && close(null));
    on(back, 'click', '[data-close]', () => close(null));
    on(back, 'click', '[data-i]', async (e, b) => {
      const a = actions[Number(b.dataset.i)];
      const v = a.value ? await a.value(back) : a.label;
      if (v !== false) close(v);
    });
    document.body.append(back);
    onMount?.(back, close);
    ($('input,select,textarea,button.primary', back) ?? $('button', back))?.focus();
  });
}

export async function confirmBox(message, { okLabel = t('Confirm'), danger = false } = {}) {
  const r = await modal({
    title: t('Please confirm'),
    body: html`<p>${message}</p>`,
    actions: [
      { label: t('Cancel'), value: () => null },
      { label: okLabel, kind: danger ? 'danger' : 'primary', value: () => true },
    ],
  });
  return r === true;
}

export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    out[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return out;
}

export function download(url) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.append(a);
  a.click();
  a.remove();
}

export function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(t.locale, { day: 'numeric', month: 'short', year: 'numeric' });
}
