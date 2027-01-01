// Quick search (Ctrl+K or ⌘K): go to any page, register, risk or asset from the keyboard.
import { api } from './api.js';
import { html, mount, $, $$ } from './dom.js';
import { go, state } from './shell.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { LESSONS } from '/core/learn.js';
import { lessonText } from '../views/learn.js';

let open = null;

export function openPalette() {
  if (open || !state.user || document.querySelector('.modal-back')) return;
  const before = document.activeElement;
  const back = document.createElement('div');
  back.className = 'modal-back pal-back';
  back.innerHTML = String(html`<div class="pal" role="dialog" aria-modal="true" aria-label="${t('Quick search')}">
    <input type="text" id="pal-q" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" aria-label="${t('Quick search')}" placeholder="${t('Search a risk, an asset, a register or a page…')}">
    <div id="pal-list" role="listbox" aria-label="${t('Results')}"></div>
    <div class="pal-foot small muted"><span><kbd>↑</kbd> <kbd>↓</kbd> ${t('to choose')}</span><span><kbd>↵</kbd> ${t('to open')}</span><span><kbd>Esc</kbd> ${t('to close')}</span></div></div>`);
  const behind = [...document.body.children].filter((el) => !el.inert && el.id !== 'toasts' && !['SCRIPT', 'STYLE'].includes(el.tagName));
  for (const el of behind) el.inert = true;
  document.body.append(back);
  const input = $('#pal-q', back);
  const list = $('#pal-list', back);

  // The pages of the menu, as this person sees it, and what they can create.
  const pages = [...document.querySelectorAll('#sidebar [data-nav]')].map((a) => ({ ico: a.dataset.ico, title: a.querySelector('.lbl').textContent, sub: a.closest('.nav-sec')?.querySelector('.nav-label span')?.textContent ?? '', href: a.dataset.nav }));
  if (state.me.canCreateRegisters) pages.push({ ico: 'compose', title: t('New risk register'), sub: t('Create'), href: '#/registers?new=1' }, { ico: 'compose', title: t('New asset register'), sub: t('Create'), href: '#/assets?new=1' });
  pages.push({ ico: 'user', title: t('My account & security'), sub: '', href: '#/account' });
  pages.push({ ico: 'link', title: t('Programming interface (API)'), sub: t('Access tokens for scripts and other tools'), href: '#/api' });

  const lessons = LESSONS.map((l) => ({ ico: 'learn', title: t(l.title), sub: t('Lesson'), href: `#/learn/${l.id}`, text: lessonText(l) }));

  let items = [];
  let at = 0;
  const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const draw = (groups) => {
    items = groups.flatMap((g) => g.items);
    at = 0;
    let n = -1;
    mount(list, items.length
      ? groups.filter((g) => g.items.length).map((g) => html`<div class="pal-group" role="presentation">${g.label}</div>${g.items.map((x) => {
          n++;
          return html`<div class="pal-item" role="option" id="pal-${n}" data-i="${n}" aria-selected="${n === 0}"><span class="ico" aria-hidden="true">${icon(x.ico)}</span><span class="pal-t">${x.title}</span><span class="small muted">${x.sub}</span></div>`;
        })}`)
      : html`<div class="empty small">${t('Nothing found.')}</div>`);
    input.setAttribute('aria-activedescendant', items.length ? 'pal-0' : '');
  };
  const select = (i) => {
    if (!items.length) return;
    at = (i + items.length) % items.length;
    for (const el of $$('.pal-item', list)) el.setAttribute('aria-selected', String(Number(el.dataset.i) === at));
    $(`#pal-${at}`, list).scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', `pal-${at}`);
  };
  const close = (href) => {
    back.remove();
    open = null;
    for (const el of behind) el.inert = false;
    if (href) go(href);
    else if (before?.isConnected) before.focus?.({ preventScroll: true });
  };
  open = close;

  let seq = 0;
  let wait;
  const search = async () => {
    const q = plain(input.value.trim());
    const found = pages.filter((p) => !q || plain(`${p.title} ${p.sub}`).includes(q)).slice(0, q ? 6 : 30);
    // Lessons whose title matches come first, then those that speak of it.
    const inTitle = (l) => plain(l.title).includes(q);
    const learn = q.length < 2 ? [] : lessons.filter((l) => plain(`${l.sub} ${l.text}`).includes(q)).sort((a, b) => inTitle(b) - inTitle(a)).slice(0, 4);
    const mine = ++seq;
    draw([{ label: t('Pages'), items: found }, { label: t('Lessons'), items: learn }]);
    clearTimeout(wait);
    if (q.length < 2) return;
    wait = setTimeout(async () => {
      const r = await api.get(`/api/search?q=${encodeURIComponent(input.value.trim())}`).catch(() => null);
      if (!r || mine !== seq) return;
      draw([
        { label: t('Risks'), items: r.risks.map((x) => ({ ico: 'risk', title: `${x.ref} ${x.title}`, sub: x.register_name, href: `#/registers/${x.register_id}/risks/${x.id}` })) },
        { label: t('Assets'), items: r.assets.map((x) => ({ ico: 'assets', title: `${x.ref} ${x.name}`, sub: x.register_name, href: `#/assets/${x.register_id}/a/${x.id}` })) },
        { label: t('Suppliers'), items: r.suppliers.map((x) => ({ ico: 'suppliers', title: `${x.ref} ${x.name}`, sub: '', href: `#/suppliers/${x.id}` })) },
        { label: t('Registers'), items: r.registers.map((x) => ({ ico: 'registers', title: x.name, sub: x.kind === 'asset' ? t('Asset register') : t('Risk register'), href: x.kind === 'asset' ? `#/assets/${x.id}` : `#/registers/${x.id}` })) },
        { label: t('Pages'), items: found },
        { label: t('Lessons'), items: learn },
      ]);
    }, 160);
  };
  input.addEventListener('input', search);
  back.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      select(at + (e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (items[at]) close(items[at].href);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') e.preventDefault(); // the arrows move in the list
  });
  back.addEventListener('mousedown', (e) => {
    const it = e.target.closest('.pal-item');
    if (it) {
      e.preventDefault();
      close(items[Number(it.dataset.i)].href);
    } else if (e.target === back) close();
  });
  search();
  input.focus();
}

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (open) open();
    else openPalette();
  }
});
