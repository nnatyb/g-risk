// Seedable random numbers and distributions used by the quantitative (FAIR) engine.
// Pure functions, no dependencies: this file runs both in Node and in the browser.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(str) {
  let h = 2166136261;
  for (const ch of String(str)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function normal(rng) {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

// Marsaglia–Tsang gamma sampler.
export function gamma(rng, k) {
  if (k < 1) return gamma(rng, k + 1) * Math.pow(rng(), 1 / k);
  const d = k - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do {
      x = normal(rng);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

export function beta(rng, a, b) {
  const x = gamma(rng, a);
  const y = gamma(rng, b);
  return x / (x + y);
}

// PERT (modified beta) distribution: the usual choice for calibrated min / most likely / max estimates.
export function pert(rng, min, mode, max) {
  if (!(max > min)) return min;
  const m = Math.min(Math.max(mode, min), max);
  const a = 1 + (4 * (m - min)) / (max - min);
  const b = 1 + (4 * (max - m)) / (max - min);
  return min + beta(rng, a, b) * (max - min);
}

export function pertMean(min, mode, max) {
  return (min + 4 * mode + max) / 6;
}

export function pertVariance(min, mode, max) {
  const mu = pertMean(min, mode, max);
  return ((mu - min) * (max - mu)) / 7;
}

export function poisson(rng, lambda) {
  if (!(lambda > 0)) return 0;
  if (lambda < 30) {
    const L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= rng();
    } while (p > L);
    return k - 1;
  }
  return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * normal(rng)));
}

export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}
