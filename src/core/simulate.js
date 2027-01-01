// "What if": the levels of a register with some treatment actions done and others not, what they cost, and the
// choice that lowers the most risk within a budget. Works on estimates (kb/index.js): a help to decide, not a
// measurement.
import { assess, isMoneyModel } from './engine.js';
import { estimateResidual } from './kb/index.js';
import { bandsOf } from './stats.js';

const rankOf = (method, res) => bandsOf(method).findIndex((b) => b.id === res?.band?.id);

/** The risks that can be simulated, with their actions. */
export function simulable(risks) {
  return risks.filter((r) => r.status !== 'closed' && r.inherent_result?.complete).map((r) => ({ r, actions: (r.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled') }));
}
export const actionKey = (r, a) => `${r.id}:${a.id}`;

export class Simulation {
  constructor(method, risks) {
    // Fewer simulated years than a real assessment: many combinations are tried.
    this.method = isMoneyModel(method) ? { ...method, components: { ...method.components, scoring: { ...method.components.scoring, params: { ...method.components.scoring.params, iterations: 1000 } } } } : method;
    this.money = isMoneyModel(method);
    this.rows = simulable(risks);
    this.cache = new Map();
    this.appetite = bandsOf(method).findIndex((b) => b.id === method.components.levels?.appetite);
  }
  /** Result of one risk with some of its actions in place. */
  result(row, ids) {
    const key = `${row.r.id}|${[...ids].sort().join(',')}`;
    if (!this.cache.has(key)) this.cache.set(key, assess(this.method, estimateResidual(this.method, row.r.inherent, row.actions.filter((a) => ids.has(a.id))), { seed: row.r.id }));
    return this.cache.get(key);
  }
  /** What a result weighs: money a year, or the position of the level and, within it, of the score. */
  weight(res) {
    return this.money ? res.fair?.mean ?? 0 : rankOf(this.method, res) + (res.normalized ?? 0) / 10;
  }
  /** selected: Set of action keys counted as in place. */
  run(selected) {
    const out = { rows: [], cost: 0, unpriced: 0, above: [0, 0], weight: [0, 0] };
    for (const row of this.rows) {
      const ids = new Set(row.actions.filter((a) => selected.has(actionKey(row.r, a))).map((a) => a.id));
      const before = row.r.inherent_result;
      const after = this.result(row, ids);
      out.rows.push({ ...row, ids, before, after, moved: rankOf(this.method, before) - rankOf(this.method, after) });
      [before, after].forEach((res, i) => {
        if (this.appetite >= 0 && rankOf(this.method, res) > this.appetite) out.above[i]++;
        out.weight[i] += this.weight(i ? res : this.result(row, new Set()));
      });
      for (const a of row.actions) {
        if (!ids.has(a.id) || a.status === 'done') continue;
        if (Number.isFinite(a.cost)) out.cost += a.cost;
        else out.unpriced++;
      }
    }
    return out;
  }
  /**
   * The actions to add to `fixed` (those already done) that lower the most risk for a budget. Takes, again and
   * again, the action or the group of actions of one risk with the best gain for its cost. Actions without a cost
   * are left out: nobody can say whether they fit.
   */
  best(budget, fixed = new Set()) {
    const chosen = new Set(fixed);
    let left = budget;
    for (;;) {
      let top = null;
      for (const row of this.rows) {
        const on = new Set(row.actions.filter((a) => chosen.has(actionKey(row.r, a))).map((a) => a.id));
        const free = row.actions.filter((a) => !on.has(a.id) && a.status !== 'done' && Number.isFinite(a.cost)).sort((a, b) => a.cost - b.cost);
        if (!free.length) continue;
        const now = this.weight(this.result(row, on));
        // One action, or the cheapest two, three… together: a level often only moves with several.
        const tries = [...free.map((a) => [a]), ...free.slice(1).map((_, i) => free.slice(0, i + 2))];
        for (const t of tries) {
          const cost = t.reduce((s, a) => s + a.cost, 0);
          if (cost > left) continue;
          const gain = now - this.weight(this.result(row, new Set([...on, ...t.map((a) => a.id)])));
          if (gain <= 1e-9) continue;
          const value = gain / Math.max(cost, 1e-6);
          if (!top || value > top.value) top = { value, cost, keys: t.map((a) => actionKey(row.r, a)) };
        }
      }
      if (!top) break;
      top.keys.forEach((k) => chosen.add(k));
      left -= top.cost;
    }
    return chosen;
  }
}
