// Rating a risk together: what each person votes on, and what the votes say. Shared by the server and the page.
import { sortedLevels } from './engine.js';

const PARTS = ['min', 'likely', 'max'];

/** What is voted on, one line per choice: [{ key, factor, part, label, sub, levels, unit }]. */
export function voteItems(method) {
  return method.components.factors.filter((f) => f.inScore !== false && f.effect !== 'modifier').flatMap((f) => {
    if (f.scale.type === 'range') return PARTS.map((part) => ({ key: `${f.id}.${part}`, factor: f.id, part, label: f.label, levels: null, unit: f.scale.unit ?? '' }));
    const levels = sortedLevels(f.scale).map((l) => ({ value: l.value, label: l.label, description: l.description ?? '' }));
    if (f.dimensions?.length) return f.dimensions.map((d) => ({ key: `${f.id}.${d.id}`, factor: f.id, part: d.id, label: f.label, sub: d.label, levels }));
    return [{ key: f.id, factor: f.id, part: null, label: f.label, levels }];
  });
}

/** Keeps the votes that fit the method: { key: number }. */
export function cleanVote(items, input) {
  const out = {};
  for (const i of items) {
    const raw = input?.[i.key];
    if (raw === '' || raw === null || raw === undefined) continue;
    const v = Number(raw);
    if (!Number.isFinite(v) || (i.levels ? !i.levels.some((l) => l.value === v) : v < 0 || (i.unit === 'probability' && v > 1))) continue;
    out[i.key] = v;
  }
  return out;
}

/**
 * What the votes say about each item: { n, middle, low, high, counts: Map(value → n), apart }.
 * The middle vote is one that was cast; between two, the higher one. `apart`: votes two levels apart or more.
 */
export function summarizeVotes(items, votes) {
  return new Map(items.map((i) => {
    const list = votes.map((v) => v[i.key]).filter((v) => v !== undefined).sort((a, b) => a - b);
    const counts = new Map();
    for (const v of list) counts.set(v, (counts.get(v) ?? 0) + 1);
    const at = (v) => i.levels?.findIndex((l) => l.value === v) ?? 0;
    return [i.key, { n: list.length, middle: list[Math.floor(list.length / 2)], low: list[0], high: list.at(-1), counts, apart: i.levels ? Math.abs(at(list.at(-1)) - at(list[0])) >= 2 : list.length > 1 && list.at(-1) > 3 * list[0] }];
  }));
}

/** Ratings as a risk holds them, from { key: value }. */
export function toInputs(items, values) {
  const out = {};
  for (const i of items) {
    const v = values[i.key];
    if (v === undefined) continue;
    if (i.part) (out[i.factor] ??= {})[i.part] = v;
    else out[i.factor] = v;
  }
  return out;
}
