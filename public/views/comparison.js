// Administration → Currency & comparison: the organization's currency, exchange rates, and the common scale on
// which registers that use different methods are compared.
import { api, getLibrary } from '../lib/api.js';
import { html, mount, $, $$, toast } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { currencySelect, getComparison } from '../lib/money-ui.js';
import { COMMON, commonLevels, currencyList, currencyOf } from '/core/money.js';
import { bandsOf } from '/core/stats.js';
import { isMoneyModel } from '/core/engine.js';

export async function comparisonPage(view) {
  const [first, lib, portfolio] = await Promise.all([getComparison(true), getLibrary(true), api.get('/api/portfolio')]);
  let c = first;
  // The methods in use come first; registers keep their own copy, so a deleted method can still be there.
  const used = new Map(portfolio.registers.map((r) => [r.methodology.id, r.methodology]));
  const methods = [...used.values(), ...lib.filter((m) => !used.has(m.id))];
  const needed = new Set(portfolio.registers.filter((r) => isMoneyModel(r.methodology)).map((r) => currencyOf(r.methodology)));
  let currency = c.currency;
  let extra = [];

  const names = () => {
    const { usual, others } = currencyList(t.locale);
    return new Map([...usual, ...others]);
  };
  const rateRows = () => [...new Set([...needed, ...(currency === c.currency ? Object.keys(c.rates) : []), ...extra])].filter((x) => x !== currency);
  const drawRates = (typed = {}) => {
    const list = rateRows();
    const label = names();
    mount($('#rates'), html`${list.length
      ? html`<div class="x-scroll"><table class="data"><tbody>${list.map((x) => html`<tr><td>${label.get(x) ?? x}</td><td class="nowrap">${t('1 {from} =', { from: x })} <input type="number" min="0" step="any" data-rate="${x}" value="${typed[x] ?? (currency === c.currency ? c.rates[x] ?? '' : '')}" aria-label="${t('Value of 1 {from} in {to}', { from: x, to: currency })}" style="width:140px"> ${currency}</td><td>${needed.has(x) ? html`<span class="tag blue">${t('used by a register')}</span>` : ''}</td></tr>`)}</tbody></table></div>`
      : html`<p class="small muted">${t('All quantitative registers use this currency: no rate is needed.')}</p>`}
      <div class="inline" style="justify-content:flex-start;margin-top:8px">${currencySelect('add-rate', '', t('Currency to add'))}<button type="button" class="btn btn-sm" id="add-rate">${t('Add a rate')}</button></div>
      <p class="help">${t('CYPHER-Risk does not look rates up on the internet: enter the ones your finance team uses, and update them when they do.')}</p>`);
    $('#add-rate').addEventListener('click', () => {
      const x = $('[name=add-rate]').value;
      if (x === currency || rateRows().includes(x)) return;
      extra.push(x);
      drawRates(typedRates());
    });
  };
  const typedRates = () => Object.fromEntries($$('[data-rate]').map((i) => [i.dataset.rate, i.value]));

  const row = (m) => {
    const at = commonLevels(m, c);
    return html`<tr><td><b>${m.name}</b>${used.has(m.id) ? html` <span class="tag blue">${t('in use')}</span>` : ''}</td><td><div class="scale-map">${bandsOf(m).map((b) => html`<label><span class="small">${b.label}${b.id === m.components.levels.appetite ? ' ◂' : ''}</span>
      <select data-method="${m.id}" data-band="${b.id}" aria-label="${t('{level} of {method} on the common scale', { level: b.label, method: m.name })}">${COMMON.map((s) => html`<option value="${s.n}" ${s.n === at[b.id] ? 'selected' : ''}>${s.n} · ${t(s.label)}</option>`)}</select></label>`)}</div></td></tr>`;
  };
  mount(view, html`
    <div class="page-head"><div><h1>${t('Currency & comparison')}</h1><p>${t('Registers can use different methods and currencies. These choices let the dashboard add them up and compare them.')}</p></div></div>
    <form id="cmp">
      <div class="card" style="max-width:820px"><h2>${t('Currency')}</h2>
        <label class="field" style="max-width:380px"><span>${t('Currency of your organization')}</span>${currencySelect('currency', c.currency)}<div class="help">${t('Proposed for new quantitative registers, and used for the total exposure. Existing registers keep theirs: change it in their settings.')}</div></label>
        <h3>${t('Exchange rates')}</h3><div id="rates"></div></div>
      <div class="card"><h2>${t('Common scale')}</h2>
        <p class="muted small">${t('Where each level of each method sits on one five-level scale. By default the lowest level is 1, the highest is 5, and the others are spread evenly. Change them if your organization reads a level differently. ◂ marks the risk appetite of the method.')}</p>
        <div class="x-scroll"><table class="data"><tbody>${methods.filter((m) => used.has(m.id)).map(row)}</tbody></table></div>
        ${methods.some((m) => !used.has(m.id)) ? html`<details ${used.size ? '' : 'open'}><summary>${t('Methods not used by a register yet')}</summary><div class="x-scroll"><table class="data"><tbody>${methods.filter((m) => !used.has(m.id)).map(row)}</tbody></table></div></details>` : ''}
      </div>
      <button class="btn primary">${t('Save')}</button>
    </form>`);
  drawRates();
  $('[name=currency]').addEventListener('change', (e) => {
    currency = e.target.value; // the rates were given for the previous one
    drawRates();
  });
  $('#cmp').addEventListener('submit', async (e) => {
    e.preventDefault();
    // Only what differs from the even spread is stored, so that a method edited later follows the rule.
    const levels = {};
    for (const s of $$('[data-method]')) {
      const m = methods.find((x) => x.id === s.dataset.method);
      if (Number(s.value) !== commonLevels(m, null)[s.dataset.band]) (levels[m.id] ??= {})[s.dataset.band] = Number(s.value);
    }
    try {
      c = await api.put('/api/settings/comparison', { currency, rates: typedRates(), levels });
      await getComparison(true);
      extra = [];
      drawRates();
      toast(t('Saved'));
    } catch (x) {
      toast(x.message, 'error');
    }
  });
}
