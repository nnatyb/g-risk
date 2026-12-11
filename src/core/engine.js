// G-Risk scoring engine.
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
};

const num = (x) => (x === null || x === undefined || x === '' ? null : Number.isFinite(Number(x)) ? Number(x) : null);

export function scaleBounds(scale) {
  const vals = (scale?.levels ?? []).map((l) => Number(l.value));
  return { min: Math.min(...vals), max: Math.max(...vals) };
}

export function sortedLevels(scale) {
  return [...(scale?.levels ?? [])].sort((a, b) => a.value - b.value);
}

export function scoringFactors(method) {
  return (method.components?.factors ?? []).filter((f) => f.inScore !== false);
}

// Effective value of one ordinal factor, aggregating its dimensions if it has any.
export function factorValue(factor, input) {
  if (!factor.dimensions?.length) return num(input);
  const vals = factor.dimensions
    .map((d) => ({ d, v: num(input?.[d.id]) }))
    .filter((x) => x.v !== null);
  if (!vals.length) return null;
  switch (factor.aggregation ?? 'max') {
    case 'avg':
      return vals.reduce((s, x) => s + x.v, 0) / vals.length;
    case 'weighted_sum':
      return vals.reduce((s, x) => s + (x.d.weight ?? 1) * x.v, 0);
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
    const v = values[r.factor];
    if (v === null || v === undefined || v < r.gte) continue;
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
  const normalized = max > 0 ? score / max : 0;
  let band = selectBand(levels, normalized);

  if (model === 'matrix') {
    const lf = factors.find((f) => f.role === 'likelihood');
    const imf = factors.find((f) => f.role === 'impact');
    const li = sortedLevels(lf?.scale).findIndex((l) => l.value === Math.round(values[lf?.id]));
    const ii = sortedLevels(imf?.scale).findIndex((l) => l.value === Math.round(values[imf?.id]));
    const id = scoring.params?.matrix?.[li]?.[ii];
    const mb = levels.bands.find((b) => b.id === id);
    if (mb) band = mb;
  }
  const esc = applyEscalations(method, values, band);
  return { score, max, normalized, band: esc.band, escalated: esc.escalated };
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

  const factors = scoringFactors(method);
  const values = {};
  const missing = [];
  for (const f of method.components?.factors ?? []) {
    const v = factorValue(f, inputs[f.id]);
    values[f.id] = v;
    if (f.inScore !== false && v === null) missing.push(f.id);
  }
  if (missing.length || !factors.length) {
    return { complete: false, missing, values, score: null, band: null };
  }
  return { complete: true, missing, values, ...scoreValues(method, values) };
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

function readRange(input) {
  const min = num(input?.min);
  const likely = num(input?.likely);
  const max = num(input?.max);
  if (min === null || likely === null || max === null) return null;
  if (!(min <= likely && likely <= max)) return { error: N_('min ≤ most likely ≤ max is required') };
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
  for (const role of Object.keys(FAIR_ROLES)) {
    const f = byRole[role];
    if (!f) continue;
    const r = readRange(inputs[f.id]);
    const optional = role.startsWith('secondary');
    if (!r) {
      if (!optional) missing.push(f.id);
    } else if (r.error) errors.push(`${f.label}: ${r.error}`);
    else ranges[role] = r;
  }
  if (missing.length || errors.length) {
    return { complete: false, missing, errors, values: ranges, score: null, band: null };
  }

  const params = method.components.scoring.params ?? {};
  const iterations = Math.min(Math.max(Number(params.iterations) || 5000, 500), 50000);
  const rng = mulberry32(hashSeed(opts.seed ?? JSON.stringify(inputs)));
  const losses = new Float64Array(iterations);
  let lefSum = 0;
  const hasSecondary = ranges.secondary_probability && ranges.secondary_loss;

  for (let i = 0; i < iterations; i++) {
    const tef = Math.max(0, sampleRange(rng, ranges.tef));
    const vuln = Math.min(1, Math.max(0, sampleRange(rng, ranges.vulnerability)));
    const lef = tef * vuln;
    lefSum += lef;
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

  const sorted = Array.from(losses).sort((a, b) => a - b);
  const mean = sorted.reduce((s, x) => s + x, 0) / iterations;
  const stats = {
    mean,
    p10: percentile(sorted, 0.1),
    p50: percentile(sorted, 0.5),
    p90: percentile(sorted, 0.9),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1],
    lefMean: lefSum / iterations,
    probAnyLoss: sorted.filter((x) => x > 0).length / iterations,
    iterations,
  };
  const top = stats.max;
  const lec = [];
  for (let k = 0; k <= 20; k++) {
    const loss = (top * k) / 20;
    const exceed = sorted.length - lowerBound(sorted, loss);
    lec.push([loss, exceed / iterations]);
  }
  const statKey = params.bandStat ?? 'mean';
  const score = stats[statKey] ?? mean;
  const band = selectBand(method.components.levels, score);
  return {
    complete: true,
    missing: [],
    values: ranges,
    score,
    scoreStat: statKey,
    max: null,
    normalized: null,
    band,
    escalated: [],
    fair: { ...stats, lec, currency: params.currency ?? 'USD' },
  };
}

function lowerBound(sorted, x) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// The two plain ordinal axes of a heat map, if this methodology has them.
export function heatmapAxes(method) {
  if (method.components?.scoring?.model === 'fair') return null;
  const factors = scoringFactors(method);
  if (factors.length !== 2) return null;
  const likelihood = factors.find((f) => f.role === 'likelihood');
  const impact = factors.find((f) => f.role === 'impact');
  if (!likelihood || !impact || !isPlainOrdinal(likelihood) || !isPlainOrdinal(impact)) return null;
  return { likelihood, impact };
}

// Band for every heat-map cell: grid[li][ii], both ascending.
export function heatmapGrid(method) {
  const axes = heatmapAxes(method);
  if (!axes) return null;
  const L = sortedLevels(axes.likelihood.scale);
  const I = sortedLevels(axes.impact.scale);
  return {
    axes,
    rows: L,
    cols: I,
    grid: L.map((l) =>
      I.map((i) => scoreValues(method, { [axes.likelihood.id]: l.value, [axes.impact.id]: i.value })),
    ),
  };
}
