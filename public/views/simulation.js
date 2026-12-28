// "What if": turn treatment actions on and off and see the levels, the cost, and the best choice for a budget.
import { html, mount, $, on, chip, toast } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { getComparison } from '../lib/money-ui.js';
import { Simulation, actionKey } from '/core/simulate.js';
import { formatMoney } from '/core/stats.js';
import { currencyOf } from '/core/money.js';
import { isMoneyModel } from '/core/engine.js';

/** The currency of action costs: the methodology's when it works in money, otherwise the organization's. */
export const costCurrency = async (method) => (isMoneyModel(method) ? currencyOf(method) : (await getComparison()).currency);

export async function renderSimulation(outer, reg) {
  const host = document.createElement('div');
  outer.replaceChildren(host);
  const method = reg.methodology;
  const currency = await costCurrency(method);
  const money = (x) => formatMoney(x, currency, t);
  const sim = new Simulation(method, reg.risks);
  const keys = (test) => new Set(sim.rows.flatMap((x) => x.actions.filter(test).map((a) => actionKey(x.r, a))));
  const done = keys((a) => a.status === 'done');
  let chosen = keys(() => true);
  let budget = '';
  if (!sim.rows.some((x) => x.actions.length)) {
    mount(host, html`<div class="card empty"><h3>${t('Nothing to simulate yet')}</h3><p>${t('Rate the inherent risk and add treatment actions to at least one risk: you can then see what each action changes and choose within a budget.')}</p></div>`);
    return;
  }
  const base = sim.run(done);

  function draw() {
    const s = sim.run(chosen);
    const share = s.weight[0] ? (s.weight[0] - s.weight[1]) / s.weight[0] : 0;
    const avoided = base.weight[1] - s.weight[1];
    mount(host, html`<div class="card"><h2>${t('What if we did these actions?')}</h2>
      <p class="muted small">${t('An estimate from the kind of each control, to compare choices. It changes nothing in the register.')}</p>
      <div class="toolbar"><button class="btn btn-sm" data-set="done">${t('Today (done only)')}</button><button class="btn btn-sm" data-set="all">${t('Everything planned')}</button><span style="flex:1"></span>
        <label class="auto-v" style="margin:0"><span>${t('Budget')} (${currency})</span> <input type="number" min="0" step="any" id="budget" value="${budget}"></label><button class="btn primary" id="best">${t('Best choice for this budget')}</button></div>
      <div class="kpis" style="margin-bottom:0">
        <div class="kpi"><div class="v">${money(s.cost)}</div><div class="l">${t('Cost of the actions chosen')}</div>${s.unpriced ? html`<div class="small txt-bad">${t.n(s.unpriced, '{n} action has no cost', '{n} actions have no cost')}</div>` : ''}</div>
        <div class="kpi"><div class="v">${s.above[1]}</div><div class="l">${t('Above risk appetite')}</div><div class="small muted">${t('{n} today', { n: base.above[1] })} · ${t('{n} without any action', { n: s.above[0] })}</div></div>
        <div class="kpi"><div class="v">${sim.money ? money(s.weight[1]) : t.num(-share, { style: 'percent', maximumFractionDigits: 0 })}</div><div class="l">${sim.money ? t('Expected yearly loss') : t('Overall risk, compared with no action')}</div>${sim.money ? html`<div class="small muted">${t('{n} today', { n: money(base.weight[1]) })}</div>` : ''}</div>
        ${sim.money && s.cost > 0 ? html`<div class="kpi"><div class="v">${t.num(avoided / s.cost, { maximumFractionDigits: 1 })}</div><div class="l">${t('Yearly loss avoided for each 1 {currency} spent', { currency })}</div></div>` : ''}
      </div></div>
      <div class="card"><div class="x-scroll"><table class="data"><thead><tr><th>${t('Risk')}</th><th>${t('Actions')}</th><th>${t('Without')}</th><th>${t('With')}</th></tr></thead><tbody>${s.rows.filter((x) => x.actions.length).map((x) => html`<tr><td style="min-width:180px"><a href="#/registers/${reg.id}/risks/${x.r.id}"><b>${x.r.ref}</b></a> ${x.r.title}</td>
        <td style="min-width:280px">${x.actions.map((a) => html`<label class="check small" style="margin:2px 0"><input type="checkbox" data-a="${actionKey(x.r, a)}" ${x.ids.has(a.id) ? 'checked' : ''}> <span>${a.title}${a.status === 'done' ? html` <span class="tag green">${t('Done')}</span>` : ''} <span class="muted">${Number.isFinite(a.cost) ? money(a.cost) : t('no cost')}</span></span></label>`)}</td>
        <td>${chip(x.before.band)}</td><td>${chip(x.after.band)}</td></tr>`)}</tbody></table></div></div>`);
  }

  on(host, 'change', '[data-a]', (e, c) => {
    const { a } = c.dataset;
    chosen[c.checked ? 'add' : 'delete'](a);
    const y = window.scrollY;
    draw();
    window.scrollTo(0, y);
    $(`[data-a="${CSS.escape(a)}"]`, host)?.focus({ preventScroll: true });
  });
  on(host, 'input', '#budget', (e, i) => (budget = i.value));
  on(host, 'click', '[data-set]', (e, b) => {
    chosen = b.dataset.set === 'done' ? new Set(done) : keys(() => true);
    draw();
  });
  on(host, 'click', '#best', () => {
    if (budget === '' || !(Number(budget) >= 0)) return toast(t('Enter a budget first'), 'error');
    chosen = sim.best(Number(budget), done);
    draw();
    if (chosen.size === done.size) toast(t('No action with a cost fits this budget and lowers a risk.'), 'info');
  });
  draw();
}
