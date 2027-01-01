// The life of a supplier after its approval: incidents, service levels, what calls for a new assessment, its own
// subcontractors, what several suppliers have in common, and the way out. Shared by the server and the browser.
// Labels are in English and translated where shown, with t(). The rules and the exit steps are CYPHER-Risk's own.
import { makeT, N_ } from './i18n.js';
import { controlsOf, lastCompleted } from './questionnaire.js';

const EN = makeT('en');
const DAY = 86400_000;
const today = () => new Date().toISOString().slice(0, 10);

// ---------- incidents ----------
/** Kinds of incident. `question`: the answer of the questionnaire it puts in doubt, hence the controls it weakens. */
export const INCIDENT_KINDS = {
  outage: { label: N_('Service stopped or degraded'), question: 'con-time' },
  security: { label: N_('Security incident'), question: 'inc-tell' },
  data: { label: N_('Data lost or exposed'), question: 'dat-encrypt' },
  quality: { label: N_('Poor quality or late delivery'), question: '' },
  other: { label: N_('Other'), question: '' },
};
export const INCIDENT_STATES = { open: { label: N_('Going on'), color: '#b42318' }, closed: { label: N_('Resolved'), color: '#2e7d32' } };
export const incidentControls = (kind) => {
  const q = INCIDENT_KINDS[kind]?.question;
  return q ? controlsOf(q) : [];
};
/** Days between the start of an incident and the day the supplier told us; null when not known. */
export const noticeDays = (x) => (x.date && x.told ? Math.max(0, Math.round((Date.parse(x.told) - Date.parse(x.date)) / DAY)) : null);
/** Incidents still going on, and those of the last 12 months, the most recent first. */
export function recentIncidents(s, now = today()) {
  const from = new Date(Date.parse(now) - 365 * DAY).toISOString().slice(0, 10);
  return (s.incidents ?? []).filter((x) => x.status === 'open' || x.date >= from).sort((a, b) => b.date.localeCompare(a.date));
}

// ---------- service levels ----------
export const LEVEL_DIRECTIONS = { min: N_('At least'), max: N_('At most') };
export const LEVEL_STATES = { met: { label: N_('Met'), color: '#2e7d32' }, missed: { label: N_('Missed'), color: '#b26a00' }, again: { label: N_('Missed twice in a row'), color: '#b42318' }, none: { label: N_('No value yet'), color: '#5b6472' } };
const meets = (l, v) => (l.direction === 'max' ? v.value <= l.target : v.value >= l.target);
/** Values are kept in the order of their days. */
export function levelState(l) {
  const values = l.values ?? [];
  const last = values.at(-1);
  if (!last) return 'none';
  if (meets(l, last)) return 'met';
  return values.length > 1 && !meets(l, values.at(-2)) ? 'again' : 'missed';
}

// ---------- when to assess again ----------
/** The last time someone looked at the supplier as a whole: questionnaire completed, review, or decision. */
export function lastLook(s) {
  return [lastCompleted(s)?.closed_at, s.reviews?.[0]?.at, s.decisions?.[0]?.at].filter(Boolean).sort().at(-1) ?? '';
}
/** The tier the supplier had at that moment. */
function tierThen(s, at) {
  const a = lastCompleted(s);
  return [a?.closed_at === at && a.tier, s.reviews?.[0]?.at === at && s.reviews[0].tier, s.decisions?.[0]?.at === at && s.decisions[0].tier].find(Boolean) ?? null;
}
/**
 * What happened since then and calls for a new look: [{ key, text }]. It goes away by itself when the supplier is
 * reviewed, assessed or decided on again. A supplier nobody has looked at yet already shows "Never assessed".
 */
export function reassessReasons(s, t = EN, now = today()) {
  const at = lastLook(s);
  if (!at || !['active', 'exiting'].includes(s.status)) return [];
  const out = [];
  const top = s.tier === 1 || s.tier === 2;
  for (const x of s.incidents ?? []) if (x.at > at && (x.severity === 'high' || (top && x.severity === 'medium'))) out.push({ key: `incident:${x.id}`, text: t('incident on {date}: {title}', { date: t.date(x.date), title: x.title }) });
  for (const d of s.documents ?? []) if (d.until && d.until < now && d.until >= at.slice(0, 10)) out.push({ key: `document:${d.id}:${d.until}`, text: t('{name} expired', { name: d.name }) });
  const then = tierThen(s, at);
  if (then && s.tier && s.tier < then) out.push({ key: `tier:${s.tier}`, text: t('more depends on it than before') });
  for (const l of s.levels ?? []) if (levelState(l) === 'again' && l.values.at(-1).at > at) out.push({ key: `level:${l.id}`, text: t('"{name}" missed twice in a row', { name: l.name }) });
  for (const x of s.subcontractors ?? []) if (x.key && x.at > at) out.push({ key: `sub:${x.id}`, text: t('new subcontractor it cannot work without: {name}', { name: x.name }) });
  const flaws = (s.exploited ?? []).filter((v) => v.at > at);
  if (flaws.length) out.push({ key: `vuln:${flaws.map((v) => v.id).sort().at(-1)}`, text: t.n(flaws.length, '{n} vulnerability used by attackers found on what it provides', '{n} vulnerabilities used by attackers found on what it provides') });
  return out;
}

/** What the life of a supplier adds to its list of things to look at (see supplierGaps). */
export function lifeGaps(s, add, t, now = today()) {
  const open = (s.incidents ?? []).filter((x) => x.status === 'open');
  for (const x of open) add('incident', x.severity === 'high' ? 'alert' : 'warn', t('Incident going on: {title}', { title: x.title }));
  const why = reassessReasons(s, t, now);
  if (why.length) add('reassess', 'alert', t('Assess again: {reasons}', { reasons: why.map((x) => x.text).join('; ') }));
  for (const l of s.levels ?? []) if (levelState(l) === 'missed') add('level', 'warn', t('{name}: the last value misses the target', { name: l.name }));
  const steps = s.exit_tasks ?? [];
  if (s.status === 'exiting') {
    const left = steps.filter((x) => x.status === 'todo');
    const late = left.filter((x) => x.due && x.due < now).length;
    if (late) add('leaving', 'alert', t.n(late, '{n} exit step late', '{n} exit steps late'));
    else if (left.length) add('leaving', 'warn', t.n(left.length, '{n} exit step left', '{n} exit steps left'));
    else if (steps.length) add('leaving', 'warn', t('Every exit step is done: end this supplier'));
    else add('leaving', 'warn', t('Being replaced, without an exit checklist'));
  }
  // A test does not hold for ever.
  if (s.tier === 1 && s.status === 'active' && s.exit_plan === 'tested') {
    const last = s.exit_tests?.[0]?.at;
    if (last && Date.parse(now) - Date.parse(last) > 730 * DAY) add('exit', 'warn', t('Exit plan last tested on {date}', { date: t.date(last) }));
  }
}

// ---------- subcontractors, and what suppliers have in common ----------
const FORMS = /\b(incorporated|inc|corporation|corp|company|co|limited|ltd|llc|llp|plc|gmbh|ag|sa|sas|sasu|sarl|srl|spa|bv|nv|se|ab|oy|as|kg|pty|pte)\b/g;
/** Two spellings of one company give the same key: case, accents, punctuation and legal form do not count. */
export function companyKey(name) {
  const plain = String(name ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\b(\p{L})\.(?=\p{L}\b)/gu, '$1').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return plain.replace(FORMS, ' ').replace(/\s+/g, ' ').trim() || plain;
}
const placeKey = (name) => String(name ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const SHARED = {
  company: { label: N_('Companies behind several suppliers'), help: N_('Subcontractors, parent companies, and suppliers that also work for your other suppliers. If one of them fails, all these suppliers may fail together.') },
  country: { label: N_('Countries'), help: N_('Where these suppliers have their head office, run the service or store data.') },
};
/**
 * What several suppliers have in common, the widest reach first.
 * suppliers: those in use, each with subcontractors, parent, country, contracts and services ([{ id, name, top }]).
 * Returns [{ kind, key, name, suppliers: [{ id, ref, name, tier, how: [text] }], services, top, risks, critical }].
 */
export function sharedAmong(suppliers, t = EN) {
  const groups = new Map();
  const add = (kind, name, s, how) => {
    const key = kind === 'company' ? companyKey(name) : placeKey(name);
    if (!key) return;
    const id = `${kind}:${key}`;
    const g = groups.get(id) ?? groups.set(id, { kind, key, name: String(name).trim(), by: new Map() }).get(id);
    const how_ = g.by.get(s.id)?.how ?? [];
    g.by.set(s.id, { s, how: how_.includes(how) ? how_ : [...how_, how] });
  };
  const on = suppliers.filter((s) => ['active', 'exiting'].includes(s.status));
  for (const s of on) {
    add('company', s.name, s, t('itself your supplier'));
    if (s.parent) add('company', s.parent, s, t('parent company'));
    for (const x of s.subcontractors ?? []) {
      add('company', x.name, s, x.service ? t('subcontractor: {service}', { service: x.service }) : t('subcontractor'));
      if (x.country) add('country', x.country, s, t('subcontractor {name}', { name: x.name }));
    }
    if (s.country) add('country', s.country, s, t('head office'));
    for (const c of s.contracts ?? []) {
      if (c.country) add('country', c.country, s, t('runs the service'));
      if (c.data_country) add('country', c.data_country, s, t('stores data'));
    }
  }
  return [...groups.values()]
    .filter((g) => g.by.size > 1)
    .map((g) => {
      const list = [...g.by.values()].sort((a, b) => (a.s.tier ?? 9) - (b.s.tier ?? 9) || a.s.name.localeCompare(b.s.name));
      const services = [...new Map(list.flatMap(({ s }) => s.services ?? []).map((x) => [x.id, x])).values()];
      return {
        kind: g.kind, key: g.key, name: g.name,
        suppliers: list.map(({ s, how }) => ({ id: s.id, ref: s.ref, name: s.name, tier: s.tier, how })),
        services: services.map((x) => x.name), top: services.filter((x) => x.top).length, risks: new Set(list.flatMap(({ s }) => s.risks ?? []).map((r) => r.id ?? r)).size,
        critical: list.filter(({ s }) => s.tier === 1).length,
      };
    })
    .sort((a, b) => Object.keys(SHARED).indexOf(a.kind) - Object.keys(SHARED).indexOf(b.kind) || b.critical - a.critical || b.services.length - a.services.length || b.suppliers.length - a.suppliers.length || a.name.localeCompare(b.name));
}
/** The companies that would take two suppliers or more down together, at least one of them critical or important. */
export const hiddenDependencies = (groups) => groups.filter((g) => g.kind === 'company' && g.suppliers.some((s) => s.tier === 1 || s.tier === 2));

/** The groups as a mind map: company -> suppliers -> how they are tied to it. */
export function sharedMap(groups, t = EN) {
  return {
    id: 'shared',
    label: t('Who your suppliers depend on'),
    children: groups.map((g, i) => ({
      id: `g${i}`,
      label: g.name,
      note: t.n(g.services.length, '{n} service or data set affected', '{n} services or data sets affected'),
      status: g.critical ? 'alert' : 'warn',
      children: g.suppliers.map((s) => ({ id: `g${i}-${s.id}`, label: s.name, note: s.how.join(' · '), status: s.tier === 1 ? 'alert' : s.tier === 2 ? 'warn' : 'info', href: `#/suppliers/${s.id}` })),
    })),
  };
}

// ---------- leaving ----------
export const STEP_STATES = { todo: { label: N_('To do'), color: '#5b6472' }, done: { label: N_('Done'), color: '#2e7d32' }, na: { label: N_('Not needed'), color: '#5b6472' } };
const holdsData = (s) => !s.data || s.data !== 'none';
const hasAccess = (s) => !s.access || s.access !== 'none';
// [identifier, days before the last day, text, when]
const STEPS = [
  ['notice', 90, N_('Give notice as the contract requires, and keep the proof')],
  ['next', 75, N_('Choose who takes over, and agree on the date of the switch')],
  ['help', 60, N_('Agree on the help the supplier gives during the move')],
  ['copy', 45, N_('Get our data back in a format we can use, and check that it is complete'), holdsData],
  ['try', 21, N_('Test the new solution before the switch, with the people who use it')],
  ['tell', 14, N_('Tell the users, the customers and the teams concerned')],
  ['access', 0, N_('Close every account, key, badge and remote connection of the supplier'), hasAccess],
  ['goods', 0, N_('Get back our equipment and documents, and return theirs')],
  ['erase', -30, N_('Obtain a written confirmation that our data was deleted, subcontractors included'), holdsData],
  ['bills', -30, N_('Check the last invoices, licences and deposits')],
  ['records', -30, N_('Update the assets, the risks and the continuity plan')],
];
/** The steps to leave a supplier by `date`, in the order of their due dates. */
export const exitSteps = (s, date, t = EN) =>
  STEPS.filter(([, , , when]) => !when || when(s)).map(([id, before, text]) => {
    const due = date ? new Date(Date.parse(date) - before * DAY).toISOString().slice(0, 10) : '';
    return { id, text: t(text), due: due && due < today() ? today() : due };
  });
export const EXIT_RESULTS = { ok: N_('It works'), partial: N_('It works in part'), failed: N_('It does not work') };
