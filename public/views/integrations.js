// Integrations: asset platforms (CMDB, ITSM) that fill the asset registers. Also the setup dialog used from the
// asset registers.
import { api } from '../lib/api.js';
import { html, mount, $, $$, on, toast, modal, confirmBox } from '../lib/dom.js';
import { liveScoped } from '../lib/shell.js';
import { badge, connectionFields, connectionValues, bindConnection, setupSteps, gallery, bindGallerySearch, sourceState, applyProgress, countsText } from '../lib/connect-ui.js';
import { t } from '../lib/i18n.js';
import { CONNECTORS, CONNECTOR_GROUPS, connectorById, SCHEDULES, MISSING, CONFLICT } from '/core/connectors.js';

export async function integrationsPage(view, query = {}) {
  let sources = await api.get('/api/admin/asset-sources');
  mount(view, html`<div class="page-head"><div><h1>${t('Integrations')}</h1><p>${t('Fill your asset registers from the CMDB or ITSM platform you already have. CYPHER-Risk only reads from it, keeps the assets up to date, and never overwrites what people value or decide here.')}</p></div>
      <div class="actions"><a class="btn" href="#/admin/siem">${t('Send events to a log server')}</a></div></div>
    <div id="connected"></div>
    <div class="card"><div class="card-head"><h2>${t('Connect a platform')}</h2><input type="search" id="plat-q" aria-label="${t('Search a platform…')}" placeholder="${t('Search a platform…')}" style="max-width:240px"></div>
      <div id="plats">${gallery(CONNECTORS, CONNECTOR_GROUPS)}</div></div>`);

  const draw = () => {
    mount($('#connected'), sources.length
      ? html`<h2>${t('Connected platforms')}</h2><div class="cards conn-cards">${sources.map((s) => {
          const def = connectorById.get(s.kind);
          return html`<div class="tile conn" data-id="${s.id}">
            <div class="conn-head">${badge(def)}<div><h3>${s.name}</h3><div class="meta">${t(def.label)} → <a href="#/assets/${s.register_id}">${s.register_name}</a></div></div>${s.enabled ? '' : html`<span class="tag amber">${t('Paused')}</span>`}</div>
            <div data-state>${sourceState(s)}</div>
            <div class="small"><a href="#/assets/${s.register_id}?source=${s.id}">${t.n(s.assets, '{n} asset', '{n} assets')}</a>${s.missing ? html` · <a class="warn-text" href="#/assets/${s.register_id}?missing=1">${t('{n} no longer there', { n: s.missing })}</a>` : ''} · ${s.every && s.enabled ? html`${t(SCHEDULES[s.every])}${s.next ? html` <span class="muted">(${t('next: {time}', { time: new Date(s.next).toLocaleString(t.locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) })})</span>` : ''}` : t('Only when asked')}</div>
            <div class="actions"><button class="btn btn-sm primary" data-act="sync" ${s.progress ? 'disabled' : ''}>⟳ ${t('Synchronize now')}</button><button class="btn btn-sm" data-act="edit">${t('Settings')}</button><button class="btn btn-sm" data-act="runs">${t('History')}</button><button class="btn btn-sm" data-act="pause">${s.enabled ? t('Pause') : t('Resume')}</button><button class="btn btn-sm danger" data-act="del">${t('Disconnect')}</button></div></div>`;
        })}</div>`
      : html`<div class="card empty"><h3>${t('No platform connected yet')}</h3><p>${t('Choose yours below: you test the connection and see a sample before anything is saved.')}</p></div>`);
  };
  const reload = async () => {
    sources = await api.get('/api/admin/asset-sources');
    draw();
  };
  draw();

  bindGallerySearch($('#plat-q'), $('#plats'));
  on($('#plats'), 'click', '[data-kind]', async (e, b) => {
    if (await connectDialog({ kind: b.dataset.kind })) {
      await reload();
      $('#connected').scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  });
  on($('#connected'), 'click', '[data-act]', async (e, b) => {
    const s = sources.find((x) => x.id === b.closest('[data-id]').dataset.id);
    try {
      if (b.dataset.act === 'sync') {
        await api.post(`/api/asset-sources/${s.id}/sync`);
        s.progress ??= { step: 'reading', read: 0 };
        draw();
      } else if (b.dataset.act === 'edit') {
        if (await connectDialog({ source: s })) await reload();
      } else if (b.dataset.act === 'runs') await runsDialog(s);
      else if (b.dataset.act === 'pause') {
        await api.put(`/api/admin/asset-sources/${s.id}`, { enabled: !s.enabled });
        await reload();
      } else if (await confirmBox(t('Disconnect {name}? Its assets stay in the register, with their risks, but are no longer updated.', { name: s.name }), { okLabel: t('Disconnect'), danger: true })) {
        await api.del(`/api/admin/asset-sources/${s.id}`);
        await reload();
      }
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  liveScoped('sync', (d) => {
    const s = sources.find((x) => x.id === d.sourceId);
    if (!s) return;
    if (applyProgress(s, d)) return reload();
    const el = $(`[data-id="${s.id}"] [data-state]`, view);
    if (el) mount(el, sourceState(s));
  });
  if (query.connect && connectorById.has(query.connect)) $(`[data-kind="${query.connect}"]`, view)?.click();
}

async function runsDialog(s) {
  const runs = await api.get(`/api/admin/asset-sources/${s.id}/runs`);
  return modal({
    title: t('Synchronizations of {name}', { name: s.name }),
    wide: true,
    body: runs.length
      ? html`<div class="table-wrap"><table class="data"><thead><tr><th>${t('When')}</th><th>${t('Started by')}</th><th>${t('Time taken')}</th><th>${t('Result')}</th></tr></thead><tbody>${runs.map((r) => html`<tr><td class="small nowrap">${new Date(r.started_at).toLocaleString(t.locale)}</td><td class="small">${r.user_name ?? t('Schedule')}</td><td class="small">${r.finished_at ? t('{s} s', { s: t.num(Math.max(0, (new Date(r.finished_at) - new Date(r.started_at)) / 1000), { maximumFractionDigits: 1 }) }) : '…'}</td><td class="small">${r.ok === null ? html`<span class="tag blue">${t('Running')}</span>` : r.ok ? html`<span class="tag green">✓</span> ${countsText(r.counts)}` : html`<span class="tag red">✗</span> ${r.error}`}</td></tr>`)}</tbody></table></div>`
      : html`<p class="muted">${t('Not synchronized yet')}</p>`,
    actions: [{ label: t('Close'), kind: 'primary', value: () => true }],
  });
}

/**
 * Connect a platform in two steps: the connection and what to read, then a sample with where and how to keep it.
 * Resolves with the saved source, or null.
 */
export async function connectDialog({ kind = null, source = null, registerId = '' }) {
  const def = connectorById.get(source?.kind ?? kind);
  const registers = source ? [] : await api.get('/api/asset-registers');
  const draft = {
    name: source?.name ?? t(def.label),
    config: source?.config ?? {},
    classes: source?.classes ?? def.classes.filter((c) => c.on).map((c) => c.id),
    options: source?.options ?? { missing: 'flag', conflict: 'keep', dependencies: true },
    every: source?.every ?? 24,
    register_id: registerId || (registers.length ? registers[0].id : ''),
    newName: registers.length ? '' : t('Assets from {name}', { name: t(def.label) }),
  };
  for (;;) {
    const preview = await stepConnect(def, draft, source);
    if (!preview) return null;
    const saved = await stepKeep(def, draft, source, registers, preview);
    if (saved !== 'back') return saved;
  }
}

function stepConnect(def, draft, source) {
  return modal({
    title: source ? t('Settings of {name}', { name: source.name }) : t('Connect {name}', { name: t(def.label) }),
    wide: true,
    body: html`<ol class="wiz"><li aria-current="step">${t('Connection')}</li><li>${t('Sample and options')}</li></ol>
      <form id="cf" autocomplete="off">
      ${setupSteps(def)}
      <h3>${t('Connection')}</h3>${connectionFields(def, draft.config)}
      ${def.classes.length > 1 ? html`<h3 style="margin-top:16px">${t('What to bring in')}</h3><div class="check-grid">${def.classes.map((c) => html`<label class="check"><input type="checkbox" data-class="${c.id}" ${draft.classes.includes(c.id) ? 'checked' : ''}> ${t(c.label)}</label>`)}</div>` : ''}
      ${def.filter ? html`<label class="field" style="margin-top:12px"><span>${t(def.filter.label)} ${def.filter.required ? html`<span class="req">*</span>` : html`<span class="muted">${t('(optional)')}</span>`}</span><input type="text" class="mono" name="filter" value="${draft.config.filter ?? ''}" placeholder="${def.filter.placeholder}" spellcheck="false"></label>` : ''}
      <div id="cf-out" aria-live="polite"></div></form>`,
    onMount: (root) => bindConnection(def, $('#cf', root)),
    actions: [
      { label: t('Cancel'), value: () => null },
      {
        label: t('Test and show a sample'),
        kind: 'primary',
        value: async (root) => {
          const out = $('#cf-out', root);
          const f = $('#cf', root);
          draft.config = { ...connectionValues(def, f), ...(def.filter ? { filter: $('[name=filter]', f).value } : {}) };
          if (def.classes.length > 1) draft.classes = $$('[data-class]:checked', f).map((x) => x.dataset.class);
          mount(out, html`<p class="muted"><span class="spin" aria-hidden="true"></span> ${t('Contacting {name}…', { name: t(def.label) })}</p>`);
          const fail = (m) => {
            mount(out, html`<div class="err-list">✗ ${m}</div>`);
            out.scrollIntoView({ block: 'nearest' });
            return false;
          };
          try {
            const r = await api.post('/api/admin/asset-sources/preview', { id: source?.id, kind: def.id, register_id: draft.register_id, config: draft.config, classes: draft.classes });
            return r.ok ? r : fail(r.message);
          } catch (x) {
            return fail(x.message);
          }
        },
      },
    ],
  });
}

const STATE = () => ({ new: html`<span class="tag green">${t('New')}</span>`, match: html`<span class="tag blue" title="${t('An asset of this name is already in the register: it will be tied to the platform and completed.')}">${t('Same name here')}</span>`, known: html`<span class="tag">${t('Already tied')}</span>` });

function stepKeep(def, draft, source, registers, p) {
  const state = STATE();
  return modal({
    title: source ? t('Settings of {name}', { name: source.name }) : t('Connect {name}', { name: t(def.label) }),
    wide: true,
    body: html`<ol class="wiz"><li class="done">${t('Connection')}</li><li aria-current="step">${t('Sample and options')}</li></ol>
      <div class="note">✓ ${t('Connected.')} ${p.sample.length ? t('Here are the first items found. Nothing is saved yet.') : t('No item was found: check the kinds of items and the condition.')}</div>
      ${p.classes.some((c) => c.error) ? html`<div class="note warn">${p.classes.filter((c) => c.error).map((c) => html`<div><b>${c.label}</b>: ${c.error}</div>`)}<div class="small">${t('Go back and untick what this account cannot read: one refusal stops the whole synchronization.')}</div></div>` : ''}
      ${p.sample.length ? html`<div class="table-wrap" style="max-height:260px;overflow:auto"><table class="data"><thead><tr><th>${t('Asset')}</th><th>${t('Type')}</th><th>${t('Product')}</th><th>${t('Owner')}</th><th>${t('Location')}</th><th></th></tr></thead><tbody>${p.sample.map((r) => html`<tr><td><b>${r.name}</b>${r.kind ? html`<div class="small muted">${r.kind}</div>` : ''}</td><td class="small">${r.type || '—'}</td><td class="small">${r.product || '—'}</td><td class="small">${r.owner || '—'}</td><td class="small">${r.location || '—'}</td><td>${state[r.state]}</td></tr>`)}</tbody></table></div>` : ''}
      <form id="kf" style="margin-top:16px"><div class="grid2">
        ${source ? '' : html`<label class="field"><span>${t('Asset register to fill')}</span><select name="register_id">${registers.map((r) => html`<option value="${r.id}" ${r.id === draft.register_id ? 'selected' : ''}>${r.name}</option>`)}<option value="" ${draft.register_id ? '' : 'selected'}>${t('+ New asset register')}</option></select></label>
        <label class="field" data-new><span>${t('Name of the new register')}</span><input type="text" name="newName" value="${draft.newName || t('Assets from {name}', { name: t(def.label) })}"></label>`}
        <label class="field"><span>${t('Name of this connection')}</span><input type="text" name="name" value="${draft.name}" maxlength="100"></label>
        <label class="field"><span>${t('Synchronize')}</span><select name="every">${Object.entries(SCHEDULES).map(([k, l]) => html`<option value="${k}" ${Number(k) === draft.every ? 'selected' : ''}>${t(l)}</option>`)}</select></label>
        <label class="field"><span>${t('When an asset was also changed in CYPHER-Risk')}</span><select name="conflict">${Object.entries(CONFLICT).map(([k, l]) => html`<option value="${k}" ${k === draft.options.conflict ? 'selected' : ''}>${t(l)}</option>`)}</select></label>
        <label class="field"><span>${t('When an asset has gone from the platform')}</span><select name="missing">${Object.entries(MISSING).map(([k, l]) => html`<option value="${k}" ${k === draft.options.missing ? 'selected' : ''}>${t(l)}</option>`)}</select></label></div>
        <label class="check"><input type="checkbox" name="dependencies" ${draft.options.dependencies !== false ? 'checked' : ''}> ${t('Also bring in which asset relies on which, when the platform knows it')}</label>
        <p class="help">${t('Values, risks and decisions stay yours: no synchronization changes them, and none deletes an asset.')}</p></form>`,
    onMount: (root) => {
      const f = $('#kf', root);
      const sync = () => f.register_id && ($('[data-new]', f).hidden = Boolean(f.register_id.value));
      f.addEventListener('change', sync);
      sync();
    },
    actions: [
      { label: t('Back'), value: () => 'back' },
      {
        label: source ? t('Save') : t('Save and synchronize'),
        kind: 'primary',
        value: async (root) => {
          const f = $('#kf', root);
          Object.assign(draft, { name: f.elements.name.value, every: Number(f.every.value), options: { conflict: f.conflict.value, missing: f.missing.value, dependencies: f.dependencies.checked } });
          const body = { name: draft.name, config: draft.config, classes: draft.classes, options: draft.options, every: draft.every };
          if (source) {
            const s = await api.put(`/api/admin/asset-sources/${source.id}`, body);
            toast(t('Saved'));
            return s;
          }
          draft.register_id = f.register_id.value;
          if (!draft.register_id) draft.register_id = (await api.post('/api/asset-registers', { name: f.newName.value.trim() || t(def.label) })).id;
          const s = await api.post('/api/admin/asset-sources', { ...body, kind: def.id, register_id: draft.register_id });
          toast(t('Connected: the first synchronization has started.'));
          return s;
        },
      },
    ],
  });
}

/** The platforms behind a register, above its list of assets: state, "synchronize now", filters. */
export async function sourceStrip(host, reg, { canSync, onFilter, onDone }) {
  let sources = await api.get(`/api/asset-registers/${reg.id}/sources`).catch(() => []);
  const draw = () => {
    if (!host.isConnected) return;
    mount(host, html`${sources.map((s) => html`<div class="src-strip" data-id="${s.id}">${badge(connectorById.get(s.kind), 'sm')}<b>${s.name}</b><div class="src-state">${sourceState(s)}</div>
      ${s.missing ? html`<button type="button" class="btn btn-sm" data-missing>⚠ ${t('{n} no longer there', { n: s.missing })}</button>` : ''}
      ${canSync ? html`<button type="button" class="btn btn-sm" data-sync ${s.progress ? 'disabled' : ''}>⟳ ${t('Synchronize now')}</button>` : ''}</div>`)}`);
  };
  draw();
  on(host, 'click', '[data-sync]', async (e, b) => {
    const s = sources.find((x) => x.id === b.closest('[data-id]').dataset.id);
    try {
      await api.post(`/api/asset-sources/${s.id}/sync`);
      s.progress ??= { step: 'reading', read: 0 };
      draw();
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  on(host, 'click', '[data-missing]', () => onFilter('missing'));
  return {
    sources: () => sources,
    async live(d) {
      let s = sources.find((x) => x.id === d.sourceId);
      if (!s) {
        sources = await api.get(`/api/asset-registers/${reg.id}/sources`).catch(() => sources);
        s = sources.find((x) => x.id === d.sourceId);
        if (!s) return;
      }
      if (applyProgress(s, d)) {
        sources = await api.get(`/api/asset-registers/${reg.id}/sources`).catch(() => sources);
        await onDone?.();
      }
      draw();
    },
  };
}
