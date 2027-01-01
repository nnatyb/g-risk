// Third parties: the directory of suppliers, and the page of one supplier with its tier, contracts, assets, risks
// and the map of what stops when it fails.
import { api } from '../lib/api.js';
import { html, mount, $, $$, on, toast, modal, confirmBox, formData, chip, fmtDate, textOn, download } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { state, setCrumbs, getDirectory, go, liveScoped } from '../lib/shell.js';
import { mapInto } from '../lib/widgets.js';
import { approvalBadge, bindReview, documentsCard, findingsCard, processCard, requestSupplier } from './supplier-review.js';
import { bindLife, exitCard, incidentsCard, levelsCard, reassessNote, subcontractorsCard } from './supplier-life.js';
import { APPROVAL_STATES } from '/core/questionnaire.js';
import { EVENT_ACTIONS } from '/core/eventlog.js';
import {
  CLAUSES, CLAUSE_STATES, CONTRACT_STATES, EXIT_PLANS, KINDS, QUESTIONS, RENEWALS, SUPPLIER_STATUSES, TIERS,
  contractState, failureMap, missingClauses, supplierFigures,
} from '/core/suppliers.js';

export const tierChip = (tier) => (TIERS[tier] ? html`<span class="chip" style="background:${TIERS[tier].color};color:${textOn(TIERS[tier].color)}">${t(TIERS[tier].label)}</span>` : html`<span class="chip chip-empty">${t('Not known')}</span>`);
const options = (map, value, none = null) => html`${none === null ? '' : html`<option value="">${none}</option>`}${Object.entries(map).map(([k, l]) => html`<option value="${k}" ${k === String(value ?? '') ? 'selected' : ''}>${t(l.label ?? l)}</option>`)}`;
const gapList = (gaps, max = 9) => html`<ul class="plain gaps">${gaps.slice(0, max).map((g) => html`<li class="${g.level}"><span aria-hidden="true">${g.level === 'alert' ? '‼' : '!'}</span> ${g.text}</li>`)}</ul>${gaps.length > max ? html`<div class="small muted">${t('and {n} more', { n: gaps.length - max })}</div>` : ''}`;
const money = (c) => (c.amount === null || c.amount === undefined ? '' : `${t.num(c.amount)} ${c.currency}`.trim());

// ---------- directory ----------
export async function renderSuppliers(view, params, query) {
  setCrumbs([{ label: t('Suppliers') }]);
  let data = await api.get('/api/suppliers');
  const f = { q: '', tier: query.tier ?? '', status: '', approval: query.approval ?? '', look: query.look === '1' };

  mount(view, html`
    <div class="page-head"><div><h1>${t('Suppliers')}</h1><p>${t('Who you depend on, how much, and what to do about it. The tier follows from the assets that rely on each supplier.')}</p></div>
      <div class="actions"><a class="btn" href="#/supplier-links">${t('What they have in common')}</a><button class="btn" id="csv">${t('Export (CSV)')}</button>${state.user.role === 'auditor' ? '' : html`<button class="btn ${data.canCreate ? '' : 'primary'}" id="request">${t('Ask for a supplier…')}</button>`}${data.canCreate ? html`<button class="btn primary" id="add">${t('+ Add a supplier')}</button>` : ''}</div></div>
    <div id="offer"></div><div id="figures"></div><div id="list"></div>`);

  function draw() {
    const n = data.unlinked.length;
    mount($('#offer'), n ? html`<div class="note"><b>${t.n(n, '{n} supplier is only in your asset registers.', '{n} suppliers are only in your asset registers.')}</b> ${t('Add them here to follow their contracts, reviews and risks.')} <button class="btn btn-sm" id="from-assets">${t('Choose…')}</button></div>` : '');
    if (!data.suppliers.length) {
      mount($('#figures'), '');
      return mount($('#list'), html`<div class="card empty"><h3>${t('No suppliers yet')}</h3><p>${data.canCreate ? t('Add the ones you could not work without first: hosting, payments, payroll, key software.') : t('You see a supplier when you are responsible for it, or when it is linked to a register shared with you.')}</p></div>`);
    }
    const x = supplierFigures(data.suppliers);
    const kpi = (label, value, go_, alert) => html`<button type="button" class="dkpi ${alert && value ? 'alert' : ''}" data-kpi="${go_}"><span class="v">${alert && value ? html`<span aria-hidden="true">▲ </span>` : ''}${t.num(value)}</span><span class="l">${label}</span></button>`;
    mount($('#figures'), html`<div class="dkpis" style="margin-bottom:16px">${kpi(t('Suppliers'), x.total, 'all')}${kpi(t('Critical'), x.critical, 'critical')}${kpi(t('Critical, no exit plan'), x.noExit, 'exit', true)}${kpi(t('Contracts to decide'), x.contracts, 'contract', true)}${kpi(t('Waiting for a decision'), x.requested, 'requested', true)}${kpi(t('Open findings'), x.findings, 'finding', x.lateFindings)}${kpi(t('To assess again'), x.reassess, 'reassess', true)}${kpi(t('Late or missing'), x.late, 'late', true)}</div>`);
    const q = f.q.toLowerCase();
    const list = data.suppliers.filter((s) =>
      (!q || `${s.ref} ${s.name} ${s.description} ${s.country} ${s.owner}`.toLowerCase().includes(q)) && (!f.tier || String(s.tier ?? 'none') === f.tier) && (!f.approval || s.approval === f.approval) && (f.status ? s.status === f.status : s.status !== 'ended') &&
      (!f.look || s.gaps.length) && (!f.kpi || s.gaps.some((g) => (f.kpi === 'late' ? g.level === 'alert' : g.id === f.kpi && (f.kpi !== 'exit' || (s.tier === 1 && s.exit_plan === 'none'))))));
    const had = document.activeElement?.id === 'q';
    mount($('#list'), html`<div class="toolbar"><input type="search" id="q" value="${f.q}" placeholder="${t('Search suppliers…')}" aria-label="${t('Search suppliers…')}">
        <select id="tier" aria-label="${t('Tier')}">${options(TIERS, f.tier, t('Every tier'))}<option value="none" ${f.tier === 'none' ? 'selected' : ''}>${t('Not known')}</option></select>
        <select id="status" aria-label="${t('Status')}">${options(SUPPLIER_STATUSES, f.status, t('All except ended'))}</select>
        <select id="approval" aria-label="${t('Decision')}">${options(APPROVAL_STATES, f.approval, t('Every decision'))}</select>
        <label class="check"><input type="checkbox" id="look" ${f.look ? 'checked' : ''}> ${t('Only those to look at')}</label>
        ${f.kpi ? html`<button type="button" class="tag blue" id="unkpi">${{ exit: t('Critical, no exit plan'), contract: t('Contracts to decide'), late: t('Late or missing'), finding: t('Open findings'), reassess: t('To assess again') }[f.kpi]} ✕</button>` : ''}
        <span class="small muted">${t.n(list.length, '{n} supplier', '{n} suppliers')}</span></div>
      ${list.length ? html`<div class="card table-wrap"><table class="data"><thead><tr><th>${t('Supplier')}</th><th>${t('Tier')}</th><th>${t('Provides')}</th><th>${t('Risks')}</th><th>${t('Approval')}</th><th>${t('Exit plan')}</th><th>${t('To look at')}</th></tr></thead><tbody>${list.map((s) => {
        const above = s.risks.filter((r) => r.above).length;
        return html`<tr class="row-link" data-href="#/suppliers/${s.id}"><td><a href="#/suppliers/${s.id}"><b>${s.name}</b></a><div class="small muted">${[s.ref, t(KINDS[s.kind]), s.status === 'active' ? '' : t(SUPPLIER_STATUSES[s.status]), s.owner].filter(Boolean).join(' · ')}</div></td>
          <td>${tierChip(s.tier)}${s.tier_set ? html`<div class="small muted">${t('set by hand')}</div>` : ''}</td>
          <td class="small">${s.assets.length ? s.assets.slice(0, 3).map((a) => html`<div>${a.name}</div>`) : html`<span class="muted">—</span>`}${s.assets.length > 3 ? html`<div class="muted">${t('and {n} more', { n: s.assets.length - 3 })}</div>` : ''}</td>
          <td class="small">${s.risks.length ? html`${s.risks.length}${above ? html` <span class="tag red">${t('{n} above appetite', { n: above })}</span>` : ''}` : html`<span class="muted">0</span>`}</td>
          <td>${approvalBadge(s)}</td><td class="small">${t(EXIT_PLANS[s.exit_plan])}</td><td class="small">${s.gaps.length ? gapList(s.gaps, 2) : html`<span class="tag green">✓ ${t('Nothing')}</span>`}</td></tr>`;
      })}</tbody></table></div>` : html`<div class="card empty"><p>${t('No supplier matches.')}</p></div>`}`);
    if (had) {
      const el = $('#q');
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }
  const reload = async () => {
    data = await api.get('/api/suppliers');
    if ($('#list')) draw();
  };
  on(view, 'click', 'tr[data-href]', (e, tr) => !e.target.closest('a') && go(tr.dataset.href));
  on(view, 'click', '#csv', () => download(`/api/suppliers/export?lang=${t.lang}`));
  on(view, 'click', '#add', async () => {
    const s = await editSupplier(null);
    if (s) go(`#/suppliers/${s.id}`);
  });
  on(view, 'click', '#request', async () => {
    const s = await requestSupplier(data.suppliers);
    if (!s) return;
    toast(t('Your request was sent'));
    go(`#/suppliers/${s.id}`);
  });
  on(view, 'change', '#approval', (e, el) => ((f.approval = el.value), draw()));
  on(view, 'click', '#unkpi', () => ((f.kpi = ''), draw()));
  on(view, 'click', '[data-kpi]', (e, b) => {
    const k = b.dataset.kpi;
    Object.assign(f, { q: '', status: '', look: false, approval: k === 'requested' ? k : '', tier: k === 'critical' ? '1' : '', kpi: ['all', 'critical', 'requested'].includes(k) ? '' : k });
    draw();
  });
  on(view, 'input', '#q', (e, el) => ((f.q = el.value), draw()));
  on(view, 'change', '#tier', (e, el) => ((f.tier = el.value), draw()));
  on(view, 'change', '#status', (e, el) => ((f.status = el.value), draw()));
  on(view, 'change', '#look', (e, el) => ((f.look = el.checked), draw()));
  on(view, 'click', '#from-assets', async () => {
    const r = await modal({
      title: t('Suppliers from your asset registers'),
      body: html`<p class="small muted">${t('Each one keeps its link to the asset, so its tier is worked out at once. Assets with the same name make one supplier.')}</p><div class="pick-list">${data.unlinked.map((a) => html`<label class="check"><input type="checkbox" value="${a.id}" checked> <span><b>${a.name}</b> <span class="small muted">${a.ref} · ${a.register_name}</span></span></label>`)}</div>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Add them'), kind: 'primary', value: (root) => api.post('/api/suppliers/from-assets', { asset_ids: $$('input:checked', root).map((x) => x.value) }) }],
    });
    if (!r) return;
    toast(t.n(r.created, '{n} supplier added', '{n} suppliers added'));
    reload();
  });
  liveScoped('suppliers', (d) => d.byId !== state.user.id && reload());
  draw();
}

// ---------- form ----------
async function editSupplier(s) {
  const dir = await getDirectory();
  const text = (name, label, max = 200, more = {}) => html`<label class="field"><span>${label}${more.required ? html` <span class="req">*</span>` : ''}</span><input type="${more.type ?? 'text'}" name="${name}" maxlength="${max}" value="${s?.[name] ?? ''}" placeholder="${more.placeholder ?? ''}" ${more.required ? 'required' : ''}></label>`;
  const area = (name, label, rows = 2) => html`<label class="field"><span>${label}</span><textarea name="${name}" rows="${rows}">${s?.[name] ?? ''}</textarea></label>`;
  const owner = s ? s.owner_id : state.user.id;
  const people = dir.users.some((u) => u.id === owner) || !owner ? dir.users : [...dir.users, { id: owner, display_name: s?.owner || '—' }];
  return modal({
    title: s ? t('Edit {name}', { name: s.name }) : t('Add a supplier'),
    wide: true,
    body: html`<form id="sf">
      <div class="grid2">${text('name', t('Name'), 200, { required: true })}
        <label class="field"><span>${t('Kind of service')}</span><select name="kind">${options(KINDS, s?.kind ?? 'ict')}</select></label>
        <label class="field"><span>${t('Status')}</span><select name="status">${options(SUPPLIER_STATUSES, s?.status ?? 'active')}</select></label>
        <label class="field"><span>${t('Person in charge')}</span><select name="owner_id"><option value="">—</option>${people.map((u) => html`<option value="${u.id}" ${u.id === owner ? 'selected' : ''}>${u.display_name}</option>`)}</select></label></div>
      ${area('description', t('What they do for us'))}
      <h3>${t('How much depends on them')}</h3><p class="small muted">${t('With the assets linked to the supplier, these answers give its tier.')}</p>
      <div class="grid2">${QUESTIONS.map(([k, q, map]) => html`<label class="field"><span>${t(q)}</span><select name="${k}">${options(map, s?.[k], t('Not known yet'))}</select></label>`)}
        <div class="field"><label class="check"><input type="checkbox" name="critical" ${s?.critical ? 'checked' : ''}> ${t('Supports a critical or important function')}</label>${text('critical_function', t('Which one?'), 500)}</div></div>
      <h3>${t('If they fail or we leave')}</h3>
      <div class="grid2"><label class="field"><span>${t('Exit plan')}</span><select name="exit_plan">${options(EXIT_PLANS, s?.exit_plan ?? 'none')}</select></label>${text('alternative', t('Alternative'), 300, { placeholder: t('Another supplier, or doing it ourselves') })}</div>
      ${area('exit_note', t('The exit plan in short, or where to find it'))}
      <details ${s?.country || s?.lei || s?.contact || s?.website ? 'open' : ''}><summary>${t('Company details')}</summary><div class="grid2" style="margin-top:10px">
        ${text('country', t('Country of the head office'), 100)}${text('parent', t('Parent company'))}${text('lei', t('Legal entity identifier (LEI)'), 40)}${text('website', t('Website'), 500, { type: 'url', placeholder: 'https://' })}${text('contact', t('Contact'))}${text('contact_email', t('Contact email'), 200, { type: 'email' })}
        <label class="field"><span>${t('Next review')}</span><input type="date" name="review_date" value="${s?.review_date ?? ''}"></label></div>${area('notes', t('Notes'))}</details></form>`,
    actions: [{ label: t('Cancel'), value: () => null }, {
      label: s ? t('Save') : t('Add'), kind: 'primary', value: (root) => {
        const form = $('#sf', root);
        for (const d of $$('details', form)) if (d.querySelector(':invalid')) d.open = true;
        if (!form.reportValidity()) return false;
        const b = formData(form);
        return s ? api.put(`/api/suppliers/${s.id}`, { ...b, version: s.version }) : api.post('/api/suppliers', b);
      },
    }],
  });
}

async function editContract(s, c) {
  const text = (name, label, max = 200, more = {}) => html`<label class="field"><span>${label}${more.required ? html` <span class="req">*</span>` : ''}</span><input type="${more.type ?? 'text'}" name="${name}" maxlength="${max}" min="0" step="any" value="${c?.[name] ?? ''}" ${more.required ? 'required' : ''} placeholder="${more.placeholder ?? ''}"></label>`;
  const remove = async () => ((await confirmBox(t('Delete this contract?'), { okLabel: t('Delete'), danger: true })) ? (await api.del(`/api/supplier-contracts/${c.id}`), true) : false);
  return modal({
    title: c ? c.title : t('Add a contract'),
    wide: true,
    body: html`<form id="cf"><div class="grid2">${text('title', t('Title'), 200, { required: true })}${text('number', t('Contract number'), 100)}
        ${text('start', t('Start'), 10, { type: 'date' })}${text('end', t('End'), 10, { type: 'date' })}
        <label class="field"><span>${t('At the end')}</span><select name="renewal">${options(RENEWALS, c?.renewal ?? 'auto')}</select></label>${text('notice_days', t('Notice period (days)'), 5, { type: 'number' })}
        ${text('amount', t('Cost per year'), 20, { type: 'number' })}${text('currency', t('Currency'), 3, { placeholder: 'EUR' })}</div>
      ${text('service', t('Service provided'), 500)}
      <h3>${t('Clauses')}</h3><div class="clauses">${Object.entries(CLAUSES).map(([k, l]) => html`<label><span>${t(l)}</span><select data-clause="${k}">${options(CLAUSE_STATES, c?.clauses?.[k] ?? 'no')}</select></label>`)}</div>
      <details><summary>${t('Places, law and document')}</summary><div class="grid2" style="margin-top:10px">${text('country', t('Country the service is provided from'), 100)}${text('data_country', t('Country where data is stored'), 100)}${text('law', t('Governing law'), 100)}${text('link', t('Link to the document'), 500, { type: 'url', placeholder: 'https://' })}</div>
        <label class="field"><span>${t('Notes')}</span><textarea name="note" rows="2">${c?.note ?? ''}</textarea></label></details></form>`,
    actions: [...(c ? [{ label: t('Delete'), kind: 'danger', value: remove }] : []), { label: t('Cancel'), value: () => null }, {
      label: t('Save'), kind: 'primary', value: (root) => {
        const form = $('#cf', root);
        for (const d of $$('details', form)) if (d.querySelector(':invalid')) d.open = true;
        if (!form.reportValidity()) return false;
        const b = { ...formData(form), clauses: Object.fromEntries($$('[data-clause]', form).map((x) => [x.dataset.clause, x.value])) };
        return c ? api.put(`/api/supplier-contracts/${c.id}`, b) : api.post(`/api/suppliers/${s.id}/contracts`, b);
      },
    }],
  });
}

/** Choose assets or risks across the registers this person can open. */
async function chooseLinks(s, kind) {
  const [path, items] = kind === 'asset' ? ['/api/asset-registers', 'assets'] : ['/api/registers', 'risks'];
  const mine = (await api.get(path)).filter((r) => ['contributor', 'editor', 'owner'].includes(r.myRole));
  const groups = (await Promise.all(mine.map((r) => api.get(`${path}/${r.id}`)))).map((r) => ({ name: r.name, items: r[items].filter((x) => !['retired', 'closed'].includes(x.status)) })).filter((g) => g.items.length);
  if (!groups.length) return toast(kind === 'asset' ? t('No asset to link: you need to be a contributor of an asset register.') : t('No risk to link: you need to be a contributor of a risk register.'), 'error');
  const linked = new Set(kind === 'asset' ? s.assets.map((a) => a.id) : s.risks.filter((r) => r.direct).map((r) => r.id));
  const label = (x) => `${x.ref} ${x.name ?? x.title}`;
  return modal({
    title: kind === 'asset' ? t('What does {name} provide or run for us?', { name: s.name }) : t('Risks tied to {name}', { name: s.name }),
    wide: true,
    body: html`<p class="small muted">${kind === 'asset' ? t('Choose what comes straight from the supplier. CYPHER-Risk follows the dependencies to find what relies on it.') : t('Risks on the assets it provides are already tied to it. Add the others here.')}</p>
      <input type="search" id="lq" placeholder="${t('Search…')}" aria-label="${t('Search…')}" style="width:100%;margin-bottom:8px">
      <div class="pick-list">${groups.map((g) => html`<div data-group><h5>${g.name}</h5>${g.items.map((x) => html`<label class="check" data-name="${label(x).toLowerCase()}"><input type="checkbox" value="${x.id}" ${linked.has(x.id) ? 'checked' : ''}> ${label(x)}</label>`)}</div>`)}</div>`,
    actions: [{ label: t('Cancel'), value: () => null }, { label: t('Save'), kind: 'primary', value: (root) => api.put(`/api/suppliers/${s.id}/links`, { [`${kind}_ids`]: $$('input[type=checkbox]:checked', root).map((x) => x.value) }) }],
    onMount: (root) =>
      on(root, 'input', '#lq', (e, el) => {
        for (const x of $$('[data-name]', root)) x.classList.toggle('hidden', !x.dataset.name.includes(el.value.toLowerCase()));
        for (const g of $$('[data-group]', root)) g.classList.toggle('hidden', !g.querySelector('[data-name]:not(.hidden)'));
      }),
  });
}

// ---------- one supplier ----------
export async function renderSupplier(view, [id]) {
  let s = await api.get(`/api/suppliers/${id}`);
  let failure = null;
  let map = null;
  mount(view, html`<div id="sup"></div>`);
  const host = $('#sup');

  async function drawMap() {
    const el = $('#fail-map', host);
    if (!el) return;
    failure = await api.get(`/api/suppliers/${id}/failure`);
    if (!el.isConnected) return;
    const tree = failureMap(failure.supplier, failure.impact, t);
    map = mapInto(el, tree, { title: t('If {name} fails', { name: s.name }), key: `supplier-${id}`, height: 400, tasks: false });
    const hit = failure.impact.registers.flatMap((r) => r.assets);
    const services = hit.filter((a) => a.category === 'primary');
    mount($('#fail-text', host), html`${services.length ? t.n(services.length, '{n} service or data set would be affected, {top} of the highest value.', '{n} services or data sets would be affected, {top} of the highest value.', { top: services.filter((a) => a.top).length }) : t('Link the assets it provides to see what would stop.')} ${failure.impact.loss}`);
  }

  function draw() {
    setCrumbs([{ label: t('Suppliers'), href: '#/suppliers' }, { label: s.name }]);
    const row = (label, value) => (value ? html`<tr><th>${label}</th><td>${value}</td></tr>` : '');
    const changedSince = s.tier_set && s.tier_set.calculated !== s.tier_calculated;
    const answer = (k, m) => (s[k] ? t(m[s[k]]) : html`<span class="muted">${t('Not known yet')}</span>`);
    mount(host, html`
      <div class="page-head"><div><h1>${s.name}</h1><p>${[s.ref, t(KINDS[s.kind]), t(SUPPLIER_STATUSES[s.status])].join(' · ')}</p></div>
        <div class="actions">${s.canEdit ? html`${s.canDelete ? html`<button class="btn" id="del">${t('Delete')}</button>` : ''}<button class="btn" id="reviewed">${t('Mark as reviewed…')}</button><button class="btn primary" id="edit">${t('Edit')}</button>` : ''}</div></div>
      <div class="split"><div>
        ${reassessNote(s)}
        ${processCard(s)}
        ${s.gaps.length ? html`<div class="card"><h2>${t('To look at')}</h2>${gapList(s.gaps)}</div>` : ''}
        ${findingsCard(s)}
        ${incidentsCard(s)}
        <div class="card"><h2>${t('If {name} fails', { name: s.name })}</h2><p id="fail-text" class="muted"></p><div id="fail-map" style="min-height:200px"></div>${s.hidden ? html`<p class="small muted">${t('It also supports assets in registers that are not shared with you. They count in the tier.')}</p>` : ''}</div>
        <div class="card"><div class="card-head"><h2>${t('What it provides or runs')}</h2>${s.canEdit ? html`<button class="btn btn-sm" data-link="asset">${t('Choose assets…')}</button>` : ''}</div>
          ${s.assets.length ? html`<table class="data"><tbody>${s.assets.map((a) => html`<tr><td><a href="#/assets/${a.register_id}/a/${a.id}"><b>${a.ref}</b> ${a.name}</a><div class="small muted">${[a.typeLabel, a.register_name].filter(Boolean).join(' · ')}</div></td><td class="right">${a.level ? html`<span class="tag">${t('Value: {level}', { level: a.level })}</span>` : html`<span class="small muted">${t('Not valued')}</span>`}</td></tr>`)}</tbody></table>` : html`<p class="muted">${t('No asset linked yet. This is what gives the supplier its tier and shows what would stop without it.')}</p>`}</div>
        <div class="card"><div class="card-head"><h2>${t('Risks')}</h2>${s.canEdit ? html`<button class="btn btn-sm" data-link="risk">${t('Choose risks…')}</button>` : ''}</div>
          ${s.risks.length ? html`<table class="data"><tbody>${[...s.risks].sort((a, b) => b.pos - a.pos).map((r) => html`<tr><td><a href="#/registers/${r.register_id}/risks/${r.id}"><b>${r.ref}</b> ${r.title}</a><div class="small muted">${r.register_name}${r.direct ? '' : ` · ${t('through its assets')}`}</div></td><td class="right nowrap">${chip(r.band)}</td></tr>`)}</tbody></table>` : html`<p class="muted">${t('No risk is tied to this supplier.')}</p>`}</div>
        ${subcontractorsCard(s)}
        <div class="card"><div class="card-head"><h2>${t('Contracts')}</h2>${s.canEdit ? html`<button class="btn btn-sm" id="add-contract">${t('+ Add a contract')}</button>` : ''}</div>
          ${s.contracts.length ? html`<div class="table-wrap"><table class="data"><thead><tr><th>${t('Contract')}</th><th>${t('Ends')}</th><th>${t('State')}</th><th>${t('Clauses missing')}</th><th></th></tr></thead><tbody>${s.contracts.map((c) => {
            const st = contractState(c);
            const miss = missingClauses(c);
            return html`<tr><td><b>${c.title}</b><div class="small muted">${[c.number, c.service, money(c) && t('{amount} a year', { amount: money(c) })].filter(Boolean).join(' · ')}</div>${c.link ? html`<a class="small" href="${c.link}" target="_blank" rel="noopener noreferrer">${t('Open the document')}</a>` : ''}</td>
              <td class="nowrap">${c.end ? fmtDate(c.end) : '—'}${c.renewal === 'auto' && c.end ? html`<div class="small muted">${t('Renews by itself')}</div>` : ''}</td>
              <td><span class="st-badge" style="--c:${CONTRACT_STATES[st.state].color}">${t(CONTRACT_STATES[st.state].label)}</span>${['soon', 'late', 'running'].includes(st.state) ? html`<div class="small muted">${t('Decide before {date}', { date: fmtDate(st.decide) })}</div>` : ''}</td>
              <td class="small">${miss.length ? miss.map((k) => html`<div>${t(CLAUSES[k])}</div>`) : html`<span class="tag green">✓ ${t('None')}</span>`}</td>
              <td class="right">${s.canEdit ? html`<button class="btn btn-sm" data-contract="${c.id}">${t('Edit')}</button>` : ''}</td></tr>`;
          })}</tbody></table></div>` : html`<p class="muted">${t('No contract recorded')}</p>`}</div>
        ${levelsCard(s)}
        ${exitCard(s)}
      </div><aside class="sticky">
        <div class="card"><h3>${t('Tier')}</h3><p>${tierChip(s.tier)} ${s.tier_set ? html`<span class="small muted">${t('set by {name} on {date}', { name: s.tier_set.by, date: fmtDate(s.tier_set.at) })}</span>` : ''}</p>
          ${s.tier_set ? html`<p class="small">${s.tier_set.reason}</p><p class="small muted">${t('Calculated tier:')} ${s.tier_calculated ? t(TIERS[s.tier_calculated].label) : t('Not known')}</p>${changedSince ? html`<p class="note warn small">${t('The calculated tier has changed since. Check that yours still holds.')}</p>` : ''}` : ''}
          ${s.tier_reasons.length ? html`<ul class="small tier-why">${s.tier_reasons.map((x) => html`<li>${x}</li>`)}</ul>` : html`<p class="small muted">${t('Link the assets it provides, or answer the questions in Edit.')}</p>`}
          ${s.canEdit ? html`<button class="btn btn-sm" id="set-tier">${t('Set another tier…')}</button>` : ''}</div>
        <div class="card"><h3>${t('Dependence')}</h3><table class="data"><tbody>${QUESTIONS.map(([k, , m]) => html`<tr><th>${{ data: t('Data'), access: t('Access'), replace: t('Replacement') }[k]}</th><td>${answer(k, m)}</td></tr>`)}
          ${s.critical ? row(t('Critical function'), s.critical_function || t('Yes')) : ''}${row(t('Exit plan'), t(EXIT_PLANS[s.exit_plan]))}${row(t('Alternative'), s.alternative)}</tbody></table>${s.exit_note ? html`<p class="small" style="white-space:pre-wrap">${s.exit_note}</p>` : ''}</div>
        <div class="card"><h3>${t('Details')}</h3>${s.description ? html`<p class="small" style="white-space:pre-wrap">${s.description}</p>` : ''}<table class="data"><tbody>${row(t('Person in charge'), s.owner || '—')}${row(t('Next review'), s.review_date ? fmtDate(s.review_date) : '—')}${row(t('Country'), s.country)}${row(t('Parent company'), s.parent)}${row(t('LEI'), s.lei)}${row(t('Contact'), s.contact)}${row(t('Contact email'), s.contact_email)}${s.website ? row(t('Website'), html`<a href="${s.website}" target="_blank" rel="noopener noreferrer">${s.website.replace(/^https?:\/\//, '')}</a>`) : ''}</tbody></table>${s.notes ? html`<p class="small" style="white-space:pre-wrap">${s.notes}</p>` : ''}</div>
        ${documentsCard(s)}
        ${s.reviews.length ? html`<div class="card"><h3>${t('Reviews')}</h3><ul class="plain small">${s.reviews.slice(0, 6).map((r) => html`<li><b>${fmtDate(r.at)}</b> ${r.by}${r.note ? html`<div>${r.note}</div>` : ''}</li>`)}</ul></div>` : ''}
        ${s.history?.length ? html`<details class="card"><summary><b>${t('History')}</b></summary><ul class="plain small">${s.history.map((h) => html`<li>${fmtDate(h.at)} · ${h.actor ?? ''} · ${t(EVENT_ACTIONS[h.action] ?? h.action)}</li>`)}</ul></details>` : ''}
      </aside></div>`);
    drawMap().catch((e) => toast(e.message, 'error'));
    review.drawn();
  }
  const reload = async (r) => {
    if (r?.gone) return go('#/suppliers');
    s = await api.get(`/api/suppliers/${id}`);
    if (host.isConnected) draw();
  };
  const review = bindReview(host, () => s, () => reload().catch(() => go('#/suppliers')));
  bindLife(host, () => s, (r) => reload(r).catch(() => go('#/suppliers')));
  on(host, 'click', '#edit', async () => {
    const r = await editSupplier(s);
    if (r) reload(r);
  });
  on(host, 'click', '#add-contract', async () => (await editContract(s, null)) && reload());
  on(host, 'click', '[data-contract]', async (e, b) => (await editContract(s, s.contracts.find((c) => c.id === b.dataset.contract))) && reload());
  on(host, 'click', '[data-link]', async (e, b) => {
    try {
      const r = await chooseLinks(s, b.dataset.link);
      if (r) reload(r);
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  on(host, 'click', '#set-tier', async () => {
    const r = await modal({
      title: t('Set another tier'),
      body: html`<form id="tf"><p class="small muted">${t('Calculated tier:')} ${s.tier_calculated ? t(TIERS[s.tier_calculated].label) : t('Not known')}</p><label class="field"><span>${t('Tier')}</span><select name="tier">${options(TIERS, s.tier_set?.tier, t('The calculated one'))}</select></label>
        <label class="field"><span>${t('Why')}</span><textarea name="reason" rows="3" maxlength="1000">${s.tier_set?.reason ?? ''}</textarea></label></form>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Save'), kind: 'primary', value: (root) => api.put(`/api/suppliers/${id}/tier`, formData($('#tf', root))) }],
    });
    if (r) reload();
  });
  on(host, 'click', '#reviewed', async () => {
    const r = await modal({
      title: t('Mark as reviewed'),
      body: html`<form id="rf"><p class="small muted">${t('The next review is planned from the tier: every 12 months for critical and important suppliers, 24 for moderate and 36 for minor ones.')}</p><label class="field"><span>${t('What did you check, and what came out?')}</span><textarea name="note" rows="4" maxlength="2000"></textarea></label></form>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Save the review'), kind: 'primary', value: (root) => api.post(`/api/suppliers/${id}/reviewed`, formData($('#rf', root))) }],
    });
    if (r) reload();
  });
  on(host, 'click', '#del', async () => {
    if (!(await confirmBox(t('Delete {name} with its contracts, questionnaires and findings? Assets and risks stay.', { name: s.name }), { okLabel: t('Delete'), danger: true }))) return;
    try {
      await api.del(`/api/suppliers/${id}`);
      go('#/suppliers');
    } catch (e) {
      toast(e.message, 'error');
    }
  });
  liveScoped('suppliers', (d) => d.supplierId === id && d.byId !== state.user.id && reload().catch(() => go('#/suppliers')));
  draw();
}
