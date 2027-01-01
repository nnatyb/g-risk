import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assess, heatmapGrid } from '../src/core/engine.js';
import { heatmapCounts, topRisks } from '../src/core/stats.js';
import { validateMethodology } from '../src/core/validate.js';
import { composeMethodology, forkMethodology, takeSlot } from '../src/core/compose.js';
import { recommend } from '../src/core/recommend.js';
import { renderMindMapSvg, layoutMindMap, statusSummary } from '../src/core/mindmap.js';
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

test('FMEA: severe failures rise with their occurrence, and the label never contradicts the RPN', () => {
  const m = get('fmea');
  const at = (severity, occurrence, detection) => assess(m, { severity, occurrence, detection });
  assert.deepEqual([at(10, 1, 1), at(10, 1, 10), at(10, 2, 1), at(9, 4, 1), at(10, 10, 1)].map((r) => [r.score, r.band.id]), [[10, 'low'], [100, 'medium'], [20, 'medium'], [36, 'high'], [100, 'high']]);
  assert.ok(m.components.levels.bands.every((b) => !/\d/.test(b.label)));
});

test('OCTAVE Allegro: pools follow the published matrix and empty areas count as Low', () => {
  const m = get('octave-allegro');
  const areas = m.components.factors.find((f) => f.id === 'impact').dimensions.map((d) => d.id);
  const all = (v, over = {}) => ({ ...Object.fromEntries(areas.map((id) => [id, v])), ...over });
  const pool = (probability, impact) => assess(m, { probability, impact }).band.id;
  // Impact scores 15, 16, 29, 30 and 45, each with low, medium and high probability.
  const cases = { 15: all(1), 16: all(1, { legal: 2 }), 29: all(2, { legal: 1 }), 30: all(2), 45: all(3) };
  const got = Object.entries(cases).map(([score, impact]) => {
    assert.equal(assess(m, { probability: 1, impact }).score, Number(score));
    return [1, 2, 3].map((p) => pool(p, impact).slice(-1)).join('');
  });
  assert.deepEqual(got, ['432', '322', '322', '321', '321']);
  // One area rated: the others count as Low, and the result says so.
  const one = assess(m, { probability: 2, impact: { reputation: 3 } });
  const full = assess(m, { probability: 2, impact: all(1, { reputation: 3 }) });
  assert.deepEqual([one.score, one.band.id, one.assumed.length], [full.score, full.band.id, 4]);
  assert.equal(full.assumed, undefined);
  assert.equal(assess(m, { probability: 2, impact: {} }).complete, false);
  // The heat map has one column per score range.
  const g = heatmapGrid(m);
  assert.deepEqual(g.cols.map((c) => c.label), ['0–15', '16–29', '30–45']);
  assert.deepEqual(g.grid.map((r) => r.map((x) => x.band.id.slice(-1)).join('')), ['433', '322', '221']);
  assert.deepEqual(heatmapCounts(m, [{ ref: 'R1', inherent_result: full }], 'inherent')[1], [[], ['R1'], []]);
  const bad = structuredClone(m);
  bad.components.scoring.params.columns = [0, 30, 16];
  assert.equal(validateMethodology(bad).valid, false);
});

test('top risks: the level comes first, then the score', () => {
  const m = get('fmea');
  const risk = (ref, severity, occurrence, detection) => ({ ref, status: 'open', inherent_result: assess(m, { severity, occurrence, detection }) });
  // A = 96 (Low), B = 45 raised to High, C = 150 (Medium), D = 180 raised to High.
  const order = topRisks([risk('A', 4, 4, 6), risk('B', 9, 5, 1), risk('C', 5, 5, 6), risk('D', 9, 4, 5)], 4).map((r) => r.ref);
  assert.deepEqual(order, ['D', 'B', 'C', 'A']);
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

test('register map: tasks only follow real risks and their stage of handling', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../methodologies/iso-27005.json', import.meta.url), 'utf8'));
  const reg = { id: 'g', name: 'R', methodology: m };
  const sum = (tree) => statusSummary(tree);
  // No risks: no task at all, only a prompt to add one.
  const empty = registerMap(reg, []);
  assert.deepEqual(empty.children.map((n) => n.id), ['start']);
  assert.deepEqual(sum(empty), { done: 0, todo: 0, warn: 0, alert: 0 });
  // A new risk: its own tasks, none of the treatment follow-up steps yet, nothing counted twice.
  const fresh = { id: 'r1', ref: 'R-001', title: 'x', data: {}, inherent: {}, treatment: {}, status: 'open' };
  let tree = registerMap(reg, [fresh]);
  const steps = (tr) => tr.children.find((n) => n.id === 'tasks').children.map((n) => n.id);
  assert.deepEqual(steps(tree), ['t-describe', 't-owner', 't-inherent', 't-treatment', 't-review']);
  const s1 = sum(tree);
  assert.equal(s1.done + s1.todo + s1.warn + s1.alert, riskTasks(fresh, m).length, 'one counted task per risk task');
  assert.ok(!tree.children.some((n) => n.id === 'treat' || n.id === 'monitor'), 'no treatment or review branch before any decision or date');
  // Once treated, the follow-up steps appear with the actions.
  const treated = { ...fresh, treatment: { option: 'modify', actions: [{ id: 'a1', title: 'Backups', status: 'done' }] } };
  tree = registerMap(reg, [treated]);
  assert.ok(steps(tree).includes('t-plan') && steps(tree).includes('t-residual'));
  assert.equal(tree.children.find((n) => n.id === 'treat').children[0].children[0].children[0].status, 'done');
  // Closed risks have no open tasks.
  assert.deepEqual(steps(registerMap(reg, [{ ...fresh, status: 'closed' }])), []);
});

test('interface: no attribute is written as escaped text, and page numbers are sensible', async () => {
  // In html``, ${x ? 'draggable="true"' : ''} is escaped and the attribute has no effect: write draggable="${x}".
  const files = ['app.js', ...['lib', 'views'].flatMap((d) => fs.readdirSync(new URL(`../public/${d}`, import.meta.url)).map((n) => `${d}/${n}`))].filter((n) => n.endsWith('.js'));
  for (const n of files) assert.doesNotMatch(fs.readFileSync(new URL(`../public/${n}`, import.meta.url), 'utf8'), /[?:] '[a-z-]+="[^']*"'/, n);
  const src = fs.readFileSync(new URL('../public/lib/pager.js', import.meta.url), 'utf8').replace(/^import .*$/gm, '');
  const { pageNumbers } = await import(`data:text/javascript,${encodeURIComponent(src)}`);
  assert.deepEqual(pageNumbers(1, 1), [1]);
  assert.deepEqual(pageNumbers(1, 4), [1, 2, 3, 4]);
  assert.deepEqual(pageNumbers(10, 50), [1, 2, null, 9, 10, 11, null, 49, 50]);
  assert.deepEqual(pageNumbers(50, 50), [1, 2, null, 49, 50]);
});
