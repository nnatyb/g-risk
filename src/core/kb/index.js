// Knowledge base engine: the scenario library, the control catalog and the rules that turn them into
// assistance — ranked scenarios for identification, methodology fields filled from a scenario, typical
// ratings, controls proposed for a risk, an estimated residual risk, advice on each risk and insights on a
// register. Everything runs locally (no AI needed); the optional AI assistant can add to it.
//
// Shared by the server and the browser. Texts are English keys: pass a translator `t` to get them localized.
import { makeT, N_ } from '../i18n.js';
import { sortedLevels, unratedAreas } from '../engine.js';
import { optionLabel } from '../methodology-i18n.js';
import { bandsOf, resultOf, currentResult } from '../stats.js';
import { acceptanceOf } from '../acceptance.js';
import { THREATS, mapValue } from '../assets.js';
import { CATEGORIES, DOMAINS, RISK_SOURCES, CONTROL_TYPES, CONTROL_TYPE_HELP, CONTROL_NATURES, STRATEGIES, EFFORT } from './taxonomy.js';
import { CONTROLS as CORE_CONTROLS } from './controls.js';
import { CONTROLS as FRAMEWORK_CONTROLS } from './controls-frameworks.js';
import { SCENARIOS as IT } from './scenarios-it.js';
import { SCENARIOS as ENTERPRISE } from './scenarios-enterprise.js';
import { SCENARIOS as OPERATIONS } from './scenarios-operations.js';
import { SCENARIOS as FRAMEWORKS } from './scenarios-frameworks.js';

export { CATEGORIES, DOMAINS, RISK_SOURCES, CONTROL_TYPES, CONTROL_TYPE_HELP, CONTROL_NATURES, STRATEGIES, EFFORT };
export const CONTROLS = [...CORE_CONTROLS, ...FRAMEWORK_CONTROLS];
export const SCENARIOS = [...IT, ...ENTERPRISE, ...OPERATIONS, ...FRAMEWORKS];

const EN = makeT('en');

// Control families, from the id prefix.
export const CONTROL_FAMILIES = {
  gov: N_('Governance & risk'),
  fin: N_('Finance'),
  tp: N_('Third parties'),
  ppl: N_('People'),
  iam: N_('Identity & access'),
  data: N_('Data protection'),
  priv: N_('Privacy'),
  sec: N_('Technical security'),
  res: N_('Resilience & continuity'),
  phy: N_('Physical security'),
  hse: N_('Health, safety & environment'),
  qa: N_('Quality'),
  cmp: N_('Compliance & ethics'),
  str: N_('Strategy'),
  ai: N_('Artificial intelligence'),
  prj: N_('Projects'),
  esg: N_('Sustainability'),
  hc: N_('Healthcare'),
};
export const familyOf = (control) => control.id.split('-')[0];
const byId = (list) => new Map(list.map((x) => [x.id, x]));
export const scenarioById = byId(SCENARIOS);
export const controlById = byId(CONTROLS);
export const categoryById = byId(CATEGORIES);
export const domainById = byId(DOMAINS);
export const sourceById = byId(RISK_SOURCES);
const threatById = byId(THREATS);
/** Adds the scenarios and controls of a library pack; returns the ids already taken, which are left as they were. */
export function addKnowledge({ scenarios = [], controls = [] }) {
  const skipped = [];
  const add = (list, index, x) => {
    if (index.has(x.id)) return skipped.push(x.id);
    list.push(x);
    index.set(x.id, x);
  };
  for (const c of controls) add(CONTROLS, controlById, c);
  for (const s of scenarios) add(SCENARIOS, scenarioById, s);
  cache.clear();
  return skipped;
}
const today = () => new Date().toISOString().slice(0, 10);

// ---------- methodologies ----------
const SECURITY = ['cyber', 'privacy', 'technology', 'third-party', 'physical', 'continuity', 'ai'];
const ALL = CATEGORIES.map((c) => c.id);
/** Categories each built-in methodology is designed for (enterprise methods cover them all). */
export const METHOD_AFFINITY = {
  'iso-27005': SECURITY,
  'ebios-rm': SECURITY,
  mehari: SECURITY,
  'octave-allegro': SECURITY,
  'octave-s': SECURITY,
  'nist-800-30': SECURITY,
  fair: ['cyber', 'privacy', 'fraud', 'technology', 'third-party', 'continuity', 'ai'],
  fmea: ['product', 'operational', 'hse', 'technology'],
  hazop: ['hse', 'product', 'operational', 'technology', 'continuity', 'physical'],
  bowtie: ['hse', 'physical', 'operational', 'continuity', 'technology', 'cyber', 'product'],
  'cnil-pia': ['privacy', 'cyber', 'technology', 'third-party', 'ai'],
  'stride-pasta': ['cyber', 'technology', 'privacy', 'ai', 'fraud', 'third-party'],
  monarc: SECURITY,
  // Basel's definition of operational risk leaves out strategic and reputational risk, and credit and market risk.
  'basel-oprisk': ['operational', 'fraud', 'compliance', 'technology', 'cyber', 'people', 'physical', 'continuity', 'third-party', 'privacy'],
  'nist-ai-rmf': ['ai', 'privacy', 'cyber', 'product', 'compliance', 'third-party'],
  'coso-erm': ALL,
  'iso-31000': ALL,
  'lightweight-3x3': ALL,
};

/** The library methodology a (possibly composed) methodology is based on, for its affinity. */
function baseMethodId(method) {
  if (METHOD_AFFINITY[method?.id]) return method.id;
  const p = method?.provenance;
  const from = p && (p.fields?.description ?? Object.values(p.fields ?? {})[0] ?? p.factors ?? p.process);
  return typeof from === 'string' && METHOD_AFFINITY[from] ? from : null;
}
export function methodCategories(method) {
  return METHOD_AFFINITY[baseMethodId(method)] ?? ALL;
}

/** Library scenarios for a methodology: its documented examples first, then those of its categories. */
export function scenariosForMethod(method) {
  const id = baseMethodId(method);
  const cats = new Set(methodCategories(method));
  return SCENARIOS.filter((s) => s.methods?.includes(id) || cats.has(s.cat)).sort((a, b) => Number(b.methods?.includes(id) ?? 0) - Number(a.methods?.includes(id) ?? 0));
}

// ---------- text matching ----------
const STOP = new Set(
  'the and for with from that this into onto over under their there which while when where what could would should about after before because than then them they your our its are was were has have had not but can may due via per les des une un le la de du et en pour par sur dans aux avec qui que est sont ses son leur leurs plus moins pas être été ont'.split(' '),
);
export function tokens(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => (w.length > 5 ? w.replace(/(ing|ed|es|s|e)$/, '') : w));
}
const cache = new Map();
function scenarioIndex(t) {
  const key = t.lang ?? 'en';
  if (cache.has(key)) return cache.get(key);
  const docs = SCENARIOS.map((s) => {
    const weights = new Map();
    const add = (text, w) => {
      for (const tok of tokens(text)) weights.set(tok, Math.max(weights.get(tok) ?? 0, w));
    };
    for (const tr of key === 'en' ? [EN] : [EN, t]) {
      add(tr(s.title), 3);
      add(s.threat ? tr(threatById.get(s.threat)?.label ?? '') : '', 2);
      add(tr(s.description), 1);
      add(tr(s.cause), 1);
      add(tr(s.consequence), 1);
    }
    return { s, weights };
  });
  const df = new Map();
  for (const d of docs) for (const tok of d.weights.keys()) df.set(tok, (df.get(tok) ?? 0) + 1);
  const idf = (tok) => Math.log(1 + docs.length / (df.get(tok) ?? docs.length));
  const index = { docs, idf };
  cache.set(key, index);
  return index;
}

/**
 * Library scenarios whose wording matches a free text (a risk title and description), best first.
 * @returns {{ scenario, score }[]} score between 0 and 1
 */
export function matchScenarios(text, { t = EN, limit = 5, min = 0.18 } = {}) {
  const { docs, idf } = scenarioIndex(t);
  const query = [...new Set(tokens(text))];
  if (!query.length) return [];
  const qWeight = query.reduce((n, tok) => n + idf(tok), 0);
  return docs
    .map(({ s, weights }) => {
      let hit = 0;
      for (const tok of query) if (weights.has(tok)) hit += idf(tok) * Math.min(1, weights.get(tok) / 2);
      return { scenario: s, score: hit / qWeight };
    })
    .filter((x) => x.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Two risk titles that probably describe the same risk. */
export function similar(a, b) {
  const x = new Set(tokens(a));
  const y = new Set(tokens(b));
  if (!x.size || !y.size) return false;
  let common = 0;
  for (const tok of x) if (y.has(tok)) common++;
  return common / Math.min(x.size, y.size) >= 0.75 && common >= 2;
}

// ---------- ranking for identification ----------
/**
 * Scenarios ranked for a register: its domains of activity, the categories chosen, its methodology and the
 * types of assets in scope. Scenarios specific to other sectors are left out unless `allDomains`.
 * @returns {{ scenario, score, reasons: string[], existing: object|null }[]}
 */
export function rankScenarios({ domains = [], categories = [], method = null, assetTypes = [], risks = [], query = '', allDomains = false, t = EN } = {}) {
  const doms = domains.length ? domains : ['general'];
  const focus = new Set(doms.flatMap((d) => domainById.get(d)?.focus ?? []));
  const cats = new Set(categories);
  const mId = baseMethodId(method);
  const affinity = new Set(method ? methodCategories(method) : ALL);
  const types = new Set(assetTypes);
  const matches = query ? new Map(matchScenarios(query, { t, limit: 400, min: 0.12 }).map((m) => [m.scenario.id, m.score])) : null;
  const out = [];
  for (const s of SCENARIOS) {
    if (cats.size && !cats.has(s.cat)) continue;
    if (matches && !matches.has(s.id)) continue;
    const sectorMatch = s.domains?.length ? s.domains.some((d) => doms.includes(d)) : null;
    if (sectorMatch === false && !allDomains) continue;
    const reasons = [];
    let score = (s.likelihood * s.impact) / 25;
    if (matches) score += matches.get(s.id) * 10;
    if (sectorMatch) {
      score += 4;
      reasons.push(t('Typical in {domain}', { domain: t(domainById.get(s.domains.find((d) => doms.includes(d))).label) }));
    }
    if (focus.has(s.cat)) {
      score += 2;
      if (!sectorMatch) reasons.push(t('A key category in your sector'));
    }
    if (mId && s.methods?.includes(mId)) {
      score += 2;
      reasons.push(t('Classic example of your methodology'));
    } else if (!affinity.has(s.cat)) score -= 2;
    const typeHits = (s.types ?? []).filter((x) => types.has(x)).length;
    if (typeHits) {
      score += Math.min(3, typeHits);
      reasons.push(t('Applies to assets in your register'));
    }
    const existing = risks.find((r) => r.meta?.scenario === s.id || similar(r.title, t(s.title)) || similar(r.title, s.title)) ?? null;
    out.push({ scenario: s, score, reasons, existing });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------- from a scenario to a risk ----------
// What each methodology field holds, by field id. Methods composed from the library keep the field ids,
// so this also works for custom methodologies.
export const FIELD_ROLES = {
  description: 'description',
  cause: 'cause',
  drivers: 'cause',
  means: 'cause',
  threats: 'cause',
  hazard: 'cause',
  consequence: 'consequence',
  consequences: 'consequence',
  effect: 'consequence',
  outcome: 'outcome',
  threat: 'threat',
  threat_event: 'title',
  event: 'title',
  failure_mode: 'title',
  top_event: 'title',
  area_of_concern: 'title',
  feared_event: 'title',
  strategic_scenario: 'description',
  vulnerability: 'vulnerability',
  threat_source: 'source',
  threat_community: 'source',
  risk_origin: 'source',
  actor: 'actor',
  source: 'source',
  source_type: 'sourceKind',
  threat_type: 'fairType',
  event_type: 'mehariType',
  motive: 'motive',
  criterion: 'criterion',
  category: 'category',
  kri: 'kri',
  container: 'container',
  asset_type: 'assetType',
  asset_category: 'assetCategory',
  access_path: 'accessPath',
  risk_sources: 'source',
  feared_event_type: 'fearedData',
  stride_category: 'stride',
  loss_event_type: 'baselType',
  characteristic: 'trust',
};

// Framework classifications that cannot be derived from a scenario's threat and criteria.
const STRIDE_OF = {
  'cyb-session-hijack': 'Spoofing', 'cyb-repudiated-action': 'Repudiation', 'cyb-broken-object-access': 'Elevation of privilege', 'cyb-costly-requests': 'Denial of service',
  'cyb-payment-api-fraud': 'Tampering', 'cyb-cicd-compromise': 'Tampering', 'cyb-checkout-skimming': 'Information disclosure', 'tec-tenant-isolation': 'Information disclosure', 'ai-prompt-injection': 'Elevation of privilege',
};
const STRIDE_BY_THREAT = {
  'social-engineering': 'Spoofing', 'unauthorized-access': 'Elevation of privilege', 'exploited-vulnerability': 'Elevation of privilege',
  malware: 'Tampering', 'data-corruption': 'Tampering', 'data-leak': 'Information disclosure', interception: 'Information disclosure', misconfiguration: 'Information disclosure', 'theft-loss': 'Information disclosure', 'insider-misuse': 'Information disclosure',
  outage: 'Denial of service', 'denial-of-service': 'Denial of service', 'hardware-failure': 'Denial of service', 'supplier-failure': 'Denial of service', 'physical-damage': 'Denial of service',
};
const TRUST_OF = {
  'ai-confidential-data-genai': 'Privacy-enhanced', 'ai-prompt-injection': 'Secure and resilient', 'ai-biased-decisions': 'Fair, with harmful bias managed', 'ai-hallucination': 'Valid and reliable', 'ai-model-drift': 'Valid and reliable',
  'ai-deepfake-fraud': 'Secure and resilient', 'ai-act-noncompliance': 'Accountable and transparent', 'ai-training-data-poisoning': 'Secure and resilient', 'ai-opaque-decision': 'Explainable and interpretable', 'ai-unsafe-advice': 'Safe', 'ai-automation-bias': 'Valid and reliable', 'ai-provider-change': 'Secure and resilient',
};
const TRUST_BY_CATEGORY = { privacy: 'Privacy-enhanced', cyber: 'Secure and resilient', 'third-party': 'Secure and resilient', product: 'Safe', compliance: 'Accountable and transparent' };
const BASEL_BY_CATEGORY = {
  people: 'Employment practices and workplace safety', hse: 'Employment practices and workplace safety',
  compliance: 'Clients, products and business practices', privacy: 'Clients, products and business practices', product: 'Clients, products and business practices',
  physical: 'Damage to physical assets', technology: 'Business disruption and system failures', continuity: 'Business disruption and system failures',
};
// Scenarios whose category says too little: who or what causes the loss decides its type.
const BASEL_OF = {
  'External fraud': ['ops-cargo-theft', 'phy-tailgating', 'phy-laptop-theft', 'tpr-msp-compromise', 'tpr-rd-theft-via-supplier', 'tpr-trojanized-update', 'tpr-saas-breach', 'ai-deepfake-fraud', 'ai-prompt-injection', 'ai-training-data-poisoning', 'bcm-destructive-attack'],
  'Internal fraud': ['frd-agent-bribery'],
  'Damage to physical assets': ['hse-warehouse-fire', 'hse-dam-failure', 'hse-pipeline-leak', 'esg-physical-climate'],
  'Business disruption and system failures': ['tpr-cloud-outage', 'tpr-ict-concentration', 'tpr-open-source-flaw', 'ops-bottleneck-breakdown', 'ops-grid-instability', 'phy-cooling-failure'],
  'Clients, products and business practices': ['cyb-cloud-exposure', 'phy-media-disposal', 'ops-sterilization-failure', 'ai-biased-decisions', 'ai-opaque-decision', 'ai-unsafe-advice', 'ai-act-noncompliance', 'esg-greenwashing'],
  'Execution, delivery and process management': ['fin-reporting-misstatement', 'esg-disclosure-errors'],
};
const BASEL_BY_ID = Object.fromEntries(Object.entries(BASEL_OF).flatMap(([type, ids]) => ids.map((id) => [id, type])));
// Strategic, reputational, market and credit risks are not operational risks: they have no event type.
const NOT_OPERATIONAL = ['strategic', 'reputational', 'financial', 'esg'];
function baselType(s, src) {
  if (BASEL_BY_ID[s.id]) return BASEL_BY_ID[s.id];
  if (NOT_OPERATIONAL.includes(s.cat)) return null;
  if (s.cat === 'fraud' || s.cat === 'cyber') {
    if (src?.deliberate) return src.insider ? 'Internal fraud' : 'External fraud';
    return s.cat === 'cyber' ? 'Business disruption and system failures' : 'Clients, products and business practices';
  }
  return BASEL_BY_CATEGORY[s.cat] ?? 'Execution, delivery and process management';
}
// Field ids whose meaning differs in one methodology.
const METHOD_ROLES = { fair: { effect: 'criterion' }, hazop: { deviation: 'title' } };

const CRITERION_OPTIONS = {
  confidentiality: ['Confidentiality', 'Disclosure'],
  privacy: ['Confidentiality', 'Disclosure'],
  integrity: ['Integrity', 'Modification'],
  authenticity: ['Integrity', 'Modification'],
  traceability: ['Integrity', 'Modification'],
  availability: ['Availability', 'Interruption', 'Loss / destruction', 'Destruction'],
};

function candidates(role, s) {
  const src = sourceById.get(s.source);
  const crit = s.criteria ?? [];
  switch (role) {
    case 'sourceKind':
      return [src?.kind];
    case 'fairType':
      return [src?.fair];
    case 'mehariType':
      return [src?.mehari];
    case 'motive':
      return src ? [src.deliberate ? 'Deliberate' : src.kind === 'Environmental' ? 'Not applicable' : 'Accidental'] : [];
    case 'actor':
      return src ? [src.deliberate || src.kind === 'Accidental' ? (src.insider ? 'Inside' : 'Outside') : 'Not applicable'] : [];
    case 'criterion':
    case 'outcome':
      return [...crit.flatMap((c) => CRITERION_OPTIONS[c] ?? []), ...(s.cat === 'compliance' || s.cat === 'privacy' ? ['Compliance (legal)'] : [])];
    case 'category':
      return [
        { strategic: 'Strategic', esg: 'Strategic', reputational: 'Strategic', ai: 'Strategic', project: 'Strategic', compliance: 'Compliance', privacy: 'Compliance', fraud: 'Compliance' }[s.cat] ??
          (s.cat === 'financial' && /report|misstat|disclos/.test(s.id) ? 'Reporting' : 'Operations'),
      ];
    case 'container': {
      const types = s.types ?? [];
      return [types.includes('people') && !types.some((x) => ['application', 'cloud', 'network'].includes(x)) ? 'People' : s.cat === 'physical' || types.includes('site') ? 'Physical' : 'Technical'];
    }
    case 'assetType': {
      const types = s.types ?? [];
      return [types.includes('information') ? 'Data / information' : types.includes('process') ? 'Service' : types.length ? 'Supporting asset' : 'Service'];
    }
    case 'assetCategory': {
      const types = s.types ?? [];
      return [types.includes('information') ? 'Information' : types.includes('application') ? 'Applications' : types.includes('people') ? 'People' : 'Systems'];
    }
    case 'fearedData': {
      const worst = crit.find((x) => ['confidentiality', 'integrity', 'availability'].includes(x)) ?? (crit.includes('privacy') ? 'confidentiality' : null);
      return [{ confidentiality: 'Illegitimate access to personal data', integrity: 'Unwanted change of personal data', availability: 'Disappearance of personal data' }[worst]];
    }
    case 'stride':
      return [STRIDE_OF[s.id] ?? STRIDE_BY_THREAT[s.threat]];
    case 'baselType':
      return [baselType(s, src)];
    case 'trust':
      return [TRUST_OF[s.id] ?? TRUST_BY_CATEGORY[s.cat]];
    case 'accessPath':
      return [s.cat === 'physical' ? 'Physical' : src?.deliberate && SECURITY.includes(s.cat) ? 'Network' : 'Other problems (system, natural, third party)'];
    default:
      return [];
  }
}

/**
 * Methodology fields filled from a library scenario (only fields the scenario has something for).
 * Select fields get the matching option, or nothing.
 */
export function scenarioFill(method, s, t = EN) {
  const src = sourceById.get(s.source);
  const text = {
    title: t(s.title),
    description: t(s.description),
    cause: s.cause ? t(s.cause) : '',
    consequence: s.consequence ? t(s.consequence) : '',
    vulnerability: s.vulnerability ? t(s.vulnerability) : '',
    kri: s.kri ? t(s.kri) : '',
    threat: s.threat ? t(threatById.get(s.threat)?.label ?? '') || t(s.title) : t(s.title),
    source: src ? t(src.label) : '',
    actor: src ? t(src.label) : '',
  };
  const roles = METHOD_ROLES[baseMethodId(method)] ?? {};
  const out = {};
  for (const f of method.components.fields) {
    const role = roles[f.id] ?? FIELD_ROLES[f.id];
    if (!role) continue;
    if (f.type === 'select') {
      const opts = f.options ?? [];
      const want = role === 'source' ? [src?.ebios] : candidates(role, s);
      const pick = want.map((w) => opts.find((o) => o.toLowerCase() === String(w ?? '').toLowerCase())).find(Boolean);
      if (pick) out[f.id] = pick;
    } else if (text[role]) out[f.id] = text[role];
  }
  // A method without a description field still gets the scenario's description somewhere useful.
  if (!Object.values(out).includes(text.description)) {
    const free = method.components.fields.find((f) => f.type === 'textarea' && !out[f.id] && ['description', 'strategic_scenario'].includes(f.id));
    if (free) out[free.id] = text.description;
  }
  return out;
}

const IMPACT_DIMENSIONS = {
  hse: ['people', 'safety', 'environment'],
  esg: ['environment', 'reputation'],
  compliance: ['compliance', 'legal'],
  privacy: ['compliance', 'legal', 'privacy', 'reputation'],
  fraud: ['financial'],
  financial: ['financial'],
  reputational: ['reputation'],
  strategic: ['financial'],
  project: ['financial', 'operations', 'productivity'],
  product: ['operations', 'reputation', 'people', 'safety'],
  physical: ['assets', 'operations', 'productivity'],
  ai: ['operations', 'productivity', 'financial', 'people', 'organization'],
};
/**
 * Scenarios grouped under the options of a guided checklist field (STRIDE categories, feared events, loss event
 * types, trustworthiness characteristics), documented examples of the methodology first.
 * @returns {Map<string, object[]>} option → scenarios
 */
export function checklistIdeas(method, field) {
  const roles = METHOD_ROLES[baseMethodId(method)] ?? {};
  const role = roles[field.id] ?? FIELD_ROLES[field.id];
  const out = new Map((field.options ?? []).map((o) => [o, []]));
  if (role) for (const s of scenariosForMethod(method)) out.get(candidates(role, s)[0])?.push(s);
  return out;
}

/** The guided checklist of a methodology: the select field that has a question for each option. */
export const checklistField = (method) => method?.components?.fields?.find((f) => f.type === 'select' && f.prompts?.length) ?? null;

/**
 * Typical inherent ratings of a scenario mapped onto the methodology's likelihood and impact factors.
 * Only ordinal factors are rated; impact dimensions are rated where the scenario harms them.
 */
export function scenarioRatings(method, s) {
  const out = {};
  for (const f of method.components.factors) {
    if (f.scale?.type === 'range' || !f.scale?.levels?.length) continue;
    if (f.role === 'likelihood' || f.role === 'occurrence') out[f.id] = mapValue(s.likelihood, 5, f);
    // How exposed an organization is cannot be known from a library: start in the middle of the scale.
    else if (f.role === 'vulnerability') out[f.id] = mapValue(3, 5, f);
    else if (f.role === 'impact') {
      const v = mapValue(s.impact, 5, f);
      if (!f.dimensions?.length) out[f.id] = v;
      else {
        const wanted = new Set([...(s.criteria ?? []), ...(IMPACT_DIMENSIONS[s.cat] ?? ['operations', 'productivity', 'financial'])]);
        const dims = f.dimensions.filter((d) => wanted.has(d.id));
        out[f.id] = Object.fromEntries((dims.length ? dims : f.dimensions.slice(0, 1)).map((d) => [d.id, v]));
        for (const d of unratedAreas(f, out[f.id])) out[f.id][d.id] = sortedLevels(f.scale)[0].value;
      }
    }
  }
  for (const k of Object.keys(out)) if (out[k] === null) delete out[k];
  return out;
}

/** Everything a new risk takes from a scenario: title, fields, category and (optionally) typical ratings. */
export function riskFromScenario(method, s, { t = EN, ratings = true } = {}) {
  return {
    title: t(s.title),
    data: scenarioFill(method, s, t),
    inherent: ratings ? scenarioRatings(method, s) : {},
    meta: { category: s.cat, scenario: s.id, ...(s.source ? { source: s.source } : {}) },
  };
}

// ---------- treatment ----------
/** Generic strategy of a methodology's treatment option, from its id. */
export function strategyOfOption(optionId) {
  const s = String(optionId ?? '').toLowerCase();
  if (!s) return null;
  if (/pursue|exploit|enhance/.test(s)) return 'pursue';
  if (/accept|retain|alarp|defer|tolerate/.test(s)) return 'accept';
  if (/avoid|eliminate|remove|terminate|design_change|deny/.test(s)) return 'avoid';
  if (/transfer|share|insur/.test(s)) return 'transfer';
  if (/impact|magnitude|consequence|recovery|palliat|confin|detect/.test(s)) return 'impact';
  if (/likelihood|frequency|occurrence|potential|preventive|prevent/.test(s)) return 'likelihood';
  return 'reduce'; // reduce, mitigate, modify, strengthen, treat: both likelihood and impact
}

/** The methodology option that best matches a set of planned actions (by their strategies). */
export function suggestOption(method, actions) {
  const opts = method.components.treatment.options;
  const counts = {};
  for (const a of actions ?? []) if (a.status !== 'cancelled' && a.strategy) counts[a.strategy] = (counts[a.strategy] ?? 0) + 1;
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  if (!ranked.length) return null;
  const top = ranked[0];
  const wanted = top === 'transfer' || top === 'avoid' ? [top] : ranked.includes('likelihood') && ranked.includes('impact') ? ['reduce', top] : [top, 'reduce'];
  for (const w of wanted) {
    const o = opts.find((x) => strategyOfOption(x.id) === w);
    if (o) return o.id;
  }
  return opts.find((x) => ['reduce', 'likelihood', 'impact'].includes(strategyOfOption(x.id)))?.id ?? null;
}

/** The strategy a control serves best for a risk treated with this option. */
export function actionStrategy(control, option) {
  const want = strategyOfOption(option);
  if (want && control.strategy.includes(want)) return want;
  if (want === 'reduce') return control.strategy.find((x) => x === 'likelihood' || x === 'impact') ?? control.strategy[0];
  return control.strategy[0];
}

/**
 * Controls proposed for a risk, best first, with the reasons. Sources, by weight: the library scenario the
 * risk came from, the scenarios its wording matches, its category, the decision taken, the sector.
 * @param ctx { domains, t, limit, matched } — `matched`: precomputed matchScenarios result
 * @returns {{ control, score, reasons: string[], strategy }[]}
 */
export function suggestControls(risk, method, { domains = [], t = EN, limit = 12, matched = null } = {}) {
  const scores = new Map();
  const reasons = new Map();
  const add = (id, w, why) => {
    if (!controlById.has(id)) return;
    scores.set(id, (scores.get(id) ?? 0) + w);
    if (why) {
      const r = reasons.get(id) ?? [];
      if (!r.includes(why)) r.push(why);
      reasons.set(id, r);
    }
  };
  const fromScenario = (s, w, why) => s.controls.forEach((id, i) => add(id, w * (1 - i * 0.08), why));
  const own = scenarioById.get(risk.meta?.scenario);
  if (own) fromScenario(own, 6, t('Recommended for “{scenario}”', { scenario: t(own.title) }));
  const text = `${risk.title ?? ''} ${Object.values(risk.data ?? {}).join(' ')}`;
  const matches = matched ?? matchScenarios(text, { t, limit: 4 });
  for (const m of matches) if (m.scenario !== own) fromScenario(m.scenario, 4 * m.score, t('Used against similar risks, such as “{scenario}”', { scenario: t(m.scenario.title) }));
  // Controls that come up often for a group of similar scenarios.
  const fromPeers = (peers, w, category) => {
    const freq = new Map();
    for (const s of peers) for (const id of s.controls) freq.set(id, (freq.get(id) ?? 0) + 1);
    for (const [id, n] of freq) add(id, (w * n) / peers.length + (n > 1 ? 0.3 : 0), n > 1 ? t('Common for {category} risks', { category }) : t('Used against similar risks, such as “{scenario}”', { scenario: t(peers.find((s) => s.controls.includes(id)).title) }));
  };
  // Where the methodology classifies risks (STRIDE threat, loss event type…), that says more than the words of the title.
  const check = checklistField(method);
  const option = risk.data?.[check?.id];
  if (option && !own) fromPeers(checklistIdeas(method, check).get(option) ?? [], 5, optionLabel(check, option));
  const cat = risk.meta?.category || own?.cat || (option ? null : matches[0]?.scenario.cat);
  if (cat) fromPeers(SCENARIOS.filter((s) => s.cat === cat), 1.5, t(categoryById.get(cat)?.label ?? cat));
  const decision = risk.treatment?.option;
  const want = strategyOfOption(decision);
  const doms = new Set(domains);
  const taken = new Set((risk.treatment?.actions ?? []).map((a) => a.control).filter(Boolean));
  const out = [];
  for (const [id, score] of scores) {
    if (taken.has(id)) continue;
    const c = controlById.get(id);
    let s = score;
    const why = [...(reasons.get(id) ?? [])];
    if (want && want !== 'accept' && want !== 'pursue') {
      const fits = want === 'reduce' ? c.strategy.some((x) => x === 'likelihood' || x === 'impact') : c.strategy.includes(want);
      if (fits) {
        s += 1;
        why.push(t('Fits the decision: {strategy}', { strategy: t(STRATEGIES[want === 'reduce' ? 'likelihood' : want] ?? '') }));
      } else s -= 1;
    }
    if (c.domains?.length) {
      const hit = c.domains.find((d) => doms.has(d));
      if (hit) {
        s += 1;
        why.push(t('Specific to {domain}', { domain: t(domainById.get(hit)?.label ?? hit) }));
      } else s -= 1.5;
    }
    if (c.effort === 1) s += 0.2;
    out.push({ control: c, score: s, reasons: why, strategy: actionStrategy(c, decision) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** A treatment action for a control (planned, no owner or date yet). */
export function actionFor(control, option, t = EN, extra = {}) {
  return { id: Math.random().toString(36).slice(2, 10), control: control.id, title: t(control.name), type: control.type, strategy: actionStrategy(control, option), owner_id: null, due: '', status: 'planned', note: '', ...extra };
}

/**
 * Residual ratings estimated from the inherent ones, assuming that the planned actions are in place and work.
 * Each action counts once, where it acts:
 * - on the likelihood: preventive, deterrent and directive measures. A methodology that rates control strength
 *   or vulnerability apart from the threat sees them there instead. With FAIR, only deterrents and avoidance
 *   lower the number of threats; the others lower the vulnerability to them;
 * - on the detection, where a methodology rates it (FMEA): detective measures;
 * - on the impact: corrective and recovery measures, and detective ones elsewhere;
 * - on money only: insurance and other transfers. They pay for the damage, they do not undo it.
 * Rules, training and detection alone count for half: they help, and rarely move a level by themselves.
 * One full measure lowers a rating by one level and three by two, never to a level worth 0. Ranges shrink by a
 * quarter to a half. A starting point to review, not a measurement.
 */
export function estimateResidual(method, inherent, actions) {
  const factors = method.components.factors;
  const ordinal = (role) => factors.some((f) => f.role === role && f.scale?.type !== 'range');
  const rated = (role) => factors.some((f) => f.role === role && f.scale?.type !== 'range' && inherent?.[f.id] !== undefined && inherent[f.id] !== null);
  const points = { threat: 0, exposure: 0, impact: 0, detection: 0, money: 0 };
  for (const a of actions ?? []) {
    if (a.status === 'cancelled') continue;
    const half = ['directive', 'detective'].includes(a.type) ? 0.5 : 1;
    if (a.strategy === 'transfer') points.money += 1;
    else if (a.type === 'detective' && ordinal('detection')) points.detection += 1;
    else if (a.strategy === 'impact' || (a.strategy === 'reduce' && ['corrective', 'recovery', 'detective'].includes(a.type))) points.impact += half;
    else if (a.strategy === 'avoid' || (a.type === 'deterrent' && ['likelihood', 'reduce'].includes(a.strategy))) points.threat += 1;
    else if (a.strategy === 'likelihood' || (a.strategy === 'reduce' && ['preventive', 'directive'].includes(a.type))) points.exposure += half;
  }
  const steps = (n) => (n >= 3 ? 2 : n >= 1 ? 1 : 0);
  const share = (n) => (n >= 3 ? 0.5 : n >= 2 ? 0.6 : n >= 1 ? 0.75 : n > 0 ? 0.9 : 1);
  const move = (f, v, n) => {
    const all = sortedLevels(f.scale).map((l) => l.value);
    const lv = Number(v) > 0 ? all.filter((x) => x > 0) : all;
    const i = lv.indexOf(Number(v));
    return i < 0 ? v : lv[Math.max(0, Math.min(lv.length - 1, i + n))];
  };
  const likelihood = steps(points.threat + points.exposure);
  // The one ordinal factor that takes the measures acting on the likelihood.
  const taker = ['control_strength', 'vulnerability'].find(rated) ?? 'likelihood';
  const roleSteps = (role) => {
    if (role === 'control_strength') return taker === role ? likelihood : 0;
    if (role === 'vulnerability') return taker === role ? -likelihood : 0;
    if (role === 'likelihood' || role === 'occurrence') return taker === 'likelihood' ? -likelihood : 0;
    if (role === 'impact') return -steps(points.impact);
    return role === 'detection' ? -steps(points.detection) : 0;
  };
  const loss = share(points.impact + points.money);
  const ranges = { loss_frequency: share(points.threat + points.exposure), tef: share(points.threat), vulnerability: share(points.exposure), primary_loss: loss, secondary_loss: loss, loss_severity: loss };
  const out = {};
  for (const f of factors) {
    const v = inherent?.[f.id];
    if (v === undefined || v === null) continue;
    if (f.scale?.type === 'range') {
      out[f.id] = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number((x * (ranges[f.role] ?? 1)).toPrecision(4))]));
      continue;
    }
    const n = roleSteps(f.role);
    // Insurance lowers the financial side of the impact, where the methodology rates it apart.
    const dim = (id) => (f.role === 'impact' && id === 'financial' ? -steps(points.impact + points.money) : n);
    out[f.id] = f.dimensions?.length ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, move(f, x, dim(k))])) : move(f, v, n);
  }
  return out;
}

// ---------- advice on one risk ----------
const isAbove = (method, res) => {
  if (!res?.band) return false;
  const bands = bandsOf(method);
  const ap = bands.findIndex((b) => b.id === method.components.levels?.appetite);
  return ap >= 0 && bands.findIndex((b) => b.id === res.band.id) > ap;
};
const rank = (method, res) => bandsOf(method).findIndex((b) => b.id === res?.band?.id);
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);

/**
 * Advice on a risk at every step, from identification to monitoring: what is missing, what looks wrong and
 * what the knowledge base can offer. Each item: { id, level: alert|warn|todo|tip, step, text, act? }.
 * `act` names a one-click action the interface offers: scenario, ratings, controls, residual, review, link.
 * @param ctx { t, risks (others in the register), domains, hasAssets, matched }
 */
export function riskAdvice(risk, method, { t = EN, risks = [], domains = [], hasAssets = false, matched = null, now = today() } = {}) {
  const c = method.components;
  const out = [];
  const push = (id, level, step, text, act) => out.push({ id, level, step, text, ...(act ? { act } : {}) });
  const title = String(risk.title ?? '').trim();
  const words = tokens(title).length;
  const scenario = scenarioById.get(risk.meta?.scenario);
  // Identification
  if (title && words < 3) push('title', 'warn', 'identify', t('Make the title specific: what could happen, to what, and why.'));
  if (/^(risk of|risks of|risque d|risques d)/i.test(title)) push('title-form', 'tip', 'identify', t('Describe the event itself rather than “risk of…”: it makes the risk easier to assess and treat.'));
  const matches = matched ?? (title ? matchScenarios(`${title} ${Object.values(risk.data ?? {}).join(' ')}`, { t, limit: 3 }) : []);
  if (!scenario && matches[0]?.score >= 0.35) push('scenario', 'tip', 'identify', t('This looks like the library scenario “{scenario}”. Use its details and proposed controls?', { scenario: t(matches[0].scenario.title) }), { kind: 'scenario', id: matches[0].scenario.id });
  if (!risk.meta?.category) push('category', 'tip', 'identify', matches[0] ? t('Set a category — “{category}” seems to fit. It drives coverage and control proposals.', { category: t(categoryById.get(matches[0].scenario.cat)?.label) }) : t('Set a category: it drives coverage and control proposals.'), matches[0] ? { kind: 'category', id: matches[0].scenario.cat } : null);
  const roleOf = (f) => FIELD_ROLES[f.id];
  const emptyRole = (role) => c.fields.some((f) => roleOf(f) === role && !String(risk.data?.[f.id] ?? '').trim());
  if (emptyRole('cause') || emptyRole('consequence')) push('cause', 'tip', 'identify', t('Describe causes and consequences: they show where controls can act.'));
  if (!risk.owner_id && !risk.owner) push('owner', 'warn', 'identify', t('Assign an owner: someone accountable for managing this risk.'));
  if (hasAssets && !(risk.asset_ids ?? []).length) push('assets', 'tip', 'identify', t('Link the affected assets: their value can suggest the impact.'));
  const dup = title && risks.find((r) => r.id !== risk.id && similar(r.title, title));
  if (dup) push('duplicate', 'warn', 'identify', t('Looks similar to {ref} “{title}”. Merge them if they are the same risk.', { ref: dup.ref, title: dup.title }), { kind: 'link', id: dup.id });
  // Assessment
  const ih = resultOf(risk, 'inherent');
  if (!ih) push('inherent', 'todo', 'inherent', scenario ? t('Rate the inherent risk. The scenario’s typical ratings can be a starting point.') : t('Rate the inherent risk.'), scenario ? { kind: 'ratings' } : null);
  // Treatment
  const option = risk.treatment?.option;
  const strategy = strategyOfOption(option);
  const actions = (risk.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled');
  const above = isAbove(method, ih);
  if (ih && !option) push('decide', above ? 'alert' : 'todo', 'treatment', above ? t('Above your risk appetite: decide how to treat it.') : t('Decide how to treat this risk, even if the decision is to accept it.'));
  const acc = acceptanceOf(risk, method, { strategy, now });
  if (acc.missing && acc.state === 'requested') push('accept-waiting', 'tip', 'treatment', t('The acceptance is waiting for its approval.'), { kind: 'accept' });
  else if (acc.missing) push('accept-above', 'alert', 'treatment', t('Accepting a risk above appetite needs a reason, an end date and an approval: ask for it.'), { kind: 'accept' });
  if (acc.soon) push('accept-soon', 'warn', 'treatment', t('The acceptance ends on {date}: treat the risk or ask for a renewal.', { date: t.date(risk.acceptance.until) }), { kind: 'accept' });
  if (['reduce', 'likelihood', 'impact', 'avoid'].includes(strategy) && !actions.length) push('no-actions', 'warn', 'treatment', t('Add the controls that will treat this risk.'), { kind: 'controls' });
  if (strategy === 'transfer' && !actions.some((a) => ['gov-insurance', 'tp-contract-clauses', 'gov-contracts-review'].includes(a.control))) push('transfer', 'tip', 'treatment', t('Sharing a risk usually means insurance or contract clauses: add them as actions.'), { kind: 'controls' });
  const noOwner = actions.filter((a) => a.status !== 'done' && (!a.owner_id || !a.due));
  if (noOwner.length) push('action-owner', 'warn', 'treatment', t.n(noOwner.length, '{n} action has no owner or due date.', '{n} actions have no owner or due date.'));
  const late = actions.filter((a) => a.status !== 'done' && a.due && a.due < now);
  if (late.length) push('action-late', 'alert', 'treatment', t.n(late.length, '{n} action is overdue.', '{n} actions are overdue.'));
  if (!option && !actions.length && ih && !above) {
    /* nothing more to say before a decision */
  } else if (option && !actions.length && !['accept', 'pursue'].includes(strategy) && !risk.treatment?.plan) push('plan', 'todo', 'treatment', t('Plan the treatment: proposed controls are ready to add.'), { kind: 'controls' });
  if (actions.length && actions.every((a) => a.status === 'done') && ['open', 'in treatment'].includes(risk.status)) push('all-done', 'tip', 'residual', t('All actions are done: confirm the residual risk and move the risk to monitoring.'));
  // Residual
  const rs = resultOf(risk, 'residual');
  if (option && !rs && !['accept', 'pursue'].includes(strategy)) push('residual', 'todo', 'residual', actions.length ? t('Rate the residual risk. An estimate from the planned actions can be a starting point.') : t('Rate the residual risk expected after treatment.'), actions.length && ih ? { kind: 'residual' } : null);
  if (rs && isAbove(method, rs)) push('residual-above', 'warn', 'residual', t('The residual risk is still above appetite: add controls, or have the acceptance approved.'), { kind: 'controls' });
  if (rs && ih && rank(method, rs) > rank(method, ih)) push('residual-higher', 'warn', 'residual', t('The residual risk is rated higher than the inherent risk: check the ratings.'));
  // Monitoring
  const cur = currentResult(risk);
  const days = cur?.band?.reviewDays ?? bandsOf(method).find((b) => b.id === cur?.band?.id)?.reviewDays;
  if (!risk.review_date && risk.status !== 'closed') push('review', 'todo', 'monitor', days ? t('Schedule the next review — every {n} days at this level.', { n: days }) : t('Schedule the next review.'), { kind: 'review', date: addDays(now, days ?? 90) });
  else if (risk.review_date && risk.review_date < now && risk.status !== 'closed') push('review-late', 'alert', 'monitor', t('The review is overdue.'), { kind: 'review', date: now });
  const kri = scenario?.kri ?? matches[0]?.scenario.kri;
  if (kri && risk.status !== 'closed') push('kri', 'tip', 'monitor', t('Indicator to watch: {kri}', { kri: t(kri) }));
  return out;
}

// ---------- insights on a register ----------
/**
 * What a register covers and lacks: risks per category against the sector's key categories, scenarios to
 * consider, and checks across risks. Used by the register overview and the report.
 */
export function registerInsights(risks, method, { domains = [], t = EN, now = today(), limit = 8 } = {}) {
  const doms = domains.length ? domains : ['general'];
  const focus = [...new Set(doms.flatMap((d) => domainById.get(d)?.focus ?? []))];
  const byCat = new Map(CATEGORIES.map((c) => [c.id, 0]));
  let uncategorized = 0;
  for (const r of risks) {
    if (r.meta?.category && byCat.has(r.meta.category)) byCat.set(r.meta.category, byCat.get(r.meta.category) + 1);
    else uncategorized++;
  }
  const coverage = CATEGORIES.map((c) => ({ category: c, count: byCat.get(c.id), focus: focus.includes(c.id) })).filter((x) => x.count || x.focus);
  const gaps = coverage.filter((x) => x.focus && !x.count).map((x) => x.category);
  const suggestions = rankScenarios({ domains: doms, categories: gaps.length ? gaps.map((g) => g.id) : focus, method, risks, t })
    .filter((x) => !x.existing)
    .slice(0, limit);
  const checks = [];
  const add = (id, level, text, list) => list.length && checks.push({ id, level, text, risks: list.map((r) => r.id) });
  const open = risks.filter((r) => r.status !== 'closed');
  add('above-untreated', 'alert', t('Above appetite with no treatment decision'), open.filter((r) => isAbove(method, resultOf(r, 'inherent')) && !r.treatment?.option));
  const acc = new Map(open.map((r) => [r.id, acceptanceOf(r, method, { strategy: strategyOfOption(r.treatment?.option), now })]));
  add('accepted-above', 'alert', t('Accepted above appetite without a valid approval'), open.filter((r) => acc.get(r.id).missing && acc.get(r.id).state !== 'requested'));
  add('accept-waiting', 'warn', t('Acceptance waiting for approval'), open.filter((r) => acc.get(r.id).state === 'requested'));
  add('accept-soon', 'warn', t('Acceptance ending within 30 days'), open.filter((r) => acc.get(r.id).soon));
  add('late-actions', 'alert', t('With overdue treatment actions'), open.filter((r) => (r.treatment?.actions ?? []).some((a) => !['done', 'cancelled'].includes(a.status) && a.due && a.due < now)));
  add('no-actions', 'warn', t('Treatment decided but no actions'), open.filter((r) => ['reduce', 'likelihood', 'impact', 'avoid'].includes(strategyOfOption(r.treatment?.option)) && !(r.treatment?.actions ?? []).some((a) => a.status !== 'cancelled') && !r.treatment?.plan));
  add('late-review', 'warn', t('Review overdue'), open.filter((r) => r.review_date && r.review_date < now));
  add('unrated', 'todo', t('Not assessed yet'), open.filter((r) => !resultOf(r, 'inherent')));
  add('no-owner', 'todo', t('Without an owner'), open.filter((r) => !r.owner_id && !r.owner));
  add('no-residual', 'todo', t('Treated but residual risk not rated'), open.filter((r) => r.treatment?.option && !['accept', 'pursue'].includes(strategyOfOption(r.treatment.option)) && !resultOf(r, 'residual')));
  add('stale', 'tip', t('Not updated for six months'), open.filter((r) => r.updated_at && r.updated_at.slice(0, 10) < addDays(now, -182)));
  const dups = [];
  for (let i = 0; i < risks.length; i++) for (let j = i + 1; j < risks.length; j++) if (similar(risks[i].title, risks[j].title)) dups.push(risks[i], risks[j]);
  add('duplicates', 'tip', t('Possible duplicates'), [...new Set(dups)]);
  // Health: share of open risks that are owned, assessed, decided when needed, planned and reviewed on time.
  const healthy = (r) =>
    (r.owner_id || r.owner) &&
    resultOf(r, 'inherent') &&
    (!isAbove(method, resultOf(r, 'inherent')) || r.treatment?.option) &&
    !(r.treatment?.actions ?? []).some((a) => !['done', 'cancelled'].includes(a.status) && a.due && a.due < now) &&
    !(r.review_date && r.review_date < now);
  const health = open.length ? Math.round((100 * open.filter(healthy).length) / open.length) : null;
  const actions = open.flatMap((r) => (r.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled').map((a) => ({ ...a, risk: r })));
  return {
    focus,
    coverage,
    gaps,
    uncategorized,
    suggestions,
    checks,
    health,
    actions: {
      total: actions.length,
      done: actions.filter((a) => a.status === 'done').length,
      late: actions.filter((a) => a.status !== 'done' && a.due && a.due < now).length,
      list: actions,
    },
  };
}
