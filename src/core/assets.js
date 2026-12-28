// Asset registers and the asset-based approach to risk assessment (ISO/IEC 27005, EBIOS RM, OCTAVE, MEHARI).
//
// An asset register lists what the organization values: primary assets (information, business processes:
// what must be protected) and supporting assets (applications, hardware, sites, people, suppliers: what they
// rely on). Each asset is valued on security criteria (confidentiality, integrity, availability by default).
// A supporting asset inherits the value of the primary assets that depend on it. Risk analysis then starts
// from the assets: for each asset and each relevant threat, a draft risk is created, with the methodology's
// fields filled in and the impact suggested from the asset's value.
//
// Shared by the server and the browser. Labels are in English and translated where shown, with t().
import { makeT, N_ } from './i18n.js';

const EN = makeT('en');

export const ASSET_CATEGORIES = { primary: N_('Primary asset'), supporting: N_('Supporting asset') };
export const ASSET_STATUSES = { active: N_('In use'), planned: N_('Planned'), retired: N_('Retired') };

export const DEFAULT_ASSET_CONFIG = {
  types: [
    { id: 'information', label: N_('Information / data'), category: 'primary' },
    { id: 'process', label: N_('Business process / service'), category: 'primary' },
    { id: 'application', label: N_('Application / software'), category: 'supporting' },
    { id: 'hardware', label: N_('Hardware / device'), category: 'supporting' },
    { id: 'network', label: N_('Network / communications'), category: 'supporting' },
    { id: 'cloud', label: N_('Cloud service'), category: 'supporting' },
    { id: 'site', label: N_('Site / facility'), category: 'supporting' },
    { id: 'people', label: N_('People / role'), category: 'supporting' },
    { id: 'supplier', label: N_('Supplier / third party'), category: 'supporting' },
  ],
  criteria: [
    { id: 'confidentiality', label: N_('Confidentiality') },
    { id: 'integrity', label: N_('Integrity') },
    { id: 'availability', label: N_('Availability') },
  ],
  scale: [
    { value: 1, label: N_('Low') },
    { value: 2, label: N_('Moderate') },
    { value: 3, label: N_('High') },
    { value: 4, label: N_('Very high') },
  ],
  classifications: [N_('Public'), N_('Internal'), N_('Confidential'), N_('Restricted')],
  fields: [],
};

// Optional criteria offered in the settings, with the ids methodologies use for impact dimensions.
export const EXTRA_CRITERIA = [
  { id: 'privacy', label: N_('Privacy') },
  { id: 'traceability', label: N_('Traceability') },
  { id: 'authenticity', label: N_('Authenticity') },
];

const slug = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

const str = (v, n = 200) => String(v ?? '').trim().slice(0, n);

/** A complete, safe configuration from what was stored or sent (missing parts take the defaults). */
export function normalizeAssetConfig(input = {}) {
  const c = input && typeof input === 'object' ? input : {};
  const uniqueBy = (list, key) => {
    const seen = new Set();
    return list.filter((x) => x[key] && !seen.has(x[key]) && seen.add(x[key]));
  };
  const types = Array.isArray(c.types)
    ? uniqueBy(c.types.map((x) => ({ id: slug(x?.id || x?.label), label: str(x?.label), category: x?.category === 'primary' ? 'primary' : 'supporting' })).filter((x) => x.label), 'id')
    : DEFAULT_ASSET_CONFIG.types.map((x) => ({ ...x }));
  const criteria = Array.isArray(c.criteria)
    ? uniqueBy(c.criteria.map((x) => ({ id: slug(x?.id || x?.label), label: str(x?.label) })).filter((x) => x.label), 'id').slice(0, 8)
    : DEFAULT_ASSET_CONFIG.criteria.map((x) => ({ ...x }));
  let scale = Array.isArray(c.scale) ? c.scale.map((x, i) => ({ value: i + 1, label: str(x?.label, 60) })).filter((x) => x.label).slice(0, 10) : null;
  if (!scale || scale.length < 2) scale = DEFAULT_ASSET_CONFIG.scale.map((x) => ({ ...x }));
  scale = scale.map((x, i) => ({ ...x, value: i + 1 }));
  const classifications = Array.isArray(c.classifications) ? [...new Set(c.classifications.map((x) => str(x, 60)).filter(Boolean))].slice(0, 12) : [...DEFAULT_ASSET_CONFIG.classifications];
  const fields = Array.isArray(c.fields) ? uniqueBy(c.fields.map((x) => ({ id: slug(x?.id || x?.label), label: str(x?.label, 80) })).filter((x) => x.label), 'id').slice(0, 40) : [];
  return { types: types.length ? types : DEFAULT_ASSET_CONFIG.types.map((x) => ({ ...x })), criteria: criteria.length ? criteria : DEFAULT_ASSET_CONFIG.criteria.map((x) => ({ ...x })), scale, classifications, fields };
}

// ---------- valuation ----------
/** Highest value over the criteria (0 when not valued). */
export function criticality(valuation, config) {
  const max = config.scale.length;
  return Math.max(0, ...config.criteria.map((c) => Math.min(max, Math.max(0, Number(valuation?.[c.id]) || 0))));
}

/**
 * Effective valuation: an asset is worth at least as much as every asset that depends on it, directly or
 * through a chain of dependencies (a server supporting an application supporting a payment process).
 * inheritedFrom names the assets the inherited value comes from.
 * @param assets   [{ id, valuation }]
 * @param supports [{ asset_id, supported_by }]  "asset_id relies on supported_by"
 * @returns Map id -> { valuation, inheritedFrom: { criterionId: [assetId…] } }
 */
export function effectiveValuations(assets, supports, config) {
  const byId = new Map(assets.map((a) => [a.id, a]));
  const dependents = new Map(); // supporting asset -> assets relying on it
  for (const s of supports) if (byId.has(s.asset_id) && byId.has(s.supported_by) && s.asset_id !== s.supported_by) (dependents.get(s.supported_by) ?? dependents.set(s.supported_by, []).get(s.supported_by)).push(s.asset_id);
  const own = (id, c) => Number(byId.get(id)?.valuation?.[c]) || 0;
  const out = new Map();
  for (const a of assets) {
    // Every asset relying on this one, directly or through others; circular dependencies end the walk.
    const seen = new Set([a.id]);
    const queue = [...(dependents.get(a.id) ?? [])];
    while (queue.length) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(...(dependents.get(id) ?? []));
    }
    seen.delete(a.id);
    const res = { valuation: {}, inheritedFrom: {} };
    for (const c of config.criteria) {
      let v = own(a.id, c.id);
      let from = [];
      for (const id of seen) {
        const x = own(id, c.id);
        if (x > v) [v, from] = [x, [id]];
        else if (x && x === v && from.length) from.push(id);
      }
      res.valuation[c.id] = v;
      if (from.length) res.inheritedFrom[c.id] = from; // the assets the value comes from
    }
    out.set(a.id, res);
  }
  return out;
}

// ---------- threat catalog ----------
// Generic threats, inspired by the threat catalogs of ISO/IEC 27005 (annex), EBIOS RM and the MEHARI
// knowledge base, kept short and plain. `types`: asset types they usually apply to; `criteria`: what they harm.
export const THREATS = [
  { id: 'unauthorized-access', label: N_('Unauthorized access'), types: ['information', 'application', 'cloud', 'network', 'hardware'], criteria: ['confidentiality', 'integrity', 'privacy'] },
  { id: 'malware', label: N_('Malware or ransomware'), types: ['application', 'hardware', 'information', 'cloud'], criteria: ['availability', 'integrity', 'confidentiality'] },
  { id: 'data-leak', label: N_('Data leak or disclosure'), types: ['information', 'application', 'cloud', 'supplier', 'people'], criteria: ['confidentiality', 'privacy'] },
  { id: 'data-corruption', label: N_('Data corruption or loss'), types: ['information', 'application'], criteria: ['integrity', 'availability'] },
  { id: 'human-error', label: N_('Human error'), types: ['process', 'information', 'application', 'people'], criteria: ['integrity', 'availability'] },
  { id: 'insider-misuse', label: N_('Misuse by an insider'), types: ['information', 'application', 'people', 'process'], criteria: ['confidentiality', 'integrity', 'traceability'] },
  { id: 'social-engineering', label: N_('Phishing or social engineering'), types: ['people', 'process'], criteria: ['confidentiality', 'integrity', 'authenticity'] },
  { id: 'exploited-vulnerability', label: N_('Exploitation of an unpatched vulnerability'), types: ['application', 'hardware', 'network', 'cloud'], criteria: ['confidentiality', 'integrity', 'availability'] },
  { id: 'misconfiguration', label: N_('Misconfiguration'), types: ['application', 'cloud', 'network', 'hardware'], criteria: ['confidentiality', 'integrity', 'availability'] },
  { id: 'outage', label: N_('Service outage'), types: ['application', 'cloud', 'network', 'process', 'supplier'], criteria: ['availability'] },
  { id: 'denial-of-service', label: N_('Denial of service attack'), types: ['network', 'application', 'cloud'], criteria: ['availability'] },
  { id: 'hardware-failure', label: N_('Hardware failure'), types: ['hardware', 'network', 'site'], criteria: ['availability', 'integrity'] },
  { id: 'interception', label: N_('Interception or eavesdropping'), types: ['network', 'information', 'cloud'], criteria: ['confidentiality', 'authenticity'] },
  { id: 'theft-loss', label: N_('Theft or loss of equipment or media'), types: ['hardware', 'information', 'site'], criteria: ['confidentiality', 'availability'] },
  { id: 'physical-damage', label: N_('Fire, flood or physical damage'), types: ['site', 'hardware', 'network'], criteria: ['availability'] },
  { id: 'supplier-failure', label: N_('Supplier failure or compromise'), types: ['supplier', 'cloud', 'process', 'application'], criteria: ['availability', 'confidentiality', 'integrity'] },
  { id: 'key-person', label: N_('Loss of key people or skills'), types: ['people', 'process'], criteria: ['availability'] },
  { id: 'non-compliance', label: N_('Breach of legal or contractual obligations'), types: ['information', 'process', 'supplier'], criteria: ['confidentiality', 'privacy', 'traceability'] },
];

/** Threats that usually apply to at least one of these asset types, most relevant first. */
export function suggestedThreats(typeIds) {
  const types = new Set(typeIds);
  return THREATS.map((th) => ({ th, n: th.types.filter((x) => types.has(x)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n).map((x) => x.th);
}

// ---------- from assets to a risk ----------
const levelsOf = (factor) => [...(factor.scale?.levels ?? [])].sort((a, b) => a.value - b.value);

/**
 * Map an asset value (1..scaleSize) onto a factor's ordinal levels, keeping the same proportion. A level worth
 * 0 means "does not apply" and would cancel the whole score, so a rated value never maps to it.
 */
export function mapValue(value, scaleSize, factor) {
  const lv = levelsOf(factor).filter((l) => l.value > 0);
  if (!value || !lv.length || factor.scale?.type === 'range') return null;
  // Linear: the lowest value maps to the lowest level and the highest to the highest.
  const v = Math.min(scaleSize, Math.max(1, value));
  const i = scaleSize > 1 ? Math.round(((v - 1) / (scaleSize - 1)) * (lv.length - 1)) : lv.length - 1;
  return lv[i].value;
}

/**
 * Suggested impact ratings for a risk on these assets: the highest effective value of the criteria the
 * threat harms (all criteria when unknown). Impact dimensions named like a criterion (confidentiality,
 * integrity, availability, privacy…) are rated one by one. Only ordinal impact factors are suggested.
 * @returns {object} inputs for the risk's `inherent` assessment, possibly empty
 */
export function suggestImpact(method, valuations, config, criteriaHarmed = null) {
  const harmed = new Set(criteriaHarmed?.length ? criteriaHarmed : config.criteria.map((c) => c.id));
  const best = (critId) => Math.max(0, ...valuations.map((v) => Number(v?.[critId]) || 0));
  const out = {};
  for (const f of method.components.factors) {
    if (f.role !== 'impact' || f.scale?.type === 'range') continue;
    if (f.dimensions?.length) {
      const dims = {};
      for (const d of f.dimensions) {
        if (!config.criteria.some((c) => c.id === d.id)) continue;
        const v = harmed.has(d.id) ? mapValue(best(d.id), config.scale.length, f) : null;
        if (v !== null) dims[d.id] = v;
      }
      if (Object.keys(dims).length) out[f.id] = dims;
      else {
        // No dimension matches a criterion: rate every dimension with the overall value.
        const v = mapValue(Math.max(0, ...[...harmed].map(best)), config.scale.length, f);
        if (v !== null) out[f.id] = Object.fromEntries(f.dimensions.map((d) => [d.id, v]));
      }
    } else {
      const v = mapValue(Math.max(0, ...[...harmed].map(best)), config.scale.length, f);
      if (v !== null) out[f.id] = v;
    }
  }
  return out;
}

/**
 * Text for the methodology fields marked with `fill`: "asset" (all asset names), "primaryAsset",
 * "supportingAsset", "assetType" and "threat". Primary and supporting assets are completed through the
 * dependencies (the processes a server supports, the servers a process relies on).
 * @param assets  the risk's assets [{ id, name, type, category }]
 * @param all     every asset of the register, for dependencies
 */
export function fieldFill(method, { assets, all = assets, supports = [], threat = '', typeLabel = (x) => x }) {
  const byId = new Map(all.map((a) => [a.id, a]));
  const ids = new Set(assets.map((a) => a.id));
  const related = (dir) => {
    const out = [];
    for (const s of supports) {
      const [from, to] = dir === 'up' ? [s.supported_by, s.asset_id] : [s.asset_id, s.supported_by];
      if (ids.has(from) && byId.has(to)) out.push(byId.get(to));
    }
    return out;
  };
  const names = (list) => [...new Set(list.map((a) => a.name))].join(', ');
  const primary = assets.filter((a) => a.category === 'primary');
  const supporting = assets.filter((a) => a.category !== 'primary');
  const values = {
    asset: names(assets),
    primaryAsset: names(primary.length ? primary : related('up').filter((a) => a.category === 'primary')),
    supportingAsset: names(supporting.length ? supporting : related('down').filter((a) => a.category !== 'primary')),
    assetType: [...new Set(assets.map((a) => typeLabel(a.type)))].join(', '),
    threat,
  };
  const out = {};
  for (const f of method.components.fields) {
    const v = f.fill && values[f.fill];
    if (!v) continue;
    if (f.type === 'select') {
      const opt = f.options.find((o) => o.toLowerCase() === String(v).toLowerCase());
      if (opt) out[f.id] = opt;
    } else out[f.id] = v;
  }
  return out;
}

// ---------- import ----------
// Asset properties a file column can fill, with the header names usually found in inventories (English and French).
export const IMPORT_TARGETS = [
  { id: 'ref', label: N_('Reference'), aliases: ['ref', 'reference', 'id', 'asset id', 'asset ref', 'code', 'identifiant', 'référence', 'tag', 'asset tag'] },
  { id: 'name', label: N_('Name'), aliases: ['name', 'asset', 'asset name', 'nom', 'actif', 'nom de l actif', 'title', 'hostname', 'libellé', 'designation', 'désignation'] },
  { id: 'type', label: N_('Type'), aliases: ['type', 'asset type', 'kind', 'class', 'type d actif', 'nature'] },
  { id: 'category', label: N_('Primary or supporting'), aliases: ['category', 'catégorie', 'primary or supporting', 'asset category', 'primaire ou support'] },
  { id: 'description', label: N_('Description'), aliases: ['description', 'details', 'détails', 'notes', 'comment', 'commentaire'] },
  { id: 'owner', label: N_('Owner'), aliases: ['owner', 'asset owner', 'propriétaire', 'responsable', 'business owner'] },
  { id: 'custodian', label: N_('Custodian'), aliases: ['custodian', 'technical owner', 'dépositaire', 'administrateur', 'it owner'] },
  { id: 'location', label: N_('Location'), aliases: ['location', 'site', 'localisation', 'emplacement', 'region', 'datacenter'] },
  { id: 'classification', label: N_('Classification'), aliases: ['classification', 'sensitivity', 'sensibilité', 'data classification', 'niveau de classification'] },
  { id: 'status', label: N_('Status'), aliases: ['status', 'statut', 'state', 'état', 'lifecycle'] },
  { id: 'tags', label: N_('Tags'), aliases: ['tags', 'labels', 'étiquettes', 'keywords'] },
  { id: 'tech:platform', label: N_('Platform (product family)'), aliases: ['platform', 'plateforme', 'os', 'operating system', 'système d exploitation', 'systeme d exploitation'] },
  { id: 'tech:vendor', label: N_('Vendor'), aliases: ['vendor', 'manufacturer', 'make', 'éditeur', 'editeur', 'fabricant', 'constructeur', 'publisher'] },
  { id: 'tech:product', label: N_('Product'), aliases: ['product', 'produit', 'software', 'logiciel', 'model', 'modèle', 'modele', 'product name'] },
  { id: 'tech:version', label: N_('Version'), aliases: ['version', 'os version', 'firmware', 'firmware version', 'release', 'build'] },
  { id: 'tech:cpe', label: N_('CPE name'), aliases: ['cpe', 'cpe23', 'cpe 2.3', 'cpe name'] },
  { id: 'supported_by', label: N_('Relies on (references or names)'), aliases: ['relies on', 'supported by', 'depends on', 'dependencies', 'dépend de', 'supporté par', 'repose sur'] },
];

const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-./']+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const CRITERIA_ALIASES = {
  confidentiality: ['c', 'conf', 'confidentiality', 'confidentialite'],
  integrity: ['i', 'int', 'integrity', 'integrite'],
  availability: ['a', 'd', 'avail', 'availability', 'disponibilite', 'dispo'],
  privacy: ['privacy', 'vie privee', 'p'],
  traceability: ['t', 'traceability', 'tracabilite', 'preuve'],
  authenticity: ['authenticity', 'authenticite'],
};

/**
 * Guess which property each column fills, from its header.
 * @returns {object} column header -> target: a property id, "value:<criterion>", "field:<id>", "custom" or "ignore"
 */
export function guessMapping(headers, config, t = EN) {
  const map = {};
  const used = new Set();
  for (const h of headers) {
    const n = norm(h);
    let target = null;
    // Usual header names, and the column names of CYPHER-Risk's own export and template (in the reader's language).
    for (const tg of IMPORT_TARGETS) if (!used.has(tg.id) && [...tg.aliases, tg.label, t(tg.label)].map(norm).includes(n)) target = tg.id;
    if (!target) {
      for (const c of config.criteria) {
        const aliases = [c.id, c.label, t(c.label), ...(CRITERIA_ALIASES[c.id] ?? [])].map(norm);
        if (aliases.includes(n) || aliases.some((a) => a.length > 2 && n.startsWith(a))) target = `value:${c.id}`;
      }
    }
    if (!target) {
      const f = config.fields.find((x) => norm(x.label) === n || x.id === n.replace(/ /g, '-'));
      if (f) target = `field:${f.id}`;
    }
    if (target && !target.startsWith('value:') && !target.startsWith('field:')) used.add(target);
    map[h] = target ?? (n ? 'custom' : 'ignore');
  }
  return map;
}

/** Read a value written as a number, a scale label ("High") or a letter level, onto the scale. */
export function parseLevel(raw, config, t = EN) {
  const s = String(raw ?? '').trim();
  if (!s) return 0;
  const n = Number(s.replace(',', '.'));
  if (Number.isFinite(n)) return Math.min(config.scale.length, Math.max(0, Math.round(n)));
  const ns = norm(s);
  const hit = config.scale.find((l) => norm(l.label) === ns || norm(t(l.label)) === ns);
  if (hit) return hit.value;
  const words = { low: 1, faible: 1, minor: 1, moderate: 2, medium: 2, moyen: 2, modere: 2, high: 3, eleve: 3, major: 3, important: 3, 'very high': 4, critical: 4, critique: 4, 'tres eleve': 4, maximal: 4 };
  if (words[ns]) return Math.min(config.scale.length, Math.round((words[ns] / 4) * config.scale.length));
  return 0;
}

/**
 * Turn file rows into asset drafts with the chosen mapping. Unknown types become new types; unmapped columns
 * marked "custom" become custom fields (returned in newFields so the register can add them).
 */
export function rowsToAssets(rows, mapping, config, t = EN) {
  const typeByName = new Map();
  for (const ty of config.types) {
    typeByName.set(norm(ty.id), ty.id);
    typeByName.set(norm(ty.label), ty.id);
    typeByName.set(norm(t(ty.label)), ty.id);
  }
  const newTypes = [];
  const fieldByLabel = new Map(config.fields.map((f) => [norm(f.label), f.id]));
  const newFields = [];
  const out = [];
  const problems = [];
  rows.forEach((row, i) => {
    const a = { valuation: {}, data: {} };
    for (const [col, target] of Object.entries(mapping)) {
      const v = String(row[col] ?? '').trim();
      if (!target || target === 'ignore' || !v) continue;
      if (target.startsWith('value:')) a.valuation[target.slice(6)] = parseLevel(v, config, t);
      else if (target.startsWith('field:')) a.data[target.slice(6)] = v.slice(0, 2000);
      else if (target.startsWith('tech:')) (a.tech ??= {})[target.slice(5)] = v.slice(0, 300);
      else if (target === 'custom') {
        let id = fieldByLabel.get(norm(col));
        if (!id) {
          id = slug(col) || `field-${fieldByLabel.size + 1}`;
          fieldByLabel.set(norm(col), id);
          newFields.push({ id, label: String(col).trim().slice(0, 80) });
        }
        a.data[id] = v.slice(0, 2000);
      } else a[target] = v;
    }
    if (!a.name) {
      if (Object.values(row).some((x) => String(x ?? '').trim())) problems.push({ row: i + 2, message: N_('No name: row skipped') });
      return;
    }
    if (a.type) {
      let id = typeByName.get(norm(a.type));
      if (!id) {
        id = slug(a.type) || 'other';
        typeByName.set(norm(a.type), id);
        newTypes.push({ id, label: String(a.type).trim().slice(0, 80), category: 'supporting' });
      }
      a.type = id;
    }
    if (a.category) {
      const c = norm(a.category);
      a.category = ['primary', 'primaire', 'p', 'business', 'metier', 'valeur metier', 'business value', 'essentiel', 'bien essentiel', 'primary asset', norm(t(ASSET_CATEGORIES.primary))].includes(c) ? 'primary' : 'supporting';
    }
    if (a.status) {
      const s = norm(a.status);
      a.status = ['retired', 'decommissioned', 'retire', 'inactive', 'inactif', 'obsolete', norm(t(ASSET_STATUSES.retired))].includes(s) ? 'retired' : ['planned', 'prevu', 'future', 'project', 'projet', norm(t(ASSET_STATUSES.planned))].includes(s) ? 'planned' : 'active';
    }
    if (a.supported_by) a.supported_by = String(a.supported_by).split(/[;,\n|]+/).map((x) => x.trim()).filter(Boolean);
    a.row = i + 2;
    out.push(a);
  });
  return { assets: out, newTypes, newFields, problems };
}

// ---------- file parsing (CSV, JSON; XLSX is read on the server) ----------
/** Parse CSV text (comma, semicolon or tab separated, quoted fields, any line ending). */
export function parseCsv(text) {
  const src = String(text ?? '').replace(/^﻿/, '');
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const delim = [';', '\t', ','].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return tableToObjects(rows.filter((r) => r.some((c) => c.trim() !== '')));
}

/** First row = headers. Duplicate or empty headers get a number. */
export function tableToObjects(table) {
  if (!table.length) return { headers: [], rows: [] };
  const seen = {};
  const headers = table[0].map((h, i) => {
    let name = String(h ?? '').trim() || `Column ${i + 1}`;
    if (seen[name]) name = `${name} (${++seen[name]})`;
    else seen[name] = 1;
    return name;
  });
  const rows = table.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] === undefined || r[i] === null ? '' : String(r[i])])));
  return { headers, rows };
}

/** A JSON export (CYPHER-Risk's own, or a plain list of objects). */
export function parseJsonAssets(text) {
  const doc = JSON.parse(text);
  const list = Array.isArray(doc) ? doc : Array.isArray(doc?.assets) ? doc.assets : null;
  if (!list) throw new Error('No list of assets found in this JSON file');
  const flat = list.map((a) => {
    const o = {};
    for (const [k, v] of Object.entries(a ?? {})) {
      if (k === 'valuation' && v && typeof v === 'object') for (const [c, x] of Object.entries(v)) o[c] = x;
      else if (k === 'data' && v && typeof v === 'object') for (const [c, x] of Object.entries(v)) o[c] = x;
      else if (k === 'supported_by' && Array.isArray(v)) o[k] = v.join('; ');
      else if (v === null || typeof v !== 'object') o[k] = v ?? '';
    }
    return o;
  });
  const headers = [...new Set(flat.flatMap((o) => Object.keys(o)))].filter((h) => !['id', 'register_id', 'version', 'created_by', 'updated_by', 'created_at', 'updated_at', 'owner_id', 'criticality', 'effective_criticality'].includes(h));
  return { headers, rows: flat.map((o) => Object.fromEntries(headers.map((h) => [h, o[h] === undefined ? '' : String(o[h])]))) };
}
