// Asset – Vulnerability – Threat – Consequence analysis of one risk ("the analysis map").
//
// buildGraph() lists every possibility the knowledge base knows for a risk, in four stages linked to each
// other: the assets it affects, their weaknesses and known vulnerabilities, the threats that exploit them and
// the consequences that follow. People select what applies to them. From the selection, suggestRatings()
// proposes the assessment with its reasons, rankControls() and compareOptions() plan the treatment, and
// applyAnalysis() writes the result into the risk.
//
// Node keys are stable, so a selection can be stored, shared between people and compared between risks:
//   as:<asset id>  ty:<asset type>                stage 'asset'
//   wk:<catalog id>  vu:<CVE>  sv:<scenario id>   stage 'weakness'
//   th:<threat id>  ev:<scenario id>              stage 'threat'
//   co:<consequence id>                           stage 'consequence'
//   own:<stage>:<id>                              added by hand
//
// Shared by the server and the browser; texts are translated with t().
import { makeT, N_ } from '../i18n.js';
import { sortedLevels, assess, unratedAreas } from '../engine.js';
import { bandsOf } from '../stats.js';
import { THREATS, DEFAULT_ASSET_CONFIG, mapValue } from '../assets.js';
import { weaknessesFor } from '../vulns.js';
import { SCENARIOS, scenarioById, controlById, categoryById, matchScenarios, strategyOfOption, actionStrategy, actionFor, estimateResidual, suggestControls } from './index.js';
import { WEAKNESSES, PLATFORMS, weaknessById } from './weaknesses.js';
import { CONSEQUENCES, IMPACT_AREAS } from './consequences.js';

export { CONSEQUENCES, IMPACT_AREAS };
const EN = makeT('en');
export const STAGES = ['asset', 'weakness', 'threat', 'consequence'];
export const STAGE_LABEL = { asset: N_('Assets'), weakness: N_('Vulnerabilities'), threat: N_('Threats'), consequence: N_('Consequences') };
export const STAGE_QUESTION = { asset: N_('What is at stake?'), weakness: N_('Why could it happen?'), threat: N_('What could happen?'), consequence: N_('What would it lead to?') };

const threatById = new Map(THREATS.map((x) => [x.id, x]));
const consequenceById = new Map(CONSEQUENCES.map((x) => [x.id, x]));
const SEV = { critical: 4, high: 3, medium: 2, low: 1 };
// Categories where the threats are the security threats; elsewhere they are events from the scenario library.
const SECURITY = new Set(['cyber', 'privacy', 'technology', 'third-party', 'continuity', 'physical', 'ai']);

/** Controls that act on a security threat: those the library scenarios with this threat use most. */
const threatControls = (() => {
  const by = new Map();
  for (const s of SCENARIOS) {
    if (!s.threat) continue;
    const m = by.get(s.threat) ?? by.set(s.threat, new Map()).get(s.threat);
    s.controls.forEach((id, i) => m.set(id, (m.get(id) ?? 0) + 1 - i * 0.1));
  }
  return new Map([...by].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => id)]));
})();

const STAGE_OF = { as: 'asset', ty: 'asset', wk: 'weakness', vu: 'weakness', sv: 'weakness', th: 'threat', ev: 'threat', co: 'consequence' };
export function stageOf(key) {
  const p = String(key).split(':');
  return p[0] === 'own' ? p[1] : STAGE_OF[p[0]] ?? null;
}
const KEY_RE = /^(as|ty|wk|vu|sv|th|ev|co):[\w.:+-]{1,80}$|^own:(asset|weakness|threat|consequence):[a-z0-9]{4,16}$/;
export const validKey = (k) => typeof k === 'string' && KEY_RE.test(k);

/** The stored analysis, with every part present. */
export const normalizeAnalysis = (a) => ({ nodes: {}, votes: {}, ...(a && typeof a === 'object' ? a : {}) });
export const selectedKeys = (a) => Object.entries(normalizeAnalysis(a).nodes).filter(([, n]) => n.on).map(([k]) => k);

/** The name of a node outside the graph, for lists, reports and links between risks. */
export function keyLabel(key, analysis = null, t = EN, assets = null) {
  const own = analysis?.nodes?.[key]?.label;
  if (own) return own;
  const kind = key.split(':')[0];
  const id = key.slice(kind.length + 1);
  switch (kind) {
    case 'as': {
      const a = (assets ?? []).find((x) => x.id === id);
      return a ? `${a.ref} ${a.name}` : '';
    }
    case 'ty':
      return t(DEFAULT_ASSET_CONFIG.types.find((x) => x.id === id)?.label ?? id);
    case 'wk':
      return t(weaknessById.get(id)?.title ?? id);
    case 'vu':
      return id;
    case 'sv':
      return t(scenarioById.get(id)?.vulnerability ?? id);
    case 'th':
      return t(threatById.get(id)?.label ?? id);
    case 'ev':
      return t(scenarioById.get(id)?.title ?? id);
    case 'co':
      return t(consequenceById.get(id)?.label ?? id);
    case 'ct':
      return t(controlById.get(id)?.name ?? id);
    default:
      return '';
  }
}

const fromCatalog = (w) => (w ? { sev: w.severity, severity: w.severity, threats: w.threats, controls: w.controls, criteria: w.criteria ?? [], dims: w.dims, area: w.area, cats: w.cats } : {});

/**
 * Every possibility for a risk, as a layered graph.
 * @param ctx {
 *   risk, t,
 *   assets: assets of the register [{ id, ref, name, type, status, effective_criticality, linked }],
 *   weak: what /api/risks/:id/weaknesses returns (vulnerabilities and catalog weaknesses per linked asset),
 *   analysis: the stored selection (own items and earlier selections always stay visible),
 *   domains }
 * @returns {{ nodes, edges: [from, to][], suggested: string[], category }}
 *   node: { key, stage, label, note, score 0..1, sev?, tags, on, by, votes, remark, decided, … }
 */
export function buildGraph({ risk = {}, t = EN, assets = [], weak = null, analysis = null, domains = [] } = {}) {
  const an = normalizeAnalysis(analysis);
  const isOn = (k) => Boolean(an.nodes[k]?.on);
  const nodes = new Map();
  const edges = new Set();
  const add = (key, n) => {
    const cur = nodes.get(key);
    if (cur) {
      cur.score = Math.max(cur.score, n.score ?? 0);
      for (const tag of n.tags ?? []) if (!cur.tags.includes(tag)) cur.tags.push(tag);
      return cur;
    }
    const node = { key, stage: stageOf(key), score: 0, note: '', criteria: [], controls: [], threats: [], ...n, tags: [...(n.tags ?? [])] };
    nodes.set(key, node);
    return node;
  };
  const link = (a, b) => nodes.has(a) && nodes.has(b) && edges.add(`${a}|${b}`);

  const own = scenarioById.get(risk.meta?.scenario) ?? null;
  const text = `${risk.title ?? ''} ${Object.values(risk.data ?? {}).join(' ')}`.trim();
  const matches = text ? matchScenarios(text, { t, limit: 4, min: 0.2 }).map((m) => m.scenario) : [];
  const likely = [...new Set([own, ...matches].filter(Boolean))];
  const cat = risk.meta?.category || own?.cat || matches[0]?.cat || null;
  const likelyThreats = new Set(likely.map((s) => s.threat).filter(Boolean));

  // ----- assets -----
  const hasLinked = assets.some((a) => a.linked);
  const wantedTypes = new Set((own ?? likely[0])?.types ?? []);
  const typesInPlay = new Set();
  for (const a of assets) {
    if (a.status === 'retired' && !a.linked) continue;
    const key = `as:${a.id}`;
    const usual = wantedTypes.has(a.type);
    add(key, { label: `${a.ref} ${a.name}`, type: a.type, criticality: a.effective_criticality ?? 0, score: a.linked ? 1 : usual ? 0.6 : 0.2, tags: a.linked ? ['linked'] : usual ? ['usual'] : [] });
    if ((a.linked || isOn(key)) && a.type) typesInPlay.add(a.type);
  }
  // Without linked assets: the kinds of assets the risk usually affects.
  for (const ty of DEFAULT_ASSET_CONFIG.types) {
    const key = `ty:${ty.id}`;
    if (hasLinked && !isOn(key)) continue;
    const usual = wantedTypes.has(ty.id);
    add(key, { label: t(ty.label), type: ty.id, score: usual ? 0.7 : 0.15, tags: usual ? ['usual'] : [] });
    if (isOn(key)) typesInPlay.add(ty.id);
  }
  if (!typesInPlay.size) for (const ty of wantedTypes) typesInPlay.add(ty);

  // ----- weaknesses and known vulnerabilities -----
  const decided = new Map();
  const weakScore = (w, specific) => 0.15 + 0.1 * (SEV[w.severity] ?? 1) + (w.threats.some((x) => likelyThreats.has(x)) ? 0.3 : 0) + (specific ? 0.1 : 0);
  const weakNode = (w, score) => add(`wk:${w.id}`, { ...fromCatalog(w), label: t(w.title), note: t(w.description), score });
  for (const g of weak?.assets ?? []) {
    for (const it of g.vulns) {
      const key = `vu:${it.id}`;
      add(key, {
        label: it.title ? `${it.id} · ${it.title}` : it.id,
        note: it.description,
        sev: it.severity || 'medium',
        kev: it.kev,
        threats: it.ransomware ? ['exploited-vulnerability', 'malware'] : ['exploited-vulnerability'],
        criteria: ['confidentiality', 'integrity', 'availability'],
        controls: ['sec-patch', 'sec-testing', 'sec-segmentation'],
        fix: it.fix,
        due: it.due,
        score: it.status === 'confirmed' ? 1 : it.kev ? 0.95 : 0.35 + 0.1 * (SEV[it.severity] ?? 1),
        tags: [...(it.kev ? ['exploited'] : []), ...(it.status === 'new' ? ['new'] : [])],
      });
      if (it.status) decided.set(key, it.status);
    }
    for (const it of g.weaknesses) {
      const w = weaknessById.get(it.id);
      if (!w) continue;
      weakNode(w, it.status === 'confirmed' ? 1 : weakScore(w, it.reason !== 'type'));
      if (it.status) decided.set(`wk:${w.id}`, it.status);
    }
  }
  // Assets selected but not linked yet, and kinds of assets: the usual weaknesses of their type and platform.
  const known = new Set((weak?.assets ?? []).map((g) => `as:${g.asset.id}`));
  const extra = [
    ...assets.filter((a) => isOn(`as:${a.id}`) && !known.has(`as:${a.id}`)).map((a) => [`as:${a.id}`, a]),
    ...[...typesInPlay].filter((ty) => nodes.has(`ty:${ty}`)).map((ty) => [`ty:${ty}`, { type: ty }]),
  ];
  const applies = [];
  for (const [key, asset] of extra) {
    for (const { weakness: w, reason } of weaknessesFor(asset, { weaknesses: WEAKNESSES, platforms: PLATFORMS })) {
      weakNode(w, weakScore(w, reason !== 'type'));
      applies.push([key, `wk:${w.id}`]);
    }
  }
  // Events and causes from the scenario library: the main material of risks that are not about IT.
  const peers = cat && !SECURITY.has(cat) ? SCENARIOS.filter((s) => s.cat === cat && (!s.domains?.length || s.domains.some((d) => domains.includes(d)))) : [];
  const events = [...new Set([...likely, ...peers])].slice(0, 24);
  for (const s of events) {
    const score = s === own ? 1 : matches.includes(s) ? 0.55 : 0.3;
    add(`ev:${s.id}`, { label: t(s.title), note: t(s.description), criteria: s.criteria ?? [], cat: s.cat, controls: s.controls, score, likelihood: s.likelihood, tags: s === own ? ['source'] : [] });
    if (s.vulnerability) add(`sv:${s.id}`, { label: t(s.vulnerability), note: s.cause ? t(s.cause) : '', sev: s.likelihood >= 4 ? 'high' : 'medium', threats: s.threat ? [s.threat] : [], criteria: s.criteria ?? [], controls: s.controls.slice(0, 4), score: score * 0.95 });
  }

  // ----- threats -----
  const fromWeak = new Map();
  for (const n of nodes.values()) if (n.stage === 'weakness') for (const th of n.threats) fromWeak.set(th, Math.max(fromWeak.get(th) ?? 0, n.score));
  for (const th of THREATS) {
    if (!th.types.some((x) => typesInPlay.has(x)) && !fromWeak.has(th.id) && !likelyThreats.has(th.id)) continue;
    add(`th:${th.id}`, { label: t(th.label), criteria: th.criteria, controls: threatControls.get(th.id) ?? [], score: likelyThreats.has(th.id) ? (own?.threat === th.id || !own ? 0.9 : 0.6) : 0.15 + 0.4 * (fromWeak.get(th.id) ?? 0) });
  }

  // ----- consequences -----
  const inPlay = new Set([...nodes.values()].filter((n) => n.stage === 'threat').flatMap((n) => n.criteria));
  const harmed = new Set((own ? [own] : likely).flatMap((s) => s.criteria ?? []));
  for (const k of CONSEQUENCES) {
    const at = k.cats.indexOf(cat);
    if (at < 0 && !k.criteria.some((x) => inPlay.has(x))) continue;
    const rank = at >= 0 ? 0.85 - 0.5 * (at / k.cats.length) : 0.15;
    add(`co:${k.id}`, { ...fromCatalog(k), label: t(k.label), note: t(k.description), score: rank + (k.criteria.some((x) => harmed.has(x)) ? 0.15 : 0) });
  }

  // ----- items people added, and earlier selections the rules no longer list -----
  for (const [key, n] of Object.entries(an.nodes)) {
    if (key.startsWith('own:')) add(key, { label: n.label, own: true, score: 1, sev: 'medium', severity: 3, dims: [], tags: ['own'] });
    else if (n.on && !nodes.has(key)) {
      const label = keyLabel(key, an, t, assets);
      const id = key.slice(3);
      if (label) add(key, { ...fromCatalog(weaknessById.get(id) ?? consequenceById.get(id)), label, criteria: threatById.get(id)?.criteria ?? weaknessById.get(id)?.criteria ?? [], score: 0.5 });
    }
  }

  // ----- links -----
  for (const g of weak?.assets ?? []) for (const k of [...g.vulns.map((v) => `vu:${v.id}`), ...g.weaknesses.map((w) => `wk:${w.id}`)]) link(`as:${g.asset.id}`, k);
  for (const [a, b] of applies) link(a, b);
  const all = [...nodes.values()];
  const assetNodes = all.filter((n) => n.stage === 'asset' && (n.score >= 0.6 || isOn(n.key)));
  const ends = all.filter((n) => n.stage === 'consequence');
  const meet = (a, b) => a.some((x) => b.includes(x));
  for (const n of all) {
    if (n.stage === 'weakness') for (const th of n.threats) link(n.key, `th:${th}`);
    if (n.key.startsWith('sv:')) {
      const s = scenarioById.get(n.key.slice(3));
      for (const a of assetNodes) if (!s.types?.length || s.types.includes(a.type)) link(a.key, n.key);
      link(n.key, `ev:${s.id}`);
    }
    if (n.key.startsWith('ev:')) for (const k of ends) if (k.cats?.includes(n.cat) && (!k.criteria.length || !n.criteria.length || meet(k.criteria, n.criteria))) link(n.key, k.key);
    if (n.key.startsWith('th:')) for (const k of ends) if (meet(k.criteria, n.criteria)) link(n.key, k.key);
  }

  for (const n of all) {
    const s = an.nodes[n.key];
    n.on = Boolean(s?.on);
    n.by = s?.by ?? null;
    n.remark = s?.remark ?? '';
    n.votes = Object.keys(an.votes[n.key] ?? {});
    n.decided = decided.get(n.key) ?? '';
    n.score = Math.max(0, Math.min(1, n.score));
  }
  all.sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) || b.score - a.score || a.label.localeCompare(b.label));
  return { nodes: all, edges: [...edges].map((e) => e.split('|')), suggested: suggestPath(all), category: cat };
}

/** The most likely items of each stage: a starting point to confirm, not a conclusion. */
function suggestPath(list) {
  const top = (stage, n, min) => list.filter((x) => x.stage === stage && x.score >= min && !['dismissed', 'fixed'].includes(x.decided)).slice(0, n).map((x) => x.key);
  return [...top('asset', 5, 0.6), ...top('weakness', 5, 0.5), ...top('threat', 3, 0.6), ...top('consequence', 4, 0.6)];
}

/**
 * What to highlight around a node: its direct links, and from there the selected items that lead to it or
 * follow from it (walking only through selected items keeps the picture readable).
 */
export function connected(graph, key) {
  const on = new Set(graph.nodes.filter((n) => n.on).map((n) => n.key));
  const out = new Set([key]);
  const walk = (from, dir) => {
    for (const [a, b] of graph.edges) {
      const [x, y] = dir > 0 ? [a, b] : [b, a];
      if (x !== from || out.has(y) || (from !== key && !on.has(y))) continue;
      out.add(y);
      if (on.has(y)) walk(y, dir);
    }
  };
  walk(key, 1);
  walk(key, -1);
  return out;
}

/** What is still open in a selection: empty stages, and chosen items that nothing chosen leads to. */
export function gaps(graph) {
  const on = new Set(graph.nodes.filter((n) => n.on).map((n) => n.key));
  const empty = STAGES.filter((s) => !graph.nodes.some((n) => n.on && n.stage === s));
  const reached = new Set(graph.edges.filter(([a]) => on.has(a)).map(([, b]) => b));
  const loose = graph.nodes.filter((n) => n.on && !n.own && n.stage !== 'asset' && !reached.has(n.key)).map((n) => n.key);
  const next = new Map();
  for (const [a, b] of graph.edges) if (on.has(a) && on.has(b)) (next.get(a) ?? next.set(a, []).get(a)).push(b);
  const memo = new Map();
  const count = (k) => {
    if (stageOf(k) === 'consequence') return 1;
    if (!memo.has(k)) memo.set(k, (next.get(k) ?? []).reduce((s, x) => s + count(x), 0));
    return memo.get(k);
  };
  return { empty, loose, paths: [...on].filter((k) => stageOf(k) === 'asset').reduce((s, k) => s + count(k), 0) };
}

// ---------- assessment ----------
/**
 * Ratings proposed from the selection, on a 1–5 basis mapped to the methodology's scales, with the reasons.
 * Only ordinal likelihood and impact factors are proposed; ranges and other factors stay to the person.
 */
export function suggestRatings(graph, method, { t = EN, criticalityScale = 4 } = {}) {
  const of = (s) => graph.nodes.filter((n) => n.on && n.stage === s);
  const weak = of('weakness');
  const threats = of('threat');
  const cons = of('consequence');
  const why = { likelihood: [], impact: [] };
  let L = null;
  // Methodologies that rate vulnerability apart (threat × vulnerability × impact): the weaknesses go there.
  const apart = method.components.factors.some((f) => f.role === 'vulnerability' && f.scale?.type === 'ordinal');
  const V = apart && weak.length ? (weak.some((w) => w.kev) ? 5 : Math.min(5, 1 + Math.max(...weak.map((w) => SEV[w.sev] ?? 1)))) : null;
  if (weak.length || threats.length) {
    const typical = threats.map((x) => x.likelihood).filter(Boolean);
    L = typical.length ? Math.max(...typical) : 2;
    if (typical.length) why.likelihood.push(t('Typical likelihood of the selected event: {n} of 5', { n: L }));
    const worst = Math.max(0, ...weak.map((w) => SEV[w.sev] ?? 1));
    if (!apart) L = Math.max(L, [1, 2, 3, 3, 4][worst]);
    const serious = weak.filter((w) => SEV[w.sev] >= 3).length;
    if (serious) why.likelihood.push(t.n(serious, '{n} serious vulnerability selected', '{n} serious vulnerabilities selected'));
    const kev = weak.filter((w) => w.kev).length;
    if (kev) {
      if (!apart || L < 4) L = apart ? 4 : 5;
      why.likelihood.push(t.n(kev, '{n} vulnerability already exploited by attackers', '{n} vulnerabilities already exploited by attackers'));
    } else if (weak.length >= 4 && L < 5 && !apart) {
      L += 1;
      why.likelihood.push(t('{n} weaknesses add up', { n: weak.length }));
    }
    if (!weak.length) why.likelihood.push(t('No vulnerability selected yet: this is only the typical value'));
  }
  let I = null;
  const dimScore = new Map();
  if (cons.length) {
    const crit = Math.max(0, ...of('asset').map((a) => a.criticality ?? 0));
    const crit5 = crit ? Math.round(1 + (4 * (crit - 1)) / Math.max(1, criticalityScale - 1)) : 0;
    const adjust = (sev) => (crit5 ? Math.max(1, Math.min(5, Math.round((2 * sev + crit5) / 3))) : sev);
    for (const x of cons) {
      const v = adjust(x.severity ?? 3);
      I = Math.max(I ?? 0, v);
      for (const d of x.dims ?? []) dimScore.set(d, Math.max(dimScore.get(d) ?? 0, v));
    }
    const worst = [...cons].sort((a, b) => (b.severity ?? 0) - (a.severity ?? 0))[0];
    why.impact.push(t('Most severe consequence: {label}', { label: worst.label }));
    if (crit5) why.impact.push(crit5 >= 4 ? t('The assets concerned are critical') : t('Adjusted to the value of the assets'));
  }
  const ratings = {};
  for (const f of method.components.factors) {
    if (f.scale?.type === 'range' || !f.scale?.levels?.length) continue;
    if ((f.role === 'likelihood' || f.role === 'occurrence') && L) ratings[f.id] = mapValue(L, 5, f);
    if (f.role === 'vulnerability' && V) ratings[f.id] = mapValue(V, 5, f);
    if (f.role === 'impact' && I) {
      if (!f.dimensions?.length) ratings[f.id] = mapValue(I, 5, f);
      else {
        const hit = f.dimensions.filter((d) => dimScore.has(d.id));
        ratings[f.id] = Object.fromEntries(hit.length ? hit.map((d) => [d.id, mapValue(dimScore.get(d.id), 5, f)]) : [[(f.dimensions.find((d) => d.id === 'other') ?? f.dimensions[0]).id, mapValue(I, 5, f)]]);
        for (const d of unratedAreas(f, ratings[f.id])) ratings[f.id][d.id] = sortedLevels(f.scale)[0].value;
      }
    }
  }
  return { likelihood: L, impact: I, ratings, reasons: why };
}

// ---------- treatment ----------
/**
 * Controls for the selection, ranked by how much of it they cover.
 * @param ctx { risk, method, t, domains, shared: Map(control id -> [refs of risks already using it]) }
 * @returns {{ controls: { control, covers, score, strategy, reasons, planned }[], items: string[] }}
 */
export function rankControls(graph, { risk = {}, method, t = EN, domains = [], shared = new Map() } = {}) {
  const items = graph.nodes.filter((n) => n.on && n.stage !== 'asset' && n.controls.some((id) => controlById.has(id)));
  const weight = { weakness: 1.2, threat: 1, consequence: 0.8 };
  const planned = new Set((risk.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled').map((a) => a.control).filter(Boolean));
  const by = new Map();
  const get = (id) => by.get(id) ?? by.set(id, { control: controlById.get(id), covers: [], score: 0, reasons: [] }).get(id);
  for (const n of items) {
    n.controls.forEach((id, i) => {
      if (!controlById.has(id)) return;
      const x = get(id);
      x.covers.push(n.key);
      x.score += weight[n.stage] * (1 - i * 0.12) * (n.stage === 'weakness' ? 0.6 + 0.2 * (SEV[n.sev] ?? 2) : 1);
    });
  }
  for (const s of suggestControls({ ...risk, treatment: { option: risk.treatment?.option } }, method, { domains, t, limit: 14 })) {
    const x = get(s.control.id);
    x.score += Math.min(2, s.score * 0.3);
    if (s.reasons[0]) x.reasons.push(s.reasons[0]);
  }
  for (const id of planned) if (controlById.has(id)) get(id);
  for (const x of by.values()) {
    x.planned = planned.has(x.control.id);
    x.strategy = actionStrategy(x.control, risk.treatment?.option);
    x.score -= 0.25 * (x.control.effort - 1);
    if (x.control.domains?.length && !x.control.domains.some((d) => domains.includes(d))) x.score -= 1.5;
    const used = shared.get(x.control.id);
    if (used?.length) {
      x.score += 0.4;
      x.reasons.unshift(t('Already planned for {refs}', { refs: used.slice(0, 3).join(', ') }));
    }
  }
  return { controls: [...by.values()].sort((a, b) => Number(b.planned) - Number(a.planned) || b.score - a.score), items: items.map((n) => n.key) };
}

/**
 * Ready-made selections: `quick` (quick wins only), `balanced` (few controls that together cover the
 * selection) and `strong` (every item covered twice where possible). Planned controls always count.
 */
export function controlPackages({ controls, items }) {
  const choose = (pool, times, max, cost) => {
    const need = new Map(items.map((k) => [k, times]));
    const take = (x) => x.covers.forEach((k) => need.set(k, (need.get(k) ?? 0) - 1));
    const chosen = controls.filter((x) => x.planned);
    chosen.forEach(take);
    const left = pool.filter((x) => !x.planned);
    while (chosen.length < max) {
      let best = null;
      let top = 0;
      for (const x of left) {
        const gain = x.covers.filter((k) => need.get(k) > 0).length;
        const v = gain ? (gain + Math.max(0, x.score) * 0.15) / cost(x) : 0;
        if (v > top) [best, top] = [x, v];
      }
      if (!best) break;
      chosen.push(best);
      left.splice(left.indexOf(best), 1);
      take(best);
    }
    // Nothing selected in the analysis yet: the best ranked ones.
    if (!items.length) for (const x of left) if (chosen.length < Math.min(max, 5) && !chosen.includes(x)) chosen.push(x);
    return chosen.map((x) => x.control.id);
  };
  return {
    quick: choose(controls.filter((x) => x.control.effort === 1), 1, 5, () => 1),
    balanced: choose(controls, 1, 8, (x) => 0.7 + 0.3 * x.control.effort),
    strong: choose(controls, 2, 14, () => 1),
  };
}

/** How many of the selected items at least one chosen control acts on, and which are left. */
export function coverage(ranked, chosen) {
  const set = new Set(chosen);
  const covered = new Set(ranked.controls.filter((x) => set.has(x.control.id)).flatMap((x) => x.covers));
  const missing = ranked.items.filter((k) => !covered.has(k));
  return { total: ranked.items.length, covered: ranked.items.length - missing.length, missing };
}

/** Whether a control serves a treatment option. */
export function serves(control, option) {
  const s = strategyOfOption(option);
  if (!s) return true;
  if (s === 'accept' || s === 'pursue') return false;
  return s === 'reduce' ? control.strategy.some((x) => x === 'likelihood' || x === 'impact') : control.strategy.includes(s);
}

/**
 * The methodology's treatment options side by side: what each would change, the controls that suit it, the
 * residual risk estimated with them, and the one that fits this risk best.
 */
export function compareOptions({ method, ranked, inherent = {}, t = EN, seed = 'compare' } = {}) {
  const bands = bandsOf(method);
  const rank = (res) => bands.findIndex((b) => b.id === res?.band?.id);
  const appetite = bands.findIndex((b) => b.id === method.components.levels?.appetite);
  const has = Object.keys(inherent).length > 0;
  const first = has ? assess(method, inherent, { seed }) : null;
  const before = first?.complete ? first : null;
  const within = before && appetite >= 0 ? rank(before) <= appetite : null;
  const options = method.components.treatment.options.map((option) => {
    const s = strategyOfOption(option.id);
    const controls = ranked.controls.filter((x) => serves(x.control, option.id)).slice(0, s === 'reduce' ? 6 : 4).map((x) => x.control.id);
    let residual = null;
    if (before) residual = assess(method, s === 'avoid' ? lowest(method, inherent) : estimateResidual(method, inherent, controls.map((id) => actionFor(controlById.get(id), option.id, t))), { seed });
    const ok = residual?.complete && appetite >= 0 ? rank(residual) <= appetite : null;
    const effort = controls.length ? Math.round(controls.reduce((n, id) => n + controlById.get(id).effort, 0) / controls.length) : s === 'avoid' ? 3 : 0;
    let score = { reduce: 3, likelihood: 2.4, impact: 2.2, transfer: 1.6, avoid: 0.8, accept: 0, pursue: -1 }[s] ?? 0;
    if (within && s === 'accept') score += 5;
    if (within === false && ok && s !== 'accept') score += 1.5;
    if (s === 'avoid' && before && rank(before) === bands.length - 1) score += 0.8;
    if (!['accept', 'pursue', 'avoid'].includes(s) && !controls.length) score -= 3;
    const effect = {
      reduce: t('Lowers both likelihood and impact'),
      likelihood: t('Makes the event less likely'),
      impact: t('Limits the damage if it happens'),
      transfer: t('Shares the cost with an insurer or a partner; responsibility stays with you'),
      avoid: t('Removes the risk by stopping or redesigning the activity'),
      accept: within ? t('Within your risk appetite: keep it under review') : within === false ? t('Above your risk appetite: needs a documented justification') : t('Keeps the risk as it is, under review'),
      pursue: t('Takes the risk on purpose, for the opportunity'),
    }[s];
    return { option, strategy: s, controls, residual: residual?.complete ? residual : null, within: ok, effort, effect, score };
  });
  const best = [...options].sort((a, b) => b.score - a.score)[0];
  return { before, options: options.map((x) => ({ ...x, recommended: x === best })) };
}
function lowest(method, inputs) {
  const out = {};
  for (const f of method.components.factors) {
    const v = inputs?.[f.id];
    if (v === undefined || v === null) continue;
    if (f.scale?.type === 'range') out[f.id] = { min: 0, likely: 0, max: 0 };
    else if (['likelihood', 'occurrence', 'vulnerability'].includes(f.role)) out[f.id] = sortedLevels(f.scale)[0].value;
    else if (f.role === 'impact') {
      const low = sortedLevels(f.scale)[0].value;
      out[f.id] = typeof v === 'object' ? Object.fromEntries(Object.keys(v).map((k) => [k, low])) : low;
    } else out[f.id] = v;
  }
  return out;
}

// ---------- writing the result into the risk ----------
// Text fields of the methodologies that record each stage.
const FIELD_STAGE = {
  asset: 'asset', affected_assets: 'asset', supporting_assets: 'asset', critical_asset: 'asset',
  vulnerability: 'weakness', baseline_gaps: 'weakness', cause: 'weakness', drivers: 'weakness',
  attack_path: 'threat',
  threat: 'threat', threats: 'threat', threat_event: 'threat', event: 'threat', operational_scenario: 'threat',
  consequence: 'consequence', consequences: 'consequence', effect: 'consequence', feared_event: 'consequence', loss_forms: 'consequence',
};

/**
 * The methodology's text fields updated with the selection: lines this map added before are replaced, what
 * people wrote is kept. Returns { data, lines }; `lines` are stored in the analysis for the next time.
 */
export function analysisFields(graph, method, data = {}, previous = {}) {
  const out = { ...data };
  const lines = {};
  for (const f of method.components.fields) {
    const stage = FIELD_STAGE[f.id];
    if (!stage || f.type === 'select') continue;
    // A list with one item per line in text areas, separated by semicolons in one-line fields.
    const [sep, mark] = f.type === 'textarea' ? ['\n', '• '] : ['; ', ''];
    const old = new Set(previous?.[f.id] ?? []);
    const kept = String(out[f.id] ?? '').split(sep).filter((l) => !old.has(l));
    while (kept.length && !kept.at(-1).trim()) kept.pop();
    const fresh = graph.nodes.filter((n) => n.on && n.stage === stage && !kept.some((k) => k.includes(n.label))).map((n) => mark + n.label);
    if (fresh.length || old.size) out[f.id] = [...kept, ...fresh].join(sep);
    if (fresh.length) lines[f.id] = fresh;
  }
  return { data: out, lines };
}

/** The phase of the methodology where treatment is planned, if it can be recognized. */
export function treatmentPhase(method) {
  return method.components.process.phases.find((p) => /treat|reduction|w5|mitigate|respond|optimize|decide|^preventive|p3_strategy|^act$|^accept$|^validation$|^manage$/.test(p.id))?.id ?? null;
}

/**
 * Apply the choices made in the studio to a risk draft.
 * @param choices { ratings, treat, controls: string[], option, owner_id, due, residual }
 */
export function applyAnalysis(risk, graph, method, choices, { t = EN, previous = {}, now = new Date().toISOString().slice(0, 10) } = {}) {
  const { data, lines } = analysisFields(graph, method, risk.data ?? {}, previous);
  const next = { ...risk, data, inherent: { ...(risk.inherent ?? {}), ...(choices.ratings ?? {}) } };
  const assets = graph.nodes.filter((n) => n.on && n.key.startsWith('as:')).map((n) => n.key.slice(3));
  if (assets.length) next.asset_ids = assets;
  if (!next.meta?.category && categoryById.has(graph.category)) next.meta = { ...(risk.meta ?? {}), category: graph.category };
  if (choices.treat) {
    const tr = risk.treatment ?? {};
    const option = choices.option || tr.option || '';
    const strategy = strategyOfOption(option);
    const actions = [...(tr.actions ?? [])];
    const base = { owner_id: choices.owner_id || null, due: choices.due || '' };
    if (strategy !== 'accept' && strategy !== 'pursue') {
      for (const id of choices.controls ?? []) if (controlById.has(id) && !actions.some((a) => a.control === id && a.status !== 'cancelled')) actions.push(actionFor(controlById.get(id), option, t, base));
      for (const n of graph.nodes) {
        if (!n.on || !n.key.startsWith('vu:')) continue;
        const id = n.key.slice(3);
        if (!actions.some((a) => a.title.includes(id))) actions.push({ ...actionFor(controlById.get('sec-patch'), option, t, base), control: '', title: t('Fix {id}', { id }), type: 'corrective', strategy: 'likelihood', due: n.due >= now ? n.due : base.due, note: n.fix ?? '' });
      }
    }
    next.treatment = { ...tr, option, actions, owner_id: tr.owner_id || base.owner_id, due: tr.due || base.due };
    if (choices.residual) next.residual = strategy === 'avoid' ? lowest(method, next.inherent) : estimateResidual(method, next.inherent, actions);
    const at = (id) => method.components.process.phases.findIndex((p) => p.id === id);
    const phase = treatmentPhase(method);
    if (phase && at(phase) > at(risk.stage)) next.stage = phase;
    if (!risk.status || risk.status === 'open') next.status = strategy === 'accept' ? 'accepted' : 'in treatment';
  }
  return { risk: next, lines };
}

// ---------- links between risks ----------
function linkKeys(r) {
  const keys = new Set(selectedKeys(r.analysis).filter((k) => !k.startsWith('own:') && !k.startsWith('ty:')));
  for (const id of r.asset_ids ?? []) keys.add(`as:${id}`);
  for (const th of threatsOf(r)) keys.add(`th:${th}`);
  for (const a of r.treatment?.actions ?? []) if (a.control && a.status !== 'cancelled') keys.add(`ct:${a.control}`);
  return keys;
}
const LINK_WEIGHT = { as: 3, vu: 3, wk: 2, sv: 2, ev: 2, th: 1, ct: 1, co: 0.4 };

/** Other open risks connected to this one by assets, vulnerabilities, threats, consequences or controls. */
export function relatedRisks(risk, risks, { limit = 8 } = {}) {
  const mine = linkKeys(risk);
  if (!mine.size) return [];
  return risks
    .filter((r) => r.id !== risk.id && r.status !== 'closed')
    .map((r) => {
      const shared = [...linkKeys(r)].filter((k) => mine.has(k)).sort((a, b) => LINK_WEIGHT[b.split(':')[0]] - LINK_WEIGHT[a.split(':')[0]]);
      return { risk: r, shared, score: shared.reduce((s, k) => s + LINK_WEIGHT[k.split(':')[0]], 0) };
    })
    .filter((x) => x.score >= 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Control id -> references of the open risks (other than `exceptId`) where it is planned. */
export function sharedControls(risks, exceptId = null) {
  const out = new Map();
  for (const r of risks) {
    if (r.id === exceptId || r.status === 'closed') continue;
    for (const a of r.treatment?.actions ?? []) if (a.control && a.status !== 'cancelled') (out.get(a.control) ?? out.set(a.control, []).get(a.control)).push(r.ref);
  }
  return out;
}

/** Threats of a risk: those selected in its analysis, else the one of its library scenario. */
export function threatsOf(r) {
  const picked = selectedKeys(r.analysis).filter((k) => k.startsWith('th:')).map((k) => k.slice(3));
  const s = scenarioById.get(r.meta?.scenario);
  return picked.length ? picked : s?.threat ? [s.threat] : [];
}
