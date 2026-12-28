// Assessing a supplier: the questions, which ones to ask, the score, the findings, and what a weak answer changes in
// the risks tied to the supplier. Shared by the server and the browser.
//
// The questions are CYPHER-Risk's own wording. Each one names the controls it checks, so that a bad answer leads to the
// risks that count on the same control. Labels are in English and translated where shown, with t().
import { makeT, N_ } from './i18n.js';
import { assess } from './engine.js';
import { controlById, estimateResidual } from './kb/index.js';
import { currentResult, bandsOf } from './stats.js';

const EN = makeT('en');
const day = (d = 0) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);

export const THEMES = {
  org: N_('Organization'),
  access: N_('Access'),
  ops: N_('Security of the service'),
  data: N_('Our data'),
  incident: N_('Incidents'),
  continuity: N_('Continuity and exit'),
  sub: N_('Subcontractors'),
  people: N_('People and premises'),
  law: N_('Law and finance'),
};
export const ANSWERS = {
  yes: { label: N_('Yes'), value: 1, color: '#2e7d32' },
  partial: { label: N_('Partly'), value: 0.5, color: '#b26a00' },
  no: { label: N_('No'), value: 0, color: '#b42318' },
  na: { label: N_('Not applicable'), value: null, color: '#5b6472' },
};
export const SETS = { short: { label: N_('Short: the essentials'), tier: 4 }, standard: { label: N_('Standard'), tier: 3 }, full: { label: N_('Full: critical and important suppliers'), tier: 2 } };
export const setFor = (tier) => (tier === 1 || tier === 2 ? 'full' : tier === 3 ? 'standard' : 'short');

/** Certificates and reports a supplier can show. `covers`: questions they can stand in for. */
export const PROOFS = {
  iso27001: { label: N_('ISO/IEC 27001 certificate'), covers: ['org-lead', 'org-policy', 'org-risk', 'org-audit', 'acc-review', 'ops-logs', 'inc-plan', 'ppl-training', 'ppl-premises'] },
  soc2: { label: N_('SOC 2 Type II report'), covers: ['org-lead', 'org-risk', 'org-audit', 'acc-review', 'ops-logs', 'inc-plan'] },
  iso22301: { label: N_('ISO 22301 certificate'), covers: ['con-plan', 'con-time'] },
  audit: { label: N_('Audit or test report'), covers: [] },
  insurance: { label: N_('Insurance certificate'), covers: ['law-insurance'] },
  other: { label: N_('Other document'), covers: [] },
};

// tier: the highest tier number asked (4 = everyone, 2 = critical and important). when: only if it concerns us.
// subject: what is missing after a "no", as in "Missing: a tested continuity plan".
const Q = (id, tier, weight, controls, subject, text, when = null) => ({ id, subject, theme: { org: 'org', acc: 'access', ops: 'ops', dat: 'data', inc: 'incident', con: 'continuity', sub: 'sub', ppl: 'people', law: 'law' }[id.split('-')[0]], tier, weight, controls, text, when });
const data = (s) => !s.data || s.data !== 'none';
const ict = (s) => s.kind === 'ict' || ['limited', 'privileged'].includes(s.access);
export const SUPPLIER_QUESTIONS = [
  Q('org-lead', 4, 2, ['gov-roles'], N_('someone in charge of information security'), N_('Is one person in charge of information security, with the authority to act?')),
  Q('org-policy', 3, 2, ['gov-policy'], N_('a security policy, approved and reviewed every year'), N_('Do you have a security policy approved by management and reviewed every year?')),
  Q('org-risk', 2, 2, ['gov-risk-process'], N_('a yearly assessment of its own risks'), N_('Do you assess your own risks at least once a year, and treat the main ones?')),
  Q('org-audit', 2, 2, ['gov-internal-audit'], N_('an independent security audit in the last 12 months'), N_('Has someone independent audited your security in the last 12 months?')),
  Q('acc-mfa', 4, 3, ['iam-mfa'], N_('multi-factor authentication for remote and administrator access'), N_('Do remote access and administrator accounts require multi-factor authentication?')),
  Q('acc-least', 4, 3, ['iam-least-privilege', 'ppl-joiner-leaver'], N_('access limited to what people need, and removed when they leave'), N_('Do people only have the access they need, and lose it the day they leave?')),
  Q('acc-review', 2, 2, ['iam-access-review'], N_('a regular review of access rights'), N_('Do you review access rights at least twice a year?')),
  Q('acc-admin', 2, 3, ['iam-pam'], N_('separate and logged administrator accounts'), N_('Are administrator accounts separate from everyday ones, few, and logged?'), ict),
  Q('ops-patch', 3, 3, ['sec-patch'], N_('critical security updates installed within 14 days'), N_('Do you install critical security updates within 14 days?'), ict),
  Q('ops-malware', 3, 2, ['sec-edr'], N_('protection against malware on every computer and server'), N_('Are all computers and servers protected against malware, with alerts someone reads?')),
  Q('ops-logs', 2, 2, ['sec-logging', 'sec-soc'], N_('security events recorded, kept and watched'), N_('Do you record security events, keep them for at least six months and watch them?'), ict),
  Q('ops-test', 2, 3, ['sec-testing'], N_('an outside security test in the last 12 months'), N_('Has an outside team tested the security of the service in the last 12 months?'), ict),
  Q('ops-separate', 2, 3, ['sec-segmentation'], N_('separation from other customers'), N_('Is our environment kept apart from those of your other customers?'), ict),
  Q('ops-code', 2, 2, ['sec-sdlc', 'sec-supply-chain'], N_('security checks on changes and components'), N_('Do you check changes and third-party components for security before using them?'), ict),
  Q('dat-encrypt', 3, 3, ['data-encryption'], N_('encryption of our data'), N_('Is our data encrypted when stored and when sent?'), data),
  Q('dat-where', 3, 2, ['priv-transfers'], N_('notice of where our data is stored'), N_('Do you know in which countries our data is stored, and tell us before that changes?'), data),
  Q('dat-return', 3, 2, ['data-retention'], N_('return or deletion of our data at the end'), N_('Do you return or delete our data at the end of the contract, and confirm it in writing?'), data),
  Q('dat-record', 2, 1, ['priv-ropa'], N_('a record of the personal data it processes for us'), N_('Do you keep a record of the personal data you process for us?'), data),
  Q('dat-ai', 2, 2, ['ai-data-guard', 'ai-governance'], N_('our agreement before our data feeds artificial intelligence'), N_('Do you ask us before using our data to train or feed artificial intelligence?'), data),
  Q('inc-tell', 4, 3, ['res-incident-response', 'priv-breach'], N_('a promise to report incidents within 24 hours'), N_('Would you tell us within 24 hours about an incident that touches our data or service?')),
  Q('inc-plan', 2, 2, ['res-incident-response'], N_('a written and practiced incident procedure'), N_('Do you have a written incident procedure, practiced in the last 12 months?')),
  Q('con-backup', 3, 3, ['data-backup'], N_('separate backups with tested restores'), N_('Do you keep backups apart from your main systems, and test restoring them every year?')),
  Q('con-plan', 3, 3, ['res-bcp'], N_('a tested continuity plan'), N_('Do you have a continuity plan for what you provide us, tested in the last 12 months?')),
  Q('con-time', 2, 2, ['res-drp', 'res-redundancy'], N_('an agreed and tested time to restore the service'), N_('Is there an agreed maximum time to restore our service, and do your tests meet it?')),
  Q('con-exit', 2, 2, ['tp-exit-plan'], N_('help to move to another supplier'), N_('Would you help us move to another supplier for an agreed time after the contract ends?')),
  Q('sub-list', 3, 2, ['tp-monitoring'], N_('an up-to-date list of its subcontractors'), N_('Can you give us an up-to-date list of the subcontractors involved in our service?')),
  Q('sub-rules', 3, 2, ['tp-contract-clauses'], N_('the same security rules for its subcontractors'), N_('Do your subcontractors have to follow the same security and confidentiality rules as you?')),
  Q('sub-change', 2, 1, ['tp-due-diligence'], N_('notice before a subcontractor changes'), N_('Do you tell us before adding or replacing one of them?')),
  Q('ppl-checks', 4, 2, ['ppl-screening'], N_('confidentiality agreements signed by its people'), N_('Do people who see our data or enter our premises sign a confidentiality agreement?')),
  Q('ppl-training', 3, 2, ['ppl-awareness'], N_('yearly security training'), N_('Is everyone trained in security at least once a year?')),
  Q('ppl-premises', 3, 2, ['phy-access', 'phy-fire'], N_('protected premises'), N_('Are your premises protected against intrusion, fire and power cuts?')),
  Q('law-ethics', 3, 1, ['cmp-anti-bribery'], N_('rules against corruption and conflicts of interest'), N_('Do you have rules against corruption and conflicts of interest, and a way to report abuse?')),
  Q('law-insurance', 3, 1, ['gov-insurance'], N_('insurance that covers the damage it could cause us'), N_('Does your insurance cover the damage you could cause us?')),
  Q('law-finance', 2, 2, ['tp-monitoring'], N_('proof of sound finances'), N_('Can you show that your finances are sound for the length of the contract?')),
];
const byId = new Map(SUPPLIER_QUESTIONS.map((q) => [q.id, q]));

export const isValidProof = (d, now = day()) => !d.until || d.until >= now;

/**
 * The questions to ask: { questions, covered }. Those a valid certificate answers are left out and listed in
 * `covered`, unless `certificates` is false. extra: the user's own questions, one text each.
 */
export function chooseQuestions(s, { set = setFor(s.tier), extra = [], certificates = true, now = day() } = {}) {
  const tier = (SETS[set] ?? SETS.standard).tier;
  const proofs = certificates ? (s.documents ?? []).filter((d) => isValidProof(d, now)) : [];
  const proofOf = (id) => proofs.find((d) => PROOFS[d.kind]?.covers.includes(id));
  const asked = SUPPLIER_QUESTIONS.filter((q) => q.tier >= tier && (!q.when || q.when(s)));
  return {
    // The text is kept with the questionnaire: a later version of CYPHER-Risk may word a question differently.
    questions: [...asked.filter((q) => !proofOf(q.id)).map(({ id, text }) => ({ id, text })), ...extra.map((text, i) => ({ id: `own-${i + 1}`, text }))],
    covered: asked.filter((q) => proofOf(q.id)).map((q) => ({ id: q.id, text: q.text, proof: proofOf(q.id).name })),
  };
}
export const themeOf = (id) => byId.get(id)?.theme ?? null;
/** The text of a finding, for the answer that led to it. */
export function findingText(q, v, t = EN) {
  const subject = byId.get(q.id)?.subject;
  if (!subject) return t(q.text);
  return v === 'partial' ? t('Only partly in place: {subject}', { subject: t(subject) }) : t('Missing: {subject}', { subject: t(subject) });
}
export const weightOf = (id) => byId.get(id)?.weight ?? 2;
export const controlsOf = (id) => (byId.get(id)?.controls ?? []).filter((c) => controlById.has(c));

/** Questions grouped by theme, the user's own ones last: [{ id, label, questions }]. */
export function byTheme(questions, t = EN) {
  const groups = Object.entries(THEMES).map(([id, label]) => ({ id, label: t(label), questions: questions.filter((q) => themeOf(q.id) === id) }));
  return [...groups, { id: 'own', label: t('Other questions'), questions: questions.filter((q) => !themeOf(q.id)) }].filter((g) => g.questions.length);
}

/** What counts for one question: the reviewer's judgment, else what the supplier said. */
export const verdict = (a, id) => a.review?.[id]?.a || a.answers?.[id]?.a || '';

/** { score: 0 to 1 or null, answered, total, yes, partial, no, na }; an unanswered question counts as a no. */
export function scoreOf(a) {
  const out = { score: null, answered: 0, total: a.questions.length, yes: 0, partial: 0, no: 0, na: 0 };
  let sum = 0;
  let max = 0;
  for (const q of a.questions) {
    const v = verdict(a, q.id);
    if (v) {
      out.answered++;
      out[v]++;
    }
    if (v === 'na') continue;
    max += weightOf(q.id);
    sum += weightOf(q.id) * (ANSWERS[v]?.value ?? 0);
  }
  if (out.answered && max) out.score = sum / max;
  return out;
}

// ---------- findings ----------
export const SEVERITIES = { high: { label: N_('High'), color: '#b42318', days: 30 }, medium: { label: N_('Medium'), color: '#b26a00', days: 90 }, low: { label: N_('Low'), color: '#5b6472', days: 180 } };
export const FINDING_STATES = { open: { label: N_('To fix'), color: '#b42318' }, doing: { label: N_('Being fixed'), color: '#1d5fc4' }, done: { label: N_('Fixed and checked'), color: '#2e7d32' }, accepted: { label: N_('Accepted as is'), color: '#5b6472' } };
export const isOpenFinding = (f) => f.status === 'open' || f.status === 'doing';

const SEVERITY_AT = (weight, v) => (v === 'no' ? (weight >= 3 ? 'high' : weight === 2 ? 'medium' : 'low') : weight >= 3 ? 'medium' : 'low');
/** What the answers give as findings, the most serious first. */
export function proposedFindings(a, t = EN) {
  const rank = Object.keys(SEVERITIES);
  return a.questions
    .map((q) => ({ q, v: verdict(a, q.id) || 'no' }))
    .filter((x) => x.v === 'no' || x.v === 'partial')
    .map(({ q, v }) => {
      const severity = SEVERITY_AT(weightOf(q.id), v);
      return { question: q.id, text: findingText(q, v, t), answer: a.answers?.[q.id]?.a || a.review?.[q.id]?.a ? v : '', severity, controls: controlsOf(q.id), due: day(SEVERITIES[severity].days) };
    })
    .sort((x, y) => rank.indexOf(x.severity) - rank.indexOf(y.severity));
}

/**
 * What open findings change in one risk: treatment actions that count on a control the supplier does not have in
 * place no longer lower it. Returns { controls, residual, result, worse } or null when the risk does not count on
 * them; `residual` is the estimate without those actions, `worse` says it is above the current level.
 */
export function effectOn(risk, method, findings) {
  const weak = new Set(findings.filter(isOpenFinding).flatMap((f) => f.controls ?? []));
  const live = (risk.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled');
  const hit = live.filter((a) => weak.has(a.control));
  if (!hit.length || !risk.inherent_result?.band) return null;
  const residual = estimateResidual(method, risk.inherent, live.filter((a) => !weak.has(a.control)));
  const result = assess(method, residual, { seed: risk.id });
  const pos = (r) => bandsOf(method).findIndex((b) => b.id === r?.band?.id);
  return { controls: [...new Set(hit.map((a) => a.control))], residual, result, worse: Boolean(result.complete ?? result.band) && pos(result) > pos(currentResult(risk)) };
}

// ---------- decision ----------
export const DECISIONS = { approved: { label: N_('Approved'), color: '#2e7d32' }, conditional: { label: N_('Approved with conditions'), color: '#b26a00' }, refused: { label: N_('Refused'), color: '#b42318' } };
export const MAX_APPROVAL_DAYS = 1100; // about three years
/** Where the approval of a supplier stands: { state: 'none' | 'requested' | 'expired' or a decision, d }. */
export function approvalOf(s, now = day()) {
  const d = s.decisions?.[0] ?? null;
  if (s.request && !s.request.closed) return { state: 'requested', d };
  if (!d) return { state: 'none', d };
  if (d.state !== 'refused' && d.until && d.until < now) return { state: 'expired', d };
  return { state: d.state, d };
}
export const APPROVAL_STATES = { none: { label: N_('No decision'), color: '#5b6472' }, requested: { label: N_('Waiting for a decision'), color: '#1d5fc4' }, expired: { label: N_('Approval expired'), color: '#b42318' }, ...DECISIONS };

/** Where a questionnaire stands. */
export const ASSESSMENT_STATES = { sent: { label: N_('Waiting for the answers'), color: '#1d5fc4' }, late: { label: N_('Answers late'), color: '#b42318' }, answered: { label: N_('To review'), color: '#b26a00' }, closed: { label: N_('Completed'), color: '#2e7d32' } };
export const assessmentState = (a, now = day()) => (a.status === 'sent' && a.due && a.due < now ? 'late' : a.status);
export const lastCompleted = (s) => (s.assessments ?? []).filter((a) => a.status === 'closed').sort((a, b) => b.closed_at.localeCompare(a.closed_at))[0] ?? null;
