// CNIL PIA, STRIDE/PASTA, MONARC, Basel operational risk and NIST AI RMF: scoring against figures worked out by
// hand, modifiers, the combined heat map, guided checklists, and the path from a checklist to a report.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './helpers/port.js';
import { makeT } from '../src/core/i18n.js';
import { assess, heatmapAxes, heatmapGrid, lognormalFrom, multiplierOf } from '../src/core/engine.js';
import { mulberry32, normal, percentile, poisson } from '../src/core/rng.js';
import { heatmapCounts, scoreBreakdown, registerStats, topRisks } from '../src/core/stats.js';
import { validateMethodology } from '../src/core/validate.js';
import { composeMethodology } from '../src/core/compose.js';
import { QUESTIONS, recommend } from '../src/core/recommend.js';
import { SCENARIOS, checklistField, checklistIdeas, estimateResidual, scenarioById, scenarioFill, strategyOfOption, suggestControls } from '../src/core/kb/index.js';
import { treatmentPhase } from '../src/core/kb/analysis.js';
import { byLevel, matches, portfolioRows } from '../src/core/portfolio.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const load = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'methodologies', `${id}.json`), 'utf8'));
const lib = fs.readdirSync(path.join(ROOT, 'methodologies')).filter((f) => f.endsWith('.json')).map((f) => load(f.replace('.json', '')));
const t = makeT('en');
const NEW = ['cnil-pia', 'stride-pasta', 'monarc', 'basel-oprisk', 'nist-ai-rmf'];

test('MONARC: impact × threat × vulnerability with the thresholds 8 and 27, on a combined axis', () => {
  const m = load('monarc');
  const at = (i, th, v) => assess(m, { impact: { confidentiality: 0, integrity: i }, threat_probability: th, vulnerability_level: v });
  assert.equal(at(4, 4, 5).score, 80);
  // Around both thresholds: 8 is acceptable, 9 is not; 27 is medium, 28 and above are high.
  assert.deepEqual([at(2, 2, 2), at(3, 3, 1), at(3, 3, 3), at(2, 3, 5)].map((r) => [r.score, r.band.id]), [[8, 'low'], [9, 'medium'], [27, 'medium'], [30, 'high']]);
  const g = heatmapGrid(m);
  assert.deepEqual(g.rows.map((r) => r.value), [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 15, 16, 20], 'every threat × vulnerability product');
  // Each cell agrees with scoring the factors one by one.
  for (const [li, row] of g.rows.entries()) for (const [ii, col] of g.cols.entries()) assert.equal(g.grid[li][ii].score, row.value * col.value);
  const counts = heatmapCounts(m, [{ ref: 'R1', inherent_result: at(3, 3, 3) }], 'inherent');
  assert.deepEqual(counts[8][3], ['R1'], '3 × 3 = 9 on the combined axis, impact 3');
  // Treatment acts on the vulnerability, not on the threat.
  const res = estimateResidual(m, { impact: { integrity: 4 }, threat_probability: 3, vulnerability_level: 4 }, [{ strategy: 'likelihood', type: 'preventive', status: 'planned' }]);
  assert.deepEqual(res, { impact: { integrity: 4 }, threat_probability: 3, vulnerability_level: 3 });
});

test('modifiers adjust the score, are optional, and never push the level past the scale', () => {
  const m = load('stride-pasta');
  const base = assess(m, { exploitability: 3, impact: 4 });
  assert.equal(base.score, 12);
  assert.equal(base.modifiers, undefined, 'not rated: no adjustment');
  const weak = assess(m, { exploitability: 3, impact: 4, control_strength: 1 });
  assert.equal(weak.score, 15);
  assert.equal(scoreBreakdown(m, weak, t), '12 × 1.25 (Control strength) = 15');
  assert.equal(assess(m, { exploitability: 5, impact: 5, control_strength: 1 }).normalized, 1);
  assert.equal(assess(m, { exploitability: 4, impact: 4, control_strength: 5 }).band.id, 'medium', '16 × 0.5 = 8');
  assert.equal(heatmapAxes(m).likelihood.id, 'exploitability');
  // The weakest trustworthiness characteristic counts.
  const ai = load('nist-ai-rmf');
  const r = assess(ai, { likelihood: 2, impact: { people: 3 }, trustworthiness: { valid: 4, fair: 1, safe: 3 } });
  assert.equal(r.score, 9);
  assert.equal(r.values.trustworthiness, 1);
  assert.equal(assess(ai, { likelihood: 1, impact: { people: 5 } }).band.id, 'high', 'severe harm is never below high');
  const f = { scale: { levels: [{ value: 1, multiplier: 2 }, { value: 2, multiplier: 1 }] } };
  assert.equal(multiplierOf(f, 1.5), 1.5, 'averages fall between two levels');
  // Estimated residual: controls get stronger; indicators and profile are observed, not assumed.
  assert.deepEqual(estimateResidual(m, { exploitability: 4, impact: 4, control_strength: 2 }, [{ strategy: 'likelihood', type: 'preventive', status: 'planned' }]), { exploitability: 4, impact: 4, control_strength: 3 });
  assert.deepEqual(estimateResidual(ai, { trustworthiness: { valid: 2 } }, [{ strategy: 'likelihood', type: 'preventive', status: 'planned' }]), { trustworthiness: { valid: 2 } });
});

test('Basel: simulated yearly loss agrees with the exact mean, and indicators scale the frequency', () => {
  const m = load('basel-oprisk');
  // Symmetrical on a log scale, so sigma = ln(10) / 1.645 and the mean loss is known exactly.
  const sev = lognormalFrom({ min: 1000, likely: 10000, max: 100000 });
  assert.ok(Math.abs(sev.sigmaLow - Math.log(10) / 1.6448536) < 1e-6 && Math.abs(sev.sigmaHigh - sev.sigmaLow) < 1e-9);
  assert.ok(Math.abs(sev.mean / (10000 * Math.exp(sev.sigmaLow ** 2 / 2)) - 1) < 1e-6);
  // Whatever the shape of the range, 5% of the losses fall under it and 5% above.
  for (const r of [{ min: 80000, likely: 100000, max: 1000000 }, { min: 100, likely: 90000, max: 100000 }, { min: 500, likely: 500, max: 9000 }]) {
    const x = lognormalFrom(r);
    assert.ok(Math.abs(x.at(-1.6448536269514722) / r.min - 1) < 1e-9 && Math.abs(x.at(1.6448536269514722) / r.max - 1) < 1e-9);
    const rng = mulberry32(7);
    const draws = Float64Array.from({ length: 200000 }, () => x.at(normal(rng))).sort();
    if (r.min < r.likely) assert.ok(Math.abs(percentile(draws, 0.05) / r.min - 1) < 0.05, `P5 of ${JSON.stringify(r)}`);
    assert.ok(Math.abs(percentile(draws, 0.95) / r.max - 1) < 0.05, `P95 of ${JSON.stringify(r)}`);
    assert.ok(Math.abs(draws.reduce((s, v) => s + v, 0) / draws.length / x.mean - 1) < 0.03);
  }
  // A minimum of 0 is refused with a reason instead of being replaced by an invented one.
  const zero = assess(m, { loss_frequency: { min: 1, likely: 2, max: 3 }, loss_severity: { min: 0, likely: 100, max: 1000 } });
  assert.equal(zero.complete, false);
  assert.match(zero.errors[0].text, /above 0/);
  const inputs = { loss_frequency: { min: 10, likely: 10, max: 10 }, loss_severity: { min: 5000, likely: 10000, max: 20000 } };
  const exact = 10 * lognormalFrom(inputs.loss_severity).mean;
  const r = assess(m, inputs, { seed: 'x' });
  assert.ok(Math.abs(r.fair.mean / exact - 1) < 0.02, `${r.fair.mean} vs ${exact}`);
  assert.ok(r.fair.p999 > r.fair.p95 && Math.abs(r.fair.unexpected - (r.fair.p999 - r.fair.mean)) < 1e-6);
  assert.deepEqual(assess(m, inputs, { seed: 'x' }).fair.mean, r.fair.mean, 'same seed, same result');
  const breached = assess(m, { ...inputs, kri_status: 4 }, { seed: 'x' });
  assert.ok(Math.abs(breached.fair.mean / (1.5 * exact) - 1) < 0.02);
  assert.equal(scoreBreakdown(m, breached, t), 'Loss frequency × 1.5 (Key risk indicators)');
  // Large numbers of events use an approximation with the same mean.
  const many = { ...inputs, loss_frequency: { min: 400, likely: 400, max: 400 } };
  assert.ok(Math.abs(assess(m, many, { seed: 'x' }).fair.mean / (40 * exact) - 1) < 0.02);
  assert.equal(assess(m, { loss_frequency: inputs.loss_frequency }).complete, false);
  assert.equal(assess(m, { ...inputs, loss_severity: { min: 5, likely: 2, max: 9 } }).complete, false, 'ranges out of order are refused');
  assert.equal(assess(m, { ...inputs, loss_severity: { min: 0, likely: 0, max: 0 } }).score, 0);
  assert.equal(registerStats(m, [{ status: 'open', inherent_result: r }]).totalExposure.inherent, r.score);
});

test('Basel: many heavy-tailed losses a year give the same extreme years as drawing every loss', () => {
  const m = load('basel-oprisk');
  const sev = { min: 100, likely: 1000, max: 200000 };
  const inputs = { loss_frequency: { min: 400, likely: 400, max: 400 }, loss_severity: sev };
  const fast = assess(m, inputs, { seed: 'many' }).fair;
  const x = lognormalFrom(sev);
  const rng = mulberry32(11);
  const years = Float64Array.from({ length: 6000 }, () => {
    let s = 0;
    for (let n = poisson(rng, 400); n > 0; n--) s += x.at(normal(rng));
    return s;
  }).sort();
  for (const [p, v] of [[0.1, fast.p10], [0.5, fast.p50], [0.95, fast.p95]]) assert.ok(Math.abs(v / percentile(years, p) - 1) < 0.1, `${p}: ${v} vs ${percentile(years, p)}`);
  // Thousands of small losses stay quick.
  const t0 = performance.now();
  const many = assess(m, { loss_frequency: { min: 5000, likely: 10000, max: 20000 }, loss_severity: { min: 10, likely: 50, max: 300 } }, { seed: 'm' }).fair;
  assert.ok(performance.now() - t0 < 5000);
  const exact = ((5000 + 4 * 10000 + 20000) / 6) * lognormalFrom({ min: 10, likely: 50, max: 300 }).mean;
  assert.ok(Math.abs(many.mean / exact - 1) < 0.02, `${many.mean} vs ${exact}`);
});

test('CNIL PIA: severe harm stays above the acceptable level even when unlikely', () => {
  const m = load('cnil-pia');
  assert.equal(assess(m, { severity: 4, likelihood: 1 }).band.id, 'high');
  assert.equal(assess(m, { severity: 1, likelihood: 4 }).band.id, 'limited');
  assert.equal(assess(m, { severity: 4, likelihood: 3 }).band.id, 'maximum');
  assert.deepEqual(checklistField(m).options.length, 3);
});

test('guided checklists: a question and sample risks for every category', () => {
  for (const id of NEW.filter((x) => x !== 'monarc')) {
    const m = load(id);
    const f = checklistField(m);
    const ideas = checklistIdeas(m, f);
    for (const o of f.options) assert.ok(ideas.get(o).length >= 1, `${id}: ${o} has a sample`);
    for (const [o, list] of ideas) for (const s of list) assert.equal(scenarioFill(m, s, t)[f.id], o, `${id}: ${s.id} is filed where it was shown`);
  }
  // A risk written by hand gets controls for its category, not for words that happen to match.
  const own = { title: 'Build server accepts unsigned packages', data: { stride_category: 'Tampering' }, meta: { category: '' } };
  const proposed = suggestControls(own, load('stride-pasta'), { t }).map((x) => x.control);
  assert.ok(proposed.length >= 5 && !proposed.slice(0, 5).some((c) => c.id.startsWith('phy-')), proposed.map((c) => c.id).join(', '));
  assert.equal(checklistField(load('iso-27005')), null);
  const basel = load('basel-oprisk');
  assert.equal(scenarioFill(basel, scenarioById.get('ops-rogue-trading'), t).loss_event_type, 'Internal fraud');
  assert.equal(scenarioFill(load('stride-pasta'), scenarioById.get('cyb-ddos'), t).stride_category, 'Denial of service');
});

test('new methods are wired in: options, treatment phase, examples, guide and hybrids', () => {
  assert.equal(strategyOfOption('deny'), 'avoid');
  for (const id of NEW) {
    const m = load(id);
    assert.ok(treatmentPhase(m), `${id} has a treatment phase`);
    assert.ok(SCENARIOS.filter((s) => s.methods?.includes(id)).length >= 8, `${id} has classic examples`);
    assert.ok(m.components.treatment.options.some((o) => strategyOfOption(o.id) === 'accept'));
  }
  for (const m of lib) for (const q of QUESTIONS) for (const o of q.options) assert.ok(Number.isInteger(m.fit[q.id][o.id]), `${m.id}: fit for ${q.id}.${o.id}`);
  const first = (a) => recommend(a, lib).ranked[0].id;
  assert.equal(first({ domain: 'privacy', alignment: 'gdpr' }), 'cnil-pia');
  assert.equal(first({ domain: 'ai', alignment: 'iso42001' }), 'nist-ai-rmf');
  assert.equal(first({ domain: 'financial', quant: 'yes', alignment: 'basel' }), 'basel-oprisk');
  assert.equal(first({ domain: 'cyber', alignment: 'iso27001', size: 'small', effort: 'light', quant: 'no', data: 'low' }), 'monarc');
  // Every combination the guide can suggest is valid.
  const opts = (id) => [...QUESTIONS.find((q) => q.id === id).options.map((o) => o.id), undefined];
  const seen = new Set();
  for (const domain of opts('domain')) for (const alignment of opts('alignment')) for (const quant of opts('quant')) for (const size of ['small', 'large'])
    for (const h of recommend({ domain, alignment, quant, size, effort: 'thorough' }, lib).hybrids) {
      if (seen.has(h.title)) continue;
      seen.add(h.title);
      const doc = composeMethodology(h.spec, lib);
      const v = validateMethodology(doc);
      assert.ok(v.valid, `${h.title}: ${JSON.stringify(v.errors)}`);
      for (const [slot, n] of [['fields', h.spec.picks.fields.length], ['factors', h.spec.picks.factors.length]]) assert.equal(doc.components[slot].length, n, `${h.title}: every ${slot} exists`);
    }
  assert.ok(seen.size >= 11, [...seen].join(', '));
});

test('validation catches incomplete modifiers, checklists and loss distributions', () => {
  const broken = (id, change) => {
    const m = load(id);
    change(m.components);
    return validateMethodology(m).errors.map((e) => e.msg).join(' | ');
  };
  assert.match(broken('stride-pasta', (c) => delete c.factors[2].scale.levels[0].multiplier), /multiplier/);
  assert.match(broken('cnil-pia', (c) => c.fields.find((f) => f.prompts).prompts.pop()), /one question per option/);
  assert.match(broken('basel-oprisk', (c) => c.factors.shift()), /loss_frequency/);
  assert.match(broken('basel-oprisk', (c) => (c.levels.basis = 'normalized')), /currency basis/);
});

// ---------- API ----------
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
// ---------- accuracy ----------
const secondary = { tef: { min: 1, likely: 2, max: 4 }, vulnerability: { min: 0.1, likely: 0.2, max: 0.4 }, primary_loss: { min: 1e4, likely: 5e4, max: 2e5 } };
const fairInputs = (extra = {}) => {
  const m = load('fair');
  const byRole = { ...secondary, ...extra };
  return [m, Object.fromEntries(m.components.factors.filter((f) => byRole[f.role]).map((f) => [f.id, byRole[f.role]]))];
};

test('FAIR: exact expected loss, half-filled secondary loss is asked for, impossible values are refused', () => {
  const full = { secondary_probability: { min: 0.1, likely: 0.3, max: 0.5 }, secondary_loss: { min: 1e4, likely: 1e5, max: 5e5 } };
  const e = (r) => (r.min + 4 * r.likely + r.max) / 6;
  const want = e(secondary.tef) * e(secondary.vulnerability) * (e(secondary.primary_loss) + e(full.secondary_probability) * e(full.secondary_loss));
  const a = assess(...fairInputs(full), { seed: 'x' });
  assert.ok(Math.abs(a.fair.mean / want - 1) < 1e-9);
  assert.equal(assess(...fairInputs(full), { seed: 'y' }).score, a.score, 'the level does not depend on the draw');
  assert.equal(assess(...fairInputs(), { seed: 'x' }).complete, true, 'secondary loss stays optional');
  assert.equal(assess(...fairInputs({ secondary_probability: full.secondary_probability })).complete, false);
  assert.equal(assess(...fairInputs({ ...full, secondary_loss: { min: 1e4 } })).missing.length, 1);
  assert.equal(assess(...fairInputs({ vulnerability: { min: 20, likely: 30, max: 60 } })).errors.length, 1);
  assert.equal(assess(...fairInputs({ tef: { min: -1, likely: 2, max: 3 } })).errors.length, 1);
  // The curve starts at the chance of any loss, not at 100%.
  assert.equal(a.fair.lec[0][1], a.fair.probAnyLoss);
  assert.equal(a.fair.lec.at(-1)[1], 0);
});

test('totals add expected losses even when levels are read from a percentile', () => {
  const [m, inputs] = fairInputs();
  const p90 = structuredClone(m);
  p90.components.scoring.params.bandStat = 'p90';
  const risk = { inherent: inputs, status: 'open', inherent_result: assess(p90, inputs, { seed: 'a' }) };
  const mean = risk.inherent_result.fair.mean;
  assert.notEqual(risk.inherent_result.score, mean);
  assert.ok(Math.abs(registerStats(p90, [risk, risk]).totalExposure.inherent / (2 * mean) - 1) < 1e-9);
});

test('levels with the same name stay apart on the dashboard when their scales differ', () => {
  const row = (id, inherent) => {
    const methodology = load(id);
    return { id, methodology, risks: [{ id, ref: id, status: 'open', inherent_result: assess(methodology, inherent), treatment: {} }] };
  };
  const rows = portfolioRows([row('lightweight-3x3', { likelihood: 3, impact: 3 }), row('iso-31000', { likelihood: 3, impact: { financial: 4 } })]);
  const high = byLevel(rows).filter((x) => x.label === 'High');
  assert.equal(high.length, 2);
  assert.ok(high.every((x) => x.shared && x.n === 1));
  assert.equal(rows.filter((r) => matches(r, { level: { value: high[0].id } })).length, 1);
});

test('velocity puts the faster of two equal risks first, and blank modifiers are named', () => {
  const coso = load('coso-erm');
  const risk = (ref, velocity) => ({ ref, status: 'open', inherent_result: assess(coso, { likelihood: 3, impact: 4, velocity }) });
  assert.deepEqual(topRisks([risk('slow', 1), risk('fast', 3)]).map((r) => r.ref), ['fast', 'slow']);
  const stride = load('stride-pasta');
  const blank = Object.fromEntries(stride.components.factors.filter((f) => f.effect !== 'modifier').map((f) => [f.id, f.dimensions ? { [f.dimensions[0].id]: 3 } : 3]));
  assert.equal(assess(stride, blank).neutral.length, 1);
  assert.equal(assess(stride, { ...blank, control_strength: 1 }).neutral, undefined);
});

test('Basel event types follow the cause of the loss, and only operational risks have one', () => {
  const type = (id) => scenarioFill(load('basel-oprisk'), scenarioById.get(id)).loss_event_type;
  assert.equal(type('ops-cargo-theft'), 'External fraud');
  assert.equal(type('hse-warehouse-fire'), 'Damage to physical assets');
  assert.equal(type('tpr-cloud-outage'), 'Business disruption and system failures');
  assert.equal(type('str-disruptive-competitor'), undefined);
});

test('every method says which of its scales and thresholds are its own', () => {
  for (const f of fs.readdirSync(new URL('../methodologies/', import.meta.url)).filter((x) => x.endsWith('.json'))) {
    const m = load(f.slice(0, -5));
    if (!['custom', 'hybrid'].includes(m.kind)) assert.ok(m.components.levels.note || m.components.scoring.params?.note, m.id);
  }
  assert.ok(load('iso-31000').components.process.phases.some((p) => p.id === 'communicate'));
});

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-fw-'));
let proc;
let cookie = '';
async function req(method, url, body) {
  const res = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const text = await res.text();
  try {
    return { status: res.status, data: JSON.parse(text) };
  } catch {
    return { status: res.status, data: text };
  }
}
before(async () => {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, CYPHER_RISK_PORT: String(PORT), CYPHER_RISK_DATA: dataDir, CYPHER_RISK_LOG: '' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server did not start');
});
after(async () => {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
  }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('from a checklist to a report, in both languages, for each new method', async () => {
  assert.equal((await req('POST', '/api/auth/setup', { username: 'admin', displayName: 'Ada Admin', password: 'Correct-Horse-42!' })).status, 200);
  for (const id of NEW) {
    const m = load(id);
    const f = checklistField(m);
    const reg = (await req('POST', '/api/registers', { name: id, methodologyId: id })).data;
    const own = f ? [{ title: 'Our own finding about the loading dock', data: { [f.id]: f.options[1], nonsense: 'x' } }] : [{ title: 'Our own finding about the loading dock' }];
    // The group's own risks are enough: no library scenario is needed.
    const made = await req('POST', `/api/registers/${reg.id}/from-library`, { scenario_ids: [], custom: own });
    assert.equal(made.data.created, 1, id);
    const picks = SCENARIOS.filter((s) => s.methods?.includes(id)).slice(0, 4).map((s) => s.id);
    assert.equal((await req('POST', `/api/registers/${reg.id}/from-library`, { scenario_ids: picks })).data.created, picks.length);
    const view = (await req('GET', `/api/registers/${reg.id}`)).data;
    const mine = view.risks.find((r) => r.title.startsWith('Our own'));
    if (f) assert.deepEqual(mine.data, { [f.id]: f.options[1] }, 'filed under its category, unknown fields dropped');
    const inherent = id === 'basel-oprisk' ? { loss_frequency: { min: 1, likely: 2, max: 4 }, loss_severity: { min: 1000, likely: 9000, max: 90000 }, kri_status: 3 } : id === 'stride-pasta' ? { exploitability: 4, impact: 4, control_strength: 2 } : null;
    if (inherent) {
      const saved = (await req('PUT', `/api/risks/${mine.id}`, { ...mine, inherent })).data;
      assert.ok(saved.inherent_result.complete && saved.inherent_result.modifiers.length === 1);
    } else assert.ok(view.risks.filter((r) => r.inherent_result?.complete).length === picks.length, `${id}: typical ratings give a first assessment`);
    for (const lang of ['en', 'fr']) {
      const report = (await req('GET', `/api/registers/${reg.id}/report?lang=${lang}`)).data;
      assert.match(report, /Our own finding/);
      assert.ok(!/undefined|NaN|\[object/.test(report.replace(/data:[^"')]+/g, '')), `${id} ${lang}: clean report`);
      if (id === 'basel-oprisk') assert.match(report, lang === 'en' ? /Unexpected loss/ : /Perte inattendue/);
    }
    assert.equal((await req('GET', `/api/registers/${reg.id}/export?lang=fr`)).status, 200);
  }
  assert.equal((await req('GET', '/api/portfolio')).status, 200);
  assert.equal((await req('POST', `/api/registers/${(await req('GET', '/api/registers')).data[0].id}/from-library`, { scenario_ids: [] })).status, 400);
});
