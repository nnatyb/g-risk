// Third parties: how much the organization depends on each supplier, and what happens when one fails.
//
// The tier is worked out from what CYPHER-Risk already knows: the value of the assets that rely on the supplier, plus
// four answers (data, access, replacement, critical function). People can set another tier, with a reason. The
// rules below are short on purpose, and every tier comes with the reasons that led to it.
// Shared by the server and the browser. Labels are in English and translated where shown, with t().
import { makeT, N_ } from './i18n.js';
import { lifeGaps, reassessReasons } from './supplierlife.js';
import { approvalOf, assessmentState, isOpenFinding, lastCompleted } from './questionnaire.js';

const EN = makeT('en');
const DAY = 86400_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const today = () => iso(Date.now());

/** Tiers, from the most to the least critical. `months`: how often the supplier is reviewed. */
export const TIERS = {
  1: { label: N_('Critical'), color: '#b42318', months: 12 },
  2: { label: N_('Important'), color: '#c2570c', months: 12 },
  3: { label: N_('Moderate'), color: '#8a6d00', months: 24 },
  4: { label: N_('Minor'), color: '#2e7d32', months: 36 },
};
export const SUPPLIER_STATUSES = { candidate: N_('Under consideration'), active: N_('In use'), exiting: N_('Being replaced'), ended: N_('Ended') };
export const KINDS = { ict: N_('IT and cloud services'), business: N_('Business services'), goods: N_('Goods and equipment'), people: N_('Staff and consulting'), other: N_('Other') };
export const DATA = { none: N_('None'), internal: N_('Internal information'), confidential: N_('Confidential or personal data'), sensitive: N_('Sensitive data: health, payment, secrets') };
export const ACCESS = { none: N_('No access to our systems or premises'), limited: N_('Limited access'), privileged: N_('Administrator or permanent access') };
export const REPLACE = { easy: N_('In a few weeks'), months: N_('In several months'), hard: N_('Very hard, or no alternative known') };
export const EXIT_PLANS = { none: N_('No exit plan'), draft: N_('Written, not tested'), tested: N_('Tested') };

/** The questions behind the tier: [field, question, answers]. */
export const QUESTIONS = [
  ['data', N_('Which of our data do they hold or see?'), DATA],
  ['access', N_('What access do they have to our systems or premises?'), ACCESS],
  ['replace', N_('How fast could we replace them?'), REPLACE],
];

// ---------- contracts ----------
export const CLAUSES = {
  security: N_('Security requirements'),
  incident: N_('Incident notification, with a deadline'),
  audit: N_('Right to audit or to receive audit reports'),
  subcontractors: N_('Rules on subcontractors'),
  data: N_('Data protection and data location'),
  continuity: N_('Continuity and service levels'),
  exit: N_('Exit help and return of our data'),
};
export const CLAUSE_STATES = { yes: N_('In the contract'), no: N_('Missing'), na: N_('Not needed') };
export const RENEWALS = { auto: N_('Renews by itself'), manual: N_('Ends unless renewed'), open: N_('No end date') };

/**
 * Where a contract stands: `decide` is the last day to give notice. state: 'ended', 'late' (the notice date has
 * passed on a contract that renews by itself), 'soon' (within `days`), 'open' or 'running'.
 */
export function contractState(c, { now = today(), days = 90 } = {}) {
  if (c.renewal === 'open' || !c.end) return { state: 'open', decide: '' };
  // Without automatic renewal there is no notice to give: the end date is the one that counts.
  const decide = c.renewal === 'auto' && c.notice_days ? iso(Date.parse(c.end) - c.notice_days * DAY) : c.end;
  if (c.end < now) return { state: c.renewal === 'auto' ? 'renewed' : 'ended', decide };
  if (decide < now) return { state: 'late', decide };
  return { state: decide <= iso(Date.parse(now) + days * DAY) ? 'soon' : 'running', decide };
}
export const CONTRACT_STATES = {
  open: { label: N_('No end date'), color: '#5b6472' },
  running: { label: N_('Running'), color: '#2e7d32' },
  soon: { label: N_('Decide soon'), color: '#b26a00' },
  late: { label: N_('Notice date passed'), color: '#b42318' },
  renewed: { label: N_('Renewed by itself: enter the new end date'), color: '#b26a00' },
  ended: { label: N_('Ended'), color: '#5b6472' },
};
export const missingClauses = (c) => Object.keys(CLAUSES).filter((k) => (c.clauses?.[k] ?? 'no') === 'no');

// ---------- tier ----------
/**
 * @param s        the supplier: { data, access, replace, critical }
 * @param reliance 0 to 1: the highest value of what relies on it, on the scale of its asset register; null when no
 *                 valued asset is linked
 * @returns { tier: 1-4 or null, reasons: [text] }; null as long as nothing is known
 */
export function tierOf(s, reliance = null, t = EN) {
  const reasons = [];
  const known = s.critical || reliance !== null || QUESTIONS.some(([f]) => s[f]);
  if (!known) return { tier: null, reasons: [] };
  // Points from 0 (minor) to 3 (critical).
  let n = 0;
  const at = (points, text) => {
    if (points > 0) reasons.push(text);
    n = Math.max(n, points);
  };
  const rely = reliance === null ? 0 : reliance > 0.99 ? 3 : reliance >= 0.7 ? 2 : reliance >= 0.45 ? 1 : 0;
  at(rely, [null, t('Assets of moderate value rely on it'), t('Assets of high value rely on it'), t('Assets of the highest value rely on it')][rely]);
  at({ internal: 1, confidential: 2, sensitive: 2 }[s.data] ?? 0, { internal: t('It holds internal information'), confidential: t('It holds confidential or personal data'), sensitive: t('It holds sensitive data') }[s.data]);
  at({ limited: 1, privileged: 2 }[s.access] ?? 0, { limited: t('It has limited access to our systems or premises'), privileged: t('It has administrator or permanent access') }[s.access]);
  if (n === 2 && rely === 2 && s.replace === 'hard') {
    n = 3;
    reasons.push(t('Raised: it would be very hard to replace'));
  } else if (n === 2 && s.data === 'sensitive' && s.access === 'privileged') {
    n = 3;
    reasons.push(t('Raised: sensitive data together with administrator access'));
  } else if (n === 3 && s.replace === 'easy') {
    n = 2;
    reasons.push(t('Lowered: it can be replaced in a few weeks'));
  }
  if (s.critical) {
    n = 3;
    reasons.push(t('It supports a function you marked as critical'));
  }
  if (!reasons.length) reasons.push(t('Little depends on it'));
  return { tier: 4 - n, reasons };
}

/** The tier that counts: the one people set, else the calculated one. */
export const effectiveTier = (s, calculated) => (TIERS[s.tier_set?.tier] ? Number(s.tier_set.tier) : calculated);

/** The next review after `from`, by tier. */
export function nextReview(tier, from = today()) {
  const d = new Date(`${from}T12:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + (TIERS[tier]?.months ?? 24));
  if (d.getUTCDate() !== day) d.setUTCDate(0); // 29 February
  return d.toISOString().slice(0, 10);
}

/** What is missing or late for a supplier in use: [{ id, text, level: 'alert' | 'warn' }], most serious first. */
export function supplierGaps(s, t = EN, now = today()) {
  if (s.status === 'ended') return [];
  const out = [];
  const add = (id, level, text) => out.push({ id, level, text });
  const top = s.tier === 1 || s.tier === 2;
  const sorted = () => out.sort((a, b) => Number(b.level === 'alert') - Number(a.level === 'alert'));
  if (s.assessments) assessmentGaps(s, top, add, t, now);
  if (s.status === 'candidate') return sorted();
  lifeGaps(s, add, t, now);
  const alive = (s.contracts ?? []).filter((c) => !['ended'].includes(contractState(c, { now }).state));
  if (s.tier === 1 && (s.exit_plan ?? 'none') === 'none') add('exit', 'alert', t('Critical, without an exit plan'));
  else if (s.tier === 1 && s.exit_plan === 'draft') add('exit', 'warn', s.exit_tests?.length ? t('Exit plan tested, but it did not fully work') : t('Exit plan never tested'));
  else if (s.tier === 2 && (s.exit_plan ?? 'none') === 'none') add('exit', 'warn', t('No exit plan'));
  if (s.review_date && s.review_date < now) add('review', 'alert', t('Review overdue since {date}', { date: t.date(s.review_date) }));
  else if (top && !s.review_date) add('review', 'warn', t('No review planned'));
  for (const c of alive) {
    const { state, decide } = contractState(c, { now });
    if (state === 'late') add('contract', 'alert', t('{contract}: notice date passed on {date}', { contract: c.title, date: t.date(decide) }));
    else if (state === 'renewed') add('contract', 'warn', t('{contract}: end date passed, check the renewal', { contract: c.title }));
    else if (state === 'soon') add('contract', 'warn', t('{contract}: decide before {date}', { contract: c.title, date: t.date(decide) }));
    if (top && missingClauses(c).length) add('clauses', 'warn', t.n(missingClauses(c).length, '{contract}: {n} clause missing', '{contract}: {n} clauses missing', { contract: c.title }));
  }
  if (top && !alive.length) add('contract', 'warn', t('No contract recorded'));
  if (!s.owner_id && !s.owner) add('owner', 'warn', t('Nobody is responsible for it'));
  if (s.tier === null) add('tier', 'warn', t('Not enough information to set a tier'));
  return sorted();
}

function assessmentGaps(s, top, add, t, now) {
  const { state, d } = approvalOf(s, now);
  const used = s.status !== 'candidate';
  if (state === 'requested') add('approval', 'warn', t('Waiting for a decision'));
  else if (state === 'expired') add('approval', 'alert', t('Approval expired on {date}', { date: t.date(d.until) }));
  else if (state === 'refused' && used) add('approval', 'alert', t('Refused, and still in use'));
  else if (state === 'none' && top && used) add('approval', 'warn', t('Never approved'));
  const running = s.assessments.filter((a) => a.status !== 'closed');
  for (const a of running) {
    const st = assessmentState(a, now);
    if (st === 'late') add('assessment', 'alert', t('Answers expected since {date}', { date: t.date(a.due) }));
    else if (st === 'answered') add('assessment', 'warn', t('Answers to review'));
  }
  if (top && used && !running.length && !lastCompleted(s)) add('assessment', 'warn', t('Never assessed'));
  const open = (s.findings ?? []).filter(isOpenFinding);
  const late = open.filter((f) => f.due && f.due < now).length;
  if (late) add('finding', 'alert', t.n(late, '{n} finding late', '{n} findings late'));
  else if (open.length) add('finding', 'warn', t.n(open.length, '{n} open finding', '{n} open findings'));
  for (const x of s.documents ?? []) {
    if (!x.until) continue;
    if (x.until < now) add('document', 'warn', t('{name}: expired on {date}', { name: x.name, date: t.date(x.until) }));
    else if (Date.parse(x.until) - Date.parse(now) < 60 * DAY) add('document', 'warn', t('{name}: expires on {date}', { name: x.name, date: t.date(x.until) }));
  }
}

// ---------- what if it fails ----------
/**
 * What stops working when the assets `start` do: every asset that relies on them, directly or through others.
 * @param supports [{ asset_id, supported_by }] "asset_id relies on supported_by"
 * @returns Map asset id -> { depth, via }: depth 0 for the starting assets; via is the asset it depends on
 */
export function reached(start, supports) {
  const users = new Map();
  for (const s of supports) (users.get(s.supported_by) ?? users.set(s.supported_by, []).get(s.supported_by)).push(s.asset_id);
  const out = new Map(start.map((id) => [id, { depth: 0, via: null }]));
  const queue = [...out.keys()];
  while (queue.length) {
    const id = queue.shift();
    for (const next of users.get(id) ?? []) {
      if (out.has(next)) continue;
      out.set(next, { depth: out.get(id).depth + 1, via: id });
      queue.push(next);
    }
  }
  return out;
}

/**
 * The failure of a supplier as a mind map.
 * impact: { registers: [{ id, name, assets: [{ id, ref, name, category, typeLabel, level, top, depth, via }] }],
 *           risks: [{ id, ref, title, register_id, band, above }], loss: text or '' }
 */
export function failureMap(s, impact, t = EN) {
  const assetNode = (reg, a) => ({
    id: `a-${a.id}`,
    label: `${a.ref} ${a.name}`,
    note: [a.typeLabel, a.level ? t('Value: {level}', { level: a.level }) : ''].filter(Boolean).join(' · '),
    status: a.top ? 'alert' : a.category === 'primary' ? 'warn' : 'info',
    href: `#/assets/${reg.id}/a/${a.id}`,
    children: reg.assets.filter((x) => x.via === a.id).map((x) => assetNode(reg, x)),
  });
  const chain = impact.registers.flatMap((reg) => reg.assets.filter((a) => a.depth === 0).map((a) => assetNode(reg, a)));
  const services = impact.registers.flatMap((reg) => reg.assets.filter((a) => a.category === 'primary').map((a) => ({ ...assetNode(reg, a), id: `s-${a.id}`, children: [] })));
  const plan = s.exit_plan ?? 'none';
  const contracts = (s.contracts ?? []).filter((c) => contractState(c).state !== 'ended');
  const dated = contracts.filter((c) => c.end);
  return {
    id: 'fail',
    label: t('{name} fails', { name: s.name }),
    children: [
      { id: 'services', label: t('Services and data affected ({n})', { n: services.length }), status: services.length ? 'alert' : 'info', children: services.length ? services : [{ id: 'no-s', label: t('None known: link the assets it supports'), status: 'todo' }] },
      { id: 'chain', label: t('How it spreads'), collapsed: chain.length > 6, children: chain },
      {
        id: 'risks',
        label: t('Risks tied to it ({n})', { n: impact.risks.length }),
        note: impact.loss || undefined,
        children: impact.risks.map((r) => ({ id: `r-${r.id}`, label: `${r.ref} ${r.title}`, note: r.band?.label ?? t('Not assessed'), status: r.above ? 'alert' : 'info', href: `#/registers/${r.register_id}/risks/${r.id}` })),
      },
      {
        id: 'subs',
        label: t('Its own subcontractors ({n})', { n: s.subcontractors?.length ?? 0 }),
        collapsed: (s.subcontractors?.length ?? 0) > 6,
        children: (s.subcontractors ?? []).map((x) => ({ id: `sub-${x.id}`, label: x.name, note: [x.service, x.country, x.data ? t('sees our data') : ''].filter(Boolean).join(' · ') || undefined, status: x.key ? 'warn' : 'info' })),
      },
      {
        id: 'ready',
        label: t('Are we ready?'),
        children: [
          { id: 'exit', label: `${t('Exit plan')}: ${t(EXIT_PLANS[plan]).toLowerCase()}`, status: { none: s.tier <= 2 && s.tier ? 'alert' : 'warn', draft: 'warn', tested: 'done' }[plan], note: s.exit_note || undefined },
          { id: 'alt', label: s.alternative ? t('Alternative: {name}', { name: s.alternative }) : t('No alternative recorded'), status: s.alternative ? 'done' : 'warn' },
          { id: 'swap', label: `${t('Replacement')}: ${REPLACE[s.replace] ? t(REPLACE[s.replace]).toLowerCase() : t('not known')}`, status: { easy: 'done', months: 'warn', hard: 'alert' }[s.replace] ?? 'todo' },
          ...(s.status === 'exiting' && s.exit_tasks?.length ? [{ id: 'steps', label: t('Exit steps done: {done} of {n}', { done: s.exit_tasks.filter((x) => x.status !== 'todo').length, n: s.exit_tasks.length }), status: 'info' }] : []),
          { id: 'owner', label: s.owner ? t('Who acts: {name}', { name: s.owner }) : t('Nobody is responsible for it'), status: s.owner ? 'done' : 'warn' },
          ...dated.map((c) => ({ id: `c-${c.id}`, label: t('Contract "{title}" until {date}', { title: c.title, date: t.date(c.end) }), status: 'info' })),
        ],
      },
    ].filter((x) => x.children.length),
  };
}

/** Counts for the list, the dashboard and the reports, over suppliers that are not ended. */
export function supplierFigures(list) {
  const on = list.filter((s) => s.status !== 'ended');
  const critical = on.filter((s) => s.tier === 1 && s.status !== 'candidate');
  return {
    total: on.length,
    critical: critical.length,
    noExit: critical.filter((s) => (s.exit_plan ?? 'none') === 'none').length,
    late: on.filter((s) => supplierGaps(s).some((g) => g.level === 'alert')).length,
    contracts: on.filter((s) => (s.contracts ?? []).some((c) => ['soon', 'late'].includes(contractState(c).state))).length,
    incidents: on.reduce((n, s) => n + (s.incidents ?? []).filter((x) => x.status === 'open').length, 0),
    reassess: on.filter((s) => reassessReasons(s).length).length,
    requested: on.filter((s) => approvalOf(s).state === 'requested').length,
    findings: on.reduce((n, s) => n + (s.findings ?? []).filter(isOpenFinding).length, 0),
    lateFindings: on.reduce((n, s) => n + (s.findings ?? []).filter((f) => isOpenFinding(f) && f.due && f.due < today()).length, 0),
  };
}
export const byTier = (a, b) => (a.tier ?? 9) - (b.tier ?? 9) || a.name.localeCompare(b.name);
