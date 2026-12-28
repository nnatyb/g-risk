// CYPHER-Risk scoring engine.
// Turns a methodology's factor definitions + a risk's inputs into a score, a band and details.
// Isomorphic: imported by the Node server and served to the browser for live previews.

import { mulberry32, hashSeed, pert, pertMean, pertVariance, poisson, normal, percentile } from './rng.js';
import { N_ } from './i18n.js';

// Descriptions are English; translate where shown with t(SCORING_MODELS[id]).
export const SCORING_MODELS = {
  product: N_('Multiply factor values (e.g. Likelihood × Impact, or Severity × Occurrence × Detection)'),
  weighted_sum: N_('Weighted sum of factor values'),
  matrix: N_('Look up the band in a Likelihood × Impact matrix'),
  fair: N_('Quantitative Monte Carlo simulation of annualized loss (FAIR)'),
  lda: N_('Loss distribution: yearly loss simulated from loss frequency and loss severity'),
};

/** Does this methodology score risks in money, from a simulation of yearly losses? */
export const isMoneyModel = (method) => ['fair', 'lda'].includes(method?.components?.scoring?.model);

const num = (x) => (x === null || x === undefined || x === '' ? null : Number.isFinite(Number(x)) ? Number(x) : null);

export function scaleBounds(scale) {
  const vals = (scale?.levels ?? []).map((l) => Number(l.value));
  return { min: Math.min(...vals), max: Math.max(...vals) };
}

export function sortedLevels(scale) {
  return [...(scale?.levels ?? [])].sort((a, b) => a.value - b.value);
}

// The factors a score is built from. Modifiers adjust that score afterwards and are listed apart.
export function scoringFactors(method) {
  return (method.components?.factors ?? []).filter((f) => f.inScore !== false && f.effect !== 'modifier');
}

/**
 * Modifier factors: each level carries a `multiplier` applied to the score (control strength, key risk
 * indicators, trustworthiness profile). They are optional: not rated means no adjustment.
 */
export function modifierFactors(method) {
  return (method.components?.factors ?? []).filter((f) => f.inScore !== false && f.effect === 'modifier');
}

/** The multiplier of a rating, interpolated between levels for averaged ratings. */
export function multiplierOf(factor, value) {
  if (value === null || value === undefined) return 1;
  const lv = sortedLevels(factor.scale);
  const m = (l) => (Number.isFinite(l.multiplier) ? l.multiplier : 1);
  const hi = lv.findIndex((l) => l.value >= value);
  if (hi < 0) return m(lv.at(-1));
  if (hi === 0 || lv[hi].value === value) return m(lv[hi]);
  const [a, b] = [lv[hi - 1], lv[hi]];
  return m(a) + ((value - a.value) / (b.value - a.value)) * (m(b) - m(a));
}

// The modifiers rated in `values`: [{ id, value, multiplier }] and their product.
function modifiersIn(method, values) {
  const list = modifierFactors(method)
    .filter((f) => values[f.id] !== null && values[f.id] !== undefined)
    .map((f) => ({ id: f.id, value: values[f.id], multiplier: multiplierOf(f, values[f.id]) }));
  return { list, product: list.reduce((p, x) => p * x.multiplier, 1) };
}

// Modifiers left blank count as neutral (× 1). The result names them, so that nobody takes them for rated.
function neutralIn(method, values) {
  const neutral = modifierFactors(method).filter((f) => values[f.id] === null || values[f.id] === undefined).map((f) => f.label);
  return neutral.length ? { neutral } : {};
}

/**
 * Areas of a weighted sum that are not rated although others are. They count at the lowest level: a sum that
 * skipped them would fall under the lowest score the method can give.
 */
export function unratedAreas(factor, input) {
  if (!factor.dimensions?.length || factor.aggregation !== 'weighted_sum') return [];
  const blank = factor.dimensions.filter((d) => num(input?.[d.id]) === null);
  return blank.length < factor.dimensions.length ? blank : [];
}

// Effective value of one ordinal factor, aggregating its dimensions if it has any.
export function factorValue(factor, input) {
  if (!factor.dimensions?.length) return num(input);
  const blank = new Set(unratedAreas(factor, input));
  const vals = factor.dimensions
    .map((d) => ({ d, v: blank.has(d) ? scaleBounds(factor.scale).min : num(input?.[d.id]) }))
    .filter((x) => x.v !== null);
  if (!vals.length) return null;
  switch (factor.aggregation ?? 'max') {
    case 'avg':
      return vals.reduce((s, x) => s + x.v, 0) / vals.length;
    case 'weighted_sum':
      return vals.reduce((s, x) => s + (x.d.weight ?? 1) * x.v, 0);
    case 'min':
      return Math.min(...vals.map((x) => x.v));
    default:
      return Math.max(...vals.map((x) => x.v));
  }
}

export function factorMax(factor) {
  const { max } = scaleBounds(factor.scale);
  if (factor.dimensions?.length && factor.aggregation === 'weighted_sum') {
    return factor.dimensions.reduce((s, d) => s + (d.weight ?? 1) * max, 0);
  }
  return max;
}

// Column of a matrix whose impact axis is cut into score ranges (`params.columns`: where each range starts).
const columnOf = (columns, value) => columns.reduce((found, from, i) => (value >= from - 1e-9 ? i : found), 0);

// Is this factor plotted on its own scale (so it can be an axis of a heat map)?
export function isPlainOrdinal(factor) {
  return factor.scale?.type === 'ordinal' && !(factor.dimensions?.length && factor.aggregation === 'weighted_sum');
}

export function selectBand(levels, value) {
  const bands = [...(levels?.bands ?? [])].sort((a, b) => a.min - b.min);
  if (!bands.length || value === null || value === undefined) return null;
  let chosen = bands[0];
  for (const b of bands) if (value >= b.min - 1e-9) chosen = b;
  return chosen;
}

function bandRank(levels, id) {
  const bands = [...(levels?.bands ?? [])].sort((a, b) => a.min - b.min);
  return bands.findIndex((b) => b.id === id);
}

// Escalation rules raise the band whatever the score, e.g. "severity ≥ 9 is at least High".
function applyEscalations(method, values, band) {
  const levels = method.components.levels;
  const rules = levels?.escalations ?? [];
  let result = band;
  const fired = [];
  for (const r of rules) {
    const holds = (x) => values[x.factor] !== null && values[x.factor] !== undefined && values[x.factor] >= x.gte;
    if (!holds(r) || !(r.and ?? []).every(holds)) continue;
    const target = levels.bands.find((b) => b.id === r.minBand);
    if (!target) continue;
    if (!result || bandRank(levels, target.id) > bandRank(levels, result.id)) {
      result = target;
      fired.push(r);
    }
  }
  return { band: result, escalated: fired };
}

// Score from effective factor values (already aggregated). Used directly for heat-map cells.
export function scoreValues(method, values) {
  const { scoring, levels } = method.components;
  const factors = scoringFactors(method);
  const model = scoring?.model ?? 'product';
  let score;
  let max;
  if (model === 'weighted_sum') {
    score = factors.reduce((s, f) => s + (f.weight ?? 1) * values[f.id], 0);
    max = factors.reduce((s, f) => s + (f.weight ?? 1) * factorMax(f), 0);
  } else {
    score = factors.reduce((s, f) => s * values[f.id], 1);
    max = factors.reduce((s, f) => s * factorMax(f), 1);
  }
  // With score ranges, the score shown is the one the ranges cut. The product still orders risks of one level.
  const byRange = model === 'matrix' && scoring.params?.columns ? factors.find((f) => f.role === 'impact') : null;
  const base = score;
  const mods = modifiersIn(method, values);
  score *= mods.product;
  const normalized = max > 0 ? Math.min(1, score / max) : 0;
  let band = selectBand(levels, normalized);

  if (model === 'matrix') {
    const lf = factors.find((f) => f.role === 'likelihood');
    const imf = factors.find((f) => f.role === 'impact');
    const li = sortedLevels(lf?.scale).findIndex((l) => l.value === Math.round(values[lf?.id]));
    const columns = scoring.params?.columns;
    const ii = columns ? columnOf(columns, values[imf?.id]) : sortedLevels(imf?.scale).findIndex((l) => l.value === Math.round(values[imf?.id]));
    const id = scoring.params?.matrix?.[li]?.[ii];
    const mb = levels.bands.find((b) => b.id === id);
    if (mb) band = mb;
  }
  const esc = applyEscalations(method, values, band);
  return { score: byRange ? values[byRange.id] : score, max: byRange ? factorMax(byRange) : max, normalized, band: esc.band, escalated: esc.escalated, ...(mods.list.length ? { base, modifiers: mods.list } : {}) };
}

/**
 * Assess one risk.
 * @param method  methodology document
 * @param inputs  { [factorId]: number | {dimId:number} | {min,likely,max} }
 * @param opts    { seed } used to make Monte Carlo results reproducible per risk
 */
export function assess(method, inputs = {}, opts = {}) {
  const model = method.components?.scoring?.model ?? 'product';
  if (model === 'fair') return assessFair(method, inputs, opts);
  if (model === 'lda') return assessLda(method, inputs, opts);

  const factors = scoringFactors(method);
  const values = {};
  const missing = [];
  const assumed = [];
  for (const f of method.components?.factors ?? []) {
    const v = factorValue(f, inputs[f.id]);
    values[f.id] = v;
    assumed.push(...unratedAreas(f, inputs[f.id]).map((d) => d.label));
    if (f.inScore !== false && f.effect !== 'modifier' && v === null) missing.push(f.id);
  }
  if (missing.length || !factors.length) {
    return { complete: false, missing, values, score: null, band: null };
  }
  return { complete: true, missing, values, ...scoreValues(method, values), ...(assumed.length ? { assumed } : {}), ...neutralIn(method, values) };
}

// ---------- FAIR (Factor Analysis of Information Risk) ----------

// Descriptions are English; translate where shown with t(FAIR_ROLES[role]).
export const FAIR_ROLES = {
  tef: N_('Threat event frequency (events / year)'),
  vulnerability: N_('Vulnerability (probability a threat event becomes a loss event)'),
  primary_loss: N_('Primary loss magnitude (per loss event)'),
  secondary_probability: N_('Secondary loss event probability'),
  secondary_loss: N_('Secondary loss magnitude (per secondary loss event)'),
};

function readRange(input, probability = false) {
  const min = num(input?.min);
  const likely = num(input?.likely);
  const max = num(input?.max);
  if (min === null || likely === null || max === null) return null;
  if (!(min <= likely && likely <= max)) return { error: N_('min ≤ most likely ≤ max is required') };
  if (min < 0) return { error: N_('values below 0 are not possible') };
  if (probability && max > 1) return { error: N_('a probability goes from 0 to 1 (0% to 100%)') };
  return { min, likely, max };
}

function sampleRange(rng, r) {
  return pert(rng, r.min, r.likely, r.max);
}

// Sum of n PERT samples; uses a normal approximation for very large n to stay fast.
function sumLosses(rng, n, r) {
  if (n <= 0) return 0;
  if (n <= 200) {
    let s = 0;
    for (let i = 0; i < n; i++) s += sampleRange(rng, r);
    return s;
  }
  const mu = pertMean(r.min, r.likely, r.max);
  const sd = Math.sqrt(pertVariance(r.min, r.likely, r.max) * n);
  return Math.max(0, n * mu + sd * normal(rng));
}

export function assessFair(method, inputs = {}, opts = {}) {
  const factors = method.components.factors ?? [];
  const byRole = Object.fromEntries(factors.filter((f) => f.inScore !== false).map((f) => [f.role, f]));
  const ranges = {};
  const missing = [];
  const errors = [];
  const started = (f) => f && ['min', 'likely', 'max'].some((k) => num(inputs[f.id]?.[k]) !== null);
  const secondaryStarted = started(byRole.secondary_probability) || started(byRole.secondary_loss);
  for (const role of Object.keys(FAIR_ROLES)) {
    const f = byRole[role];
    if (!f) continue;
    const r = readRange(inputs[f.id], role === 'vulnerability' || role === 'secondary_probability');
    // Secondary loss is optional, but once part of it is filled in, the rest is needed for it to count.
    const optional = role.startsWith('secondary') && !secondaryStarted;
    if (!r) {
      if (!optional) missing.push(f.id);
    } else if (r.error) errors.push({ label: f.label, text: r.error });
    else ranges[role] = r;
  }
  if (missing.length || errors.length) {
    return { complete: false, missing, errors, values: ranges, score: null, band: null };
  }

  const params = method.components.scoring.params ?? {};
  const iterations = Math.min(Math.max(Number(params.iterations) || 5000, 500), 50000);
  const rng = mulberry32(hashSeed(opts.seed ?? JSON.stringify(inputs)));
  const losses = new Float64Array(iterations);
  const hasSecondary = ranges.secondary_probability && ranges.secondary_loss;

  for (let i = 0; i < iterations; i++) {
    const tef = Math.max(0, sampleRange(rng, ranges.tef));
    const vuln = Math.min(1, Math.max(0, sampleRange(rng, ranges.vulnerability)));
    const lef = tef * vuln;
    const events = poisson(rng, lef);
    let loss = sumLosses(rng, events, ranges.primary_loss);
    if (hasSecondary && events > 0) {
      const p = Math.min(1, Math.max(0, sampleRange(rng, ranges.secondary_probability)));
      let secondaryEvents = 0;
      if (events <= 200) for (let e = 0; e < events; e++) secondaryEvents += rng() < p ? 1 : 0;
      else secondaryEvents = Math.round(events * p);
      loss += sumLosses(rng, secondaryEvents, ranges.secondary_loss);
    }
    losses[i] = loss;
  }

  // The expected yearly loss has an exact value: the simulation only serves the spread around it.
  const e = (r) => pertMean(r.min, r.likely, r.max);
  const rate = e(ranges.tef) * e(ranges.vulnerability);
  const mean = rate * (e(ranges.primary_loss) + (hasSecondary ? e(ranges.secondary_probability) * e(ranges.secondary_loss) : 0));
  return moneyResult(method, ranges, losses, rate, mean);
}

// Statistics, loss curve and risk level of simulated yearly losses.
function moneyResult(method, values, losses, lefMean, mean, extra = null) {
  const params = method.components.scoring.params ?? {};
  const iterations = losses.length;
  const sorted = Float64Array.from(losses).sort();
  const stats = {
    mean,
    p10: percentile(sorted, 0.1),
    p50: percentile(sorted, 0.5),
    p90: percentile(sorted, 0.9),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1],
    lefMean,
    probAnyLoss: sorted.filter((x) => x > 0).length / iterations,
    iterations,
    ...(extra ? extra(sorted, mean) : {}),
  };
  // A heavy-tailed simulation has a few extreme years that would flatten the curve: stop it at 99.9%.
  const top = stats.p999 || stats.max;
  const lec = [];
  for (let k = 0; k <= 20; k++) {
    const loss = (top * k) / 20;
    const exceed = sorted.length - upperBound(sorted, loss);
    lec.push([loss, exceed / iterations]);
  }
  const statKey = params.bandStat ?? 'mean';
  const score = stats[statKey] ?? mean;
  const band = selectBand(method.components.levels, score);
  return {
    complete: true,
    missing: [],
    values,
    score,
    scoreStat: statKey,
    max: null,
    normalized: null,
    band,
    escalated: [],
    fair: { ...stats, lec, currency: params.currency ?? 'USD' },
  };
}

// ---------- Loss distribution approach (operational risk) ----------

// Descriptions are English; translate where shown with t(LDA_ROLES[role]).
export const LDA_ROLES = {
  loss_frequency: N_('Loss frequency (loss events / year)'),
  loss_severity: N_('Loss severity (per loss event)'),
};

const Z95 = 1.6448536269514722;
const density = (z) => Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);

// Simpson's rule.
function integrate(f, from, to, steps = 2000) {
  const h = (to - from) / steps;
  let s = f(from) + f(to);
  for (let i = 1; i < steps; i++) s += f(from + i * h) * (i % 2 ? 4 : 2);
  return (s * h) / 3;
}

/**
 * Lognormal severity from a 90% range: `likely` is the typical (median) loss, 5% of losses fall under `min`
 * and 5% above `max`. The spread below and above the median is fitted separately, so this holds for every
 * range and not only for those that are symmetrical on a log scale.
 * `moment(k, upTo)` is the k-th moment of the losses whose standard score is under `upTo`.
 */
export function lognormalFrom({ min, likely, max }) {
  if (!(likely > 0 && min > 0)) return { mu: -Infinity, sigmaLow: 0, sigmaHigh: 0, mean: 0, at: () => 0, moment: () => 0 };
  const mu = Math.log(likely);
  const sigmaLow = Math.max(0, (mu - Math.log(min)) / Z95);
  const sigmaHigh = Math.max(0, (Math.log(max) - mu) / Z95);
  const at = (z) => Math.exp(mu + (z < 0 ? sigmaLow : sigmaHigh) * z);
  // The integrand peaks at z = k × sigma, so the range follows it.
  const moment = (k, upTo = Infinity) =>
    likely ** k *
    (integrate((z) => Math.exp(k * sigmaLow * z) * density(z), -10, 0) + integrate((z) => Math.exp(k * sigmaHigh * z) * density(z), 0, Math.min(upTo, 10 + k * sigmaHigh)));
  return { mu, sigmaLow, sigmaHigh, mean: moment(1), at, moment };
}

/**
 * Yearly total of a Poisson number of lognormal losses. Up to about 100 losses a year are drawn one by one.
 * Above that, the largest are still drawn one by one, since they decide the extreme years, and only the many
 * small ones are summed with a normal approximation.
 */
function yearlyLoss(rng, sev, maxRate) {
  const one = () => sev.at(normal(rng));
  if (maxRate <= 100) {
    return (rate) => {
      let s = 0;
      for (let n = poisson(rng, rate); n > 0; n--) s += one();
      return s;
    };
  }
  // Cut the losses at the standard score exceeded by about 100 of them in the busiest year.
  const above = (z) => integrate(density, z, z + 12, 400);
  let lo = -8;
  let hi = 8;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (above(mid) > 100 / maxRate) lo = mid;
    else hi = mid;
  }
  const cut = Math.max(0, lo);
  const share = above(cut);
  const mean = sev.moment(1, cut) / (1 - share);
  const sd = Math.sqrt(Math.max(0, sev.moment(2, cut) / (1 - share) - mean * mean));
  const draw = (large) => {
    for (;;) {
      const z = normal(rng);
      if (z > cut === large) return z;
    }
  };
  // Large scores are rare: draw them from the tail directly (Marsaglia) instead of waiting for one.
  const large = () => {
    if (cut < 0.5) return draw(true);
    for (;;) {
      const x = -Math.log(1 - rng()) / cut;
      if (-2 * Math.log(1 - rng()) >= x * x) return cut + x;
    }
  };
  return (rate) => {
    let s = 0;
    for (let n = poisson(rng, rate * share); n > 0; n--) s += sev.at(large());
    const small = poisson(rng, rate * (1 - share));
    if (small > 100) return s + Math.max(0, small * mean + sd * Math.sqrt(small) * normal(rng));
    for (let n = small; n > 0; n--) s += sev.at(draw(false));
    return s;
  };
}

/**
 * Yearly loss = sum of a Poisson number of lognormal losses. Modifiers (key risk indicators) multiply the
 * frequency. Also returns the 99.9% quantile and the unexpected loss (99.9% quantile minus the mean).
 */
export function assessLda(method, inputs = {}, opts = {}) {
  const factors = scoringFactors(method);
  const missing = [];
  const errors = [];
  const values = {};
  const ranges = {};
  for (const role of Object.keys(LDA_ROLES)) {
    const f = factors.find((x) => x.role === role);
    const r = f && readRange(inputs[f.id]);
    if (!r) missing.push(f?.id ?? role);
    else if (r.error) errors.push({ label: f.label, text: r.error });
    else if (role === 'loss_severity' && r.max > 0 && r.min <= 0) errors.push({ label: f.label, text: N_('the minimum must be above 0: use the smallest loss you would record') });
    else ranges[role] = r;
  }
  for (const f of modifierFactors(method)) values[f.id] = factorValue(f, inputs[f.id]);
  if (missing.length || errors.length) return { complete: false, missing, errors, values: { ...ranges, ...values }, score: null, band: null };

  const params = method.components.scoring.params ?? {};
  const iterations = Math.min(Math.max(Number(params.iterations) || 20000, 1000), 50000);
  const rng = mulberry32(hashSeed(opts.seed ?? JSON.stringify(inputs)));
  const mods = modifiersIn(method, values);
  const sev = lognormalFrom(ranges.loss_severity);
  const losses = new Float64Array(iterations);
  const year = sev.mean ? yearlyLoss(rng, sev, Math.max(0, ranges.loss_frequency.max) * mods.product) : () => 0;
  for (let i = 0; i < iterations; i++) {
    losses[i] = year(Math.max(0, sampleRange(rng, ranges.loss_frequency)) * mods.product);
  }
  const { min, likely, max } = ranges.loss_frequency;
  const rate = pertMean(min, likely, max) * mods.product;
  const res = moneyResult(method, { ...ranges, ...values }, losses, rate, rate * sev.mean, (sorted, mean) => {
    const p999 = percentile(sorted, 0.999);
    return { p999, unexpected: Math.max(0, p999 - mean) };
  });
  return { ...res, ...(mods.list.length ? { modifiers: mods.list } : {}), ...neutralIn(method, values) };
}

// How many of the sorted values are at most x.
function upperBound(sorted, x) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The two axes of a heat map, if this methodology has them: plain ordinal likelihood and impact factors.
 * A methodology that multiplies threat × vulnerability × impact gets one combined threat × vulnerability
 * axis (`of` lists the two factors). A matrix cut into impact score ranges gets one column per range
 * (`ranges`). Modifiers are not plotted.
 */
export function heatmapAxes(method) {
  if (isMoneyModel(method)) return null;
  const factors = scoringFactors(method);
  const likelihood = factors.find((f) => f.role === 'likelihood');
  const impact = factors.find((f) => f.role === 'impact');
  if (!likelihood || !impact || !isPlainOrdinal(likelihood)) return null;
  const ranges = method.components.scoring?.model === 'matrix' && method.components.scoring.params?.columns;
  if (ranges && factors.length === 2) {
    const levels = ranges.map((value, i) => ({ value, label: `${value}–${i + 1 < ranges.length ? ranges[i + 1] - 1 : factorMax(impact)}` }));
    return { likelihood, impact: { id: impact.id, label: impact.label, ranges, scale: { type: 'ordinal', levels } } };
  }
  if (!isPlainOrdinal(impact)) return null;
  if (factors.length === 2) return { likelihood, impact };
  const vulnerability = factors.find((f) => f.role === 'vulnerability');
  if (factors.length !== 3 || !vulnerability || !isPlainOrdinal(vulnerability) || (method.components.scoring?.model ?? 'product') !== 'product') return null;
  const products = new Set(sortedLevels(likelihood.scale).flatMap((a) => sortedLevels(vulnerability.scale).map((b) => a.value * b.value)));
  const levels = [...products].sort((a, b) => a - b).map((value) => ({ value, label: String(value) }));
  return { likelihood: { id: 'combined', of: [likelihood.id, vulnerability.id], label: `${likelihood.label} × ${vulnerability.label}`, scale: { type: 'ordinal', levels } }, impact };
}

/** Where a result falls on a heat-map axis. */
export function axisValue(axis, values) {
  if (axis.ranges) return axis.ranges[columnOf(axis.ranges, values[axis.id])];
  return axis.of ? axis.of.reduce((p, id) => p * Math.round(values[id]), 1) : Math.round(values[axis.id]);
}

// Band for every heat-map cell: grid[li][ii], both ascending.
export function heatmapGrid(method) {
  const axes = heatmapAxes(method);
  if (!axes) return null;
  const L = sortedLevels(axes.likelihood.scale);
  const I = sortedLevels(axes.impact.scale);
  const at = (l) => (axes.likelihood.of ? { [axes.likelihood.of[0]]: l, [axes.likelihood.of[1]]: 1 } : { [axes.likelihood.id]: l });
  return {
    axes,
    modified: modifierFactors(method).map((f) => f.label),
    rows: L,
    cols: I,
    grid: L.map((l) =>
      I.map((i) => scoreValues(method, { ...at(l.value), [axes.impact.id]: i.value })),
    ),
  };
}
