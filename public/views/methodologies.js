// Methodology library, detail pages, the selection guide and the composer that builds a custom
// methodology out of parts of several others.
import { linkFields, linkGroups, tidyLinks } from '/core/links.js';
import { api, getLibrary, invalidateLibrary } from '../lib/api.js';
import { html, mount, $, $$, on, toast, confirmBox, chip } from '../lib/dom.js';
import { state, setCrumbs, go } from '../lib/shell.js';
import { t } from '../lib/i18n.js';
import { N_ } from '/core/i18n.js';
import { sortedLevels, heatmapGrid } from '/core/engine.js';
import { validateMethodology } from '/core/validate.js';
import { SLOTS, emptyMethodology, forkMethodology, takeSlot, addItem, removeItem, composeMethodology, describeProvenance } from '/core/compose.js';
import { optionLabel } from '/core/methodology-i18n.js';
import { methodologyMap } from '/core/mindmaps.js';
import { mapInto, heatmap } from '../lib/widgets.js';
import { newRegisterModal } from './registers.js';
import { groupMethods } from '/core/recommend.js';
import { CATEGORIES, scenariosForMethod, scenarioById } from '/core/kb/index.js';
import { showScenario } from '../lib/kb-ui.js';
import { currencySelect } from '../lib/money-ui.js';
import { currencyOf } from '/core/money.js';
import { formatMoney } from '/core/stats.js';

const MODEL_LABEL = { product: N_('Likelihood × impact (product)'), weighted_sum: N_('Weighted sum'), matrix: N_('Lookup matrix'), fair: N_('Monte Carlo simulation (FAIR)'), lda: N_('Loss distribution simulation') };
const UNIT_LABEL = { currency: N_('currency'), per_year: N_('per year'), probability: N_('probability') };
const ROLE_TAG = { likelihood: N_('likelihood'), impact: N_('impact'), detection: N_('detection'), occurrence: N_('occurrence'), velocity: N_('velocity'), vulnerability: N_('vulnerability'), reduction: N_('reduction'), control_strength: N_('controls'), kri: N_('key indicators'), trustworthiness: N_('trustworthiness'), loss_frequency: N_('frequency'), loss_severity: N_('severity') };
const modelLabel = (model) => (MODEL_LABEL[model] ? t(MODEL_LABEL[model]) : model);

const accessTag = (m) => (m.access.shared ? html`<span class="tag green">${t('Offered to everyone')}</span>` : html`<span class="tag" title="${t('Seen by its author, the people of the registers that use it, and administrators')}">${t('Limited')}</span>`);

// ---------- library ----------
export async function renderLibrary(view) {
  setCrumbs([{ label: t('Methodology library') }]);
  const lib = await getLibrary(true);
  const custom = lib.filter((m) => m.kind !== 'builtin');
  const builtin = lib.filter((m) => m.kind === 'builtin');
  const tile = (m) => html`<a class="tile" href="#/methodologies/${m.id}">
    <h3>${m.name}</h3>
    <div class="meta">${modelLabel(m.components.scoring.model)} · ${t.n(m.components.process.phases.length, '{n} phase', '{n} phases')} · ${t.n(m.components.factors.length, '{n} factor', '{n} factors')}</div>
    <div class="small">${(m.summary ?? '').slice(0, 190)}${(m.summary ?? '').length > 190 ? '…' : ''}</div>
    <div class="tags">${(m.tags ?? []).slice(0, 5).map((tag) => html`<span class="tag">${tag}</span>`)}${m.basedOn ? html`<span class="tag blue">${t('Composed')}</span>` : ''}${m.access ? accessTag(m) : ''}</div></a>`;
  mount(view, html`
    <div class="page-head">
      <div><h1>${t('Methodology library')}</h1><p>${t('Use a recognized methodology as is, or compose your own by taking the process from one, the factors from another, and the scoring and risk levels from a third. Every part keeps a record of where it came from.')}</p></div>
      <div class="actions"><a class="btn" href="#/guide">${t('Which one fits me?')}</a>${state.me.canManageMethodologies ? html`<a class="btn primary" href="#/compose">✚ ${t('Build your own')}</a>` : ''}</div>
    </div>
    ${custom.length ? html`<h2>${t('Custom methodologies')}</h2><div class="cards" style="margin-bottom:24px">${custom.map(tile)}</div>` : ''}
    <h2>${t('Built-in methodologies')}</h2>
    ${groupMethods(builtin).map((g) => html`<h3 class="group-title">${t(g.label)}</h3><div class="cards">${g.methods.map(tile)}</div>`)}`);
}

// ---------- detail ----------
// Sample risks of a methodology: its documented examples first, then the library scenarios of the categories
// it is designed for, grouped by category.
function sampleRisks(m) {
  const list = scenariosForMethod(m);
  if (!list.length) return '';
  const own = list.filter((s) => s.methods?.includes(m.id));
  const groups = CATEGORIES.map((c) => ({ c, items: list.filter((s) => s.cat === c.id) })).filter((g) => g.items.length);
  return html`<div class="card" id="samples"><div class="card-head"><h2>${t('Sample risks')}</h2><a class="btn btn-sm" href="#/library?view=scenarios&method=${m.id}">${t('Open in the risk library')}</a></div>
    <p class="muted small" style="margin-top:-4px">${own.length ? t('{own} classic examples of this methodology and {n} more scenarios from the categories it covers. Use them to identify risks in a register.', { own: own.length, n: list.length - own.length }) : t('{n} scenarios from the categories this methodology covers. Use them to identify risks in a register.', { n: list.length })}</p>
    ${groups.map((g) => html`<details class="sample-group" ${g.items.some((s) => own.includes(s)) ? 'open' : ''}><summary><b>${g.c.icon} ${t(g.c.label)}</b> <span class="muted small">${g.items.length}</span></summary>
      <ul class="plain">${g.items.map((s) => html`<li><a href="#" data-scn="${s.id}">${t(s.title)}</a>${own.includes(s) ? html` <span class="tag green">${t('Method example')}</span>` : ''}</li>`)}</ul></details>`)}</div>`;
}

export async function renderMethodology(view, [id]) {
  const lib = await getLibrary();
  const m = lib.find((x) => x.id === id) ?? (await api.get(`/api/methodologies/${id}`));
  const c = m.components;
  setCrumbs([{ label: t('Methodology library'), href: '#/methodologies' }, { label: m.name }]);
  const custom = m.kind !== 'builtin';
  const everyone = state.me.directory === 'everyone';
  const grid = heatmapGrid(m);
  const pct = (x) => t.num(x, { style: 'percent', maximumFractionDigits: 0 });
  mount(view, html`
    <div class="page-head">
      <div><h1>${m.name}</h1><p>${m.summary}</p>${m.reference ? html`<p class="small muted">${m.reference}</p>` : ''}${m.access ? accessTag(m) : ''}</div>
      <div class="actions">
        ${state.me.canManageMethodologies ? html`<a class="btn" href="#/compose?from=${m.id}">${custom && m.access?.canEdit ? t('Edit') : t('Customize a copy')}</a>` : ''}
        ${custom && m.access?.canEdit && !everyone ? html`<button class="btn" id="offer">${m.access.shared ? t('Stop offering to everyone') : t('Offer to everyone')}</button>` : ''}
        ${custom && m.access?.canEdit ? html`<button class="btn danger" id="del">${t('Delete')}</button>` : ''}
        ${state.me.canCreateRegisters ? html`<button class="btn primary" id="use">${t('Use for a new register')}</button>` : ''}
      </div>
    </div>
    <div class="card"><div class="card-head"><h2>${t('Methodology map')}</h2><span class="small muted">${custom ? t('Every part of the method at a glance, with where each part comes from.') : t('Every part of the method at a glance.')}</span></div><div id="mm"></div></div>
    <div class="grid2" style="align-items:start">
      <div>
        ${m.strengths ? html`<div class="card"><h2>${t('Strengths')}</h2><ul>${m.strengths.map((s) => html`<li>${s}</li>`)}</ul>${m.limitations ? html`<h3>${t('Limitations')}</h3><ul>${m.limitations.map((s) => html`<li>${s}</li>`)}</ul>` : ''}</div>` : ''}
        <div class="card"><h2>${t('Process')}</h2><ol>${c.process.phases.map((p) => html`<li><b>${p.name}</b><div class="small muted">${p.description ?? ''}</div></li>`)}</ol></div>
        <div class="card"><h2>${t('Identification fields')}</h2><ul>${c.fields.map((f) => html`<li>${f.label}${f.required ? ' *' : ''} <span class="small muted">${f.help ?? ''}</span>${f.prompts ? html`<details class="small"><summary>${t('Guided checklist')} · ${f.options.length}</summary><ul>${f.options.map((o, i) => html`<li><b>${optionLabel(f, o)}</b> ${f.prompts[i]}</li>`)}</ul></details>` : ''}</li>`)}</ul></div>
        ${custom ? html`<div class="card"><h2>${t('Where each part comes from')}</h2><table class="data"><tbody>${describeProvenance(m, lib, t).map((r) => html`<tr><td>${t(r.label)}</td><td>${r.sources.filter(Boolean).join(', ') || html`<span class="muted">${t('custom')}</span>`}</td></tr>`)}</tbody></table></div>` : ''}
      </div>
      <div>
        <div class="card"><h2>${t('Assessment')}</h2>
          <p><b>${t('Scoring:')}</b> ${modelLabel(c.scoring.model)}</p>
          ${c.scoring.params?.note ? html`<p class="small muted">${c.scoring.params.note}</p>` : ''}
          ${c.factors.map((f) => html`<div class="factor ${f.inScore === false ? 'info' : ''}"><h4>${f.label}${f.inScore === false ? html` <span class="tag">${t('informational')}</span>` : f.effect === 'modifier' ? html` <span class="tag blue">${t('optional, adjusts the score')}</span>` : ''}</h4>
            ${f.scale.type === 'range' ? html`<div class="small muted">${f.scale.unit ? t('Range estimate (minimum / most likely / maximum), {unit}', { unit: UNIT_LABEL[f.scale.unit] ? t(UNIT_LABEL[f.scale.unit]) : f.scale.unit.replace('_', ' ') }) : t('Range estimate (minimum / most likely / maximum)')}</div>` : html`<div class="small">${sortedLevels(f.scale).map((l) => `${l.value} ${l.label}${f.effect === 'modifier' ? ` (×${t.num(l.multiplier)})` : ''}`).join(' · ')}</div>`}
            ${f.dimensions ? html`<div class="small muted">${t('Rated on: {list}', { list: f.dimensions.map((d) => d.label).join(', ') })}</div>` : ''}</div>`)}
        </div>
        <div class="card"><h2>${t('Risk levels')}</h2>
          <table class="data"><tbody>${[...c.levels.bands].sort((a, b) => b.min - a.min).map((b) => html`<tr><td>${chip(b)}</td><td class="small">${t('from {value}', { value: c.levels.basis === 'currency' ? formatMoney(b.min, currencyOf(m), t) : pct(b.min) })}${c.levels.appetite === b.id ? html` <span class="tag green">${t('appetite')}</span>` : ''}</td><td class="small">${b.action ?? ''}</td></tr>`)}</tbody></table>
          ${c.levels.note ? html`<p class="small muted" style="margin-top:8px">${c.levels.note}</p>` : ''}
          ${grid ? html`<div style="margin-top:14px">${heatmap(m, [], 'inherent', t('Risk matrix'))}</div>` : ''}
        </div>
        <div class="card"><h2>${t('Treatment options')}</h2><ul>${c.treatment.options.map((o) => html`<li><b>${o.label}</b> <span class="small muted">${o.description ?? ''}</span></li>`)}</ul>
          <h3>${t('Monitoring')}</h3><ul>${(c.monitoring.practices ?? []).map((p) => html`<li>${p}</li>`)}</ul></div>
      </div>
    </div>
    ${sampleRisks(m)}`);
  // Bound on the fresh card, so listeners do not pile up across visits.
  on($('#samples') ?? document.createElement('div'), 'click', '[data-scn]', (e, a) => {
    e.preventDefault();
    showScenario(scenarioById.get(a.dataset.scn));
  });
  mapInto($('#mm'), methodologyMap(m, { provenance: custom, library: lib, t }), { title: m.name, key: `m-${m.id}`, height: 460 });
  $('#use')?.addEventListener('click', () => newRegisterModal(m.id));
  $('#offer')?.addEventListener('click', async () => {
    try {
      const a = await api.put(`/api/methodologies/${m.id}/sharing`, { shared: !m.access.shared });
      invalidateLibrary();
      toast(a.shared ? t('Everyone can now use this methodology.') : t('Only you, the registers that use it and administrators see this methodology now.'));
      renderMethodology(view, [id]);
    } catch (e) {
      toast(e.message, 'error');
    }
  });
  $('#del')?.addEventListener('click', async () => {
    if (!(await confirmBox(t('Delete "{name}"? Registers already using it keep their own copy.', { name: m.name }), { okLabel: t('Delete'), danger: true }))) return;
    await api.del(`/api/methodologies/${m.id}`);
    invalidateLibrary();
    toast(t('Methodology deleted'));
    go('#/methodologies');
  });
}

// ---------- selection guide ----------
export async function renderGuide(view) {
  setCrumbs([{ label: t('Selection guide') }]);
  const [questions, lib] = await Promise.all([api.get('/api/recommend/questions'), getLibrary()]);
  const answers = JSON.parse(sessionStorage.getItem('cypher-risk:guide') ?? '{}');
  mount(view, html`
    <div class="page-head"><div><h1>${t('Which methodology fits your organization?')}</h1><p>${t('Answer a few questions. CYPHER-Risk ranks the methodologies and suggests hybrids that combine the strengths of several. Nothing is saved until you choose.')}</p></div></div>
    <div class="split-wide">
      <div class="card sticky" id="qs">${questions.map((q) => html`<div class="wizard-q"><div class="field-label">${q.label}</div><div class="opts">${q.options.map((o) => html`<label class="${answers[q.id] === o.id ? 'sel' : ''}"><input type="radio" name="${q.id}" value="${o.id}" ${answers[q.id] === o.id ? 'checked' : ''}>${o.label}</label>`)}</div></div>`)}
        <button class="btn" id="reset">${t('Start over')}</button></div>
      <div id="results"></div>
    </div>`);
  async function update() {
    sessionStorage.setItem('cypher-risk:guide', JSON.stringify(answers));
    const r = await api.post('/api/recommend', { answers });
    const answered = Object.keys(answers).length;
    mount($('#results'), html`
      ${!answered ? html`<div class="note">${t('Pick answers on the left. Results update as you go.')}</div>` : ''}
      ${r.hybrids.length ? html`<div class="card"><h2>${t('Suggested combinations')}</h2><p class="muted small">${t('Hybrids take each part from the methodology that does it best for your situation. You can adjust them before saving.')}</p>
        ${r.hybrids.map((h, i) => html`<div class="factor"><h4>${h.title}</h4><p class="small">${h.description}</p>${state.me.canManageMethodologies ? html`<button class="btn btn-sm primary" data-hybrid="${i}">${t('Build this hybrid')}</button>` : ''}</div>`)}</div>` : ''}
      <div class="card"><h2>${t('Ranking')}</h2>
        ${r.ranked.map((m, i) => html`<div class="factor"><div class="card-head" style="margin-bottom:6px"><h4 style="margin:0">${i + 1}. ${m.name}</h4><span class="small">${t('{pct}% match', { pct: m.pct })}</span></div>
          <div class="match"><div style="width:${m.pct}%"></div></div>
          <p class="small" style="margin-top:8px">${m.summary}</p>
          ${m.reasons.length ? html`<div class="small"><b>${t('Why:')}</b> ${m.reasons.join(' · ')}</div>` : ''}${m.concerns.length ? html`<div class="small" style="color:var(--warn)"><b>${t('Watch out:')}</b> ${m.concerns.join(' · ')}</div>` : ''}
          <div class="actions" style="margin-top:8px"><a class="btn btn-sm" href="#/methodologies/${m.id}">${t('Details')}</a>${state.me.canCreateRegisters ? html`<button class="btn btn-sm" data-use="${m.id}">${t('Use it')}</button>` : ''}</div></div>`)}
      </div>`);
    $('#results')._hybrids = r.hybrids;
  }
  on($('#qs'), 'change', 'input', (e, inp) => {
    answers[inp.name] = inp.value;
    $$(`input[name="${inp.name}"]`).forEach((x) => x.parentElement.classList.toggle('sel', x.checked));
    update();
  });
  $('#reset').addEventListener('click', () => {
    sessionStorage.removeItem('cypher-risk:guide');
    renderGuide(view);
  });
  on($('#results'), 'click', '[data-use]', (e, b) => newRegisterModal(b.dataset.use));
  on($('#results'), 'click', '[data-hybrid]', (e, b) => {
    const h = $('#results')._hybrids[Number(b.dataset.hybrid)];
    sessionStorage.setItem('cypher-risk:compose', JSON.stringify(composeMethodology(h.spec, lib, t)));
    go('#/compose?draft=1');
  });
  update();
}

// ---------- composer ----------
export async function renderComposer(view, _p, query) {
  if (!state.me.canManageMethodologies) throw Object.assign(new Error(t('Only risk managers and administrators can build methodologies.')), { status: 403 });
  const lib = await getLibrary(true);
  const name = (id) => lib.find((m) => m.id === id)?.name ?? id;
  const fork = (src, n) => forkMethodology(src, n ?? t('{name} (custom)', { name: src.name }), t);
  let editingId = null;
  let doc;
  if (query.draft && sessionStorage.getItem('cypher-risk:compose')) doc = JSON.parse(sessionStorage.getItem('cypher-risk:compose'));
  else if (query.from) {
    const src = lib.find((m) => m.id === query.from);
    if (src && src.kind !== 'builtin' && src.access?.canEdit) {
      doc = structuredClone(src);
      editingId = src.id;
    } else if (src) doc = fork(src);
  }
  doc ??= emptyMethodology(t('My custom methodology'), t);
  setCrumbs([{ label: t('Methodology library'), href: '#/methodologies' }, { label: editingId ? t('Edit {name}', { name: doc.name }) : t('Build your own methodology') }]);

  mount(view, html`
    <div class="page-head">
      <div><h1>${editingId ? t('Edit methodology') : t('Build your own methodology')}</h1><p>${t('Pick each part from the methodology that suits your environment. The map on the right updates as you go and shows where each part comes from. CYPHER-Risk checks that the parts fit together before you save.')}</p></div>
      <div class="actions"><button class="btn primary" id="save">${t('Save methodology')}</button></div>
    </div>
    <div class="split" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)">
      <div id="slots"></div>
      <div class="sticky"><div class="card" style="padding:12px"><div id="mm"></div></div><div id="check"></div></div>
    </div>`);
  let widget = null;

  const sourceSelect = (slot, current) => html`<select data-slot="${slot}" aria-label="${t(SLOTS[slot].label)}" style="width:auto;max-width:280px"><option value="">${t('Choose a source…')}</option>${lib.map((m) => html`<option value="${m.id}" ${m.id === current ? 'selected' : ''}>${m.name}</option>`)}</select>`;

  function draw() {
    const c = doc.components;
    const p = doc.provenance ?? {};
    mount($('#slots'), html`
      <div class="card"><label class="field"><span>${t('Name')}</span><input type="text" id="m-name" value="${doc.name}"></label>
        <label class="field"><span>${t('Summary')}</span><textarea id="m-summary" rows="2">${doc.summary ?? ''}</textarea></label>
        <div class="inline" style="justify-content:flex-start"><span class="small muted flex-none">${t('Start from:')}</span><select id="fork" aria-label="${t('Start from:')}" style="max-width:320px"><option value="">${t('— a copy of —')}</option>${lib.map((m) => html`<option value="${m.id}">${m.name}</option>`)}</select><button class="btn btn-sm" id="blank">${t('Blank')}</button></div></div>
      ${Object.entries(SLOTS).map(([slot, def]) => html`<div class="slot"><header><div><b>${t(def.label)}</b><div class="small muted">${t(def.help)}</div></div>${def.kind === 'whole' ? sourceSelect(slot, p[slot]) : html`<span class="small muted">${t('{n} selected', { n: c[slot].length })}</span>`}</header><div>${slotBody(slot, def)}</div></div>`)}`);
    refresh();
  }

  function slotBody(slot, def) {
    const c = doc.components;
    if (def.kind === 'items') {
      const picked = new Map(c[slot].map((x) => [x.id, doc.provenance?.[slot]?.[x.id]]));
      return html`${slot === 'fields' ? linksEditor() : ''}<div class="pick-list">${lib.map((m) => html`<h5>${m.name}</h5>${m.components[slot].map((it) => {
        const on = picked.get(it.id) === m.id;
        const clash = !on && picked.has(it.id);
        return html`<label class="check" style="margin-bottom:4px" title="${clash ? t('Replaces "{label}" from {source}', { label: it.label, source: name(picked.get(it.id)) }) : ''}"><input type="checkbox" data-item="${slot}" data-src="${m.id}" data-id="${it.id}" ${on ? 'checked' : ''}><span>${it.label}${slot === 'factors' && it.inScore === false ? html` <span class="tag">${t('info')}</span>` : ''}${slot === 'factors' && it.role ? html` <span class="tag">${ROLE_TAG[it.role] ? t(ROLE_TAG[it.role]) : it.role}</span>` : ''}${clash ? html` <span class="tag amber">${t('same id')}</span>` : ''}</span></label>`;
      })}`)}</div>`;
    }
    if (slot === 'process') return html`<ol class="small" style="margin:0">${c.process.phases.map((ph) => html`<li>${ph.name}</li>`)}</ol>`;
    if (slot === 'scoring') return html`<div class="small">${modelLabel(c.scoring.model)}${c.scoring.model === 'matrix' ? ` (${c.scoring.params?.matrix?.length}×${c.scoring.params?.matrix?.[0]?.length})` : ''}</div>`;
    if (slot === 'levels') return levelsEditor();
    if (slot === 'treatment') return html`<div class="small">${c.treatment.options.map((o) => o.label).join(' · ')}</div>`;
    return html`<div class="small">${(c.monitoring.practices ?? []).join(' · ')}</div>`;
  }

  // Fields taken from several methods that hold the same thing: ask them once.
  function linksEditor() {
    const groups = linkGroups(doc);
    if (!groups.length) return '';
    const label = (id) => doc.components.fields.find((f) => f.id === id)?.label ?? id;
    return html`<div class="note" style="margin-bottom:10px"><b>${t('These fields seem to hold the same thing')}</b><div class="small muted">${t('Linked fields are asked once: the others are filled with the same text.')}</div>
      ${groups.map((g, i) => html`<label class="check" style="margin:6px 0 0"><input type="checkbox" data-link="${i}" ${g.fields.slice(1).every((id) => doc.components.fields.find((f) => f.id === id).same === g.fields[0]) ? 'checked' : ''}><span>${g.fields.map(label).join(' = ')}</span></label>`)}</div>`;
  }

  function levelsEditor() {
    const L = doc.components.levels;
    const bands = [...L.bands].sort((a, b) => a.min - b.min);
    const currency = L.basis === 'currency';
    return html`<div class="small muted" style="margin-bottom:6px">${currency ? html`${t('Thresholds in annualized loss (currency). Adjust them to your risk appetite.')} <span style="display:inline-block;margin-top:6px">${currencySelect('m-currency', currencyOf(doc))}</span>` : t('Thresholds as a share of the maximum score (0–100%). Adjust them to your risk appetite.')}</div>
      <table class="data"><thead><tr><th>${t('Level')}</th><th>${t('From')}</th><th>${t('Color')}</th><th>${t('Appetite')}</th><th>${t('Required action')}</th></tr></thead><tbody>
      ${bands.map((b) => html`<tr><td><input type="text" data-band="${b.id}" data-k="label" value="${b.label}"></td>
        <td><input type="number" step="any" min="0" data-band="${b.id}" data-k="min" value="${currency ? b.min : Math.round(b.min * 1000) / 10}" style="width:100px"></td>
        <td><input type="color" data-band="${b.id}" data-k="color" value="${b.color}"></td>
        <td><input type="radio" name="appetite" value="${b.id}" ${L.appetite === b.id ? 'checked' : ''}></td>
        <td><input type="text" data-band="${b.id}" data-k="action" value="${b.action ?? ''}"></td></tr>`)}</tbody></table>`;
  }

  function refresh() {
    const v = validateMethodology(doc, t);
    mount($('#check'), html`<div class="card"><h3>${t('Consistency check')}</h3>${v.valid ? html`<p><span class="tag green">${t('Ready to save')}</span> ${t('All parts fit together.')}</p>` : html`<div class="err-list"><b>${t('Fix these before saving:')}</b><ul>${v.errors.map((e) => html`<li>${e.msg}</li>`)}</ul></div>`}${v.warnings.length ? html`<div class="note warn"><ul style="margin:0 0 0 16px;padding:0">${v.warnings.map((w) => html`<li>${w.msg}</li>`)}</ul></div>` : ''}
      <p class="help">${t("Tip: a lookup matrix must match the number of levels of the likelihood and impact factors you picked. FAIR and loss distribution scoring need their own range factors and currency levels.")}</p></div>`);
    const tree = methodologyMap({ ...doc, name: doc.name || t('Untitled') }, { provenance: true, library: lib, t });
    if (widget) widget.update(tree);
    else widget = mapInto($('#mm'), tree, { title: t('Methodology map'), key: 'compose', height: 420 });
  }

  on($('#slots'), 'change', '[data-slot]', (e, s) => {
    if (!s.value) return;
    doc = takeSlot(doc, s.dataset.slot, lib.find((m) => m.id === s.value));
    draw();
  });
  on($('#slots'), 'change', '[data-item]', (e, cb) => {
    const src = lib.find((m) => m.id === cb.dataset.src);
    doc = tidyLinks(cb.checked ? addItem(doc, cb.dataset.item, src, cb.dataset.id) : removeItem(doc, cb.dataset.item, cb.dataset.id));
    draw();
  });
  on($('#slots'), 'change', '[data-link]', (e, cb) => {
    doc = linkFields(doc, linkGroups(doc)[Number(cb.dataset.link)].fields, cb.checked);
    draw();
  });
  on($('#slots'), 'change', '[name=m-currency]', (e, s) => {
    const sc = doc.components.scoring;
    sc.params = { ...sc.params, currency: s.value };
    refresh();
  });
  on($('#slots'), 'change', '[data-band], input[name=appetite]', (e, el) => {
    const L = doc.components.levels;
    if (el.name === 'appetite') L.appetite = el.value;
    else {
      const b = L.bands.find((x) => x.id === el.dataset.band);
      const k = el.dataset.k;
      b[k] = k === 'min' ? (L.basis === 'currency' ? Number(el.value) : Number(el.value) / 100) : el.value;
    }
    refresh();
  });
  on($('#slots'), 'input', '#m-name, #m-summary', () => {
    doc.name = $('#m-name').value;
    doc.summary = $('#m-summary').value;
  });
  on($('#slots'), 'change', '#fork', (e, s) => {
    if (!s.value) return;
    doc = fork(lib.find((m) => m.id === s.value), doc.name);
    draw();
  });
  on($('#slots'), 'click', '#blank', () => {
    doc = emptyMethodology(doc.name, t);
    draw();
  });
  $('#save').addEventListener('click', async () => {
    doc.name = $('#m-name').value.trim();
    doc.summary = $('#m-summary').value.trim();
    if (!doc.name) return toast(t('Give the methodology a name.'), 'error');
    try {
      const saved = editingId ? await api.put(`/api/methodologies/${editingId}`, doc) : await api.post('/api/methodologies', doc);
      sessionStorage.removeItem('cypher-risk:compose');
      invalidateLibrary();
      toast(t('Methodology saved.'));
      go(`#/methodologies/${saved.id}`);
    } catch (e) {
      toast(e.details?.errors?.[0]?.msg ?? e.message, 'error');
    }
  });
  draw();
}
