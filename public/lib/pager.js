// Paging for long lists: how many items to show (remembered in this browser for each list), and buttons for
// the first, previous, numbered, next and last pages, or any page typed in.
import { html } from './dom.js';
import { t } from './i18n.js';

export const PAGE_SIZES = [10, 25, 50, 100];

/** Page numbers to offer: the ends, the current page and its neighbours, with null for a gap. */
export function pageNumbers(page, pages) {
  const want = [...new Set([1, 2, page - 1, page, page + 1, pages - 1, pages])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  const out = [];
  for (const p of want) {
    const last = out.at(-1);
    if (last && p - last === 2) out.push(p - 1);
    else if (last && p - last > 2) out.push(null);
    out.push(p);
  }
  return out;
}

/**
 * @param key   name of the list, to remember its page size
 * @param onChange called when the page or the size changes
 */
export function createPager(key, onChange) {
  const store = `cypher-risk:page-size:${key}`;
  let size = 25;
  try {
    const saved = Number(localStorage.getItem(store));
    if (PAGE_SIZES.includes(saved)) size = saved;
  } catch {
    /* private window: the default size */
  }
  let page = 1;
  let total = 0;
  const pages = () => Math.max(1, Math.ceil(total / size));
  const clamp = (p) => Math.min(pages(), Math.max(1, Math.round(p) || 1));
  const api = {
    get size() {
      return size;
    },
    get page() {
      return page;
    },
    get offset() {
      return (page - 1) * size;
    },
    /** Back to the first page, after a search or a filter. */
    reset() {
      page = 1;
    },
    setTotal(n) {
      total = n;
      page = clamp(page);
    },
    /** The items of the current page. */
    slice(list) {
      api.setTotal(list.length);
      return list.slice(api.offset, api.offset + size);
    },
    /** The bar to show above and below a list. */
    bar(where = 'bottom') {
      if (total <= PAGE_SIZES[0]) return '';
      const n = pages();
      const btn = (p, label, name, off) => html`<button type="button" data-page="${p}" aria-label="${name}" title="${name}" ${off ? 'disabled' : ''}>${label}</button>`;
      return html`<nav class="pager" data-pager="${where}" aria-label="${t('Pages')}">
        <label class="small">${t('Show')} <select data-page-size aria-label="${t('Items per page')}">${PAGE_SIZES.map((s) => html`<option value="${s}" ${s === size ? 'selected' : ''}>${s}</option>`)}</select> ${t('per page')}</label>
        <span class="small muted">${t('{from}–{to} of {total}', { from: t.num(api.offset + 1), to: t.num(Math.min(total, api.offset + size)), total: t.num(total) })}</span>
        ${n > 1
          ? html`<span class="pager-btns">${btn(1, '«', t('First page'), page === 1)}${btn(page - 1, '‹', t('Previous page'), page === 1)}
            ${pageNumbers(page, n).map((p) => (p === null ? html`<span class="muted" aria-hidden="true">…</span>` : html`<button type="button" data-page="${p}" class="num ${p === page ? 'on' : ''}" aria-current="${p === page ? 'page' : 'false'}" aria-label="${t('Page {n}', { n: p })}">${t.num(p)}</button>`))}
            ${btn(page + 1, '›', t('Next page'), page === n)}${btn(n, '»', t('Last page'), page === n)}</span>
            ${n > 5 ? html`<label class="small">${t('Go to page')} <input type="number" data-page-go min="1" max="${n}" value="${page}" aria-label="${t('Go to page')}"></label>` : ''}`
          : ''}</nav>`;
    },
    /** Listen once on the element that holds the list and its bars. */
    bind(host) {
      const go = async (p, where, focus) => {
        const next = clamp(p);
        if (next === page) return;
        page = next;
        await onChange();
        // From the bottom bar, bring the top of the new page into view.
        if (where === 'bottom') host.querySelector('[data-pager=top]')?.scrollIntoView({ block: 'center' });
        host.querySelector(`[data-pager=${where}] ${focus}:not(:disabled)`)?.focus({ preventScroll: true });
      };
      const whereOf = (el) => el.closest('[data-pager]').dataset.pager;
      host.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-page]');
        if (b) go(Number(b.dataset.page), whereOf(b), '[aria-current=page]');
      });
      host.addEventListener('change', (e) => {
        const el = e.target;
        if (el.matches('[data-page-go]')) return go(Number(el.value), whereOf(el), '[data-page-go]');
        if (!el.matches('[data-page-size]')) return;
        const first = api.offset;
        const where = whereOf(el);
        size = Number(el.value);
        page = Math.floor(first / size) + 1; // stay on the items being read
        try {
          localStorage.setItem(store, String(size));
        } catch {
          /* not remembered in a private window */
        }
        Promise.resolve(onChange()).then(() => host.querySelector(`[data-pager=${where}] [data-page-size]`)?.focus({ preventScroll: true }));
      });
    },
  };
  return api;
}
