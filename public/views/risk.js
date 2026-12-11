// Risk workspace: identification, inherent assessment, treatment, residual assessment, with the
// risk's task list and mind map, its discussion and history. Saves with conflict detection.
import { api } from '../lib/api.js';
import { html, raw, mount, $, $$, on, chip, toast, modal, confirmBox } from '../lib/dom.js';
import { t, guardUnsaved } from '../lib/i18n.js';
import { N_ } from '/core/i18n.js';
import { optionLabel } from '/core/methodology-i18n.js';
import { state, onLeave, setCrumbs, liveScoped, onQueryChange, getDirectory, avatar, timeAgo, can, go, setEditing } from '../lib/shell.js';
import { assess, sortedLevels } from '/core/engine.js';
import { formatScore, formatMoney } from '/core/stats.js';
import { riskTasks, riskMap } from '/core/mindmaps.js';
import { taskList, mapInto } from '../lib/widgets.js';
import { fieldFill, suggestImpact } from '/core/assets.js';
import { mountDiscussion } from '../lib/discussion.js';

const STATUSES = ['open', 'in treatment', 'monitoring', 'accepted', 'closed'];
const STATUS_LABEL = { open: N_('Open'), 'in treatment': N_('In treatment'), monitoring: N_('Monitoring'), accepted: N_('Accepted'), closed: N_('Closed') };
const UNIT = { per_year: N_('times per year'), probability: N_('probability 0–1'), currency: '' };
const RANGE_LABEL = { min: N_('Minimum'), likely: N_('Most likely'), max: N_('Maximum') };
const AGGREGATION_HELP = { max: N_('The highest rating counts.'), avg: N_('The average rating counts.'), weighted_sum: N_('Ratings are combined with weights.') };

export async function renderRisk(view, [registerId, riskId], query) {
  const [reg, dir] = await Promise.all([api.get(`/api/registers/${registerId}`), getDirectory()]);
  const method = reg.methodology;
  const c = method.components;
  const isNew = riskId === 'new';
  let risk = isNew
    ? { title: '', status: 'open', owner_id: state.user.id, stage: c.process.phases[0]?.id ?? '', data: {}, inherent: {}, residual: {}, treatment: {}, canEdit: can(reg.myRole, 'contributor') }
    : await api.get(`/api/risks/${riskId}`);
  let tab = ['risk', 'map', 'discussion', 'history'].includes(query.tab) ? query.tab : 'risk';
  // Assets of the linked asset register this risk affects.
  const ar = reg.assetRegister;
  const assetById = new Map((ar?.assets ?? []).map((a) => [a.id, a]));
  let assetIds = (risk.asset_ids ?? (query.asset ? [query.asset] : [])).filter((id) => assetById.has(id));
  let dirty = false;
  let seed = risk.id ?? 'new';
  const editable = risk.canEdit;

  // ---------- form rendering ----------
  const fieldInput = (f) => {
    const v = risk.data?.[f.id] ?? '';
    const name = `data.${f.id}`;
    const req = f.required ? 'required' : '';
    let input;
    if (f.type === 'textarea') input = html`<textarea name="${name}" rows="3" ${req}>${v}</textarea>`;
    else if (f.type === 'select') input = html`<select name="${name}" ${req}><option value="">—</option>${(f.options ?? []).map((o) => html`<option value="${o}" ${o === v ? 'selected' : ''}>${optionLabel(f, o)}</option>`)}</select>`;
    else input = html`<input type="${f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}" name="${name}" value="${v}" ${req}>`;
    return html`<label class="field"><span>${f.label}${f.required ? html` <span class="req">*</span>` : ''}</span>${input}${f.help ? html`<div class="help">${f.help}</div>` : ''}</label>`;
  };

  const levelPicker = (name, f, value) => html`<div class="levels">${sortedLevels(f.scale).map(
    (l) => html`<label class="${Number(value) === l.value ? 'sel' : ''}" title="${l.description ?? ''}"><input type="radio" name="${name}" value="${l.value}" ${Number(value) === l.value ? 'checked' : ''}><b>${l.value}</b>${l.label}</label>`,
  )}</div>`;

  const factorInput = (which, f) => {
    const v = risk[which]?.[f.id];
    const base = `${which}.${f.id}`;
    let body;
    if (f.scale.type === 'range') {
      const unit = f.scale.unit === 'currency' ? c.scoring.params?.currency ?? 'USD' : UNIT[f.scale.unit] ? t(UNIT[f.scale.unit]) : '';
      body = html`<div class="grid3">${['min', 'likely', 'max'].map((k) => html`<label class="field" style="margin-bottom:4px"><span class="small">${t(RANGE_LABEL[k])}</span><input type="number" step="any" min="0" ${f.scale.unit === 'probability' ? 'max="1"' : ''} name="${base}.${k}" value="${v?.[k] ?? ''}"></label>`)}</div><div class="help">${unit ? t('In {unit}. Give a range you are 90% confident about.', { unit }) : t('Give a range you are 90% confident about.')}</div>`;
    } else if (f.dimensions?.length) {
      body = html`${f.dimensions.map((d) => html`<div class="dim-row"><span class="small">${d.label}</span><select name="${base}.${d.id}"><option value="">—</option>${sortedLevels(f.scale).map((l) => html`<option value="${l.value}" ${Number(v?.[d.id]) === l.value ? 'selected' : ''}>${l.value} · ${l.label}</option>`)}</select></div>`)}
        <div class="help">${AGGREGATION_HELP[f.aggregation ?? 'max'] ? t(AGGREGATION_HELP[f.aggregation ?? 'max']) : ''}</div>`;
    } else body = levelPicker(base, f, v);
    return html`<div class="factor ${f.inScore === false ? 'info' : ''}"><h4>${f.label}${f.inScore === false ? html` <span class="tag">${t('not in score')}</span>` : ''}</h4>${f.help ? html`<div class="help" style="margin:-2px 0 8px">${f.help}</div>` : ''}${body}</div>`;
  };

  function assessmentSection(which, title, intro) {
    const scored = c.factors.filter((f) => f.inScore !== false);
    const info = c.factors.filter((f) => f.inScore === false);
    return html`<section class="card" id="sec-${which}"><div class="card-head"><h2>${title}</h2><span class="result-chip" data-result="${which}"></span></div>
      <p class="muted small">${intro}</p>
      ${scored.map((f) => factorInput(which, f))}
      ${info.length ? html`<details ${info.some((f) => risk[which]?.[f.id] !== undefined) ? 'open' : ''}><summary class="small" style="cursor:pointer;margin-bottom:8px">${t('Additional ratings ({n})', { n: info.length })}</summary>${info.map((f) => factorInput(which, f))}</details>` : ''}
      <div data-detail="${which}"></div></section>`;
  }

  function formHtml() {
    const users = dir.users;
    const showResidual = risk.treatment?.option || Object.keys(risk.residual ?? {}).length;
    return html`<form id="rf" autocomplete="off"><fieldset ${editable ? '' : 'disabled'} style="border:0;padding:0;margin:0;min-width:0">
      <section class="card" id="sec-identify"><h2>${t('Identification')}</h2>
        <label class="field"><span>${t('Risk title')} <span class="req">*</span></span><input type="text" name="title" value="${risk.title}" required placeholder="${t('Short, specific statement of the risk')}"></label>
        <div class="grid3">
          <label class="field"><span>${t('Risk owner')}</span><select name="owner_id"><option value="">—</option>${users.map((u) => html`<option value="${u.id}" ${u.id === risk.owner_id ? 'selected' : ''}>${u.display_name}</option>`)}</select></label>
          <label class="field"><span>${t('Process stage')}</span><select name="stage">${c.process.phases.map((p, i) => html`<option value="${p.id}" ${p.id === risk.stage ? 'selected' : ''}>${i + 1}. ${p.name}</option>`)}</select></label>
          <label class="field"><span>${t('Status')}</span><select name="status">${STATUSES.map((s) => html`<option value="${s}" ${s === risk.status ? 'selected' : ''}>${STATUS_LABEL[s] ? t(STATUS_LABEL[s]) : s}</option>`)}</select></label>
        </div>
        ${ar ? assetPicker() : ''}
        ${c.fields.map(fieldInput)}
        <label class="field" style="max-width:240px"><span>${t('Next review')}</span><input type="date" name="review_date" value="${risk.review_date ?? ''}"></label>
      </section>
      ${assessmentSection('inherent', t('Inherent risk'), t('Rate the risk as it stands, considering existing controls as your methodology prescribes.'))}
      <section class="card" id="sec-treatment"><h2>${t('Treatment')}</h2>
        <label class="field"><span>${t('Decision')}</span><select name="treatment.option"><option value="">${t('Not decided')}</option>${c.treatment.options.map((o) => html`<option value="${o.id}" ${o.id === risk.treatment?.option ? 'selected' : ''}>${o.label}</option>`)}</select><div class="help t-help"></div></label>
        <label class="field"><span>${t('Treatment plan / actions')}</span><textarea name="treatment.plan" rows="4">${risk.treatment?.plan ?? ''}</textarea></label>
        <div class="grid3">
          <label class="field"><span>${t('Action owner')}</span><select name="treatment.owner_id"><option value="">—</option>${users.map((u) => html`<option value="${u.id}" ${u.id === risk.treatment?.owner_id ? 'selected' : ''}>${u.display_name}</option>`)}</select></label>
          <label class="field"><span>${t('Due date')}</span><input type="date" name="treatment.due" value="${risk.treatment?.due ?? ''}"></label>
          <label class="field"><span>${t('Estimated cost')}</span><input type="text" name="treatment.cost" value="${risk.treatment?.cost ?? ''}"></label>
        </div>
      </section>
      <div id="residual-wrap" class="${showResidual ? '' : 'hidden'}">${assessmentSection('residual', t('Residual risk'), t('Rate the risk expected once the treatment is in place.'))}</div>
    </fieldset></form>`;
  }

  function assetPicker() {
    const chosen = assetIds.map((id) => assetById.get(id)).filter(Boolean);
    return html`<div class="field"><span>${t('Affected assets')}</span>
      <div class="asset-chips" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
        ${chosen.length ? chosen.map((a) => html`<span class="tag blue"><a href="#/assets/${ar.id}/a/${a.id}" title="${a.name}">${a.ref}</a> ${a.name}${editable ? html` <button type="button" class="link" data-unasset="${a.id}" aria-label="${t('Remove')}">✕</button>` : ''}</span>`) : html`<span class="muted small">${t('None yet')}</span>`}
        ${editable ? html`<button type="button" class="btn small" id="pick-assets">${t('Choose…')}</button>` : ''}
        ${editable && chosen.length ? html`<button type="button" class="btn small" id="fill-assets" title="${t('Fill the description fields and suggest the impact from these assets')}">${t('Fill from assets')}</button>` : ''}
      </div>
      <div class="help">${t('From {name}. The impact can be suggested from the assets’ values.', { name: ar.name })}</div></div>`;
  }

  async function chooseAssets() {
    const c = ar.config;
    const typeName = (id) => c.types.find((x) => x.id === id)?.label ?? '';
    const res = await modal({
      title: t('Affected assets'),
      wide: true,
      body: html`<input type="search" id="as-q" placeholder="${t('Search assets…')}" style="width:100%;margin-bottom:8px">
        <div style="max-height:380px;overflow:auto">${ar.assets.map((a) => html`<label class="check" data-name="${`${a.ref} ${a.name} ${typeName(a.type)}`.toLowerCase()}"><input type="checkbox" value="${a.id}" ${assetIds.includes(a.id) ? 'checked' : ''}> <div><b>${a.ref}</b> ${a.name} <span class="small muted">· ${typeName(a.type)}${a.effective_criticality ? ` · ${c.scale[a.effective_criticality - 1]?.label}` : ''}${a.status === 'retired' ? ` · ${t('Retired')}` : ''}</span></div></label>`)}</div>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Apply'), kind: 'primary', value: (root) => $$('input[type=checkbox]:checked', root).map((x) => x.value) }],
      onMount(root) {
        $('#as-q', root).addEventListener('input', (e) => {
          const q = e.target.value.toLowerCase();
          for (const l of $$('label[data-name]', root)) l.classList.toggle('hidden', !l.dataset.name.includes(q));
        });
      },
    });
    if (!res) return;
    keepEdits();
    assetIds = res;
    onEdit();
    renderTab();
  }

  // Fill the fields marked for assets (and leave the others), and suggest the inherent impact where not rated.
  function fillFromAssets() {
    keepEdits();
    const chosen = assetIds.map((id) => assetById.get(id)).filter(Boolean);
    const marked = { ...method, components: { ...c, fields: c.fields.map((f) => ({ ...f, fill: ar.fill?.[f.id] })) } };
    const data = fieldFill(marked, { assets: chosen, all: ar.assets, supports: ar.supports, typeLabel: (id) => ar.config.types.find((x) => x.id === id)?.label ?? id });
    let filled = 0;
    for (const [k, v] of Object.entries(data)) if (!risk.data?.[k]) ((risk.data ??= {})[k] = v), filled++;
    const impact = suggestImpact(method, chosen.map((a) => a.effective), ar.config);
    let rated = 0;
    for (const [k, v] of Object.entries(impact)) if (risk.inherent?.[k] === undefined) ((risk.inherent ??= {})[k] = v), rated++;
    onEdit();
    renderTab();
    toast(filled || rated ? t('Filled from the assets. Check the values before saving.') : t('Nothing to fill: those fields and the impact already have values.'), filled || rated ? 'info' : 'error');
  }

  // Keep what was typed before the form is drawn again.
  function keepEdits() {
    if (!$('#rf')) return;
    const d = readForm();
    risk = { ...risk, ...d };
  }

  // ---------- read the form ----------
  function readForm() {
    const f = $('#rf');
    const out = { data: {}, inherent: {}, residual: {}, treatment: {} };
    for (const el of f.elements) {
      if (!el.name || (el.type === 'radio' && !el.checked)) continue;
      const parts = el.name.split('.');
      if (parts.length === 1) out[el.name] = el.value;
      else if (parts[0] === 'data' || parts[0] === 'treatment') out[parts[0]][parts[1]] = el.value;
      else {
        const [which, fid, sub] = parts;
        if (el.value === '') continue;
        if (sub) (out[which][fid] ??= {})[sub] = Number(el.value);
        else out[which][fid] = Number(el.value);
      }
    }
    if (ar) out.asset_ids = [...assetIds];
    return out;
  }

  // ---------- live results & tasks ----------
  function resultHtml(which, res) {
    if (!res?.complete) return html`<span class="chip chip-empty">${t('Not assessed')}</span>`;
    return html`${chip(res.band)} <b>${formatScore(method, res, t)}</b>${res.escalated?.length ? html` <span class="tag amber" title="${t('Escalation rule applied')}">${t('escalated')}</span>` : ''}`;
  }
  function fairDetail(res) {
    if (!res?.fair) return '';
    const f = res.fair;
    const cur = f.currency;
    const pts = f.lec.map(([x, p]) => [x / (f.lec.at(-1)[0] || 1), p]);
    const path = pts.map(([x, p], i) => `${i ? 'L' : 'M'}${(10 + x * 380).toFixed(1)},${(140 - p * 125).toFixed(1)}`).join(' ');
    return html`<div class="grid3 small" style="margin-top:8px">
        <div><div class="muted">${t('Expected annual loss')}</div><b>${formatMoney(f.mean, cur, t)}</b></div>
        <div><div class="muted">${t('90th percentile year')}</div><b>${formatMoney(f.p90, cur, t)}</b></div>
        <div><div class="muted">${t('Chance of any loss in a year')}</div><b>${t.num(f.probAnyLoss, { style: 'percent', maximumFractionDigits: 0 })}</b></div></div>
      <div class="field-label" style="margin-top:10px">${t('Loss exceedance curve')}</div>
      <svg class="lec" viewBox="0 0 400 160" role="img" aria-label="${t('Loss exceedance curve')}"><line x1="10" y1="140" x2="395" y2="140" stroke="#ccd"/><line x1="10" y1="10" x2="10" y2="140" stroke="#ccd"/><path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2"/>
        <text x="12" y="20" font-size="10" fill="#667">${t.num(1, { style: 'percent' })}</text><text x="390" y="155" font-size="10" fill="#667" text-anchor="end">${formatMoney(f.lec.at(-1)[0], cur, t)}</text><text x="12" y="155" font-size="10" fill="#667">0</text></svg>
      <div class="help">${t('{n} simulated years. Probability that annual loss exceeds each amount.', { n: t.num(f.iterations) })}</div>`;
  }

  function currentDraft() {
    return { ...risk, ...readForm(), id: risk.id, ref: risk.ref };
  }

  let scoreTimer = null;
  function updateLive() {
    clearTimeout(scoreTimer);
    scoreTimer = setTimeout(() => {
      const d = currentDraft();
      const results = {};
      for (const which of ['inherent', 'residual']) {
        const res = Object.keys(d[which]).length ? assess(method, d[which], { seed: `${seed}:${which}` }) : null;
        results[which] = res;
        $$(`[data-result=${which}]`).forEach((el) => mount(el, resultHtml(which, res)));
        const det = $(`[data-detail=${which}]`);
        if (det) {
          if (res && !res.complete && Object.keys(d[which]).length) mount(det, html`<div class="help">${t('Still to rate: {factors}', { factors: res.missing.map((id) => c.factors.find((f) => f.id === id)?.label).join(', ') })}</div>`);
          else mount(det, fairDetail(res));
        }
      }
      d.inherent_result = results.inherent;
      d.residual_result = results.residual;
      const tasks = riskTasks(d, method, t).map((task) => ({ ...task, target: { describe: 'identify', owner: 'identify', inherent: 'inherent', treatment: 'treatment', plan: 'treatment', residual: 'residual', review: 'identify' }[task.id] }));
      const host = $('#tasks');
      if (host) mount(host, taskList(tasks, { onClick: true }));
      const help = c.treatment.options.find((o) => o.id === d.treatment.option)?.description;
      const th = $('.t-help');
      if (th) th.textContent = help ?? '';
      $('#residual-wrap')?.classList.toggle('hidden', !d.treatment.option && !Object.keys(d.residual).length);
    }, 60);
  }

  // ---------- page ----------
  function page() {
    const title = isNew ? t('New risk') : `${risk.ref} ${risk.title}`;
    setCrumbs([{ label: t('Risk registers'), href: '#/registers' }, { label: reg.name, href: `#/registers/${reg.id}?view=risks` }, { label: title }]);
    mount(view, html`
      <div class="page-head">
        <div><h1>${isNew ? t('New risk') : html`<span class="muted">${risk.ref}</span> ${risk.title}`}</h1>
          <p>${method.name}${!isNew && risk.updated_at ? ` · ${t('updated {time}', { time: timeAgo(risk.updated_at) })}` : ''}${!editable ? ` · ${t('read only')}` : ''}</p></div>
        <div class="actions">
          ${editable ? html`<button class="btn" id="ai-draft" title="${t('Use your AI assistant to complete the description and propose a treatment')}">${t('✦ Improve with AI')}</button>` : ''}
          ${!isNew && can(reg.myRole, 'editor') ? html`<button class="btn danger" id="del">${t('Delete')}</button>` : ''}
          ${editable ? html`<button class="btn primary" id="save">${isNew ? t('Create risk') : t('Save')}</button>` : ''}
        </div>
      </div>
      <div id="conflict"></div>
      ${isNew ? '' : html`<nav class="tabs">${[['risk', t('Risk')], ['map', t('Mind map')], ['discussion', risk.comment_count ? t('Discussion ({n})', { n: risk.comment_count }) : t('Discussion')], ['history', t('History')]].map(([k, l]) => html`<a href="#/registers/${reg.id}/risks/${risk.id}?tab=${k}" data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</a>`)}</nav>`}
      <div id="tab"></div>`);
    $('#save')?.addEventListener('click', save);
    $('#del')?.addEventListener('click', remove);
    $('#ai-draft')?.addEventListener('click', aiDraft);
    renderTab();
  }

  function renderTab() {
    $$('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    const host = $('#tab');
    if (tab === 'risk') {
      mount(host, html`<div class="split"><div>${formHtml()}</div>
        <aside class="sticky">
          <div class="card"><h3>${t('Current level')}</h3>
            <div class="result-box"><div class="small muted">${t('Inherent')}</div><div data-result="inherent"></div></div>
            <div class="result-box" style="margin-top:8px"><div class="small muted">${t('Residual')}</div><div data-result="residual"></div></div></div>
          <div class="card"><h3>${t('Tasks for this risk')}</h3><div id="tasks"></div></div>
          <div class="card"><h3>${t('Process')}</h3><ul class="tasks">${c.process.phases.map((p, i) => {
            const at = c.process.phases.findIndex((x) => x.id === risk.stage);
            return html`<li><span class="st ${i < at ? 'done' : i === at ? 'info' : 'todo'}">${i < at ? '✓' : i === at ? '•' : ''}</span><div>${p.name}<span class="note">${i === at ? t('Current stage') : ''}</span></div></li>`;
          })}</ul></div>
        </aside></div>`);
      const form = $('#rf');
      form.addEventListener('input', onEdit);
      form.addEventListener('change', (e) => {
        if (e.target.type === 'radio') $$(`input[name="${e.target.name}"]`).forEach((r) => r.parentElement.classList.toggle('sel', r.checked));
        onEdit();
      });
      on(host, 'click', '[data-task]', (e, li) => $(`#sec-${li.dataset.task}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      $('#pick-assets', host)?.addEventListener('click', chooseAssets);
      $('#fill-assets', host)?.addEventListener('click', fillFromAssets);
      $$('[data-unasset]', host).forEach((b) =>
        b.addEventListener('click', () => {
          keepEdits();
          assetIds = assetIds.filter((x) => x !== b.dataset.unasset);
          onEdit();
          renderTab();
        }),
      );
      updateLive();
    } else if (tab === 'map') {
      mount(host, html`<div class="card" style="padding:12px"><div id="mm"></div></div>`);
      mapInto($('#mm'), riskMap(risk, reg, reg.risks, t), { title: `${risk.ref} ${risk.title}`, key: `risk-${risk.id}`, height: 620 });
    } else if (tab === 'discussion') {
      mount(host, html`<div class="card" style="max-width:860px"><div id="disc"></div></div>`);
      mountDiscussion($('#disc'), { registerId: reg.id, riskId: risk.id, role: reg.myRole, members: reg.members });
    } else if (tab === 'history') history(host);
  }

  async function history(host) {
    const items = (await api.get(`/api/registers/${reg.id}/activity`)).filter((a) => a.entity_id === risk.id);
    const verb = { comment: N_('{name} commented'), create: N_('{name} created the risk'), update: N_('{name} updated the risk'), delete: N_('{name} deleted the risk') };
    const line = (a) => {
      const name = html`<b>${a.user_name ?? t('System')}</b>`;
      return raw(verb[a.action] ? t(verb[a.action], { name }) : t('{name} {action}', { name, action: html`${a.action}` }));
    };
    mount(host, html`<div class="card" style="max-width:860px"><h2>${t('History')}</h2>${items.length ? html`<ul class="feed">${items.map((a) => html`<li>${avatar(a.user_name ?? t('System'), a.user_id ?? 'sys', 'sm')}<div style="flex:1">${line(a)}</div><time title="${a.at}">${timeAgo(a.at)}</time></li>`)}</ul>` : html`<p class="muted">${t('No history yet.')}</p>`}<p class="help">${t('Version {n}.', { n: risk.version })}</p></div>`);
  }

  function onEdit() {
    if (!dirty) {
      dirty = true;
      setEditing(true);
    }
    updateLive();
  }

  // ---------- actions ----------
  async function save(force = false) {
    const form = $('#rf');
    if (!form) return;
    if (!form.reportValidity()) return;
    const body = { ...readForm(), version: risk.version, force: force === true };
    const btn = $('#save');
    btn.disabled = true;
    try {
      const saved = isNew ? await api.post(`/api/registers/${reg.id}/risks`, body) : await api.put(`/api/risks/${risk.id}`, body);
      dirty = false;
      setEditing(false);
      toast(isNew ? t('{ref} created', { ref: saved.ref }) : t('Saved'));
      if (isNew) return go(`#/registers/${reg.id}/risks/${saved.id}`);
      risk = { ...risk, ...saved };
      mount($('#conflict'), '');
      page();
    } catch (e) {
      if (e.status === 409) return conflict(e.details);
      toast(e.message, 'error');
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  }

  async function conflict(details) {
    const choice = await modal({
      title: t('Someone else saved this risk'),
      body: html`<p>${raw(t('{name} saved a newer version while you were editing.', { name: html`<b>${details?.updatedBy ?? t('A colleague')}</b>` }))}</p>
        <p class="muted">${t('Load their version to see their changes (your unsaved edits are lost), or save yours over it.')}</p>`,
      actions: [
        { label: t('Keep editing'), value: () => null },
        { label: t('Load their version'), value: () => 'load' },
        { label: t('Overwrite with mine'), kind: 'danger', value: () => 'force' },
      ],
    });
    if (choice === 'load') {
      risk = { ...risk, ...details.current };
      dirty = false;
      setEditing(false);
      page();
    } else if (choice === 'force') save(true);
  }

  async function remove() {
    if (!(await confirmBox(t('Delete {ref} "{title}" and its discussion? This cannot be undone.', { ref: risk.ref, title: risk.title }), { okLabel: t('Delete risk'), danger: true }))) return;
    await api.del(`/api/risks/${risk.id}`);
    toast(t('Risk deleted'));
    go(`#/registers/${reg.id}?view=risks`);
  }

  async function aiDraft() {
    const d = readForm();
    if (!d.title?.trim()) return toast(t('Give the risk a title first.'), 'error');
    const btn = $('#ai-draft');
    btn.disabled = true;
    btn.textContent = t('Thinking…');
    try {
      const { result } = await api.post('/api/ai/run', { purpose: 'draftRisk', registerId: reg.id, risk: { title: d.title, data: d.data } });
      const fields = result?.fields ?? {};
      const changes = c.fields.filter((f) => fields[f.id] && fields[f.id] !== d.data[f.id]);
      const ok = await modal({
        title: t('AI proposal'),
        wide: true,
        body: html`<p class="muted">${t('Review the proposal. Nothing changes until you apply it, and you can still edit everything afterwards.')}</p>
          ${changes.map((f) => html`<div class="factor"><h4>${f.label}</h4><div style="white-space:pre-wrap">${fields[f.id]}</div></div>`)}
          ${result?.treatment?.plan ? html`<div class="factor"><h4>${t('Treatment: {option}', { option: c.treatment.options.find((o) => o.id === result.treatment.option)?.label ?? '' })}</h4><div style="white-space:pre-wrap">${result.treatment.plan}</div></div>` : ''}`,
        actions: [{ label: t('Cancel'), value: () => null }, { label: t('Apply'), kind: 'primary', value: () => true }],
      });
      if (!ok) return;
      const form = $('#rf');
      for (const f of changes) if (form[`data.${f.id}`]) form[`data.${f.id}`].value = fields[f.id];
      if (result?.treatment?.option && c.treatment.options.some((o) => o.id === result.treatment.option) && !d.treatment.option) form['treatment.option'].value = result.treatment.option;
      if (result?.treatment?.plan && !d.treatment.plan) form['treatment.plan'].value = result.treatment.plan;
      onEdit();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = t('✦ Improve with AI');
    }
  }

  // ---------- live collaboration ----------
  liveScoped('risk', async (d) => {
    if (d.riskId !== risk.id || d.byId === state.user.id) return;
    if (d.action === 'deleted') {
      toast(t('{name} deleted this risk', { name: d.by }), 'error');
      return go(`#/registers/${reg.id}?view=risks`);
    }
    if (!dirty) {
      risk = await api.get(`/api/risks/${risk.id}`);
      toast(t('{name} updated this risk', { name: d.by }), 'info');
      page();
    } else {
      mount($('#conflict'), html`<div class="banner"><span>${raw(t('{name} just saved a newer version of this risk.', { name: html`<b>${d.by}</b>` }))}</span><button class="btn btn-sm" id="reload-risk">${t('Load their version')}</button></div>`);
      $('#reload-risk').onclick = async () => {
        risk = await api.get(`/api/risks/${risk.id}`);
        dirty = false;
        setEditing(false);
        page();
      };
    }
  });

  onQueryChange((q) => {
    const next = ['risk', 'map', 'discussion', 'history'].includes(q.tab) ? q.tab : 'risk';
    // Leaving the form re-renders it, so unsaved edits would be lost: save them first.
    if (tab === 'risk' && next !== 'risk' && dirty) {
      toast(t('Save your changes before switching tabs.'), 'error');
      window.history.replaceState(null, '', `#/registers/${reg.id}/risks/${risk.id}`);
      return;
    }
    tab = next;
    renderTab();
  });

  window.onbeforeunload = () => (dirty ? true : undefined);
  onLeave(guardUnsaved(() => dirty));
  page();
}
