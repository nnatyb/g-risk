// Key risk indicators of a register: values over time against a warning and an alert threshold.
import { api } from '../lib/api.js';
import { html, raw, mount, $, on, toast, modal, confirmBox, formData } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { state, can, getDirectory } from '../lib/shell.js';
import { DIRECTIONS, INDICATOR_STATES, indicatorState } from '/core/indicators.js';

const num = (x) => t.num(x, { maximumFractionDigits: 2 });
export const indicatorBadge = (s) => html`<span class="st-badge" style="--c:${INDICATOR_STATES[s].color}">${t(INDICATOR_STATES[s].label)}</span>`;
export const valueText = (ind, v) => `${num(v)}${ind.unit ? ` ${ind.unit}` : ''}`;

/** A small line of the values, with the thresholds as dashed lines. */
export function spark(ind, w = 240, h = 54) {
  const v = ind.values ?? [];
  if (v.length < 2) return '';
  const all = [...v.map((x) => x.value), ...[ind.warn, ind.alert].filter(Number.isFinite)];
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  const days = v.map((x) => Date.parse(x.day));
  const x = (d) => 5 + ((d - days[0]) / (days.at(-1) - days[0] || 1)) * (w - 10);
  const y = (n) => h - 6 - ((n - lo) / (hi - lo || 1)) * (h - 12);
  const line = (n, color) => (Number.isFinite(n) ? `<line x1="5" x2="${w - 5}" y1="${y(n).toFixed(1)}" y2="${y(n).toFixed(1)}" stroke="${color}" stroke-dasharray="4 3"/>` : '');
  return raw(`<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true">${line(ind.warn, INDICATOR_STATES.warn.color)}${line(ind.alert, INDICATOR_STATES.alert.color)}<polyline fill="none" stroke="var(--accent)" stroke-width="2" points="${v.map((p, i) => `${x(days[i]).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')}"/><circle cx="${x(days.at(-1)).toFixed(1)}" cy="${y(v.at(-1).value).toFixed(1)}" r="4" fill="var(--accent)"/></svg>`);
}

export async function renderIndicators(outer, reg, role) {
  const host = document.createElement('div');
  outer.replaceChildren(host);
  const editable = can(role, 'editor');
  let list = await api.get(`/api/registers/${reg.id}/indicators`);
  const dir = await getDirectory();
  const reload = async () => {
    list = await api.get(`/api/registers/${reg.id}/indicators`);
    draw();
  };
  const byId = (id) => list.find((x) => x.id === id);
  const limits = (ind) => {
    const sign = ind.direction === 'down' ? '≤' : '≥';
    return [Number.isFinite(ind.warn) ? `${t('To watch')} ${sign} ${num(ind.warn)}` : '', Number.isFinite(ind.alert) ? `${t('Alert')} ${sign} ${num(ind.alert)}` : ''].filter(Boolean).join(' · ');
  };

  function draw() {
    const rows = list.map((ind) => ({ ind, ...indicatorState(ind) })).sort((a, b) => INDICATOR_STATES[b.state].rank - INDICATOR_STATES[a.state].rank || a.ind.name.localeCompare(b.ind.name));
    mount(host, html`<div class="toolbar"><p class="muted" style="margin:0;flex:1;min-width:240px">${t('Figures that show a risk growing before it happens. The person in charge is told when a threshold is crossed. Monitoring tools can send values with an access token.')}</p>${editable ? html`<button class="btn primary" id="add-ind">${t('+ New indicator')}</button>` : ''}</div>
      ${rows.length
        ? html`<div class="cards">${rows.map(({ ind, state: s, last, late }) => {
            const risk = reg.risks.find((r) => r.id === ind.risk_id);
            return html`<div class="card ind-card"><div class="card-head"><h3>${ind.name}</h3>${indicatorBadge(s)}</div>
              <div class="ind-v">${last ? valueText(ind, last.value) : '—'}</div>${spark(ind)}
              <div class="small muted">${last ? t('on {date}', { date: t.date(last.day) }) : ''}${late ? html` <span class="tag amber">${t('value expected')}</span>` : ''}</div>
              <div class="small muted">${limits(ind)}</div>
              ${risk ? html`<div class="small"><a href="#/registers/${reg.id}/risks/${risk.id}">${risk.ref} ${risk.title}</a></div>` : ''}
              <div class="actions" style="margin-top:8px">${editable || ind.owner_id === state.user.id ? html`<button class="btn btn-sm" data-value="${ind.id}">${t('Enter a value')}</button>` : ''}<button class="btn btn-sm" data-values="${ind.id}">${t('Values')}</button>${editable ? html`<button class="btn btn-sm" data-edit="${ind.id}">${t('Edit')}</button>` : ''}</div></div>`;
          })}</div>`
        : html`<div class="card empty"><h3>${t('No indicators yet')}</h3><p>${t('For example: share of systems patched on time, failed payments a day, staff turnover, days since the last restore test.')}</p></div>`}`);
  }

  async function edit(ind = null) {
    const remove = async () => ((await confirmBox(t('Delete this indicator and its values?'), { okLabel: t('Delete'), danger: true })) ? (await api.del(`/api/indicators/${ind.id}`), true) : false);
    const out = await modal({
      title: ind ? ind.name : t('New indicator'),
      wide: true,
      body: html`<form id="if"><label class="field"><span>${t('Name')} <span class="req">*</span></span><input type="text" name="name" required maxlength="200" value="${ind?.name ?? ''}"></label>
        <div class="grid2"><label class="field"><span>${t('Unit')}</span><input type="text" name="unit" maxlength="30" value="${ind?.unit ?? ''}" placeholder="%"></label>
        <label class="field"><span>${t('Direction')}</span><select name="direction">${Object.entries(DIRECTIONS).map(([k, l]) => html`<option value="${k}" ${ind?.direction === k ? 'selected' : ''}>${t(l)}</option>`)}</select></label>
        <label class="field"><span>${t('To watch from')}</span><input type="number" step="any" name="warn" value="${ind?.warn ?? ''}"></label>
        <label class="field"><span>${t('Alert from')}</span><input type="number" step="any" name="alert" value="${ind?.alert ?? ''}"></label>
        <label class="field"><span>${t('Person in charge')}</span><select name="owner_id"><option value="">—</option>${dir.users.map((u) => html`<option value="${u.id}" ${u.id === ind?.owner_id ? 'selected' : ''}>${u.display_name}</option>`)}</select></label>
        <label class="field"><span>${t('A value is expected every (days)')}</span><input type="number" min="1" max="400" name="every" value="${ind?.every ?? ''}"></label></div>
        <label class="field"><span>${t('Risk')}</span><select name="risk_id"><option value="">${t('The register as a whole')}</option>${reg.risks.map((r) => html`<option value="${r.id}" ${r.id === ind?.risk_id ? 'selected' : ''}>${r.ref} ${r.title}</option>`)}</select></label>
        <label class="field"><span>${t('How it is measured')}</span><textarea name="help" rows="2">${ind?.help ?? ''}</textarea></label></form>
        ${ind ? html`<p class="help">${t('To send values from another tool:')} <code>POST /api/indicators/${ind.id}/values</code></p>` : ''}`,
      actions: [...(ind ? [{ label: t('Delete'), kind: 'danger', value: remove }] : []), { label: t('Cancel'), value: () => null }, {
        label: t('Save'), kind: 'primary', value: (root) => {
          const f = $('#if', root);
          if (!f.reportValidity()) return false;
          return ind ? api.put(`/api/indicators/${ind.id}`, formData(f)) : api.post(`/api/registers/${reg.id}/indicators`, formData(f));
        },
      }],
    });
    if (out) await reload();
  }

  async function enter(ind) {
    const today = new Date().toISOString().slice(0, 10);
    const out = await modal({
      title: ind.name,
      body: html`<form id="vf">${ind.help ? html`<p class="small muted">${ind.help}</p>` : ''}<label class="field"><span>${t('Value')}${ind.unit ? ` (${ind.unit})` : ''}</span><input type="number" step="any" name="value" required></label>
        <label class="field"><span>${t('Date')}</span><input type="date" name="day" value="${today}" max="${today}" required></label><label class="field"><span>${t('Comment')}</span><input type="text" name="note" maxlength="500"></label></form>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Save'), kind: 'primary', value: (root) => ($('#vf', root).reportValidity() ? api.post(`/api/indicators/${ind.id}/values`, formData($('#vf', root))) : false) }],
    });
    if (out) await reload();
  }

  async function values(ind) {
    const mine = editable || ind.owner_id === state.user.id;
    await modal({
      title: ind.name,
      body: ind.values.length
        ? html`<table class="data"><thead><tr><th>${t('Date')}</th><th class="right">${t('Value')}</th><th>${t('Comment')}</th><th></th></tr></thead><tbody>${[...ind.values].reverse().map((v) => html`<tr><td class="nowrap">${t.date(v.day)}</td><td class="right">${num(v.value)}</td><td class="small">${v.note} <span class="muted">${v.by_name ?? ''}</span></td><td>${mine ? html`<button type="button" class="link" data-rm="${v.day}" aria-label="${t('Remove')}">✕</button>` : ''}</td></tr>`)}</tbody></table>`
        : html`<p class="muted">${t('No value yet')}</p>`,
      actions: [{ label: t('Close'), value: () => null }],
      onMount: (root) =>
        on(root, 'click', '[data-rm]', async (e, b) => {
          try {
            await api.del(`/api/indicators/${ind.id}/values/${b.dataset.rm}`);
            b.closest('tr').remove();
          } catch (x) {
            toast(x.message, 'error');
          }
        }),
    });
    await reload();
  }

  on(host, 'click', '#add-ind', () => edit());
  on(host, 'click', '[data-edit]', (e, b) => edit(byId(b.dataset.edit)));
  on(host, 'click', '[data-value]', (e, b) => enter(byId(b.dataset.value)));
  on(host, 'click', '[data-values]', (e, b) => values(byId(b.dataset.values)));
  draw();
}
