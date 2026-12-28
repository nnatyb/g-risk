// The compliance of a register: frameworks followed, the state of each item, and the Statement of Applicability.
import { api } from '../lib/api.js';
import { html, mount, $, $$, on, toast, modal, download } from '../lib/dom.js';
import { t, getLang } from '../lib/i18n.js';
import { can } from '../lib/shell.js';
import { evidenceBox } from '../lib/evidence.js';
import { COMPLIANCE_STATES, MANUAL_STATES, TEST_RESULTS, itemKey } from '/core/compliance.js';

const STATES = Object.entries(COMPLIANCE_STATES);
export const complianceBadge = (id) => html`<span class="st-badge" style="--c:${COMPLIANCE_STATES[id].color}">${t(COMPLIANCE_STATES[id].label)}</span>`;

/** The share of each state as a bar. */
export function complianceBar(f) {
  const shown = ['implemented', 'partial', 'planned', 'none', 'failed'].filter((k) => f.counts[k]);
  return html`<div class="seg-bar" role="img" aria-label="${shown.map((k) => `${t(COMPLIANCE_STATES[k].label)} ${f.counts[k]}`).join(', ')}">${shown.map((k) => html`<span title="${t(COMPLIANCE_STATES[k].label)} — ${f.counts[k]}" style="width:${(100 * f.counts[k]) / (f.inScope || 1)}%;background:${COMPLIANCE_STATES[k].color}"></span>`)}</div>`;
}

export async function renderCompliance(outer, reg, role) {
  const host = document.createElement('div');
  outer.replaceChildren(host);
  const base = `/api/registers/${reg.id}/compliance`;
  const editable = can(role, 'editor');
  let data = await api.get(base);
  const view = { framework: data.frameworks[0]?.id, state: '', q: '', open: new Set() };
  const current = () => data.frameworks.find((x) => x.id === view.framework) ?? data.frameworks[0];

  async function reload() {
    data = await api.get(base);
    draw();
  }

  async function choose() {
    const { frameworks } = await api.get('/api/frameworks');
    const followed = new Set(data.frameworks.map((f) => f.id));
    const saved = await modal({
      title: t('Frameworks this register follows'),
      wide: true,
      body: html`${frameworks.map((f) => html`<label class="check fw-pick"><input type="checkbox" value="${f.id}" ${followed.has(f.id) ? 'checked' : ''}><div><b>${f.name}</b> <span class="tag">${t.n(f.items, '{n} item', '{n} items')}</span>${f.own ? html`<span class="tag blue">${t('your library')}</span>` : ''}<div class="small muted">${f.note}</div></div></label>`)}
        <p class="help">${t('You can follow several: a control tested once counts in each of them. Answers are kept when you remove a framework.')}</p>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Save'), kind: 'primary', value: (root) => api.put(`${base}/frameworks`, { ids: $$('input:checked', root).map((x) => x.value) }) }],
    });
    if (saved) await reload();
  }

  function draw() {
    const f = current();
    if (!f) {
      mount(host, html`<div class="card empty"><h3>${t('Follow a framework')}</h3>
        <p>${t('Choose ISO/IEC 27001, NIST CSF, CIS Controls or the ANSSI hygiene guide. CYPHER-Risk works out the state of each item from the actions and controls of this register, and prepares the Statement of Applicability.')}</p>
        ${editable ? html`<button class="btn primary" data-choose>${t('Choose frameworks')}</button>` : html`<p class="muted">${t('Ask an editor of the register to choose one.')}</p>`}</div>`);
      return;
    }
    view.framework = f.id;
    mount(host, html`
      <div class="toolbar">
        ${data.frameworks.length > 1 ? html`<div class="seg wrap" role="group" aria-label="${t('Framework')}">${data.frameworks.map((x) => html`<button type="button" data-fw="${x.id}" aria-pressed="${x.id === f.id}">${x.name}</button>`)}</div>` : html`<h2 style="margin:0">${f.name}</h2>`}
        <span style="flex:1"></span>
        ${editable ? html`<button class="btn" data-choose>${t('Frameworks…')}</button>` : ''}
        <button class="btn" id="soa">${t('Statement of Applicability (Excel)')}</button>
      </div>
      <div class="kpis">
        <div class="kpi"><div class="v">${f.score === null ? '—' : t.num(f.score / 100, { style: 'percent' })}</div><div class="l">${t('In place (half-done items count for half)')}</div></div>
        <div class="kpi"><div class="v">${f.inScope} / ${f.total}</div><div class="l">${t('Items that apply')}</div></div>
        <div class="kpi ${f.counts.failed ? 'alert' : ''}"><div class="v">${f.counts.failed}</div><div class="l">${t('Not effective when tested')}</div></div>
        <div class="kpi"><div class="v">${f.counts.none}</div><div class="l">${t('Nothing planned')}</div></div>
      </div>
      <div class="card">
        ${complianceBar(f)}
        <div class="toolbar" style="margin-top:12px">
          <input type="search" id="c-q" value="${view.q}" placeholder="${t('Search items…')}" aria-label="${t('Search items…')}">
          <select id="c-state" aria-label="${t('State')}"><option value="">${t('All states')}</option>${STATES.map(([k, s]) => html`<option value="${k}" ${view.state === k ? 'selected' : ''}>${t(s.label)} (${f.counts[k]})</option>`)}</select>
          ${editable ? html`<button class="btn btn-sm hidden" id="bulk">${t('Answer for the selected items…')}</button>` : ''}
        </div>
        <div id="c-items"></div>
        <p class="help">${f.note}</p>
      </div>`);
    drawItems();
  }

  function drawItems() {
    const f = current();
    const q = view.q.trim().toLowerCase();
    const shown = f.groups.map((g) => ({ ...g, all: g.items, items: g.items.filter((i) => (!view.state || i.state === view.state) && (!q || `${i.id} ${i.title} ${i.byControl.map((c) => c.name).join(' ')}`.toLowerCase().includes(q))) })).filter((g) => g.items.length);
    mount($('#c-items', host), shown.length
      ? html`${shown.map((g) => html`<details class="c-group" data-g="${g.id}" ${view.open.has(`${f.id}|${g.id}`) || q || view.state || f.groups.length === 1 ? 'open' : ''}><summary><b>${g.name}</b> <span class="small muted">${t('{done} of {n} in place', { done: g.all.filter((i) => i.state === 'implemented').length, n: g.all.filter((i) => i.applicable).length })}</span></summary>
          <div class="x-scroll"><table class="data"><tbody>${g.items.map((i) => {
            const files = data.evidence.filter((e) => (e.kind === 'item' && e.ref === itemKey(f.id, i.id)) || (e.kind === 'control' && i.controls?.includes(e.ref))).length;
            return html`<tr class="row-link" data-item="${i.id}">${editable ? html`<td style="width:24px"><input type="checkbox" data-pick="${i.id}" aria-label="${i.id}"></td>` : ''}<td class="nowrap" style="width:80px"><button type="button" class="link"><b>${i.id}</b></button></td><td style="min-width:220px">${i.title}<div class="small muted">${i.applicable ? i.why : i.justification}</div></td><td class="small nowrap">${files ? `📎 ${files}` : ''}</td><td class="right nowrap">${complianceBadge(i.state)}${i.applicable && i.stated && i.stated !== i.derived ? html`<div class="small muted">${t('set by hand')}</div>` : ''}</td></tr>`;
          })}</tbody></table></div></details>`)}`
      : html`<p class="muted">${t('No item matches.')}</p>`);
    $('#bulk', host)?.classList.add('hidden');
  }

  const keepEvidence = (kind, ref) => (list) => (data.evidence = [...data.evidence.filter((e) => !(e.kind === kind && e.ref === ref)), ...list]);
  const evidenceOf = (kind, ref) => data.evidence.filter((e) => e.kind === kind && e.ref === ref);

  async function answer(items) {
    const f = current();
    const one = items.length === 1 ? items[0] : null;
    if (!items.length) return;
    const done = await modal({
      title: one ? `${one.id} — ${one.title}` : t.n(items.length, '{n} item', '{n} items'),
      wide: true,
      body: html`
        ${one
          ? html`<div class="field"><span class="field-label">${t('Controls that answer it')}</span>
            ${one.byControl.length
              ? html`<div class="x-scroll"><table class="data"><tbody>${one.byControl.map((c) => {
                  const test = data.controls[c.id];
                  return html`<tr><td style="min-width:200px">${c.name}<div class="small muted">${c.refs.length ? t('In the plan of {refs}', { refs: c.refs.join(', ') }) : t('In no treatment plan of this register')}${test?.result ? ` · ${t('tested {date}: {result}', { date: t.date(test.at), result: t(TEST_RESULTS[test.result]) })}` : ''}</div></td><td class="right nowrap">${complianceBadge(c.state)} <button type="button" class="btn btn-sm" data-test="${c.id}">${editable ? t('Test and evidence…') : t('Details')}</button></td></tr>`;
                })}</tbody></table></div>`
              : html`<p class="small muted">${t('No control of the library matches this item: state it yourself below.')}</p>`}</div>`
          : ''}
        <fieldset class="bare" ${editable ? '' : 'disabled'}>
          <label class="field"><span>${t('Does it apply?')}</span><select name="applicable">${one ? '' : html`<option value="">${t('Do not change')}</option>`}<option value="1" ${one?.applicable ? 'selected' : ''}>${t('Applicable')}</option><option value="0" ${one && !one.applicable ? 'selected' : ''}>${t('Not applicable')}</option></select></label>
          <label class="field"><span>${t('Justification')}</span><textarea name="justification" rows="2" placeholder="${one?.refs.length ? t('Treats {refs}', { refs: one.refs.join(', ') }) : t('Why it applies (risk, law, contract) or why it does not')}">${one?.justification ?? ''}</textarea></label>
          <label class="field"><span>${t('State')}</span><select name="state">${one ? '' : html`<option value="-">${t('Do not change')}</option>`}<option value="">${one ? t('Worked out: {state}', { state: t(COMPLIANCE_STATES[one.derived].label) }) : t('Worked out from the controls')}</option>${MANUAL_STATES.map((k) => html`<option value="${k}" ${one?.stated === k ? 'selected' : ''}>${t(COMPLIANCE_STATES[k].label)}</option>`)}</select></label>
          <label class="field"><span>${t('Notes')}</span><textarea name="note" rows="2" placeholder="${t('How it is done here, where the documents are')}">${one?.note ?? ''}</textarea></label>
        </fieldset>
        ${one ? html`<div class="field"><span class="field-label">${t('Evidence')}</span><div id="i-files"></div></div>` : ''}`,
      actions: editable
        ? [{ label: t('Cancel'), value: () => null }, {
            label: t('Save'), kind: 'primary', value: (root) => {
              const v = (n) => $(`[name=${n}]`, root).value;
              const body = { framework: f.id, items: items.map((i) => i.id) };
              if (v('applicable') !== '') body.applicable = v('applicable') === '1';
              if (one || v('justification')) body.justification = v('justification');
              if (v('state') !== '-') body.state = v('state');
              if (one || v('note')) body.note = v('note');
              return api.put(`${base}/items`, body);
            },
          }]
        : [{ label: t('Close'), value: () => null }],
      onMount(root) {
        if (!one) return;
        const ref = itemKey(f.id, one.id);
        evidenceBox($('#i-files', root), { registerId: reg.id, kind: 'item', ref, editable, files: evidenceOf('item', ref), onChange: keepEvidence('item', ref) });
        on(root, 'click', '[data-test]', (e, b) => testControl(b.dataset.test, one.byControl.find((c) => c.id === b.dataset.test).name));
      },
    });
    if (done) toast(t('Saved'));
    const y = window.scrollY;
    await reload();
    window.scrollTo(0, y);
  }

  async function testControl(id, name) {
    const c = data.controls[id] ?? {};
    const today = new Date().toISOString().slice(0, 10);
    const ok = await modal({
      title: name,
      body: html`<p class="small muted">${t('The result counts in every framework this register follows.')}</p>
        <fieldset class="bare" ${editable ? '' : 'disabled'}><label class="field"><span>${t('Result of the last test')}</span><select name="result"><option value="">${t('Not tested')}</option>${Object.entries(TEST_RESULTS).map(([k, l]) => html`<option value="${k}" ${c.result === k ? 'selected' : ''}>${t(l)}</option>`)}</select></label>
        <label class="field"><span>${t('Tested on')}</span><input type="date" name="at" max="${today}" value="${c.at ?? today}"></label>
        <label class="field"><span>${t('What was checked')}</span><textarea name="note" rows="3">${c.note ?? ''}</textarea></label></fieldset>
        ${c.tested_by ? html`<p class="small muted">${t('Recorded by {name}', { name: c.tested_by })}</p>` : ''}
        <div class="field"><span class="field-label">${t('Evidence')}</span><div id="t-files"></div></div>`,
      actions: editable ? [{ label: t('Cancel'), value: () => null }, { label: t('Save'), kind: 'primary', value: (root) => api.put(`${base}/controls/${id}`, Object.fromEntries(['result', 'at', 'note'].map((n) => [n, $(`[name=${n}]`, root).value]))) }] : [{ label: t('Close'), value: () => null }],
      onMount: (root) => evidenceBox($('#t-files', root), { registerId: reg.id, kind: 'control', ref: id, editable, files: evidenceOf('control', id), onChange: keepEvidence('control', id) }),
    });
    if (!ok) return;
    toast(t('Saved'));
    data = await api.get(base);
  }

  const itemsOf = (ids) => current().groups.flatMap((g) => g.items).filter((i) => ids.includes(i.id));
  on(host, 'click', '[data-choose]', choose);
  on(host, 'click', '#soa', () => download(`${base}/export?framework=${encodeURIComponent(view.framework)}&lang=${getLang()}`));
  on(host, 'click', '[data-fw]', (e, b) => {
    view.framework = b.dataset.fw;
    view.state = '';
    draw();
  });
  on(host, 'input', '#c-q', (e, i) => {
    view.q = i.value;
    drawItems();
  });
  on(host, 'change', '#c-state', (e, s) => {
    view.state = s.value;
    drawItems();
  });
  on(host, 'change', '[data-pick]', () => $('#bulk', host).classList.toggle('hidden', !$$('[data-pick]:checked', host).length));
  on(host, 'click', '#bulk', () => answer(itemsOf($$('[data-pick]:checked', host).map((x) => x.dataset.pick))));
  on(host, 'click', 'tr[data-item]', (e, tr) => {
    if (!e.target.closest('input')) answer(itemsOf([tr.dataset.item]));
  });
  // "toggle" does not bubble: listen on the way down.
  host.addEventListener('toggle', (e) => {
    const g = e.target.dataset?.g;
    if (g !== undefined) view.open[e.target.open ? 'add' : 'delete'](`${view.framework}|${g}`);
  }, true);
  draw();
}
