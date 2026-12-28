// What changed in a register between two dates: two frozen versions, or a version and today. Shared by the server
// and the pages.
import { bandsOf, currentResult } from './stats.js';

const rankOf = (method, r) => {
  const b = currentResult(r)?.band;
  return b ? bandsOf(method).findIndex((x) => x.id === b.id) : -1;
};
const live = (r) => (r.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled');

const ITEMS = { phases: (c) => c.process.phases, fields: (c) => c.fields, factors: (c) => c.factors, bands: (c) => c.levels.bands, options: (c) => c.treatment.options };
const newerThan = (a, b) => {
  const n = (v) => String(v ?? '0').split('.').map((x) => parseInt(x, 10) || 0);
  const [x, y] = [n(a), n(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};
/**
 * What a newer version of a methodology changes: { version, parts: { fields: { added, removed, changed }, … }, scoring },
 * the lists holding labels. null when `next` is not newer.
 */
export function methodUpdate(method, next) {
  if (!next || next.id !== method.id || !newerThan(next.version, method.version)) return null;
  const parts = {};
  for (const [k, list] of Object.entries(ITEMS)) {
    const [a, b] = [list(method.components), list(next.components)].map((l) => new Map(l.map((x) => [x.id, x])));
    const name = (x) => x.label ?? x.name;
    const out = {
      added: [...b.values()].filter((x) => !a.has(x.id)).map(name),
      removed: [...a.values()].filter((x) => !b.has(x.id)).map(name),
      changed: [...b.values()].filter((x) => a.has(x.id) && JSON.stringify(a.get(x.id)) !== JSON.stringify(x)).map(name),
    };
    if (out.added.length || out.removed.length || out.changed.length) parts[k] = out;
  }
  return { version: next.version, parts, scoring: JSON.stringify(method.components.scoring) !== JSON.stringify(next.components.scoring) || JSON.stringify(method.components.levels.escalations ?? []) !== JSON.stringify(next.components.levels.escalations ?? []) };
}

/** Figures of one side: open risks, above appetite, average position of the levels, actions done. */
export function figures({ methodology, risks }) {
  const bands = bandsOf(methodology);
  const appetite = bands.findIndex((b) => b.id === methodology.components.levels?.appetite);
  const open = risks.filter((r) => r.status !== 'closed');
  const ranks = open.map((r) => rankOf(methodology, r)).filter((x) => x >= 0);
  const acts = open.flatMap(live);
  const money = open.map((r) => currentResult(r)?.fair?.mean).filter(Number.isFinite);
  return {
    risks: risks.length,
    open: open.length,
    above: appetite < 0 ? null : ranks.filter((x) => x > appetite).length,
    average: ranks.length ? ranks.reduce((s, x) => s + x, 0) / ranks.length + 1 : null,
    levels: bands.length,
    actions: acts.length,
    done: acts.filter((a) => a.status === 'done').length,
    exposure: money.length ? money.reduce((s, x) => s + x, 0) : null,
    byBand: Object.fromEntries(bands.map((b, i) => [b.id, ranks.filter((x) => x === i).length])),
  };
}

/**
 * before, after: { methodology, risks }. Returns the figures of both sides and the risks that changed:
 *   [{ id, ref, title, kinds: ['new'|'removed'|'closed'|'reopened'|'up'|'down'|'assessed'|'decision'|'owner'|'actions'], from, to, ... }]
 */
export function compareRegisters(before, after) {
  const old = new Map(before.risks.map((r) => [r.id, r]));
  const rows = [];
  const label = (r) => currentResult(r)?.band ?? null;
  for (const r of after.risks) {
    const o = old.get(r.id);
    old.delete(r.id);
    if (!o) {
      rows.push({ id: r.id, ref: r.ref, title: r.title, kinds: ['new'], from: null, to: label(r), status: ['', r.status] });
      continue;
    }
    const kinds = [];
    if (o.status !== 'closed' && r.status === 'closed') kinds.push('closed');
    if (o.status === 'closed' && r.status !== 'closed') kinds.push('reopened');
    const [a, b] = [rankOf(before.methodology, o), rankOf(after.methodology, r)];
    if (a < 0 && b >= 0) kinds.push('assessed');
    else if (a >= 0 && b > a) kinds.push('up');
    else if (b >= 0 && b < a) kinds.push('down');
    if ((o.treatment?.option ?? '') !== (r.treatment?.option ?? '')) kinds.push('decision');
    if ((o.owner ?? '') !== (r.owner ?? '')) kinds.push('owner');
    const done = (x) => live(x).filter((y) => y.status === 'done').length;
    if (done(o) !== done(r) || live(o).length !== live(r).length) kinds.push('actions');
    if (kinds.length) rows.push({ id: r.id, ref: r.ref, title: r.title, kinds, from: label(o), to: label(r), status: [o.status, r.status], decision: [o.treatment?.option ?? '', r.treatment?.option ?? ''], owner: [o.owner ?? '', r.owner ?? ''], actions: [`${done(o)}/${live(o).length}`, `${done(r)}/${live(r).length}`] });
  }
  for (const o of old.values()) rows.push({ id: o.id, ref: o.ref, title: o.title, kinds: ['removed'], from: label(o), to: null, status: [o.status, ''] });
  const weight = { up: 0, reopened: 1, new: 2, assessed: 3, down: 4, closed: 5, removed: 6, decision: 7, owner: 8, actions: 9 };
  rows.sort((x, y) => Math.min(...x.kinds.map((k) => weight[k])) - Math.min(...y.kinds.map((k) => weight[k])) || String(x.ref).localeCompare(String(y.ref)));
  const count = (k) => rows.filter((x) => x.kinds.includes(k)).length;
  return { before: figures(before), after: figures(after), rows, counts: Object.fromEntries(Object.keys(weight).map((k) => [k, count(k)])) };
}

/** Does a change need its reason written down? Level, decision and status are what an auditor asks about. */
export function reasonNeeded(before, after) {
  if (!before) return false;
  const band = (r, k) => (r[`${k}_result`]?.complete ? r[`${k}_result`].band?.id ?? '' : '');
  const rated = (k) => band(before, k) && band(before, k) !== band(after, k);
  return rated('inherent') || rated('residual') || Boolean(before.treatment?.option && before.treatment.option !== (after.treatment?.option ?? '')) || before.status !== after.status;
}
