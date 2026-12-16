// Home: a dashboard each person arranges. Widgets are added, moved, resized, edited and removed in
// "Customize" mode and saved as they change; clicking a value in one widget filters all the others; changes
// made by colleagues appear live.
import { api, getBranding } from '../lib/api.js';
import { html, mount, $, $$, on, toast, modal, confirmBox, chip } from '../lib/dom.js';
import { state, setCrumbs, liveScoped, onLeave } from '../lib/shell.js';
import { portfolioMap } from '/core/mindmaps.js';
import { currentResult } from '/core/stats.js';
import { WIDGETS, SIZES, METRICS, portfolioRows, matches, metricRows } from '/core/portfolio.js';
import { DRAW, bindCharts, tasksOf } from '../lib/dash-widgets.js';
import { mapInto } from '../lib/widgets.js';
import { t } from '../lib/i18n.js';

export async function renderDashboard(view) {
  setCrumbs([{ label: t('Home') }]);
  const [first, layout, branding] = await Promise.all([api.get('/api/portfolio'), api.get('/api/dashboard'), getBranding()]);
  let data = first;
  let widgets = layout.widgets;
  let personal = layout.personal;
  let rows = portfolioRows(data.registers);
  let editing = false;
  let filters = {};
  const maps = new Map(); // widget id -> mounted mind map
  const me = state.user;

  mount(view, html`
    <div class="page-head">
      <div><h1>${greeting(me.displayName.split(' ')[0])}</h1><p>${data.registers.length ? t('Here is what needs attention across the registers shared with you.') : t('Start by creating a risk register, or ask a risk manager to share one with you.')}</p></div>
      <div class="actions">
        <button class="btn" id="dash-edit"></button>
        <a class="btn" href="#/guide">${t('Which methodology fits?')}</a>
        ${state.me.canCreateRegisters ? html`<a class="btn primary" href="#/registers?new=1">${t('+ New register')}</a>` : ''}
      </div>
    </div>
    <div id="dash-bar"></div><div class="dash" id="dash"></div>`);
  const grid = $('#dash');
  const bar = $('#dash-bar');

  // ---------- drawing ----------
  const ctxOf = (w) => ({
    data,
    me,
    filters,
    calc: { userId: me.id, tasksOf, newVulns: data.newVulns },
    sel: (dim) => filters[dim]?.value,
    // Rows a widget shows: the dashboard's filters, except the one on its own dimension.
    rows: (dim = null) => rows.filter((x) => (!w.register || w.type === 'heatmap' || x.reg.id === w.register) && matches(x, filters, dim)),
  });
  const titleOf = (w) => w.title || t(WIDGETS[w.type].label);
  function bodyOf(w) {
    try {
      return DRAW[w.type](w, ctxOf(w));
    } catch (e) {
      console.error(e);
      return html`<p class="small muted">${t('This widget could not be drawn.')}</p>`;
    }
  }
  function frame(w, i) {
    const reg = w.register && data.registers.find((r) => r.id === w.register);
    return html`<section class="dw size-${w.size}" data-w="${w.id}" aria-label="${titleOf(w)}">
      <header><h2>${titleOf(w)}</h2>${reg ? html`<span class="tag">${reg.name}</span>` : ''}
        ${editing ? html`<span class="dw-tools"><button type="button" data-mv="-1" ${i ? '' : 'disabled'} aria-label="${t('Move {name} earlier', { name: titleOf(w) })}" title="${t('Move earlier')}">←</button><button type="button" data-mv="1" ${i < widgets.length - 1 ? '' : 'disabled'} aria-label="${t('Move {name} later', { name: titleOf(w) })}" title="${t('Move later')}">→</button><button type="button" data-size aria-label="${t('Change the size of {name}', { name: titleOf(w) })}" title="${t('Size: {size}', { size: t(SIZES[w.size]) })}">⤢</button><button type="button" data-edit aria-label="${t('Edit {name}', { name: titleOf(w) })}" title="${t('Edit')}">✎</button><button type="button" data-del aria-label="${t('Remove {name}', { name: titleOf(w) })}" title="${t('Remove')}">✕</button></span>` : ''}</header>
      <div class="dw-body"></div></section>`;
  }
  function fill(w, { flash = false } = {}) {
    const el = $(`[data-w="${w.id}"] .dw-body`, grid);
    if (!el) return;
    if (w.type === 'map') {
      const tree = portfolioMap(branding.orgName, data.registers.filter((r) => (!w.register || r.id === w.register) && (!filters.register || filters.register.value === r.id)).map((reg) => ({ reg, risks: reg.risks.filter((r) => matches({ ...rows.find((x) => x.r.id === r.id), r, reg }, rows.some((x) => x.r.id === r.id) ? filters : {})) })), t);
      if (maps.has(w.id) && el.firstChild) return maps.get(w.id).update(tree);
      mount(el, DRAW.map());
      maps.set(w.id, mapInto($('[data-map]', el), tree, { title: t('Portfolio'), key: `portfolio-${w.id}`, height: 440 }));
      return;
    }
    const next = document.createElement('div');
    mount(next, bodyOf(w));
    if (el.innerHTML === next.innerHTML) return;
    const had = el.childNodes.length > 0;
    el.replaceChildren(...next.childNodes);
    bindCharts(el);
    if (flash && had) {
      el.parentElement.classList.remove('pulse');
      void el.offsetWidth;
      el.parentElement.classList.add('pulse');
    }
  }
  function drawGrid() {
    maps.clear();
    $('#dash-edit').textContent = editing ? t('✓ Done') : t('Customize');
    $('#dash-edit').classList.toggle('primary', editing);
    grid.classList.toggle('editing', editing);
    mount(grid, html`${widgets.map(frame)}${editing || !widgets.length ? html`<button type="button" class="dw-add" data-add><b>+</b> ${t('Add a widget')}</button>` : ''}`);
    widgets.forEach((w) => fill(w));
    drawBar();
  }
  function drawBar() {
    const on = Object.entries(filters);
    const DIM = { register: t('Register'), level: t('Level'), category: t('Category'), owner: t('Owner'), threat: t('Threat'), asset: t('Asset'), control: t('Control'), cell: t('Heat map') };
    const n = rows.filter((x) => matches(x, filters)).length;
    mount(bar, html`${editing
        ? html`<div class="dash-bar"><span class="small">${t('Drag widgets by their title to move them, or use the arrows. Changes are saved as you go.')}</span><span class="st-space"></span>
            <button type="button" class="btn btn-sm" data-add>${t('+ Add a widget')}</button>
            ${personal ? html`<button type="button" class="btn btn-sm" data-reset>${t('Back to the default dashboard')}</button>` : ''}
            ${layout.canPublish ? html`<button type="button" class="btn btn-sm" data-publish>${t('Make it the default for everyone')}</button>` : ''}</div>`
        : ''}
      ${on.length ? html`<div class="dash-bar filters" role="status"><span class="small">${t('Filtered by')}</span>${on.map(([k, f]) => html`<button type="button" class="tag blue" data-unfilter="${k}" aria-label="${t('Remove the filter {name}', { name: f.label })}">${DIM[k]}: <b>${f.label || '—'}</b> ✕</button>`)}<span class="small muted">${t.n(n, '{n} risk', '{n} risks')}</span><button type="button" class="link small" data-unfilter="">${t('Clear all')}</button></div>` : ''}
      ${data.hidden ? html`<p class="small muted">${t.n(data.hidden, '{n} more register is not shown here.', '{n} more registers are not shown here.')}</p>` : ''}`);
  }
  const refresh = (opts) => {
    widgets.forEach((w) => fill(w, opts));
    drawBar();
  };

  // ---------- arranging ----------
  async function save() {
    try {
      widgets = (await api.put('/api/dashboard', { widgets })).widgets;
      personal = true;
      drawBar();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  const indexOf = (el) => widgets.findIndex((w) => w.id === el.closest('[data-w]').dataset.w);
  function move(from, to) {
    if (from < 0 || to < 0 || from >= widgets.length || to >= widgets.length || from === to) return;
    widgets.splice(to, 0, ...widgets.splice(from, 1));
    drawGrid();
    save();
  }
  async function add() {
    const type = await modal({
      title: t('Add a widget'),
      wide: true,
      body: html`<div class="w-gallery">${Object.entries(WIDGETS).map(([k, w]) => html`<button type="button" class="w-pick" data-type="${k}"><span class="w-ico" aria-hidden="true">${w.icon}</span><span><b>${t(w.label)}</b><span class="small muted">${t(w.help)}</span></span></button>`)}</div>`,
      actions: [{ label: t('Cancel'), value: () => null }],
      onMount: (root, close) => on(root, 'click', '[data-type]', (e, b) => close(b.dataset.type)),
    });
    if (!type) return;
    const w = { id: `w-${Date.now().toString(36)}`, type, size: WIDGETS[type].size, title: '', register: '', settings: {} };
    if (type === 'note' && !(await edit(w, true))) return;
    if (!editing) editing = true;
    widgets.push(w);
    drawGrid();
    save();
    $(`[data-w="${w.id}"]`, grid)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  async function edit(w, isNew = false) {
    const def = WIDGETS[w.type];
    const s = w.settings;
    const has = (o) => def.opts.includes(o);
    const r = await modal({
      title: isNew ? t(def.label) : t('Edit {name}', { name: titleOf(w) }),
      body: html`<form id="wf"><p class="small muted">${t(def.help)}</p>
        <label class="field"><span>${t('Title')}</span><input type="text" name="title" maxlength="80" value="${w.title}" placeholder="${t(def.label)}"></label>
        <div class="grid2"><label class="field"><span>${t('Size')}</span><select name="size">${Object.entries(SIZES).map(([k, l]) => html`<option value="${k}" ${k === w.size ? 'selected' : ''}>${t(l)}</option>`)}</select></label>
          ${['note', 'registers'].includes(w.type) ? '' : html`<label class="field"><span>${t('Register')}</span><select name="register"><option value="">${w.type === 'heatmap' ? t('The one with the most risks') : t('All registers')}</option>${data.registers.map((x) => html`<option value="${x.id}" ${x.id === w.register ? 'selected' : ''}>${x.name}</option>`)}</select></label>`}</div>
        ${has('which') ? html`<label class="field"><span>${t('Assessment shown')}</span><select name="which">${[['current', t('Current risk')], ['inherent', t('Inherent risk')], ['residual', t('Residual risk')]].map(([k, l]) => html`<option value="${k}" ${k === (s.which ?? 'current') ? 'selected' : ''}>${l}</option>`)}</select></label>` : ''}
        ${has('days') ? html`<label class="field"><span>${t('Period')}</span><select name="days">${[30, 90, 180, 365].map((n) => html`<option value="${n}" ${n === (s.days ?? 90) ? 'selected' : ''}>${t('Last {n} days', { n })}</option>`)}</select></label>` : ''}
        ${has('count') ? html`<label class="field"><span>${t('Number of items')}</span><input type="number" name="count" min="3" max="30" value="${s.count ?? 8}"></label>` : ''}
        ${has('metrics') ? html`<fieldset class="field"><legend class="small">${t('Figures shown')}</legend>${Object.entries(METRICS).map(([k, l]) => html`<label class="check"><input type="checkbox" name="metric" value="${k}" ${(s.metrics ?? []).includes(k) ? 'checked' : ''}> ${t(l)}</label>`)}</fieldset>` : ''}
        ${has('text') ? html`<label class="field"><span>${t('Text')}</span><textarea name="text" rows="6" maxlength="4000">${s.text ?? ''}</textarea></label>` : ''}</form>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: isNew ? t('Add') : t('Save'), kind: 'primary', value: (root) => {
        const f = $('#wf', root);
        if (!f.reportValidity()) return false;
        const settings = {};
        if (has('which')) settings.which = f.which.value;
        if (has('days')) settings.days = Number(f.days.value);
        if (has('count')) settings.count = Number(f.count.value);
        if (has('metrics')) settings.metrics = $$('input[name=metric]:checked', f).map((x) => x.value);
        if (has('text')) settings.text = f.text.value;
        return { title: f.title.value.trim(), size: f.size.value, register: f.register?.value ?? '', settings };
      } }],
    });
    if (!r) return false;
    Object.assign(w, r);
    return true;
  }

  // Each number opens the risks or actions behind it.
  function showMetric(id, w) {
    const c = ctxOf(w);
    const list = metricRows(id, c.rows(), c.calc);
    const line = (x) => {
      if (id === 'registers') return html`<li><a href="#/registers/${x.id}"><b>${x.name}</b></a></li>`;
      const row = x.row ?? x;
      const extra = x.a ? x.a.title : x.date ? x.date : '';
      return html`<li><div style="flex:1"><a href="#/registers/${row.reg.id}/risks/${row.r.id}"><b>${row.r.ref}</b> ${row.r.title}</a><span class="dsub">${[row.reg.name, extra].filter(Boolean).join(' · ')}</span></div>${currentResult(row.r) ? chip(currentResult(row.r).band) : ''}</li>`;
    };
    modal({ title: t(METRICS[id]), body: list.length ? html`<ul class="dlist">${list.slice(0, 100).map(line)}</ul>` : html`<p class="muted">${t('Nothing here.')}</p>`, actions: [{ label: t('Close'), value: () => null }], onMount: (root, close) => on(root, 'click', 'a[href]', () => close(null)) });
  }

  // ---------- events ----------
  $('#dash-edit').addEventListener('click', () => {
    editing = !editing;
    drawGrid();
  });
  on(view, 'click', '[data-add]', add);
  on(view, 'click', '[data-unfilter]', (e, b) => {
    if (b.dataset.unfilter) delete filters[b.dataset.unfilter];
    else filters = {};
    refresh();
  });
  on(view, 'click', '[data-reset]', async () => {
    if (!(await confirmBox(t('Replace your dashboard with the default one? Your arrangement is lost.'), { okLabel: t('Replace') }))) return;
    const r = await api.del('/api/dashboard');
    widgets = r.widgets;
    personal = false;
    drawGrid();
  });
  on(view, 'click', '[data-publish]', async () => {
    if (!(await confirmBox(t('Show this arrangement to everyone who has not arranged their own dashboard? Each person still sees only the registers shared with them.'), { okLabel: t('Make it the default') }))) return;
    try {
      await api.put('/api/dashboard/default', { widgets });
      toast(t('This is now the default dashboard.'));
    } catch (e) {
      toast(e.message, 'error');
    }
  });
  on(grid, 'click', '[data-mv]', (e, b) => {
    const i = indexOf(b);
    const id = widgets[i].id;
    move(i, i + Number(b.dataset.mv));
    ($(`[data-w="${id}"] [data-mv="${b.dataset.mv}"]:not(:disabled)`, grid) ?? $(`[data-w="${id}"] [data-mv]:not(:disabled)`, grid))?.focus();
  });
  on(grid, 'click', '[data-size]', (e, b) => {
    const w = widgets[indexOf(b)];
    const keys = Object.keys(SIZES);
    w.size = keys[(keys.indexOf(w.size) + 1) % keys.length];
    drawGrid();
    save();
    $(`[data-w="${w.id}"] [data-size]`, grid)?.focus();
  });
  on(grid, 'click', '[data-edit]', async (e, b) => {
    const w = widgets[indexOf(b)];
    if (!(await edit(w))) return;
    drawGrid();
    save();
  });
  on(grid, 'click', '[data-del]', (e, b) => {
    const [w] = widgets.splice(indexOf(b), 1);
    drawGrid();
    save();
    toast(t('{name} removed. Add it again from "Add a widget".', { name: titleOf(w) }), 'info');
  });
  on(grid, 'click', '[data-metric]', (e, b) => showMetric(b.dataset.metric, widgets[indexOf(b)]));
  on(grid, 'click', '[data-f]', (e, b) => {
    if (editing) return;
    const { f: dim, v: value, l: label } = b.dataset;
    if (filters[dim]?.value === value) delete filters[dim];
    else filters[dim] = { value, label, ...(dim === 'cell' ? { register: b.dataset.reg, refs: b.dataset.refs.split(',') } : {}) };
    refresh();
    $(`[data-w="${b.closest('[data-w]')?.dataset.w}"] [data-f="${dim}"][data-v="${CSS.escape(value)}"]`, grid)?.focus({ preventScroll: true });
  });
  grid.addEventListener('change', async (e) => {
    const el = e.target.closest('select[data-action]');
    if (!el) return;
    el.disabled = true;
    try {
      const r = await api.put(`/api/risks/${el.dataset.risk}/actions/${el.dataset.action}`, { status: el.value });
      for (const reg of data.registers) for (const x of reg.risks) if (x.id === el.dataset.risk) Object.assign(x, r);
      rows = portfolioRows(data.registers);
      toast(t('Action updated'));
      refresh();
    } catch (x) {
      toast(x.message, 'error');
      reload();
    }
  });

  // Drag a widget by its title, with a mouse, pen or finger (the arrows do the same from the keyboard).
  let drag = null;
  const clearDrag = () => {
    drag?.el.classList.remove('dragging');
    $$('.drop-here', grid).forEach((x) => x.classList.remove('drop-here'));
    drag = null;
  };
  grid.addEventListener('pointerdown', (e) => {
    const head = e.target.closest('.dw > header');
    if (!editing || !head || e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault(); // no text selection
    drag = { el: head.parentElement, id: head.parentElement.dataset.w, x: e.clientX, y: e.clientY, over: null, moved: false };
    head.setPointerCapture(e.pointerId);
  });
  grid.addEventListener('pointermove', (e) => {
    if (!drag || (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6)) return;
    drag.moved = true;
    drag.el.classList.add('dragging');
    // Near the top or bottom of the window, scroll so far widgets can be reached.
    if (e.clientY < 90) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - 50) window.scrollBy(0, 14);
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-w]') ?? null;
    if (over === drag.over) return;
    drag.over?.classList.remove('drop-here');
    drag.over = over === drag.el ? null : over;
    drag.over?.classList.add('drop-here');
  });
  grid.addEventListener('pointerup', () => {
    if (!drag) return;
    const { id, over } = drag;
    clearDrag();
    if (over) move(widgets.findIndex((w) => w.id === id), widgets.findIndex((w) => w.id === over.dataset.w));
  });
  grid.addEventListener('pointercancel', clearDrag);

  // ---------- live ----------
  let timer;
  async function reload() {
    try {
      data = await api.get('/api/portfolio');
      rows = portfolioRows(data.registers);
      refresh({ flash: true });
    } catch {
      /* the next event tries again */
    }
  }
  const soon = (d) => {
    if (d?.byId && d.byId === me.id && d.action !== 'created') return;
    clearTimeout(timer);
    timer = setTimeout(reload, 700);
  };
  for (const type of ['risk', 'register', 'comment', 'analysis']) liveScoped(type, soon);
  onLeave(() => clearTimeout(timer));
  drawGrid();
}

function greeting(name) {
  const h = new Date().getHours();
  return h < 12 ? t('Good morning, {name}', { name }) : h < 18 ? t('Good afternoon, {name}', { name }) : t('Good evening, {name}', { name });
}
