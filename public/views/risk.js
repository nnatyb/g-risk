// Risk workspace: identification, inherent assessment, treatment, residual assessment, with the
// risk's task list and mind map, its discussion and history. Saves with conflict detection.
import { tierChip } from './suppliers.js';
import { api } from '../lib/api.js';
import { html, raw, mount, $, $$, on, chip, toast, modal, confirmBox } from '../lib/dom.js';
import { t, guardUnsaved } from '../lib/i18n.js';
import { N_ } from '/core/i18n.js';
import { optionLabel } from '/core/methodology-i18n.js';
import { state, onLeave, setCrumbs, liveScoped, onQueryChange, getDirectory, avatar, timeAgo, can, go, setEditing } from '../lib/shell.js';
import { assess, sortedLevels } from '/core/engine.js';
import { formatScore, scoreBreakdown, formatMoney, assumedText, neutralText, ruleText } from '/core/stats.js';
import { currencyOf } from '/core/money.js';
import { explainDialog } from '../lib/explain.js';
import { riskTasks, riskMap } from '/core/mindmaps.js';
import { taskList, mapInto } from '../lib/widgets.js';
import { acceptanceBox } from '../lib/acceptance.js';
import { fieldFill, suggestImpact } from '/core/assets.js';
import { mountDiscussion } from '../lib/discussion.js';
import { scenarioById, controlById, matchScenarios, rankScenarios, riskFromScenario, scenarioRatings, suggestControls, actionFor, estimateResidual, riskAdvice, suggestOption, strategyOfOption, CONTROL_TYPES, STRATEGIES, EFFORT, CONTROL_TYPE_HELP } from '/core/kb/index.js';
import { categorySelect, catTag, scenarioDetail, controlDetail, showScenario } from '../lib/kb-ui.js';
import { weakPanel, showItem, findItem, itemLine, weaknessById } from '../lib/weak-ui.js';
import { textsDialog } from '../lib/texts-ui.js';
import { whyOf } from './registers.js';
import { openStudio } from '../lib/studio.js';
import { actionDialog, checkLine } from '../lib/action-ui.js';
import { costCurrency } from './simulation.js';
import { reasonNeeded } from '/core/compare.js';
import { applyAnalysis, relatedRisks, sharedControls, selectedKeys, stageOf, keyLabel, STAGES, STAGE_LABEL } from '/core/kb/analysis.js';

const ACTION_STATUSES = ['planned', 'in progress', 'done', 'cancelled'];
const ACTION_STATUS_LABEL = { planned: N_('Planned'), 'in progress': N_('In progress'), done: N_('Done'), cancelled: N_('Cancelled') };
const ADVICE_ICON = { alert: '!', warn: '!', todo: '○', tip: '✦' };

const STATUSES = ['open', 'in treatment', 'monitoring', 'accepted', 'closed'];
const STATUS_LABEL = { open: N_('Open'), 'in treatment': N_('In treatment'), monitoring: N_('Monitoring'), accepted: N_('Accepted'), closed: N_('Closed') };
const UNIT = { per_year: N_('times per year'), probability: N_('probability 0–1'), currency: '' };
const RANGE_LABEL = { min: N_('Minimum'), likely: N_('Most likely'), max: N_('Maximum') };
const AGGREGATION_HELP = { max: N_('The highest rating counts.'), avg: N_('The average rating counts.'), min: N_('The lowest rating counts.'), weighted_sum: N_('Ratings are combined with weights.') };

export async function renderRisk(view, [registerId, riskId], query) {
  const [reg, dir] = await Promise.all([api.get(`/api/registers/${registerId}`), getDirectory()]);
  const method = reg.methodology;
  const costIn = await costCurrency(method);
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
  const domains = reg.config?.domains ?? [];
  // A new risk can start from a library scenario (#/registers/:id/risks/new?scenario=…).
  if (isNew && scenarioById.has(query.scenario)) {
    const d = riskFromScenario(method, scenarioById.get(query.scenario), { t });
    risk = { ...risk, ...d };
  }
  risk.meta ??= {};
  risk.treatment ??= {};
  let actions = (risk.treatment.actions ?? []).map((a) => ({ ...a }));
  let savedActions = actions.map((a) => ({ ...a })); // as the server has them
  // Weaknesses and vulnerabilities of the linked assets (loaded from the server for a saved risk).
  let weakData = null;
  let weakShowAll = false;
  let weakScroll = query.weak === '1';
  let showAllSuggestions = false;
  let studioOpen = false;
  let studioAfterSave = '';
  const editable = risk.canEdit;
  // The risk as the server has it, to see what changed.
  let lastSaved = null;
  const takeSaved = () => {
    actions = (risk.treatment?.actions ?? []).map((a) => ({ ...a }));
    savedActions = actions.map((a) => ({ ...a }));
    lastSaved = JSON.parse(JSON.stringify(risk));
  };
  if (!isNew) takeSaved();

  // ---------- form rendering ----------
  const fieldInput = (f) => {
    if (f.same) return html`<p class="small muted" style="margin:-6px 0 12px">↳ ${t('{field}: same text as “{other}”', { field: f.label, other: c.fields.find((x) => x.id === f.same)?.label ?? f.same })}</p>`;
    const v = risk.data?.[f.id] ?? '';
    const name = `data.${f.id}`;
    const req = f.required ? 'required' : '';
    let input;
    if (f.type === 'textarea') input = html`<textarea name="${name}" rows="3" ${req}>${v}</textarea>`;
    else if (f.type === 'select') input = html`<select name="${name}" ${req}><option value="">—</option>${(f.options ?? []).map((o) => html`<option value="${o}" ${o === v ? 'selected' : ''}>${optionLabel(f, o)}</option>`)}</select>`;
    else input = html`<input type="${f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}" name="${name}" value="${v}" ${req}>`;
    return html`<label class="field"><span>${f.label}${f.required ? html` <span class="req">*</span>` : ''}</span>${input}${f.help ? html`<div class="help">${f.help}</div>` : ''}</label>`;
  };

  // Modifiers are optional, so they can be set back to "not rated".
  const levelPicker = (name, f, value) => html`<div class="levels">${f.effect === 'modifier' ? html`<label class="${value === undefined ? 'sel' : ''}"><input type="radio" name="${name}" value="" ${value === undefined ? 'checked' : ''}><b>–</b>${t('Not rated')}</label>` : ''}${sortedLevels(f.scale).map(
    (l) => html`<label class="${Number(value) === l.value ? 'sel' : ''}" title="${l.description ?? ''}"><input type="radio" name="${name}" value="${l.value}" ${Number(value) === l.value ? 'checked' : ''}><b>${f.effect === 'modifier' ? `×${t.num(l.multiplier)}` : l.value}</b>${l.label}</label>`,
  )}</div>`;

  const factorInput = (which, f) => {
    const v = risk[which]?.[f.id];
    const base = `${which}.${f.id}`;
    let body;
    if (f.scale.type === 'range') {
      const unit = f.scale.unit === 'currency' ? currencyOf(method) : UNIT[f.scale.unit] ? t(UNIT[f.scale.unit]) : '';
      body = html`<div class="grid3">${['min', 'likely', 'max'].map((k) => html`<label class="field" style="margin-bottom:4px"><span class="small">${t(RANGE_LABEL[k])}</span><input type="number" step="any" min="0" max="${f.scale.unit === 'probability' ? 1 : ''}" name="${base}.${k}" value="${v?.[k] ?? ''}"></label>`)}</div><div class="help">${unit ? t('In {unit}. Give a range you are 90% confident about.', { unit }) : t('Give a range you are 90% confident about.')}</div>`;
    } else if (f.dimensions?.length) {
      body = html`${f.dimensions.map((d) => html`<div class="dim-row"><span class="small">${d.label}</span><select name="${base}.${d.id}" aria-label="${f.label}: ${d.label}"><option value="">—</option>${sortedLevels(f.scale).map((l) => html`<option value="${l.value}" ${Number(v?.[d.id]) === l.value ? 'selected' : ''}>${l.value} · ${l.label}${f.effect === 'modifier' ? ` (×${t.num(l.multiplier)})` : ''}</option>`)}</select></div>`)}
        <div class="help">${AGGREGATION_HELP[f.aggregation ?? 'max'] ? t(AGGREGATION_HELP[f.aggregation ?? 'max']) : ''}</div>`;
    } else body = levelPicker(base, f, v);
    return html`<div class="factor ${f.inScore === false ? 'info' : ''}"><h4>${f.label}${f.inScore === false ? html` <span class="tag">${t('not in score')}</span>` : f.effect === 'modifier' ? html` <span class="tag blue">${t('optional, adjusts the score')}</span>` : ''}</h4>${f.help ? html`<div class="help" style="margin:-2px 0 8px">${f.help}</div>` : ''}${body}</div>`;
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
        <div class="grid2" style="align-items:end">
          <label class="field"><span>${t('Category')}</span>${categorySelect('meta.category', risk.meta?.category)}</label>
          <div class="field">${editable ? html`<button type="button" class="btn" id="from-lib" title="${t('Find a sample scenario that matches this risk and reuse its details')}">${t('📚 From the risk library…')}</button>` : ''}</div>
        </div>
        ${scenarioById.has(risk.meta?.scenario) ? html`<div class="lib-origin small">${t('Based on the library scenario')} <a href="#" id="show-scn">“${t(scenarioById.get(risk.meta.scenario).title)}”</a>${editable ? html` · <button type="button" class="link" id="unlink-scn">${t('Unlink')}</button>` : ''}</div>` : ''}
        <div id="analysis"></div>
        ${ar ? assetPicker() : ''}
        ${ar ? html`<div class="field" id="weak-sec"><span>${t('Weaknesses and vulnerabilities')}</span><div id="weak"></div></div>` : ''}
        <div id="risk-sup"></div>
        ${c.fields.map(fieldInput)}
        <label class="field" style="max-width:240px"><span>${t('Next review')}</span><input type="date" name="review_date" value="${risk.review_date ?? ''}"></label>
      </section>
      ${assessmentSection('inherent', t('Inherent risk'), t('Rate the risk as it stands, considering existing controls as your methodology prescribes.'))}
      <section class="card" id="sec-treatment"><div class="card-head"><h2>${t('Treatment')}</h2>${editable ? html`<button type="button" class="btn btn-sm" data-studio="treat">${t('Compare options and controls…')}</button>` : ''}</div>
        <label class="field"><span>${t('Decision')}</span><select name="treatment.option"><option value="">${t('Not decided')}</option>${c.treatment.options.map((o) => html`<option value="${o.id}" ${o.id === risk.treatment?.option ? 'selected' : ''}>${o.label}</option>`)}</select><div class="help t-help"></div></label>
        <div class="field"><span>${t('Treatment actions')}</span><div id="actions"></div></div>
        <div id="suggest"></div>
        <label class="field"><span>${t('Notes on the plan')}</span><textarea name="treatment.plan" rows="3" placeholder="${t('Context, priorities, budget, dependencies…')}">${risk.treatment?.plan ?? ''}</textarea></label>
        <div class="grid3">
          <label class="field"><span>${t('Treatment owner')}</span><select name="treatment.owner_id"><option value="">—</option>${users.map((u) => html`<option value="${u.id}" ${u.id === risk.treatment?.owner_id ? 'selected' : ''}>${u.display_name}</option>`)}</select></label>
          <label class="field"><span>${t('Due date')}</span><input type="date" name="treatment.due" value="${risk.treatment?.due ?? ''}"></label>
          <label class="field"><span>${t('Estimated cost')}</span><input type="text" name="treatment.cost" value="${risk.treatment?.cost ?? ''}"><div class="help">${t('Free text. The simulation uses the cost of each action.')}</div></label>
        </div>
        <div id="acceptance"></div>
      </section>
      <div id="residual-wrap" class="${showResidual ? '' : 'hidden'}">${assessmentSection('residual', t('Residual risk'), t('Rate the risk expected once the treatment is in place.'))}
        ${editable ? html`<div class="actions" style="margin:-8px 0 16px"><button type="button" class="btn btn-sm" id="est-res" title="${t('Lowers the inherent ratings as if the planned actions were in place and effective. Insurance lowers only financial losses. Review the result.')}">${t('Estimate from the actions')}</button></div>` : ''}</div>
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
    // A library scenario names the asset types it usually hits: offer those assets first.
    const sc = scenarioById.get(risk.meta?.scenario);
    const suggested = new Set(sc ? ar.assets.filter((a) => a.status !== 'retired' && sc.types?.includes(a.type)).map((a) => a.id) : []);
    const ordered = [...ar.assets].sort((a, b) => Number(suggested.has(b.id)) - Number(suggested.has(a.id)) || (b.effective_criticality ?? 0) - (a.effective_criticality ?? 0));
    const res = await modal({
      title: t('Affected assets'),
      wide: true,
      body: html`<input type="search" id="as-q" aria-label="${t('Search assets…')}" placeholder="${t('Search assets…')}" style="width:100%;margin-bottom:8px">
        ${suggested.size ? html`<p class="help">${t('Assets of the types this scenario usually affects are listed first and marked Suggested.')}</p>` : ''}
        <div style="max-height:380px;overflow:auto">${ordered.map((a) => html`<label class="check" data-name="${`${a.ref} ${a.name} ${typeName(a.type)}`.toLowerCase()}"><input type="checkbox" value="${a.id}" ${assetIds.includes(a.id) ? 'checked' : ''}> <div><b>${a.ref}</b> ${a.name} ${suggested.has(a.id) ? html`<span class="tag green">${t('Suggested')}</span>` : ''} <span class="small muted">· ${typeName(a.type)}${a.effective_criticality ? ` · ${c.scale[a.effective_criticality - 1]?.label}` : ''}${a.status === 'retired' ? ` · ${t('Retired')}` : ''}</span></div></label>`)}</div>`,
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
      else if (parts[0] === 'meta') (out.meta ??= { ...risk.meta })[parts[1]] = el.value;
      else if (parts[0] === 'data' || parts[0] === 'treatment') out[parts[0]][parts[1]] = el.value;
      else {
        const [which, fid, sub] = parts;
        if (el.value === '') continue;
        if (sub) (out[which][fid] ??= {})[sub] = Number(el.value);
        else out[which][fid] = Number(el.value);
      }
    }
    if (ar) out.asset_ids = [...assetIds];
    for (const el of $$('[data-act]', f)) {
      const a = actions[Number(el.dataset.act)];
      if (a) a[el.dataset.k] = el.value || (el.dataset.k === 'owner_id' ? null : '');
    }
    out.treatment.actions = actions.map((a) => ({ ...a }));
    out.meta = { ...risk.meta, ...(out.meta ?? {}) };
    if (!out.meta.category) delete out.meta.category;
    return out;
  }

  // ---------- live results & tasks ----------
  function resultHtml(which, res) {
    if (!res?.complete) return html`<span class="chip chip-empty">${t('Not assessed')}</span>`;
    return html`${chip(res.band)} <b>${formatScore(method, res, t)}</b>${res.escalated?.length ? html` <span class="tag amber" title="${res.escalated.map((r) => ruleText(method, r, t)).join('; ')}">${t('raised by a rule')}</span>` : ''}${res.modifiers?.length ? html` <span class="small muted">${scoreBreakdown(method, res, t)}</span>` : ''} <button type="button" class="link small" data-explain="${which}">${t('How is it calculated?')}</button>`;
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
        <div><div class="muted">${t('Chance of any loss in a year')}</div><b>${t.num(f.probAnyLoss, { style: 'percent', maximumFractionDigits: 0 })}</b></div>
        ${f.p999 === undefined ? '' : html`<div><div class="muted">${t('1-in-1,000-year loss (99.9%)')}</div><b>${formatMoney(f.p999, cur, t)}</b></div>
        <div><div class="muted">${t('Unexpected loss')}</div><b>${formatMoney(f.unexpected, cur, t)}</b></div>
        <div><div class="muted">${t('Loss events per year')}</div><b>${t.num(f.lefMean, { maximumFractionDigits: 2 })}</b></div>`}</div>
      <div class="field-label" style="margin-top:10px">${t('Loss exceedance curve')}</div>
      <svg class="lec" viewBox="0 0 400 160" role="img" aria-label="${t('Loss exceedance curve')}"><line x1="10" y1="140" x2="395" y2="140" stroke="#ccd"/><line x1="10" y1="10" x2="10" y2="140" stroke="#ccd"/><path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2"/>
        <text x="12" y="20" font-size="10" fill="#667">${t.num(1, { style: 'percent' })}</text><text x="390" y="155" font-size="10" fill="#667" text-anchor="end">${formatMoney(f.lec.at(-1)[0], cur, t)}</text><text x="12" y="155" font-size="10" fill="#667">0</text></svg>
      <div class="help">${t('{n} simulated years. Probability that annual loss exceeds each amount.', { n: t.num(f.iterations) })}</div>`;
  }

  function currentDraft() {
    return { ...risk, ...readForm(), id: risk.id, ref: risk.ref };
  }

  let scoreTimer = null;
  const shown = {}; // the results on screen, with their ratings
  let lastOption;

  // ---------- assistant ----------
  function drawAdvice(d) {
    const host = $('#advice');
    if (!host) return;
    const items = riskAdvice(d, method, { t, risks: reg.risks, domains, hasAssets: Boolean(ar) });
    // From the linked assets: new vulnerabilities to review, or assets to link for a library scenario.
    const nNew = weakData?.counts?.new ?? 0;
    if (!isNew && !selectedKeys(risk.analysis).length) items.unshift({ id: 'studio', level: 'todo', step: 'identify', text: t('Open the analysis map: pick the assets, vulnerabilities, threats and consequences that apply, and get ratings and controls from them.'), act: { kind: 'studio' } });
    if (nNew) items.unshift({ id: 'weak-new', level: 'alert', step: 'identify', text: t.n(nNew, '{n} new vulnerability was found on the linked assets: decide whether it applies.', '{n} new vulnerabilities were found on the linked assets: decide whether they apply.', { n: nNew }), act: { kind: 'weak' } });
    else if (ar && !assetIds.length && scenarioById.get(risk.meta?.scenario)?.types?.length && ar.assets.some((a) => scenarioById.get(risk.meta.scenario).types.includes(a.type)))
      items.unshift({ id: 'link-assets', level: 'todo', step: 'identify', text: t('Link the assets this scenario affects to see their weaknesses and known vulnerabilities.'), act: { kind: 'assets' } });
    const steps = { identify: t('Identification'), inherent: t('Assessment'), treatment: t('Treatment'), residual: t('Residual risk'), monitor: t('Monitoring') };
    mount(host, items.length
      ? html`<ul class="advice">${items.map((a, i) => html`<li class="adv-${a.level}"><span class="adv-ico">${ADVICE_ICON[a.level]}</span><div><div class="small muted">${steps[a.step]}</div><div>${a.text}</div>${a.act && editable ? html`<button type="button" class="link small" data-advice="${i}">${adviceLabel(a.act)}</button>` : ''}</div></li>`)}</ul>`
      : html`<p class="small muted">${t('Nothing to point out: this risk is complete and up to date.')}</p>`);
    host._items = items;
  }
  function adviceLabel(act) {
    return { accept: t('See the acceptance'), studio: t('Open the analysis map'), weak: t('Review them'), assets: t('Choose assets'), scenario: t('Use this scenario'), category: t('Set this category'), ratings: t('Use typical ratings'), controls: t('See proposed controls'), residual: t('Estimate it'), review: t('Set the date'), link: t('Open it') }[act.kind] ?? t('Do it');
  }
  function runAdvice(act) {
    if (act.kind === 'studio') return studio('map');
    if (act.kind === 'accept') return $('#sec-acceptance')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (act.kind === 'weak') return $('#weak-sec')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (act.kind === 'assets') return chooseAssets();
    if (act.kind === 'scenario') return applyScenario(scenarioById.get(act.id), { ratings: false });
    if (act.kind === 'category') {
      $('#rf')['meta.category'].value = act.id;
      return onEdit();
    }
    if (act.kind === 'ratings') return useRatings();
    if (act.kind === 'controls') {
      showAllSuggestions = true;
      drawSuggestions(currentDraft());
      return $('#suggest')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (act.kind === 'residual') return estimate();
    if (act.kind === 'review') {
      $('#rf').review_date.value = act.date;
      return onEdit();
    }
    if (act.kind === 'link') return go(`#/registers/${reg.id}/risks/${act.id}`);
  }

  // ---------- acceptance above appetite ----------
  function drawAcceptance() {
    const host = $('#acceptance');
    if (!host || isNew) return;
    acceptanceBox(host, {
      risk,
      method,
      canEdit: editable,
      isOwner: (risk.approvers ?? []).some((u) => u.id === state.user.id),
      unsaved: () => dirty,
      done(next) {
        const mine = dirty ? readForm() : {};
        risk = { ...risk, ...next, ...mine, ...(mine.treatment && !mine.treatment.option ? { treatment: { ...mine.treatment, option: next.treatment?.option ?? '' } } : {}), status: next.status };
        reg.risks = reg.risks.map((x) => (x.id === next.id ? { ...x, ...next } : x));
        page();
        $('#sec-acceptance')?.scrollIntoView({ block: 'center' });
      },
    });
    if (query.at === 'acceptance') {
      query = {};
      setTimeout(() => $('#sec-acceptance')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
    }
  }

  // ---------- suppliers tied to the risk ----------
  let sup = null;
  async function loadSuppliers() {
    if (isNew) return;
    sup = await api.get(`/api/risks/${risk.id}/suppliers`).catch(() => null);
    drawSuppliers();
  }
  function drawSuppliers() {
    const host = $('#risk-sup');
    if (!host || !sup || (!sup.suppliers.length && !sup.available.length)) return;
    mount(host, html`<div class="field"><span>${t('Suppliers')}</span>
      ${sup.suppliers.length ? html`<ul class="plain">${sup.suppliers.map((s) => html`<li><a href="#/suppliers/${s.id}"><b>${s.name}</b></a> ${tierChip(s.tier)} <span class="small muted">${s.viaAsset.length ? t('through {assets}', { assets: s.viaAsset.join(', ') }) : ''}</span>${s.gaps.filter((g) => g.level === 'alert').map((g) => html` <span class="tag red">${g.text}</span>`)}</li>`)}</ul>` : html`<div class="small muted">${t('No supplier is tied to this risk.')}</div>`}
      ${sup.canEdit && sup.available.length ? html`<button type="button" class="btn small" id="pick-sup">${t('Choose suppliers…')}</button>` : ''}</div>`);
    $('#pick-sup', host)?.addEventListener('click', async () => {
      // Those tied through an asset stay tied through it; here people choose the direct links.
      const direct = new Set(sup.suppliers.filter((s) => s.direct).map((s) => s.id));
      const list = [...sup.available, ...sup.suppliers.filter((s) => s.direct && !sup.available.some((a) => a.id === s.id))];
      const r = await modal({
        title: t('Suppliers tied to this risk'),
        body: html`<p class="small muted">${t('Suppliers of the affected assets are tied to the risk without being chosen here. The choice is saved at once.')}</p>
          <input type="search" id="sq" placeholder="${t('Search suppliers…')}" aria-label="${t('Search suppliers…')}" style="width:100%;margin-bottom:8px">
          <div class="pick-list">${list.map((s) => html`<label class="check" data-name="${`${s.ref} ${s.name}`.toLowerCase()}"><input type="checkbox" value="${s.id}" ${direct.has(s.id) ? 'checked' : ''}> <span>${s.name} ${tierChip(s.tier)}</span></label>`)}</div>`,
        actions: [{ label: t('Cancel'), value: () => null }, { label: t('Save'), kind: 'primary', value: (root) => api.put(`/api/risks/${risk.id}/suppliers`, { supplier_ids: $$('input[type=checkbox]:checked', root).map((x) => x.value) }) }],
        onMount: (root) => $('#sq', root).addEventListener('input', (e) => {
          for (const x of $$('[data-name]', root)) x.classList.toggle('hidden', !x.dataset.name.includes(e.target.value.toLowerCase()));
        }),
      });
      if (!r) return;
      sup = r;
      drawSuppliers();
    });
  }

  // ---------- weaknesses and vulnerabilities of the linked assets ----------
  async function loadWeak() {
    if (!ar) return;
    if (isNew || !(risk.asset_ids ?? []).length) weakData = { assets: [], counts: { new: 0 } };
    else {
      try {
        weakData = await api.get(`/api/risks/${risk.id}/weaknesses`);
      } catch {
        weakData = { assets: [], counts: { new: 0 } };
      }
    }
    drawWeak();
    drawAdvice(currentDraft());
    if (weakScroll && weakData.assets.length) {
      weakScroll = false;
      $('#weak-sec')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
  function drawWeak() {
    const host = $('#weak');
    if (!host || !weakData) return;
    const unsaved = [...assetIds].sort().join() !== [...(risk.asset_ids ?? [])].sort().join();
    mount(host, html`${unsaved ? html`<p class="note small">${t('Save the risk to see the weaknesses of the assets you just linked.')}</p>` : ''}${editable && !unsaved && weakData.counts.new ? html`<p><button type="button" class="btn btn-sm" data-start-agent="triage">✦ ${t('Sort them with the assistant')}</button></p>` : ''}${weakPanel(weakData, { editable: editable && !unsaved, showAll: weakShowAll })}`);
  }
  // The field where a methodology records vulnerabilities, if it has one.
  const vulnField = c.fields.find((f) => /vulnerab/i.test(f.id) && f.type !== 'select');
  async function weakAct(act, assetId, key) {
    const found = findItem(weakData, assetId, key);
    if (!found?.item) return;
    const { group, item } = found;
    const status = { confirm: 'confirmed', treat: 'confirmed', dismiss: 'dismissed', fixed: 'fixed', reset: '' }[act];
    try {
      weakData = await api.put(`/api/risks/${risk.id}/weaknesses`, { asset_id: assetId, key, status });
    } catch (e) {
      return toast(e.message, 'error');
    }
    if (act === 'confirm' || act === 'treat') {
      keepEdits();
      // Record it in the methodology's vulnerability field.
      if (vulnField) {
        const line = itemLine(group, item);
        const cur = String(risk.data?.[vulnField.id] ?? '');
        if (!cur.includes(line)) (risk.data ??= {})[vulnField.id] = cur ? `${cur}\n${line}` : line;
      }
      if (act === 'treat') {
        const d = currentDraft();
        const base = { owner_id: d.treatment.owner_id || null, due: d.treatment.due || '' };
        if (key.startsWith('wk:')) {
          for (const id of weaknessById.get(item.id)?.controls ?? []) {
            if (!controlById.has(id) || actions.some((a) => a.control === id && a.status !== 'cancelled')) continue;
            actions.push(actionFor(controlById.get(id), d.treatment.option, t, base));
          }
        } else {
          const title = t('Fix {id} on {asset}', { id: item.id, asset: `${group.asset.ref} ${group.asset.name}` });
          if (!actions.some((a) => a.title === title)) actions.push({ ...actionFor(controlById.get('sec-patch'), d.treatment.option, t, base), title, type: 'corrective', strategy: 'likelihood', due: item.due >= new Date().toISOString().slice(0, 10) ? item.due : base.due, note: item.fix || '' });
        }
        if (!d.treatment.option) {
          const opt = suggestOption(method, actions);
          if (opt) risk.treatment = { ...risk.treatment, option: opt };
        }
        toast(t('Treatment actions added. Save the risk to keep them.'), 'info');
      }
      onEdit();
      renderTab();
      if (act === 'treat') $('#actions')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    drawWeak();
    drawAdvice(currentDraft());
  }

  // ---------- analysis map ----------
  function drawAnalysis() {
    const host = $('#analysis');
    if (!host) return;
    const keys = selectedKeys(risk.analysis);
    const inc = risk.analysis?.included;
    const name = (k) => keyLabel(k, risk.analysis, t, ar?.assets);
    mount(host, html`<div class="an-box"><div class="card-head"><div><b>${t('Analysis map')}</b> <span class="small muted">${t('Assets → Vulnerabilities → Threats → Consequences')}</span></div>
        <button type="button" class="btn ${keys.length ? '' : 'primary'} btn-sm" data-studio="map">${keys.length ? t('Open the map') : t('Build the analysis map')}</button></div>
      ${keys.length
        ? html`<div class="an-stages">${STAGES.map((s) => {
            const list = keys.filter((k) => stageOf(k) === s).map(name).filter(Boolean);
            return html`<div class="an-stage st-${s}"><div class="small"><b>${t(STAGE_LABEL[s])}</b> ${list.length}</div>${list.slice(0, 3).map((x) => html`<div class="small an-item" title="${x}">${x}</div>`)}${list.length > 3 ? html`<div class="small muted">${t('and {n} more', { n: list.length - 3 })}</div>` : ''}</div>`;
          })}</div>${inc ? html`<p class="small muted">${t('Included in the risk by {name}, {time}', { name: inc.name, time: timeAgo(inc.at) })}</p>` : html`<p class="small muted">${t('Not included in the risk yet: open the map to assess and treat it.')}</p>`}`
        : html`<p class="small muted">${t('See everything that could apply to this risk, select what fits your environment, then get the assessment and the treatment from it.')}</p>`}</div>`);
  }
  function drawRelated() {
    const host = $('#related');
    if (!host) return;
    const draft = { ...risk, asset_ids: assetIds, treatment: { ...risk.treatment, actions } };
    const list = isNew ? [] : relatedRisks(draft, reg.risks, { limit: 5 });
    host.classList.toggle('hidden', !list.length);
    mount(host, html`<h3>${t('Related risks')}</h3><ul class="plain">${list.map(({ risk: r, shared }) => html`<li><a href="#/registers/${reg.id}/risks/${r.id}"><b>${r.ref}</b> ${r.title}</a><div class="small muted">${t('Shares: {items}', { items: shared.slice(0, 3).map((k) => keyLabel(k, null, t, ar?.assets)).filter(Boolean).join(' · ') })}</div></li>`)}</ul>`);
  }
  async function studio(step) {
    if (isNew) {
      studioAfterSave = step;
      toast(t('The risk is created first, then the map opens.'), 'info');
      await save();
      studioAfterSave = '';
      return;
    }
    if (studioOpen) return;
    studioOpen = true;
    keepEdits();
    await openStudio({
      reg,
      risk: { ...risk, asset_ids: assetIds, treatment: { ...risk.treatment, actions } },
      users: dir.users,
      editable,
      step,
      domains,
      onChange: (a) => {
        risk.analysis = a;
        drawAnalysis();
      },
      onApply: include,
    });
    studioOpen = false;
  }
  // Write the choices made in the studio into the risk, save it, and confirm the vulnerabilities selected.
  async function include({ graph, choices, previous }) {
    const r = applyAnalysis({ ...risk, asset_ids: assetIds, treatment: { ...risk.treatment, actions } }, graph, method, choices, { t, previous });
    risk = { ...risk, ...r.risk, analysis: risk.analysis };
    actions = (r.risk.treatment?.actions ?? []).map((a) => ({ ...a }));
    if (ar) assetIds = (r.risk.asset_ids ?? []).filter((id) => assetById.has(id));
    onEdit();
    renderTab();
    if (!(await save())) return toast(t('The analysis is in the form below. Complete it and save.'), 'info');
    try {
      if (ar && risk.asset_ids?.length) {
        const on = new Set(graph.nodes.filter((n) => n.on).map((n) => n.key));
        const view = await api.get(`/api/risks/${risk.id}/weaknesses`);
        const items = view.assets.flatMap((g) => [...g.weaknesses.filter((w) => on.has(`wk:${w.id}`)), ...g.vulns.filter((v) => on.has(`vu:${v.id}`))].filter((x) => x.status !== 'confirmed').map((x) => ({ asset_id: g.asset.id, key: x.key, status: 'confirmed' })));
        if (items.length) weakData = await api.put(`/api/risks/${risk.id}/weaknesses`, { items: items.slice(0, 500) });
      }
      risk.analysis = (await api.post(`/api/risks/${risk.id}/analysis`, { ops: [{ op: 'included', lines: r.lines }] })).analysis;
    } catch (e) {
      toast(e.message, 'error');
    }
    renderTab();
    if (choices.treat) $('#sec-treatment')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast(choices.treat ? t('Analysis included. The treatment plan is ready: check owners and dates.') : t('Analysis included in the risk.'));
  }

  // ---------- library ----------
  function applyScenario(sc, { ratings = false } = {}) {
    if (!sc) return;
    keepEdits();
    const d = riskFromScenario(method, sc, { t, ratings });
    let filled = 0;
    if (!risk.title?.trim()) (risk.title = d.title), filled++;
    for (const [k, v] of Object.entries(d.data)) if (!String(risk.data?.[k] ?? '').trim()) ((risk.data ??= {})[k] = v), filled++;
    for (const [k, v] of Object.entries(d.inherent)) if (risk.inherent?.[k] === undefined) ((risk.inherent ??= {})[k] = v), filled++;
    risk.meta = { ...risk.meta, scenario: sc.id, category: risk.meta?.category || sc.cat, ...(sc.source ? { source: sc.source } : {}) };
    onEdit();
    renderTab();
    toast(filled ? t('Filled the empty fields from the scenario. Proposed controls are in the Treatment section.') : t('Linked to the scenario. Its proposed controls are in the Treatment section.'), 'info');
  }

  async function fromLibrary() {
    keepEdits();
    const text = `${risk.title ?? ''} ${Object.values(risk.data ?? {}).join(' ')}`.trim();
    const matched = text ? matchScenarios(text, { t, limit: 8, min: 0.12 }).map((m) => m.scenario) : [];
    const ranked = rankScenarios({ domains, categories: risk.meta?.category ? [risk.meta.category] : [], method, risks: [], t }).map((x) => x.scenario);
    let list = [...new Set([...matched, ...ranked])].slice(0, 40);
    const body = (items) => html`<div class="scn-pick" style="max-height:420px;overflow:auto">${items.map((sc, i) => html`<label class="scn-row"><input type="radio" name="scn" value="${sc.id}" ${i === 0 ? 'checked' : ''}><div style="flex:1"><div><b>${t(sc.title)}</b> ${catTag(sc.cat)}${matched.includes(sc) ? html`<span class="tag green">${t('Matches your text')}</span>` : ''}</div><div class="small muted">${t(sc.description)}</div></div><button type="button" class="link small" data-more="${sc.id}">${t('Details')}</button></label>`)}</div>`;
    const res = await modal({
      title: t('From the risk library'),
      wide: true,
      body: html`<input type="search" id="lib-q" aria-label="${t('Search the library…')}" placeholder="${t('Search the library…')}" style="width:100%;margin-bottom:8px" value="">
        <div id="lib-list">${body(list)}</div>
        <label class="check" style="margin-top:8px"><input type="checkbox" id="lib-rate" ${Object.keys(risk.inherent ?? {}).length ? '' : 'checked'}> ${t('Use typical ratings as a starting point')}</label>
        <p class="help">${t('Only empty fields are filled. The scenario’s proposed controls appear in the Treatment section.')}</p>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Use this scenario'), kind: 'primary', value: (root) => ({ id: $('input[name=scn]:checked', root)?.value, ratings: $('#lib-rate', root).checked }) }],
      onMount(root) {
        $('#lib-q', root).addEventListener('input', (e) => {
          const q = e.target.value.trim();
          list = q ? matchScenarios(q, { t, limit: 40, min: 0.12 }).map((m) => m.scenario) : [...new Set([...matched, ...ranked])].slice(0, 40);
          mount($('#lib-list', root), list.length ? body(list) : html`<p class="muted">${t('No library scenario matches.')}</p>`);
        });
        on(root, 'click', '[data-more]', (e, b) => {
          e.preventDefault();
          const sc = scenarioById.get(b.dataset.more);
          modal({ title: t(sc.title), wide: true, body: scenarioDetail(sc), actions: [{ label: t('Close'), value: () => null }] });
        });
      },
    });
    if (res?.id) applyScenario(scenarioById.get(res.id), { ratings: res.ratings });
  }

  function useRatings() {
    const sc = scenarioById.get(risk.meta?.scenario);
    if (!sc) return;
    keepEdits();
    risk.inherent = { ...scenarioRatings(method, sc), ...risk.inherent };
    onEdit();
    renderTab();
    toast(t('Typical ratings applied. Adjust them to your situation.'), 'info');
  }

  function estimate() {
    keepEdits();
    if (!Object.keys(risk.inherent ?? {}).length) return toast(t('Rate the inherent risk first.'), 'error');
    if (!actions.some((a) => a.status !== 'cancelled')) return toast(t('Add treatment actions first.'), 'error');
    risk.residual = estimateResidual(method, risk.inherent, actions);
    onEdit();
    renderTab();
    $('#sec-residual')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast(t('Estimated as if the planned actions were in place and effective. Review each rating.'), 'info');
  }

  // ---------- treatment actions ----------
  function drawActions() {
    const host = $('#actions');
    if (!host) return;
    const users = dir.users;
    const elsewhere = sharedControls(reg.risks, risk.id);
    const today = new Date().toISOString().slice(0, 10);
    mount(host, html`${actions.length
        ? html`<table class="data actions-table"><thead><tr><th>${t('Action')}</th><th>${t('Owner')}</th><th>${t('Due')}</th><th>${t('Status')}</th><th></th></tr></thead><tbody>${actions.map((a, i) => {
            const ctl = controlById.get(a.control);
            const late = a.due && a.due < today && !['done', 'cancelled'].includes(a.status);
            return html`<tr class="${a.status === 'cancelled' ? 'muted' : ''}">
              <td><input type="text" data-act="${i}" data-k="title" value="${a.title}" aria-label="${t('Action')}">
                <div class="small muted">${ctl ? html`<a href="#" data-ctl="${ctl.id}">${t('Control: {name}', { name: t(ctl.name) })}</a> · ` : ''}${a.type ? t(CONTROL_TYPES[a.type] ?? a.type) : ''}${a.strategy ? ` · ${t(STRATEGIES[a.strategy === 'reduce' ? 'likelihood' : a.strategy] ?? '')}` : ''}${elsewhere.get(a.control)?.length ? html` · <span class="tag green" title="${t('The same control treats these risks: plan it once')}">${t('Also in {refs}', { refs: elsewhere.get(a.control).slice(0, 3).join(', ') })}</span>` : ''}</div>${checkLine(a) || Number.isFinite(a.cost) ? html`<div class="small muted">${Number.isFinite(a.cost) ? `${formatMoney(a.cost, costIn, t)} ` : ''}${checkLine(a)}</div>` : ''}</td>
              <td><select data-act="${i}" data-k="owner_id" aria-label="${t('Owner')}"><option value="">—</option>${users.map((u) => html`<option value="${u.id}" ${u.id === a.owner_id ? 'selected' : ''}>${u.display_name}</option>`)}</select></td>
              <td><input type="date" data-act="${i}" data-k="due" value="${a.due ?? ''}" class="${late ? 'late' : ''}" aria-label="${t('Due')}"></td>
              <td><select data-act="${i}" data-k="status" aria-label="${t('Status')}">${ACTION_STATUSES.map((st) => html`<option value="${st}" ${st === a.status ? 'selected' : ''}>${t(ACTION_STATUS_LABEL[st])}</option>`)}</select></td>
              <td class="nowrap"><button type="button" class="btn btn-sm" data-more-act="${i}">${t('Details…')}</button>${editable ? html` <button type="button" class="link" data-rm-act="${i}" aria-label="${t('Remove')}">✕</button>` : ''}</td></tr>`;
          })}</tbody></table>`
        : html`<p class="small muted" style="margin:4px 0">${t('No actions yet. Add proposed controls below, or your own action.')}</p>`}
      ${editable ? html`<button type="button" class="btn btn-sm" id="add-act">${t('+ Own action')}</button>` : ''}
      ${actions.length ? html`<span class="small muted" style="margin-left:8px">${t('{done} of {n} done', { done: actions.filter((a) => a.status === 'done').length, n: actions.filter((a) => a.status !== 'cancelled').length })}</span>` : ''}`);
  }

  // Note, cost, evidence and check of one action.
  async function moreAct(i) {
    keepEdits();
    const saved = isNew ? null : (savedActions.find((a) => a.id === actions[i].id) ?? null);
    const r = await actionDialog({ reg, risk, action: actions[i], saved, editable, currency: costIn });
    if (r?.patch) {
      actions[i] = { ...actions[i], ...r.patch };
      onEdit();
      drawActions();
    } else if (r?.checked) {
      // The check is saved at once: keep the other edits of the page, take the action and the version from it.
      const at = r.checked.treatment.actions;
      savedActions = at.map((a) => ({ ...a }));
      const fresh = at.find((a) => a.id === actions[i].id);
      if (fresh) actions[i] = { ...actions[i], status: fresh.status, check: fresh.check, done_by: fresh.done_by, done_name: fresh.done_name, done_at: fresh.done_at };
      risk.version = r.checked.version;
      drawActions();
      updateLive();
    }
  }

  function drawSuggestions(d) {
    const host = $('#suggest');
    if (!host || !editable) return;
    const list = suggestControls(d, method, { domains, t, limit: 12 });
    const strategy = strategyOfOption(d.treatment.option);
    if (!list.length || strategy === 'accept' || strategy === 'pursue') return mount(host, '');
    const shown = showAllSuggestions ? list : list.slice(0, 4);
    mount(host, html`<div class="suggest-box"><div class="card-head" style="margin-bottom:4px"><h3>${t('Proposed controls')}</h3><span class="small muted">${t('From the library, ranked for this risk')}</span></div>
      ${shown.map(({ control: ctl, reasons }) => html`<div class="sug-row"><div style="flex:1"><div><b>${t(ctl.name)}</b> <span class="tag" title="${t(CONTROL_TYPE_HELP[ctl.type] ?? '')}">${t(CONTROL_TYPES[ctl.type] ?? ctl.type)}</span><span class="tag">${t(EFFORT[ctl.effort] ?? '')}</span></div>
          <div class="small muted">${t(ctl.description)}</div>${reasons.length ? html`<div class="small why">${reasons.slice(0, 2).join(' · ')}</div>` : ''}</div>
        <div class="sug-btns"><button type="button" class="link small" data-ctl="${ctl.id}">${t('Details')}</button><button type="button" class="btn btn-sm" data-add-ctl="${ctl.id}">${t('Add')}</button></div></div>`)}
      ${list.length > shown.length ? html`<button type="button" class="link small" id="more-sug">${t.n(list.length - shown.length, 'Show {n} more', 'Show {n} more')}</button>` : ''}</div>`);
  }

  function addControl(id) {
    keepEdits();
    const ctl = controlById.get(id);
    const d = currentDraft();
    actions.push(actionFor(ctl, d.treatment.option, t, { owner_id: d.treatment.owner_id || null, due: d.treatment.due || '' }));
    // Pick the treatment decision from the actions when none was taken yet.
    if (!d.treatment.option) {
      const opt = suggestOption(method, actions);
      if (opt) risk.treatment = { ...risk.treatment, option: opt };
    }
    onEdit();
    renderTab();
    $('#actions')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function updateLive() {
    clearTimeout(scoreTimer);
    scoreTimer = setTimeout(() => {
      const d = currentDraft();
      const results = {};
      for (const which of ['inherent', 'residual']) {
        const res = Object.keys(d[which]).length ? assess(method, d[which], { seed }) : null;
        results[which] = res;
        shown[which] = { res, inputs: d[which] };
        $$(`[data-result=${which}]`).forEach((el) => mount(el, resultHtml(which, res)));
        const det = $(`[data-detail=${which}]`);
        if (det) {
          if (res?.errors?.length) mount(det, html`<div class="help">${res.errors.map((e) => `${e.label}${t(': ')}${t(e.text)}`).join(' · ')}</div>`);
          else if (res?.assumed) mount(det, html`<div class="help">${assumedText(res, t)}</div>`);
          else if (res && !res.complete && Object.keys(d[which]).length) mount(det, html`<div class="help">${t('Still to rate: {factors}', { factors: res.missing.map((id) => c.factors.find((f) => f.id === id)?.label).join(', ') })}</div>`);
          else mount(det, html`${res?.neutral ? html`<div class="help">${neutralText(res, t)}</div>` : ''}${fairDetail(res)}`);
        }
      }
      d.inherent_result = results.inherent;
      d.residual_result = results.residual;
      const tasks = riskTasks(d, method, t).map((task) => ({ ...task, target: { describe: 'identify', owner: 'identify', inherent: 'inherent', treatment: 'treatment', plan: 'treatment', acceptance: 'acceptance', residual: 'residual', review: 'identify' }[task.id] }));
      const host = $('#tasks');
      if (host) mount(host, taskList(tasks, { onClick: true }));
      drawAdvice(d);
      if (lastOption !== d.treatment.option) {
        lastOption = d.treatment.option;
        drawSuggestions(d);
      }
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
          ${!isNew && editable ? html`<button class="btn" id="texts" title="${t('Write the texts of this risk in another language')}">${t('Languages')}${Object.keys(risk.translations ?? {}).length ? ' ✓' : ''}</button>` : ''}
          ${!isNew && can(reg.myRole, 'editor') ? html`<button class="btn danger" id="del">${t('Delete')}</button>` : ''}
          ${editable ? html`<button class="btn primary" id="save">${isNew ? t('Create risk') : t('Save')}</button>` : ''}
        </div>
      </div>
      <div id="conflict"></div>
      ${isNew ? '' : html`<nav class="tabs">${[['risk', t('Risk')], ['map', t('Mind map')], ['discussion', risk.comment_count ? t('Discussion ({n})', { n: risk.comment_count }) : t('Discussion')], ['history', t('History')]].map(([k, l]) => html`<a href="#/registers/${reg.id}/risks/${risk.id}?tab=${k}" data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</a>`)}</nav>`}
      <div id="tab"></div>`);
    $('#save')?.addEventListener('click', save);
    $('#del')?.addEventListener('click', remove);
    $('#texts')?.addEventListener('click', async () => {
      if (dirty) return toast(t('Save the risk first.'), 'error');
      const texts = await textsDialog(risk, method);
      if (!texts) return;
      risk.translations = texts;
      toast(t('Saved'));
      page();
    });
    $('#ai-draft')?.addEventListener('click', aiDraft);
    renderTab();
  }

  function renderTab() {
    $$('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    // A fresh container each time, so delegated listeners do not pile up.
    const host = document.createElement('div');
    $('#tab').replaceChildren(host);
    if (tab === 'risk') {
      mount(host, html`<div class="split"><div>${formHtml()}</div>
        <aside class="sticky">
          <div class="card"><h3>${t('Current level')}</h3>
            <div class="result-box"><div class="small muted">${t('Inherent')}</div><div data-result="inherent"></div></div>
            <div class="result-box" style="margin-top:8px"><div class="small muted">${t('Residual')}</div><div data-result="residual"></div></div></div>
          <div class="card assistant"><h3>${t('Next steps')}</h3><div id="advice"></div></div>
          <div class="card" id="related"></div>
          <div class="card"><h3>${t('Tasks for this risk')}</h3><div id="tasks"></div></div>
          <div class="card"><h3>${t('Process')}</h3><ul class="tasks">${c.process.phases.map((p, i) => {
            const at = c.process.phases.findIndex((x) => x.id === risk.stage);
            return html`<li><span class="st ${i < at ? 'done' : i === at ? 'info' : 'todo'}">${i < at ? '✓' : i === at ? '•' : ''}</span><div>${p.name}<span class="note">${i === at ? t('Current stage') : ''}</span></div></li>`;
          })}</ul></div>
        </aside></div>`);
      host.addEventListener('click', (e) => {
        const a = e.target.closest('[data-wk-act]');
        if (a) return weakAct(a.dataset.wkAct, a.dataset.asset, a.dataset.key);
        const sh = e.target.closest('[data-wk-show]');
        if (sh) return showItem(weakData, sh.dataset.asset, sh.dataset.wkShow);
        if (e.target.closest('[data-wk-showall]')) {
          weakShowAll = true;
          drawWeak();
        }
      });
      if (weakData) drawWeak();
      else loadWeak();
      loadSuppliers();
      const form = $('#rf');
      form.addEventListener('input', onEdit);
      form.addEventListener('change', (e) => {
        if (e.target.type === 'radio') $$(`input[name="${e.target.name}"]`).forEach((r) => r.parentElement.classList.toggle('sel', r.checked));
        onEdit();
      });
      on(host, 'click', '[data-explain]', (e, b) => {
        e.preventDefault();
        const which = b.dataset.explain;
        if (shown[which]?.res) explainDialog(method, shown[which].res, shown[which].inputs, which === 'inherent' ? t('How the inherent risk is calculated') : t('How the residual risk is calculated'));
      });
      on(host, 'click', '[data-studio]', (e, b) => studio(b.dataset.studio));
      drawAnalysis();
      drawRelated();
      on(host, 'click', '[data-task]', (e, li) => $(`#sec-${li.dataset.task}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      $('#pick-assets', host)?.addEventListener('click', chooseAssets);
      $('#from-lib', host)?.addEventListener('click', fromLibrary);
      $('#show-scn', host)?.addEventListener('click', (e) => {
        e.preventDefault();
        showScenario(scenarioById.get(risk.meta.scenario), { addable: false });
      });
      $('#unlink-scn', host)?.addEventListener('click', () => {
        keepEdits();
        const { scenario, ...rest } = risk.meta;
        risk.meta = rest;
        onEdit();
        renderTab();
      });
      $('#est-res', host)?.addEventListener('click', estimate);
      on(host, 'click', '[data-advice]', (e, b) => runAdvice($('#advice')._items[Number(b.dataset.advice)].act));
      on(host, 'click', '[data-ctl]', (e, b) => {
        e.preventDefault();
        modal({ title: t(controlById.get(b.dataset.ctl).name), wide: true, body: controlDetail(controlById.get(b.dataset.ctl)), actions: [{ label: t('Close'), value: () => null }] });
      });
      on(host, 'click', '[data-add-ctl]', (e, b) => addControl(b.dataset.addCtl));
      on(host, 'click', '#more-sug', () => {
        showAllSuggestions = true;
        drawSuggestions(currentDraft());
      });
      on(host, 'click', '#add-act', () => {
        keepEdits();
        const d = currentDraft();
        actions.push({ id: Math.random().toString(36).slice(2, 10), control: '', title: '', type: '', strategy: '', owner_id: d.treatment.owner_id || null, due: d.treatment.due || '', status: 'planned', note: '' });
        onEdit();
        drawActions();
        $$('[data-k=title]', host).at(-1)?.focus();
      });
      on(host, 'click', '[data-more-act]', (e, b) => moreAct(Number(b.dataset.moreAct)));
      on(host, 'click', '[data-rm-act]', (e, b) => {
        keepEdits();
        actions.splice(Number(b.dataset.rmAct), 1);
        onEdit();
        drawActions();
        drawSuggestions(currentDraft());
      });
      drawActions();
      drawAcceptance();
      lastOption = undefined;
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
    const verb = { comment: N_('{name} commented'), create: N_('{name} created the risk'), update: N_('{name} updated the risk'), delete: N_('{name} deleted the risk'), 'accept-request': N_('{name} asked for the acceptance'), 'accept-approve': N_('{name} approved the acceptance'), 'accept-refuse': N_('{name} refused the acceptance'), 'accept-end': N_('The acceptance ended'), 'comment-edited': N_('{name} edited a comment'), 'comment-deleted': N_('{name} deleted a comment'), analysis: N_('{name} worked on the analysis'), weaknesses: N_('{name} reviewed weaknesses and vulnerabilities'), 'action-checked': N_('{name} checked an action'), 'action-returned': N_('{name} sent an action back') };
    const line = (a) => {
      const name = html`<b>${a.user_name ?? t('System')}</b>`;
      return raw(verb[a.action] ? t(verb[a.action], { name }) : t('{name} {action}', { name, action: html`${a.action}` }));
    };
    mount(host, html`<div class="card" style="max-width:860px"><h2>${t('History')}</h2>${items.length ? html`<ul class="feed">${items.map((a) => html`<li>${avatar(a.user_name ?? t('System'), a.user_id ?? 'sys', 'sm')}<div style="flex:1">${line(a)}${a.action.startsWith('action-') ? html`<div class="small muted">${a.summary}</div>` : ''}${whyOf(a)}</div><time title="${a.at}">${timeAgo(a.at)}</time></li>`)}</ul>` : html`<p class="muted">${t('No history yet.')}</p>`}<p class="help">${t('Version {n}.', { n: risk.version })}</p></div>`);
  }

  function onEdit() {
    if (!dirty) {
      dirty = true;
      setEditing(true);
    }
    updateLive();
  }

  // ---------- actions ----------
  // Why the level, the decision or the status changed, when the register asks for it. Returns null to go on editing.
  async function askReason(body) {
    const mode = reg.config?.reasons ?? 'off';
    if (isNew || mode === 'off' || !lastSaved) return '';
    const after = { ...risk, ...body };
    for (const k of ['inherent', 'residual']) after[`${k}_result`] = Object.keys(after[k] ?? {}).length ? assess(method, after[k], { seed }) : null;
    if (!reasonNeeded(lastSaved, after)) return '';
    return modal({
      title: t('Why this change?'),
      body: html`<p class="muted small">${t('The level, the decision or the status of this risk changes. The reason stays in its history.')}</p><label class="field"><span>${t('Reason')}</span><textarea id="why" rows="3" maxlength="1000"></textarea></label>`,
      actions: [
        { label: t('Cancel'), value: () => null },
        ...(mode === 'ask' ? [{ label: t('Save without a reason'), value: () => '' }] : []),
        { label: t('Save'), kind: 'primary', value: (root) => {
          const why = $('#why', root).value.trim();
          if (!why && mode === 'require') return toast(t('This register asks for a reason'), 'error'), false;
          return why;
        } },
      ],
    });
  }
  async function save(force = false) {
    const form = $('#rf');
    if (!form) return false;
    if (!form.reportValidity()) return false;
    const body = { ...readForm(), version: risk.version, force: force === true };
    const reason = await askReason(body);
    if (reason === null) return false;
    if (reason) body.reason = reason;
    const btn = $('#save');
    btn.disabled = true;
    try {
      const saved = isNew ? await api.post(`/api/registers/${reg.id}/risks`, body) : await api.put(`/api/risks/${risk.id}`, body);
      dirty = false;
      setEditing(false);
      toast(isNew ? t('{ref} created', { ref: saved.ref }) : t('Saved'));
      if (isNew) return go(`#/registers/${reg.id}/risks/${saved.id}${studioAfterSave ? `?studio=${studioAfterSave}` : ''}`);
      risk = { ...risk, ...saved };
      takeSaved();
      weakData = null;
      // Other risks of the register may have moved meanwhile; this one is fresh.
      reg.risks = reg.risks.map((x) => (x.id === saved.id ? { ...x, ...saved } : x));
      mount($('#conflict'), '');
      page();
      return true;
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
    dirty = false;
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
  liveScoped('analysis', (d) => {
    if (d.riskId !== risk.id || d.byId === state.user.id) return;
    risk.analysis = d.analysis;
    drawAnalysis();
  });
  if (!isNew && ['map', 'assess', 'treat'].includes(query.studio)) studio(query.studio);
  liveScoped('risk', async (d) => {
    if (d.riskId !== risk.id || d.byId === state.user.id) return;
    if (d.action === 'deleted') {
      toast(t('{name} deleted this risk', { name: d.by }), 'error');
      dirty = false;
      return go(`#/registers/${reg.id}?view=risks`);
    }
    if (!dirty) {
      risk = await api.get(`/api/risks/${risk.id}`);
      takeSaved();
      weakData = null;
      toast(t('{name} updated this risk', { name: d.by }), 'info');
      page();
    } else {
      mount($('#conflict'), html`<div class="banner"><span>${raw(t('{name} just saved a newer version of this risk.', { name: html`<b>${d.by}</b>` }))}</span><button class="btn btn-sm" id="reload-risk">${t('Load their version')}</button></div>`);
      $('#reload-risk').onclick = async () => {
        risk = await api.get(`/api/risks/${risk.id}`);
        takeSaved();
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

  // Leaving the page or closing the tab asks first while this is true (see app.js).
  onLeave(guardUnsaved(() => dirty));
  page();
}
