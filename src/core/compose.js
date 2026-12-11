// Building custom methodologies out of parts of existing ones.
// A methodology has seven components ("slots"). Whole slots can be taken from any source,
// and fields and factors can be cherry-picked one by one from several sources.
// Every methodology records where each part came from in `provenance`.

import { makeT, N_ } from './i18n.js';

const EN = makeT('en');

// Labels and help are English; translate where shown with t(SLOTS[slot].label).
export const SLOTS = {
  process: { label: N_('Process'), kind: 'whole', help: N_('The phases a risk goes through') },
  fields: { label: N_('Identification fields'), kind: 'items', help: N_('What is recorded to describe a risk') },
  factors: { label: N_('Assessment factors'), kind: 'items', help: N_('What is rated, and on which scales') },
  scoring: { label: N_('Scoring model'), kind: 'whole', help: N_('How ratings combine into a score') },
  levels: { label: N_('Risk levels & appetite'), kind: 'whole', help: N_('Bands, colors, required action, review cadence') },
  treatment: { label: N_('Treatment options'), kind: 'whole', help: N_('The ways a risk can be responded to') },
  monitoring: { label: N_('Monitoring & review'), kind: 'whole', help: N_('How risks are kept current') },
};

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

export function emptyMethodology(name, t = EN) {
  return {
    name: name === undefined ? t('My custom methodology') : name,
    version: '1.0.0',
    summary: '',
    kind: 'custom',
    tags: [],
    components: {
      process: { phases: [] },
      fields: [],
      factors: [],
      scoring: { model: 'product' },
      levels: { basis: 'normalized', bands: [] },
      treatment: { options: [] },
      monitoring: { practices: [] },
    },
    provenance: { fields: {}, factors: {} },
  };
}

// Start a custom methodology as a full copy of an existing one.
export function forkMethodology(source, name, t = EN) {
  const doc = clone(source);
  delete doc.id;
  delete doc.fit;
  doc.kind = 'custom';
  doc.name = name ?? t('{name} (custom)', { name: source.name });
  doc.basedOn = [source.id];
  doc.provenance = { fields: {}, factors: {} };
  for (const slot of Object.keys(SLOTS)) {
    if (SLOTS[slot].kind === 'whole') doc.provenance[slot] = source.id;
  }
  for (const f of doc.components.fields) doc.provenance.fields[f.id] = source.id;
  for (const f of doc.components.factors) doc.provenance.factors[f.id] = source.id;
  return doc;
}

function ensureProvenance(doc) {
  doc.provenance ??= {};
  doc.provenance.fields ??= {};
  doc.provenance.factors ??= {};
}

function trackBasedOn(doc, sourceId) {
  doc.basedOn = [...new Set([...(doc.basedOn ?? []), sourceId])];
}

// Replace a whole component with the one from `source`.
export function takeSlot(doc, slot, source, t = EN) {
  if (SLOTS[slot]?.kind !== 'whole') throw new Error(t('"{slot}" is not a whole component', { slot: String(slot) }));
  const next = clone(doc);
  ensureProvenance(next);
  next.components[slot] = clone(source.components[slot]);
  next.provenance[slot] = source.id;
  trackBasedOn(next, source.id);
  return next;
}

// Add one field or factor from `source`. An item with the same id is replaced.
export function addItem(doc, slot, source, itemId, t = EN) {
  if (SLOTS[slot]?.kind !== 'items') throw new Error(t('"{slot}" does not hold individual items', { slot: String(slot) }));
  const item = source.components[slot].find((x) => x.id === itemId);
  if (!item) throw new Error(t('"{item}" not found in {name}', { item: String(itemId), name: source.name }));
  const next = clone(doc);
  ensureProvenance(next);
  const list = next.components[slot];
  const at = list.findIndex((x) => x.id === itemId);
  if (at >= 0) list[at] = clone(item);
  else list.push(clone(item));
  next.provenance[slot][itemId] = source.id;
  trackBasedOn(next, source.id);
  return next;
}

export function removeItem(doc, slot, itemId) {
  const next = clone(doc);
  ensureProvenance(next);
  next.components[slot] = next.components[slot].filter((x) => x.id !== itemId);
  delete next.provenance[slot][itemId];
  return next;
}

/**
 * Compose a methodology in one go from a declarative spec:
 * { name, summary, picks: { process: 'iso-31000', scoring: 'fair', ...,
 *   fields: [{ from: 'iso-27005', id: 'asset' }], factors: [{ from: 'fair', id: 'tef' }] } }
 */
export function composeMethodology(spec, library, t = EN) {
  const find = (id) => {
    const m = library.find((x) => x.id === id);
    if (!m) throw new Error(t('Unknown methodology "{id}"', { id: String(id) }));
    return m;
  };
  let doc = emptyMethodology(spec.name, t);
  doc.summary = spec.summary ?? '';
  for (const [slot, def] of Object.entries(SLOTS)) {
    const pick = spec.picks?.[slot];
    if (!pick) continue;
    if (def.kind === 'whole') doc = takeSlot(doc, slot, find(pick), t);
    else for (const p of pick) doc = addItem(doc, slot, find(p.from), p.id, t);
  }
  return doc;
}

// Human-readable list of which parts came from where.
export function describeProvenance(doc, library, t = EN) {
  const name = (id) => library.find((m) => m.id === id)?.name ?? id ?? t('custom');
  const p = doc.provenance ?? {};
  const rows = [];
  for (const [slot, def] of Object.entries(SLOTS)) {
    if (def.kind === 'whole') rows.push({ slot, label: t(def.label), sources: [name(p[slot])] });
    else rows.push({ slot, label: t(def.label), sources: [...new Set(Object.values(p[slot] ?? {}))].map(name) });
  }
  return rows;
}
