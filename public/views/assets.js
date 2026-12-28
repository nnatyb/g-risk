// Asset registers: the inventory of what the organization values, and the asset-based approach to risk
// analysis. Primary assets (information, processes) rely on supporting assets (applications, hardware,
// sites, people, suppliers); each is valued on security criteria, and supporting assets inherit the value of
// what relies on them. From the register, risks are assessed per asset and threat in a linked risk register.
import { api } from '../lib/api.js';
import { html, raw, mount, $, $$, on, chip, toast, modal, confirmBox, formData, download, textOn } from '../lib/dom.js';
import { t, getLang } from '../lib/i18n.js';
import { N_ } from '/core/i18n.js';
import { state, setCrumbs, liveScoped, onQueryChange, timeAgo, can, go } from '../lib/shell.js';
import { ASSET_CATEGORIES, ASSET_STATUSES, EXTRA_CRITERIA, IMPORT_TARGETS, THREATS, suggestedThreats } from '/core/assets.js';
import { mapInto } from '../lib/widgets.js';
import { mountDiscussion } from '../lib/discussion.js';
import { renderPeople, renderActivity } from './registers.js';
import { connectDialog, sourceStrip } from './integrations.js';
import { createPager } from '../lib/pager.js';
import { CONNECTORS, CONNECTOR_GROUPS } from '/core/connectors.js';
import { tierChip } from './suppliers.js';
import { gallery, bindGallerySearch } from '../lib/connect-ui.js';
import { techFields, bindTech, weakPanel, showItem, platformById } from '../lib/weak-ui.js';

const ROLE_LABEL = { viewer: N_('Viewer'), contributor: N_('Contributor'), editor: N_('Editor'), owner: N_('Owner') };
const roleLabel = (id) => (ROLE_LABEL[id] ? t(ROLE_LABEL[id]) : id);
const MAX_FILE = 20 * 1024 * 1024;

// Value pills: 1..n on the register's scale, coloured from green to red.
const VALUE_COLORS = ['#2e7d32', '#9e9d24', '#ef6c00', '#c62828', '#6a1b9a'];
function valueColor(v, n) {
  if (!v) return null;
  return VALUE_COLORS[Math.min(VALUE_COLORS.length - 1, Math.round(((v - 1) / Math.max(1, n - 1)) * (Math.min(n, VALUE_COLORS.length) - 1)))];
}
function valuePill(v, config, title = '') {
  if (!v) return html`<span class="muted small">—</span>`;
  const label = config.scale[v - 1]?.label ?? v;
  return html`<span class="chip" style="background:${valueColor(v, config.scale.length)};color:${textOn(valueColor(v, config.scale.length))}" title="${title || label}">${v} · ${label}</span>`;
}
// Only web addresses become links, whatever the platform sent.
const webUrl = (u) => (/^https?:\/\//i.test(u ?? '') ? u : '');
const typeLabel = (config, id) => config.types.find((x) => x.id === id)?.label ?? id ?? '';

// ---------- list ----------
export async function renderAssetRegisters(view, _params, query) {
  setCrumbs([{ label: t('Asset registers') }]);
  const list = await api.get('/api/asset-registers');
  const canCreate = state.me.canCreateRegisters;
  mount(view, html`
    <div class="page-head">
      <div><h1>${t('Asset registers')}</h1><p>${t('List what your organization values — information, processes, and the applications, equipment, sites, people and suppliers they rely on. Value each asset, then assess risks asset by asset.')}</p></div>
      <div class="actions">${canCreate ? html`<button class="btn primary" id="new">${t('+ New asset register')}</button>` : ''}</div>
    </div>
    ${list.length
      ? html`<div class="cards">${list.map(
          (r) => html`<a class="tile" href="#/assets/${r.id}">
            <h3>${r.name}</h3>
            <div class="small" style="min-height:2.6em">${(r.description ?? '').slice(0, 160)}</div>
            <div class="tags"><span class="tag blue">${t.n(r.asset_count, '{n} asset', '{n} assets')}</span>${r.linked_count ? html`<span class="tag">${t.n(r.linked_count, 'used by {n} risk register', 'used by {n} risk registers')}</span>` : ''}<span class="tag">${roleLabel(r.myRole)}</span><span class="tag">${t('Updated {time}', { time: timeAgo(r.updated_at) })}</span></div>
          </a>`,
        )}</div>`
      : html`<div class="card empty"><h3>${t('No asset registers yet')}</h3><p>${canCreate ? t('Create one from scratch, start from an example, or import your existing inventory from a spreadsheet.') : t('Nothing has been shared with you yet. Ask a risk manager to add you to an asset register.')}</p>${canCreate ? html`<button class="btn primary" id="new2">${t('+ New asset register')}</button>` : ''}</div>`}`);
  const open = () => newAssetRegisterModal();
  $('#new')?.addEventListener('click', open);
  $('#new2')?.addEventListener('click', open);
  if (query.new && canCreate) open();
}

export async function newAssetRegisterModal() {
  const r = await modal({
    title: t('New asset register'),
    body: html`<form id="na">
      <div class="na-err"></div>
      <label class="field"><span>${t('Name')} <span class="req">*</span></span><input type="text" name="name" required placeholder="${t('e.g. Information assets — head office')}"></label>
      <label class="field"><span>${t('Description')}</span><textarea name="description" rows="2" placeholder="${t('What this inventory covers')}"></textarea></label>
      <fieldset class="field" style="border:0;padding:0"><span>${t('Start with')}</span>
        <label class="check"><input type="radio" name="start" value="empty" checked> <div><b>${t('An empty register')}</b><div class="small muted">${t('Add assets one by one, or import a spreadsheet next.')}</div></div></label>
        <label class="check"><input type="radio" name="start" value="import"> <div><b>${t('An import from a file')}</b><div class="small muted">${t('CSV or Excel (.xlsx) from your CMDB, inventory tool or spreadsheet.')}</div></div></label>
        ${state.me.isAdmin ? html`<label class="check"><input type="radio" name="start" value="connect"> <div><b>${t('A connected platform')}</b><div class="small muted">${t('GLPI, ServiceNow, BMC Helix or Remedy, Jira… The assets come in and stay up to date.')}</div></div></label>` : ''}
        <label class="check"><input type="radio" name="start" value="sample"> <div><b>${t('An example to learn from')}</b><div class="small muted">${t('A small online shop: its data, processes and what they rely on.')}</div></div></label>
      </fieldset>
      <p class="help">${t('You become the owner of the register. Share it from its People tab.')}</p>
    </form>`,
    actions: [
      { label: t('Cancel'), value: () => null },
      {
        label: t('Create'),
        kind: 'primary',
        value: async (root) => {
          const f = $('#na', root);
          if (!f.reportValidity()) return false;
          const d = formData(f);
          const start = $('input[name=start]:checked', root).value;
          try {
            const reg = await api.post('/api/asset-registers', { name: d.name, description: d.description, sample: start === 'sample' });
            return { reg, start };
          } catch (e) {
            mount($('.na-err', root), html`<div class="err-list">${e.message}</div>`);
            return false;
          }
        },
      },
    ],
  });
  if (r?.reg) {
    toast(t('Asset register created'));
    go(`#/assets/${r.reg.id}${r.start === 'import' ? '?import=1' : r.start === 'connect' ? '?connect=1' : ''}`);
  }
}

// ---------- workspace ----------
const TABS = [
  ['assets', N_('Assets')],
  ['analysis', N_('Risk analysis')],
  ['map', N_('Mind map')],
  ['discussion', N_('Discussion')],
  ['people', N_('People')],
  ['activity', N_('Activity')],
  ['settings', N_('Settings')],
];

export async function renderAssetRegister(view, [id], query) {
  let reg = await api.get(`/api/asset-registers/${id}`);
  let tab = TABS.some(([k]) => k === query.view) ? query.view : 'assets';
  const role = reg.myRole;
  const selected = new Set();
  let filter = { q: '', type: '', category: '', status: '', coverage: '', source: query.missing ? 'missing' : query.source ?? '', sort: 'ref', dir: 1 };
  let strip = null;
  let redraw = () => {};
  const pager = createPager('assets', () => redraw());

  const byId = () => new Map(reg.assets.map((a) => [a.id, a]));
  async function reload() {
    reg = await api.get(`/api/asset-registers/${id}`);
    for (const s of [...selected]) if (!reg.assets.some((a) => a.id === s)) selected.delete(s);
  }

  function shell() {
    setCrumbs([{ label: t('Asset registers'), href: '#/assets' }, { label: reg.name }]);
    mount(view, html`
      <div class="page-head">
        <div><h1>${reg.name}</h1><p>${reg.description || html`<span class="muted">${t('No description')}</span>`}</p>
          <div style="margin-top:6px"><span class="tag blue">${t('Asset register')}</span><span class="tag">${t('Your role: {role}', { role: roleLabel(role) })}</span>${reg.owner ? html`<span class="tag">${t('Owner: {name}', { name: reg.owner })}</span>` : ''}</div></div>
        <div class="actions">
          ${can(role, 'editor') ? html`<button class="btn" id="import">${t('Import…')}</button>` : ''}
          ${state.me.isAdmin ? html`<button class="btn" id="connect">🔗 ${t('Connect a platform')}</button>` : ''}
          <button class="btn" id="export">${t('Export…')}</button>
          ${can(role, 'contributor') ? html`<button class="btn primary" id="add">${t('+ Add asset')}</button>` : ''}
        </div>
      </div>
      <nav class="tabs">${TABS.filter(([k]) => k !== 'settings' || can(role, 'editor')).map(([k, l]) => html`<a href="#/assets/${reg.id}?view=${k}" class="${k === tab ? 'active' : ''}" data-tab="${k}">${t(l)}${k === 'assets' ? html`<span class="badge">${reg.assets.length}</span>` : k === 'people' ? html`<span class="badge">${reg.members.length}</span>` : ''}</a>`)}</nav>
      <div id="tab"></div>`);
    $('#add')?.addEventListener('click', () => editAsset(null));
    $('#import')?.addEventListener('click', importWizard);
    $('#export')?.addEventListener('click', exportMenu);
    $('#connect')?.addEventListener('click', connect);
    renderTab();
  }

  async function renderTab() {
    const outer = $('#tab');
    if (!outer) return;
    // A fresh container each time, so event handlers of the previous view do not pile up.
    const host = document.createElement('div');
    outer.replaceChildren(host);
    $$('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    const fn = { assets, analysis, map, discussion, people: (h) => renderPeople(h, reg, role), activity: (h) => renderActivity(h, reg), settings }[tab];
    await fn(host);
  }

  // ----- platforms that fill the register -----
  async function connect() {
    const kind = await modal({
      title: t('Connect a platform'),
      wide: true,
      body: html`<p>${t('Choose the platform that holds your assets. You test the connection and see a sample before anything is saved.')}</p><input type="search" id="cp-q" aria-label="${t('Search a platform…')}" placeholder="${t('Search a platform…')}"><div id="cp" style="margin-top:12px">${gallery(CONNECTORS, CONNECTOR_GROUPS)}</div>`,
      onMount: (root, close) => {
        bindGallerySearch($('#cp-q', root), $('#cp', root));
        on(root, 'click', '[data-kind]', (e, b) => close(b.dataset.kind));
      },
      actions: [{ label: t('Cancel'), value: () => null }],
    });
    if (kind && (await connectDialog({ kind, registerId: reg.id }))) renderTab();
  }

  // ----- assets -----
  async function assets(host) {
    const c = reg.config;
    mount(host, html`<div id="src"></div>
      ${reg.linked.length ? '' : html`<div class="card notice small">${raw(t('To analyze risks from these assets, link a risk register to this asset register: in the risk register, open {settings}, or create a new risk register from the {analysis} tab.', { settings: html`<b>${t('Settings')}</b>`, analysis: html`<b>${t('Risk analysis')}</b>` }))}</div>`}
      <div class="toolbar">
        <input type="search" id="q" aria-label="${t('Search assets…')}" placeholder="${t('Search assets…')}" value="${filter.q}">
        <select id="f-type" aria-label="${t('All types')}"><option value="">${t('All types')}</option>${c.types.map((x) => html`<option value="${x.id}" ${filter.type === x.id ? 'selected' : ''}>${x.label}</option>`)}</select>
        <select id="f-cat" aria-label="${t('Primary and supporting')}"><option value="">${t('Primary and supporting')}</option>${Object.entries(ASSET_CATEGORIES).map(([k, l]) => html`<option value="${k}" ${filter.category === k ? 'selected' : ''}>${t(l)}</option>`)}</select>
        <select id="f-status" aria-label="${t('All statuses')}"><option value="">${t('All statuses')}</option>${Object.entries(ASSET_STATUSES).map(([k, l]) => html`<option value="${k}" ${filter.status === k ? 'selected' : ''}>${t(l)}</option>`)}</select>
        <select id="f-cov" aria-label="${t('With or without risks')}"><option value="">${t('With or without risks')}</option><option value="none" ${filter.coverage === 'none' ? 'selected' : ''}>${t('No risk assessed yet')}</option><option value="some" ${filter.coverage === 'some' ? 'selected' : ''}>${t('With risks')}</option></select>
        <select id="f-src" aria-label="${t('Any origin')}" hidden></select>
        <span style="flex:1"></span>
        <span class="small muted" id="sel-n"></span>
        ${can(role, 'editor') ? html`<button class="btn danger hidden" id="del-sel">${t('Delete selected')}</button>` : ''}
        <button class="btn primary" id="assess" title="${t('Create draft risks for the selected assets in a linked risk register')}">${t('Assess risks…')}</button>
      </div>
      <div class="table-wrap"><table class="data"><thead><tr>
        <th style="width:28px"><input type="checkbox" id="all" aria-label="${t('Select all')}"></th>
        ${[['ref', t('Ref')], ['name', t('Asset')], ['type', t('Type')], ['owner', t('Owner')], ...c.criteria.map((x) => [`v:${x.id}`, x.label]), ['crit', t('Criticality')], ['risks', t('Risks')]].map(([k, l]) => html`<th class="sortable" data-sort="${k}">${l}${filter.sort === k ? (filter.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`)}
      </tr></thead><tbody id="rows"></tbody></table></div><div id="pg"></div>
      <p class="help">${t('Criticality is the highest value over the criteria. A value in italics is inherited from an asset that relies on this one.')}</p>`);
    const draw = () => {
      const q = filter.q.toLowerCase();
      let rows = reg.assets.filter((a) => {
        if (q && !`${a.ref} ${a.name} ${a.description} ${a.owner} ${a.tags} ${a.location} ${typeLabel(c, a.type)} ${Object.values(a.data ?? {}).join(' ')}`.toLowerCase().includes(q)) return false;
        if (filter.type && a.type !== filter.type) return false;
        if (filter.category && a.category !== filter.category) return false;
        if (filter.status && a.status !== filter.status) return false;
        if (filter.source === 'missing' ? !a.source_missing : filter.source === 'manual' ? a.source_id : filter.source && a.source_id !== filter.source) return false;
        if (filter.coverage === 'none' && a.risks.length) return false;
        if (filter.coverage === 'some' && !a.risks.length) return false;
        return true;
      });
      const key = (a) => {
        const s = filter.sort;
        if (s.startsWith('v:')) return a.effective[s.slice(2)] ?? 0;
        return { ref: a.ref, name: a.name.toLowerCase(), type: typeLabel(c, a.type), owner: a.owner ?? '', crit: a.effective_criticality, risks: a.risks.length }[s];
      };
      rows = pager.slice(rows.sort((x, y) => (key(x) > key(y) ? 1 : key(x) < key(y) ? -1 : 0) * filter.dir));
      mount($('#pg', host), pager.bar('bottom'));
      mount($('#rows', host), rows.length
        ? rows.map((a) => html`<tr class="row-link ${a.status === 'retired' ? 'muted' : ''}" data-id="${a.id}">
            <td><input type="checkbox" data-sel="${a.id}" ${selected.has(a.id) ? 'checked' : ''} aria-label="${t('Select')}"></td>
            <td class="nowrap"><b>${a.ref}</b></td>
            <td>${a.name}${a.status !== 'active' ? html` <span class="tag">${t(ASSET_STATUSES[a.status])}</span>` : ''}${a.source_missing ? html` <span class="tag amber" title="${t('The last synchronization no longer found it on the platform. Check it, then retire or delete it.')}">${t('No longer on the platform')}</span>` : ''}<div class="small muted">${t(ASSET_CATEGORIES[a.category])}${a.supported_by.length ? ` · ${t('relies on {n}', { n: a.supported_by.length })}` : ''}</div></td>
            <td class="small">${typeLabel(c, a.type)}</td>
            <td class="small">${a.owner || html`<span class="muted">—</span>`}</td>
            ${c.criteria.map((x) => {
              const own = a.valuation[x.id] ?? 0;
              const eff = a.effective[x.id] ?? 0;
              return html`<td>${eff > own ? html`<i>${valuePill(eff, c, t('Inherited from {assets}', { assets: (a.inherited[x.id] ?? []).map((i) => byId().get(i)?.name).filter(Boolean).join(', ') }))}</i>` : valuePill(own, c)}</td>`;
            })}
            <td>${valuePill(a.effective_criticality, c)}</td>
            <td>${a.risks.length ? html`<span class="tag ${a.risks.some((r) => r.aboveAppetite) ? 'red' : 'blue'}">${a.risks.length}</span>` : html`<span class="tag amber" title="${t('No risk assessed yet')}">0</span>`}</td></tr>`)
        : html`<tr><td colspan="${7 + c.criteria.length}" class="empty">${reg.assets.length ? t('No assets match these filters.') : t('No assets yet. Add the first one, or import your inventory.')}</td></tr>`);
      syncSel();
    };
    const syncSel = () => {
      $('#sel-n', host).textContent = selected.size ? t.n(selected.size, '{n} selected', '{n} selected') : '';
      $('#del-sel', host)?.classList.toggle('hidden', !selected.size);
      const boxes = $$('input[data-sel]', host);
      $('#all', host).checked = boxes.length > 0 && boxes.every((b) => b.checked);
    };
    redraw = draw;
    pager.bind(host);
    draw();
    const refilter = () => {
      pager.reset();
      draw();
    };
    $('#q', host).addEventListener('input', (e) => ((filter.q = e.target.value), refilter()));
    for (const [sel, k] of [['#f-type', 'type'], ['#f-cat', 'category'], ['#f-status', 'status'], ['#f-cov', 'coverage'], ['#f-src', 'source']]) $(sel, host).addEventListener('change', (e) => ((filter[k] = e.target.value), refilter()));
    // Where the assets come from: the state of each platform, and a filter by origin.
    const origins = () => {
      const list = strip.sources();
      const sel = $('#f-src', host);
      sel.hidden = !list.length;
      if (!list.length) return;
      mount(sel, html`<option value="">${t('Any origin')}</option>${list.map((s) => html`<option value="${s.id}">${s.name}</option>`)}<option value="manual">${t('Entered or imported here')}</option><option value="missing">${t('No longer on the platform')}</option>`);
      sel.value = filter.source;
    };
    strip = null;
    const made = await sourceStrip($('#src', host), reg, {
      canSync: can(role, 'editor'),
      onFilter: (f) => {
        filter.source = f;
        origins();
        refilter();
      },
      onDone: async () => {
        await reload();
        if (!host.isConnected) return;
        origins();
        draw();
        const n = $('.tabs .badge');
        if (n) n.textContent = reg.assets.length;
      },
    });
    if (!host.isConnected) return;
    strip = made;
    origins();
    on(host, 'click', 'th[data-sort]', (e, th) => {
      filter.dir = filter.sort === th.dataset.sort ? -filter.dir : 1;
      filter.sort = th.dataset.sort;
      renderTab();
    });
    on(host, 'change', 'input[data-sel]', (e, cb) => {
      cb.checked ? selected.add(cb.dataset.sel) : selected.delete(cb.dataset.sel);
      syncSel();
    });
    $('#all', host).addEventListener('change', (e) => {
      for (const cb of $$('input[data-sel]', host)) {
        cb.checked = e.target.checked;
        e.target.checked ? selected.add(cb.dataset.sel) : selected.delete(cb.dataset.sel);
      }
      syncSel();
    });
    on(host, 'click', 'tr[data-id]', (e, tr) => {
      if (e.target.closest('input')) return;
      go(`#/assets/${reg.id}/a/${tr.dataset.id}`);
    });
    $('#assess', host).addEventListener('click', () => assessWizard([...selected]));
    $('#del-sel', host)?.addEventListener('click', async () => {
      if (!(await confirmBox(t.n(selected.size, 'Delete {n} asset? Links from risks to it are removed; the risks stay.', 'Delete {n} assets? Links from risks to them are removed; the risks stay.'), { okLabel: t('Delete'), danger: true }))) return;
      for (const a of [...selected]) await api.del(`/api/assets/${a}`);
      toast(t('Deleted'));
      selected.clear();
      await reload();
      shell();
    });
  }

  // ----- asset editor -----
  async function editAsset(asset) {
    const c = reg.config;
    const a = asset ?? { name: '', type: '', category: 'primary', status: 'active', valuation: {}, data: {}, supported_by: [] };
    const others = reg.assets.filter((x) => x.id !== a.id);
    const users = (await api.get('/api/directory')).users;
    const r = await modal({
      title: asset ? t('Edit {ref}', { ref: asset.ref }) : t('New asset'),
      wide: true,
      body: html`<form id="ae" autocomplete="off"><div class="ae-err"></div>
        <div class="grid3">
          <label class="field" style="grid-column:span 2"><span>${t('Name')} <span class="req">*</span></span><input type="text" name="name" required value="${a.name}" placeholder="${t('e.g. Customer database')}"></label>
          <label class="field"><span>${t('Reference')}</span><input type="text" name="ref" value="${a.ref ?? ''}" placeholder="${t('Automatic')}"></label>
        </div>
        <div class="grid3">
          <label class="field"><span>${t('Type')}</span><select name="type"><option value="">—</option>${c.types.map((x) => html`<option value="${x.id}" data-cat="${x.category}" ${x.id === a.type ? 'selected' : ''}>${x.label}</option>`)}</select></label>
          <label class="field"><span>${t('Primary or supporting')}</span><select name="category">${Object.entries(ASSET_CATEGORIES).map(([k, l]) => html`<option value="${k}" ${k === a.category ? 'selected' : ''}>${t(l)}</option>`)}</select></label>
          <label class="field"><span>${t('Status')}</span><select name="status">${Object.entries(ASSET_STATUSES).map(([k, l]) => html`<option value="${k}" ${k === a.status ? 'selected' : ''}>${t(l)}</option>`)}</select></label>
        </div>
        <label class="field"><span>${t('Description')}</span><textarea name="description" rows="2">${a.description ?? ''}</textarea></label>
        <div class="grid3">
          <label class="field"><span>${t('Owner')}</span><select name="owner_id"><option value="">${a.owner && !a.owner_id ? a.owner : '—'}</option>${users.map((u) => html`<option value="${u.id}" ${u.id === a.owner_id ? 'selected' : ''}>${u.display_name}</option>`)}</select></label>
          <label class="field"><span>${t('Custodian')}</span><input type="text" name="custodian" value="${a.custodian ?? ''}"></label>
          <label class="field"><span>${t('Location')}</span><input type="text" name="location" value="${a.location ?? ''}"></label>
        </div>
        <div class="grid3">
          <label class="field"><span>${t('Classification')}</span><input type="text" name="classification" list="ae-cls" value="${a.classification ?? ''}"><datalist id="ae-cls">${c.classifications.map((x) => html`<option value="${x}">`)}</datalist></label>
          <label class="field" style="grid-column:span 2"><span>${t('Tags')}</span><input type="text" name="tags" value="${a.tags ?? ''}" placeholder="${t('Comma-separated')}"></label>
        </div>
        ${techFields(a)}
        <h3 style="margin-top:6px">${t('Value')}</h3>
        <p class="help" style="margin-top:-4px">${t('How serious would it be if this asset lost each property? Value primary assets; supporting assets inherit the value of what relies on them.')}</p>
        ${c.criteria.map((x) => html`<div class="dim-row"><span class="small">${x.label}</span><select name="v.${x.id}" aria-label="${x.label}"><option value="">—</option>${c.scale.map((l) => html`<option value="${l.value}" ${Number(a.valuation?.[x.id]) === l.value ? 'selected' : ''}>${l.value} · ${l.label}</option>`)}</select>${asset && (a.effective?.[x.id] ?? 0) > (a.valuation?.[x.id] ?? 0) ? html`<span class="small muted">${t('inherited: {value}', { value: c.scale[a.effective[x.id] - 1]?.label })}</span>` : ''}</div>`)}
        <h3 style="margin-top:12px">${t('Relies on')}</h3>
        <p class="help" style="margin-top:-4px">${t('The supporting assets this asset needs: the application behind a process, the server behind an application…')}</p>
        ${others.length ? html`<input type="search" id="dep-q" aria-label="${t('Filter…')}" placeholder="${t('Filter…')}" style="margin-bottom:6px"><div class="dep-list" style="max-height:200px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:6px 10px">${others.map((o) => html`<label class="check small" data-name="${`${o.ref} ${o.name}`.toLowerCase()}"><input type="checkbox" name="dep" value="${o.id}" ${a.supported_by?.includes(o.id) ? 'checked' : ''}> <span><b>${o.ref}</b> ${o.name} <span class="muted">· ${typeLabel(c, o.type)}</span></span></label>`)}</div>` : html`<p class="muted small">${t('Add other assets first.')}</p>`}
        ${c.fields.length ? html`<h3 style="margin-top:12px">${t('More information')}</h3><div class="grid2">${c.fields.map((f) => html`<label class="field"><span>${f.label}</span><input type="text" name="d.${f.id}" value="${a.data?.[f.id] ?? ''}"></label>`)}</div>` : ''}
      </form>`,
      actions: [
        ...(asset && can(role, 'editor') ? [{ label: t('Delete'), kind: 'danger', value: () => 'delete' }] : []),
        { label: t('Cancel'), value: () => null },
        {
          label: asset ? t('Save') : t('Add asset'),
          kind: 'primary',
          value: async (root) => {
            const f = $('#ae', root);
            if (!f.reportValidity()) return false;
            const body = { valuation: {}, data: {}, supported_by: $$('input[name=dep]:checked', root).map((x) => x.value), version: asset?.version };
            for (const el of f.elements) {
              if (!el.name || el.name === 'dep') continue;
              if (el.name.startsWith('v.')) body.valuation[el.name.slice(2)] = Number(el.value) || 0;
              else if (el.name.startsWith('d.')) body.data[el.name.slice(2)] = el.value;
              else if (el.name.startsWith('t.')) (body.tech ??= {})[el.name.slice(2)] = el.value;
              else body[el.name] = el.value;
            }
            try {
              return asset ? await api.put(`/api/assets/${asset.id}`, body) : await api.post(`/api/asset-registers/${reg.id}/assets`, body);
            } catch (e) {
              mount($('.ae-err', root), html`<div class="err-list">${e.status === 409 ? t('{message} Close and open the asset again to see the latest version.', { message: e.message }) : e.message}</div>`);
              return false;
            }
          },
        },
      ],
      onMount(root) {
        bindTech(root);
        // A type implies the category, unless the person chose one.
        $('select[name=type]', root).addEventListener('change', (e) => {
          const cat = e.target.selectedOptions[0]?.dataset.cat;
          if (cat) $('select[name=category]', root).value = cat;
        });
        $('#dep-q', root)?.addEventListener('input', (e) => {
          const q = e.target.value.toLowerCase();
          for (const l of $$('.dep-list label', root)) l.classList.toggle('hidden', !l.dataset.name.includes(q));
        });
      },
    });
    if (r === 'delete') return deleteAsset(asset);
    if (!r) return null;
    toast(asset ? t('Saved') : t('{ref} added', { ref: r.ref }));
    await reload();
    return r;
  }

  async function deleteAsset(asset) {
    if (!(await confirmBox(t('Delete {ref} {name}? Links from risks to it are removed; the risks stay.', { ref: asset.ref, name: asset.name }), { okLabel: t('Delete'), danger: true }))) return null;
    await api.del(`/api/assets/${asset.id}`);
    toast(t('Deleted'));
    await reload();
    return 'deleted';
  }

  // ----- import -----
  async function importWizard() {
    const pick = await modal({
      title: t('Import assets'),
      wide: true,
      body: html`<p>${t('Choose a CSV file, an Excel workbook (.xlsx, first sheet) or a CYPHER-Risk JSON export. The first row must hold the column names. Nothing is saved until you confirm.')}</p>
        <label class="field"><span>${t('File')}</span><input type="file" id="imp-file" accept=".csv,.txt,.tsv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
        <p class="help">${raw(t('Not sure how to lay it out? {template} with the expected columns.', { template: html`<a href="/api/asset-registers/${reg.id}/export?format=template&lang=${getLang()}">${t('Download a template')}</a>` }))}</p>
        <div class="imp-err"></div>`,
      actions: [
        { label: t('Cancel'), value: () => null },
        {
          label: t('Next'),
          kind: 'primary',
          value: async (root) => {
            const file = $('#imp-file', root).files[0];
            const err = (m) => (mount($('.imp-err', root), html`<div class="err-list">${m}</div>`), false);
            if (!file) return err(t('Choose a file.'));
            if (file.size > MAX_FILE) return err(t('This file is larger than 20 MB.'));
            const content = await toBase64(file);
            try {
              const preview = await api.post(`/api/asset-registers/${reg.id}/import/preview`, { name: file.name, content });
              return { file: { name: file.name, content }, preview };
            } catch (e) {
              return err(e.message);
            }
          },
        },
      ],
    });
    if (!pick) return;
    const { file, preview } = pick;
    const c = reg.config;
    const targets = [
      ...IMPORT_TARGETS.map((x) => [x.id, t(x.label)]),
      ...c.criteria.map((x) => [`value:${x.id}`, t('Value: {criterion}', { criterion: x.label })]),
      ...c.fields.map((x) => [`field:${x.id}`, t('More information: {field}', { field: x.label })]),
      ['custom', t('New "more information" field')],
      ['ignore', t('Do not import')],
    ];
    const result = await modal({
      title: t('Match the columns'),
      wide: true,
      body: html`<p>${t.n(preview.total, '{n} row found in {file}. Tell CYPHER-Risk what each column holds; suggestions are pre-selected.', '{n} rows found in {file}. Tell CYPHER-Risk what each column holds; suggestions are pre-selected.', { file: file.name })}</p>
        <div class="table-wrap" style="max-height:340px"><table class="data"><thead><tr><th>${t('Column in the file')}</th><th>${t('Imported as')}</th><th>${t('First values')}</th></tr></thead><tbody>
          ${preview.headers.map((h, i) => html`<tr><td><b>${h}</b></td><td><select data-col="${i}">${targets.map(([v, l]) => html`<option value="${v}" ${preview.mapping[h] === v ? 'selected' : ''}>${l}</option>`)}</select></td><td class="small muted">${preview.rows.slice(0, 3).map((r) => r[h]).filter(Boolean).join(' · ').slice(0, 120)}</td></tr>`)}
        </tbody></table></div>
        <fieldset class="field" style="border:0;padding:0;margin-top:10px"><span>${t('Assets already in the register')}</span>
          <label class="check"><input type="radio" name="mode" value="upsert" checked> <div>${t('Update them when the reference or the name matches, and add the others')}</div></label>
          <label class="check"><input type="radio" name="mode" value="add"> <div>${t('Add every row as a new asset')}</div></label>
        </fieldset>
        <p class="help">${t('Types and values are matched by name (e.g. "Application", "High", "3"). Unknown types are added to the register settings. "Relies on" can list references or names separated by ; or ,')}</p>
        <div class="imp-err"></div>`,
      actions: [
        { label: t('Cancel'), value: () => null },
        {
          label: t('Import'),
          kind: 'primary',
          value: async (root) => {
            const mapping = {};
            for (const s of $$('select[data-col]', root)) mapping[preview.headers[Number(s.dataset.col)]] = s.value;
            const used = Object.values(mapping).filter((v) => !['ignore', 'custom'].includes(v));
            const dup = used.find((v, i) => used.indexOf(v) !== i);
            if (dup) return mount($('.imp-err', root), html`<div class="err-list">${t('Two columns are imported as "{target}". Choose one.', { target: targets.find(([v]) => v === dup)?.[1] })}</div>`), false;
            try {
              return await api.post(`/api/asset-registers/${reg.id}/import`, { ...file, mapping, mode: $('input[name=mode]:checked', root).value });
            } catch (e) {
              return mount($('.imp-err', root), html`<div class="err-list">${e.message}</div>`), false;
            }
          },
        },
      ],
    });
    if (!result) return;
    await reload();
    shell();
    await modal({
      title: t('Import finished'),
      body: html`<ul>
        <li>${t.n(result.added, '{n} asset added', '{n} assets added')}</li>
        <li>${t.n(result.updated, '{n} asset updated', '{n} assets updated')}</li>
        ${result.skipped ? html`<li>${t.n(result.skipped, '{n} row skipped', '{n} rows skipped')}</li>` : ''}
        ${result.newTypes.length ? html`<li>${t('New asset types: {types}', { types: result.newTypes.join(', ') })}</li>` : ''}
        ${result.newFields.length ? html`<li>${t('New fields: {fields}', { fields: result.newFields.join(', ') })}</li>` : ''}
      </ul>
      ${result.problems.length ? html`<h3>${t('To check')}</h3><div style="max-height:220px;overflow:auto"><ul class="small">${result.problems.slice(0, 200).map((p) => html`<li>${t('Row {row}: {message}', { row: p.row, message: p.message })}</li>`)}</ul></div>` : ''}`,
      actions: [{ label: t('Close'), kind: 'primary', value: () => true }],
    });
  }

  async function exportMenu() {
    const fmt = await modal({
      title: t('Export the asset register'),
      body: html`<p>${t('CSV opens in Excel and other spreadsheets, and can be imported back. JSON keeps everything, for backups and other tools.')}</p>`,
      actions: [
        { label: t('Cancel'), value: () => null },
        { label: t('JSON'), value: () => 'json' },
        { label: t('CSV (spreadsheet)'), kind: 'primary', value: () => 'csv' },
      ],
    });
    if (fmt) download(`/api/asset-registers/${reg.id}/export?format=${fmt}&lang=${getLang()}`);
  }

  // ----- assess risks from assets -----
  async function assessWizard(assetIds) {
    if (!assetIds.length) return void toast(t('Select the assets to assess first, with the boxes in the first column.'), 'error');
    let target = reg.linked.find((r) => can(r.myRole, 'contributor'));
    if (!target) {
      const created = await linkNewRiskRegister();
      if (!created) return false;
      target = created;
    }
    const chosen = reg.assets.filter((a) => assetIds.includes(a.id));
    const suggested = new Set(suggestedThreats(chosen.map((a) => a.type)).map((x) => x.id));
    const writable = reg.linked.filter((r) => can(r.myRole, 'contributor'));
    const res = await modal({
      title: t('Assess risks on {n} assets', { n: chosen.length }),
      wide: true,
      body: html`<form id="aw">
        <p class="muted small">${chosen.slice(0, 12).map((a) => `${a.ref} ${a.name}`).join(' · ')}${chosen.length > 12 ? ' …' : ''}</p>
        <label class="field"><span>${t('Risk register')}</span><select name="register">${writable.map((r) => html`<option value="${r.id}" ${r.id === target.id ? 'selected' : ''}>${r.name} — ${r.methodology_name ?? ''}</option>`)}</select></label>
        <div class="field"><span>${t('Threats')}</span>
          <div class="help" style="margin:0 0 6px">${t('The threats usually relevant to these asset types are pre-selected.')}</div>
          <div class="grid2" style="gap:2px 16px">${[...THREATS].sort((x, y) => suggested.has(y.id) - suggested.has(x.id)).map((th) => html`<label class="check small"><input type="checkbox" name="th" value="${th.id}" ${suggested.has(th.id) ? 'checked' : ''}> ${t(th.label)}</label>`)}</div>
        </div>
        <label class="field"><span>${t('Other threats (one per line)')}</span><textarea name="custom" rows="2"></textarea></label>
        <fieldset class="field" style="border:0;padding:0"><span>${t('Create')}</span>
          <label class="check"><input type="radio" name="mode" value="pair" checked> <div>${t('One risk per asset and threat')}<div class="small muted">${t('The detailed asset-based approach (ISO/IEC 27005, MEHARI).')}</div>
            <label class="check small" style="margin-top:4px"><input type="checkbox" name="relevant" checked> ${t('Only with the threats that fit each asset’s type')}</label></div></label>
          <label class="check"><input type="radio" name="mode" value="threat"> <div>${t('One risk per threat, covering all selected assets')}<div class="small muted">${t('Lighter, for a group of similar assets.')}</div></div></label>
        </fieldset>
        <label class="check"><input type="checkbox" name="prefill" checked> <div>${t('Pre-fill the inherent impact from the assets’ values')}<div class="small muted">${t('You still rate the likelihood, and can change the impact.')}</div></div></label>
        <div class="count small muted" style="margin-top:8px"></div>
        <div class="aw-err"></div>
      </form>`,
      actions: [
        { label: t('Cancel'), value: () => null },
        {
          label: t('Create draft risks'),
          kind: 'primary',
          value: async (root) => {
            const d = { relevant_only: $('input[name=relevant]', root).checked, threats: $$('input[name=th]:checked', root).map((x) => x.value), custom_threats: $('textarea[name=custom]', root).value.split('\n').map((x) => x.trim()).filter(Boolean), mode: $('input[name=mode]:checked', root).value, prefill: $('input[name=prefill]', root).checked, asset_ids: assetIds };
            const regId = $('select[name=register]', root).value;
            try {
              return { regId, ...(await api.post(`/api/registers/${regId}/assess-assets`, d)) };
            } catch (e) {
              return mount($('.aw-err', root), html`<div class="err-list">${e.message}</div>`), false;
            }
          },
        },
      ],
      onMount(root) {
        const catalogTypes = new Set(THREATS.flatMap((x) => x.types));
        const count = () => {
          const ths = $$('input[name=th]:checked', root).map((x) => THREATS.find((th) => th.id === x.value));
          const custom = $('textarea[name=custom]', root).value.split('\n').filter((x) => x.trim()).length;
          const pair = $('input[name=mode]:checked', root).value === 'pair';
          const relevant = $('input[name=relevant]', root).checked;
          $('input[name=relevant]', root).disabled = !pair;
          const total = pair ? chosen.reduce((n, a) => n + custom + ths.filter((th) => !relevant || !catalogTypes.has(a.type) || th.types.includes(a.type)).length, 0) : ths.length + custom;
          $('.count', root).textContent = t.n(total, 'Up to {n} draft risk will be created. Pairs already assessed are skipped.', 'Up to {n} draft risks will be created. Pairs already assessed are skipped.');
        };
        root.addEventListener('input', count);
        root.addEventListener('change', count);
        count();
      },
    });
    if (!res) return false;
    toast(t.n(res.created, '{n} draft risk created', '{n} draft risks created') + (res.skipped ? ` · ${t.n(res.skipped, '{n} was already there', '{n} were already there')}` : ''));
    selected.clear();
    go(`#/registers/${res.regId}?view=risks`);
    return true;
  }

  // A new risk register working from this asset register.
  async function linkNewRiskRegister() {
    if (!state.me.canCreateRegisters) {
      toast(t('No risk register works from this asset register yet. Ask a risk manager to link one (risk register → Settings).'), 'error');
      return null;
    }
    const lib = await api.get('/api/methodologies');
    const assetBased = ['iso-27005', 'ebios-rm', 'mehari', 'octave-allegro', 'octave-s', 'nist-800-30', 'fair', 'monarc', 'stride-pasta', 'cnil-pia', 'nist-ai-rmf'];
    const r = await modal({
      title: t('Create a risk register for these assets'),
      body: html`<form id="lr"><p class="muted">${t('Risks are kept in a risk register, which follows one methodology. This one will work from "{name}".', { name: reg.name })}</p>
        <label class="field"><span>${t('Name')} <span class="req">*</span></span><input type="text" name="name" required value="${t('Risks — {name}', { name: reg.name })}"></label>
        <label class="field"><span>${t('Methodology')}</span><select name="methodologyId">${[...lib].sort((x, y) => assetBased.includes(y.id) - assetBased.includes(x.id)).map((m) => html`<option value="${m.id}" ${m.id === 'iso-27005' ? 'selected' : ''}>${m.name}${assetBased.includes(m.id) ? ` · ${t('asset-based')}` : ''}</option>`)}</select></label>
        <div class="lr-err"></div></form>`,
      actions: [
        { label: t('Cancel'), value: () => null },
        {
          label: t('Create register'),
          kind: 'primary',
          value: async (root) => {
            const f = $('#lr', root);
            if (!f.reportValidity()) return false;
            try {
              return await api.post('/api/registers', { ...formData(f), assetRegisterId: reg.id });
            } catch (e) {
              return mount($('.lr-err', root), html`<div class="err-list">${e.message}</div>`), false;
            }
          },
        },
      ],
    });
    if (!r) return null;
    await reload();
    return reg.linked.find((x) => x.id === r.id) ?? { ...r, myRole: 'owner' };
  }

  // ----- analysis -----
  function analysis(host) {
    const c = reg.config;
    const active = reg.assets.filter((a) => a.status !== 'retired');
    const covered = active.filter((a) => a.risks.length);
    const critical = active.filter((a) => a.effective_criticality >= c.scale.length - 1 && c.scale.length > 1);
    const gaps = active.filter((a) => !a.risks.length).sort((x, y) => y.effective_criticality - x.effective_criticality);
    const exposed = active.filter((a) => a.risks.some((r) => r.aboveAppetite)).sort((x, y) => y.risks.filter((r) => r.aboveAppetite).length - x.risks.filter((r) => r.aboveAppetite).length);
    const noValue = active.filter((a) => !a.effective_criticality);
    const pct = active.length ? Math.round((100 * covered.length) / active.length) : 0;
    // Grid: criticality (rows) × worst current level among the asset's risks (columns).
    const levels = [...new Set(reg.assets.flatMap((a) => a.risks.map((r) => r.band?.label)).filter(Boolean))];
    mount(host, html`
      <div class="kpis">
        <div class="kpi"><div class="v">${active.length}</div><div class="l">${t('Assets in use or planned')}</div></div>
        <div class="kpi"><div class="v">${pct}%</div><div class="l">${t('Assessed for risk')}</div></div>
        <div class="kpi ${critical.filter((a) => !a.risks.length).length ? 'alert' : ''}"><div class="v">${critical.filter((a) => !a.risks.length).length}</div><div class="l">${t('Critical assets without a risk')}</div></div>
        <div class="kpi ${exposed.length ? 'alert' : ''}"><div class="v">${exposed.length}</div><div class="l">${t('Assets with a risk above appetite')}</div></div>
        <div class="kpi"><div class="v">${noValue.length}</div><div class="l">${t('Assets not valued')}</div></div>
      </div>
      <div class="grid2" style="align-items:start">
        <div class="card"><h2>${t('Coverage gaps')}</h2><p class="muted small">${t('Assets no risk has been assessed for, most critical first.')}</p>
          ${gaps.length ? html`<table class="data"><tbody>${gaps.slice(0, 12).map((a) => html`<tr class="row-link" data-href="#/assets/${reg.id}/a/${a.id}"><td class="nowrap"><b>${a.ref}</b></td><td>${a.name}<div class="small muted">${typeLabel(c, a.type)}</div></td><td class="right">${valuePill(a.effective_criticality, c)}</td></tr>`)}</tbody></table>
            ${can(role, 'contributor') ? html`<button class="btn" id="assess-gaps" style="margin-top:8px">${t.n(Math.min(gaps.length, 50), 'Assess this asset', 'Assess the {n} most critical')}</button>` : ''}` : html`<p class="muted">${active.length ? t('Every asset has at least one risk.') : t('No assets yet.')}</p>`}
        </div>
        <div class="card"><h2>${t('Most exposed assets')}</h2><p class="muted small">${t('Assets with risks above the risk appetite of their register.')}</p>
          ${exposed.length ? html`<table class="data"><tbody>${exposed.slice(0, 12).map((a) => html`<tr class="row-link" data-href="#/assets/${reg.id}/a/${a.id}"><td class="nowrap"><b>${a.ref}</b></td><td>${a.name}</td><td class="right"><span class="tag red">${t.n(a.risks.filter((r) => r.aboveAppetite).length, '{n} above appetite', '{n} above appetite')}</span></td></tr>`)}</tbody></table>` : html`<p class="muted">${t('No asset has a risk above appetite.')}</p>`}
        </div>
      </div>
      <div class="card"><h2>${t('Criticality and risk level')}</h2><p class="muted small">${t('Number of assets by criticality and by the highest current level of their risks.')}</p>
        <div class="table-wrap"><table class="data"><thead><tr><th>${t('Criticality')}</th>${levels.map((l) => html`<th class="center">${l}</th>`)}<th class="center">${t('No risk')}</th></tr></thead><tbody>
          ${[...c.scale].reverse().map((s) => {
            const row = active.filter((a) => a.effective_criticality === s.value);
            const worst = (a) => [...a.risks].sort((x, y) => (y.normalized ?? -1) - (x.normalized ?? -1))[0]?.band?.label;
            return html`<tr><td>${valuePill(s.value, c)}</td>${levels.map((l) => html`<td class="center">${row.filter((a) => worst(a) === l).length || ''}</td>`)}<td class="center ${s.value >= c.scale.length - 1 && row.filter((a) => !a.risks.length).length ? 'tag red' : ''}">${row.filter((a) => !a.risks.length).length || ''}</td></tr>`;
          })}
        </tbody></table></div>
      </div>
      <div class="card"><h2>${t('Risk registers working from these assets')}</h2>
        ${reg.linked.length ? html`<ul>${reg.linked.map((r) => html`<li>${r.myRole ? html`<a href="#/registers/${r.id}">${r.name}</a>` : r.name} <span class="muted small">· ${r.methodology_name ?? ''}</span></li>`)}</ul>` : html`<p class="muted">${t('None yet.')}</p>`}
        ${state.me.canCreateRegisters ? html`<button class="btn" id="new-linked">${t('+ New risk register for these assets')}</button>` : ''}
      </div>`);
    on(host, 'click', 'tr[data-href]', (e, tr) => go(tr.dataset.href));
    $('#assess-gaps', host)?.addEventListener('click', () => assessWizard(gaps.slice(0, 50).map((a) => a.id)));
    $('#new-linked', host)?.addEventListener('click', async () => {
      if (await linkNewRiskRegister()) shell();
    });
  }

  // ----- mind map: types → assets → risks -----
  function assetMap() {
    const c = reg.config;
    const status = (a) => (a.risks.some((r) => r.aboveAppetite) ? 'alert' : !a.risks.length ? (a.effective_criticality >= c.scale.length - 1 ? 'warn' : 'todo') : 'done');
    const groups = (cat) =>
      c.types
        .map((ty) => ({ ty, list: reg.assets.filter((a) => a.category === cat && a.type === ty.id) }))
        .concat([{ ty: { id: '', label: t('Other') }, list: reg.assets.filter((a) => a.category === cat && !c.types.some((x) => x.id === a.type)) }])
        .filter((g) => g.list.length)
        .map((g) => ({
          id: `t-${cat}-${g.ty.id}`,
          label: g.ty.label,
          note: t.n(g.list.length, '{n} asset', '{n} assets'),
          children: g.list.map((a) => ({
            id: `a-${a.id}`,
            label: `${a.ref} ${a.name}`,
            note: [a.effective_criticality ? c.scale[a.effective_criticality - 1]?.label : '', t.n(a.risks.length, '{n} risk', '{n} risks')].filter(Boolean).join(' · '),
            href: `#/assets/${reg.id}/a/${a.id}`,
            status: status(a),
            collapsed: a.risks.length > 4,
            children: a.risks.map((r) => ({ id: `r-${a.id}-${r.id}`, label: `${r.ref} ${r.title}`, note: r.band?.label ?? t('Not assessed'), href: `#/registers/${r.register_id}/risks/${r.id}`, status: r.aboveAppetite ? 'alert' : r.band ? 'done' : 'todo' })),
          })),
        }));
    return {
      id: 'root',
      label: reg.name,
      children: [
        { id: 'primary', label: t('Primary assets'), note: t('What must be protected'), children: groups('primary') },
        { id: 'supporting', label: t('Supporting assets'), note: t('What they rely on'), children: groups('supporting') },
      ],
    };
  }
  function map(host) {
    mount(host, html`<div class="card" style="padding:12px"><div id="mm"></div><p class="help">${t('Red: a risk above appetite. Amber: a critical asset without any risk. Click an asset or a risk to open it.')}</p></div>`);
    host._map = mapInto($('#mm', host), assetMap(), { title: reg.name, key: `assets-${reg.id}`, height: 620 });
  }

  async function discussion(host) {
    mount(host, html`<div class="card" style="max-width:860px"><h2>${t('Discussion')}</h2><p class="muted small">${t('For conversations about the asset register: what to include, how to value assets, who owns what.')}</p><div id="disc"></div></div>`);
    await mountDiscussion($('#disc', host), { registerId: reg.id, role, members: reg.members });
  }

  // ----- settings -----
  function settings(host) {
    const c = structuredClone(reg.config);
    const listEditor = (key, items, render) => html`<div data-list="${key}">${items.map((x, i) => html`<div class="dim-row" data-i="${i}">${render(x, i)}<button type="button" class="icon-btn" data-remove="${key}:${i}" aria-label="${t('Remove')}">✕</button></div>`)}<button type="button" class="btn small" data-add="${key}">${t('+ Add')}</button></div>`;
    const draw = () => {
      mount(host, html`<div class="card" style="max-width:900px"><h2>${t('Asset register settings')}</h2>
        <form id="as">
          <label class="field"><span>${t('Name')}</span><input type="text" name="name" value="${reg.name}" required></label>
          <label class="field"><span>${t('Owner (as shown on reports)')}</span><input type="text" name="owner" value="${reg.owner ?? ''}"></label>
          <label class="field"><span>${t('Description')}</span><textarea name="description" rows="2">${reg.description ?? ''}</textarea></label>
          <h3>${t('Asset types')}</h3>
          ${listEditor('types', c.types, (x, i) => html`<input type="text" aria-label="${t('Asset types')} ${i + 1}" data-k="types:${i}:label" value="${x.label}" required><select aria-label="${t('Category')}: ${x.label}" data-k="types:${i}:category">${Object.entries(ASSET_CATEGORIES).map(([k, l]) => html`<option value="${k}" ${x.category === k ? 'selected' : ''}>${t(l)}</option>`)}</select>`)}
          <h3 style="margin-top:14px">${t('Valuation criteria')}</h3>
          <p class="help">${t('Criteria named Confidentiality, Integrity, Availability, Privacy, Traceability or Authenticity are matched to the impact dimensions of methodologies that use them.')}</p>
          ${listEditor('criteria', c.criteria, (x, i) => html`<input type="text" aria-label="${t('Valuation criteria')} ${i + 1}" data-k="criteria:${i}:label" value="${x.label}" required>`)}
          <div class="small" style="margin-top:4px">${EXTRA_CRITERIA.filter((x) => !c.criteria.some((y) => y.id === x.id)).map((x) => html`<button type="button" class="btn small" data-extra="${x.id}">${t('+ {criterion}', { criterion: t(x.label) })}</button> `)}</div>
          <h3 style="margin-top:14px">${t('Value scale (lowest first)')}</h3>
          ${listEditor('scale', c.scale, (x, i) => html`<span class="small muted" style="width:20px">${i + 1}</span><input type="text" aria-label="${t('Value scale (lowest first)')} ${i + 1}" data-k="scale:${i}:label" value="${x.label}" required>`)}
          <h3 style="margin-top:14px">${t('Classification levels')}</h3>
          ${listEditor('classifications', c.classifications, (x, i) => html`<input type="text" aria-label="${t('Classification levels')} ${i + 1}" data-k="classifications:${i}" value="${x}" required>`)}
          <h3 style="margin-top:14px">${t('More information fields')}</h3>
          <p class="help">${t('Extra columns for your inventory: serial number, hosting, contract end…')}</p>
          ${listEditor('fields', c.fields, (x, i) => html`<input type="text" aria-label="${t('More information fields')} ${i + 1}" data-k="fields:${i}:label" value="${x.label}" required>`)}
          <p class="help" style="margin-top:12px">${t('Changing a scale or criteria does not change values already given; check them after a change.')}</p>
          <button class="btn primary">${t('Save')}</button>
        </form>
        ${can(role, 'owner') ? html`<hr><h3>${t('Danger zone')}</h3><p class="muted small">${t('Deleting removes the asset register and its assets. Risks in linked risk registers stay, without their asset links.')}</p><button class="btn danger" id="del">${t('Delete asset register')}</button>` : ''}
      </div>`);
    };
    const read = () => {
      for (const el of $$('[data-k]', host)) {
        const [k, i, prop] = el.dataset.k.split(':');
        if (prop) c[k][Number(i)][prop] = el.value;
        else c[k][Number(i)] = el.value;
      }
    };
    draw();
    on(host, 'click', '[data-add]', (e, b) => {
      read();
      const k = b.dataset.add;
      c[k].push(k === 'types' ? { id: '', label: '', category: 'supporting' } : k === 'classifications' ? '' : { id: '', label: '' });
      draw();
      $$(`[data-list=${k}] input`, host).at(-1)?.focus();
    });
    on(host, 'click', '[data-remove]', (e, b) => {
      read();
      const [k, i] = b.dataset.remove.split(':');
      c[k].splice(Number(i), 1);
      draw();
    });
    on(host, 'click', '[data-extra]', (e, b) => {
      read();
      const x = EXTRA_CRITERIA.find((y) => y.id === b.dataset.extra);
      c.criteria.push({ id: x.id, label: t(x.label) });
      draw();
    });
    on(host, 'submit', '#as', async (e) => {
      e.preventDefault();
      read();
      const d = formData(e.target);
      try {
        await api.put(`/api/asset-registers/${reg.id}`, { name: d.name, owner: d.owner, description: d.description, config: c });
      } catch (err) {
        return toast(err.message, 'error');
      }
      toast(t('Saved'));
      await reload();
      shell();
    });
    on(host, 'click', '#del', async () => {
      if (!(await confirmBox(t.n(reg.assets.length, 'Delete "{name}" and its {n} asset? This cannot be undone.', 'Delete "{name}" and its {n} assets? This cannot be undone.', { name: reg.name }), { okLabel: t('Delete asset register'), danger: true }))) return;
      await api.del(`/api/asset-registers/${reg.id}`);
      toast(t('Asset register deleted'));
      go('#/assets');
    });
  }

  onQueryChange((q) => {
    tab = TABS.some(([k]) => k === q.view) ? q.view : 'assets';
    renderTab();
  });

  liveScoped('sync', (d) => d.registerId === reg.id && strip?.live(d));
  liveScoped('assets', async (d) => {
    if (d.registerId !== reg.id || d.byId === state.user.id || !d.byId) return; // a synchronization shows itself
    await reload();
    toast(t('{name} changed the asset register', { name: d.by }), 'info');
    const m = $('#tab')?.firstElementChild?._map;
    if (tab === 'map' && m) m.update(assetMap());
    else if (['assets', 'analysis'].includes(tab)) renderTab();
  });

  shell();
  if (query.import && can(role, 'editor')) importWizard();
  if (query.connect && state.me.isAdmin) connect();
  // From an asset's page: edit it or assess it here, then go back to it.
  const one = reg.assets.find((a) => a.id === (query.edit || query.assess));
  if (one && query.edit) {
    const r = await editAsset(one);
    go(r === 'deleted' ? `#/assets/${reg.id}` : `#/assets/${reg.id}/a/${one.id}`);
  } else if (one && query.assess) {
    const done = await assessWizard([one.id]);
    if (!done) go(`#/assets/${reg.id}/a/${one.id}`);
  }
}

// ---------- one asset ----------
export async function renderAsset(view, [registerId, assetId]) {
  const [reg, asset] = await Promise.all([api.get(`/api/asset-registers/${registerId}`), api.get(`/api/assets/${assetId}`)]);
  const a = reg.assets.find((x) => x.id === assetId);
  if (!a) return go(`#/assets/${registerId}`);
  const c = reg.config;
  const sources = a.source_id ? await api.get(`/api/asset-registers/${registerId}/sources`).catch(() => []) : [];
  const byId = new Map(reg.assets.map((x) => [x.id, x]));
  const reliedOnBy = reg.supports.filter((s) => s.supported_by === a.id).map((s) => byId.get(s.asset_id)).filter(Boolean);
  const reliesOn = a.supported_by.map((id) => byId.get(id)).filter(Boolean);
  setCrumbs([{ label: t('Asset registers'), href: '#/assets' }, { label: reg.name, href: `#/assets/${reg.id}` }, { label: `${a.ref} ${a.name}` }]);
  const assetLink = (x) => html`<a href="#/assets/${reg.id}/a/${x.id}"><b>${x.ref}</b> ${x.name}</a> <span class="muted small">· ${typeLabel(c, x.type)}</span>`;
  mount(view, html`
    <div class="page-head">
      <div><h1><span class="muted">${a.ref}</span> ${a.name}</h1><p>${t(ASSET_CATEGORIES[a.category])} · ${typeLabel(c, a.type) || t('No type')} · ${t(ASSET_STATUSES[a.status])}</p></div>
      <div class="actions">
        ${asset.canEdit ? html`<button class="btn" id="edit">${t('Edit')}</button>` : ''}
        ${can(reg.myRole, 'contributor') ? html`<button class="btn primary" id="assess">${t('Assess risks…')}</button>` : ''}
      </div>
    </div>
    <div class="split"><div>
      <div class="card"><h2>${t('Details')}</h2>
        ${a.description ? html`<p style="white-space:pre-wrap">${a.description}</p>` : ''}
        <table class="data"><tbody>
          <tr><th>${t('Owner')}</th><td>${a.owner || '—'}</td></tr>
          <tr><th>${t('Custodian')}</th><td>${a.custodian || '—'}</td></tr>
          <tr><th>${t('Location')}</th><td>${a.location || '—'}</td></tr>
          <tr><th>${t('Classification')}</th><td>${a.classification || '—'}</td></tr>
          ${a.source_id ? html`<tr><th>${t('Comes from')}</th><td>${sources.find((s) => s.id === a.source_id)?.name ?? '—'}${webUrl(a.source_url) ? html` · <a href="${webUrl(a.source_url)}" target="_blank" rel="noopener noreferrer">${t('Open it there')} ↗</a>` : ''}<div class="small muted">${t('Seen there {time}', { time: timeAgo(a.source_seen) })}</div>${a.source_missing ? html`<span class="tag amber">${t('No longer on the platform')}</span>` : ''}</td></tr>` : ''}
          ${a.tags ? html`<tr><th>${t('Tags')}</th><td>${a.tags.split(',').map((x) => html`<span class="tag">${x.trim()}</span>`)}</td></tr>` : ''}
          ${c.fields.filter((f) => a.data[f.id]).map((f) => html`<tr><th>${f.label}</th><td>${a.data[f.id]}</td></tr>`)}
          ${a.tech?.platform || a.tech?.product ? html`<tr><th>${t('Technology')}</th><td>${[platformById.get(a.tech.platform)?.label, [a.tech.vendor, a.tech.product].filter(Boolean).join(' '), a.tech.version].filter(Boolean).join(' · ')}${a.tech.cpe ? html`<div class="small mono muted">${a.tech.cpe}</div>` : ''}</td></tr>` : ''}
        </tbody></table>
      </div>
      <div class="card"><h2>${t('Weaknesses and vulnerabilities')}</h2><div id="asset-weak"><p class="muted small">${t('Loading…')}</p></div>
        <p class="help">${t('Decide whether each one applies on the risks linked to this asset. New vulnerabilities come from the database in the risk library.')}</p></div>
      <div class="card"><h2>${t('Risks on this asset')}</h2>
        ${a.risks.length ? html`<table class="data"><tbody>${a.risks.map((r) => html`<tr class="row-link" data-href="#/registers/${r.register_id}/risks/${r.id}"><td class="nowrap"><b>${r.ref}</b></td><td>${r.title}<div class="small muted">${r.register_name}</div></td><td class="right">${chip(r.band)}</td></tr>`)}</tbody></table>` : html`<p class="muted">${t('No risk has been assessed for this asset yet.')}</p>`}
      </div>
    </div>
    <aside class="sticky">
      <div class="card"><h3>${t('Value')}</h3>
        <table class="data"><tbody>${c.criteria.map((x) => html`<tr><td>${x.label}</td><td class="right">${(a.effective[x.id] ?? 0) > (a.valuation[x.id] ?? 0) ? html`<i>${valuePill(a.effective[x.id], c)}</i><div class="small muted">${t('Inherited from {assets}', { assets: (a.inherited[x.id] ?? []).map((i) => byId.get(i)?.name).filter(Boolean).join(', ') })}</div>` : valuePill(a.valuation[x.id], c)}</td></tr>`)}
          <tr><th>${t('Criticality')}</th><td class="right">${valuePill(a.effective_criticality, c)}</td></tr></tbody></table>
      </div>
      <div id="asset-sup"></div>
      <div class="card"><h3>${t('Relies on')}</h3>${reliesOn.length ? html`<ul class="plain">${reliesOn.map((x) => html`<li>${assetLink(x)}</li>`)}</ul>` : html`<p class="muted small">${t('Nothing recorded.')}</p>`}</div>
      <div class="card"><h3>${t('Relied on by')}</h3>${reliedOnBy.length ? html`<ul class="plain">${reliedOnBy.map((x) => html`<li>${assetLink(x)}</li>`)}</ul>` : html`<p class="muted small">${t('Nothing recorded.')}</p>`}</div>
    </aside></div>`);
  on(view, 'click', 'tr[data-href]', (e, tr) => go(tr.dataset.href));
  api.get(`/api/assets/${a.id}/suppliers`).then((list) => {
    const host = $('#asset-sup');
    if (host && list.length) mount(host, html`<div class="card"><h3>${t('Supplier')}</h3><ul class="plain">${list.map((s) => html`<li><a href="#/suppliers/${s.id}"><b>${s.name}</b></a> ${tierChip(s.tier)}</li>`)}</ul></div>`);
  }, () => {});
  api.get(`/api/assets/${a.id}/weaknesses`).then((w) => {
    const data = { assets: [w] };
    const host = $('#asset-weak');
    if (!host) return;
    mount(host, weakPanel(data, { editable: false, showAll: true, decisions: w.decisions ?? [] }));
    host.addEventListener('click', (e) => {
      const b = e.target.closest('[data-wk-show]');
      if (b) showItem(data, b.dataset.asset, b.dataset.wkShow);
    });
  }, () => mount($('#asset-weak'), html`<p class="muted small">${t('Could not load the weaknesses.')}</p>`));
  $('#edit')?.addEventListener('click', () => go(`#/assets/${reg.id}?edit=${a.id}`));
  $('#assess')?.addEventListener('click', () => go(`#/assets/${reg.id}?assess=${a.id}`));
}

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
