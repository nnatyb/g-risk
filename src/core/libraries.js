// Library packs: JSON files anyone can write and share, without touching the code. A pack holds frameworks (the
// requirements to comply with) and knowledge (scenarios, controls, weaknesses). Built-in packs are in
// libraries/; an organization adds its own in the libraries folder of its data folder. Format: docs/libraries.md.
//
// Texts are written once per language: { "en": "…", "fr": "…" }. A plain text is the same in every language.
import { addTranslations } from './i18n.js';
import { addKnowledge, controlById, scenarioById, CATEGORIES, CONTROL_TYPES, CONTROL_NATURES, STRATEGIES, RISK_SOURCES, DOMAINS } from './kb/index.js';
import { THREATS } from './assets.js';
import { addWeakness } from './kb/weaknesses.js';
import { sameFormat } from './legacy.js';

export const LIBRARY_FORMAT = 'cypher-risk-library/1';
const ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
const REF = /^[\w .:()/-]{1,60}$/;

const isText = (x) => (typeof x === 'string' && x.trim().length > 0) || (x && typeof x === 'object' && typeof x.en === 'string' && x.en.trim().length > 0 && Object.values(x).every((v) => typeof v === 'string'));
/** A text of a pack in one language; English when it is missing. */
export const textOf = (x, lang = 'en') => (typeof x === 'string' ? x : x?.[lang] || x?.en || '');

const TEXTS = {
  scenarios: { needed: ['title', 'description'], optional: ['cause', 'consequence', 'vulnerability', 'kri'] },
  controls: { needed: ['name', 'description'], optional: ['guidance', 'evidence'] },
  weaknesses: { needed: ['title', 'description'], optional: ['check'] },
};

/** What is wrong with a pack: [{ path, msg }], empty when it can be used. `known`: ids of controls of other packs. */
export function validateLibrary(doc, { known = new Set() } = {}) {
  const errors = [];
  const err = (path, msg) => errors.push({ path, msg });
  if (!doc || typeof doc !== 'object' || !sameFormat(doc.format, LIBRARY_FORMAT)) return [{ path: 'format', msg: `"format" must be "${LIBRARY_FORMAT}"` }];
  if (!ID.test(doc.id ?? '')) err('id', 'id must be 2–60 lowercase letters, digits or dashes');
  if (!isText(doc.name)) err('name', 'a name is required');
  for (const k of ['frameworks', 'scenarios', 'controls', 'weaknesses']) if (doc[k] !== undefined && !Array.isArray(doc[k])) return [...errors, { path: k, msg: `${k} must be a list` }];
  if (!['frameworks', 'scenarios', 'controls', 'weaknesses'].some((k) => doc[k]?.length)) err('', 'the pack is empty: add frameworks, scenarios, controls or weaknesses');

  const own = new Set((doc.controls ?? []).map((c) => c?.id));
  const isControl = (id) => own.has(id) || controlById.has(id) || known.has(id);
  const seen = new Set();
  const unique = (path, id) => {
    if (seen.has(id)) err(path, `"${id}" is used twice`);
    seen.add(id);
  };
  const oneOf = (path, v, list, what) => {
    if (v !== undefined && !list.includes(v)) err(path, `unknown ${what} "${v}" (use ${list.slice(0, 12).join(', ')}${list.length > 12 ? '…' : ''})`);
  };
  for (const [kind, spec] of Object.entries(TEXTS)) {
    (doc[kind] ?? []).forEach((x, i) => {
      const p = `${kind}[${i}]`;
      if (!ID.test(x?.id ?? '')) return err(p, 'id must be 2–60 lowercase letters, digits or dashes');
      unique(p, `${kind}:${x.id}`);
      for (const f of spec.needed) if (!isText(x[f])) err(`${p}.${f}`, `${f} is required`);
      for (const f of spec.optional) if (x[f] !== undefined && !isText(x[f])) err(`${p}.${f}`, `${f} must be a text`);
      for (const c of x.controls ?? []) if (!isControl(c)) err(`${p}.controls`, `unknown control "${c}"`);
      if (kind === 'scenarios') {
        oneOf(`${p}.cat`, x.cat ?? '', CATEGORIES.map((c) => c.id), 'category');
        oneOf(`${p}.source`, x.source, RISK_SOURCES.map((c) => c.id), 'risk source');
        oneOf(`${p}.threat`, x.threat, THREATS.map((c) => c.id), 'threat');
        for (const d of x.domains ?? []) oneOf(`${p}.domains`, d, DOMAINS.map((c) => c.id), 'sector');
        for (const f of ['likelihood', 'impact']) if (!(Number.isInteger(x[f]) && x[f] >= 1 && x[f] <= 5)) err(`${p}.${f}`, `${f} must be a whole number from 1 to 5`);
      }
      if (kind === 'controls') {
        if (!/^[a-z]{2,4}-/.test(x.id)) err(p, 'a control id starts with its family, such as sec- or gov-');
        oneOf(`${p}.type`, x.type ?? '', Object.keys(CONTROL_TYPES), 'type');
        oneOf(`${p}.nature`, x.nature ?? '', Object.keys(CONTROL_NATURES), 'nature');
        for (const s of Array.isArray(x.strategy) ? x.strategy : ['']) oneOf(`${p}.strategy`, s, Object.keys(STRATEGIES), 'strategy');
      }
      if (kind === 'weaknesses') oneOf(`${p}.severity`, x.severity ?? '', ['critical', 'high', 'medium', 'low'], 'severity');
    });
  }
  (doc.frameworks ?? []).forEach((f, i) => {
    const p = `frameworks[${i}]`;
    if (!ID.test(f?.id ?? '')) return err(p, 'id must be 2–60 lowercase letters, digits or dashes');
    unique(p, `framework:${f.id}`);
    if (!isText(f.name)) err(`${p}.name`, 'a name is required');
    if (!Array.isArray(f.groups) || !f.groups.length) return err(`${p}.groups`, 'a framework needs at least one group of items');
    const items = new Set();
    f.groups.forEach((g, j) => {
      if (!isText(g?.name)) err(`${p}.groups[${j}]`, 'a group needs a name');
      for (const it of g?.items ?? []) {
        if (!REF.test(it?.id ?? '')) err(`${p}.groups[${j}]`, `"${it?.id}" is not a valid item number`);
        if (items.has(it?.id)) err(`${p}.groups[${j}]`, `item "${it.id}" is listed twice`);
        items.add(it?.id);
        if (!isText(it?.title)) err(`${p} ${it?.id}`, 'a title is required');
        for (const c of it?.controls ?? []) if (!isControl(c)) err(`${p} ${it?.id}`, `unknown control "${c}"`);
      }
    });
    if (!items.size) err(p, 'a framework needs at least one item');
  });
  return errors;
}

// ---------- in use ----------
/** Frameworks by id, with both languages. */
export const frameworkById = new Map();
/** Packs in use: { id, name, version, own, counts }. */
export const packs = [];

/** The knowledge of a pack in the form the knowledge base uses: English texts, and a dictionary for the others. */
function knowledgeOf(doc) {
  const dict = {};
  const plain = (x) => {
    const en = textOf(x, 'en');
    if (typeof x === 'object') for (const [lang, v] of Object.entries(x)) if (lang !== 'en' && v) (dict[lang] ??= {})[en] = v;
    return en;
  };
  const out = { dict };
  for (const [kind, spec] of Object.entries(TEXTS)) {
    out[kind] = (doc[kind] ?? []).map((x) => {
      const y = { domains: [], refs: [], controls: [], types: [], criteria: [], families: [], platforms: [], threats: [], cwe: [], methods: [], ...x, pack: doc.id };
      for (const f of [...spec.needed, ...spec.optional]) y[f] = x[f] === undefined ? '' : plain(x[f]);
      if (kind === 'controls') y.effort = [1, 2, 3].includes(x.effort) ? x.effort : 2;
      return y;
    });
  }
  return out;
}

/** Starts using a checked pack. Nothing built in is ever replaced: an id that exists is skipped and returned. */
export function useLibrary(doc, { own = false } = {}) {
  if (packs.some((p) => p.id === doc.id)) return [doc.id];
  const skipped = [];
  for (const f of doc.frameworks ?? []) {
    if (frameworkById.has(f.id)) skipped.push(f.id);
    else frameworkById.set(f.id, { ...f, pack: doc.id, own });
  }
  const k = knowledgeOf(doc);
  for (const [lang, d] of Object.entries(k.dict)) addTranslations(lang, d);
  skipped.push(...addKnowledge(k));
  for (const w of k.weaknesses) if (!addWeakness(w)) skipped.push(w.id);
  packs.push({ id: doc.id, name: doc.name, version: doc.version ?? '', own, counts: Object.fromEntries(['frameworks', 'scenarios', 'controls', 'weaknesses'].map((x) => [x, doc[x]?.length ?? 0])) });
  return skipped;
}

/** A framework with its texts in one language: { id, name, reference, note, groups: [{ id, name, items }] }. */
export function localFramework(f, lang = 'en') {
  return {
    id: f.id,
    name: textOf(f.name, lang),
    reference: f.reference ?? '',
    note: textOf(f.note, lang),
    own: Boolean(f.own),
    groups: f.groups.map((g) => ({ id: g.id ?? '', name: textOf(g.name, lang), items: (g.items ?? []).map((i) => ({ id: i.id, title: textOf(i.title, lang), controls: i.controls ?? [] })) })),
  };
}
export const frameworkItems = (f) => f.groups.flatMap((g) => g.items);
export { scenarioById, controlById };
