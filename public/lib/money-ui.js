// Currency and loss thresholds of a quantitative register: shown when it is created and in its settings.
import { api } from './api.js';
import { html, mount, $, $$ } from './dom.js';
import { t } from './i18n.js';
import { currencyList, currencyOf, roundAmount } from '/core/money.js';
import { bandsOf } from '/core/stats.js';

let cache = null;
/** The organization's currency, exchange rates and common scale. */
export async function getComparison(force = false) {
  if (!cache || force) cache = await api.get('/api/settings/comparison');
  return cache;
}

export function currencySelect(name, selected, label) {
  const { usual, others } = currencyList(t.locale, selected);
  const opt = ([c, l]) => html`<option value="${c}" ${c === selected ? 'selected' : ''}>${l}</option>`;
  return html`<select name="${name}" aria-label="${label ?? t('Currency')}"><optgroup label="${t('Usual')}">${usual.map(opt)}</optgroup><optgroup label="${t('All currencies')}">${others.map(opt)}</optgroup></select>`;
}

/** How much one unit of `from` is worth in `to` with the organization's rates, or null. */
export function rateBetween(from, to, comparison) {
  if (from === to) return 1;
  const value = (c) => (c === comparison.currency ? 1 : comparison.rates[c]);
  return value(from) && value(to) ? value(from) / value(to) : null;
}

/** Fields for a money method. `reading()` gives { currency, bands }. */
export function moneyFields(host, method, comparison, { currency = currencyOf(method) } = {}) {
  const own = currencyOf(method);
  const draw = (cur) => {
    const rate = rateBetween(own, cur, comparison);
    const amount = (x) => (rate && rate !== 1 ? roundAmount(x * rate) : x);
    mount(host, html`<div class="factor"><h4>${t('Currency and loss levels')}</h4>
      <label class="field" style="max-width:380px"><span>${t('Currency of the amounts')}</span>${currencySelect('money.currency', cur)}</label>
      <div class="small">${t('A yearly loss from this amount puts a risk at the level:')}</div>
      <table class="data"><tbody>${bandsOf(method).map((b, i) => html`<tr><td><span class="dot" style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${b.color}"></span> ${b.label}${b.id === method.components.levels.appetite ? html` <span class="tag green">${t('appetite')}</span>` : ''}</td>
        <td class="right">${i ? html`<input type="number" min="0" step="any" data-money-band="${b.id}" value="${amount(b.min)}" aria-label="${t('{level} from', { level: b.label })}" style="width:150px"> ${cur}` : html`0 ${cur}`}</td></tr>`)}</tbody></table>
      <p class="help">${cur === own ? t('Adjust these amounts to what your organization can bear.') : rate ? t('Converted from {from} with your organization’s exchange rate and rounded. Adjust them to what your organization can bear.', { from: own }) : html`<span class="late"><b>${t('Check these amounts')}</b></span> — ${t('they were written for {from}, and no exchange rate to {to} is known.', { from: own, to: cur })}`}</p></div>`);
    $('select', host).addEventListener('change', (e) => draw(e.target.value));
  };
  draw(currency);
  return () => ({ currency: $('select', host).value, bands: Object.fromEntries($$('[data-money-band]', host).map((x) => [x.dataset.moneyBand, Number(x.value)])) });
}
