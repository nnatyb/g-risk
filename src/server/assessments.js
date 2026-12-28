// Requests, questionnaires, findings, certificates and decisions about suppliers: what is stored, and what the
// findings change in the risks tied to the supplier.
import crypto from 'node:crypto';
import { HttpError } from './http.js';
import { cleanRisk } from './services.js';
import { cleanAnswers, cleanRespondent } from './questionnairefile.js';
import { ANSWERS, DECISIONS, FINDING_STATES, MAX_APPROVAL_DAYS, PROOFS, SETS, SEVERITIES, chooseQuestions, effectOn, scoreOf, setFor } from '../core/questionnaire.js';
import { restoredLife } from './supplierlife.js';
import { actionFor, controlById } from '../core/kb/index.js';
import { currentResult } from '../core/stats.js';
import { makeT, normalizeLang } from '../core/i18n.js';

export const str = (v, n) => String(v ?? '').trim().slice(0, n);
export const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? '') && !Number.isNaN(Date.parse(v)) ? v : '');
const pick = (v, map, def = '') => (Object.hasOwn(map, String(v)) ? String(v) : def);
const list = (x, n) => (Array.isArray(x) ? x.slice(0, n) : []);
const idOf = (v) => (/^[\w-]{1,80}$/.test(v ?? '') ? v : crypto.randomUUID());
const UUID = /^[0-9a-f-]{36}$/;
const inDays = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const EXTRA = 40;

/** A new questionnaire for a supplier. `s` comes from Suppliers.get(): it has the tier and the certificates. */
export function newAssessment(s, b, user) {
  const set = pick(b.set, SETS, setFor(s.tier));
  const extra = list(b.extra, EXTRA).map((x) => str(x, 500)).filter(Boolean);
  const { questions, covered } = chooseQuestions(s, { set, extra, certificates: b.certificates !== false });
  if (!questions.length) throw new HttpError(400, 'No question is left to ask');
  return {
    id: crypto.randomUUID(), supplier_id: s.id, status: 'sent', set, lang: normalizeLang(b.lang) ?? 'en', due: day(b.due), message: str(b.message, 3000), tier: s.tier,
    questions, covered, answers: {}, review: {}, respondent: null, created_by: user?.id ?? null, by: user?.display_name ?? '',
  };
}

export function cleanReview(questions, input) {
  const out = {};
  for (const q of questions) {
    const x = input && Object.hasOwn(input, q.id) ? input[q.id] : null;
    const a = pick(x?.a, ANSWERS);
    const note = str(x?.note, 2000);
    if (a || note) out[q.id] = { a, note };
  }
  return out;
}

/** What lists and pages need to know about a questionnaire, without its questions. */
export function assessmentBrief(a) {
  const { questions, covered, answers, review, message, ...x } = a;
  return { ...x, covered: (covered ?? []).length, result: scoreOf(a) };
}

export function cleanFinding(b, existing = {}) {
  const v = (k) => b[k] ?? existing?.[k];
  const text = str(v('text'), 500);
  if (!text) throw new HttpError(400, 'Describe what is to be fixed');
  const severity = pick(v('severity'), SEVERITIES, 'medium');
  const status = pick(v('status'), FINDING_STATES, 'open');
  const reason = str(v('reason'), 2000);
  if (status === 'accepted' && !reason) throw new HttpError(400, 'Say why this is accepted as it is');
  return {
    id: existing?.id ?? crypto.randomUUID(), supplier_id: existing?.supplier_id, created_at: existing?.created_at,
    assessment_id: existing?.assessment_id ?? null, question: existing?.question ?? '', condition: Boolean(existing?.condition), risk_ids: existing?.risk_ids ?? [],
    text, severity, status, reason: status === 'accepted' ? reason : '',
    controls: [...new Set(list(v('controls'), 10).map(String))].filter((c) => controlById.has(c)),
    due: day(v('due')) || (existing?.id ? '' : inDays(SEVERITIES[severity].days)), note: str(v('note'), 4000),
    closed_at: existing?.closed_at ?? '', closed_by: existing?.closed_by ?? '',
  };
}

export function cleanDocument(b, existing = {}) {
  const v = (k) => b[k] ?? existing?.[k];
  const name = str(v('name'), 200);
  if (!name) throw new HttpError(400, 'Give this document a name');
  return {
    id: existing?.id ?? crypto.randomUUID(), kind: pick(v('kind'), PROOFS, 'other'), name, until: day(v('until')), note: str(v('note'), 2000),
    ...(existing?.file ? { file: existing.file, filename: existing.filename, size: existing.size, sha256: existing.sha256 } : {}), at: existing?.at ?? new Date().toISOString().slice(0, 10), by: existing?.by ?? '',
  };
}

export function cleanDecision(b, s, user) {
  const state = pick(b.state, DECISIONS);
  if (!state) throw new HttpError(400, 'Choose a decision');
  const reason = str(b.reason, 4000);
  if (!reason) throw new HttpError(400, 'Give the reason for the decision');
  const until = state === 'refused' ? '' : day(b.until);
  if (state !== 'refused' && (!until || until <= inDays(0))) throw new HttpError(400, 'Choose until when the approval holds');
  if (until > inDays(MAX_APPROVAL_DAYS)) throw new HttpError(400, 'An approval holds for three years at most');
  const conditions = state === 'conditional' ? list(b.conditions, 20).map((c) => ({ text: str(c?.text ?? c, 500), due: day(c?.due) })).filter((c) => c.text) : [];
  if (state === 'conditional' && !conditions.length) throw new HttpError(400, 'Write at least one condition');
  const last = s.assessments.filter((a) => a.status === 'closed')[0];
  return {
    id: crypto.randomUUID(), state, reason, until, conditions, at: new Date().toISOString(), by: user.display_name, by_id: user.id, tier: s.tier, score: last?.result.score ?? null,
    open: s.findings.filter((f) => ['open', 'doing'].includes(f.status)).length,
  };
}

/** Everything of a supplier that its form does not change: kept when it is saved, checked when it is restored. */
export const KEPT = ['tier_set', 'reviews', 'request', 'decisions', 'documents', 'incidents', 'subcontractors', 'levels', 'exit_tasks', 'exit_tests', 'exit_date'];
/** What a part is before anything was entered. */
export const EMPTY = (k) => (['tier_set', 'request'].includes(k) ? null : k === 'exit_date' ? '' : []);
export function restoredParts(s, known) {
  const text = (v, n) => String(v ?? '').slice(0, n);
  const r = s.request;
  return {
    ...restoredLife(s, known),
    request: r && typeof r === 'object' ? { by_id: known(r.by_id), by: text(r.by, 200), at: text(r.at, 40), why: text(r.why, 4000), needed_by: day(r.needed_by), closed: Boolean(r.closed) } : null,
    decisions: list(s.decisions, 50).filter((d) => Object.hasOwn(DECISIONS, d?.state ?? '')).map((d) => ({
      id: idOf(d.id), state: d.state, reason: text(d.reason, 4000), until: day(d.until), conditions: list(d.conditions, 20).map((c) => ({ text: text(c?.text, 500), due: day(c?.due) })), at: text(d.at, 40), by: text(d.by, 200), by_id: known(d.by_id),
      tier: Number(d.tier) || null, score: Number.isFinite(d.score) ? d.score : null, open: Number(d.open) || 0, ...(d.alone ? { alone: true } : {}),
    })),
    documents: list(s.documents, 100).filter((d) => str(d?.name, 200)).map((d) => cleanDocument(d, { id: idOf(d.id), at: day(d.at), by: text(d.by, 200), ...(UUID.test(d.file ?? '') && /^[0-9a-f]{64}$/.test(d.sha256 ?? '') ? { file: d.file, filename: text(d.filename, 200), size: Number(d.size) || 0, sha256: d.sha256 } : {}) })),
  };
}
export function restoredAssessment(a, supplierId, known) {
  if (!['sent', 'answered', 'closed'].includes(a?.status) || !UUID.test(a.id ?? '')) return null;
  const q = (x) => list(x, 200).filter((i) => /^[\w-]{1,40}$/.test(i?.id ?? '')).map((i) => ({ id: i.id, text: str(i.text, 500), ...(i.proof ? { proof: str(i.proof, 200) } : {}) }));
  const questions = q(a.questions);
  if (!questions.length) return null;
  const closed = a.status === 'closed';
  return {
    id: a.id, supplier_id: supplierId, created_at: str(a.created_at, 40) || undefined, status: a.status, set: pick(a.set, SETS, 'standard'), lang: normalizeLang(a.lang) ?? 'en', due: day(a.due), message: str(a.message, 3000), tier: Number(a.tier) || null,
    questions, covered: q(a.covered), answers: cleanAnswers(questions, a.answers), review: cleanReview(questions, a.review), respondent: a.respondent ? cleanRespondent(a.respondent) : null, created_by: known(a.created_by), by: str(a.by, 200),
    ...(a.answered_at ? { answered_at: str(a.answered_at, 40) } : {}), ...(closed ? { closed_at: str(a.closed_at, 40) || new Date().toISOString(), closed_by: str(a.closed_by, 200), note: str(a.note, 4000) } : {}),
  };
}
export function restoredFinding(f, supplierId, known) {
  if (!/^[\w-]{1,80}$/.test(f?.id ?? '') || !str(f.text, 500)) return null;
  return {
    ...cleanFinding({ ...f, reason: f.reason || (f.status === 'accepted' ? '-' : '') }, {
      id: f.id, supplier_id: supplierId, created_at: str(f.created_at, 40) || undefined, assessment_id: UUID.test(f.assessment_id ?? '') ? f.assessment_id : null, question: str(f.question, 40), condition: f.condition,
      risk_ids: list(f.risk_ids, 200).map((x) => str(x, 80)), closed_at: str(f.closed_at, 40), closed_by: str(f.closed_by, 200),
    }),
    owner_id: known(f.owner_id),
  };
}

/** Risks of this supplier that count on something it does not have in place, among those the person sees. */
export function effectsOf(ctx, s, lang) {
  const t = makeT(lang);
  return s.risks.flatMap((r) => {
    const reg = ctx.localizeRegister(ctx.store.getRegister(r.register_id), lang);
    const risk = ctx.localizeRisk(ctx.store.getRisk(r.id), reg.methodology);
    const x = effectOn(risk, reg.methodology, s.findings);
    if (!x) return [];
    return [{ risk: r, controls: x.controls.map((c) => t(controlById.get(c).name)), findings: s.findings.filter((f) => ['open', 'doing'].includes(f.status) && f.controls.some((c) => x.controls.includes(c))).map((f) => ({ id: f.id, text: f.text, planned: f.risk_ids.includes(r.id) })), now: currentResult(risk)?.band ?? null, then: x.result?.band ?? null, worse: x.worse, residual: x.residual }];
  });
}

/** A treatment action asking the supplier to fix a finding. */
export function fixAction(f, s, option, t) {
  const control = f.controls.map((c) => controlById.get(c)).find(Boolean) ?? controlById.get('tp-monitoring');
  return actionFor(control, option, t, { title: str(t('{supplier} to fix: {finding}', { supplier: s.name, finding: f.text }), 300), owner_id: f.owner_id, due: f.due });
}

/** A new risk that describes a finding, in the words of the register's methodology. */
export function riskFromFinding(ctx, f, s, reg, user, t) {
  const fields = reg.methodology.components.fields;
  const place = (ids) => fields.find((x) => ids.includes(x.id) && x.type !== 'select');
  const data = {};
  const about = place(['description', 'strategic_scenario', 'area_of_concern', 'event', 'threat_event', 'failure_mode', 'top_event', 'feared_event']) ?? fields.find((x) => x.type === 'textarea');
  if (about) data[about.id] = `${t('Supplier: {name}', { name: `${s.ref} ${s.name}` })}\n${f.text}${f.note ? `\n${f.note}` : ''}`;
  const weak = place(['vulnerability']);
  if (weak && weak !== about) data[weak.id] = f.text;
  return cleanRisk(ctx.store, { title: `${s.name}: ${f.text}`.slice(0, 300), data, owner_id: null, meta: { category: 'third-party' }, treatment: { actions: [ownedBy(ctx, reg, fixAction(f, s, '', t))] } }, null, reg, { sees: ctx.visibility.seer(user), actor: user });
}

/** An action can only belong to someone who can open its register; otherwise it starts without a person in charge. */
export const ownedBy = (ctx, reg, action) => ({ ...action, owner_id: action.owner_id && ctx.store.registerUserIds(reg.id).includes(action.owner_id) ? action.owner_id : null });
