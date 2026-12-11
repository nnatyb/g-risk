// Register-level statistics shared by the dashboard, the reports and AI summaries.
import { heatmapAxes, sortedLevels } from './engine.js';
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
  const isFair = method.components.scoring?.model === 'fair';
  const totalExposure = isFair
    ? { inherent: sum(risks.map((r) => resultOf(r, 'inherent')?.score)), residual: sum(risks.map((r) => currentResult(r)?.score)) }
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

export function topRisks(risks, n = 10) {
  return [...risks]
    .filter((r) => currentResult(r))
    .sort((a, b) => (currentResult(b).normalized ?? currentResult(b).score) - (currentResult(a).normalized ?? currentResult(a).score))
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
    const li = L.findIndex((l) => l.value === Math.round(res.values[axes.likelihood.id]));
    const ii = I.findIndex((l) => l.value === Math.round(res.values[axes.impact.id]));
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

export function formatScore(method, res, t = EN) {
  if (!res) return '—';
  if (method.components.scoring?.model === 'fair') return formatMoney(res.score, res.fair?.currency, t);
  if (Number.isInteger(res.score)) return String(res.score);
  return t.lang === 'en' ? res.score.toFixed(1) : t.num(res.score, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
