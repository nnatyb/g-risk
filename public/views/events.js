// The event log (who did what, from where, and what changed) and the log servers it is sent to.
import { api } from '../lib/api.js';
import { html, raw, mount, $, $$, on, toast, modal, confirmBox, download } from '../lib/dom.js';
import { liveScoped, timeAgo, avatar, setQuery, onLeave } from '../lib/shell.js';
import { createPager } from '../lib/pager.js';
import { badge, connectionFields, connectionValues, bindConnection, setupSteps, gallery, bindGallerySearch } from '../lib/connect-ui.js';
import { t, getLang } from '../lib/i18n.js';
import { EVENT_CATEGORIES, EVENT_ACTIONS, EVENT_ENTITIES, SEVERITIES, CHANGE_LABELS, LOG_TARGETS, logTargetById } from '/core/eventlog.js';

// A quiet gray for the ordinary, then the status colors; each severity also has its own sign.
const SEV = { info: ['#7b8794', '·'], notice: ['#2f6fdb', 'i'], warning: ['#c77700', '!'], error: ['#b42318', '‼'] };
const sevTag = (s) => html`<span class="sev" style="--c:${SEV[s]?.[0] ?? '#7b8794'}" title="${t(SEVERITIES[s]?.label ?? s)}"><i aria-hidden="true">${SEV[s]?.[1] ?? '·'}</i><span class="sr-only">${t(SEVERITIES[s]?.label ?? s)}</span></span>`;
const actionLabel = (a) => t(EVENT_ACTIONS[a] ?? a);
const entityLabel = (a) => t(EVENT_ENTITIES[a] ?? a);
const when = (at) => new Date(at).toLocaleString(t.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const fieldLabel = (f) => (CHANGE_LABELS[f] ? t(CHANGE_LABELS[f]) : f.replace(/^(data|tech|valuation|inherent|residual)\./, (m, p) => `${{ inherent: t('Inherent'), residual: t('Residual') }[p] ?? ''} `).trim());
const DAY = 86400_000;
const RANGES = { 1: 'Last 24 hours', 7: '7 days', 30: '30 days', 90: '90 days', 0: 'Everything' };
const rangeLabel = (k) => ({ 1: t('Last 24 hours'), 7: t('7 days'), 30: t('30 days'), 90: t('90 days'), 0: t('Everything') })[k];

// ---------- event log ----------
export async function eventsPage(view, query = {}) {
  const info = await api.get('/api/admin/events/settings');
  const f = { days: Object.hasOwn(RANGES, query.days) ? Number(query.days) : 7, category: query.category ?? '', severity: query.severity ?? '', user_id: query.user_id ?? '', entity: '', q: query.q ?? '', from: '', to: '' };
  let data = null;
  let live = true;
  let newest = null;
  const pager = createPager('events', () => load());

  mount(view, html`<div class="page-head"><div><h1>${t('Event log')}</h1><p>${t('Who did what, when and from where, with the values before and after. Each event is sealed with the one before it, so a change made behind the back of CYPHER-Risk shows.')}</p></div>
      <div class="actions"><button class="btn" id="ev-verify">🛡 ${t('Check integrity')}</button><button class="btn" id="ev-export">${t('Export…')}</button><button class="btn" id="ev-keep">${t('Retention')}</button><a class="btn primary" href="#/admin/siem">${info.targets ? t.n(info.targets, '{n} log server', '{n} log servers') : t('Send to a log server')}</a></div></div>
    <div id="ev-check" aria-live="polite"></div>
    <div class="toolbar">
      <span class="seg" role="group" aria-label="${t('Period')}">${['1', '7', '30', '90', '0'].map((k) => html`<button type="button" data-days="${k}" aria-pressed="${f.days === Number(k)}">${rangeLabel(k)}</button>`)}</span>
      <input type="search" id="ev-q" aria-label="${t('Search the events…')}" placeholder="${t('Search the events…')}" value="${f.q}">
      <select id="ev-sev" aria-label="${t('Severity')}"><option value="">${t('All severities')}</option>${Object.entries(SEVERITIES).map(([k, v]) => html`<option value="${k}" ${f.severity === k ? 'selected' : ''}>${t(v.label)}</option>`)}</select>
      <select id="ev-who" aria-label="${t('Person')}"><option value="">${t('Everyone')}</option>${info.people.map((u) => html`<option value="${u.id}" ${f.user_id === u.id ? 'selected' : ''}>${u.name}</option>`)}</select>
      <span style="flex:1"></span>
      <button type="button" class="btn live-btn" id="ev-live" aria-pressed="true"><i aria-hidden="true"></i>${t('Live')}</button>
    </div>
    <div class="dash-bar" id="ev-cats"></div>
    <div class="card" id="ev-chart"></div>
    <div id="ev-list"></div>`);

  const params = () => {
    const p = new URLSearchParams();
    for (const k of ['category', 'severity', 'user_id', 'entity', 'q']) if (f[k]) p.set(k, f[k]);
    const from = f.from || (f.days ? new Date(Date.now() - f.days * DAY).toISOString() : '');
    if (from) p.set('from', from);
    if (f.to) p.set('to', f.to);
    return p;
  };
  let seq = 0;
  async function load() {
    const mine = ++seq;
    const p = params();
    p.set('limit', pager.size);
    p.set('offset', pager.offset);
    p.set('offset_min', -new Date().getTimezoneOffset());
    const r = await api.get(`/api/admin/events?${p}`);
    if (mine !== seq || !$('#ev-list')) return;
    data = r;
    pager.setTotal(r.total);
    if (pager.offset >= r.total && r.total) return load();
    draw();
  }
  const reset = () => {
    pager.reset();
    newest = null;
    setQuery({ days: f.days === 7 ? '' : f.days, category: f.category, severity: f.severity, user_id: f.user_id, q: f.q });
    return load();
  };

  function draw() {
    const counts = new Map(data.categories.map((c) => [c.id, c.n]));
    mount($('#ev-cats'), html`${Object.entries(EVENT_CATEGORIES).filter(([id]) => counts.get(id) || f.category === id).map(([id, c]) => html`<button type="button" class="tag ${f.category === id ? 'blue' : ''}" data-cat="${id}" aria-pressed="${f.category === id}"><span aria-hidden="true">${c.icon}</span> ${t(c.label)} <b>${t.num(counts.get(id) ?? 0)}</b></button>`)}${f.entity ? html`<button type="button" class="tag blue" data-off="entity">${entityLabel(f.entity)} ✕</button>` : ''}${f.from ? html`<button type="button" class="tag blue" data-off="time">${t('From {from} to {to}', { from: when(f.from), to: when(f.to) })} ✕</button>` : ''}`);
    mount($('#ev-chart'), chart());
    const top = pager.page === 1 ? newest : null;
    mount($('#ev-list'), data.items.length
      ? html`${pager.bar('top')}<div class="table-wrap"><table class="data events"><thead><tr><th style="width:30px"><span class="sr-only">${t('Severity')}</span></th><th>${t('When')}</th><th>${t('Who')}</th><th>${t('What')}</th><th>${t('Details')}</th><th>${t('Address')}</th></tr></thead><tbody>
        ${data.items.map((e) => html`<tr class="row-link ${top !== null && e.id > top ? 'fresh' : ''}" data-ev="${e.id}" tabindex="0">
          <td>${sevTag(e.severity)}</td><td class="small nowrap" title="${e.at}">${when(e.at)}</td>
          <td class="small nowrap">${e.actor ? html`${avatar(e.actor, e.user_id ?? e.actor, 'sm')} ${e.actor}` : html`<span class="muted">${e.entity === 'auth' && e.entity_id ? t('tried: {name}', { name: e.entity_id }) : t('system')}</span>`}</td>
          <td class="small"><b>${actionLabel(e.action)}</b><div class="muted">${entityLabel(e.entity)}</div></td>
          <td class="small">${e.summary}${e.changes.length ? html`<div class="chg">${e.changes.slice(0, 2).map((c) => html`<span>${fieldLabel(c.field)}: <s>${c.from || '—'}</s> → <b>${c.to || '—'}</b></span>`)}${e.changes.length > 2 ? html`<span class="muted">+${e.changes.length - 2}</span>` : ''}</div>` : ''}</td>
          <td class="small mono">${e.ip}</td></tr>`)}</tbody></table></div>${pager.bar('bottom')}`
      : html`<div class="card empty"><h3>${t('No event matches')}</h3><p><button type="button" class="btn" id="ev-clear">${t('Clear the filters')}</button></p></div>`);
    if (pager.page === 1) newest = Math.max(newest ?? 0, data.items[0]?.id ?? 0);
  }

  // One column per hour or per day, its parts by severity. A click narrows the list to it.
  let cols = [];
  function chart() {
    const step = data.by === 'hour' ? 3600_000 : DAY;
    const len = data.by === 'hour' ? 13 : 10;
    const first = data.buckets[0]?.t;
    if (!first) return html`<p class="muted small">${t('Nothing happened in this period.')}</p>`;
    // Hours and days are the reader's own.
    const shift = -new Date().getTimezoneOffset() * 60_000;
    const parse = (k) => Date.parse(len === 13 ? `${k}:00:00Z` : `${k}T00:00:00Z`) - shift;
    const keyOf = (x) => new Date(x + shift).toISOString().slice(0, len);
    const end = Math.min(Date.now(), f.to ? Date.parse(f.to) - 1 : Date.now());
    const start = Math.max(parse(first), end - 400 * step);
    const by = new Map();
    for (const b of data.buckets) (by.get(b.t) ?? by.set(b.t, {}).get(b.t))[b.severity] = b.n;
    cols = [];
    for (let x = parse(keyOf(f.from ? Date.parse(f.from) : f.days ? Date.now() - f.days * DAY : start)); x <= end; x += step) {
      if (x < end - 400 * step) continue;
      const v = by.get(keyOf(x)) ?? {};
      cols.push({ at: x, v, n: Object.values(v).reduce((a, b) => a + b, 0) });
    }
    const max = Math.max(1, ...cols.map((c) => c.n));
    const name = (x) => new Date(x).toLocaleString(t.locale, data.by === 'hour' ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });
    const keys = Object.keys(SEVERITIES);
    return html`<div class="card-head" style="margin:0 0 6px"><b>${t.n(data.total, '{n} event', '{n} events')}</b><span class="seg-key" style="margin:0">${keys.map((k) => html`<span class="small"><i style="background:${SEV[k][0]}" aria-hidden="true">${SEV[k][1]}</i>${t(SEVERITIES[k].label)}</span>`)}</span></div>
      <div class="hist"><span class="hist-max small muted" aria-hidden="true">${t.num(max)}</span><div class="hist-cols">${cols.map((c, i) => html`<button type="button" data-col="${i}" ${c.n ? '' : raw('disabled')} aria-label="${name(c.at)}: ${t.n(c.n, '{n} event', '{n} events')}">${[...keys].reverse().filter((k) => c.v[k]).map((k) => html`<i style="height:${Math.max(2, (c.v[k] / max) * 100)}%;background:${SEV[k][0]}"></i>`)}</button>`)}</div><div class="ltip" hidden></div></div>
      <div class="hist-x small muted" aria-hidden="true"><span>${name(cols[0].at)}</span>${cols.length > 2 ? html`<span>${name(cols[Math.floor(cols.length / 2)].at)}</span>` : ''}<span>${name(cols.at(-1).at)}</span></div>`;
  }
  const hist = $('#ev-chart');
  const tip = (b) => {
    const el = $('.ltip', hist);
    const c = cols[Number(b.dataset.col)];
    el.hidden = false;
    el.innerHTML = String(html`<b>${b.getAttribute('aria-label')}</b>${Object.keys(SEVERITIES).filter((k) => c.v[k]).map((k) => html`<div><i class="lk" style="background:${SEV[k][0]}"></i>${t(SEVERITIES[k].label)} <b>${c.v[k]}</b></div>`)}`);
    const left = b.offsetLeft;
    el.style.left = `${left > hist.clientWidth / 2 ? left - el.offsetWidth - 8 : left + b.offsetWidth + 8}px`;
  };
  on(hist, 'mouseover', '[data-col]', (e, b) => tip(b));
  on(hist, 'focusin', '[data-col]', (e, b) => tip(b));
  hist.addEventListener('mouseleave', () => $('.ltip', hist) && ($('.ltip', hist).hidden = true));
  on(hist, 'click', '[data-col]', (e, b) => {
    const c = cols[Number(b.dataset.col)];
    f.from = new Date(c.at).toISOString();
    f.to = new Date(c.at + (data.by === 'hour' ? 3600_000 : DAY)).toISOString();
    reset();
  });

  on(view, 'click', '[data-days]', (e, b) => {
    f.days = Number(b.dataset.days);
    f.from = f.to = '';
    $$('[data-days]', view).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    reset();
  });
  on(view, 'click', '[data-cat]', (e, b) => {
    f.category = f.category === b.dataset.cat ? '' : b.dataset.cat;
    reset();
  });
  on(view, 'click', '[data-off]', (e, b) => {
    if (b.dataset.off === 'time') f.from = f.to = '';
    else f[b.dataset.off] = '';
    reset();
  });
  on(view, 'click', '#ev-clear', () => {
    Object.assign(f, { category: '', severity: '', user_id: '', entity: '', q: '', from: '', to: '' });
    for (const id of ['#ev-q', '#ev-sev', '#ev-who']) $(id).value = '';
    reset();
  });
  $('#ev-sev').addEventListener('change', (e) => ((f.severity = e.target.value), reset()));
  $('#ev-who').addEventListener('change', (e) => ((f.user_id = e.target.value), reset()));
  let typing;
  $('#ev-q').addEventListener('input', (e) => {
    clearTimeout(typing);
    typing = setTimeout(() => ((f.q = e.target.value.trim()), reset()), 250);
  });
  pager.bind($('#ev-list'));

  // Live: new events appear by themselves while the first page is shown.
  let wait;
  liveScoped('log', () => {
    if (!live || pager.page !== 1 || f.to || document.querySelector('.modal-back')) return;
    clearTimeout(wait);
    wait = setTimeout(load, 400);
  });
  onLeave(() => (clearTimeout(wait), clearTimeout(typing)));
  $('#ev-live').addEventListener('click', (e) => {
    live = !live;
    e.currentTarget.setAttribute('aria-pressed', String(live));
    if (live) load();
  });

  const open = (id) => {
    const e = data.items.find((x) => x.id === Number(id));
    if (e) eventDialog(e, (k, v) => {
      f[k] = v;
      if (k === 'user_id') $('#ev-who').value = v;
      if (k === 'q') $('#ev-q').value = v;
      reset();
    });
  };
  on($('#ev-list'), 'click', '[data-ev]', (e, tr) => open(tr.dataset.ev));
  $('#ev-list').addEventListener('keydown', (e) => e.key === 'Enter' && e.target.dataset?.ev && open(e.target.dataset.ev));

  $('#ev-verify').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      const r = await api.post('/api/admin/events/verify');
      mount($('#ev-check'), r.ok
        ? html`<div class="note">✓ ${t.n(r.checked, '{n} event checked: none was changed or removed.', '{n} events checked: none was changed or removed.')} <span class="small muted">${t('To prove it to others, send the events to a log server: the copy there cannot be changed from here.')}</span></div>`
        : html`<div class="note danger"><b>✗ ${r.reason === 'missing' ? t('Events are missing at the end of the log.') : t('The log was changed outside CYPHER-Risk.')}</b> ${r.reason === 'missing' ? '' : t('The first event that does not fit is number {n}, dated {date}.', { n: r.broken, date: when(r.at) })} ${t('Compare with the copy of your log server, or with a daily copy of the database.')}</div>`);
    } catch (x) {
      toast(x.message, 'error');
    }
    b.disabled = false;
  });
  $('#ev-export').addEventListener('click', async () => {
    const fmt = await modal({
      title: t('Export the events shown'),
      body: html`<p>${t('The file contains the events that match the current filters ({n}).', { n: t.num(data?.total ?? 0) })}</p>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: 'CEF', value: () => 'cef' }, { label: 'JSON', value: () => 'json' }, { label: t('CSV (Excel)'), kind: 'primary', value: () => 'csv' }],
    });
    if (!fmt) return;
    const p = params();
    p.set('format', fmt);
    p.set('lang', getLang());
    download(`/api/admin/events/export?${p}`);
  });
  $('#ev-keep').addEventListener('click', async () => {
    const days = await modal({
      title: t('How long to keep events'),
      body: html`<label class="field"><span>${t('Keep events for')}</span><select id="keep">${[0, 90, 180, 365, 730, 1825, 3650].map((n) => html`<option value="${n}" ${n === info.keepDays ? 'selected' : ''}>${n === 0 ? t('Ever') : n < 365 ? t('{n} days', { n }) : t.n(n / 365, '{n} year', '{n} years')}</option>`)}</select></label>
        <p class="small muted">${t('{n} events are stored, the oldest from {date}.', { n: t.num(info.total), date: info.oldest ? new Date(info.oldest).toLocaleDateString(t.locale) : '—' })}</p>
        <p class="help">${t('Older events are deleted for good. An event that still waits for a log server is kept until it has been sent.')}</p>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Save'), kind: 'primary', value: (root) => Number($('#keep', root).value) }],
    });
    if (days === null || days === info.keepDays) return;
    if (days && !(await confirmBox(t('Delete the events older than {n} days now, and every day from now on?', { n: days }), { okLabel: t('Delete old events'), danger: true }))) return;
    await api.put('/api/admin/events/settings', { keepDays: days });
    info.keepDays = days;
    toast(t('Saved'));
    load();
  });
  await load();
}

function eventDialog(e, filter) {
  const json = JSON.stringify({ ...e, category: e.category }, null, 2);
  return modal({
    title: `${actionLabel(e.action)} · ${entityLabel(e.entity)}`,
    wide: true,
    body: html`<table class="data"><tbody>
        <tr><th>${t('When')}</th><td>${new Date(e.at).toLocaleString(t.locale)} <span class="small muted">(${timeAgo(e.at)})</span></td></tr>
        <tr><th>${t('Who')}</th><td>${e.actor ?? t('system')} ${e.user_id ? html`<button type="button" class="link small" data-f="user_id" data-v="${e.user_id}">${t('Everything they did')}</button>` : ''}</td></tr>
        <tr><th>${t('Address')}</th><td>${e.ip ? html`<span class="mono">${e.ip}</span> <button type="button" class="link small" data-f="q" data-v="${e.ip}">${t('Everything from this address')}</button>` : '—'}</td></tr>
        <tr><th>${t('Severity')}</th><td>${sevTag(e.severity)} ${t(SEVERITIES[e.severity]?.label ?? e.severity)}</td></tr>
        ${e.summary ? html`<tr><th>${t('Details')}</th><td>${e.summary}</td></tr>` : ''}
        ${e.register_name ? html`<tr><th>${t('Register')}</th><td>${e.register_name}</td></tr>` : ''}
        ${e.entity_id ? html`<tr><th>${t('Object')}</th><td><span class="mono small">${e.entity_id}</span> <button type="button" class="link small" data-f="q" data-v="${e.entity_id}">${t('Its whole history')}</button></td></tr>` : ''}
        <tr><th>${t('Fingerprint')}</th><td class="mono small">#${e.id} · ${e.hash}…</td></tr></tbody></table>
      ${e.changes.length ? html`<h3 style="margin-top:16px">${t('What changed')}</h3><div class="table-wrap"><table class="data"><thead><tr><th>${t('Field')}</th><th>${t('Before')}</th><th>${t('After')}</th></tr></thead><tbody>${e.changes.map((c) => html`<tr><td class="small"><b>${fieldLabel(c.field)}</b></td><td class="small">${c.from || '—'}</td><td class="small">${c.to || '—'}</td></tr>`)}</tbody></table></div>` : ''}
      <details style="margin-top:12px"><summary class="small">${t('Raw event (JSON)')}</summary><pre class="mono small code">${json}</pre></details>`,
    onMount: (root, close) =>
      on(root, 'click', '[data-f]', (x, b) => {
        close(null);
        filter(b.dataset.f, b.dataset.v);
      }),
    actions: [{ label: t('Close'), kind: 'primary', value: () => true }],
  });
}

// ---------- log servers ----------
export async function siemPage(view) {
  let targets = await api.get('/api/admin/log-targets');
  mount(view, html`<div class="page-head"><div><h1>${t('Log servers (SIEM)')}</h1><p>${t('Send every event to the platform your security team watches. CYPHER-Risk connects to it directly, from this server. When it does not answer, events wait here and go out later, in order.')}</p></div>
      <div class="actions"><a class="btn" href="#/admin/events">${t('Event log')}</a></div></div>
    <div id="targets"></div>
    <div class="card"><div class="card-head"><h2>${t('Add a log server')}</h2><input type="search" id="plat-q" aria-label="${t('Search a platform…')}" placeholder="${t('Search a platform…')}" style="max-width:240px"></div>
      <div id="plats">${gallery(LOG_TARGETS)}</div></div>`);
  const draw = () =>
    mount($('#targets'), targets.length
      ? html`<h2>${t('Connected log servers')}</h2><div class="cards conn-cards">${targets.map((x) => {
          const def = logTargetById.get(x.kind);
          const where = x.config.url || (x.config.host ? `${x.config.protocol}://${x.config.host}:${x.config.port}` : x.file);
          return html`<div class="tile conn" data-id="${x.id}"><div class="conn-head">${badge(def)}<div><h3>${x.name}</h3><div class="meta brk">${where}</div></div></div>
            <div>${!x.enabled ? html`<span class="tag amber">${t('Paused')}</span>` : x.last_error ? html`<span class="tag red">✗ ${t('Not answering')}</span><div class="small err-text">${x.last_error}</div>` : x.waiting ? html`<span class="tag blue">${t('Sending…')}</span>` : html`<span class="tag green">✓ ${t('Up to date')}</span>`} ${x.waiting ? html`<span class="small">${t.n(x.waiting, '{n} event waiting', '{n} events waiting')}</span>` : ''}</div>
            <div class="small muted">${t('{n} sent', { n: t.num(x.sent) })}${x.last_sent ? ` · ${t('last {time}', { time: timeAgo(x.last_sent) })}` : ''} · ${x.config.minSeverity === 'info' ? t('every severity') : t('{severity} and above', { severity: t(SEVERITIES[x.config.minSeverity].label) })}${x.config.categories?.length ? ` · ${x.config.categories.map((c) => t(EVENT_CATEGORIES[c].label)).join(', ')}` : ''}</div>
            <div class="actions"><button class="btn btn-sm primary" data-act="test">${t('Send a test event')}</button><button class="btn btn-sm" data-act="edit">${t('Settings')}</button><button class="btn btn-sm" data-act="pause">${x.enabled ? t('Pause') : t('Resume')}</button><button class="btn btn-sm danger" data-act="del">${t('Remove')}</button></div></div>`;
        })}</div>`
      : html`<div class="card empty"><h3>${t('No log server yet')}</h3><p>${t('Choose yours below. You can send a test event before saving.')}</p></div>`);
  const reload = async () => {
    targets = await api.get('/api/admin/log-targets');
    if ($('#targets')) draw();
  };
  draw();
  bindGallerySearch($('#plat-q'), $('#plats'));
  on($('#plats'), 'click', '[data-kind]', async (e, b) => {
    if (await targetDialog(logTargetById.get(b.dataset.kind))) {
      await reload();
      $('#targets').scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  });
  on($('#targets'), 'click', '[data-act]', async (e, b) => {
    const x = targets.find((y) => y.id === b.closest('[data-id]').dataset.id);
    try {
      if (b.dataset.act === 'test') {
        b.disabled = true;
        const r = await api.post('/api/admin/log-targets/test', { id: x.id });
        toast(r.message, r.ok ? undefined : 'error');
        b.disabled = false;
      } else if (b.dataset.act === 'edit') (await targetDialog(logTargetById.get(x.kind), x)) && (await reload());
      else if (b.dataset.act === 'pause') {
        await api.put(`/api/admin/log-targets/${x.id}`, { enabled: !x.enabled });
        await reload();
      } else if (await confirmBox(t('Stop sending events to {name}? What it already received stays there.', { name: x.name }), { okLabel: t('Remove'), danger: true })) {
        await api.del(`/api/admin/log-targets/${x.id}`);
        await reload();
      }
    } catch (err) {
      b.disabled = false;
      toast(err.message, 'error');
    }
  });
  // The state follows the events as they go out.
  let wait;
  const soon = () => {
    clearTimeout(wait);
    wait = setTimeout(() => document.querySelector('.modal-back') || reload().catch(() => {}), 1200);
  };
  liveScoped('log', soon);
  const every = setInterval(() => targets.some((x) => x.enabled && x.waiting) && soon(), 5000);
  onLeave(() => (clearInterval(every), clearTimeout(wait)));
}

function targetDialog(def, x = null) {
  const c = x?.config ?? {};
  const body = (root) => {
    const f = $('#tf', root);
    const cats = $$('[data-c]:checked', f).map((y) => y.dataset.c);
    return { id: x?.id, kind: def.id, name: f.elements.name.value, config: { ...connectionValues(def, f), minSeverity: f.minSeverity.value, categories: cats.length === Object.keys(EVENT_CATEGORIES).length ? [] : cats }, history: f.history?.checked };
  };
  return modal({
    title: x ? t('Settings of {name}', { name: x.name }) : t('Send events to {name}', { name: t(def.label) }),
    wide: true,
    body: html`<form id="tf" autocomplete="off">${setupSteps(def)}
      ${def.rules ? html`<p><a class="btn btn-sm" href="/api/admin/log-targets/wazuh-rules" download>⇩ ${t('Download the Wazuh rules')}</a></p>` : ''}
      <label class="field"><span>${t('Name of this connection')}</span><input type="text" name="name" value="${x?.name ?? t(def.label)}" maxlength="100"></label>
      ${def.fields.length ? connectionFields(def, c) : ''}
      <h3 style="margin-top:16px">${t('What to send')}</h3>
      <div class="grid2"><label class="field"><span>${t('From this severity')}</span><select name="minSeverity">${Object.entries(SEVERITIES).map(([k, v]) => html`<option value="${k}" ${k === (c.minSeverity ?? 'info') ? 'selected' : ''}>${t(v.label)}</option>`)}</select></label></div>
      <div class="check-grid">${Object.entries(EVENT_CATEGORIES).map(([k, v]) => html`<label class="check"><input type="checkbox" data-c="${k}" ${!c.categories?.length || c.categories.includes(k) ? 'checked' : ''}> ${t(v.label)}</label>`)}</div>
      ${x ? '' : html`<label class="check" style="margin-top:12px"><input type="checkbox" name="history"> ${t('Also send the events recorded so far')}</label>`}
      <p class="help">${t('Events contain names, network addresses, titles of risks and assets, and the values that changed. They never contain passwords or keys.')}</p>
      <div id="tf-out" aria-live="polite"></div></form>`,
    onMount: (root) => def.fields.length && bindConnection(def, $('#tf', root)),
    actions: [
      { label: t('Cancel'), value: () => null },
      {
        label: t('Send a test event'),
        value: async (root) => {
          const out = $('#tf-out', root);
          mount(out, html`<p class="muted"><span class="spin" aria-hidden="true"></span> ${t('Contacting {name}…', { name: t(def.label) })}</p>`);
          const r = await api.post('/api/admin/log-targets/test', body(root)).catch((e) => ({ ok: false, message: e.message }));
          mount(out, r.ok ? html`<div class="note">✓ ${r.message}</div>` : html`<div class="err-list">✗ ${r.message}</div>`);
          out.scrollIntoView({ block: 'nearest' });
          return false;
        },
      },
      {
        label: t('Save'),
        kind: 'primary',
        value: async (root) => {
          try {
            const r = x ? await api.put(`/api/admin/log-targets/${x.id}`, body(root)) : await api.post('/api/admin/log-targets', body(root));
            toast(t('Saved'));
            return r;
          } catch (e) {
            mount($('#tf-out', root), html`<div class="err-list">✗ ${e.message}</div>`);
            return false;
          }
        },
      },
    ],
  });
}
