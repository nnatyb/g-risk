// A supplier after its approval: incidents, service levels, its own subcontractors, and leaving it. Also the page
// that shows what several suppliers have in common. Used by the page of a supplier (suppliers.js).
import { api } from '../lib/api.js';
import { html, mount, $, on, toast, modal, confirmBox, formData, fmtDate } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { state, setCrumbs, getDirectory, liveScoped } from '../lib/shell.js';
import { mapInto } from '../lib/widgets.js';
import { SEVERITIES } from '/core/questionnaire.js';
import {
  EXIT_RESULTS, INCIDENT_KINDS, INCIDENT_STATES, LEVEL_DIRECTIONS, LEVEL_STATES, SHARED, STEP_STATES,
  hiddenDependencies, levelState, noticeDays, sharedMap,
} from '/core/supplierlife.js';

const badge = (x) => html`<span class="st-badge" style="--c:${x.color}">${t(x.label)}</span>`;
const options = (map, value) => Object.entries(map).map(([k, l]) => html`<option value="${k}" ${k === String(value ?? '') ? 'selected' : ''}>${t(l.label ?? l)}</option>`);
const inDays = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const cancel = () => ({ label: t('Cancel'), value: () => null });
const text = (name, label, value = '', more = {}) => html`<label class="field"><span>${label}${more.required ? html` <span class="req">*</span>` : ''}</span><input type="${more.type ?? 'text'}" name="${name}" value="${value ?? ''}" maxlength="${more.max ?? 200}" step="any" placeholder="${more.placeholder ?? ''}" ${more.required ? 'required' : ''} ${more.until ? html`max="${more.until}"` : ''} ${more.list ? html`list="${more.list}"` : ''}></label>`;
const area = (name, label, value = '', rows = 2) => html`<label class="field"><span>${label}</span><textarea name="${name}" rows="${rows}" maxlength="2000">${value ?? ''}</textarea></label>`;
const pick = (name, label, map, value) => html`<label class="field"><span>${label}</span><select name="${name}">${options(map, value)}</select></label>`;
const check = (name, label, on_) => html`<label class="check"><input type="checkbox" name="${name}" ${on_ ? 'checked' : ''}> ${label}</label>`;
const target = (l) => `${t(LEVEL_DIRECTIONS[l.direction])} ${t.num(l.target)} ${l.unit}`.trim();

/** A form in a window that saves one entry of a list of the supplier; an existing entry can be deleted there. */
const entry = (s, path, item, { title, body, extra = () => ({}), onMount = () => {} }) =>
  modal({
    title, wide: true,
    body: html`<form id="ent">${body}</form>`,
    actions: [
      ...(item && s.canEdit ? [{ label: t('Delete'), kind: 'danger', value: async () => ((await confirmBox(t('Delete this entry?'), { okLabel: t('Delete'), danger: true })) ? (await api.del(`/api/suppliers/${s.id}/${path}/${item.id}`), true) : false) }] : []),
      cancel(),
      { label: t('Save'), kind: 'primary', value: (root) => {
        const form = $('#ent', root);
        if (!form.reportValidity()) return false;
        const b = { ...formData(form), ...extra(form) };
        return item ? api.put(`/api/suppliers/${s.id}/${path}/${item.id}`, b) : api.post(`/api/suppliers/${s.id}/${path}`, b);
      } },
    ],
    onMount,
  });

// ---------- cards ----------
export const reassessNote = (s) =>
  s.reassess?.length
    ? html`<div class="note warn" id="reassess"><b>${t('Time to look at this supplier again')}</b><ul style="margin:4px 0 8px">${s.reassess.map((x) => html`<li>${x.text}</li>`)}</ul>${s.canEdit ? html`<span class="small">${t('Assess it again or mark it as reviewed, and this message goes away.')}</span>` : ''}</div>`
    : '';

export const incidentsCard = (s) => {
  const list = [...s.incidents].sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || b.date.localeCompare(a.date));
  const row = (x) => {
    const days = noticeDays(x);
    return html`<tr><td><b>${x.title}</b><div class="small muted">${t(INCIDENT_KINDS[x.kind].label)}${x.finding && s.findings.some((f) => f.id === x.finding) ? ` · ${t('with a finding')}` : ''}</div>${x.effect ? html`<div class="small" style="white-space:pre-wrap">${x.effect}</div>` : ''}</td>
      <td>${badge(SEVERITIES[x.severity])}</td><td class="small nowrap">${fmtDate(x.date)}${x.end ? html`<div class="muted">${t('until {date}', { date: fmtDate(x.end) })}</div>` : ''}</td>
      <td class="small">${days === null ? html`<span class="muted">${t('Not known')}</span>` : days === 0 ? t('The same day') : t.n(days, 'After {n} day', 'After {n} days')}</td><td>${badge(INCIDENT_STATES[x.status])}</td>
      <td class="right">${s.canEdit ? html`<div style="display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap"><button class="btn btn-sm" data-incident="${x.id}">${t('Update')}</button><button class="btn btn-sm" data-start-agent="learner" data-input="${[`${x.title} (${fmtDate(x.date)})`, x.effect, x.cause].filter(Boolean).join('\n')}" title="${t('Prepare what to change after this incident, with the assistant')}">✦ ${t('Learn from it')}</button></div>` : ''}</td></tr>`;
  };
  const table = (x) => html`<div class="table-wrap"><table class="data"><thead><tr><th>${t('Incident')}</th><th>${t('Severity')}</th><th>${t('Date')}</th><th>${t('We were told')}</th><th>${t('State')}</th><th></th></tr></thead><tbody>${x.map(row)}</tbody></table></div>`;
  return html`<div class="card" id="incidents"><div class="card-head"><h2>${t('Incidents')}</h2>${s.canEdit ? html`<button class="btn btn-sm" id="add-incident">${t('+ Record an incident')}</button>` : ''}</div>
    ${list.length ? html`${table(list.slice(0, 5))}${list.length > 5 ? html`<details><summary class="small">${t('and {n} more', { n: list.length - 5 })}</summary>${table(list.slice(5))}</details>` : ''}` : html`<p class="muted">${t('No incident recorded. A serious one asks for a new assessment.')}</p>`}</div>`;
};

/** The last values as a small line, with the agreed one across it. Decorative: the table says the same. */
function spark(l) {
  const v = l.values.slice(-12).map((x) => x.value);
  if (v.length < 2) return '';
  const lo = Math.min(...v, l.target);
  const hi = Math.max(...v, l.target);
  const y = (n) => (hi === lo ? 12 : 21 - ((n - lo) / (hi - lo)) * 18).toFixed(1);
  const x = (i) => (2 + (i * 86) / (v.length - 1)).toFixed(1);
  return html`<svg width="90" height="24" viewBox="0 0 90 24" aria-hidden="true"><line x1="0" x2="90" y1="${y(l.target)}" y2="${y(l.target)}" stroke="var(--line-strong)" stroke-dasharray="3 3"/><polyline points="${v.map((n, i) => `${x(i)},${y(n)}`).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2"/><circle cx="${x(v.length - 1)}" cy="${y(v.at(-1))}" r="3" fill="${LEVEL_STATES[levelState(l)].color}"/></svg>`;
}

export const levelsCard = (s) => html`<div class="card" id="levels"><div class="card-head"><h2>${t('Service levels')}</h2>${s.canEdit ? html`<button class="btn btn-sm" id="add-level">${t('+ Add a service level')}</button>` : ''}</div>
  ${s.levels.length ? html`<div class="table-wrap"><table class="data"><thead><tr><th>${t('Service level')}</th><th>${t('Agreed')}</th><th>${t('Last value')}</th><th>${t('State')}</th><th></th></tr></thead><tbody>${s.levels.map((l) => {
    const last = l.values.at(-1);
    return html`<tr><td><b>${l.name}</b>${l.note ? html`<div class="small muted">${l.note}</div>` : ''}</td><td class="small nowrap">${target(l)}</td><td class="small nowrap">${last ? html`<b>${t.num(last.value)} ${l.unit}</b> <span class="muted">${fmtDate(last.day)}</span><div>${spark(l)}</div>` : '—'}</td><td>${badge(LEVEL_STATES[levelState(l)])}</td>
      <td class="right nowrap">${s.canEdit ? html`<button class="btn btn-sm" data-value="${l.id}">${t('+ Value')}</button> <button class="btn btn-sm" data-level="${l.id}">${t('Edit')}</button>` : ''}</td></tr>`;
  })}</tbody></table></div>` : html`<p class="muted">${t('Follow what the contract promises, such as availability or time to answer.')}</p>`}</div>`;

export const subcontractorsCard = (s) => html`<div class="card" id="subs"><div class="card-head"><h2>${t('Its own subcontractors')}</h2>${s.canEdit ? html`<button class="btn btn-sm" id="add-sub">${t('+ Add a subcontractor')}</button>` : ''}</div>
  ${s.subcontractors.length ? html`<div class="table-wrap"><table class="data"><thead><tr><th>${t('Name')}</th><th>${t('Role')}</th><th>${t('Country')}</th><th></th></tr></thead><tbody>${s.subcontractors.map((x) => html`<tr><td><b>${x.name}</b>${x.note ? html`<div class="small muted">${x.note}</div>` : ''}</td>
    <td class="small">${x.service || '—'} ${x.key ? html`<span class="tag red">${t('Cannot work without it')}</span>` : ''} ${x.data ? html`<span class="tag blue">${t('Sees our data')}</span>` : ''}</td><td class="small">${x.country || '—'}</td><td class="right">${s.canEdit ? html`<button class="btn btn-sm" data-sub="${x.id}">${t('Edit')}</button>` : ''}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">${t('Record the companies it relies on to serve you. CYPHER-Risk shows when several of your suppliers rely on the same one.')}</p>`}
  <p class="small"><a href="#/supplier-links">${t('What your suppliers have in common')}</a></p></div>`;

export const exitCard = (s) => {
  const steps = [...s.exit_tasks].sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
  const left = steps.filter((x) => x.status === 'todo').length;
  const test = s.exit_tests[0];
  const leaving = s.status === 'exiting';
  const line = (x) => html`<tr><td>${x.status === 'done' ? html`<span aria-hidden="true">✓</span> ` : ''}${x.text}${x.note ? html`<div class="small muted" style="white-space:pre-wrap">${x.note}</div>` : ''}<div class="small muted">${x.status === 'done' && x.done_by ? t('{name}, {date}', { name: x.done_by, date: fmtDate(x.done_at) }) : x.owner}</div></td>
    <td class="small nowrap">${x.due ? html`<span class="${x.status === 'todo' && x.due < inDays(0) ? 'late' : ''}">${fmtDate(x.due)}</span>` : ''}</td><td>${badge(STEP_STATES[x.status])}</td>
    <td class="right">${s.canEdit || x.owner_id === state.user.id ? html`<button class="btn btn-sm" data-step="${x.id}">${t('Update')}</button>` : ''}</td></tr>`;
  const buttons = !s.canEdit ? '' : leaving
    ? html`<button class="btn btn-sm" id="add-step">${t('+ Add a step')}</button> <button class="btn btn-sm" id="stay">${t('Stay after all…')}</button> <button class="btn btn-sm ${left ? '' : 'primary'}" id="end" ${left ? 'disabled' : ''}>${t('End this supplier…')}</button>`
    : s.status === 'active' ? html`<button class="btn btn-sm" id="exit-test">${t('Record a test…')}</button> <button class="btn btn-sm" id="leave">${t('Leave this supplier…')}</button>` : '';
  if (s.status === 'candidate') return '';
  return html`<div class="card" id="exit"><div class="card-head"><h2>${leaving ? t('Leaving this supplier') : t('If we leave')}</h2><div class="row">${buttons}</div></div>
    ${test ? html`<p class="small">${t('Exit plan tested on {date}: {result}', { date: fmtDate(test.at), result: t(EXIT_RESULTS[test.result]).toLowerCase() })}${test.note ? html`<br><span class="muted">${test.note}</span>` : ''}</p>` : ''}
    ${leaving && s.exit_date ? html`<p>${t('Last day: {date}', { date: fmtDate(s.exit_date) })} · ${t('Exit steps done: {done} of {n}', { done: steps.length - left, n: steps.length })}</p>` : ''}
    ${steps.length ? html`<div class="table-wrap"><table class="data"><thead><tr><th>${t('Step')}</th><th>${t('Due')}</th><th>${t('State')}</th><th></th></tr></thead><tbody>${steps.map(line)}</tbody></table></div>` : test || leaving ? '' : html`<p class="muted">${t('Practice the exit plan and record how it went. When you decide to leave, CYPHER-Risk prepares the steps with their dates.')}</p>`}</div>`;
};

// ---------- windows ----------
const editIncident = (s, x) =>
  entry(s, 'incidents', x, {
    title: x ? t('Update the incident') : t('Record an incident'),
    body: html`${text('title', t('What happened'), x?.title, { required: true, max: 300 })}
      <div class="grid2">${pick('kind', t('Kind'), INCIDENT_KINDS, x?.kind ?? 'outage')}${pick('severity', t('Severity'), SEVERITIES, x?.severity ?? 'medium')}
        ${text('date', t('Started on'), x?.date ?? inDays(0), { type: 'date', required: true, until: inDays(0) })}${text('told', t('The supplier told us on'), x?.told, { type: 'date', until: inDays(0) })}
        ${pick('status', t('State'), INCIDENT_STATES, x?.status ?? 'open')}${text('end', t('Resolved on'), x?.end, { type: 'date', until: inDays(0) })}</div>
      ${area('effect', t('Effect on us'), x?.effect)}${area('cause', t('Cause'), x?.cause)}
      ${x ? '' : html`${area('fix', t('What the supplier has to fix (optional)'))}<p class="small muted">${t('It becomes a finding, tied to the controls this kind of incident puts in doubt. Your risks that count on them are shown.')}</p>`}
      <p class="small muted">${t('High severity tells the person in charge and the owners of the risks tied to this supplier.')}</p>`,
  });

const editLevel = (s, l) =>
  entry(s, 'levels', l, {
    title: l ? l.name : t('Add a service level'),
    body: html`${text('name', t('What is measured'), l?.name, { required: true, placeholder: t('Availability, time to answer…') })}
      <div class="grid2">${pick('direction', t('Agreed'), LEVEL_DIRECTIONS, l?.direction ?? 'min')}${text('target', t('Value'), l?.target, { type: 'number', required: true })}${text('unit', t('Unit'), l?.unit, { max: 30, placeholder: '%' })}</div>${area('note', t('Notes'), l?.note)}`,
  });
const addValue = (s, l) =>
  modal({
    title: l.name,
    body: html`<form id="vf"><p class="small muted">${t('Agreed')}: ${target(l)}</p><div class="grid2">${text('value', `${t('Value')} ${l.unit}`, '', { type: 'number', required: true })}${text('day', t('Date'), inDays(0), { type: 'date', until: inDays(0) })}</div><p class="small muted">${t('Missed twice in a row, it asks for a new assessment.')}</p></form>`,
    actions: [cancel(), { label: t('Save'), kind: 'primary', value: (root) => $('#vf', root).reportValidity() && api.post(`/api/suppliers/${s.id}/levels/${l.id}/values`, formData($('#vf', root))) }],
  });

async function editSub(s, x) {
  // Names already used, so that the same company is written the same way.
  const names = new Set((await api.get('/api/suppliers')).suppliers.flatMap((o) => [o.name, o.parent, ...o.subcontractors.map((y) => y.name)]).filter((n) => n && n !== s.name));
  return entry(s, 'subcontractors', x, {
    title: x ? x.name : t('Add a subcontractor'),
    body: html`${text('name', t('Name'), x?.name, { required: true, list: 'co-names' })}<datalist id="co-names">${[...names].sort().map((n) => html`<option value="${n}"></option>`)}</datalist>
      <div class="grid2">${text('service', t('What it does for the supplier'), x?.service, { max: 300 })}${text('country', t('Country'), x?.country, { max: 100 })}</div>
      ${check('key', t('The supplier cannot serve us without it'), x?.key)}${check('data', t('It sees or stores our data'), x?.data)}${area('note', t('Notes'), x?.note)}`,
  });
}

async function editStep(s, x) {
  const { users } = await getDirectory();
  const people = !x?.owner_id || users.some((u) => u.id === x.owner_id) ? users : [...users, { id: x.owner_id, display_name: x.owner || '—' }];
  const owner = x ? x.owner_id : s.owner_id;
  return entry(s, 'exit-steps', x, {
    title: x ? t('Update the step') : t('Add a step'),
    body: html`${s.canEdit ? html`${area('text', t('Step'), x?.text)}` : html`<p><b>${x.text}</b></p>`}
      <div class="grid2">${pick('status', t('State'), STEP_STATES, x?.status ?? 'todo')}${s.canEdit ? html`<label class="field"><span>${t('Person in charge')}</span><select name="owner_id"><option value="">—</option>${people.map((u) => html`<option value="${u.id}" ${u.id === owner ? 'selected' : ''}>${u.display_name}</option>`)}</select></label>${text('due', t('Due'), x?.due ?? s.exit_date, { type: 'date' })}` : ''}</div>
      ${area('note', t('Notes, or where the proof is'), x?.note)}`,
  });
}

/** Wires the cards above. `get()` is the supplier as shown, `reload(r)` shows it again. */
export function bindLife(host, get, reload) {
  const click = (sel, fn) =>
    on(host, 'click', sel, async (e, b) => {
      try {
        const r = await fn(get(), b);
        if (r) reload(r);
      } catch (x) {
        toast(x.message, 'error');
      }
    });
  const find = (list, id) => list.find((x) => x.id === id);
  click('#add-incident', (s) => editIncident(s, null));
  click('[data-incident]', (s, b) => editIncident(s, find(s.incidents, b.dataset.incident)));
  click('#add-level', (s) => editLevel(s, null));
  click('[data-level]', (s, b) => editLevel(s, find(s.levels, b.dataset.level)));
  click('[data-value]', (s, b) => addValue(s, find(s.levels, b.dataset.value)));
  click('#add-sub', (s) => editSub(s, null));
  click('[data-sub]', (s, b) => editSub(s, find(s.subcontractors, b.dataset.sub)));
  click('#add-step', (s) => editStep(s, null));
  click('[data-step]', (s, b) => editStep(s, find(s.exit_tasks, b.dataset.step)));
  click('#leave', (s) => modal({
    title: t('Leave {name}', { name: s.name }),
    body: html`<form id="lf"><p class="small muted">${t('CYPHER-Risk prepares the steps with their dates, counted back from the last day. You can change them afterwards.')}</p>${text('date', t('Last day with this supplier'), inDays(120), { type: 'date', required: true })}</form>`,
    actions: [cancel(), { label: t('Prepare the steps'), kind: 'primary', value: (root) => $('#lf', root).reportValidity() && api.post(`/api/suppliers/${s.id}/exit`, formData($('#lf', root))) }],
  }));
  click('#stay', async (s) => (await confirmBox(t('Stay with {name}? The exit steps are removed.', { name: s.name }), { okLabel: t('Stay'), danger: true })) && api.del(`/api/suppliers/${s.id}/exit`));
  click('#end', async (s) => (await confirmBox(t('End {name}? It leaves the lists and reports, and stays in the directory under "Ended".', { name: s.name }), { okLabel: t('End') })) && api.put(`/api/suppliers/${s.id}`, { status: 'ended', version: s.version }));
  click('#exit-test', (s) => modal({
    title: t('Test of the exit plan'),
    body: html`<form id="xf"><div class="grid2">${pick('result', t('Result'), EXIT_RESULTS, 'ok')}${text('at', t('Date'), inDays(0), { type: 'date', until: inDays(0) })}</div>${area('note', t('What did you try, and what came out?'), '', 4)}<p class="small muted">${t('The exit plan counts as tested only if the last test worked.')}</p></form>`,
    actions: [cancel(), { label: t('Save'), kind: 'primary', value: (root) => api.post(`/api/suppliers/${s.id}/exit-tests`, formData($('#xf', root))) }],
  }));
}

// ---------- what suppliers have in common ----------
export async function renderShared(view) {
  setCrumbs([{ label: t('Suppliers'), href: '#/suppliers' }, { label: t('What they have in common') }]);
  let groups = await api.get('/api/suppliers/shared');
  mount(view, html`<div class="page-head"><div><h1>${t('What your suppliers have in common')}</h1><p>${t('Two suppliers are not two safety nets when they rely on the same company or place.')}</p></div></div><div id="shared"></div>`);
  const draw = () => {
    const host = $('#shared');
    if (!host) return;
    const hidden = hiddenDependencies(groups);
    const tier = { 1: t('Critical'), 2: t('Important'), 3: t('Moderate'), 4: t('Minor') };
    const table = (kind) => {
      const list = groups.filter((g) => g.kind === kind);
      return html`<div class="card"><h2>${t(SHARED[kind].label)}</h2><p class="small muted">${t(SHARED[kind].help)}</p>
        ${list.length ? html`<div class="table-wrap"><table class="data"><thead><tr><th>${kind === 'company' ? t('Company') : t('Country')}</th><th>${t('Suppliers')}</th><th>${t('Services and data that depend on it')}</th><th>${t('Risks')}</th></tr></thead><tbody>${list.map((g) => html`<tr><td><b>${g.name}</b>${g.critical ? html`<div><span class="tag red">${t.n(g.critical, '{n} critical supplier', '{n} critical suppliers')}</span></div>` : ''}</td>
          <td class="small">${g.suppliers.map((s) => html`<div style="margin-bottom:4px"><a href="#/suppliers/${s.id}"><b>${s.name}</b></a> <span class="muted">${[tier[s.tier], ...s.how].filter(Boolean).join(' · ')}</span></div>`)}</td>
          <td class="small">${g.services.length ? html`${g.services.slice(0, 5).join(', ')}${g.services.length > 5 ? ` ${t('and {n} more', { n: g.services.length - 5 })}` : ''}` : html`<span class="muted">—</span>`}</td><td>${g.risks}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">${t('Nothing in common so far.')}</p>`}</div>`;
    };
    mount(host, html`${hidden.length ? html`<div class="card"><h2>${t('If one of them fails')}</h2><div id="shared-map" style="min-height:200px"></div></div>` : ''}${table('company')}${table('country')}
      <p class="small muted">${t('It comes from the subcontractors, parent companies and countries you recorded, for the suppliers you can see. Two spellings of one company are recognized; two names for one country are not.')}</p>`);
    if (hidden.length) mapInto($('#shared-map', host), sharedMap(hidden, t), { title: t('Who your suppliers depend on'), key: 'supplier-shared', height: 380, tasks: false });
  };
  liveScoped('suppliers', async (d) => {
    if (d.byId === state.user.id) return;
    groups = await api.get('/api/suppliers/shared');
    draw();
  });
  draw();
}
