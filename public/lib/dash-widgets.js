// The dashboard widgets: each one draws itself from the same portfolio rows. Elements with data-f / data-v
// filter the whole dashboard when clicked; a widget keeps showing every value of the dimension it filters,
// with the chosen one marked.
import { html, raw, esc, chip, textOn, fmtDate } from './dom.js';
import { t } from './i18n.js';
import { avatar, timeAgo } from './shell.js';
import { heatmapGrid } from '/core/engine.js';
import { heatmapCounts, currentResult, formatScore, formatMoney } from '/core/stats.js';
import { riskTasks } from '/core/mindmaps.js';
import { N_ } from '/core/i18n.js';
import { connectorById } from '/core/connectors.js';
import { EVENT_ACTIONS, EVENT_ENTITIES } from '/core/eventlog.js';
import { badge, sourceState } from './connect-ui.js';
import { COMMON } from '/core/money.js';
import { INDICATOR_STATES } from '/core/indicators.js';
import { SEVERITIES } from '/core/questionnaire.js';
import { CONTRACT_STATES, EXIT_PLANS, TIERS } from '/core/suppliers.js';
import { COMPLIANCE_STATES } from '/core/compliance.js';
import { METRICS, byLevel, byCategory, byOwner, byThreat, byControl, byAsset, topRows, actionRows, reviewRows, waitingOn, metricValue, trendSeries, byCommon, exposureOf, contractRows, findingRows, incidentRows, sharedRows } from '/core/portfolio.js';

const ALERT = new Set(['above', 'untreated', 'lateActions', 'overdueReviews', 'newVulns', 'suppliersLate', 'contracts', 'decisions', 'incidents', 'reassess']);
const leftText = (x) => Object.entries(x.left).map(([cur, v]) => formatMoney(v, cur, t)).join(', ');
const riskHref = (x) => `#/registers/${x.reg.id}/risks/${x.r.id}`;
const riskLink = (x) => html`<a href="${riskHref(x)}"><b>${x.r.ref}</b> ${x.r.title}</a>`;
const noSuppliers = () => html`<p class="small muted">${t('No suppliers yet')}. <a href="#/suppliers">${t('Open the suppliers')}</a></p>`;
const none = (text) => html`<p class="small muted">${text}</p>`;
export const tasksOf = (x) => riskTasks(x.r, x.reg.methodology, t);

/** Horizontal bars that filter: one hue, the value at the end; the part above appetite in the tooltip. */
function bars(list, dim, sel, { max = 8, color = null, note = null } = {}) {
  const shown = list.slice(0, max);
  const top = Math.max(1, ...shown.map((x) => x.n));
  return html`<ul class="hbars">${shown.map((x) => {
    const on = sel !== undefined && sel === x.id;
    return html`<li><button type="button" class="hbar ${sel !== undefined && !on ? 'dim' : ''}" data-f="${dim}" data-v="${x.id}" data-l="${x.label}" aria-pressed="${on}" title="${note ? note(x) : x.label}">
      <span class="hb-l">${x.icon ? `${x.icon} ` : ''}${x.label}</span><span class="hb-t"><span class="hb-f" style="width:${(100 * x.n) / top}%${color ? `;background:${color(x)}` : ''}"></span></span><span class="hb-n">${x.n}</span></button></li>`;
  })}</ul>${list.length > max ? html`<p class="small muted">${t('and {n} more', { n: list.length - max })}</p>` : ''}`;
}
const aboveNote = (x) => t('{label}: {n} risks, {above} above appetite', { label: x.label, n: x.n, above: x.above });

// ---------- each widget: (widget, ctx) => html. ctx: { rows(dim), sel(dim), data, me } ----------
export const DRAW = {
  metrics(w, c) {
    const ids = w.settings.metrics?.length ? w.settings.metrics : ['risks', 'above', 'lateActions', 'mine'];
    return html`<div class="dkpis">${ids.map((id) => {
      if (id === 'exposure') {
        const x = exposureOf(c.rows(), c.data.comparison);
        const more = Object.keys(x.left).length;
        return html`<button type="button" class="dkpi" data-metric="exposure" title="${more ? t('Not included, for want of an exchange rate: {list}', { list: leftText(x) }) : ''}"><span class="v">${x.count ? formatMoney(x.total, x.currency, t) : '—'}${more ? ' +' : ''}</span><span class="l">${t(METRICS.exposure)}</span></button>`;
      }
      const n = metricValue(id, c.rows(), c.calc);
      return html`<button type="button" class="dkpi ${ALERT.has(id) && n ? 'alert' : ''}" data-metric="${id}"><span class="v">${ALERT.has(id) && n ? html`<span aria-hidden="true">▲ </span>` : ''}${t.num(n)}</span><span class="l">${t(METRICS[id])}</span></button>`;
    })}</div>`;
  },

  heatmap(w, c) {
    const rows = c.rows('cell');
    const withAxes = c.data.registers.filter((r) => heatmapGrid(r.methodology));
    const reg = withAxes.find((r) => r.id === w.register) ?? [...withAxes].sort((a, b) => rows.filter((x) => x.reg.id === b.id).length - rows.filter((x) => x.reg.id === a.id).length)[0];
    if (!reg) return none(t('No register uses a methodology with a likelihood by impact matrix.'));
    const g = heatmapGrid(reg.methodology);
    const which = w.settings.which ?? 'current';
    // "Current" is the residual result when rated, else the inherent one.
    const risks = rows.filter((x) => x.reg.id === reg.id).map((x) => (which === 'current' ? { ...x.r, inherent_result: currentResult(x.r) } : x.r));
    const counts = heatmapCounts(reg.methodology, risks, which === 'residual' ? 'residual' : 'inherent');
    const sel = c.sel('cell');
    return html`<p class="small muted">${reg.name} · ${{ current: t('Current risk'), inherent: t('Inherent risk'), residual: t('Residual risk') }[which]}</p>
      <div class="dheat" style="grid-template-columns:minmax(60px,auto) repeat(${g.cols.length},minmax(30px,1fr))">
      ${[...g.rows.keys()].reverse().map((li) => html`<div class="ax" title="${g.rows[li].label}">${g.rows[li].label}</div>${g.cols.map((col, ii) => {
        const refs = counts[li][ii];
        const band = g.grid[li][ii].band;
        const color = band?.color ?? '#cccccc';
        const label = `${g.rows[li].label} × ${col.label}`;
        return html`<button type="button" class="dcell ${refs.length ? '' : 'zero'} ${sel === `${reg.id}:${li}:${ii}` ? 'sel' : ''}" style="background:${color};color:${textOn(color)}" ${refs.length ? '' : 'disabled'} data-f="cell" data-v="${reg.id}:${li}:${ii}" data-l="${label}" data-reg="${reg.id}" data-refs="${refs.join(',')}" aria-label="${label}: ${refs.length}" title="${label} · ${band?.label ?? ''}${refs.length ? ` — ${refs.join(', ')}` : ''}">${refs.length || ''}</button>`;
      })}`)}
      <div></div>${g.cols.map((col) => html`<div class="axb" title="${col.label}">${col.label}</div>`)}</div>
      <p class="small muted">↑ ${g.axes.likelihood.label} · → ${g.axes.impact.label}${g.modified.length ? html`<br>${t('Placed before adjustment by: {names}. The level of each risk includes it.', { names: g.modified.join(', ') })}` : ''}</p>`;
  },

  levels(w, c) {
    const list = byLevel(c.rows('level'), w.settings.which ?? 'current').map((x) => ({ ...x, label: x.shared ? t('{level} (level {n} of {count})', { level: x.label, n: x.rank, count: x.of }) : x.label || t('Not assessed') }));
    return list.some((x) => x.n) ? bars(list, 'level', c.sel('level'), { max: 12, color: (x) => x.color }) : none(t('No risks yet.'));
  },

  // One scale for every method: the step, the number of risks, and the registers they come from.
  common(w, c) {
    const list = byCommon(c.rows('common'));
    if (!list.some((x) => x.n)) return none(t('No risks yet.'));
    const step = (n) => COMMON.find((s) => s.n === n);
    const items = list.map((x) => ({ ...x, id: x.step ? String(x.step) : '', label: x.step ? `${x.step} · ${t(step(x.step).label)}` : t('Not assessed') }));
    const note = (x) => `${x.label}: ${x.registers.map((r) => `${r.name} ${r.n}`).join(', ')}`;
    const regs = new Set(c.rows('common').map((x) => x.reg.methodology.id)).size;
    return html`${bars(items, 'common', c.sel('common'), { color: (x) => step(x.step)?.color ?? '#b8c0cc', note })}
      <p class="small muted">${t.n(regs, '{n} method on one scale.', '{n} methods on one scale.')}${c.me.role === 'admin' ? html` <a href="#/admin/comparison">${t('Adjust the scale')}</a>` : ''}</p>`;
  },

  exposure(w, c) {
    const x = exposureOf(c.rows(), c.data.comparison);
    if (!x.count) return none(t('Risks rated with a quantitative method, such as FAIR or Basel, add up here in money.'));
    const max = Math.max(1, ...x.parts.map((p) => p.value ?? 0));
    const limit = w.settings.count ?? 6;
    return html`<div class="dkpis"><div class="dkpi"><span class="v">${formatMoney(x.total, x.currency, t)}</span><span class="l">${t('Expected yearly loss today')}</span></div>${x.before > x.total * 1.005 ? html`<div class="dkpi"><span class="v">${formatMoney(x.before, x.currency, t)}</span><span class="l">${t('Before treatment')}</span></div>` : ''}</div>
      <ul class="hbars">${x.parts.slice(0, limit).map((p) => html`<li><a class="hbar" href="#/registers/${p.id}" title="${t.n(p.n, '{n} risk rated in money', '{n} risks rated in money')}"><span class="hb-l">${p.name}</span><span class="hb-t"><span class="hb-f" style="width:${(100 * (p.value ?? 0)) / max}%"></span></span><span class="hb-n" style="width:auto;white-space:nowrap">${p.value === null ? formatMoney(p.mean, p.currency, t) : formatMoney(p.value, x.currency, t)}</span></a></li>`)}</ul>
      ${x.parts.length > limit ? html`<p class="small muted">${t('and {n} more', { n: x.parts.length - limit })}</p>` : ''}
      ${Object.keys(x.left).length ? html`<p class="note warn small">${t('Not included, for want of an exchange rate: {list}', { list: leftText(x) })}${c.me.role === 'admin' ? html` <a href="#/admin/comparison">${t('Enter it')}</a>` : ''}</p>` : ''}
      <p class="small muted">${t('Sum of the expected losses of open risks. Risks rated without amounts are not in it.')}</p>`;
  },

  categories(w, c) {
    const list = byCategory(c.rows('category'), t);
    return list.length ? bars(list, 'category', c.sel('category'), { note: aboveNote }) : none(t('No risks yet.'));
  },
  threats(w, c) {
    const list = byThreat(c.rows('threat'), t);
    return list.length ? bars(list, 'threat', c.sel('threat'), { max: w.settings.count ?? 8, note: aboveNote }) : none(t('Threats appear once risks have an analysis map or come from the library.'));
  },
  owners(w, c) {
    const list = byOwner(c.rows('owner'), t);
    return list.length ? bars(list, 'owner', c.sel('owner'), { max: w.settings.count ?? 8, note: aboveNote }) : none(t('No risks yet.'));
  },

  top(w, c) {
    const list = topRows(c.rows()).slice(0, w.settings.count ?? 7);
    return list.length
      ? html`<ul class="dlist">${list.map((x) => html`<li><div>${riskLink(x)}<span class="dsub">${[x.reg.name, x.ownerName || t('Unassigned')].join(' · ')}</span></div><span class="nowrap">${chip(currentResult(x.r).band)} <span class="small muted">${formatScore(x.reg.methodology, currentResult(x.r), t)}</span></span></li>`)}</ul>`
      : none(t('No assessed risk yet.'));
  },

  mywork(w, c) {
    const list = waitingOn(c.rows(), c.me.id, tasksOf);
    const max = w.settings.count ?? 8;
    return list.length
      ? html`<ul class="dlist">${list.slice(0, max).map((x) => html`<li><span class="st ${x.urgent ? 'alert' : 'todo'}" aria-hidden="true">${x.urgent ? '!' : ''}</span><div style="flex:1">${riskLink(x.row)}
          <span class="dsub">${[x.row.reg.name, x.open.length ? t('next: {task}', { task: x.open[0].label.toLowerCase() }) : ''].filter(Boolean).join(' · ')}</span>
          ${x.acts.slice(0, 3).map((a) => actionLine(a, c))}</div></li>`)}</ul>${list.length > max ? html`<p class="small muted">${t('and {n} more', { n: list.length - max })}</p>` : ''}`
      : none(t('Nothing waits on you. Risks you own and actions assigned to you appear here.'));
  },

  actions(w, c) {
    const all = actionRows(c.rows());
    if (!all.length) return none(t('No treatment action yet. Add some from a risk’s analysis map.'));
    const parts = [['done', t('Done'), 'ok', '✓'], ['in progress', t('In progress'), 'run', '◐'], ['planned', t('Planned'), 'plan', '○'], ['late', t('Overdue'), 'late', '!']].map(([k, l, cls, g]) => ({ k, l, cls, g, n: all.filter((x) => x.state === k).length }));
    const next = all.filter((x) => x.state !== 'done').sort((a, b) => Number(b.late) - Number(a.late) || (a.a.due || '9').localeCompare(b.a.due || '9')).slice(0, w.settings.count ?? 5);
    return html`<div class="seg-bar" role="img" aria-label="${parts.map((p) => `${p.l}: ${p.n}`).join(', ')}">${parts.filter((p) => p.n).map((p) => html`<span class="sg-${p.cls}" style="flex:${p.n}" title="${p.l}: ${p.n}"></span>`)}</div>
      <div class="seg-key small">${parts.map((p) => html`<span><i class="sg-${p.cls}" aria-hidden="true">${p.g}</i>${p.l} <b>${p.n}</b></span>`)}</div>
      ${next.length ? html`<ul class="dlist">${next.map((x) => html`<li><div style="flex:1">${actionLine(x, c)}<span class="dsub">${riskLink(x.row)}</span></div></li>`)}</ul>` : html`<p class="note small">✓ ${t('Every action is done.')}</p>`}`;
  },

  reviews(w, c) {
    const list = reviewRows(c.rows()).slice(0, w.settings.count ?? 6);
    return list.length
      ? html`<ul class="dlist">${list.map((x) => html`<li><div>${riskLink(x.row)}<span class="dsub ${x.late ? 'late' : ''}">${x.late ? t('Overdue since {date}', { date: fmtDate(x.date) }) : fmtDate(x.date)}</span></div></li>`)}</ul>`
      : none(t('No review is scheduled.'));
  },

  assets(w, c) {
    const list = byAsset(c.rows('asset')).slice(0, w.settings.count ?? 8);
    const sel = c.sel('asset');
    return list.length
      ? html`<ul class="dlist">${list.map((x) => html`<li class="${sel && sel !== x.id ? 'dim' : ''}"><div style="flex:1"><button type="button" class="link" data-f="asset" data-v="${x.id}" data-l="${x.label}" aria-pressed="${sel === x.id}">${x.label}</button><span class="dsub">${t('{n} risks, {above} above appetite', { n: x.n, above: x.above })} · <a href="#/assets/${x.register}/a/${x.id}">${t('Open')}</a></span></div>${x.worst ? chip(x.worst) : ''}</li>`)}</ul>`
      : none(t('Link assets to risks to see which ones are the most exposed.'));
  },

  controls(w, c) {
    const list = byControl(c.rows('control'), t).slice(0, w.settings.count ?? 6);
    const sel = c.sel('control');
    return list.length
      ? html`<ul class="dlist">${list.map((x) => html`<li class="${sel && sel !== x.id ? 'dim' : ''}"><div style="flex:1"><button type="button" class="link" data-f="control" data-v="${x.id}" data-l="${x.label}" aria-pressed="${sel === x.id}">${x.label}</button>
          <span class="dsub">${t.n(x.n, 'Treats {n} risk', 'Treats {n} risks')} (${x.refs.slice(0, 4).join(', ')}${x.refs.length > 4 ? '…' : ''})</span></div><span class="small nowrap">${t('{done} of {n} done', { done: x.done, n: x.total })}</span></li>`)}</ul>`
      : none(t('Controls appear here once risks have treatment actions.'));
  },

  vulns(w, c) {
    const list = c.rows().filter((x) => c.data.newVulns[x.r.id]).sort((a, b) => c.data.newVulns[b.r.id] - c.data.newVulns[a.r.id]);
    return list.length
      ? html`<ul class="dlist">${list.slice(0, w.settings.count ?? 6).map((x) => html`<li><div style="flex:1"><a href="${riskHref(x)}?weak=1"><b>${x.r.ref}</b> ${x.r.title}</a><span class="dsub">${x.reg.name}</span></div><span class="tag amber">${t.n(c.data.newVulns[x.r.id], '{n} new', '{n} new')}</span></li>`)}</ul>`
      : html`<p class="small muted">${t('No new vulnerability to review.')} <a href="#/library?view=vulns">${t('Vulnerability database')}</a></p>`;
  },

  sources(w, c) {
    const list = c.data.sources ?? [];
    return list.length
      ? html`<ul class="dlist">${list.map((s) => html`<li>${badge(connectorById.get(s.kind), 'sm')}<div style="flex:1;min-width:0"><a href="#/assets/${s.register_id}"><b>${s.name}</b></a> ${s.enabled ? '' : html`<span class="tag amber">${t('Paused')}</span>`}<span class="dsub">${t.n(s.assets, '{n} asset', '{n} assets')} · ${s.register_name}</span><div data-sync="${s.id}">${sourceState(s)}</div>${s.missing ? html`<a class="small" href="#/assets/${s.register_id}?missing=1">⚠ ${t('{n} no longer there', { n: s.missing })}</a>` : ''}</div></li>`)}</ul>`
      : html`<p class="small muted">${t('No asset platform is connected.')}${c.me.role === 'admin' ? html` <a href="#/admin/integrations">${t('Connect a platform')}</a>` : ''}</p>`;
  },

  events(w, c) {
    const e = c.data.events;
    if (!e) return none(t('Only administrators see the event log.'));
    return html`<p class="small"><a href="#/admin/events"><b>${t.num(e.week)}</b> ${t('events in 7 days')}</a> · <a href="#/admin/events?severity=warning"><b>${t.num(e.warnings)}</b> ${t('warnings')}</a> · <a href="#/admin/events?severity=error"><b>${t.num(e.errors)}</b> ${t('errors')}</a></p>
      ${e.items.length
        ? html`<ul class="dlist">${e.items.slice(0, w.settings.count ?? 6).map((x) => html`<li><span class="tag ${x.severity === 'error' ? 'red' : 'amber'}">${x.severity === 'error' ? '‼' : '!'}</span><div style="flex:1;min-width:0"><b>${t(EVENT_ACTIONS[x.action] ?? x.action)}</b> · ${t(EVENT_ENTITIES[x.entity] ?? x.entity)}${x.summary ? html` <span class="small">${x.summary}</span>` : ''}<span class="dsub">${[x.actor ?? (x.entity === 'auth' ? x.entity_id : ''), timeAgo(x.at)].filter(Boolean).join(' · ')}</span></div></li>`)}</ul>`
        : none(t('Nothing to look at in the last 7 days.'))}`;
  },

  indicators(w, c) {
    const names = new Map(c.data.registers.map((r) => [r.id, r.name]));
    const only = c.filters.register?.value || w.register;
    const list = (c.data.indicators ?? []).filter((x) => !only || x.register_id === only).sort((a, b) => INDICATOR_STATES[b.state].rank - INDICATOR_STATES[a.state].rank || Number(b.late) - Number(a.late) || a.name.localeCompare(b.name));
    const max = w.settings.count ?? 6;
    return list.length
      ? html`<ul class="dlist">${list.slice(0, max).map((x) => html`<li><div style="flex:1;min-width:0"><a href="#/registers/${x.register_id}?view=indicators"><b>${x.name}</b></a><span class="dsub">${names.get(x.register_id) ?? ''}${x.late ? ` · ${t('value expected')}` : ''}</span></div>
          <span class="nowrap">${x.last ? html`<b>${t.num(x.last.value)}</b>${x.unit ? ` ${x.unit}` : ''} ` : ''}<span class="tag ${{ alert: 'red', warn: 'amber', ok: 'green', none: '' }[x.state]}">${t(INDICATOR_STATES[x.state].label)}</span></span></li>`)}</ul>${list.length > max ? html`<p class="small muted">${t('and {n} more', { n: list.length - max })}</p>` : ''}`
      : none(t('No indicator yet. Add some in the Indicators tab of a register.'));
  },

  compliance(w, c) {
    const names = new Map(c.data.registers.map((r) => [r.id, r.name]));
    const only = c.filters.register?.value || w.register;
    const list = (c.data.compliance ?? []).filter((x) => !only || x.register_id === only);
    const parts = ['implemented', 'partial', 'planned', 'none', 'failed'];
    return list.length
      ? html`<ul class="dlist">${list.map((x) => html`<li><div style="flex:1;min-width:0"><a href="#/registers/${x.register_id}?view=compliance&framework=${x.framework}"><b>${x.name}</b></a><span class="dsub">${names.get(x.register_id) ?? ''}</span>
          <div class="seg-bar thin" role="img" aria-label="${parts.map((k) => `${t(COMPLIANCE_STATES[k].label)}: ${x.counts[k]}`).join(', ')}">${parts.filter((k) => x.counts[k]).map((k) => html`<span style="flex:${x.counts[k]};background:${COMPLIANCE_STATES[k].color}" title="${t(COMPLIANCE_STATES[k].label)}: ${x.counts[k]}"></span>`)}</div></div>
          <span class="nowrap"><b>${x.score === null ? '—' : t.num(x.score / 100, { style: 'percent' })}</b></span></li>`)}</ul>`
      : none(t('No register follows a framework yet. Choose one in the Compliance tab of a register.'));
  },

  suppliers(w, c) {
    if (!c.data.suppliers?.length) return noSuppliers();
    const list = [...c.suppliers('supplier')].sort((a, b) => (a.tier ?? 9) - (b.tier ?? 9) || b.gaps.length - a.gaps.length);
    const max = w.settings.count ?? 6;
    const sel = c.sel('supplier');
    return list.length
      ? html`<ul class="dlist">${list.slice(0, max).map((s) => html`<li class="${sel && sel !== s.id ? 'dim' : ''}"><div style="flex:1;min-width:0"><a href="#/suppliers/${s.id}"><b>${s.name}</b></a>
          <span class="dsub">${s.gaps.length ? html`${s.gaps.slice(0, 2).map((g) => html`<span class="${g.level === 'alert' ? 'late' : ''}">${g.level === 'alert' ? '‼ ' : ''}${g.text}</span><br>`)}` : `${t('Exit plan')}: ${t(EXIT_PLANS[s.exit_plan]).toLowerCase()}`}</span></div>
          <span class="chip" style="background:${TIERS[s.tier]?.color ?? '#5b6472'};color:#fff">${TIERS[s.tier] ? t(TIERS[s.tier].label) : t('Not known')}</span></li>`)}</ul>${list.length > max ? html`<p class="small"><a href="#/suppliers">${t('See all {n} suppliers', { n: list.length })}</a></p>` : ''}`
      : none(t('No supplier is tied to these risks.'));
  },

  dependence(w, c) {
    if (!c.data.suppliers?.length) return noSuppliers();
    const list = c.suppliers('supplier').map((s) => ({ id: s.id, label: s.name, n: s.services.length, top: s.services.filter((x) => x.top).length, risks: s.risks.length })).filter((x) => x.n).sort((a, b) => b.n - a.n || b.top - a.top);
    return list.length
      ? html`${bars(list, 'supplier', c.sel('supplier'), { max: w.settings.count ?? 8, note: (x) => t('{label}: {n} services and data sets rely on it, {top} of the highest value; {risks} risks', { label: x.label, n: x.n, top: x.top, risks: x.risks }) })}<p class="small muted">${t('Services and data that stop or suffer when the supplier fails.')}</p>`
      : none(t('Link suppliers to the assets they provide to see what relies on them.'));
  },

  contracts(w, c) {
    if (!c.data.suppliers?.length) return noSuppliers();
    const list = contractRows(c.suppliers());
    const max = w.settings.count ?? 6;
    return list.length
      ? html`<ul class="dlist">${list.slice(0, max).map((x) => html`<li><div style="flex:1;min-width:0"><a href="#/suppliers/${x.s.id}"><b>${x.c.title}</b></a><span class="dsub">${x.s.name}</span></div><span class="nowrap small"><span class="st-badge" style="--c:${CONTRACT_STATES[x.state].color}">${x.state === 'running' ? '' : `${t(CONTRACT_STATES[x.state].label)} · `}${fmtDate(x.decide)}</span></span></li>`)}</ul>${list.length > max ? html`<p class="small muted">${t('and {n} more', { n: list.length - max })}</p>` : ''}`
      : none(t('No contract with an end date.'));
  },

  findings(w, c) {
    if (!c.data.suppliers?.length) return noSuppliers();
    const list = findingRows(c.suppliers());
    const max = w.settings.count ?? 6;
    return list.length
      ? html`<ul class="dlist">${list.slice(0, max).map(({ f, s, late }) => html`<li><div style="flex:1;min-width:0"><a href="#/suppliers/${s.id}"><b>${f.text}</b></a><span class="dsub">${s.name}${f.due ? html` · <span class="${late ? 'late' : ''}">${late ? '‼ ' : ''}${fmtDate(f.due)}</span>` : ''}</span></div><span class="st-badge" style="--c:${SEVERITIES[f.severity].color}">${t(SEVERITIES[f.severity].label)}</span></li>`)}</ul>${list.length > max ? html`<p class="small muted">${t('and {n} more', { n: list.length - max })}</p>` : ''}`
      : none(t('No supplier has anything to fix.'));
  },

  incidents(w, c) {
    if (!c.data.suppliers?.length) return noSuppliers();
    const mine = c.suppliers();
    const again = mine.filter((s) => s.reassess?.length);
    const list = incidentRows(mine);
    const max = w.settings.count ?? 6;
    return list.length || again.length
      ? html`${again.length ? html`<p class="small"><b>${t('To assess again')}:</b> ${again.slice(0, 5).map((s, i) => html`${i ? ', ' : ''}<a href="#/suppliers/${s.id}">${s.name}</a>`)}${again.length > 5 ? ` ${t('and {n} more', { n: again.length - 5 })}` : ''}</p>` : ''}
        <ul class="dlist">${list.slice(0, max).map(({ x, s }) => html`<li><div style="flex:1;min-width:0"><a href="#/suppliers/${s.id}"><b>${x.title}</b></a><span class="dsub">${s.name} · ${fmtDate(x.date)}${x.status === 'open' ? html` · <span class="late">${t('Going on')}</span>` : ''}</span></div><span class="st-badge" style="--c:${SEVERITIES[x.severity].color}">${t(SEVERITIES[x.severity].label)}</span></li>`)}</ul>${list.length > max ? html`<p class="small muted">${t('and {n} more', { n: list.length - max })}</p>` : ''}`
      : none(t('No supplier incident in the last 12 months.'));
  },

  shared(w, c) {
    if (!c.data.suppliers?.length) return noSuppliers();
    const list = sharedRows(c.suppliers(), t);
    const max = w.settings.count ?? 6;
    return html`${list.length
      ? html`<ul class="dlist">${list.slice(0, max).map((g) => html`<li><div style="flex:1;min-width:0"><b>${g.name}</b><span class="dsub">${g.suppliers.map((s, i) => html`${i ? ', ' : ''}<a href="#/suppliers/${s.id}">${s.name}</a>`)}</span></div><span class="small nowrap">${g.kind === 'country' ? `${t('Country')} · ` : ''}${t.n(g.suppliers.length, '{n} supplier', '{n} suppliers')}</span></li>`)}</ul>${list.length > max ? html`<p class="small muted">${t('and {n} more', { n: list.length - max })}</p>` : ''}`
      : none(t('No company or country in common. Record the subcontractors of your suppliers to find out.'))}<p class="small"><a href="#/supplier-links">${t('What your suppliers have in common')}</a></p>`;
  },

  registers(w, c) {
    const regs = c.data.registers.map((reg) => ({ reg, rows: c.rows('register').filter((x) => x.reg.id === reg.id) }));
    const sel = c.sel('register');
    return regs.length
      ? html`<ul class="dlist">${regs.map(({ reg, rows }) => {
          const levels = byLevel(rows).filter((x) => x.n);
          const acts = actionRows(rows);
          return html`<li class="${sel && sel !== reg.id ? 'dim' : ''}"><div style="flex:1;min-width:0"><button type="button" class="link" data-f="register" data-v="${reg.id}" data-l="${reg.name}" aria-pressed="${sel === reg.id}"><b>${reg.name}</b></button>
            <span class="dsub">${[t.n(rows.length, '{n} risk', '{n} risks'), acts.length ? t('{done} of {n} actions done', { done: acts.filter((x) => x.state === 'done').length, n: acts.length }) : ''].filter(Boolean).join(' · ')} · <a href="#/registers/${reg.id}">${t('Open')}</a></span>
            ${rows.length ? html`<div class="seg-bar thin" role="img" aria-label="${levels.map((l) => `${l.label || t('Not assessed')}: ${l.n}`).join(', ')}">${levels.map((l) => html`<span style="flex:${l.n};background:${l.color}" title="${l.label || t('Not assessed')}: ${l.n}"></span>`)}</div>` : ''}</div></li>`;
        })}</ul>`
      : none(t('No registers yet.'));
  },

  trend(w, c) {
    const regs = [...new Set(c.data.registers.map((r) => r.id))].filter((id) => !c.filters.register || c.filters.register.value === id).filter((id) => !w.register || id === w.register);
    const pts = trendSeries(c.data.trend, regs, w.settings.days ?? 90);
    if (pts.length < 2) return html`<p class="small muted">${t('The history starts today: CYPHER-Risk keeps one record a day. Come back tomorrow to see the trend.')}</p>${pts.length ? html`<p>${t('Today: {open} open risks, {above} above appetite.', { open: pts[0].open, above: pts[0].above })}</p>` : ''}`;
    return lineChart(pts, [{ k: 'open', label: t('Open risks'), color: '#257de0' }, { k: 'above', label: t('Above risk appetite'), color: '#f47230' }]);
  },

  activity(w, c) {
    const names = new Map(c.data.registers.map((r) => [r.id, r.name]));
    const VERB = { create: N_('{name} created {ref}'), update: N_('{name} updated {ref}'), delete: N_('{name} deleted {ref}'), comment: N_('{name} commented on {ref}'), analysis: N_('{name} worked on the analysis of {ref}'), weaknesses: N_('{name} reviewed vulnerabilities on {ref}') };
    const only = c.filters.register?.value || w.register;
    const list = c.data.activity.filter((a) => (!only || a.register_id === only) && VERB[a.action] && ['risk', 'comment', 'asset'].includes(a.entity)).slice(0, w.settings.count ?? 8);
    return list.length
      ? html`<ul class="dlist">${list.map((a) => {
          const reg = c.data.registers.find((r) => r.id === a.register_id);
          const hit = a.action !== 'delete' && reg?.risks.find((r) => r.id === a.entity_id);
          const text = t(VERB[a.action], { name: a.user_name ?? '', ref: String(a.summary ?? '').split(': ')[0].slice(0, 80) });
          return html`<li>${avatar(a.user_name ?? '?', a.user_id, 'sm')}<div style="flex:1;min-width:0">${hit ? html`<a href="#/registers/${reg.id}/risks/${hit.id}">${text}</a>` : text}<span class="dsub">${[names.get(a.register_id), timeAgo(a.at)].filter(Boolean).join(' · ')}</span></div></li>`;
        })}</ul>`
      : none(t('No activity yet.'));
  },

  map: () => html`<div data-map></div>`,

  note(w) {
    const text = w.settings.text ?? '';
    if (!text.trim()) return none(t('Empty note: choose Customize, then the pencil, to write it.'));
    // Escaped first; only web addresses become links.
    return raw(esc(text).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`).replace(/\n/g, '<br>'));
  },
};

/** A treatment action with its status, changed in place by its owner or people who may edit the risk. */
function actionLine({ a, row, late }, c) {
  const mine = a.owner_id === c.me.id || ['owner', 'editor'].includes(row.reg.myRole) || row.r.owner_id === c.me.id;
  const label = { planned: t('Planned'), 'in progress': t('In progress'), done: t('Done') };
  return html`<div class="act-line"><span>${a.title}${a.due ? html` <span class="small ${late ? 'late' : 'muted'}">${late ? t('Overdue since {date}', { date: fmtDate(a.due) }) : t('Due {date}', { date: fmtDate(a.due) })}</span>` : ''}${a.owner ? html` <span class="small muted">${a.owner}</span>` : ''}</span>
    ${mine ? html`<select data-action="${a.id}" data-risk="${row.r.id}" aria-label="${t('Status of {action}', { action: a.title })}">${Object.entries(label).map(([k, l]) => html`<option value="${k}" ${k === a.status ? 'selected' : ''}>${l}</option>`)}</select>` : html`<span class="tag">${label[a.status] ?? a.status}</span>`}</div>`;
}

// ---------- line chart: one axis, labels at the ends, crosshair and a table for screen readers ----------
const LW = 560;
const LH = 190;
const PAD = { l: 34, r: 14, t: 12, b: 24 };
export function lineChart(pts, series) {
  const max = Math.max(1, ...pts.flatMap((p) => series.map((s) => p[s.k])));
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000].find((s) => max / s <= 4) ?? Math.ceil(max / 4);
  const top = Math.ceil(max / step) * step;
  const x = (i) => PAD.l + (i * (LW - PAD.l - PAD.r)) / (pts.length - 1);
  const y = (v) => LH - PAD.b - (v * (LH - PAD.t - PAD.b)) / top;
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(t.locale, { day: 'numeric', month: 'short' });
  return html`<div class="lchart" data-line='${JSON.stringify({ pts, series })}'>
    <div class="seg-key small">${series.map((s) => html`<span><i class="lk" style="background:${s.color}" aria-hidden="true"></i>${s.label} <b>${pts.at(-1)[s.k]}</b></span>`)}</div>
    <div class="lwrap"><svg viewBox="0 0 ${LW} ${LH}" role="img" aria-label="${series.map((s) => t('{label}: from {a} to {b}', { label: s.label, a: pts[0][s.k], b: pts.at(-1)[s.k] })).join('; ')}">
      ${ticks.map((v) => html`<line x1="${PAD.l}" x2="${LW - PAD.r}" y1="${y(v)}" y2="${y(v)}" class="lgrid"/><text x="${PAD.l - 6}" y="${y(v) + 4}" text-anchor="end" class="ltick">${t.num(v)}</text>`)}
      <text x="${PAD.l}" y="${LH - 6}" class="ltick">${day(pts[0].day)}</text><text x="${LW - PAD.r}" y="${LH - 6}" text-anchor="end" class="ltick">${day(pts.at(-1).day)}</text>
      ${series.map((s) => html`<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[s.k]).toFixed(1)}`).join('')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(pts.length - 1)}" cy="${y(pts.at(-1)[s.k])}" r="4.5" fill="${s.color}" stroke="#fff" stroke-width="2"/>`)}
      <line class="lcross" y1="${PAD.t}" y2="${LH - PAD.b}" x1="0" x2="0" visibility="hidden"/></svg><div class="ltip" hidden></div></div>
    <details class="small"><summary>${t('Show as a table')}</summary><table class="data"><thead><tr><th>${t('Date')}</th>${series.map((s) => html`<th>${s.label}</th>`)}</tr></thead><tbody>${pts.slice(-30).reverse().map((p) => html`<tr><td>${day(p.day)}</td>${series.map((s) => html`<td>${p[s.k]}</td>`)}</tr>`)}</tbody></table></details></div>`;
}
/** Crosshair and tooltip of the line charts inside `host`. */
export function bindCharts(host) {
  for (const el of host.querySelectorAll('[data-line]')) {
    const { pts, series } = JSON.parse(el.dataset.line);
    const svg = el.querySelector('svg');
    const cross = el.querySelector('.lcross');
    const tip = el.querySelector('.ltip');
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) * LW) / r.width;
      const i = Math.max(0, Math.min(pts.length - 1, Math.round(((px - PAD.l) * (pts.length - 1)) / (LW - PAD.l - PAD.r))));
      const cx = PAD.l + (i * (LW - PAD.l - PAD.r)) / (pts.length - 1);
      cross.setAttribute('x1', cx);
      cross.setAttribute('x2', cx);
      cross.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.innerHTML = String(html`<b>${fmtDate(pts[i].day)}</b>${series.map((s) => html`<div><i class="lk" style="background:${s.color}"></i>${s.label} <b>${pts[i][s.k]}</b></div>`)}`);
      const left = (cx * r.width) / LW;
      tip.style.left = `${left > r.width / 2 ? left - tip.offsetWidth - 10 : left + 10}px`;
    });
    svg.addEventListener('pointerleave', () => {
      cross.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    });
  }
}
