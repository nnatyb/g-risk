// Register-level statistics shared by the dashboard, the reports and AI summaries.
import { heatmapAxes, heatmapGrid, sortedLevels, axisValue, isMoneyModel, scoringFactors } from './engine.js';
import { makeT } from './i18n.js';

const EN = makeT('en');

export function bandsOf(method) {
  return [...(method.components.levels?.bands ?? [])].sort((a, b) => a.min - b.min);
}

export function resultOf(risk, which) {
  const r = which === 'residual' ? risk.residual_result : risk.inherent_result;
  return r?.complete ? r : null;
}

// Residual if assessed, otherwise inherent: the "current" view of a risk.
export function currentResult(risk) {
  return resultOf(risk, 'residual') ?? resultOf(risk, 'inherent');
}

// `t` is accepted for a uniform signature: the figures and labels here come from the (already localized) methodology.
export function registerStats(method, risks, t = EN) {
  const bands = bandsOf(method);
  const count = (which) => {
    const out = Object.fromEntries(bands.map((b) => [b.id, 0]));
    let unassessed = 0;
    for (const r of risks) {
      const res = resultOf(r, which);
      if (res?.band) out[res.band.id] = (out[res.band.id] ?? 0) + 1;
      else unassessed++;
    }
    return { byBand: out, unassessed };
  };
  const appetite = method.components.levels?.appetite;
  const appetiteRank = bands.findIndex((b) => b.id === appetite);
  const aboveAppetite = appetiteRank < 0 ? null : risks.filter((r) => {
    const res = currentResult(r);
    return res?.band && bands.findIndex((b) => b.id === res.band.id) > appetiteRank;
  }).length;
  const today = new Date().toISOString().slice(0, 10);
  const statuses = {};
  for (const r of risks) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
  const live = risks.filter((r) => r.status !== 'closed');
  const totalExposure = isMoneyModel(method)
    ? { inherent: sum(live.map((r) => resultOf(r, 'inherent')?.fair?.mean)), residual: sum(live.map((r) => currentResult(r)?.fair?.mean)) } // expected losses add up, percentiles do not
    : null;
  return {
    total: risks.length,
    inherent: count('inherent'),
    residual: count('residual'),
    aboveAppetite,
    appetite: bands[appetiteRank]?.label ?? null,
    overdueReviews: risks.filter((r) => r.review_date && r.review_date < today && r.status !== 'closed').length,
    withTreatment: risks.filter((r) => r.treatment?.option).length,
    statuses,
    totalExposure,
  };
}

function sum(xs) {
  return xs.reduce((s, x) => s + (Number.isFinite(x) ? x : 0), 0);
}

// Higher score first; at the same score, the one that would strike faster, where the methodology rates velocity.
export function byScore(a, b) {
  const [x, y] = [currentResult(a), currentResult(b)];
  return (y.normalized ?? y.score) - (x.normalized ?? x.score) || (y.values?.velocity ?? 0) - (x.values?.velocity ?? 0);
}

/** The highest risks of one register: by level first (a rule can raise the level of a low score), then score. */
export function topRisks(risks, n = 10) {
  const level = (r) => currentResult(r).band?.min ?? -1;
  return [...risks]
    .filter((r) => currentResult(r))
    .sort((a, b) => level(b) - level(a) || byScore(a, b))
    .slice(0, n);
}

// Count of risks in each heat-map cell: cells[li][ii], both ascending.
export function heatmapCounts(method, risks, which) {
  const axes = heatmapAxes(method);
  if (!axes) return null;
  const L = sortedLevels(axes.likelihood.scale);
  const I = sortedLevels(axes.impact.scale);
  const cells = L.map(() => I.map(() => []));
  for (const r of risks) {
    const res = resultOf(r, which);
    if (!res) continue;
    const li = L.findIndex((l) => l.value === axisValue(axes.likelihood, res.values));
    const ii = I.findIndex((l) => l.value === axisValue(axes.impact, res.values));
    if (li >= 0 && ii >= 0) cells[li][ii].push(r.ref);
  }
  return cells;
}

export function formatMoney(x, currency = 'USD', t = EN) {
  if (!Number.isFinite(x)) return '—';
  // English keeps the generic 'en' format ($1.2M); other languages use their own locale.
  const locale = t.lang === 'en' ? 'en' : t.locale;
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, notation: Math.abs(x) >= 1e6 ? 'compact' : 'standard', maximumFractionDigits: Math.abs(x) >= 1e6 ? 1 : 0 }).format(x);
  } catch {
    return `${Math.round(x).toLocaleString(locale)} ${currency}`;
  }
}

/**
 * How modifiers changed a result, in words: "12 × 1.25 (Trustworthiness profile) = 15". Empty without modifiers.
 */
export function scoreBreakdown(method, res, t = EN) {
  if (!res?.modifiers?.length) return '';
  const num = (x) => t.num(x, { maximumFractionDigits: 2 });
  const label = (id) => method.components.factors.find((f) => f.id === id)?.label ?? id;
  const parts = res.modifiers.map((m) => `× ${num(m.multiplier)} (${label(m.id)})`).join(' ');
  return isMoneyModel(method) ? t('Loss frequency {modifiers}', { modifiers: parts }) : `${num(res.base)} ${parts} = ${num(res.score)}`;
}

/** An escalation rule in words: "Severity ≥ 9 + Occurrence ≥ 4: at least High". */
export function ruleText(method, r, t = EN) {
  const c = method.components;
  const conditions = [r, ...(r.and ?? [])].map((x) => `${c.factors.find((f) => f.id === x.factor)?.label ?? x.factor} ≥ ${x.gte}`).join(' + ');
  return t('{conditions}: at least {level}', { conditions, level: c.levels.bands.find((b) => b.id === r.minBand)?.label ?? r.minBand });
}

/**
 * How a result was reached, in steps a reader can check by hand.
 *   values: [{ label, value, detail }]   each rating, with its level or how its areas were combined
 *   steps: [text]                        from the ratings to the level
 *   cell: { grid, li, ii }               its place on the likelihood by impact matrix, when the method has one
 *   money: [[label, amount]]             percentiles of the simulated yearly loss, for money methods
 *   bands: [{ label, color, from, here }]
 */
export function explainScore(method, res, inputs = {}, t = EN) {
  if (!res?.complete) return null;
  const c = method.components;
  const num = (x, d = 2) => t.num(x, { maximumFractionDigits: d });
  const pct = (x) => t.num(x, { style: 'percent', maximumFractionDigits: 1 });
  const money = isMoneyModel(method);
  const amount = (x) => formatMoney(x, res.fair?.currency, t);
  const how = { max: t('the highest rating'), min: t('the lowest rating'), avg: t('the average'), weighted_sum: t('a weighted sum') };
  const values = [];
  for (const f of c.factors) {
    if (f.scale.type === 'range') {
      const r = inputs[f.id];
      if (!r || [r.min, r.likely, r.max].some((x) => !Number.isFinite(x))) continue;
      const show = (x) => (f.scale.unit === 'currency' ? amount(x) : f.scale.unit === 'probability' ? pct(x) : num(x));
      values.push({ label: f.label, value: show(r.likely), detail: t('between {min} and {max}', { min: show(r.min), max: show(r.max) }) });
      continue;
    }
    const v = res.values?.[f.id];
    if (v === null || v === undefined) continue;
    const level = f.scale.levels?.find((l) => l.value === v);
    const areas = f.dimensions?.length && inputs[f.id] && typeof inputs[f.id] === 'object' ? f.dimensions.map((d) => `${d.label} ${inputs[f.id][d.id] ?? '—'}${d.weight && f.aggregation === 'weighted_sum' ? ` × ${num(d.weight)}` : ''}`).join(', ') : '';
    values.push({ label: f.label, value: num(v), detail: [level?.label, areas ? t('{method} of: {areas}', { method: how[f.aggregation ?? 'max'], areas }) : '', f.inScore === false ? t('not in score') : ''].filter(Boolean).join(' — ') });
  }
  const steps = [];
  const bands = bandsOf(method);
  const g = money ? null : heatmapGrid(method);
  let cell = null;
  if (g) {
    const li = g.rows.findIndex((l) => l.value === axisValue(g.axes.likelihood, res.values));
    const ii = g.cols.findIndex((l) => l.value === axisValue(g.axes.impact, res.values));
    if (li >= 0 && ii >= 0) cell = { grid: g, li, ii };
  }
  if (money) {
    const stat = res.scoreStat ?? 'mean';
    steps.push(t('{n} possible years were simulated from these ranges. The same ratings always give the same result.', { n: t.num(res.fair.iterations) }));
    if (res.modifiers?.length) steps.push(scoreBreakdown(method, res, t));
    steps.push(t('The level is read from {stat}: {amount}.', { stat: stat === 'mean' ? t('the expected yearly loss') : stat.toUpperCase(), amount: amount(res.score) }));
  } else {
    const factors = scoringFactors(method);
    const raw = res.base ?? res.score;
    if (c.scoring.model === 'weighted_sum') steps.push(`${factors.map((f) => `${num(f.weight ?? 1)} × ${num(res.values[f.id])}`).join(' + ')} = ${num(raw)}`);
    else if (c.scoring.model === 'matrix') {
      if (cell) steps.push(t('The matrix gives the level: {a} "{la}" crossed with {b} "{lb}".', { a: g.axes.likelihood.label, la: g.rows[cell.li].label, b: g.axes.impact.label, lb: g.cols[cell.ii].label }));
      else steps.push(t('The level comes from the matrix of the methodology.'));
    } else steps.push(`${factors.map((f) => `${f.label} ${num(res.values[f.id])}`).join(' × ')} = ${num(raw)}`);
    if (res.modifiers?.length) steps.push(t('Adjusted: {calculation}', { calculation: scoreBreakdown(method, res, t) }));
    if (c.scoring.model !== 'matrix') {
      steps.push(t('{score} of {max} possible is {percent} of the maximum.', { score: num(res.score), max: num(res.max), percent: pct(res.normalized) }));
      const at = bands.filter((b) => res.normalized >= b.min - 1e-9).at(-1) ?? bands[0];
      steps.push(t('From {from}, the level is "{level}".', { from: pct(at.min), level: at.label }));
    }
  }
  for (const r of res.escalated ?? []) steps.push(t('A rule raised the level — {rule}.', { rule: ruleText(method, r, t) }));
  if (res.assumed) steps.push(assumedText(res, t));
  if (res.neutral) steps.push(neutralText(res, t));
  const appetite = bands.findIndex((b) => b.id === c.levels.appetite);
  const at = bands.findIndex((b) => b.id === res.band?.id);
  if (appetite >= 0 && at >= 0) steps.push(at > appetite ? t('This is above the risk appetite, set at "{level}".', { level: bands[appetite].label }) : t('This is within the risk appetite, set at "{level}".', { level: bands[appetite].label }));
  const f = res.fair;
  return {
    values,
    steps,
    cell,
    money: money
      ? [[t('Good year (P10)'), amount(f.p10)], [t('Middle year (P50)'), amount(f.p50)], [t('Expected yearly loss'), amount(f.mean)], [t('Bad year (P90)'), amount(f.p90)], [t('Very bad year (P95)'), amount(f.p95)], ...(f.p999 === undefined ? [] : [[t('1-in-1,000-year loss (99.9%)'), amount(f.p999)]])]
      : null,
    bands: bands.map((b) => ({ id: b.id, label: b.label, color: b.color, from: money ? amount(b.min) : c.scoring.model === 'matrix' ? '' : pct(b.min), here: b.id === res.band?.id, appetite: b.id === c.levels.appetite })),
  };
}

/** What the result takes for granted because it was left blank. Empty when everything was rated. */
export const assumedText = (res, t = EN) => (res?.assumed ? t('Not rated, counted at the lowest level: {areas}', { areas: res.assumed.join(', ') }) : '');
export const neutralText = (res, t = EN) => (res?.neutral ? t('Not rated, so the score is not adjusted: {names}', { names: res.neutral.join(', ') }) : '');

export function formatScore(method, res, t = EN) {
  if (!res) return '—';
  if (isMoneyModel(method)) return formatMoney(res.score, res.fair?.currency, t);
  if (Number.isInteger(res.score)) return String(res.score);
  return t.lang === 'en' ? res.score.toFixed(1) : t.num(res.score, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
