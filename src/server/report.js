// Branded, self-contained risk assessment report.
// One HTML document with inline CSS and the logo embedded: open it in a browser, print it to PDF,
// or let docx.js turn it into a Word document, which is why the layout uses simple tables and few classes.

import { readFileSync } from 'node:fs';
import { LANGS, makeT, N_ } from '../core/i18n.js';
import { selectedKeys, stageOf, keyLabel, STAGES, STAGE_LABEL } from '../core/kb/analysis.js';
import { heatmapAxes, heatmapGrid, sortedLevels, scoringFactors, modifierFactors, isMoneyModel, SCORING_MODELS } from '../core/engine.js';
import { renderMindMapSvg, defaultCollapsed, STATUS } from '../core/mindmap.js';
import { methodologyMap, registerMap } from '../core/mindmaps.js';
import { registerStats, topRisks, heatmapCounts, bandsOf, resultOf, currentResult, formatMoney, formatScore, ruleText, scoreBreakdown, assumedText, neutralText } from '../core/stats.js';
import { ACCEPTANCE_STATES, acceptanceOf } from '../core/acceptance.js';
import { COMPLIANCE_STATES } from '../core/compliance.js';
import { INDICATOR_STATES, indicatorState } from '../core/indicators.js';
import { APPROVAL_STATES, SEVERITIES, approvalOf, isOpenFinding, lastCompleted } from '../core/questionnaire.js';
import { EXIT_PLANS, SUPPLIER_STATUSES, TIERS, byTier, contractState, supplierFigures, supplierGaps } from '../core/suppliers.js';
import { INCIDENT_STATES, SHARED, hiddenDependencies, noticeDays, recentIncidents, sharedAmong } from '../core/supplierlife.js';
import { worksheets } from '../core/worksheets.js';
import { strategyOfOption, categoryById, registerInsights, domainById } from '../core/kb/index.js';

const ACTION_STATUS = { planned: N_('Planned'), 'in progress': N_('In progress'), done: N_('Done'), cancelled: N_('Cancelled') };

export const DEFAULT_BRANDING = {
  orgName: N_('Your Organization'),
  logo: '',
  primaryColor: '#1f3a5f',
  accentColor: '#2f6fdb',
  font: 'sans',
  classification: N_('Internal'),
  preparedBy: '',
  reportTitle: N_('Risk Assessment Report'),
  footer: '',
  showPoweredBy: true,
  defaultLang: 'auto',
  menuStyle: 'cool', // the menu of the application: its own quiet colors, or the primary color ('brand')
};

/** The small CYPHER mark next to the line that says which application made a report. */
const MARK = `data:image/png;base64,${readFileSync(new URL('../../public/brand/mark.png', import.meta.url)).toString('base64')}`;
/** That line: { text, mark }, or null when the organization turned it off in Administration → Branding. */
export const madeWith = (b, t) => (b.showPoweredBy ? { text: t('Produced with CYPHER-Risk'), mark: MARK } : null);

const FONTS = {
  sans: "'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  humanist: "Calibri, 'Gill Sans', 'Trebuchet MS', sans-serif",
  mono: "'Cascadia Code', Consolas, 'Courier New', monospace",
};

/** The font of the Word document for each choice. */
export const wordFont = (id) => ({ sans: 'Segoe UI', serif: 'Georgia', humanist: 'Calibri', mono: 'Consolas' })[id] ?? 'Calibri';

const LOGO_RE = /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeBranding(input = {}) {
  const b = { ...DEFAULT_BRANDING };
  for (const k of ['orgName', 'classification', 'preparedBy', 'reportTitle', 'footer']) {
    if (typeof input[k] === 'string') b[k] = input[k].slice(0, 300);
  }
  if (typeof input.logo === 'string' && (input.logo === '' || (LOGO_RE.test(input.logo) && input.logo.length < 1_500_000))) b.logo = input.logo;
  for (const k of ['primaryColor', 'accentColor']) if (COLOR_RE.test(input[k] ?? '')) b[k] = input[k];
  if (FONTS[input.font]) b.font = input.font;
  if (typeof input.showPoweredBy === 'boolean') b.showPoweredBy = input.showPoweredBy;
  if (['cool', 'brand'].includes(input.menuStyle)) b.menuStyle = input.menuStyle;
  if (input.defaultLang === 'auto' || LANGS[input.defaultLang]) b.defaultLang = input.defaultLang;
  return b;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nl2br = (s) => esc(s).replace(/\n/g, '<br>');

function textOn(hex) {
  const n = parseInt(String(hex ?? '#888888').slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#111111' : '#ffffff';
}

// Risk status values are stored in English; shown with t(STATUS_LABEL[x]).
const STATUS_LABEL = { open: N_('Open'), 'in treatment': N_('In treatment'), monitoring: N_('Monitoring'), accepted: N_('Accepted'), closed: N_('Closed') };

// Branding fields left at their English defaults are shown in the report's language.
export function brandText(b, key, t) {
  return b[key] === DEFAULT_BRANDING[key] ? t(DEFAULT_BRANDING[key]) : b[key];
}

function bandChip(band, t) {
  if (!band) return `<span class="muted">${esc(t('Not assessed'))}</span>`;
  return `<span class="chip" style="background:${esc(band.color)};color:${textOn(band.color)}">${esc(band.label)}</span>`;
}

/** What the suppliers of the report have in common: their services are kept as names. */
const sharedInReport = (suppliers, t) => sharedAmong(suppliers.map((s) => ({ ...s, services: (s.services ?? []).map((name) => ({ id: name, name })) })), t);

function autoSummary(register, method, stats, top, suppliers, t) {
  const lines = [];
  const money = (x) => formatMoney(x, method.components.scoring.params?.currency, t);
  lines.push(
    t.n(stats.total, 'This report presents {n} risk recorded in the "{register}" register, assessed with {method}.', 'This report presents {n} risks recorded in the "{register}" register, assessed with {method}.', { register: register.name, method: method.name }),
  );
  if (stats.aboveAppetite !== null) {
    lines.push(t.n(stats.aboveAppetite, '{n} risk is currently above the stated risk appetite ({appetite}).', '{n} risks are currently above the stated risk appetite ({appetite}).', { appetite: stats.appetite }));
  }
  if (stats.totalExposure) {
    lines.push(t('Total annualized loss exposure is {residual} (inherent: {inherent}).', { residual: money(stats.totalExposure.residual), inherent: money(stats.totalExposure.inherent) }));
  }
  if (top.length) lines.push(t('The highest-rated risks are: {list}.', { list: top.slice(0, 3).map((r) => `${r.ref} ${r.title}`).join('; ') }));
  if (suppliers.critical) {
    lines.push(t.n(suppliers.critical, '{n} critical supplier supports this scope;', '{n} critical suppliers support this scope;') + ' ' + t.n(suppliers.noExit, '{n} has no exit plan.', '{n} have no exit plan.'));
  }
  if (suppliers.incidents) lines.push(t.n(suppliers.incidents, '{n} supplier incident is going on.', '{n} supplier incidents are going on.'));
  if (suppliers.hidden?.length) {
    const g = suppliers.hidden[0];
    lines.push(t('Several suppliers depend on the same company: {name} stands behind {list}.', { name: g.name, list: g.suppliers.map((s) => s.name).join(', ') }));
  }
  if (suppliers.findings) {
    lines.push(t.n(suppliers.findings, 'Suppliers still have {n} finding to fix, {late} overdue.', 'Suppliers still have {n} findings to fix, {late} overdue.', { late: suppliers.lateFindings }));
  }
  lines.push(
    `${t.n(stats.withTreatment, '{n} of {total} risks has a treatment decision;', '{n} of {total} risks have a treatment decision;', { total: stats.total })} ${t.n(stats.overdueReviews, '{n} review is overdue.', '{n} reviews are overdue.')}`,
  );
  return lines.join(' ');
}

function heatmapTable(method, risks, which, t) {
  const axes = heatmapAxes(method);
  if (!axes) return '';
  const L = sortedLevels(axes.likelihood.scale);
  const I = sortedLevels(axes.impact.scale);
  const counts = heatmapCounts(method, risks, which);
  const hg = heatmapGrid(method);
  {
    let rows = '';
    for (let li = L.length - 1; li >= 0; li--) {
      rows += `<tr><th class="axis">${esc(L[li].label)}</th>`;
      for (let ii = 0; ii < I.length; ii++) {
        const band = hg.grid[li][ii].band;
        const refs = counts[li][ii];
        rows += `<td class="cell" style="background:${esc(band?.color)};color:${textOn(band?.color)}">${refs.length ? `<b>${refs.length}</b><div class="refs">${esc(refs.join(', '))}</div>` : ''}</td>`;
      }
      rows += '</tr>';
    }
    rows += `<tr><th></th>${I.map((i) => `<th class="axis">${esc(i.label)}</th>`).join('')}</tr>`;
    const params = { likelihood: axes.likelihood.label, impact: axes.impact.label };
    const caption = which === 'residual' ? t('Residual risk — {likelihood} (rows) × {impact} (columns)', params) : t('Inherent risk — {likelihood} (rows) × {impact} (columns)', params);
    const note = hg.modified.length ? `<p class="small muted">${esc(t('Placed before adjustment by: {names}. The level of each risk includes it.', { names: hg.modified.join(', ') }))}</p>` : '';
    return `<table class="heat"><caption>${esc(caption)}</caption>${rows}</table>${note}`;
  }
}

function factorScaleTable(f, t) {
  if (f.scale.type === 'range') {
    const unit = { per_year: t('events per year'), probability: t('probability 0–1'), currency: t('money') }[f.scale.unit] ?? f.scale.unit;
    return `<p><b>${esc(f.label)}</b> — ${esc(t('estimated as a range (minimum, most likely, maximum) in {unit}.', { unit }))} ${esc(f.help ?? '')}</p>`;
  }
  const dims = f.dimensions?.length
    ? `<p class="small">${esc(
        t('Rated per area: {areas} — combined by {method}.', {
          areas: f.dimensions.map((d) => d.label + (d.weight ? ` (${t('weight {w}', { w: d.weight })})` : '')).join(', '),
          method: { max: t('the highest rating'), min: t('the lowest rating'), avg: t('the average'), weighted_sum: t('a weighted sum') }[f.aggregation ?? 'max'],
        }),
      )}</p>`
    : '';
  return `<h4>${esc(f.label)}${f.inScore === false ? ` <span class="muted">${esc(t('(informational, not in score)'))}</span>` : f.effect === 'modifier' ? ` <span class="muted">${esc(t('(optional, adjusts the score)'))}</span>` : ''}</h4>${dims}
  <table class="grid"><tr><th style="width:12%">${esc(t('Value'))}</th><th style="width:28%">${esc(t('Level'))}</th><th>${esc(t('Description'))}</th></tr>
  ${sortedLevels(f.scale).map((l) => `<tr><td>${esc(f.effect === 'modifier' ? `×${t.num(l.multiplier)}` : l.value)}</td><td>${esc(l.label)}</td><td>${esc(l.description ?? '')}</td></tr>`).join('')}</table>`;
}

function fieldValue(field, value) {
  if (value === undefined || value === null || value === '') return '<span class="muted">—</span>';
  return nl2br(value);
}

function assessmentLine(method, res, t) {
  if (!res) return `<span class="muted">${esc(t('Not assessed'))}</span>`;
  if (isMoneyModel(method)) {
    const f = res.fair;
    const c = f.currency;
    const money = (x) => esc(formatMoney(x, c, t));
    return `${bandChip(res.band, t)} &nbsp; ${esc(t('Mean ALE'))} <b>${money(f.mean)}</b> · P10 ${money(f.p10)} · P90 ${money(f.p90)} · ${esc(t('Loss events/yr'))} ${esc(t.num(f.lefMean, { minimumFractionDigits: 2, maximumFractionDigits: 2 }))}${f.p999 === undefined ? '' : ` · ${esc(t('1-in-1,000-year loss (99.9%)'))} ${money(f.p999)} · ${esc(t('Unexpected loss'))} ${money(f.unexpected)}`}${res.modifiers?.length ? ` · ${esc(scoreBreakdown(method, res, t))}` : ''}${res.neutral || res.assumed ? ` · <i>${esc([assumedText(res, t), neutralText(res, t)].filter(Boolean).join(' '))}</i>` : ''}`;
  }
  const vals = method.components.factors
    .filter((f) => res.values[f.id] !== null && res.values[f.id] !== undefined)
    .map((f) => {
      const v = res.values[f.id];
      const lvl = f.scale.levels?.find((l) => l.value === v);
      return `${esc(f.label)}: <b>${esc(lvl ? lvl.label : Number(v).toFixed(1).replace(/\.0$/, ''))}</b>`;
    })
    .join(' · ');
  return `${bandChip(res.band, t)} &nbsp; ${esc(t('Score'))} <b>${esc(formatScore(method, res, t))}</b> · ${vals}${res.escalated?.length ? ` · <i>${esc(t('raised by a rule: {rules}', { rules: res.escalated.map((r) => ruleText(method, r, t)).join('; ') }))}</i>` : ''}${res.modifiers?.length ? ` · ${esc(scoreBreakdown(method, res, t))}` : ''}${res.neutral || res.assumed ? ` · <i>${esc([assumedText(res, t), neutralText(res, t)].filter(Boolean).join(' '))}</i>` : ''}`;
}

function mapSvg(tree, t) {
  return renderMindMapSvg(tree, { collapsed: defaultCollapsed(tree), t });
}
// The same map as an indented list, for a Word document.
function mapList(tree, depth = 0) {
  const collapsed = depth === 0 ? defaultCollapsed(tree) : tree.hidden;
  const items = (tree.children ?? []).map((n) => `<li>${n.status && n.status !== 'info' ? `${STATUS[n.status].glyph} ` : ''}${esc(n.label)}${n.note ? ` <span class="muted">— ${esc(n.note)}</span>` : ''}${depth < 3 && n.children?.length && !collapsed.has(n.id) ? mapList({ ...n, hidden: collapsed }, depth + 1) : ''}</li>`);
  return `${depth === 0 ? `<p><b>${esc(tree.label)}</b></p>` : ''}<ul>${items.join('')}</ul>`;
}

// A cell of a worksheet (core/worksheets.js).
function cellHtml(v, t) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v !== 'object') return nl2br(v);
  if ('date' in v) return v.date ? esc(t.date(v.date)) : '';
  if ('money' in v) return Number.isFinite(v.money) ? esc(formatMoney(v.money, v.currency, t)) : '';
  return v.band ? bandChip(v.band, t) : '';
}
function worksheetHtml(w, t) {
  const total = w.columns.reduce((s, c) => s + c.width, 0);
  return `${w.note ? `<p class="small muted">${esc(w.note)}</p>` : ''}${w.rows.length ? `<table class="grid sheet"><tr>${w.columns.map((c) => `<th style="width:${((100 * c.width) / total).toFixed(1)}%">${esc(c.label)}</th>`).join('')}</tr>
  ${w.rows.map((r) => `<tr>${r.map((v) => `<td>${cellHtml(v, t)}</td>`).join('')}</tr>`).join('')}</table>` : `<p class="muted">${esc(t('Nothing recorded yet.'))}</p>`}`;
}

const SHOWN_STATES = ['implemented', 'partial', 'planned', 'none', 'failed'];
function soaHtml(f, t) {
  return f.groups.map((g) => `<h3>${esc(g.name)}</h3><table class="grid sheet"><tr><th style="width:7%">${esc(t('Item'))}</th><th style="width:23%">${esc(t('Title'))}</th><th style="width:8%">${esc(t('Applicable'))}</th><th style="width:20%">${esc(t('Justification'))}</th><th style="width:11%">${esc(t('State'))}</th><th>${esc(t('Controls'))}</th><th style="width:14%">${esc(t('Notes'))}</th></tr>
  ${g.items.map((i) => `<tr><td>${esc(i.id)}</td><td>${esc(i.title)}</td><td>${esc(i.applicable ? t('Yes') : t('No'))}</td><td>${nl2br(i.applicable ? i.why : i.justification)}</td><td>${bandChip({ label: t(COMPLIANCE_STATES[i.state].label), color: COMPLIANCE_STATES[i.state].color }, t)}</td><td>${esc(i.byControl.filter((c) => c.state !== 'none').map((c) => c.name).join(', '))}</td><td>${nl2br(i.note)}</td></tr>`).join('')}</table>`).join('');
}

export async function renderReport({ register, risks, branding: brandIn, options = {} }) {
  const t = makeT(options.lang || 'en');
  const b = sanitizeBranding(brandIn);
  const orgName = brandText(b, 'orgName', t);
  const classification = brandText(b, 'classification', t);
  const method = register.methodology;
  const c = method.components;
  const stats = registerStats(method, risks, t);
  const top = topRisks(risks, 10);
  const date = t.date(options.asOf?.at ?? new Date().toISOString(), { day: 'numeric', month: 'long', year: 'numeric' });
  const title = options.title || brandText(b, 'reportTitle', t);
  const reportDay = (options.asOf?.at ?? new Date().toISOString()).slice(0, 10);
  const suppliers = [...(options.suppliers ?? [])].sort(byTier);
  const summary = (register.summary || '').trim() || autoSummary(register, method, stats, top, { ...supplierFigures(suppliers), hidden: hiddenDependencies(sharedInReport(suppliers, t)) }, t);
  const bands = bandsOf(method);
  const isFair = isMoneyModel(method);
  const currency = c.scoring.params?.currency;
  const money = (x) => formatMoney(x, currency, t);
  const phases = Object.fromEntries(c.process.phases.map((p) => [p.id, p.name]));
  const treatments = Object.fromEntries(c.treatment.options.map((o) => [o.id, o.label]));
  const map = (tree) => (options.mapText ? mapList(tree) : `<div class="map">${mapSvg(tree, t)}</div>`);
  const heatInherent = heatmapTable(method, risks, 'inherent', t);
  const heatResidual = heatmapTable(method, risks, 'residual', t);

  const distRow = (which) =>
    bands
      .map((bd) => {
        const n = stats[which].byBand[bd.id] ?? 0;
        const pct = stats.total ? Math.round((100 * n) / stats.total) : 0;
        return `<tr><td style="width:34%">${bandChip(bd, t)}</td><td style="width:10%;text-align:right"><b>${n}</b></td><td><div class="bar"><span style="width:${pct}%;background:${esc(bd.color)}"></span></div></td></tr>`;
      })
      .join('');

  const toc = [t('Executive summary'), t('Scope & context'), t('Methodology'), t('Risk profile'), ...(suppliers.length ? [t('Third parties')] : []), t('Top risks'), t('Treatment plan'), t('Risk register'), t('Approval')];

  // Third parties have a chapter of their own when there are some; the chapters after it move by one.
  const chapter = Object.fromEntries(['suppliers', 'top', 'treatment', 'register', 'approval'].map((k, i) => [k, suppliers.length ? 5 + i : 4 + i]));

  // Annexes: the working tables of the method, then the Statement of Applicability of each framework.
  const frameworks = options.compliance ?? [];
  const annexes = [
    ...(risks.length ? worksheets(method, risks, t).map((w) => ({ title: w.title, html: worksheetHtml(w, t) })) : []),
    ...frameworks.map((f) => ({ title: t('Statement of Applicability — {framework}', { framework: f.name }), html: soaHtml(f, t) })),
  ].map((a, i) => ({ ...a, title: t('Annex {letter}. {title}', { letter: String.fromCharCode(65 + i), title: a.title }) }));

  // At the bottom of every printed page. Browsers that cannot do this print it once, in .footer.
  const made = madeWith(b, t);
  const everyPage = made ? ` @bottom-center { content: ${JSON.stringify(made.text)}; font: 8pt ${FONTS[b.font]}; color: #6b7480; padding-left: 5mm; background: url("${made.mark}") left center / 3.6mm no-repeat; width: max-content; }` : '';

  const css = `
  @page { size: A4; margin: 18mm 16mm 20mm;${everyPage} }
  * { box-sizing: border-box; }
  body { font-family: ${FONTS[b.font]}; color: #1d232b; font-size: 10.5pt; line-height: 1.5; margin: 0; background: #fff; }
  .page { max-width: 190mm; margin: 0 auto; padding: 0 4mm; } .page.broad { max-width: none; padding: 0; }
  h1, h2, h3, h4 { color: ${b.primaryColor}; line-height: 1.25; }
  h2 { font-size: 16pt; border-bottom: 2px solid ${b.accentColor}; padding-bottom: 4px; margin: 28px 0 12px; page-break-after: avoid; }
  h3 { font-size: 12.5pt; margin: 18px 0 8px; page-break-after: avoid; }
  h4 { font-size: 11pt; margin: 14px 0 6px; }
  p { margin: 0 0 8px; }
  .muted { color: #6b7480; } .small { font-size: 9pt; }
  .cover { min-height: 250mm; display: block; position: relative; padding-top: 20mm; page-break-after: always; }
  .cover .band { height: 10px; background: ${b.accentColor}; margin-bottom: 30mm; }
  .cover img.logo { max-height: 28mm; max-width: 80mm; }
  .cover .org { font-size: 13pt; color: ${b.primaryColor}; font-weight: 600; margin-top: 10mm; }
  .cover h1 { font-size: 28pt; margin: 18mm 0 4mm; }
  .cover .sub { font-size: 15pt; color: #3b4452; }
  .cover table.meta { margin-top: 24mm; border-collapse: collapse; }
  .cover table.meta td { padding: 4px 18px 4px 0; vertical-align: top; }
  .cover .class { position: absolute; bottom: 0; left: 0; right: 0; text-align: center; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: ${b.primaryColor}; border-top: 1px solid #d5dae1; padding-top: 6px; }
  table.grid { width: 100%; border-collapse: collapse; margin: 6px 0 12px; font-size: 9.5pt; page-break-inside: auto; }
  table.grid th { background: ${b.primaryColor}; color: ${textOn(b.primaryColor)}; text-align: left; padding: 6px 8px; font-weight: 600; }
  table.grid td { border-bottom: 1px solid #e3e7ec; padding: 6px 8px; vertical-align: top; }
  table.grid tr { page-break-inside: avoid; }
  .chip { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 8.5pt; font-weight: 600; white-space: nowrap; }
  .kpis { width: 100%; border-collapse: separate; border-spacing: 8px 0; margin: 0 -8px 12px; }
  .kpis td { background: #f4f6f9; border-top: 3px solid ${b.accentColor}; padding: 10px 12px; width: 25%; }
  .kpis .v { font-size: 18pt; font-weight: 700; color: ${b.primaryColor}; } .kpis .l { font-size: 8.5pt; color: #5b6472; text-transform: uppercase; letter-spacing: .05em; }
  .bar { background: #eef1f5; height: 10px; border-radius: 5px; overflow: hidden; } .bar span { display: block; height: 10px; }
  table.heat { border-collapse: separate; border-spacing: 3px; margin: 8px 0 16px; page-break-inside: avoid; }
  table.heat caption { caption-side: top; text-align: left; font-weight: 600; color: ${b.primaryColor}; padding-bottom: 4px; }
  table.heat th.axis { font-size: 8pt; font-weight: 500; color: #3b4452; padding: 2px 6px; text-align: right; max-width: 30mm; }
  table.heat tr:last-child th.axis { text-align: center; vertical-align: top; }
  table.heat td.cell { width: 22mm; height: 14mm; text-align: center; vertical-align: middle; border-radius: 3px; font-size: 11pt; }
  table.heat .refs { font-size: 7pt; opacity: .9; }
  .risk { border: 1px solid #dde2e8; border-left: 4px solid ${b.accentColor}; padding: 10px 12px; margin: 0 0 12px; page-break-inside: avoid; }
  .risk h4 { margin: 0 0 6px; }
  .risk table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  .risk td { padding: 3px 6px 3px 0; vertical-align: top; } .risk td.k { width: 30%; color: #5b6472; }
  .toc li { padding: 2px 0; } ul.toc { list-style: none; padding-left: 0; }
  @page wide { size: A4 landscape; margin: 14mm 12mm 16mm; }
  .wide { page: wide; }
  table.sheet { font-size: 7.5pt; line-height: 1.35; } table.sheet th, table.sheet td { padding: 4px 5px; overflow-wrap: anywhere; } table.sheet .chip { font-size: 7pt; padding: 1px 5px; white-space: normal; }
  .sign td { padding: 22px 12px 4px 0; border-bottom: 1px solid #8a93a0; width: 33%; }
  .footer { margin-top: 30px; border-top: 1px solid #d5dae1; padding-top: 8px; font-size: 8.5pt; color: #6b7480; }
  .made { text-align: center; margin: 18px 0; font-size: 8.5pt; color: #6b7480; } .made img { width: 14px; height: 14px; vertical-align: -3px; margin-right: 6px; }
  .pagebreak { page-break-before: always; }
  .map { border: 1px solid #e3e7ec; border-radius: 6px; padding: 6px; margin: 6px 0 14px; page-break-inside: avoid; }
  .map svg { width: 100%; height: auto; max-height: 240mm; }
  @media screen { .onpaper { display: none; } body { background: #e9edf2; } .page { background: #fff; box-shadow: 0 2px 18px rgba(0,0,0,.08); padding: 14mm 16mm; margin: 16px auto; } .page.broad { max-width: 277mm; padding: 10mm 12mm; } }
  @media print { .made { display: none; } .noprint { display: none !important; } }
  `;

  const logo = b.logo ? `<img class="logo" src="${b.logo}" alt="${esc(t('{org} logo', { org: orgName }))}">` : '';

  const scoringText = () => {
    let s = `${esc(t(SCORING_MODELS[c.scoring.model]))}.`;
    if (c.scoring.model === 'product') s += ` ${esc(t('Score = {formula}.', { formula: scoringFactors(method).map((f) => f.label).join(' × ') }))}`;
    const mods = modifierFactors(method);
    if (mods.length) s += ` ${esc(t('Then adjusted by: {names}.', { names: mods.map((f) => f.label).join(', ') }))}`;
    if (isFair) {
      const stat = c.scoring.params?.bandStat ?? 'mean';
      s += ` ${esc(t('{n} simulations per risk; risk level is based on the {stat} annualized loss.', { n: t.num(c.scoring.params?.iterations ?? (c.scoring.model === 'lda' ? 20000 : 5000)), stat: stat === 'mean' ? t('mean') : stat }))}`;
    }
    return s;
  };

  const methodSection = `
  <h2 class="pagebreak">${esc(t('3. Methodology'))}</h2>
  <p><b>${esc(method.name)}</b>${method.reference ? ` — <span class="muted">${esc(method.reference)}</span>` : ''}</p>
  <p>${esc(method.summary ?? '')}</p>
  ${method.basedOn?.length ? `<p class="small muted">${esc(t('Custom methodology composed from: {sources}.', { sources: method.basedOn.join(', ') }))}</p>` : ''}
  <h3>${esc(t('3.1 Process'))}</h3>
  <table class="grid"><tr><th style="width:5%">#</th><th style="width:32%">${esc(t('Phase'))}</th><th>${esc(t('Purpose'))}</th></tr>
  ${c.process.phases.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${esc(p.description ?? '')}</td></tr>`).join('')}</table>
  <h3>${esc(t('3.2 Assessment scales'))}</h3>
  ${c.factors.map((f) => factorScaleTable(f, t)).join('')}
  <h3>${esc(t('3.3 Scoring'))}</h3>
  <p>${scoringText()}</p>
  ${c.scoring.params?.note ? `<p class="small muted">${esc(c.scoring.params.note)}</p>` : ''}
  <h3>${esc(t('3.4 Risk levels and required action'))}</h3>
  <table class="grid"><tr><th style="width:26%">${esc(t('Level'))}</th><th style="width:18%">${esc(isFair ? t('Annual loss from') : c.scoring.model === 'matrix' ? t('Set by') : t('Normalized score from'))}</th><th>${esc(t('Required action'))}</th><th style="width:14%">${esc(t('Review every'))}</th></tr>
  ${bands.map((bd) => `<tr><td>${bandChip(bd, t)}${bd.id === c.levels.appetite ? `<div class="small muted">${esc(t('Risk appetite limit'))}</div>` : ''}</td><td>${isFair ? esc(money(bd.min)) : c.scoring.model === 'matrix' ? esc(t('From the matrix')) : esc(bd.min)}</td><td>${esc(bd.action ?? '')}</td><td>${bd.reviewDays ? esc(t.n(bd.reviewDays, '{n} day', '{n} days')) : '—'}</td></tr>`).join('')}</table>
  ${(c.levels.escalations ?? []).length ? `<p class="small">${esc(t('Escalation rules: {rules}.', { rules: c.levels.escalations.map((r) => t('{conditions}: at least {level}', { conditions: [r, ...(r.and ?? [])].map((x) => `${c.factors.find((f) => f.id === x.factor)?.label ?? x.factor} ≥ ${x.gte}`).join(' + '), level: bands.find((x) => x.id === r.minBand)?.label ?? r.minBand })).join('; ') }))}</p>` : ''}
  ${c.levels.note ? `<p class="small muted">${esc(c.levels.note)}</p>` : ''}
  <h3>${esc(t('3.5 Treatment options'))}</h3>
  <table class="grid"><tr><th style="width:28%">${esc(t('Option'))}</th><th>${esc(t('Description'))}</th></tr>
  ${c.treatment.options.map((o) => `<tr><td>${esc(o.label)}</td><td>${esc(o.description ?? '')}</td></tr>`).join('')}</table>
  ${options.includeMaps ? `<h3>${esc(t('3.6 Methodology map'))}</h3>${map(methodologyMap(method, { t }))}` : ''}`;

  // Coverage by category and follow-up checks, from the knowledge base.
  const ins = registerInsights(risks, method, { domains: register.config?.domains ?? [], t });
  const coverageHtml = risks.length
    ? `<h3>${esc(t('4.4 Coverage and follow-up'))}</h3>
  <p>${esc(register.config?.domains?.length ? t('Sector: {sectors}.', { sectors: register.config.domains.map((d) => t(domainById.get(d)?.label ?? d)).join(', ') }) : '')} ${ins.health !== null ? esc(t('{n}% of open risks are owned, assessed, decided when above appetite, and have no overdue action or review.', { n: ins.health })) : ''}</p>
  <table class="grid"><tr><th>${esc(t('Category'))}</th><th style="width:14%">${esc(t('Risks'))}</th></tr>${ins.coverage.map((x) => `<tr><td>${esc(t(x.category.label))}${x.focus ? ' ★' : ''}</td><td>${x.count || '<span class="muted">0</span>'}</td></tr>`).join('')}${ins.uncategorized ? `<tr><td class="muted">${esc(t('No category'))}</td><td>${ins.uncategorized}</td></tr>` : ''}</table>
  <p class="small muted">${esc(t('★ A key category in the sector.'))}${ins.gaps.length ? ' ' + esc(t('Not covered yet: {categories}.', { categories: ins.gaps.map((g) => t(g.label)).join(', ') })) : ''}</p>
  ${ins.checks.length ? `<table class="grid"><tr><th>${esc(t('Needs attention'))}</th><th style="width:14%">${esc(t('Risks'))}</th></tr>${ins.checks.map((c) => `<tr><td>${esc(c.text)}</td><td>${c.risks.length}</td></tr>`).join('')}</table>` : ''}`
    : '';

  const indicatorsHtml = options.indicators?.length
    ? `<h3>${esc(t('4.5 Indicators'))}</h3>
  <table class="grid"><tr><th>${esc(t('Indicator'))}</th><th style="width:14%">${esc(t('Value'))}</th><th style="width:15%">${esc(t('Date'))}</th><th style="width:18%">${esc(t('State'))}</th><th style="width:20%">${esc(t('Thresholds'))}</th></tr>
  ${options.indicators.map((i) => {
    const s = indicatorState(i);
    const n = (x) => t.num(x, { maximumFractionDigits: 2 });
    const st = INDICATOR_STATES[s.state];
    return `<tr><td>${esc(i.name)}</td><td>${s.last ? esc(`${n(s.last.value)} ${i.unit ?? ''}`) : '—'}</td><td>${s.last ? esc(t.date(s.last.day)) : ''}</td><td>${bandChip({ label: t(st.label), color: st.color }, t)}</td><td class="small">${esc([Number.isFinite(i.warn) ? `${t('To watch')}: ${n(i.warn)}` : '', Number.isFinite(i.alert) ? `${t('Alert')}: ${n(i.alert)}` : ''].filter(Boolean).join(' · '))}</td></tr>`;
  }).join('')}</table>`
    : '';
  const complianceHtml = frameworks.length
    ? `<h3>${esc(t('4.6 Compliance'))}</h3>
  <table class="grid"><tr><th>${esc(t('Framework'))}</th><th style="width:13%">${esc(t('In place'))}</th><th style="width:13%">${esc(t('Items that apply'))}</th>${SHOWN_STATES.map((k) => `<th style="width:11%">${esc(t(COMPLIANCE_STATES[k].label))}</th>`).join('')}</tr>
  ${frameworks.map((f) => `<tr><td>${esc(f.name)}</td><td><b>${f.score === null ? '—' : esc(t.num(f.score / 100, { style: 'percent' }))}</b></td><td>${f.inScope} / ${f.total}</td>${SHOWN_STATES.map((k) => `<td>${f.counts[k]}</td>`).join('')}</tr>`).join('')}</table>
  <p class="small muted">${esc(t('An item half in place counts for half. The annexes give every item.'))}</p>`
    : '';

  const profileSection = `
  <h2 class="pagebreak">${esc(t('4. Risk profile'))}</h2>
  <table class="kpis"><tr>
    <td><div class="v">${esc(t.num(stats.total))}</div><div class="l">${esc(t('Risks assessed'))}</div></td>
    <td><div class="v">${stats.aboveAppetite === null ? '—' : esc(t.num(stats.aboveAppetite))}</div><div class="l">${esc(t('Above appetite'))}</div></td>
    <td><div class="v">${esc(t.num(stats.withTreatment))}</div><div class="l">${esc(t('With treatment decision'))}</div></td>
    <td><div class="v">${isFair ? esc(money(stats.totalExposure.residual)) : esc(t.num(stats.overdueReviews))}</div><div class="l">${esc(isFair ? t('Current annual exposure') : t('Overdue reviews'))}</div></td>
  </tr></table>
  <h3>${esc(t('4.1 Distribution by risk level'))}</h3>
  <table class="grid"><tr><th colspan="3">${esc(t('Inherent risk (before treatment)'))}</th></tr>${distRow('inherent')}</table>
  <table class="grid"><tr><th colspan="3">${esc(t('Residual risk (after treatment)'))}</th></tr>${distRow('residual')}</table>
  ${heatInherent || heatResidual ? `<h3>${esc(t('4.2 Heat maps'))}</h3>${heatInherent}${heatResidual}` : ''}
  ${options.includeMaps && risks.length ? `<h3>${esc(t('4.3 Process & open tasks map'))}</h3><p class="small muted">${esc(t('Every activity in the process with its status: ✓ done, ○ to do, ! needs attention or overdue.'))}</p>${map(registerMap(register, risks, t))}` : ''}
  ${coverageHtml}
  ${indicatorsHtml}
  ${complianceHtml}`;

  const tierChip = (s) => bandChip(TIERS[s.tier] ? { label: t(TIERS[s.tier].label), color: TIERS[s.tier].color } : null, t);
  const figures = supplierFigures(suppliers);
  const riskOf = new Map(risks.map((r) => [r.id, r]));
  const nextDate = (s) => s.contracts.map((x) => contractState(x, { now: reportDay })).filter((x) => x.decide && x.state !== 'ended').map((x) => x.decide).sort()[0];
  const toDo = suppliers.flatMap((s) => supplierGaps(s, t, reportDay).map((g) => ({ s, g }))).sort((a, b) => Number(b.g.level === 'alert') - Number(a.g.level === 'alert') || byTier(a.s, b.s));
  const n = chapter.suppliers;
  // Versions frozen before suppliers were assessed have none of this.
  const assessed = suppliers.some((s) => s.decisions?.length || s.assessments?.length || s.findings?.length);
  const approvalCell = (s) => {
    const { state, d } = approvalOf(s, reportDay);
    return `${bandChip({ label: t(APPROVAL_STATES[state].label), color: APPROVAL_STATES[state].color }, t)}${d?.until ? `<div class="small">${esc(t('Valid until {date}', { date: t.date(d.until) }))}</div>` : ''}`;
  };
  const scoreCell = (s) => {
    const a = lastCompleted(s);
    return a?.result.score === null || !a ? '<span class="muted">—</span>' : `${t.num(a.result.score, { style: 'percent', maximumFractionDigits: 0 })}<div class="small">${esc(t.date(a.closed_at))}</div>`;
  };
  let sub = assessed ? 2 : 1;
  const incidents = suppliers.flatMap((s) => recentIncidents(s, reportDay).map((x) => ({ s, x }))).sort((a, b) => Number(b.x.status === 'open') - Number(a.x.status === 'open') || b.x.date.localeCompare(a.x.date));
  const shared = sharedInReport(suppliers, t);
  const leaving = suppliers.filter((s) => s.status === 'exiting');
  const told = (x) => {
    const d = noticeDays(x);
    return d === null ? t('Not known') : d === 0 ? t('The same day') : t.n(d, 'After {n} day', 'After {n} days');
  };
  const order = Object.keys(SEVERITIES);
  const findingCell = (s) => (s.findings ?? []).filter(isOpenFinding).sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity)).map((f) => `<div>${bandChip({ label: t(SEVERITIES[f.severity].label), color: SEVERITIES[f.severity].color }, t)} ${esc(f.text)}${f.due ? ` <span class="small muted">(${esc(t.date(f.due))})</span>` : ''}</div>`).join('') || `<span class="muted">${esc(t('None'))}</span>`;
  const supplierSection = suppliers.length
    ? `
  <h2 class="pagebreak">${n}. ${esc(t('Third parties'))}</h2>
  <p>${esc(t('The suppliers this scope relies on. The tier comes from the value of what depends on each one, the data and access it has, and how hard it is to replace.'))}</p>
  <table class="kpis"><tr>
    <td><div class="v">${figures.total}</div><div class="l">${esc(t('Suppliers'))}</div></td>
    <td><div class="v">${figures.critical}</div><div class="l">${esc(t('Critical'))}</div></td>
    <td><div class="v">${figures.noExit}</div><div class="l">${esc(t('Critical, no exit plan'))}</div></td>
    <td><div class="v">${suppliers.filter((s) => s.contracts.some((x) => ['soon', 'late'].includes(contractState(x, { now: reportDay }).state))).length}</div><div class="l">${esc(t('Contracts to decide'))}</div></td>
  </tr></table>
  <h3>${n}.1 ${esc(t('Suppliers and what depends on them'))}</h3>
  <table class="grid"><tr><th style="width:21%">${esc(t('Supplier'))}</th><th style="width:12%">${esc(t('Tier'))}</th><th>${esc(t('Services and data that depend on it'))}</th><th style="width:17%">${esc(t('Risks'))}</th><th style="width:15%">${esc(t('Exit plan'))}</th><th style="width:12%">${esc(t('Next contract date'))}</th></tr>
  ${suppliers.map((s) => `<tr><td><b>${esc(s.name)}</b><div class="small muted">${esc([s.ref, s.status === 'active' ? '' : t(SUPPLIER_STATUSES[s.status]), s.owner].filter(Boolean).join(' · '))}</div></td><td>${tierChip(s)}</td><td>${esc([...new Set(s.services)].join(', ')) || '<span class="muted">—</span>'}</td><td>${s.risks.map((id) => riskOf.get(id)).filter(Boolean).map((r) => `${esc(r.ref)} ${bandChip(currentResult(r)?.band, t)}`).join('<br>') || '<span class="muted">—</span>'}</td><td>${esc(t(EXIT_PLANS[s.exit_plan] ?? EXIT_PLANS.none))}</td><td>${nextDate(s) ? esc(t.date(nextDate(s))) : '—'}</td></tr>`).join('')}</table>
  ${assessed ? `<h3>${n}.2 ${esc(t('Approval and findings'))}</h3>
  <table class="grid"><tr><th style="width:21%">${esc(t('Supplier'))}</th><th style="width:20%">${esc(t('Approval'))}</th><th style="width:14%">${esc(t('Questionnaire'))}</th><th>${esc(t('Open findings'))}</th></tr>
  ${suppliers.map((s) => `<tr><td><b>${esc(s.name)}</b></td><td>${approvalCell(s)}</td><td>${scoreCell(s)}</td><td>${findingCell(s)}</td></tr>`).join('')}</table>` : ''}
  ${incidents.length ? `<h3>${n}.${(sub += 1)} ${esc(t('Incidents of the last 12 months'))}</h3>
  <table class="grid"><tr><th style="width:21%">${esc(t('Supplier'))}</th><th>${esc(t('Incident'))}</th><th style="width:12%">${esc(t('Severity'))}</th><th style="width:18%">${esc(t('Date'))}</th><th style="width:15%">${esc(t('We were told'))}</th><th style="width:12%">${esc(t('State'))}</th></tr>
  ${incidents.slice(0, 40).map(({ s, x }) => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(x.title)}</td><td>${bandChip({ label: t(SEVERITIES[x.severity].label), color: SEVERITIES[x.severity].color }, t)}</td><td>${esc(t.date(x.date))}${x.end ? `<div class="small">${esc(t('until {date}', { date: t.date(x.end) }))}</div>` : ''}</td><td>${esc(told(x))}</td><td>${bandChip({ label: t(INCIDENT_STATES[x.status].label), color: INCIDENT_STATES[x.status].color }, t)}</td></tr>`).join('')}</table>${incidents.length > 40 ? `<p class="small muted">${esc(t('and {n} more', { n: incidents.length - 40 }))}</p>` : ''}` : ''}
  ${shared.length ? `<h3>${n}.${(sub += 1)} ${esc(t('What these suppliers have in common'))}</h3>
  <p>${esc(t(SHARED.company.help))}</p>
  <table class="grid"><tr><th style="width:24%">${esc(t('Company or country'))}</th><th>${esc(t('Suppliers'))}</th><th style="width:32%">${esc(t('Services and data that depend on it'))}</th></tr>
  ${shared.slice(0, 20).map((g) => `<tr><td><b>${esc(g.name)}</b><div class="small muted">${esc(g.kind === 'country' ? t('Country') : t('Company'))}</div></td><td>${g.suppliers.map((s) => `<div>${esc(s.name)} <span class="small muted">${esc(s.how.join(' · '))}</span></div>`).join('')}</td><td>${esc(g.services.join(', ')) || '<span class="muted">—</span>'}</td></tr>`).join('')}</table>` : ''}
  ${leaving.length ? `<h3>${n}.${(sub += 1)} ${esc(t('Suppliers being replaced'))}</h3>
  <table class="grid"><tr><th>${esc(t('Supplier'))}</th><th style="width:20%">${esc(t('Last day'))}</th><th style="width:20%">${esc(t('Exit steps done'))}</th></tr>${leaving.map((s) => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.exit_date ? t.date(s.exit_date) : '—')}</td><td>${(s.exit_tasks ?? []).filter((x) => x.status !== 'todo').length} / ${(s.exit_tasks ?? []).length}</td></tr>`).join('')}</table>` : ''}
  ${toDo.length ? `<h3>${n}.${(sub += 1)} ${esc(t('To decide or complete'))}</h3>
  <table class="grid"><tr><th style="width:30%">${esc(t('Supplier'))}</th><th style="width:14%">${esc(t('Tier'))}</th><th>${esc(t('Needs attention'))}</th></tr>${toDo.slice(0, 40).map(({ s, g }) => `<tr><td>${esc(s.name)}</td><td>${tierChip(s)}</td><td>${g.level === 'alert' ? `<b>${esc(g.text)}</b>` : esc(g.text)}</td></tr>`).join('')}</table>${toDo.length > 40 ? `<p class="small muted">${esc(t('and {n} more', { n: toDo.length - 40 }))}</p>` : ''}` : ''}`
    : '';

  const topSection = `
  <h2>${chapter.top}. ${esc(t('Top risks'))}</h2>
  <table class="grid"><tr><th style="width:9%">${esc(t('Ref'))}</th><th>${esc(t('Risk'))}</th><th style="width:20%">${esc(t('Inherent'))}</th><th style="width:20%">${esc(t('Current'))}</th><th style="width:14%">${esc(t('Owner'))}</th></tr>
  ${top.map((r) => `<tr><td>${esc(r.ref)}</td><td>${esc(r.title)}</td><td>${bandChip(resultOf(r, 'inherent')?.band, t)}<div class="small">${esc(formatScore(method, resultOf(r, 'inherent'), t))}</div></td><td>${bandChip(currentResult(r)?.band, t)}<div class="small">${esc(formatScore(method, currentResult(r), t))}</div></td><td>${esc(r.owner)}</td></tr>`).join('') || `<tr><td colspan="5" class="muted">${esc(t('No assessed risks yet.'))}</td></tr>`}</table>`;

  const liveActions = (r) => (r.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled');
  const actionsHtml = (r) =>
    liveActions(r).length
      ? `<ul class="acts">${liveActions(r).map((a) => `<li>${esc(a.title)} <span class="small muted">— ${esc(t(ACTION_STATUS[a.status] ?? a.status))}${a.owner ? `, ${esc(a.owner)}` : ''}${a.due ? `, ${esc(t.date(a.due))}` : ''}</span></li>`).join('')}</ul>`
      : '';
  const treatSection = `
  <h2>${chapter.treatment}. ${esc(t('Treatment plan'))}</h2>
  <table class="grid"><tr><th style="width:9%">${esc(t('Ref'))}</th><th style="width:24%">${esc(t('Risk'))}</th><th style="width:16%">${esc(t('Decision'))}</th><th>${esc(t('Actions'))}</th><th style="width:13%">${esc(t('Owner'))}</th><th style="width:11%">${esc(t('Due'))}</th></tr>
  ${risks.filter((r) => r.treatment?.option || r.treatment?.plan || liveActions(r).length).map((r) => `<tr><td>${esc(r.ref)}</td><td>${esc(r.title)}</td><td>${esc(treatments[r.treatment.option] ?? r.treatment.option ?? '')}</td><td>${actionsHtml(r)}${r.treatment.plan ? `<div class="small">${nl2br(r.treatment.plan)}</div>` : ''}</td><td>${esc(r.treatment.owner || r.owner)}</td><td>${esc(r.treatment.due ? t.date(r.treatment.due) : '')}</td></tr>`).join('') || `<tr><td colspan="6" class="muted">${esc(t('No treatment decisions recorded.'))}</td></tr>`}</table>`;

  // Risks accepted above appetite, with their approval, and those that still need one.
  const acceptance = new Map(risks.map((r) => [r.id, acceptanceOf(r, method, { strategy: strategyOfOption(r.treatment?.option) })]));
  const accepted = risks.filter((r) => acceptance.get(r.id).needed || acceptance.get(r.id).valid || r.acceptance?.state === 'requested');
  const acceptanceText = (r) => {
    const a = r.acceptance;
    const s = acceptance.get(r.id);
    if (!s.state) return t('No approval');
    return s.state === 'approved' && !s.valid ? t('Expired') : t(ACCEPTANCE_STATES[s.state]) + (a.self ? ` (${t('asked and approved by the same person: nobody else could approve')})` : '');
  };
  const acceptSection = accepted.length
    ? `<h3>${chapter.treatment}.1 ${esc(t('Risks accepted above appetite'))}</h3>
  <table class="grid"><tr><th style="width:9%">${esc(t('Ref'))}</th><th style="width:22%">${esc(t('Risk'))}</th><th style="width:13%">${esc(t('Current'))}</th><th>${esc(t('Reason'))}</th><th style="width:20%">${esc(t('Approval'))}</th><th style="width:11%">${esc(t('Until'))}</th></tr>
  ${accepted.map((r) => `<tr><td>${esc(r.ref)}</td><td>${esc(r.title)}</td><td>${bandChip(currentResult(r)?.band, t)}</td><td>${r.acceptance?.reason ? nl2br(r.acceptance.reason) : '<span class="muted">—</span>'}</td><td>${esc(acceptanceText(r))}${r.acceptance?.decided_name ? `<div class="small">${esc(r.acceptance.decided_name)}, ${esc(t.date(r.acceptance.decided_at.slice(0, 10)))}</div>` : ''}</td><td>${r.acceptance?.until ? esc(t.date(r.acceptance.until)) : ''}</td></tr>`).join('')}</table>`
    : '';

  // Assets in scope, when the register works from an asset register.
  const ax = options.assets;
  const assetById = new Map((ax?.assets ?? []).map((a) => [a.id, a]));
  const riskAssets = (r) => (r.asset_ids ?? []).map((id) => assetById.get(id)).filter(Boolean);
  const assetSection = ax
    ? `<h3>${esc(t('2.1 Assets'))}</h3>
  <p>${esc(t('This register works from the asset register "{name}". {covered} of its {total} assets in use are covered by at least one risk.', { name: ax.name, covered: ax.covered, total: ax.total }))}</p>
  <table class="grid"><tr><th style="width:10%">${esc(t('Ref'))}</th><th>${esc(t('Asset'))}</th><th style="width:22%">${esc(t('Type'))}</th><th style="width:16%">${esc(t('Criticality'))}</th><th style="width:10%">${esc(t('Risks'))}</th></tr>
  ${ax.assets.filter((a) => a.status !== 'retired').map((a) => `<tr><td>${esc(a.ref)}</td><td>${esc(a.name)}</td><td>${esc(a.typeLabel)}</td><td>${esc(a.criticalityLabel)}</td><td>${risks.filter((r) => r.asset_ids?.includes(a.id)).length || `<span class="muted">0</span>`}</td></tr>`).join('')}</table>`
    : '';

  const registerSection = `
  <h2 class="pagebreak">${chapter.register}. ${esc(t('Risk register'))}</h2>
  ${risks.map((r) => `
  <div class="risk">
    <h4>${esc(r.ref)} — ${esc(r.title)}</h4>
    <table>
      ${r.meta?.category ? `<tr><td class="k">${esc(t('Category'))}</td><td>${esc(t(categoryById.get(r.meta.category)?.label ?? ''))}</td></tr>` : ''}
      <tr><td class="k">${esc(t('Status'))}</td><td>${esc(STATUS_LABEL[r.status] ? t(STATUS_LABEL[r.status]) : r.status)}${r.stage ? ` · ${esc(t('Phase: {phase}', { phase: phases[r.stage] ?? r.stage }))}` : ''}</td></tr>
      ${riskAssets(r).length ? `<tr><td class="k">${esc(t('Assets'))}</td><td>${riskAssets(r).map((a) => esc(`${a.ref} ${a.name}`)).join(', ')}</td></tr>` : ''}
      ${suppliers.some((s) => s.risks.includes(r.id)) ? `<tr><td class="k">${esc(t('Suppliers'))}</td><td>${suppliers.filter((s) => s.risks.includes(r.id)).map((s) => esc(s.name)).join(', ')}</td></tr>` : ''}
      <tr><td class="k">${esc(t('Owner'))}</td><td>${esc(r.owner) || '<span class="muted">—</span>'}${r.review_date ? ` · ${esc(t('Next review: {date}', { date: t.date(r.review_date) }))}` : ''}</td></tr>
      ${c.fields.filter((f) => r.data?.[f.id]).map((f) => `<tr><td class="k">${esc(f.label)}</td><td>${fieldValue(f, r.data[f.id])}</td></tr>`).join('')}
      ${STAGES.map((s) => [s, selectedKeys(r.analysis).filter((k) => stageOf(k) === s).map((k) => keyLabel(k, r.analysis, t, ax?.assets)).filter(Boolean)]).filter(([, l]) => l.length).map(([s, l]) => `<tr><td class="k">${esc(t(STAGE_LABEL[s]))}</td><td>${l.map(esc).join('<br>')}</td></tr>`).join('')}
      <tr><td class="k">${esc(t('Inherent risk'))}</td><td>${assessmentLine(method, resultOf(r, 'inherent'), t)}</td></tr>
      <tr><td class="k">${esc(t('Treatment'))}</td><td>${r.treatment?.option ? `<b>${esc(treatments[r.treatment.option] ?? r.treatment.option)}</b>` : '<span class="muted">—</span>'}${actionsHtml(r)}${r.treatment?.plan ? `<br>${nl2br(r.treatment.plan)}` : ''}</td></tr>
      <tr><td class="k">${esc(t('Residual risk'))}</td><td>${assessmentLine(method, resultOf(r, 'residual'), t)}</td></tr>
    </table>
  </div>`).join('') || `<p class="muted">${esc(t('The register is empty.'))}</p>`}`;

  return `<!DOCTYPE html>
<html lang="${esc(t.lang)}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — ${esc(register.name)}</title>
<style>${css}</style></head>
<body>
${options.toolbar ? `<div class="noprint" style="position:sticky;top:0;background:${b.primaryColor};color:${textOn(b.primaryColor)};padding:10px 16px;display:flex;gap:12px;align-items:center;font-family:system-ui,sans-serif;font-size:14px;z-index:5">
  <b style="flex:1">${esc(t('Report preview'))}</b>
  <button onclick="window.print()" style="padding:6px 14px;border:0;border-radius:6px;background:#fff;color:#111;font-weight:600;cursor:pointer">${esc(t('Print / Save as PDF'))}</button>
  <a href="${esc(options.toolbar.docx)}" style="color:inherit">${esc(t('Download for Word (.docx)'))}</a>
  <a href="${esc(options.toolbar.xlsx)}" style="color:inherit">${esc(t('Download for Excel (.xlsx)'))}</a>
  <a href="${esc(options.toolbar.html)}" style="color:inherit">${esc(t('Download HTML'))}</a></div>` : ''}
<div class="page">
<section class="cover">
  <div class="band"></div>
  ${logo}
  <div class="org">${esc(orgName)}</div>
  <h1>${esc(title)}</h1>
  <div class="sub">${esc(register.name)}</div>
  <table class="meta">
    <tr><td class="muted">${esc(t('Date'))}</td><td>${esc(date)}</td></tr>
    <tr><td class="muted">${esc(t('Methodology'))}</td><td>${esc(method.name)}</td></tr>
    ${options.asOf ? `<tr><td class="muted">${esc(t('Version'))}</td><td>${esc(options.asOf.name)} <span class="small muted">${esc(options.asOf.sha256.slice(0, 16))}</span></td></tr>` : ''}
    ${register.owner ? `<tr><td class="muted">${esc(t('Register owner'))}</td><td>${esc(register.owner)}</td></tr>` : ''}
    ${b.preparedBy ? `<tr><td class="muted">${esc(t('Prepared by'))}</td><td>${esc(b.preparedBy)}</td></tr>` : ''}
    <tr><td class="muted">${esc(t('Classification'))}</td><td>${esc(classification)}</td></tr>
  </table>
  <div class="class">${esc(classification)}</div>
</section>

<h2>${esc(t('Contents'))}</h2>
<ol class="toc">${toc.map((item) => `<li>${esc(item)}</li>`).join('')}</ol>
${annexes.length ? `<ul class="toc">${annexes.map((a) => `<li>${esc(a.title)}</li>`).join('')}</ul>` : ''}

<h2>${esc(t('1. Executive summary'))}</h2>
${summary.split(/\n{2,}/).map((p) => `<p>${nl2br(p)}</p>`).join('')}

<h2>${esc(t('2. Scope & context'))}</h2>
<p>${nl2br(register.scope || register.description || t('Not specified.'))}</p>
${register.scope && register.description ? `<p>${nl2br(register.description)}</p>` : ''}
${assetSection}

${methodSection}
${profileSection}
${supplierSection}
${topSection}
${treatSection}
${acceptSection}
${registerSection}

<h2>${chapter.approval}. ${esc(t('Approval'))}</h2>
<p>${esc(t('By signing, the risk owners accept the residual risks described in this report and approve the treatment plan.'))}</p>
<table class="sign" style="width:100%;border-collapse:collapse"><tr><td>${esc(t('Name'))}</td><td>${esc(t('Role'))}</td><td>${esc(t('Signature & date'))}</td></tr><tr><td>&nbsp;</td><td></td><td></td></tr></table>

<div class="footer">${esc(classification)} · ${esc(orgName)} · ${esc(date)}${b.footer ? ` · ${esc(b.footer)}` : ''}${made && !options.mapText ? `<span class="onpaper"> · ${esc(made.text)}</span>` : ''}</div>
</div>
${annexes.length ? `<div class="page broad wide">${annexes.map((a, i) => `<h2${i ? ' class="pagebreak"' : ''}>${esc(a.title)}</h2>${a.html}`).join('')}</div>` : ''}
${made && !options.mapText ? `<div class="made"><img src="${made.mark}" alt="">${esc(made.text)}</div>` : ''}
</body></html>`;
}
