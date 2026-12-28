// "How is this calculated?": the ratings, the steps and the place on the matrix behind a risk level.
import { html, chip, modal, textOn } from './dom.js';
import { t } from './i18n.js';
import { explainScore, formatScore } from '/core/stats.js';

export function explainDialog(method, res, inputs, title) {
  const x = explainScore(method, res, inputs, t);
  if (!x) return null;
  const g = x.cell?.grid;
  const matrix = g
    ? html`<h3>${t('On the matrix')}</h3><div class="dheat" role="img" aria-label="${t('{a}: {la}; {b}: {lb}', { a: g.axes.likelihood.label, la: g.rows[x.cell.li].label, b: g.axes.impact.label, lb: g.cols[x.cell.ii].label })}" style="justify-content:start;grid-template-columns:minmax(70px,max-content) repeat(${g.cols.length},minmax(30px,80px))">
      ${[...g.rows.keys()].reverse().map((li) => html`<div class="ax" title="${g.rows[li].label}">${g.rows[li].label}</div>${g.cols.map((c, ii) => {
        const color = g.grid[li][ii].band?.color ?? '#cccccc';
        const here = li === x.cell.li && ii === x.cell.ii;
        return html`<div class="dcell ${here ? 'sel' : ''}" style="background:${color};color:${textOn(color)};cursor:default;display:flex;align-items:center;justify-content:center;${here ? '' : 'opacity:.45'}" title="${g.rows[li].label} × ${c.label}: ${g.grid[li][ii].band?.label ?? ''}">${here ? '●' : ''}</div>`;
      })}`)}<div></div>${g.cols.map((c) => html`<div class="axb" title="${c.label}">${c.label}</div>`)}</div>
      <p class="small muted">↑ ${g.axes.likelihood.label} · → ${g.axes.impact.label}${g.modified.length ? ` · ${t('before adjustment')}` : ''}</p>`
    : '';
  return modal({
    title,
    wide: true,
    body: html`<p>${chip(res.band)} <b>${formatScore(method, res, t)}</b> <span class="muted">· ${method.name}</span></p>
      <h3>${t('Your ratings')}</h3>
      <table class="data"><tbody>${x.values.map((v) => html`<tr><td>${v.label}</td><td class="nowrap"><b>${v.value}</b></td><td class="small muted">${v.detail}</td></tr>`)}</tbody></table>
      <h3 style="margin-top:16px">${t('From the ratings to the level')}</h3>
      <ol class="explain-steps">${x.steps.map((s) => html`<li>${s}</li>`)}</ol>
      ${x.money ? html`<h3>${t('Range of yearly losses')}</h3><table class="data"><tbody>${x.money.map(([l, a]) => html`<tr><td>${l}</td><td class="right nowrap"><b>${a}</b></td></tr>`)}</tbody></table><p class="help">${t('P10, P50 and P90: the loss stays below this amount in 10, 50 and 90 years out of 100.')}</p>` : ''}
      ${matrix}
      <h3>${t('Levels of the methodology')}</h3>
      <table class="data"><tbody>${x.bands.map((b) => html`<tr><td>${chip(b)} ${b.here ? html`<b>← ${t('this risk')}</b>` : ''}</td><td class="small">${b.from ? t('from {value}', { value: b.from }) : ''}</td><td>${b.appetite ? html`<span class="tag green">${t('appetite')}</span>` : ''}</td></tr>`)}</tbody></table>`,
    actions: [{ label: t('Close'), value: () => null }],
  });
}
