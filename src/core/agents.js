// The AI agents of the assistant panel: what each one does, where it can be started and what it may prepare.
// An agent only reads and proposes. Nothing it prepares is saved before a person ticks it and applies it, with
// that person's own rights. src/server/agents.js runs them.
import { N_ } from './i18n.js';

// on: the pages where it can be started. needs: the role in the register, or 'edit' for the right to edit that risk.
// makes: what it may propose.
export const AGENTS = [
  {
    id: 'scout', icon: 'scout', on: ['register'], needs: 'contributor', makes: ['risks'],
    name: N_('Risk scout'),
    about: N_('Looks for risks your register misses and prepares them for you to pick.'),
  },
  {
    id: 'reviewer', icon: 'review', on: ['risk'], needs: 'edit', makes: ['text'],
    name: N_('Quality reviewer'),
    about: N_('Checks how this risk is written and proposes clearer wording.'),
  },
  {
    id: 'planner', icon: 'shield', on: ['risk'], needs: 'edit', makes: ['actions'],
    name: N_('Treatment planner'),
    about: N_('Picks the controls that act on the causes of this risk and prepares the actions.'),
  },
  {
    id: 'watch', icon: 'clock', on: ['home', 'register'], needs: 'viewer', makes: [],
    name: N_('Follow-up agent'),
    about: N_('Sorts what is late or due soon and says what to do first.'),
  },
  {
    id: 'writer', icon: 'report', on: ['register'], needs: 'editor', makes: ['summary'],
    name: N_('Report writer'),
    about: N_('Drafts the executive summary of the report from the figures.'),
  },
  {
    id: 'supplier', icon: 'suppliers', on: ['supplier'], needs: 'viewer', makes: [],
    name: N_('Supplier analyst'),
    about: N_('Reads what is known about this supplier and lists what to settle or ask.'),
  },
];

export const agentById = (id) => AGENTS.find((a) => a.id === id) ?? null;

/** The page a path of the application shows: { kind, registerId?, riskId?, supplierId? }. */
export function pageOf(path) {
  const p = String(path ?? '').split('?')[0];
  let m = /^\/registers\/([\w-]+)\/risks\/([\w-]+)$/.exec(p);
  if (m) return m[2] === 'new' ? { kind: 'register', registerId: m[1] } : { kind: 'risk', registerId: m[1], riskId: m[2] };
  m = /^\/registers\/([\w-]+)$/.exec(p);
  if (m) return { kind: 'register', registerId: m[1] };
  m = /^\/suppliers\/([\w-]+)$/.exec(p);
  if (m) return { kind: 'supplier', supplierId: m[1] };
  return { kind: p === '/' || p === '' ? 'home' : 'other' };
}
