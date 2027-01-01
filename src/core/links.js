// Fields that hold the same thing. A method composed from several can ask for the "Top event" of a bow-tie and the
// "Feared event" of EBIOS RM: linked (`same: "<id of the other field>"`), they are asked once and filled together.
import { FIELD_ROLES } from './kb/index.js';

// Names that mean the same in different methods. Only free texts: lists keep their own choices.
const SAME = { title: 'event', threat: 'threat', cause: 'cause', consequence: 'consequence', outcome: 'consequence', vulnerability: 'vulnerability', source: 'source', description: 'description' };
const MORE = { existing_controls: 'controls', safeguards: 'controls', prevention_controls: 'controls', preventive_barriers: 'controls', deviation: 'event', supporting_assets: 'asset', item: 'asset', node: 'asset', asset: 'asset', primary_asset: 'primary', business_value: 'primary' };

const conceptOf = (f) => (f.type === 'text' || f.type === 'textarea' ? MORE[f.id] ?? SAME[FIELD_ROLES[f.id]] ?? null : null);

/** Groups of fields that seem to hold the same thing: [{ concept, fields: [id, …] }], the one to ask first. */
export function linkGroups(method) {
  const groups = new Map();
  for (const f of method.components?.fields ?? []) {
    const c = conceptOf(f);
    if (c) groups.set(c, [...(groups.get(c) ?? []), f]);
  }
  return [...groups].filter(([, fields]) => fields.length > 1).map(([concept, fields]) => ({ concept, fields: [...fields].sort((a, b) => Number(Boolean(b.required)) - Number(Boolean(a.required))).map((f) => f.id) }));
}

/** Links the fields to the first one, or ends the links of these fields. Returns a copy. */
export function linkFields(method, ids, linked = true) {
  const next = structuredClone(method);
  const [first, ...others] = ids;
  for (const f of next.components.fields) {
    if (others.includes(f.id) && linked) f.same = first;
    else if (ids.includes(f.id)) delete f.same;
  }
  return next;
}

/** Drops the links to fields that are gone or are linked themselves. Changes the method given. */
export function tidyLinks(method) {
  const fields = method.components?.fields ?? [];
  const free = new Set(fields.filter((f) => !f.same).map((f) => f.id));
  for (const f of fields) if (f.same && !free.has(f.same)) delete f.same;
  return method;
}

/** The values of linked fields follow the field they are linked to. Changes `data`. */
export function followLinks(method, data) {
  for (const f of method.components.fields) {
    if (!f.same) continue;
    const v = data[f.same] || data[f.id];
    if (v) data[f.same] = data[f.id] = v;
    else delete data[f.id];
  }
  return data;
}
