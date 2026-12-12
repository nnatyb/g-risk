// Risk library: sample risk scenarios grouped by category, the catalog of treatment controls, and the
// identification guide (questions per category, sectors and their standards). Users browse it, open the
// details, and add scenarios to a register as draft risks.
import { getLibrary } from '../lib/api.js';
import { html, mount, $, $$, on } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { setCrumbs, onQueryChange, setQuery } from '../lib/shell.js';
import { CATEGORIES, DOMAINS, CONTROLS, SCENARIOS, CONTROL_TYPES, CONTROL_FAMILIES, STRATEGIES, EFFORT, scenarioById, controlById, familyOf, matchScenarios, scenariosForMethod, tokens } from '/core/kb/index.js';
import { catTag, domainLabel, dots, showScenario, showControl, addScenariosToRegister } from '../lib/kb-ui.js';

const VIEWS = [
  ['scenarios', 'Risk scenarios'],
  ['controls', 'Controls'],
  ['guide', 'Identification guide'],
];
const VIEW_LABEL = { scenarios: () => t('Risk scenarios'), controls: () => t('Controls'), guide: () => t('Identification guide') };

export async function renderLibrary(view, _params, query) {
  const lib = await getLibrary();
  let tab = VIEWS.some(([k]) => k === query.view) ? query.view : 'scenarios';
  const f = { q: query.q ?? '', cat: query.cat ?? '', domain: query.domain ?? '', method: query.method ?? '', others: true };
  const c = { q: '', family: '', type: '', strategy: '', domain: '' };
  const selected = new Set();

  function shell() {
    setCrumbs([{ label: t('Risk library') }]);
    mount(view, html`
      <div class="page-head"><div><h1>${t('Risk library')}</h1>
        <p>${t('{scenarios} risk scenarios in {categories} categories and {controls} treatment controls, drawn from recognized standards and methods. Use them to identify risks and choose how to treat them.', { scenarios: SCENARIOS.length, categories: CATEGORIES.length, controls: CONTROLS.length })}</p></div></div>
      <nav class="tabs">${VIEWS.map(([k]) => html`<a href="#/library?view=${k}" data-tab="${k}" class="${k === tab ? 'active' : ''}">${VIEW_LABEL[k]()}</a>`)}</nav>
      <div id="tab"></div>`);
    renderTab();
  }
  function renderTab() {
    $$('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    const host = $('#tab');
    ({ scenarios, controls, guide })[tab](host);
  }

  // ----- scenarios -----
  function scenarios(host) {
    const methods = lib.filter((m) => m.kind === 'builtin');
    mount(host, html`<div class="toolbar">
        <input type="search" id="q" placeholder="${t('Search scenarios…')}" value="${f.q}">
        <select id="f-cat"><option value="">${t('All categories')}</option>${CATEGORIES.map((x) => html`<option value="${x.id}" ${f.cat === x.id ? 'selected' : ''}>${x.icon} ${t(x.label)}</option>`)}</select>
        <select id="f-dom"><option value="">${t('All sectors')}</option>${DOMAINS.filter((d) => d.id !== 'general').map((d) => html`<option value="${d.id}" ${f.domain === d.id ? 'selected' : ''}>${t(d.label)}</option>`)}</select>
        <select id="f-method"><option value="">${t('Any methodology')}</option>${methods.map((m) => html`<option value="${m.id}" ${f.method === m.id ? 'selected' : ''}>${m.name}</option>`)}</select>
        <span style="flex:1"></span>
        <button class="btn primary" id="add-sel" disabled>${t('Add selected to a register…')}</button>
      </div><div id="list"></div>`);
    const draw = () => {
      let list = SCENARIOS;
      if (f.method) {
        const m = lib.find((x) => x.id === f.method);
        const allowed = new Set(scenariosForMethod(m ?? { id: f.method }).map((s) => s.id));
        list = list.filter((s) => allowed.has(s.id));
      }
      if (f.cat) list = list.filter((s) => s.cat === f.cat);
      if (f.domain) list = list.filter((s) => !s.domains?.length || s.domains.includes(f.domain));
      if (f.q) {
        const hits = new Map(matchScenarios(f.q, { t, limit: 500, min: 0.12 }).map((m) => [m.scenario.id, m.score]));
        list = list.filter((s) => hits.has(s.id)).sort((a, b) => hits.get(b.id) - hits.get(a.id));
      }
      const groups = CATEGORIES.map((cat) => ({ cat, items: list.filter((s) => s.cat === cat.id) })).filter((g) => g.items.length);
      mount($('#list', host), list.length
        ? groups.map((g) => html`<section class="card lib-group"><div class="card-head"><h2>${g.cat.icon} ${t(g.cat.label)} <span class="muted small">${g.items.length}</span></h2></div>
            <p class="muted small" style="margin-top:-6px">${t(g.cat.description)}</p>
            <div class="scn-pick">${g.items.map((s) => html`<div class="scn-row">
              <input type="checkbox" value="${s.id}" ${selected.has(s.id) ? 'checked' : ''} aria-label="${t('Select')}">
              <div style="flex:1;cursor:pointer" data-open="${s.id}"><div><b>${t(s.title)}</b> ${(s.domains ?? []).map((d) => html`<span class="tag blue">${domainLabel(d)}</span>`)}${s.methods?.includes(f.method) ? html`<span class="tag green">${t('Method example')}</span>` : ''}</div>
                <div class="small muted">${t(s.description)}</div></div>
              <div class="small nowrap muted" title="${t('Typical likelihood and impact')}">${dots(s.likelihood, t('Likelihood'))}<br>${dots(s.impact, t('Impact'))}</div></div>`)}</div></section>`)
        : html`<div class="card empty"><p class="muted">${t('No scenario matches these filters.')}</p></div>`);
      const btn = $('#add-sel', host);
      btn.disabled = !selected.size;
      btn.textContent = selected.size ? t.n(selected.size, 'Add {n} selected to a register…', 'Add {n} selected to a register…') : t('Add selected to a register…');
    };
    draw();
    const bind = (sel, key, ev = 'change') =>
      $(sel, host).addEventListener(ev, (e) => {
        f[key] = e.target.value;
        draw();
      });
    bind('#q', 'q', 'input');
    bind('#f-cat', 'cat');
    bind('#f-dom', 'domain');
    bind('#f-method', 'method');
    on(host, 'change', '.scn-row input[type=checkbox]', (e, cb) => {
      cb.checked ? selected.add(cb.value) : selected.delete(cb.value);
      const btn = $('#add-sel', host);
      btn.disabled = !selected.size;
      btn.textContent = selected.size ? t.n(selected.size, 'Add {n} selected to a register…', 'Add {n} selected to a register…') : t('Add selected to a register…');
    });
    on(host, 'click', '[data-open]', (e, el) => showScenario(scenarioById.get(el.dataset.open)));
    $('#add-sel', host).addEventListener('click', () => addScenariosToRegister([...selected]));
  }

  // ----- controls -----
  function controls(host) {
    const frameworks = ['ISO/IEC 27001', 'NIST CSF', 'CIS', 'ISO 22301', 'ISO 45001', 'ISO 9001', 'GDPR'];
    mount(host, html`<div class="toolbar">
        <input type="search" id="cq" placeholder="${t('Search controls…')}" value="${c.q}">
        <select id="c-fam"><option value="">${t('All families')}</option>${Object.entries(CONTROL_FAMILIES).map(([k, v]) => html`<option value="${k}" ${c.family === k ? 'selected' : ''}>${t(v)}</option>`)}</select>
        <select id="c-type"><option value="">${t('All types')}</option>${Object.entries(CONTROL_TYPES).map(([k, v]) => html`<option value="${k}" ${c.type === k ? 'selected' : ''}>${t(v)}</option>`)}</select>
        <select id="c-str"><option value="">${t('Any effect')}</option>${Object.entries(STRATEGIES).filter(([k]) => k !== 'accept').map(([k, v]) => html`<option value="${k}" ${c.strategy === k ? 'selected' : ''}>${t(v)}</option>`)}</select>
        <select id="c-fw"><option value="">${t('Any framework')}</option>${frameworks.map((x) => html`<option value="${x}" ${c.framework === x ? 'selected' : ''}>${x}</option>`)}</select>
      </div><div id="clist"></div>`);
    const draw = () => {
      const q = tokens(c.q);
      const list = CONTROLS.filter((x) => {
        if (c.family && familyOf(x) !== c.family) return false;
        if (c.type && x.type !== c.type) return false;
        if (c.strategy && !x.strategy.includes(c.strategy)) return false;
        if (c.framework && !(x.refs ?? []).some((r) => r.startsWith(c.framework))) return false;
        if (q.length) {
          const text = tokens(`${x.name} ${t(x.name)} ${x.description} ${t(x.description)} ${(x.refs ?? []).join(' ')}`);
          if (!q.every((w) => text.some((y) => y.startsWith(w)))) return false;
        }
        return true;
      });
      const fams = Object.keys(CONTROL_FAMILIES).map((k) => ({ k, items: list.filter((x) => familyOf(x) === k) })).filter((g) => g.items.length);
      mount($('#clist', host), list.length
        ? html`<div class="table-wrap card" style="padding:0"><table class="data"><thead><tr><th>${t('Control')}</th><th>${t('Type')}</th><th>${t('Effect')}</th><th>${t('Effort')}</th><th>${t('References')}</th></tr></thead><tbody>
            ${fams.map((g) => html`<tr class="group-row"><td colspan="5"><b>${t(CONTROL_FAMILIES[g.k])}</b> <span class="muted small">${g.items.length}</span></td></tr>
              ${g.items.map((x) => html`<tr class="row-link" data-ctl="${x.id}"><td><b>${t(x.name)}</b><div class="small muted">${t(x.description)}</div></td>
                <td class="small nowrap">${t(CONTROL_TYPES[x.type] ?? x.type)}</td>
                <td class="small">${x.strategy.map((s) => t(STRATEGIES[s] ?? s)).join(', ')}</td>
                <td class="small nowrap">${t(EFFORT[x.effort] ?? '')}</td>
                <td class="small">${(x.refs ?? []).slice(0, 3).map((r) => html`<span class="tag ref nowrap">${r}</span>`)}</td></tr>`)}`)}
          </tbody></table></div>`
        : html`<div class="card empty"><p class="muted">${t('No control matches these filters.')}</p></div>`);
    };
    draw();
    const bind = (sel, key, ev = 'change') =>
      $(sel, host).addEventListener(ev, (e) => {
        c[key] = e.target.value;
        draw();
      });
    bind('#cq', 'q', 'input');
    bind('#c-fam', 'family');
    bind('#c-type', 'type');
    bind('#c-str', 'strategy');
    bind('#c-fw', 'framework');
    on(host, 'click', 'tr[data-ctl]', (e, tr) => showControl(controlById.get(tr.dataset.ctl)));
  }

  // ----- guide -----
  function guide(host) {
    mount(host, html`
      <div class="card"><h2>${t('How to identify risks')}</h2>
        <ol class="steps">
          <li><b>${t('Set the context.')}</b> ${t('Agree on the objectives, the scope and who should take part: people who run the activity, not only managers.')}</li>
          <li><b>${t('Go category by category.')}</b> ${t('Ask the questions below. Each answer that worries someone is a candidate risk.')}</li>
          <li><b>${t('Check the library.')}</b> ${t('Compare with the sample scenarios of your sector to find what the group missed.')}</li>
          <li><b>${t('Write each risk as cause, event and consequence.')}</b> ${t('“Because of a cause, an event may happen, leading to a consequence.” Specific risks are easier to rate and to treat.')}</li>
          <li><b>${t('Give every risk an owner.')}</b> ${t('Then assess it, decide the treatment and pick controls — G-Risk proposes them at each step.')}</li>
        </ol>
        <p class="help">${t('In a register, the Identify risks button runs this workshop for you: questions, ranked scenarios and your own risks in one place.')}</p></div>
      <h2 style="margin:18px 0 10px">${t('Categories and the questions to ask')}</h2>
      <div class="cards">${CATEGORIES.map((x) => html`<div class="card"><h3>${x.icon} ${t(x.label)}</h3><p class="small muted">${t(x.description)}</p>
        <ul class="plain small">${x.prompts.map((p) => html`<li>• ${t(p)}</li>`)}</ul>
        <a class="small" href="#/library?view=scenarios&cat=${x.id}">${t.n(SCENARIOS.filter((s) => s.cat === x.id).length, 'See {n} scenario', 'See {n} scenarios')}</a></div>`)}</div>
      <h2 style="margin:18px 0 10px">${t('Sectors')}</h2>
      <div class="cards">${DOMAINS.map((d) => html`<div class="card"><h3>${t(d.label)}</h3><p class="small muted">${t(d.description)}</p>
        <div class="small"><div class="field-label">${t('Key categories')}</div>${d.focus.map((id) => catTag(id))}</div>
        <div class="small" style="margin-top:6px"><div class="field-label">${t('Standards and rules usually in scope')}</div>${d.standards.map((s) => html`<span class="tag ref">${s}</span>`)}</div>
        ${d.id !== 'general' ? html`<a class="small" href="#/library?view=scenarios&domain=${d.id}">${t('See the scenarios')}</a>` : ''}</div>`)}</div>`);
  }

  onQueryChange((q) => {
    tab = VIEWS.some(([k]) => k === q.view) ? q.view : 'scenarios';
    if (q.cat !== undefined) f.cat = q.cat;
    if (q.domain !== undefined) f.domain = q.domain;
    if (q.method !== undefined) f.method = q.method;
    renderTab();
  });
  shell();
}
// setQuery is kept for deep links from other pages.
void setQuery;
