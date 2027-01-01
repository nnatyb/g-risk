// Translating methodology content (phases, fields, factors, levels, treatments…).
//
// Methodologies are stored in one language: built-ins in English, custom ones in whatever language their
// author used. A translation overlay (methodologies/i18n/<lang>/<id>.json) holds the same texts in another
// language, keyed by the ids of phases, fields, factors, levels and options. Because a composed methodology
// records which built-in each part came from (provenance), its parts are translated too. Texts someone
// customized (that match no known translation) are left exactly as written.

// Collect the translatable texts of a methodology into an overlay-shaped object.
export function extractStrings(m) {
  const c = m.components;
  const o = {
    id: m.id,
    name: m.name,
    summary: m.summary ?? '',
    reference: m.reference ?? '',
    tags: [...(m.tags ?? [])],
    strengths: [...(m.strengths ?? [])],
    limitations: [...(m.limitations ?? [])],
    phases: {},
    fields: {},
    factors: {},
    levels: { note: c.levels?.note ?? '', bands: {} },
    treatment: {},
    monitoring: [...(c.monitoring?.practices ?? [])],
    scoringNote: c.scoring?.params?.note ?? '',
  };
  for (const p of c.process?.phases ?? []) o.phases[p.id] = { name: p.name, description: p.description ?? '' };
  for (const f of c.fields ?? []) {
    o.fields[f.id] = { label: f.label, help: f.help ?? '' };
    if (f.options) o.fields[f.id].options = [...f.options];
    if (f.prompts) o.fields[f.id].prompts = [...f.prompts];
  }
  for (const f of c.factors ?? []) {
    const x = { label: f.label, help: f.help ?? '' };
    if (f.dimensions) x.dimensions = Object.fromEntries(f.dimensions.map((d) => [d.id, d.label]));
    if (f.scale?.levels) x.levels = Object.fromEntries(f.scale.levels.map((l) => [String(l.value), { label: l.label, description: l.description ?? '' }]));
    o.factors[f.id] = x;
  }
  for (const b of c.levels?.bands ?? []) o.levels.bands[b.id] = { label: b.label, action: b.action ?? '' };
  for (const t of c.treatment?.options ?? []) o.treatment[t.id] = { label: t.label, description: t.description ?? '' };
  return o;
}

// catalog: { en: { [builtinId]: overlay }, fr: { ... }, ... } — "en" is extracted from the built-ins.
// Replace `cur` by the target text when it equals that text's known version in any language.
function swap(cur, pick, catalog, ids, lang) {
  if (cur === undefined || cur === null || cur === '') return cur;
  const target = ids.map((id) => pick(catalog[lang]?.[id])).find((x) => typeof x === 'string' && x);
  if (!target) return cur;
  for (const l of Object.keys(catalog)) {
    for (const id of ids) {
      if (pick(catalog[l]?.[id]) === cur) return target;
    }
  }
  return cur;
}

const uniq = (xs) => [...new Set(xs.filter(Boolean))];

/**
 * Return a copy of methodology `m` with its texts in `lang`, where a translation is known.
 * Select-field options keep their stored values (so existing answers still match) and gain
 * `optionLabels` with the translated labels for display.
 */
export function localizeMethodology(m, lang, catalog) {
  if (!m || !catalog?.[lang]) return m;
  const doc = JSON.parse(JSON.stringify(m));
  const c = doc.components;
  const prov = doc.provenance ?? {};
  const base = uniq([doc.id, ...(doc.basedOn ?? [])]);
  const whole = (slot) => uniq([prov[slot], ...base]);
  const item = (slot, id) => uniq([prov[slot]?.[id], ...base]);
  const S = (cur, pick, ids) => swap(cur, pick, catalog, ids, lang);

  doc.name = S(doc.name, (o) => o?.name, base);
  doc.summary = S(doc.summary, (o) => o?.summary, base);
  doc.reference = S(doc.reference, (o) => o?.reference, base);
  for (const k of ['tags', 'strengths', 'limitations']) if (Array.isArray(doc[k])) doc[k] = doc[k].map((s, i) => S(s, (o) => o?.[k]?.[i], base));

  for (const p of c.process?.phases ?? []) {
    p.name = S(p.name, (o) => o?.phases?.[p.id]?.name, whole('process'));
    p.description = S(p.description, (o) => o?.phases?.[p.id]?.description, whole('process'));
  }
  for (const f of c.fields ?? []) {
    const ids = item('fields', f.id);
    f.label = S(f.label, (o) => o?.fields?.[f.id]?.label, ids);
    f.help = S(f.help, (o) => o?.fields?.[f.id]?.help, ids);
    if (f.prompts) f.prompts = f.prompts.map((v, i) => S(v, (o) => o?.fields?.[f.id]?.prompts?.[i], ids));
    if (f.options) f.optionLabels = f.options.map((v, i) => S(v, (o) => o?.fields?.[f.id]?.options?.[i], ids));
  }
  for (const f of c.factors ?? []) {
    const ids = item('factors', f.id);
    f.label = S(f.label, (o) => o?.factors?.[f.id]?.label, ids);
    f.help = S(f.help, (o) => o?.factors?.[f.id]?.help, ids);
    for (const d of f.dimensions ?? []) d.label = S(d.label, (o) => o?.factors?.[f.id]?.dimensions?.[d.id], ids);
    for (const l of f.scale?.levels ?? []) {
      l.label = S(l.label, (o) => o?.factors?.[f.id]?.levels?.[String(l.value)]?.label, ids);
      l.description = S(l.description, (o) => o?.factors?.[f.id]?.levels?.[String(l.value)]?.description, ids);
    }
  }
  if (c.levels) {
    c.levels.note = S(c.levels.note, (o) => o?.levels?.note, whole('levels'));
    for (const b of c.levels.bands ?? []) {
      b.label = S(b.label, (o) => o?.levels?.bands?.[b.id]?.label, whole('levels'));
      b.action = S(b.action, (o) => o?.levels?.bands?.[b.id]?.action, whole('levels'));
    }
  }
  if (c.scoring?.params?.note) c.scoring.params.note = S(c.scoring.params.note, (o) => o?.scoringNote, whole('scoring'));
  for (const t of c.treatment?.options ?? []) {
    t.label = S(t.label, (o) => o?.treatment?.[t.id]?.label, whole('treatment'));
    t.description = S(t.description, (o) => o?.treatment?.[t.id]?.description, whole('treatment'));
  }
  if (c.monitoring?.practices) c.monitoring.practices = c.monitoring.practices.map((s, i) => S(s, (o) => o?.monitoring?.[i], whole('monitoring')));
  doc.lang = lang;
  return doc;
}

// Label to display for a stored select-field value.
export function optionLabel(field, value) {
  const i = field.options?.indexOf(value) ?? -1;
  return i >= 0 && field.optionLabels?.[i] ? field.optionLabels[i] : value;
}

// Compare an overlay with the source's structure: missing or extra keys.
export function overlayProblems(source, overlay) {
  const ref = extractStrings(source);
  const problems = [];
  const walk = (a, b, path) => {
    if (typeof a === 'string') {
      if (a && (typeof b !== 'string' || !b.trim())) problems.push(`${path}: missing translation`);
      return;
    }
    if (Array.isArray(a)) {
      if (!Array.isArray(b) || b.length !== a.length) problems.push(`${path}: expected ${a.length} items`);
      else a.forEach((x, i) => walk(x, b[i], `${path}[${i}]`));
      return;
    }
    for (const k of Object.keys(a)) {
      if (k === 'id') continue;
      if (b?.[k] === undefined) problems.push(`${path}.${k}: missing`);
      else walk(a[k], b[k], `${path}.${k}`);
    }
    for (const k of Object.keys(b ?? {})) if (!(k in a)) problems.push(`${path}.${k}: unknown key`);
  };
  walk(ref, overlay, source.id);
  return problems;
}
