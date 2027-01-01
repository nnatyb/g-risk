// Learn: short lessons on each part of CYPHER-Risk, in order, with what each person has done.
import { api } from '../lib/api.js';
import { html, mount, $, on, toast, modal } from '../lib/dom.js';
import { t, getLang } from '../lib/i18n.js';
import { state, setCrumbs, go } from '../lib/shell.js';
import { LESSONS, LESSON_GROUPS, ROLE_NEEDED, lessonById, textParts, placeOf } from '/core/learn.js';

// Every picture is WIDTH × HEIGHT; one for each language, taken from the demo company.
const [WIDTH, HEIGHT] = [1200, 780];
const picture = (l) => `/learn/${getLang()}/${l.id}.webp`;
// A sentence that ends with a name such as “Details…” needs no full stop.
const parts = (s) => textParts(s).map((p) => (p.name ? { name: t(p.name) } : p)).map((p, i, all) => (p.text?.startsWith('.') && all[i - 1]?.name.endsWith('…') ? { text: p.text.slice(1) } : p));
const rich = (s) => parts(s).map((p) => (p.name ? html`<b class="ui-name">${p.name}</b>` : p.text));
const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** What a lesson is about, as plain text, to search in it. */
export const lessonText = (l) => [t(l.title), t(l.about), ...[...l.steps, l.tip].map((s) => parts(t(s)).map((p) => p.text ?? p.name).join(''))].join(' ');

export async function renderLearn(view, _params, _query, left) {
  const { done } = await api.get('/api/learn');
  if (left()) return;
  setCrumbs([{ label: t('Learn') }]);
  const next = LESSONS.find((l) => !done.includes(l.id));
  mount(view, html`
    <div class="page-head"><div><h1>${t('Learn CYPHER-Risk')}</h1><p>${t('Short lessons, one or two minutes each. Follow the order, or pick what you need today.')}</p></div>
      ${next ? html`<div class="actions"><a class="btn primary" href="#/learn/${next.id}">${done.length ? t('Continue: {lesson}', { lesson: t(next.title) }) : t('Start with the first lesson')}</a></div>` : ''}</div>
    <div class="card learn-top"><div class="learn-prog"><span>${t('{done} of {n} lessons done', { done: done.length, n: LESSONS.length })}</span>
        <div class="match" role="progressbar" aria-label="${t('Lesson done')}" aria-valuemin="0" aria-valuemax="${LESSONS.length}" aria-valuenow="${done.length}"><div style="width:${Math.round((100 * done.length) / LESSONS.length)}%"></div></div>
        ${next ? '' : html`<span class="small muted">${t('You have done every lesson. Come back whenever you need one.')}</span>`}</div>
      <input type="search" id="learn-q" aria-label="${t('Search the lessons…')}" placeholder="${t('Search the lessons…')}"></div>
    <div id="lessons"></div>`);
  const draw = () => {
    const words = plain($('#learn-q').value).split(/\s+/).filter(Boolean);
    const shown = LESSONS.filter((l) => words.every((w) => plain(lessonText(l)).includes(w)));
    mount($('#lessons'), shown.length
      ? LESSON_GROUPS.filter((g) => shown.some((l) => l.group === g.id)).map((g) => html`<section aria-label="${t(g.label)}"><h2 class="learn-g">${t(g.label)}</h2><ul class="learn-list">${shown.filter((l) => l.group === g.id).map((l) => {
          const ok = done.includes(l.id);
          return html`<li><a class="learn-card ${ok ? 'done' : ''}" href="#/learn/${l.id}"><span class="step-n" aria-hidden="true">${ok ? '✓' : LESSONS.indexOf(l) + 1}</span><span><b>${t(l.title)}</b><span class="small muted">${t(l.about)}</span><span class="small muted">${t('{n} min', { n: l.minutes })}${ok ? html` · <span class="txt-ok">${t('Lesson done')}</span>` : ''}</span></span></a></li>`;
        })}</ul></section>`)
      : html`<div class="card empty" role="status">${t('No lesson matches. Try another word.')}</div>`);
  };
  draw();
  $('#learn-q').addEventListener('input', draw);
}

/** The person's most recent register, one of its risks and a supplier: a lesson opens them rather than a list. */
async function mine(open) {
  const have = { admin: state.me.isAdmin };
  const what = open.split(':')[0];
  if (what === 'register' || what === 'risk') {
    const regs = await api.get('/api/registers');
    have.register = regs.sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))[0]?.id;
    if (what === 'risk' && have.register) have.risk = (await api.get(`/api/registers/${have.register}`)).risks[0]?.id;
  }
  if (what === 'supplier') have.supplier = (await api.get('/api/suppliers')).suppliers.find((s) => s.status !== 'ended')?.id;
  return have;
}

export async function renderLesson(view, [id], _query, left) {
  const l = lessonById(id);
  if (!l) {
    toast(t('This lesson does not exist. Choose one from the list.'), 'error');
    return go('#/learn');
  }
  // Without its link, a lesson can still be read.
  const [{ done }, have] = await Promise.all([api.get('/api/learn'), mine(l.open).catch(() => ({}))]);
  if (left()) return;
  const i = LESSONS.indexOf(l);
  const [before, after] = [LESSONS[i - 1], LESSONS[i + 1]];
  const ok = done.includes(l.id);
  const place = placeOf(l.open, have);
  setCrumbs([{ label: t('Learn'), href: '#/learn' }, { label: t(l.title) }]);
  mount(view, html`
    <div class="page-head"><div><div class="small muted">${t('Lesson {i} of {n}', { i: i + 1, n: LESSONS.length })} · ${t('{n} min', { n: l.minutes })}${ok ? html` · <span class="txt-ok">✓ ${t('Lesson done')}</span>` : ''}</div>
      <h1>${t(l.title)}</h1><p>${rich(t(l.about))}</p></div></div>
    <div class="learn-lesson">
      <div class="card"><h2>${t('Step by step')}</h2>
        ${l.roles ? html`<p class="small muted">${t(ROLE_NEEDED[l.roles])}</p>` : ''}
        <ol class="learn-steps">${l.steps.map((s, n) => html`<li><span class="step-n" aria-hidden="true">${n + 1}</span><span>${rich(t(s))}</span></li>`)}</ol>
        <p class="learn-tip"><b>${t('Good to know:')}</b> ${rich(t(l.tip))}</p>
        <div class="actions">${place ? html`<a class="btn" href="${place}">${t('Open this screen')}</a>` : ''}
          ${ok ? html`<button class="btn ghost" id="undo">${t('Mark as not done')}</button>` : html`<button class="btn primary" id="done">${after ? t('Mark as done and go on') : t('Mark as done')}</button>`}</div></div>
      <figure class="card learn-pic"><button type="button" id="zoom" title="${t('Enlarge the picture')}"><img src="${picture(l)}" width="${WIDTH}" height="${HEIGHT}" alt="${t(l.alt)}"><span class="sr-only">${t('Enlarge the picture')}</span></button>
        <figcaption class="small muted">${t('The numbers on the picture match the steps. The company and the people are invented.')}</figcaption></figure>
    </div>
    <nav class="learn-nav" aria-label="${t('Lessons')}">${before ? html`<a href="#/learn/${before.id}">← ${t('Previous: {lesson}', { lesson: t(before.title) })}</a>` : html`<span></span>`}<a href="#/learn">${t('All lessons')}</a>${after ? html`<a href="#/learn/${after.id}">${t('Next: {lesson}', { lesson: t(after.title) })} →</a>` : html`<span></span>`}</nav>`);
  const mark = async (value) => {
    try {
      await api.put('/api/learn', { lesson: l.id, done: value });
      go(value ? (after ? `#/learn/${after.id}` : '#/learn') : `#/learn/${l.id}`);
      if (value) window.scrollTo(0, 0);
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  on(view, 'click', '#done', () => mark(true));
  on(view, 'click', '#undo', () => mark(false));
  on(view, 'click', '#zoom', () => modal({ title: t(l.title), wide: true, body: html`<div class="x-scroll" tabindex="0"><img class="learn-big" src="${picture(l)}" width="${WIDTH}" height="${HEIGHT}" alt="${t(l.alt)}"></div>` }));
}
