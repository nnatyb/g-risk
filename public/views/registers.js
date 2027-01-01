// Risk registers: list, creation, and the register workspace (overview, risks, mind map,
// discussion, people, activity, reports).
import { api, getLibrary } from '../lib/api.js';
import { html, raw, mount, $, $$, on, chip, toast, modal, confirmBox, formData, download } from '../lib/dom.js';
import { t, getLang, LANGS } from '../lib/i18n.js';
import { N_ } from '/core/i18n.js';
import { currencyOf } from '/core/money.js';
import { getComparison, moneyFields, rateBetween } from '../lib/money-ui.js';
import { state, setCrumbs, liveScoped, onQueryChange, getDirectory, avatar, timeAgo, can, go } from '../lib/shell.js';
import { registerStats, currentResult, resultOf, formatScore, topRisks, formatMoney } from '/core/stats.js';
import { isMoneyModel } from '/core/engine.js';
import { groupMethods } from '/core/recommend.js';
import { registerMap, riskTasks } from '/core/mindmaps.js';
import { heatmap, bandBars, mapInto } from '../lib/widgets.js';
import { mountDiscussion } from '../lib/discussion.js';
import { openChecklist } from '../lib/checklist.js';
import { registerInsights, CATEGORIES, categoryById, checklistField } from '/core/kb/index.js';
import { renderCompliance } from './compliance.js';
import { renderSimulation } from './simulation.js';
import { renderIndicators } from './indicators.js';
import { renderVersions } from './versions.js';
import { renderWorkshop } from './workshop.js';
import { riskGrid } from './grid.js';
import { identifyWizard, domainChecks, readDomains, catTag, domainLabel, showScenario, addScenariosToRegister } from '../lib/kb-ui.js';

const ROLE_INFO = {
  viewer: N_('Reads the register, reports and mind maps; can comment.'),
  approver: N_('Reads the register, decides on the acceptance of risks above appetite and checks finished actions. Cannot change the risks.'),
  contributor: N_('Adds risks and edits the risks they own or are assigned.'),
  editor: N_('Edits every risk and the register summary.'),
  owner: N_('Everything, plus sharing and deleting the register.'),
};
const ROLE_LABEL = { viewer: N_('Viewer'), approver: N_('Approver'), contributor: N_('Contributor'), editor: N_('Editor'), owner: N_('Owner') };
const roleLabel = (id) => (ROLE_LABEL[id] ? t(ROLE_LABEL[id]) : id);
const STATUSES = ['open', 'in treatment', 'monitoring', 'accepted', 'closed'];
const STATUS_LABEL = { open: N_('Open'), 'in treatment': N_('In treatment'), monitoring: N_('Monitoring'), accepted: N_('Accepted'), closed: N_('Closed') };
/** The title in the language of the interface, when the risk has one. */
const shownTitle = (r) => r.translations?.[getLang()]?.title || r.title;
const statusLabel = (s) => (STATUS_LABEL[s] ? t(STATUS_LABEL[s]) : s);
// A fresh container for a tab, so delegated listeners from an earlier rendering do not pile up.
const fresh = (el) => {
  const d = document.createElement('div');
  el.replaceChildren(d);
  return d;
};

// ---------- list ----------
export async function renderRegisters(view, _params, query) {
  setCrumbs([{ label: t('Risk registers') }]);
  const list = await api.get('/api/registers');
  mount(view, html`
    <div class="page-head">
      <div><h1>${t('Risk registers')}</h1><p>${t('Each register follows one methodology: built-in, or one you composed. Share a register with people or groups to work on it together.')}</p></div>
      <div class="actions">${state.me.canCreateRegisters ? html`<button class="btn primary" id="new">${t('+ New register')}</button>` : ''}</div>
    </div>
    ${list.length
      ? html`<div class="cards">${list.map(
          (r) => html`<a class="tile" href="#/registers/${r.id}">
            <h3>${r.name}</h3>
            <div class="meta">${r.methodology_name ?? ''}</div>
            <div class="small" style="min-height:2.6em">${(r.description ?? '').slice(0, 160)}</div>
            <div class="tags"><span class="tag blue">${t.n(r.risk_count, '{n} risk', '{n} risks')}</span><span class="tag">${roleLabel(r.myRole)}</span><span class="tag">${t('Updated {time}', { time: timeAgo(r.updated_at) })}</span></div>
          </a>`,
        )}</div>`
      : html`<div class="card empty"><h3>${t('No registers yet')}</h3><p>${state.me.canCreateRegisters ? t('Create the first register to start identifying risks.') : t('Nothing has been shared with you yet. Ask a risk manager to add you to a register.')}</p>${state.me.canCreateRegisters ? html`<button class="btn primary" id="new2">${t('+ New register')}</button>` : ''}</div>`}`);
  const open = () => newRegisterModal();
  $('#new')?.addEventListener('click', open);
  $('#new2')?.addEventListener('click', open);
  if (query.new && state.me.canCreateRegisters) open();
}

export async function newRegisterModal(methodologyId = '') {
  const [lib, assetRegs, comparison] = await Promise.all([getLibrary(), api.get('/api/asset-registers').catch(() => []), getComparison()]);
  let readMoney = null;
  const builtins = lib.filter((m) => m.kind === 'builtin');
  const custom = lib.filter((m) => m.kind !== 'builtin');
  const r = await modal({
    title: t('New risk register'),
    wide: true,
    body: html`<form id="nr">
      <div class="nr-err"></div>
      <label class="field"><span>${t('Name')} <span class="req">*</span></span><input type="text" name="name" required placeholder="${t('e.g. Payments platform — information security')}"></label>
      <label class="field"><span>${t('Methodology')} <span class="req">*</span></span>
        <select name="methodologyId" required>
          <option value="">${t('Choose…')}</option>
          ${custom.length ? html`<optgroup label="${t('Custom methodologies')}">${custom.map((m) => html`<option value="${m.id}" ${m.id === methodologyId ? 'selected' : ''}>${m.name}</option>`)}</optgroup>` : ''}
          ${groupMethods(builtins).map((g) => html`<optgroup label="${t(g.label)}">${g.methods.map((m) => html`<option value="${m.id}" ${m.id === methodologyId ? 'selected' : ''}>${m.name}</option>`)}</optgroup>`)}
        </select>
        <div class="help">${raw(t('Not sure? {guide} to get a recommendation, or {compose} from parts of several methodologies.', { guide: html`<a href="#/guide">${t('Answer six questions')}</a>`, compose: html`<a href="#/compose">${t('compose your own')}</a>` }))}</div>
        <div class="m-sum small muted" style="margin-top:6px"></div>
      </label>
      <div class="nr-money"></div>
      <label class="field"><span>${t('Description')}</span><textarea name="description" rows="2" placeholder="${t('What this register covers and why')}"></textarea></label>
      ${assetRegs.length ? html`<label class="field"><span>${t('Asset register (optional)')}</span><select name="assetRegisterId"><option value="">${t('None')}</option>${assetRegs.map((a) => html`<option value="${a.id}">${a.name}</option>`)}</select><div class="help">${t('Work from an asset register: link risks to assets and assess risks asset by asset.')}</div></label>` : ''}
      <label class="field"><span>${t('Scope & context')}</span><textarea name="scope" rows="3" placeholder="${t('Business objectives, assets, boundaries, stakeholders, criteria')}"></textarea></label>
      <div class="field"><span>${t('Sector (optional)')}</span>${domainChecks([], { compact: true })}<div class="help">${t('Used to propose the risk scenarios and controls that matter in your sector.')}</div></div>
      <p class="help">${t('You become the owner of the register. Share it with colleagues or groups from its People tab.')}</p>
    </form>`,
    actions: [
      { label: t('Cancel'), value: () => null },
      {
        label: t('Create register'),
        kind: 'primary',
        value: async (root) => {
          const f = $('#nr', root);
          if (!f.reportValidity()) return false;
          try {
            return await api.post('/api/registers', { ...formData(f), domains: readDomains(f), ...(readMoney ? { money: readMoney() } : {}) });
          } catch (e) {
            mount($('.nr-err', root), html`<div class="err-list">${e.message}</div>`);
            return false;
          }
        },
      },
    ],
    onMount(root) {
      const sel = $('select[name=methodologyId]', root);
      const show = () => {
        const m = lib.find((x) => x.id === sel.value);
        mount($('.m-sum', root), m?.summary ?? '');
        const host = $('.nr-money', root);
        readMoney = m && isMoneyModel(m) ? moneyFields(host, m, comparison, { currency: comparison.currency }) : null;
        if (!readMoney) mount(host, '');
      };
      sel.addEventListener('change', show);
      show();
    },
  });
  if (r?.id) {
    toast(t('Register created'));
    go(`#/registers/${r.id}`);
  }
}

// ---------- register workspace ----------
const TABS = [
  ['overview', N_('Overview')],
  ['risks', N_('Risks')],
  ['map', N_('Mind map & tasks')],
  ['workshop', N_('Workshop')],
  ['compliance', N_('Compliance')],
  ['simulation', N_('Simulation')],
  ['indicators', N_('Indicators')],
  ['versions', N_('Versions')],
  ['discussion', N_('Discussion')],
  ['people', N_('People')],
  ['activity', N_('Activity')],
  ['report', N_('Reports & export')],
  ['settings', N_('Settings')],
];

export async function renderRegister(view, [id], query) {
  let reg = await api.get(`/api/registers/${id}`);
  let tab = TABS.some(([k]) => k === query.view) ? query.view : 'overview';
  const method = reg.methodology;
  const role = reg.myRole;

  function shell() {
    setCrumbs([{ label: t('Risk registers'), href: '#/registers' }, { label: reg.name }]);
    const s = registerStats(method, reg.risks, t);
    const openTasks = reg.risks.filter((r) => r.status !== 'closed').flatMap((r) => riskTasks(r, method, t)).filter((task) => task.status !== 'done').length;
    mount(view, html`
      <div class="page-head">
        <div><h1>${reg.name}</h1><p>${reg.description || html`<span class="muted">${t('No description')}</span>`}</p>
          <div style="margin-top:6px"><a class="tag blue" href="#/methodologies/${method.id}">${method.name}</a>${reg.assetRegister ? html`<a class="tag" href="#/assets/${reg.assetRegister.id}">◫ ${reg.assetRegister.name}</a>` : ''}<span class="tag">${t('Your role: {role}', { role: roleLabel(role) })}</span>${reg.owner ? html`<span class="tag">${t('Owner: {name}', { name: reg.owner })}</span>` : ''}</div></div>
        <div class="actions">
          <a class="btn" href="/api/registers/${reg.id}/report?lang=${getLang()}" target="_blank" rel="noopener">${t('Open report')}</a>
          ${can(role, 'contributor') && checklistField(method) ? html`<button class="btn" id="checklist" title="${t('One question per category of the methodology, with sample risks')}">${t('☑ Guided checklist')}</button>` : ''}
          ${can(role, 'contributor') ? html`<button class="btn" id="identify" title="${t('Workshop: questions per category and sample scenarios for your sector')}">${t('✦ Identify risks')}</button><a class="btn primary" href="#/registers/${reg.id}/risks/new">${t('+ Add risk')}</a>` : ''}
        </div>
      </div>
      <nav class="tabs">${TABS.filter(([k]) => k !== 'settings' || can(role, 'editor')).map(([k, l]) => html`<a href="#/registers/${reg.id}?view=${k}" class="${k === tab ? 'active' : ''}" data-tab="${k}">${t(l)}${k === 'risks' ? html`<span class="badge">${s.total}</span>` : k === 'map' && openTasks ? html`<span class="badge">${openTasks}</span>` : k === 'people' ? html`<span class="badge">${reg.members.length}</span>` : ''}</a>`)}</nav>
      <div id="tab"></div>`);
    $('#identify')?.addEventListener('click', identify);
    $('#checklist')?.addEventListener('click', () => identify(openChecklist));
    renderTab();
  }

  // Any way of adding several risks at once; click handlers pass an event, which means the workshop.
  async function identify(open) {
    if (await (open === openChecklist ? openChecklist : identifyWizard)(reg)) {
      await reload();
      tab = 'risks';
      shell();
      window.history.replaceState(null, '', `#/registers/${reg.id}?view=risks`);
    }
  }

  async function renderTab() {
    const host = $('#tab');
    if (!host) return;
    const fn = { overview, risks, map, discussion, people, activity, report, settings, compliance: (h) => renderCompliance(h, reg, role), simulation: (h) => renderSimulation(h, reg), indicators: (h) => renderIndicators(h, reg, role), versions: (h) => renderVersions(h, reg, role), workshop: (h) => renderWorkshop(h, reg, role) }[tab];
    try {
      await fn(host);
    } catch (e) {
      mount(fresh(host), html`<div class="card"><p class="err-list">${e.message}</p></div>`);
    }
  }

  async function reload() {
    reg = await api.get(`/api/registers/${id}`);
  }

  // ----- overview -----
  function overview(outer) {
    const host = fresh(outer);
    const s = registerStats(method, reg.risks, t);
    const top = topRisks(reg.risks, 6);
    const isFair = isMoneyModel(method);
    const hm1 = heatmap(method, reg.risks, 'inherent', t('Inherent risk'));
    const hm2 = heatmap(method, reg.risks, 'residual', t('Residual risk'));
    mount(host, html`
      <div class="kpis">
        <div class="kpi"><div class="v">${s.total}</div><div class="l">${t('Risks')}</div></div>
        <div class="kpi ${s.aboveAppetite ? 'alert' : ''}"><div class="v">${s.aboveAppetite ?? '—'}</div><div class="l">${s.appetite ? t('Above appetite ({appetite})', { appetite: s.appetite }) : t('Above appetite')}</div></div>
        <div class="kpi"><div class="v">${s.withTreatment}</div><div class="l">${t('With a treatment decision')}</div></div>
        <div class="kpi ${s.overdueReviews ? 'alert' : ''}"><div class="v">${s.overdueReviews}</div><div class="l">${t('Reviews overdue')}</div></div>
        ${isFair ? html`<div class="kpi"><div class="v">${formatMoney(s.totalExposure.residual, method.components.scoring.params?.currency, t)}</div><div class="l">${t('Current annualized loss exposure')}</div></div>` : ''}
      </div>
      <div class="grid2" style="align-items:start">
        <div class="card"><h2>${t('Current risk levels')}</h2>${bandBars(method, s.residual.unassessed === s.total ? s.inherent : mergeCurrent(method, reg.risks), s.total)}</div>
        <div class="card"><h2>${t('Top risks')}</h2>
          ${top.length ? html`<table class="data"><tbody>${top.map((r) => html`<tr class="row-link" data-href="#/registers/${reg.id}/risks/${r.id}"><td class="nowrap"><b>${r.ref}</b></td><td>${shownTitle(r)}</td><td class="right">${chip(currentResult(r).band)}</td></tr>`)}</tbody></table>` : html`<p class="muted">${t('No assessed risks yet.')}</p>`}
        </div>
      </div>
      ${insightsCard()}
      ${assetCoverage()}
      ${hm1 || hm2 ? html`<div class="card"><h2>${t('Heat maps')}</h2><div class="heat-wrap">${hm1}${hm2}</div></div>` : ''}
      ${reg.scope ? html`<div class="card"><h2>${t('Scope & context')}</h2><p style="white-space:pre-wrap">${reg.scope}</p></div>` : ''}`);
    on(host, 'click', 'tr[data-href]', (e, tr) => go(tr.dataset.href));
    on(host, 'click', '[data-check]', (e, b) => {
      e.preventDefault();
      filter = { ...filter, ids: b.dataset.check.split(','), idsLabel: b.dataset.label };
      go(`#/registers/${reg.id}?view=risks`);
    });
    on(host, 'click', '[data-scn]', (e, b) => {
      e.preventDefault();
      showScenario(insights.suggestions.find((x) => x.scenario.id === b.dataset.scn).scenario, { addable: false });
    });
    on(host, 'click', '[data-add-scn]', async (e, b) => {
      try {
        const out = await api.post(`/api/registers/${reg.id}/from-library`, { scenario_ids: [b.dataset.addScn] });
        toast(out.created ? t('Added as {ref}. Open it to complete the details.', { ref: (await api.get(`/api/risks/${out.risks[0]}`)).ref }) : t('Already in the register.'));
        await reload();
        renderTab();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    $('#identify2', host)?.addEventListener('click', identify);
  }

  // What the register covers and lacks, and what needs attention: from the knowledge base.
  let insights = null;
  function insightsCard() {
    insights = registerInsights(reg.risks, method, { domains: reg.config?.domains ?? [], t });
    const i = insights;
    const max = Math.max(1, ...i.coverage.map((x) => x.count));
    const checkLevel = { alert: 'red', warn: 'amber', todo: '', tip: 'blue' };
    return html`<div class="grid2" style="align-items:start">
      <div class="card"><div class="card-head"><h2>${t('Register health')}</h2>${i.health !== null ? html`<span class="health ${i.health >= 80 ? 'good' : i.health >= 50 ? 'mid' : 'low'}" title="${t('Share of open risks that are owned, assessed, decided when above appetite, with no overdue action or review')}">${i.health}%</span>` : ''}</div>
        ${i.checks.length
          ? html`<ul class="checks">${i.checks.map((c) => html`<li><span class="tag ${checkLevel[c.level]}">${c.risks.length}</span> <a href="#" data-check="${c.risks.join(',')}" data-label="${c.text}">${c.text}</a></li>`)}</ul>`
          : html`<p class="muted small">${reg.risks.length ? t('Nothing needs attention right now.') : t('No risks yet.')}</p>${!reg.risks.length && can(role, 'contributor') ? html`<button class="btn btn-sm" data-start-agent="interviewer">✦ ${t('Answer a few questions to start')}</button>` : ''}`}
        ${i.actions.total ? html`<p class="small muted" style="margin-bottom:0">${t('Treatment actions: {done} of {total} done, {late} overdue.', { done: i.actions.done, total: i.actions.total, late: i.actions.late })}</p>` : ''}
      </div>
      <div class="card"><div class="card-head"><h2>${t('Coverage by category')}</h2>${reg.config?.domains?.length ? html`<span class="small muted">${reg.config.domains.map(domainLabel).join(', ')}</span>` : html`<a class="small" href="#/registers/${reg.id}?view=settings">${t('Set your sector')}</a>`}</div>
        <div class="cov">${i.coverage.map((x) => html`<div class="cov-row ${x.focus && !x.count ? 'gap' : ''}"><span class="cov-l">${x.category.icon} ${t(x.category.label)}${x.focus ? html` <span class="star" title="${t('A key category in your sector')}">★</span>` : ''}</span><span class="cov-bar"><span style="width:${(100 * x.count) / max}%"></span></span><span class="cov-n">${x.count}</span></div>`)}</div>
        ${i.uncategorized ? html`<p class="small muted">${t.n(i.uncategorized, '{n} risk has no category.', '{n} risks have no category.')}</p>` : ''}
        ${i.gaps.length ? html`<p class="small"><b>${t('Gaps:')}</b> ${t('no risk yet in {categories}, which matter in your sector.', { categories: i.gaps.map((g) => t(g.label)).join(', ') })}</p>` : ''}
      </div></div>
      ${i.suggestions.length && can(role, 'contributor') ? html`<div class="card"><div class="card-head"><h2>✦ ${t('Risks to consider')}</h2><button class="btn btn-sm" id="identify2">${t('Open the workshop')}</button></div>
        <p class="muted small" style="margin-top:-4px">${i.gaps.length ? t('Sample scenarios from the categories you have not covered yet.') : t('Sample scenarios that are common in your sector and not in the register.')}</p>
        <div class="scn-pick">${i.suggestions.slice(0, 6).map(({ scenario: sc, reasons }) => html`<div class="scn-row"><div style="flex:1"><div><a href="#" data-scn="${sc.id}"><b>${t(sc.title)}</b></a> ${catTag(sc.cat)}</div><div class="small muted">${t(sc.description)}</div>${reasons.length ? html`<div class="small why">${reasons.join(' · ')}</div>` : ''}</div><button class="btn btn-sm" data-add-scn="${sc.id}">${t('Add')}</button></div>`)}</div></div>` : ''}`;
  }

  // Assets of the linked asset register and how many of them the risks cover.
  function assetCoverage() {
    const ar = reg.assetRegister;
    if (!ar) return '';
    const used = new Set(reg.risks.flatMap((r) => r.asset_ids ?? []));
    const active = ar.assets.filter((a) => a.status !== 'retired');
    const top = ar.config.scale.length;
    const gaps = active.filter((a) => !used.has(a.id)).sort((x, y) => y.effective_criticality - x.effective_criticality);
    const critGaps = gaps.filter((a) => a.effective_criticality >= top - 1 && top > 1);
    return html`<div class="card"><div class="card-head"><h2>${t('Assets')}</h2><a class="btn small" href="#/assets/${ar.id}">${t('Open {name}', { name: ar.name })}</a></div>
      <div class="kpis" style="margin:0 0 8px">
        <div class="kpi"><div class="v">${active.filter((a) => used.has(a.id)).length} / ${active.length}</div><div class="l">${t('Assets covered by a risk')}</div></div>
        <div class="kpi ${critGaps.length ? 'alert' : ''}"><div class="v">${critGaps.length}</div><div class="l">${t('Critical assets without a risk')}</div></div>
      </div>
      ${gaps.length ? html`<p class="small muted">${t('Not covered yet: {assets}', { assets: gaps.slice(0, 8).map((a) => `${a.ref} ${a.name}`).join(', ') + (gaps.length > 8 ? ' …' : '') })}</p>` : html`<p class="small muted">${t('Every asset in use is covered by at least one risk.')}</p>`}
      ${can(role, 'contributor') ? html`<a class="btn" href="#/assets/${ar.id}?view=analysis">${t('Assess assets…')}</a>` : ''}
    </div>`;
  }

  // ----- risks -----
  let filter = { q: query.q ?? '', status: '', level: '', mine: false, asset: query.asset ?? '', cat: '', ids: null, idsLabel: '', sort: 'ref', dir: 1 };
  let gridMode = query.mode === 'table';
  let grid = null;
  function risks(outer) {
    grid = null;
    const host = fresh(outer);
    const bands = [...method.components.levels.bands].sort((a, b) => b.min - a.min);
    const phases = Object.fromEntries(method.components.process.phases.map((p) => [p.id, p.name]));
    mount(host, html`
      <div class="toolbar">
        <input type="search" id="q" aria-label="${t('Search risks…')}" placeholder="${t('Search risks…')}" value="${filter.q}">
        <select id="f-status" aria-label="${t('All statuses')}"><option value="">${t('All statuses')}</option>${STATUSES.map((s) => html`<option value="${s}" ${filter.status === s ? 'selected' : ''}>${statusLabel(s)}</option>`)}</select>
        <select id="f-level" aria-label="${t('All levels')}"><option value="">${t('All levels')}</option>${bands.map((b) => html`<option value="${b.id}" ${filter.level === b.id ? 'selected' : ''}>${b.label}</option>`)}<option value="none" ${filter.level === 'none' ? 'selected' : ''}>${t('Not assessed')}</option></select>
        ${reg.assetRegister ? html`<select id="f-asset" aria-label="${t('All assets')}"><option value="">${t('All assets')}</option><option value="none" ${filter.asset === 'none' ? 'selected' : ''}>${t('Not linked to an asset')}</option>${reg.assetRegister.assets.map((a) => html`<option value="${a.id}" ${filter.asset === a.id ? 'selected' : ''}>${a.ref} ${a.name}</option>`)}</select>` : ''}
        <select id="f-cat" aria-label="${t('All categories')}"><option value="">${t('All categories')}</option>${CATEGORIES.filter((c) => reg.risks.some((r) => r.meta?.category === c.id)).map((c) => html`<option value="${c.id}" ${filter.cat === c.id ? 'selected' : ''}>${c.icon} ${t(c.label)}</option>`)}<option value="none" ${filter.cat === 'none' ? 'selected' : ''}>${t('No category')}</option></select>
        <label class="check" style="margin:0"><input type="checkbox" id="f-mine" ${filter.mine ? 'checked' : ''}> ${t('Mine only')}</label>
        ${filter.ids ? html`<span class="tag blue">${filter.idsLabel} <button type="button" class="link" id="clear-ids" aria-label="${t('Remove')}">✕</button></span>` : ''}
        <span style="flex:1"></span>
        <div class="seg" role="group" aria-label="${t('Display')}"><button type="button" data-mode="list" class="${gridMode ? '' : 'active'}" aria-pressed="${!gridMode}">${t('List')}</button><button type="button" data-mode="table" class="${gridMode ? 'active' : ''}" aria-pressed="${gridMode}">${t('Table')}</button></div>
        ${can(role, 'contributor') ? html`<button class="btn" id="identify3">${t('✦ Identify risks')}</button>` : ''}
        ${reg.assetRegister && can(role, 'contributor') ? html`<a class="btn" href="#/assets/${reg.assetRegister.id}" title="${t('Select assets in the asset register, then choose Assess risks')}">${t('Assess assets…')}</a>` : ''}
        ${can(role, 'contributor') ? html`<button class="btn" id="ai-suggest">${t('✦ Suggest risks with AI')}</button>` : ''}
      </div>
      <div id="grid"></div>
      <div class="table-wrap ${gridMode ? 'hidden' : ''}"><table class="data"><thead><tr>
        ${[['ref', t('Ref')], ['title', t('Risk')], ...(reg.assetRegister ? [['assets', t('Assets')]] : []), ['owner', t('Owner')], ['stage', t('Stage')], ['inherent', t('Inherent')], ['treatment', t('Treatment')], ['current', t('Current')], ['status', t('Status')], ['review', t('Next review')]].map(([k, l]) => html`<th class="sortable" data-sort="${k}">${l}${filter.sort === k ? (filter.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`)}
      </tr></thead><tbody id="rows"></tbody></table></div>`);
    const assetById = new Map((reg.assetRegister?.assets ?? []).map((a) => [a.id, a]));
    const assetNames = (r) => (r.asset_ids ?? []).map((id) => assetById.get(id)?.ref ?? '').sort().join(' ');
    const draw = () => {
      const q = filter.q.toLowerCase();
      const today = new Date().toISOString().slice(0, 10);
      let rows = reg.risks.filter((r) => {
        if (q && !`${r.ref} ${r.title} ${r.owner} ${Object.values(r.data ?? {}).join(' ')} ${(r.asset_ids ?? []).map((id) => `${assetById.get(id)?.ref} ${assetById.get(id)?.name}`).join(' ')}`.toLowerCase().includes(q)) return false;
        if (filter.status && r.status !== filter.status) return false;
        const cur = currentResult(r);
        if (filter.level === 'none' ? cur : filter.level && cur?.band?.id !== filter.level) return false;
        if (filter.mine && r.owner_id !== state.user.id && r.treatment?.owner_id !== state.user.id) return false;
        if (filter.asset === 'none' ? r.asset_ids?.length : filter.asset && !r.asset_ids?.includes(filter.asset)) return false;
        if (filter.cat === 'none' ? r.meta?.category : filter.cat && r.meta?.category !== filter.cat) return false;
        if (filter.ids && !filter.ids.includes(r.id)) return false;
        return true;
      });
      const key = {
        ref: (r) => r.ref,
        title: (r) => r.title.toLowerCase(),
        assets: (r) => assetNames(r),
        owner: (r) => r.owner ?? '',
        stage: (r) => phases[r.stage] ?? '',
        inherent: (r) => resultOf(r, 'inherent')?.normalized ?? -1,
        treatment: (r) => r.treatment?.option ?? '',
        current: (r) => currentResult(r)?.normalized ?? -1,
        status: (r) => r.status,
        review: (r) => r.review_date || '9999',
      }[filter.sort];
      rows = rows.sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0) * filter.dir);
      if (gridMode) {
        grid = riskGrid(fresh($('#grid', host)), { reg, role, risks: rows, statuses: STATUSES.map((x) => [x, statusLabel(x)]), onSaved: (saved) => {
          const at = reg.risks.findIndex((x) => x.id === saved.id);
          if (at >= 0) reg.risks[at] = { ...reg.risks[at], ...saved };
          else reg.risks.push(saved);
        } });
        return;
      }
      const opt = Object.fromEntries(method.components.treatment.options.map((o) => [o.id, o.label]));
      mount($('#rows', host), rows.length
        ? rows.map((r) => html`<tr class="row-link" data-href="#/registers/${reg.id}/risks/${r.id}">
            <td class="nowrap"><b>${r.ref}</b></td>
            <td>${shownTitle(r)}${r.meta?.category ? html` <span class="cat-ico" title="${t(categoryById.get(r.meta.category)?.label ?? '')}">${categoryById.get(r.meta.category)?.icon ?? ''}</span>` : ''}${(r.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled').length ? html` <span class="tag" title="${t('Treatment actions done')}">✓ ${r.treatment.actions.filter((a) => a.status === 'done').length}/${r.treatment.actions.filter((a) => a.status !== 'cancelled').length}</span>` : ''}${r.comment_count ? html` <span class="tag" title="${t('Comments')}">💬 ${r.comment_count}</span>` : ''}</td>
            ${reg.assetRegister ? html`<td class="small">${(r.asset_ids ?? []).map((id) => assetById.get(id)).filter(Boolean).slice(0, 3).map((a) => html`<span class="tag nowrap" title="${a.name}">${a.ref}</span>`)}${(r.asset_ids?.length ?? 0) > 3 ? html`<span class="muted"> +${r.asset_ids.length - 3}</span>` : ''}</td>` : ''}
            <td>${r.owner || html`<span class="muted">—</span>`}</td>
            <td class="small">${phases[r.stage] ?? ''}</td>
            <td>${chip(resultOf(r, 'inherent')?.band)}<div class="small muted">${formatScore(method, resultOf(r, 'inherent'), t)}</div></td>
            <td class="small">${opt[r.treatment?.option] ?? ''}</td>
            <td>${chip(currentResult(r)?.band)}</td>
            <td><span class="tag ${r.status === 'closed' ? 'green' : r.status === 'open' ? 'amber' : ''}">${statusLabel(r.status)}</span></td>
            <td class="small nowrap ${r.review_date && r.review_date < today && r.status !== 'closed' ? 'tag red' : ''}">${t.date(r.review_date)}</td></tr>`)
        : html`<tr><td colspan="${reg.assetRegister ? 10 : 9}" class="empty">${reg.risks.length ? t('No risks match these filters.') : t('No risks yet. Add the first one, or let the AI assistant suggest some.')}${!reg.risks.length && can(role, 'contributor') ? html`<p><button class="btn btn-sm" data-start-agent="interviewer">✦ ${t('Answer a few questions instead')}</button></p>` : ''}</td></tr>`);
    };
    draw();
    on(host, 'click', '[data-mode]', async (e, b) => {
      if (grid && !(await grid.save())) return;
      gridMode = b.dataset.mode === 'table';
      risks(outer);
    });
    let typing = null;
    $('#q', host).addEventListener('input', (e) => {
      filter.q = e.target.value;
      clearTimeout(typing);
      typing = setTimeout(draw, gridMode ? 400 : 0);
    });
    $('#f-status', host).addEventListener('change', (e) => ((filter.status = e.target.value), draw()));
    $('#f-level', host).addEventListener('change', (e) => ((filter.level = e.target.value), draw()));
    $('#f-mine', host).addEventListener('change', (e) => ((filter.mine = e.target.checked), draw()));
    $('#f-asset', host)?.addEventListener('change', (e) => ((filter.asset = e.target.value), draw()));
    $('#f-cat', host).addEventListener('change', (e) => ((filter.cat = e.target.value), draw()));
    $('#clear-ids', host)?.addEventListener('click', () => {
      filter.ids = null;
      risks(outer);
    });
    $('#identify3', host)?.addEventListener('click', identify);
    on(host, 'click', 'th[data-sort]', (e, th) => {
      filter.dir = filter.sort === th.dataset.sort ? -filter.dir : 1;
      filter.sort = th.dataset.sort;
      risks(outer);
    });
    on(host, 'click', 'tr[data-href]', (e, tr) => go(tr.dataset.href));
    $('#ai-suggest', host)?.addEventListener('click', () => aiSuggest());
  }

  async function aiSuggest() {
    const ai = await api.get('/api/settings/ai');
    if (ai.settings.provider === 'none') return toast(state.me.isAdmin ? t('The AI assistant is off. Connect your AI under Administration → AI assistant.') : t('The AI assistant is not enabled. Ask your administrator.'), 'error');
    const focus = await modal({
      title: t('Suggest risks with AI'),
      body: html`<p class="muted">${t("The register's name, description, scope, methodology and existing risk titles are sent to your organization's AI provider. Nothing is saved until you choose which suggestions to keep.")}</p>
        <label class="field"><span>${t('Focus (optional)')}</span><input type="text" id="focus" placeholder="${t('e.g. third-party suppliers, cloud migration')}"></label>
        <label class="field"><span>${t('How many')}</span><select id="count"><option>3</option><option selected>5</option><option>8</option><option>12</option></select></label>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Suggest'), kind: 'primary', value: (root) => ({ focus: $('#focus', root).value, count: Number($('#count', root).value) }) }],
    });
    if (!focus) return;
    toast(t('Asking the AI assistant…'), 'info');
    let res;
    try {
      res = (await api.post('/api/ai/run', { purpose: 'suggestRisks', registerId: reg.id, ...focus })).result;
    } catch (e) {
      return toast(e.message, 'error');
    }
    const items = Array.isArray(res) ? res.filter((x) => x?.title) : [];
    if (!items.length) return toast(t('The AI did not return usable suggestions.'), 'error');
    const chosen = await modal({
      title: t('Choose suggestions to add'),
      wide: true,
      body: html`${items.map((s, i) => html`<label class="check card" style="padding:10px 12px;margin-bottom:8px"><input type="checkbox" data-i="${i}" checked><div><b>${s.title}</b><div class="small muted">${Object.values(s.fields ?? {}).filter(Boolean).join(' · ').slice(0, 300)}</div></div></label>`)}<p class="help">${t('AI suggestions can be wrong. Review each risk after adding it.')}</p>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Add selected'), kind: 'primary', value: (root) => $$('input[data-i]:checked', root).map((c) => items[Number(c.dataset.i)]) }],
    });
    if (!chosen?.length) return;
    for (const s of chosen) await api.post(`/api/registers/${reg.id}/risks`, { title: s.title, data: s.fields ?? {}, owner_id: state.user.id, stage: method.components.process.phases[1]?.id ?? '' });
    toast(t.n(chosen.length, '{n} risk added', '{n} risks added'));
    await reload();
    shell();
  }

  // ----- mind map & tasks -----
  // The open tasks of the risks still being handled; closed risks have none.
  function drawTaskList(el) {
    if (!el) return;
    const open = reg.risks.filter((r) => r.status !== 'closed');
    const all = open.map((r) => ({ r, tasks: riskTasks(r, method, t).filter((task) => task.status !== 'done') })).filter((x) => x.tasks.length);
    mount(
      el,
      all.length
        ? html`<ul class="tasks">${all.slice(0, 40).map(({ r, tasks }) => html`<li><span class="st ${tasks.some((task) => task.status === 'alert') ? 'alert' : tasks.some((task) => task.status === 'warn') ? 'warn' : 'todo'}">${tasks.some((task) => task.status !== 'todo') ? '!' : ''}</span><div><a href="#/registers/${reg.id}/risks/${r.id}"><b>${r.ref}</b> ${r.title}</a><span class="note">${tasks.map((task) => task.label + (task.note ? ` (${task.note})` : '')).join(' · ')}</span></div></li>`)}</ul>`
        : open.length
          ? html`<p class="muted">${t.n(open.length, 'The open risk has no task left.', 'The {n} open risks have no task left.')}</p>`
          : html`<p class="muted">${t('All risks are closed.')}</p>`,
    );
  }

  function map(host) {
    if (!reg.risks.length) {
      mount(host, html`<div class="card empty-map">
        <h2>${t('No tasks yet')}</h2>
        <p class="muted">${t('This register has no risks yet, so there is nothing to do. Add risks and their handling tasks appear here, from description and assessment to treatment and review, as the work moves on.')}</p>
        ${can(role, 'contributor')
          ? html`<div class="actions"><button class="btn" id="identify4">${t('✦ Identify risks')}</button><a class="btn primary" href="#/registers/${reg.id}/risks/new">${t('+ Add risk')}</a></div>`
          : html`<p class="muted small">${t('Ask a contributor to add the first risks.')}</p>`}
      </div>`);
      $('#identify4', host)?.addEventListener('click', identify);
      host._map = null;
      return;
    }
    mount(host, html`<div class="split">
      <div class="card" style="padding:12px"><div id="mm"></div></div>
      <div class="card sticky"><h2>${t('Open tasks')}</h2><div id="task-list"></div></div></div>`);
    drawTaskList($('#task-list', host));
    host._map = mapInto($('#mm', host), registerMap(reg, reg.risks, t), { title: reg.name, key: `reg-${reg.id}`, height: 620 });
  }

  // ----- discussion -----
  async function discussion(host) {
    mount(host, html`<div class="card" style="max-width:860px"><h2>${t('Register discussion')}</h2><p class="muted small">${t('For conversations about the register as a whole. Each risk also has its own discussion.')}</p><div id="disc"></div></div>`);
    await mountDiscussion($('#disc', host), { registerId: reg.id, role, members: reg.members });
  }

  // ----- people & activity (shared with asset registers) -----
  const people = (host) => renderPeople(host, reg, role);
  const activity = (host) => renderActivity(host, reg);

  // ----- reports & export -----
  function report(host) {
    const base = `/api/registers/${reg.id}`;
    mount(host, html`<div class="split">
      <div>
        <div class="card"><h2>${t('Risk assessment report')}</h2>
          <p class="muted">${t("A complete, branded report: cover page, executive summary, scope, methodology with its mind map, risk profile with heat maps and the process map, top risks, treatment plan, full register and approval page. Your organization's logo, colors and classification are applied (Administration → Branding).")}</p>
          <label class="field" style="max-width:240px"><span>${t('Report language')}</span><select id="rep-lang">${Object.entries(LANGS).map(([id, l]) => html`<option value="${id}" lang="${id}" ${id === getLang() ? 'selected' : ''}>${l.label}</option>`)}</select><div class="help">${t('Applies to the report and the exports.')}</div></label>
          <label class="check"><input type="checkbox" id="maps" checked> ${t('Include mind maps')}</label>
          <div class="actions">
            <button class="btn primary" data-open="html">${t('Open report (print or save as PDF)')}</button>
            <button class="btn" data-dl="docx">${t('Download for Word (.docx)')}</button>
            <button class="btn" data-dl="html">${t('Download HTML')}</button>
          </div>
          <p class="help">${t('To get a PDF, open the report and choose Print → Save as PDF.')}</p>
        </div>
        <div class="card"><h2>${t('Executive summary')}</h2>
          <p class="muted small">${t('Leave empty to use an automatic summary built from the figures.')}</p>
          <textarea id="summary" rows="8" aria-label="${t('Executive summary')}" ${can(role, 'editor') ? '' : 'disabled'}>${reg.summary ?? ''}</textarea>
          ${can(role, 'editor') ? html`<div class="actions" style="margin-top:8px"><button class="btn primary" id="save-sum">${t('Save summary')}</button><button class="btn" id="ai-sum">${t('✦ Draft with AI')}</button></div>` : ''}
        </div>
      </div>
      <div class="card"><h2>${t('Export data')}</h2>
        <p class="muted small">${t('The workbook holds the register, the actions, the working tables of the method (such as the FMEA worksheet or the EBIOS RM workshops), the Statement of Applicability and the indicators, each on its own sheet.')}</p>
        <div class="actions" style="flex-direction:column;align-items:stretch">
          <button class="btn primary" data-export="xlsx">${t('Excel workbook (.xlsx)')}</button>
          <button class="btn" data-export="csv">${t('Spreadsheet (CSV)')}</button>
          <button class="btn" data-export="json">${t('Complete data (JSON)')}</button>
        </div>
      </div></div>`);
    const maps = () => ($('#maps', host).checked ? '' : '&maps=0');
    const lang = () => `&lang=${encodeURIComponent($('#rep-lang', host)?.value || getLang())}`;
    on(host, 'click', '[data-open]', () => window.open(`${base}/report?format=html${maps()}${lang()}`, '_blank', 'noopener'));
    on(host, 'click', '[data-dl]', (e, b) => download(`${base}/report?format=${b.dataset.dl}&download=1${maps()}${lang()}`));
    on(host, 'click', '[data-export]', (e, b) => download(`${base}/export?format=${b.dataset.export}${lang()}`));
    $('#save-sum', host)?.addEventListener('click', async () => {
      await api.put(`/api/registers/${reg.id}`, { summary: $('#summary', host).value });
      reg.summary = $('#summary', host).value;
      toast(t('Summary saved'));
    });
    $('#ai-sum', host)?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      e.target.textContent = t('Drafting…');
      try {
        const { result } = await api.post('/api/ai/run', { purpose: 'executiveSummary', registerId: reg.id });
        $('#summary', host).value = result;
        toast(t('Draft ready. Review and edit it, then save.'));
      } catch (x) {
        toast(x.message, 'error');
      } finally {
        e.target.disabled = false;
        e.target.textContent = t('✦ Draft with AI');
      }
    });
  }

  // ----- settings -----
  // A newer version of the methodology: what it changes, then the move.
  async function drawUpdate(box) {
    const { update } = await api.get(`/api/registers/${reg.id}/methodology-update`);
    if (!update || !box.isConnected) return;
    const PARTS = { phases: t('Process'), fields: t('Identification fields'), factors: t('Assessment factors'), bands: t('Risk levels & appetite'), options: t('Treatment options') };
    const line = (label, list) => (list.length ? html`<li><b>${label}</b> ${list.join(', ')}</li>` : '');
    mount(box, html`<hr><h3>${t('A newer version of the methodology is available')}</h3>
      <p>${t('This register uses version {current}; the library has version {version}.', update)}</p>
      <details><summary>${t('See what changes')}</summary>${Object.entries(update.parts).map(([k, p]) => html`<div class="small" style="margin-top:8px"><b>${PARTS[k]}</b><ul class="plain">${line(t('Added:'), p.added)}${line(t('Removed:'), p.removed)}${line(t('Changed:'), p.changed)}</ul></div>`)}${update.scoring ? html`<p class="small">${t('The way the score is calculated changes.')}</p>` : ''}</details>
      ${can(role, 'owner') ? html`<p><button type="button" class="btn" id="move">${t('Move to version {version}', update)}</button></p>` : ''}`);
    $('#move', box)?.addEventListener('click', async () => {
      if (!(await confirmBox(t('The register is first kept as a frozen version. Then every risk is scored again with the new version, and what it no longer asks for disappears from the risks. Continue?'), { okLabel: t('Move the register') }))) return;
      try {
        await api.post(`/api/registers/${reg.id}/methodology-update`, {});
        toast(t('The register now uses the new version.'));
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } catch (e) {
        toast(e.message, 'error');
      }
    });
  }

  async function settings(host) {
    const assetRegs = await api.get('/api/asset-registers').catch(() => []);
    if (reg.assetRegister && !assetRegs.some((a) => a.id === reg.assetRegister.id)) assetRegs.unshift({ id: reg.assetRegister.id, name: reg.assetRegister.name });
    mount(host, html`<div class="card" style="max-width:820px"><h2>${t('Register settings')}</h2>
      <form id="rs">
        <label class="field"><span>${t('Name')}</span><input type="text" name="name" value="${reg.name}" required></label>
        <label class="field"><span>${t('Owner (as shown on reports)')}</span><input type="text" name="owner" value="${reg.owner ?? ''}"></label>
        <label class="field"><span>${t('Description')}</span><textarea name="description" rows="2">${reg.description ?? ''}</textarea></label>
        <label class="field"><span>${t('Scope & context')}</span><textarea name="scope" rows="5">${reg.scope ?? ''}</textarea></label>
        <label class="field"><span>${t('Asset register')}</span><select name="assetRegisterId"><option value="">${t('None')}</option>${assetRegs.map((a) => html`<option value="${a.id}" ${a.id === reg.asset_register_id ? 'selected' : ''}>${a.name}</option>`)}</select>
          <div class="help">${assetRegs.length ? t('Risks in this register can then be linked to its assets, and created asset by asset. Changing it removes the existing links between risks and assets.') : raw(t('No asset register yet. {create} to work asset by asset.', { create: html`<a href="#/assets?new=1">${t('Create one')}</a>` }))}</div></label>
        <div class="field"><span>${t('Sector')}</span>${domainChecks(reg.config?.domains ?? [], { compact: true })}<div class="help">${t('Used to propose the risk scenarios and controls that matter in your sector, and to show coverage gaps.')}</div></div>
        <label class="field"><span>${t('Reasons for changes')}</span><select name="reasons">${[['off', t('Not asked')], ['ask', t('Asked, can be skipped')], ['require', t('Required')]].map(([k, l]) => html`<option value="${k}" ${k === (reg.config?.reasons ?? 'off') ? 'selected' : ''}>${l}</option>`)}</select><div class="help">${t('When someone changes the level, the decision or the status of a risk, CYPHER-Risk asks why and keeps the answer in the history.')}</div></label>
        <button class="btn primary">${t('Save')}</button>
      </form>
      <div id="reg-money"></div><div id="reg-update"></div>
      <p class="help" style="margin-top:14px">${t('The methodology of a register is fixed when it is created, so that every assessment in it stays comparable. When a newer version of it exists, you can move the register to it here. To change method, create a new register.')}</p>
      ${can(role, 'owner') ? html`<hr><h3>${t('Danger zone')}</h3><p class="muted small">${t('Deleting removes the register, its risks and discussions. Make a backup first if unsure.')}</p><button class="btn danger" id="del">${t('Delete register')}</button>` : ''}
    </div>`);
    drawUpdate($('#reg-update', host));
    if (isMoneyModel(method) && can(role, 'owner')) {
      const comparison = await getComparison();
      const box = $('#reg-money', host);
      mount(box, html`<hr><div id="money-fields"></div><button type="button" class="btn" id="money-save">${t('Save the currency and levels')}</button>`);
      const read = moneyFields($('#money-fields', box), method, comparison);
      $('#money-save', box).addEventListener('click', async () => {
        const from = currencyOf(method);
        const body = read();
        if (body.currency !== from && reg.risks.length) {
          const known = rateBetween(from, body.currency, comparison);
          const how = await modal({
            title: t('Change the currency from {from} to {to}', { from, to: body.currency }),
            body: html`<p>${t('What about the amounts already entered in the risks of this register?')}</p>
              <label class="check"><input type="radio" name="how" value="convert" checked> <span>${t('Convert them')}<div class="help">${t('1 {from} =', { from })} <input type="number" name="rate" min="0" step="any" value="${known ? Number(known.toPrecision(6)) : ''}" aria-label="${t('Exchange rate')}" style="width:130px"> ${body.currency}</div></span></label>
              <label class="check"><input type="radio" name="how" value="keep"> <span>${t('Keep the figures')}<div class="help">${t('They were already in {to}: only the currency shown changes.', { to: body.currency })}</div></span></label>`,
            actions: [{ label: t('Cancel'), value: () => null }, { label: t('Change'), kind: 'primary', value: (root) => {
              const convert = $('input[name=how]:checked', root).value === 'convert';
              const rate = Number($('input[name=rate]', root).value);
              if (convert && !(rate > 0)) return toast(t('Enter an exchange rate above 0 to convert the amounts'), 'error'), false;
              return convert ? { rate } : {};
            } }],
          });
          if (!how) return;
          Object.assign(body, how);
        }
        try {
          await api.put(`/api/registers/${reg.id}/money`, body);
        } catch (err) {
          return toast(err.message, 'error');
        }
        toast(t('Saved. The risks were scored again.'));
        renderRegister(view, [id], { view: 'settings' });
      });
    }
    $('#rs', host).addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = { ...formData(e.target), domains: readDomains(e.target) };
      const changed = (d.assetRegisterId || null) !== (reg.asset_register_id || null);
      const linkedRisks = reg.risks.filter((r) => r.asset_ids?.length).length;
      if (changed && linkedRisks && !(await confirmBox(t.n(linkedRisks, 'Change the asset register? The links from {n} risk to its assets will be removed.', 'Change the asset register? The links from {n} risks to their assets will be removed.'), { okLabel: t('Change') }))) return;
      try {
        await api.put(`/api/registers/${reg.id}`, d);
      } catch (err) {
        return toast(err.message, 'error');
      }
      await reload();
      toast(t('Saved'));
      shell();
    });
    $('#del', host)?.addEventListener('click', async () => {
      if (!(await confirmBox(t.n(reg.risks.length, 'Delete "{name}" and its {n} risk? This cannot be undone.', 'Delete "{name}" and its {n} risks? This cannot be undone.', { name: reg.name }), { okLabel: t('Delete register'), danger: true }))) return;
      await api.del(`/api/registers/${reg.id}`);
      toast(t('Register deleted'));
      go('#/registers');
    });
  }

  onQueryChange((q) => {
    tab = TABS.some(([k]) => k === q.view) ? q.view : 'overview';
    $$('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    renderTab();
  });

  // Live: someone else changed a risk or the register.
  const refresh = async (d) => {
    if (d.registerId !== reg.id || d.byId === state.user.id) return;
    await reload();
    if (d.riskId) {
      const r = reg.risks.find((x) => x.id === d.riskId);
      const ref = r ? `${r.ref} ${r.title}` : t('a risk');
      const msg = { created: N_('{name} created {ref}'), updated: N_('{name} updated {ref}'), deleted: N_('{name} deleted {ref}') }[d.action];
      toast(msg ? t(msg, { name: d.by, ref }) : t('{name} {action} {ref}', { name: d.by, action: d.action, ref }), 'info');
    }
    if (tab === 'map' && $('#tab')?._map && reg.risks.length) {
      $('#tab')._map.update(registerMap(reg, reg.risks, t));
      drawTaskList($('#task-list'));
    } else if (tab === 'risks' && grid) return; // the table keeps what is being typed
    else if (['overview', 'risks', 'map'].includes(tab)) renderTab();
  };
  liveScoped('risk', refresh);
  liveScoped('register', refresh);
  shell();
}

// Current level per risk: residual if assessed, otherwise inherent.
function mergeCurrent(method, risks) {
  const byBand = Object.fromEntries(method.components.levels.bands.map((b) => [b.id, 0]));
  let unassessed = 0;
  for (const r of risks) {
    const c = currentResult(r);
    if (c?.band) byBand[c.band.id]++;
    else unassessed++;
  }
  return { byBand, unassessed };
}

// ---------- people (risk and asset registers) ----------
export async function renderPeople(host, reg, role) {
  const dir = await getDirectory(true);
  const owner = can(role, 'owner');
  // An asset register has nothing to approve.
  const roles = Object.entries(ROLE_LABEL).filter(([k]) => reg.methodology || k !== 'approver');
  mount(host, html`<div class="split">
    <div class="card">
      <div class="card-head"><h2>${t('People and groups with access')}</h2></div>
      <table class="data"><thead><tr><th>${t('Name')}</th><th>${t('Type')}</th><th>${t('Role')}</th><th></th></tr></thead><tbody>
        ${reg.members.map((m) => html`<tr><td><div class="inline" style="justify-content:flex-start;gap:8px">${m.principal_type === 'user' ? avatar(m.name, m.principal_id, `sm ${dir.online.includes(m.principal_id) ? 'online' : ''}`) : html`<span class="avatar sm" style="--c:#56619c">👥</span>`}<div><b>${m.name ?? t('(deleted)')}</b><div class="small muted">${m.detail ?? ''}</div></div></div></td>
          <td>${m.principal_type === 'user' ? t('Person') : t('Group')}</td>
          <td>${owner ? html`<select data-role="${m.principal_type}:${m.principal_id}" aria-label="${t('Role of {name}', { name: m.name })}" style="width:auto">${roles.map(([k, l]) => html`<option value="${k}" ${k === m.role ? 'selected' : ''}>${t(l)}</option>`)}</select>` : roleLabel(m.role)}</td>
          <td class="right">${owner ? html`<button class="btn btn-sm danger" data-remove="${m.principal_type}:${m.principal_id}">${t('Remove')}</button>` : ''}</td></tr>`)}
      </tbody></table>
      <p class="help" style="margin-top:10px">${t('Administrators can open every register; auditors can read every register.')}</p>
    </div>
    <div>
      ${owner
        ? html`<div class="card"><h2>${t('Share this register')}</h2>
          <form id="share">
            <label class="field"><span>${t('Person or group')}</span><select name="who" ${dir.limited ? '' : 'required'}><option value="">${t('Choose…')}</option>
              <optgroup label="${t('Groups')}">${dir.groups.map((g) => html`<option value="group:${g.id}">${g.name} (${g.member_count})</option>`)}</optgroup>
              <optgroup label="${t('People')}">${dir.users.filter((u) => !reg.members.some((m) => m.principal_id === u.id)).map((u) => html`<option value="user:${u.id}">${u.display_name} — ${u.username}</option>`)}</optgroup></select></label>
            ${dir.limited ? html`<label class="field"><span>${t('Or someone who is not in the list')}</span><input type="text" name="find" autocomplete="off" placeholder="${t('Exact email address, user name or group name')}"><div class="help">${t('The list shows the people and groups you already share a register or a group with.')}</div></label>` : ''}
            <label class="field"><span>${t('Role')}</span><select name="role">${roles.map(([k, l]) => html`<option value="${k}" ${k === 'contributor' ? 'selected' : ''}>${t(l)}</option>`)}</select></label>
            <button class="btn primary">${t('Share')}</button>
          </form></div>`
        : ''}
      <div class="card"><h2>${t('What each role can do')}</h2><ul class="tasks">${Object.entries(ROLE_INFO).filter(([k]) => roles.some(([r]) => r === k)).map(([k, d]) => html`<li><div><b>${roleLabel(k)}</b><span class="note">${t(d)}</span></div></li>`)}</ul></div>
    </div></div>`);
  $('#share', host)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const [type, pid] = e.target.who.value.split(':');
    const find = e.target.find?.value.trim();
    if (!type && !find) return toast(t('Choose a person or group, or type an exact address or name.'), 'error');
    try {
      reg.members = await api.put(`/api/registers/${reg.id}/members`, { ...(find ? { find } : { type, id: pid }), role: e.target.role.value });
    } catch (x) {
      return toast(x.message, 'error');
    }
    toast(t('Shared. They have been notified.'));
    renderPeople(host, reg, role);
  });
  on(host, 'change', 'select[data-role]', async (e, s) => {
    const [type, pid] = s.dataset.role.split(':');
    try {
      reg.members = await api.put(`/api/registers/${reg.id}/members`, { type, id: pid, role: s.value });
      toast(t('Role updated'));
    } catch (x) {
      toast(x.message, 'error');
      renderPeople(host, reg, role);
    }
  });
  on(host, 'click', '[data-remove]', async (e, b) => {
    const [type, pid] = b.dataset.remove.split(':');
    if (!(await confirmBox(t('Remove their access to this register?'), { okLabel: t('Remove'), danger: true }))) return;
    try {
      reg.members = await api.del(`/api/registers/${reg.id}/members/${type}/${pid}`);
      renderPeople(host, reg, role);
    } catch (x) {
      toast(x.message, 'error');
    }
  });
}

// ---------- activity ----------
/** The reason given for a change, under its line in a history. */
export const whyOf = (a) => {
  const why = a.changes?.find?.((x) => x.field === 'reason')?.to;
  return why ? html`<div class="small why">${t('Reason: {text}', { text: why })}</div>` : '';
};

export async function renderActivity(host, reg) {
  const items = await api.get(`/api/registers/${reg.id}/activity`);
  const verb = {
    create: N_('{name} created {what}'),
    update: N_('{name} updated {what}'),
    delete: N_('{name} deleted {what}'),
    'accept-request': N_('{name} asked for an acceptance: {what}'),
    'accept-approve': N_('{name} approved an acceptance: {what}'),
    'accept-refuse': N_('{name} refused an acceptance: {what}'),
    'accept-end': N_('An acceptance ended: {what}'),
    comment: N_('{name} commented on {what}'),
    share: N_('{name} shared the register with {what}'),
    unshare: N_('{name} removed access for {what}'),
    export: N_('{name} exported {what}'),
    report: N_('{name} generated a report {what}'),
    'ai-run': N_('{name} used the AI assistant on {what}'),
    import: N_('{name} imported assets from {what}'),
    'comment-edited': N_('{name} edited a comment on {what}'),
    'comment-deleted': N_('{name} deleted a comment on {what}'),
    translate: N_('{name} saved texts in another language: {what}'),
    'action-checked': N_('{name} checked an action: {what}'),
    'action-returned': N_('{name} sent an action back: {what}'),
  };
  const entity = { register: N_('register'), member: N_('member'), 'asset-register': N_('asset register'), asset: N_('asset'), compliance: N_('compliance'), evidence: N_('evidence'), indicator: N_('indicator'), version: N_('version'), workshop: N_('workshop') };
  const line = (a) => {
    const name = html`<b>${a.user_name ?? t('System')}</b>`;
    const ent = a.entity === 'risk' || a.entity === 'comment' || a.action === 'import' ? '' : entity[a.entity] ? t(entity[a.entity]) : a.entity;
    const what = html`${ent} <span>${a.summary}</span>`;
    return raw(verb[a.action] ? t(verb[a.action], { name, what }) : t('{name} {action} {what}', { name, action: html`${a.action}`, what }));
  };
  mount(host, html`<div class="card" style="max-width:900px"><h2>${t('Activity')}</h2>
    ${items.length ? html`<ul class="feed">${items.map((a) => html`<li>${avatar(a.user_name ?? t('System'), a.user_id ?? 'sys', 'sm')}<div style="flex:1">${line(a)}${whyOf(a)}</div><time title="${a.at}">${timeAgo(a.at)}</time></li>`)}</ul>` : html`<p class="muted">${t('No activity yet.')}</p>`}
  </div>`);
}
