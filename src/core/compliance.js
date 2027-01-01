// Compliance of a register with frameworks such as ISO/IEC 27001: the state of each item, worked out from the
// controls that answer it (their treatment actions and their tests) unless somebody states it, and the Statement
// of Applicability. Shared by the server (exports, reports) and the pages.
import { makeT, N_ } from './i18n.js';
import { controlById } from './kb/index.js';

const EN = makeT('en');

export const COMPLIANCE_STATES = {
  failed: { label: N_('Not effective'), color: '#c0392b', rank: 0 },
  none: { label: N_('Nothing planned'), color: '#9aa3af', rank: 1 },
  planned: { label: N_('Planned'), color: '#d08a1d', rank: 2 },
  partial: { label: N_('Partly implemented'), color: '#c9a400', rank: 3 },
  implemented: { label: N_('Implemented'), color: '#2e7d4f', rank: 4 },
  na: { label: N_('Not applicable'), color: '#6b7480', rank: 5 },
};
/** States a person may set by hand. */
export const MANUAL_STATES = ['none', 'planned', 'partial', 'implemented', 'failed'];
export const TEST_RESULTS = { effective: N_('Effective'), ineffective: N_('Not effective') };

export const itemKey = (framework, item) => `${framework}|${item}`;
/** The stored answers of a register as maps: { items: { key: data }, controls: { id: data } }. */
export function answersOf(rows) {
  const out = { items: {}, controls: {} };
  for (const x of rows) out[x.kind === 'item' ? 'items' : 'controls'][x.ref] = { ...x.data, updated_at: x.updated_at, updated_by: x.updated_by };
  return out;
}

/** What the risks say about each control: { id: { refs, done, total } }, from the actions that are not cancelled. */
export function controlUse(risks) {
  const out = new Map();
  for (const r of risks) {
    for (const a of r.treatment?.actions ?? []) {
      if (!a.control || a.status === 'cancelled') continue;
      const u = out.get(a.control) ?? { refs: new Set(), done: 0, total: 0, started: false };
      u.refs.add(r.ref);
      u.total++;
      if (a.status === 'done') u.done++;
      if (a.status !== 'planned') u.started = true;
      out.set(a.control, u);
    }
  }
  return out;
}

/** State of one control: its last test says more than its actions. A test once covers every framework. */
export function controlState(id, { tests = {}, use = new Map() } = {}) {
  const test = tests[id];
  const u = use.get(id);
  if (test?.result === 'ineffective') return 'failed';
  if (test?.result === 'effective') return 'implemented';
  if (!u) return 'none';
  return u.done === u.total ? 'implemented' : u.started ? 'partial' : 'planned';
}

/**
 * The items of a framework with their state. answers: see answersOf. Each item gets:
 *   state, stated (set by hand), applicable, justification, note, refs (risks treated), byControl: [{ id, name, state }]
 */
export function complianceOf(framework, answers, risks, t = EN) {
  const use = controlUse(risks);
  const ctx = { tests: answers.controls, use };
  const counts = Object.fromEntries(Object.keys(COMPLIANCE_STATES).map((k) => [k, 0]));
  const groups = framework.groups.map((g) => ({
    ...g,
    items: g.items.map((it) => {
      const a = answers.items[itemKey(framework.id, it.id)] ?? {};
      const applicable = a.applicable !== false;
      const byControl = (it.controls ?? []).map((id) => ({ id, name: t(controlById.get(id)?.name ?? id), state: controlState(id, ctx), refs: [...(use.get(id)?.refs ?? [])] }));
      const refs = [...new Set(byControl.flatMap((c) => c.refs))].sort();
      let derived = 'none';
      if (byControl.some((c) => c.state === 'failed')) derived = 'failed';
      else if (byControl.length && byControl.every((c) => c.state === 'implemented')) derived = 'implemented';
      else if (byControl.some((c) => ['implemented', 'partial'].includes(c.state))) derived = 'partial';
      else if (byControl.some((c) => c.state === 'planned')) derived = 'planned';
      const stated = MANUAL_STATES.includes(a.state) ? a.state : '';
      const state = !applicable ? 'na' : stated || derived;
      counts[state]++;
      // Why the item is in scope: the person's words, or the risks its controls treat.
      const why = a.justification || (applicable && refs.length ? t('Treats {refs}', { refs: refs.join(', ') }) : '');
      return { ...it, applicable, state, stated, derived, justification: a.justification ?? '', why, note: a.note ?? '', refs, byControl, updated_at: a.updated_at ?? null };
    }),
  }));
  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  const inScope = total - counts.na;
  // An item half in place counts for half.
  const score = inScope ? Math.round((100 * (counts.implemented + counts.partial / 2)) / inScope) : null;
  return { ...framework, groups, counts, total, inScope, score, unjustified: groups.flatMap((g) => g.items).filter((i) => !i.applicable && !i.justification).length };
}
