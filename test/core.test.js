import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assess, heatmapGrid } from '../src/core/engine.js';
import { validateMethodology } from '../src/core/validate.js';
import { composeMethodology, forkMethodology, takeSlot } from '../src/core/compose.js';
import { recommend } from '../src/core/recommend.js';
import { renderMindMapSvg, layoutMindMap } from '../src/core/mindmap.js';
import { methodologyMap, registerMap, riskTasks } from '../src/core/mindmaps.js';

const lib = fs.readdirSync('methodologies').filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(`methodologies/${f}`, 'utf8')));
const get = (id) => lib.find((m) => m.id === id);

test('every built-in methodology is valid', () => {
  for (const m of lib) assert.ok(validateMethodology(m).valid, `${m.id}: ${JSON.stringify(validateMethodology(m).errors)}`);
  for (const id of ['fair', 'ebios-rm', 'iso-27005', 'octave-s', 'octave-allegro', 'mehari']) assert.ok(get(id), id);
});

test('product scoring, dimensions and bands', () => {
  const r = assess(get('iso-31000'), { likelihood: 4, impact: { financial: 2, people: 5 } });
  assert.equal(r.score, 20);
  assert.equal(r.band.id, 'extreme');
  assert.equal(assess(get('iso-31000'), { likelihood: 4 }).complete, false);
});

test('matrix scoring follows the lookup table', () => {
  const nist = get('nist-800-30');
  assert.equal(assess(nist, { likelihood: 5, impact: 5 }).band.id, 'very_high');
  assert.equal(assess(nist, { likelihood: 1, impact: 5 }).band.id, 'low');
  assert.equal(heatmapGrid(nist).grid.length, 5);
});

test('FMEA severity escalation overrides a low RPN', () => {
  const r = assess(get('fmea'), { severity: 10, occurrence: 1, detection: 1 });
  assert.equal(r.score, 10);
  assert.equal(r.band.id, 'high');
});

test('FAIR simulation is reproducible per seed and plausible', () => {
  const fair = get('fair');
  const inputs = { tef: { min: 1, likely: 2, max: 4 }, vulnerability: { min: 0.5, likely: 0.5, max: 0.5 }, primary_loss: { min: 100000, likely: 100000, max: 100000 } };
  const a = assess(fair, inputs, { seed: 'r1' });
  const b = assess(fair, inputs, { seed: 'r1' });
  assert.equal(a.score, b.score);
  // expected ≈ 2.17 events × 0.5 × 100k ≈ 108k
  assert.ok(a.fair.mean > 80000 && a.fair.mean < 140000, String(a.fair.mean));
  assert.equal(assess(fair, { ...inputs, tef: { min: 5, likely: 1, max: 2 } }).complete, false);
});

test('composing parts of several methodologies, with validation of mismatches', () => {
  const doc = composeMethodology(
    {
      name: 'EBIOS + FAIR',
      picks: {
        process: 'ebios-rm',
        fields: [{ from: 'ebios-rm', id: 'feared_event' }, { from: 'iso-27005', id: 'asset' }],
        factors: ['tef', 'vulnerability', 'primary_loss'].map((id) => ({ from: 'fair', id })),
        scoring: 'fair',
        levels: 'fair',
        treatment: 'mehari',
        monitoring: 'ebios-rm',
      },
    },
    lib,
  );
  assert.ok(validateMethodology(doc).valid, JSON.stringify(validateMethodology(doc).errors));
  assert.equal(doc.provenance.fields.asset, 'iso-27005');
  // NIST's 5×5 matrix with OCTAVE-S's 3-level scales must be flagged
  const bad = takeSlot(forkMethodology(get('octave-s')), 'scoring', get('nist-800-30'));
  assert.ok(validateMethodology(bad).errors.some((e) => /matrix must be 3 × 3/.test(e.msg)));
});

test('the selection guide ranks fitting methodologies and proposes hybrids', () => {
  const r = recommend({ domain: 'cyber', quant: 'yes', alignment: 'anssi', effort: 'thorough' }, lib);
  assert.ok(r.ranked.slice(0, 3).some((x) => x.id === 'fair' || x.id === 'ebios-rm'));
  assert.ok(r.hybrids.some((h) => /EBIOS/.test(h.title)));
  for (const h of r.hybrids) assert.ok(validateMethodology(composeMethodology(h.spec, lib)).valid, h.title);
});

test('mind maps lay out without overlaps and carry task status', () => {
  const m = get('ebios-rm');
  const tree = methodologyMap(m);
  const { nodes } = layoutMindMap(tree, new Set());
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      const overlap = Math.abs(a._x - b._x) < (a._w + b._w) / 2 && Math.abs(a._y - b._y) < (a._h + b._h) / 2;
      assert.ok(!overlap, `"${a.label}" overlaps "${b.label}"`);
    }
  }
  const reg = { id: 'g', name: 'R', methodology: m };
  const risk = { id: 'r', ref: 'R-001', title: 'x', data: {}, inherent: {}, treatment: {}, status: 'open' };
  assert.ok(riskTasks(risk, m).some((t) => t.status !== 'done'));
  assert.match(renderMindMapSvg(registerMap(reg, [risk])), /^<svg/);
});
