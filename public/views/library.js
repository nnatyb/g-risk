// Risk library: sample risk scenarios grouped by category, the catalog of treatment controls, and the
// identification guide (questions per category, sectors and their standards). Users browse it, open the
// details, and add scenarios to a register as draft risks.
import { getLibrary, api } from '../lib/api.js';
import { html, mount, $, $$, on, toast, modal, confirmBox } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { N_ } from '/core/i18n.js';
import { setCrumbs, onQueryChange, setQuery } from '../lib/shell.js';
import { CATEGORIES, DOMAINS, CONTROLS, SCENARIOS, CONTROL_TYPES, CONTROL_FAMILIES, STRATEGIES, EFFORT, scenarioById, controlById, familyOf, matchScenarios, scenariosForMethod, tokens } from '/core/kb/index.js';
import { catTag, domainLabel, dots, showScenario, showControl, addScenariosToRegister } from '../lib/kb-ui.js';
import { WEAKNESSES, PLATFORMS, PLATFORM_FAMILIES, weaknessById, sevTag, kevTag, showWeakness, showVuln } from '../lib/weak-ui.js';
import { DEFAULT_ASSET_CONFIG } from '/core/assets.js';
import { timeAgo } from '../lib/shell.js';
import { createPager } from '../lib/pager.js';

const VIEWS = [
  ['scenarios', 'Risk scenarios'],
  ['controls', 'Controls'],
  ['weaknesses', 'Asset weaknesses'],
  ['vulns', 'Vulnerability database'],
  ['guide', 'Identification guide'],
];
const VIEW_LABEL = { scenarios: () => t('Risk scenarios'), controls: () => t('Controls'), weaknesses: () => t('Asset weaknesses'), vulns: () => t('Vulnerability database'), guide: () => t('Identification guide') };
// Where to download vulnerability feeds (opened in the person's browser; CYPHER-Risk itself never connects).
const FEEDS = [
  { name: 'CISA Known Exploited Vulnerabilities (KEV)', url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog', hint: N_('JSON or CSV. Small, updated on working days: the vulnerabilities attackers use now.') },
  { name: 'NVD (NIST National Vulnerability Database)', url: 'https://nvd.nist.gov/vuln/data-feeds', hint: N_('JSON feeds by year or recent changes, with affected products and versions. Upload the .json.gz file as it is.') },
  { name: 'OSV (open source packages)', url: 'https://osv.dev/', hint: N_('JSON advisories for open source libraries (npm, PyPI, Maven…); ZIP archives per ecosystem.') },
  { name: 'GitHub Advisory Database', url: 'https://github.com/advisories', hint: N_('OSV-format JSON advisories.') },
];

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
    // A fresh container each time, so delegated listeners do not pile up.
    const host = document.createElement('div');
    $('#tab').replaceChildren(host);
    ({ scenarios, controls, weaknesses, vulns, guide })[tab](host);
  }

  // ----- scenarios -----
  function scenarios(host) {
    const methods = lib.filter((m) => m.kind === 'builtin');
    mount(host, html`<div class="toolbar">
        <input type="search" id="q" aria-label="${t('Search scenarios…')}" placeholder="${t('Search scenarios…')}" value="${f.q}">
        <select id="f-cat" aria-label="${t('All categories')}"><option value="">${t('All categories')}</option>${CATEGORIES.map((x) => html`<option value="${x.id}" ${f.cat === x.id ? 'selected' : ''}>${x.icon} ${t(x.label)}</option>`)}</select>
        <select id="f-dom" aria-label="${t('All sectors')}"><option value="">${t('All sectors')}</option>${DOMAINS.filter((d) => d.id !== 'general').map((d) => html`<option value="${d.id}" ${f.domain === d.id ? 'selected' : ''}>${t(d.label)}</option>`)}</select>
        <select id="f-method" aria-label="${t('Any methodology')}"><option value="">${t('Any methodology')}</option>${methods.map((m) => html`<option value="${m.id}" ${f.method === m.id ? 'selected' : ''}>${m.name}</option>`)}</select>
        <span style="flex:1"></span>
        <button class="btn primary" id="add-sel" disabled>${t('Add selected to a register…')}</button>
      </div><div id="list"></div>`);
    const pager = createPager('scenarios', () => draw());
    pager.bind($('#list', host));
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
      const all = CATEGORIES.map((cat) => ({ cat, items: list.filter((s) => s.cat === cat.id) })).filter((g) => g.items.length);
      const shown = new Set(pager.slice(all.flatMap((g) => g.items)));
      const groups = all.map((g) => ({ ...g, total: g.items.length, continued: !shown.has(g.items[0]), items: g.items.filter((s) => shown.has(s)) })).filter((g) => g.items.length);
      mount($('#list', host), list.length
        ? html`${pager.bar('top')}${groups.map((g) => html`<section class="card lib-group"><div class="card-head"><h2>${g.cat.icon} ${t(g.cat.label)} <span class="muted small">${g.total}${g.continued ? ` · ${t('continued')}` : ''}</span></h2></div>
            <p class="muted small" style="margin-top:-6px">${t(g.cat.description)}</p>
            <div class="scn-pick">${g.items.map((s) => html`<div class="scn-row">
              <input type="checkbox" value="${s.id}" ${selected.has(s.id) ? 'checked' : ''} aria-label="${t('Select')}">
              <div style="flex:1;cursor:pointer" data-open="${s.id}"><div><b>${t(s.title)}</b> ${(s.domains ?? []).map((d) => html`<span class="tag blue">${domainLabel(d)}</span>`)}${s.methods?.includes(f.method) ? html`<span class="tag green">${t('Method example')}</span>` : ''}</div>
                <div class="small muted">${t(s.description)}</div></div>
              <div class="small nowrap muted" title="${t('Typical likelihood and impact')}">${dots(s.likelihood, t('Likelihood'))}<br>${dots(s.impact, t('Impact'))}</div></div>`)}</div></section>`)}${pager.bar()}`
        : html`<div class="card empty"><p class="muted">${t('No scenario matches these filters.')}</p></div>`);
      const btn = $('#add-sel', host);
      btn.disabled = !selected.size;
      btn.textContent = selected.size ? t.n(selected.size, 'Add {n} selected to a register…', 'Add {n} selected to a register…') : t('Add selected to a register…');
    };
    draw();
    const bind = (sel, key, ev = 'change') =>
      $(sel, host).addEventListener(ev, (e) => {
        f[key] = e.target.value;
        pager.reset();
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
        <input type="search" id="cq" aria-label="${t('Search controls…')}" placeholder="${t('Search controls…')}" value="${c.q}">
        <select id="c-fam" aria-label="${t('All families')}"><option value="">${t('All families')}</option>${Object.entries(CONTROL_FAMILIES).map(([k, v]) => html`<option value="${k}" ${c.family === k ? 'selected' : ''}>${t(v)}</option>`)}</select>
        <select id="c-type" aria-label="${t('All types')}"><option value="">${t('All types')}</option>${Object.entries(CONTROL_TYPES).map(([k, v]) => html`<option value="${k}" ${c.type === k ? 'selected' : ''}>${t(v)}</option>`)}</select>
        <select id="c-str" aria-label="${t('Any effect')}"><option value="">${t('Any effect')}</option>${Object.entries(STRATEGIES).filter(([k]) => k !== 'accept').map(([k, v]) => html`<option value="${k}" ${c.strategy === k ? 'selected' : ''}>${t(v)}</option>`)}</select>
        <select id="c-fw" aria-label="${t('Any framework')}"><option value="">${t('Any framework')}</option>${frameworks.map((x) => html`<option value="${x}" ${c.framework === x ? 'selected' : ''}>${x}</option>`)}</select>
      </div><div id="clist"></div>`);
    const pager = createPager('controls', () => draw());
    pager.bind($('#clist', host));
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
      const all = Object.keys(CONTROL_FAMILIES).map((k) => ({ k, items: list.filter((x) => familyOf(x) === k) })).filter((g) => g.items.length);
      const shown = new Set(pager.slice(all.flatMap((g) => g.items)));
      const fams = all.map((g) => ({ ...g, total: g.items.length, continued: !shown.has(g.items[0]), items: g.items.filter((x) => shown.has(x)) })).filter((g) => g.items.length);
      mount($('#clist', host), list.length
        ? html`${pager.bar('top')}<div class="table-wrap card" style="padding:0"><table class="data"><thead><tr><th>${t('Control')}</th><th>${t('Type')}</th><th>${t('Effect')}</th><th>${t('Effort')}</th><th>${t('References')}</th></tr></thead><tbody>
            ${fams.map((g) => html`<tr class="group-row"><td colspan="5"><b>${t(CONTROL_FAMILIES[g.k])}</b> <span class="muted small">${g.total}${g.continued ? ` · ${t('continued')}` : ''}</span></td></tr>
              ${g.items.map((x) => html`<tr class="row-link" data-ctl="${x.id}"><td><b>${t(x.name)}</b><div class="small muted">${t(x.description)}</div></td>
                <td class="small nowrap">${t(CONTROL_TYPES[x.type] ?? x.type)}</td>
                <td class="small">${x.strategy.map((s) => t(STRATEGIES[s] ?? s)).join(', ')}</td>
                <td class="small nowrap">${t(EFFORT[x.effort] ?? '')}</td>
                <td class="small">${(x.refs ?? []).slice(0, 3).map((r) => html`<span class="tag ref nowrap">${r}</span>`)}</td></tr>`)}`)}
          </tbody></table></div>${pager.bar()}`
        : html`<div class="card empty"><p class="muted">${t('No control matches these filters.')}</p></div>`);
    };
    draw();
    const bind = (sel, key, ev = 'change') =>
      $(sel, host).addEventListener(ev, (e) => {
        c[key] = e.target.value;
        pager.reset();
        draw();
      });
    bind('#cq', 'q', 'input');
    bind('#c-fam', 'family');
    bind('#c-type', 'type');
    bind('#c-str', 'strategy');
    bind('#c-fw', 'framework');
    on(host, 'click', 'tr[data-ctl]', (e, tr) => showControl(controlById.get(tr.dataset.ctl)));
  }

  // ----- weaknesses of assets -----
  function weaknesses(host) {
    const w = { q: '', type: '', family: '' };
    const types = DEFAULT_ASSET_CONFIG.types;
    mount(host, html`<p class="muted">${t('The usual weaknesses of common assets. On a risk, CYPHER-Risk proposes those of the linked assets, from their type and platform, with the controls that treat them.')}</p>
      <div class="toolbar">
        <input type="search" id="w-q" aria-label="${t('Search weaknesses…')}" placeholder="${t('Search weaknesses…')}">
        <select id="w-type" aria-label="${t('All asset types')}"><option value="">${t('All asset types')}</option>${types.map((x) => html`<option value="${x.id}">${t(x.label)}</option>`)}</select>
        <select id="w-fam" aria-label="${t('All product families')}"><option value="">${t('All product families')}</option>${Object.entries(PLATFORM_FAMILIES).map(([k, v]) => html`<option value="${k}">${t(v)}</option>`)}</select>
      </div><div id="w-list"></div>
      <details class="card" style="margin-top:14px"><summary><b>${t.n(PLATFORMS.length, '{n} platform recognized', '{n} platforms recognized')}</b></summary>
        ${Object.entries(PLATFORM_FAMILIES).map(([k, v]) => {
          const list = PLATFORMS.filter((p) => p.family === k);
          return list.length ? html`<p class="small"><b>${t(v)}</b>: ${list.map((p) => p.label).join(', ')}</p>` : '';
        })}</details>`);
    const pager = createPager('weaknesses', () => draw());
    pager.bind($('#w-list', host));
    const filter = () => {
      pager.reset();
      draw();
    };
    const draw = () => {
      const words = tokens(w.q);
      const list = WEAKNESSES.filter((x) => {
        if (w.type && !x.types?.includes(w.type)) return false;
        if (w.family && !x.families?.includes(w.family) && !x.platforms?.some((p) => PLATFORMS.find((pl) => pl.id === p)?.family === w.family)) return false;
        if (words.length) {
          const hay = tokens(`${t(x.title)} ${t(x.description)} ${x.title} ${(x.platforms ?? []).map((p) => PLATFORMS.find((pl) => pl.id === p)?.label).join(' ')}`);
          if (!words.every((q) => hay.some((h) => h.startsWith(q)))) return false;
        }
        return true;
      });
      const applies = (x) => [...(x.types ?? []).map((id) => t(types.find((ty) => ty.id === id)?.label ?? id)), ...(x.families ?? []).map((id) => t(PLATFORM_FAMILIES[id] ?? id)), ...(x.platforms ?? []).map((id) => PLATFORMS.find((p) => p.id === id)?.label ?? id)];
      const rows = pager.slice(list); // before the bars, which show the count
      mount($('#w-list', host), list.length
        ? html`${pager.bar('top')}<div class="table-wrap"><table class="data"><thead><tr><th>${t('Weakness')}</th><th>${t('Applies to')}</th><th>${t('Severity')}</th></tr></thead><tbody>${rows.map((x) => html`<tr class="row-link" data-wk="${x.id}"><td><b>${t(x.title)}</b><div class="small muted">${t(x.description)}</div></td><td class="small">${applies(x).slice(0, 5).join(' · ')}</td><td>${sevTag(x.severity)}</td></tr>`)}</tbody></table></div>${pager.bar()}`
        : html`<p class="muted">${t('No weakness matches these filters.')}</p>`);
    };
    $('#w-q', host).addEventListener('input', (e) => ((w.q = e.target.value), filter()));
    $('#w-type', host).addEventListener('change', (e) => ((w.type = e.target.value), filter()));
    $('#w-fam', host).addEventListener('change', (e) => ((w.family = e.target.value), filter()));
    on(host, 'click', 'tr[data-wk]', (e, tr) => showWeakness(weaknessById.get(tr.dataset.wk)));
    draw();
  }

  // ----- vulnerability database -----
  async function vulns(host) {
    const v = { q: '', severity: '', kev: false };
    const pager = createPager('vulns', () => load());
    const qs = () => new URLSearchParams({ q: v.q, severity: v.severity, kev: v.kev ? '1' : '', offset: String(pager.offset), limit: String(pager.size) }).toString();
    let data = await api.get(`/api/vulns?${qs()}`);
    const SEVS = ['critical', 'high', 'medium', 'low'];
    const SEV_LABEL = { critical: t('Critical'), high: t('High'), medium: t('Medium'), low: t('Low') };
    mount(host, html`<div id="v-head"></div>
      <div class="toolbar">
        <input type="search" id="v-q" aria-label="${t('Search by CVE, product or words…')}" placeholder="${t('Search by CVE, product or words…')}">
        <select id="v-sev" aria-label="${t('All severities')}"><option value="">${t('All severities')}</option>${SEVS.map((x) => html`<option value="${x}">${SEV_LABEL[x]}</option>`)}</select>
        <label class="check"><input type="checkbox" id="v-kev"> ${t('Exploited in the wild only')}</label>
      </div>
      <div id="v-list"></div><div id="v-hist"></div>`);
    const head = () => {
      const st = data.stats;
      mount($('#v-head', host), html`<div class="cards stats4">
          <div class="card stat"><div class="num">${t.num(st.total)}</div><div class="small muted">${t('Vulnerabilities')}</div></div>
          <div class="card stat"><div class="num">${t.num(st.kev)}</div><div class="small muted">${t('Exploited in the wild')}</div></div>
          <div class="card stat"><div class="num">${t.num(st.critical)}</div><div class="small muted">${t('Critical')}</div></div>
          <div class="card stat"><div class="num">${t.num(st.high)}</div><div class="small muted">${t('High')}</div></div></div>
        <div class="card"><div class="card-head"><h2>${t('Keep the database up to date')}</h2>
          ${data.canImport ? html`<div class="actions"><label class="btn primary">${t('Import a feed…')}<input type="file" id="v-file" class="hidden" accept=".json,.gz,.zip,.csv,.xlsx,application/json,text/csv"></label><button class="btn" id="v-refresh" title="${t('Look again for vulnerabilities on the assets of open risks, for example after recording products and versions')}">${t('Check risks now')}</button>${data.canClear && st.total ? html`<button class="btn danger" id="v-clear">${t('Empty the database')}</button>` : ''}</div>` : ''}</div>
          <p class="small">${t('Download a feed from a public database, then import it here. CYPHER-Risk matches each vulnerability to the assets whose product and version are affected. Open risks on those assets are refreshed, and their owners and the people concerned are alerted, in CYPHER-Risk and by email when it is set up.')}</p>
          <ul class="plain small">${FEEDS.map((x) => html`<li><a href="${x.url}" target="_blank" rel="noopener noreferrer">${x.name}</a> — ${t(x.hint)}</li>`)}</ul>
          <p class="help">${t('Also accepted: a CSV or Excel export from your vulnerability scanner, with columns such as CVE, vendor, product, version and severity. Large files: upload them compressed (.gz or .zip).')}</p>
          ${data.canImport ? '' : html`<p class="help">${t('Administrators and risk managers can import feeds.')}</p>`}</div>`);
      $('#v-file', host)?.addEventListener('change', (e) => importFile(e.target.files[0]));
      $('#v-refresh', host)?.addEventListener('click', refresh);
      $('#v-clear', host)?.addEventListener('click', clear);
    };
    const list = () => {
      const items = data.items;
      pager.setTotal(data.total);
      mount($('#v-list', host), items.length
        ? html`${pager.bar('top')}<div class="table-wrap"><table class="data"><thead><tr><th>${t('Vulnerability')}</th><th>${t('Products')}</th><th>${t('Severity')}</th><th>${t('Published')}</th></tr></thead><tbody>${items.map((x) => html`<tr class="row-link" data-vuln="${x.id}"><td><b>${x.id}</b> ${kevTag(x)}<div class="small muted">${(x.title || x.description).slice(0, 160)}</div></td><td class="small mono">${[...new Set(x.affected.map((a) => `${a.vendor}:${a.product}`))].slice(0, 3).join(', ')}</td><td>${sevTag(x.severity)}${x.cvss ? html` <span class="small muted">${x.cvss}</span>` : ''}</td><td class="small nowrap">${x.published ? t.date(x.published) : ''}</td></tr>`)}</tbody></table></div>${pager.bar()}`
        : html`<p class="muted">${data.stats.total ? t('No vulnerability matches these filters.') : t('The database is empty. Import a feed to start.')}</p>`);
    };
    const hist = () => {
      mount($('#v-hist', host), data.imports.length
        ? html`<div class="card"><h2>${t('Imports')}</h2><table class="data"><thead><tr><th>${t('When')}</th><th>${t('Who')}</th><th>${t('File')}</th><th>${t('New')}</th><th>${t('Updated')}</th><th>${t('Risks refreshed')}</th></tr></thead><tbody>${data.imports.map((i) => html`<tr><td class="small nowrap">${timeAgo(i.at)}</td><td class="small">${i.user_name ?? ''}</td><td class="small">${i.file} <span class="tag">${i.format.toUpperCase()}</span></td><td>${i.added}</td><td>${i.updated}</td><td>${i.risks}</td></tr>`)}</tbody></table></div>`
        : '');
    };
    let timer;
    // Answers can arrive out of order when typing or paging quickly: only the last request counts.
    let asked = 0;
    const load = async () => {
      const n = ++asked;
      try {
        const next = await api.get(`/api/vulns?${qs()}`);
        if (n !== asked) return;
        data = next;
        list();
      } catch (e) {
        toast(e.message, 'error');
      }
    };
    const reload = () => {
      pager.reset();
      return load();
    };
    async function importFile(file) {
      if (!file) return;
      if (file.size > 140 * 1024 * 1024) return toast(t('This file is too large. Upload it compressed (.gz or .zip).'), 'error');
      toast(t('Importing {file}…', { file: file.name }), 'info');
      try {
        const content = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
          r.onerror = () => reject(r.error);
          r.readAsDataURL(file);
        });
        const r = await api.post('/api/vulns/import', { name: file.name, content });
        await modal({
          title: t('Import finished'),
          body: html`<p>${t('{total} vulnerabilities read ({format}): {added} new, {updated} updated, {unchanged} unchanged.', { total: t.num(r.total), format: r.format.toUpperCase(), added: t.num(r.added), updated: t.num(r.updated), unchanged: t.num(r.unchanged) })}</p>
            ${r.risks ? html`<p class="note">${t.n(r.risks, '{n} risk has new vulnerabilities on its assets. Alerts sent: {alerts}.', '{n} risks have new vulnerabilities on their assets. Alerts sent: {alerts}.', { alerts: r.alerts })}</p>` : html`<p class="muted">${t('No open risk is affected by these vulnerabilities.')}</p>`}
            ${r.skipped ? html`<p class="small muted">${t.n(r.skipped, '{n} entry could not be read and was skipped.', '{n} entries could not be read and were skipped.')}</p>` : ''}`,
          actions: [{ label: t('Close'), kind: 'primary', value: () => true }],
        });
        pager.reset();
        data = await api.get(`/api/vulns?${qs()}`);
        head();
        list();
        hist();
      } catch (e) {
        toast(e.message, 'error');
      }
    }
    async function refresh() {
      try {
        const r = await api.post('/api/vulns/refresh');
        toast(r.risks ? t.n(r.risks, '{n} risk has new vulnerabilities; the people concerned were alerted.', '{n} risks have new vulnerabilities; the people concerned were alerted.') : t('No new vulnerability on the assets of open risks.'), 'info');
      } catch (e) {
        toast(e.message, 'error');
      }
    }
    async function clear() {
      if (!(await confirmBox(t('Empty the vulnerability database? Decisions already taken on risks are kept; you can import the feeds again.'), { okLabel: t('Empty the database'), danger: true }))) return;
      await api.del('/api/vulns');
      pager.reset();
      data = await api.get(`/api/vulns?${qs()}`);
      head();
      list();
    }
    $('#v-q', host).addEventListener('input', (e) => {
      v.q = e.target.value;
      clearTimeout(timer);
      timer = setTimeout(reload, 250);
    });
    $('#v-sev', host).addEventListener('change', (e) => ((v.severity = e.target.value), reload()));
    $('#v-kev', host).addEventListener('change', (e) => ((v.kev = e.target.checked), reload()));
    on(host, 'click', 'tr[data-vuln]', async (e, tr) => showVuln(await api.get(`/api/vulns/${encodeURIComponent(tr.dataset.vuln)}`)));
    pager.bind($('#v-list', host));
    head();
    list();
    hist();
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
          <li><b>${t('Give every risk an owner.')}</b> ${t('Then assess it, decide the treatment and pick controls — CYPHER-Risk proposes them at each step.')}</li>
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
