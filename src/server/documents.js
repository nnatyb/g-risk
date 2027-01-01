// The documents a register gives: the report as a page (HTML) or a Word file, and the Excel workbook.
// A job holds everything needed and no connection to the database, so a long one runs in a worker thread and the
// server keeps answering meanwhile.
import { Worker } from 'node:worker_threads';
import { makeT, N_ } from '../core/i18n.js';
import { formatScore, currentResult, registerStats, resultOf } from '../core/stats.js';
import { isMoneyModel } from '../core/engine.js';
import { currencyOf } from '../core/money.js';
import { categoryById, CONTROL_TYPES } from '../core/kb/index.js';
import { ACCEPTANCE_STATES } from '../core/acceptance.js';
import { COMPLIANCE_STATES, TEST_RESULTS } from '../core/compliance.js';
import { INDICATOR_STATES, indicatorState } from '../core/indicators.js';
import { APPROVAL_STATES, FINDING_STATES, SEVERITIES, approvalOf, lastCompleted } from '../core/questionnaire.js';
import { INCIDENT_STATES, recentIncidents, sharedAmong } from '../core/supplierlife.js';
import { EXIT_PLANS, TIERS, byTier, contractState, supplierGaps } from '../core/suppliers.js';
import { worksheets } from '../core/worksheets.js';
import { brandText, madeWith, renderReport, sanitizeBranding, wordFont } from './report.js';
import { docxFromHtml, DOCX_TYPE } from './docx.js';
import { workbook, XLSX_TYPE } from './xlsxwrite.js';

const STATUS = { open: N_('Open'), 'in treatment': N_('In treatment'), monitoring: N_('Monitoring'), accepted: N_('Accepted'), closed: N_('Closed') };
const ACTION_STATUS = { planned: N_('Planned'), 'in progress': N_('In progress'), done: N_('Done'), cancelled: N_('Cancelled') };
const lines = (xs) => xs.filter(Boolean).join('\n');

// ---------- Excel ----------
/** The Statement of Applicability of one framework as a sheet. tests: the last test of each control. */
export function applicabilitySheet(f, tests, t) {
  return {
    name: f.name,
    title: t('Statement of Applicability — {framework}', { framework: f.name }),
    note: [t('{n} of {total} items apply.', { n: f.inScope, total: f.total }), f.score === null ? '' : t('In place: {share}.', { share: t.num(f.score / 100, { style: 'percent' }) })].filter(Boolean).join(' '),
    columns: [[t('Item'), 10], [t('Title'), 44], [t('Applicable'), 11], [t('Justification'), 40], [t('State'), 17], [t('Controls'), 40], [t('Risks treated'), 18], [t('Last tests'), 28], [t('Notes'), 40]].map(([label, width]) => ({ label, width })),
    rows: f.groups.flatMap((g) => g.items).map((i) => [
      i.id, i.title, i.applicable ? t('Yes') : t('No'), i.applicable ? i.why : i.justification,
      { band: { label: t(COMPLIANCE_STATES[i.state].label), color: COMPLIANCE_STATES[i.state].color } },
      lines(i.byControl.map((c) => c.name)), i.refs.join(', '),
      lines(i.byControl.map((c) => (tests[c.id]?.result ? `${c.name} — ${t(TEST_RESULTS[tests[c.id].result])}, ${t.date(tests[c.id].at)}` : ''))), i.note,
    ]),
  };
}

function registerSheets({ register, risks, options }, t) {
  const m = register.methodology;
  const c = m.components;
  const money = isMoneyModel(m);
  const costs = money ? currencyOf(m) : options.currency ?? '';
  const stats = registerStats(m, risks, t);
  const phases = new Map(c.process.phases.map((p) => [p.id, p.name]));
  const treatments = new Map(c.treatment.options.map((o) => [o.id, o.label]));
  const assets = new Map((options.assets?.assets ?? []).map((a) => [a.id, a]));
  const col = (label, width = 14) => ({ label, width });
  const rating = (res, f) => {
    const v = res?.values?.[f.id];
    if (v === null || v === undefined) return '';
    return typeof v === 'object' ? `${v.min} / ${v.likely} / ${v.max}` : Math.round(v * 100) / 100;
  };
  const scoreOf = (res) => (!res ? '' : money ? { money: res.fair?.mean, currency: currencyOf(m) } : Number.isFinite(res.score) ? Math.round(res.score * 100) / 100 : formatScore(m, res, t));

  const sheets = [{
    name: t('Summary'),
    title: register.name,
    note: options.asOf ? t('Version “{name}” of {date}', { name: options.asOf.name, date: t.date(options.asOf.at) }) : t.date(new Date().toISOString()),
    columns: [col(t('Figure'), 46), col(t('Value'), 40)],
    rows: [
      [t('Methodology'), m.name], [t('Risks'), stats.total],
      ...(stats.aboveAppetite === null ? [] : [[t('Above appetite'), stats.aboveAppetite]]),
      [t('With a treatment decision'), stats.withTreatment], [t('Reviews overdue'), stats.overdueReviews],
      ...(stats.totalExposure ? [[t('Current annualized loss exposure'), { money: stats.totalExposure.residual, currency: currencyOf(m) }]] : []),
      ...c.levels.bands.map((b) => [t('Risks now at level {level}', { level: b.label }), risks.filter((r) => currentResult(r)?.band?.id === b.id).length]),
      ...(options.compliance ?? []).map((f) => [t('{framework}: in place', { framework: f.name }), { percent: f.score === null ? NaN : f.score / 100 }]),
      ...(register.scope ? [[t('Scope & context'), register.scope]] : []),
    ],
  }, {
    name: t('Risk register'),
    columns: [
      col(t('Ref'), 9), col(t('Title'), 36), col(t('Category'), 18), col(t('Status')), col(t('Owner'), 18), col(t('Process phase'), 18), col(t('Next review'), 12),
      ...(assets.size ? [col(t('Assets'), 26)] : []),
      ...c.fields.map((f) => col(f.label, f.type === 'textarea' ? 34 : 18)),
      ...c.factors.map((f) => col(t('Inherent: {factor}', { factor: f.label }), 13)), col(t('Inherent score'), 12), col(t('Inherent level')),
      col(t('Treatment'), 18), col(t('Treatment plan'), 34), col(t('Due'), 12),
      ...c.factors.map((f) => col(t('Residual: {factor}', { factor: f.label }), 13)), col(t('Residual score'), 12), col(t('Residual level')),
      col(t('Acceptance')), col(t('Reason for the acceptance'), 30), col(t('Accepted until'), 12), col(t('Approved by'), 18),
    ],
    rows: risks.map((r) => {
      const [ih, rs] = ['inherent', 'residual'].map((k) => resultOf(r, k));
      return [
        r.ref, r.title, r.meta?.category ? t(categoryById.get(r.meta.category)?.label ?? '') : '', STATUS[r.status] ? t(STATUS[r.status]) : r.status, r.owner, phases.get(r.stage) ?? '', { date: r.review_date },
        ...(assets.size ? [lines((r.asset_ids ?? []).map((id) => assets.get(id)).filter(Boolean).map((a) => `${a.ref} ${a.name}`))] : []),
        ...c.fields.map((f) => (f.type === 'date' ? { date: r.data?.[f.id] } : r.data?.[f.id] ?? '')),
        ...c.factors.map((f) => rating(ih, f)), scoreOf(ih), { band: ih?.band ?? null },
        treatments.get(r.treatment?.option) ?? '', r.treatment?.plan ?? '', { date: r.treatment?.due },
        ...c.factors.map((f) => rating(rs, f)), scoreOf(rs), { band: rs?.band ?? null },
        ACCEPTANCE_STATES[r.acceptance?.state] ? t(ACCEPTANCE_STATES[r.acceptance.state]) : '', r.acceptance?.reason ?? '', { date: r.acceptance?.until }, r.acceptance?.state === 'approved' ? r.acceptance.decided_name ?? '' : '',
      ];
    }),
  }];
  const acts = risks.flatMap((r) => (r.treatment?.actions ?? []).map((a) => [r, a]));
  if (acts.length) {
    sheets.push({
      name: t('Actions'),
      columns: [col(t('Ref'), 9), col(t('Risk'), 32), col(t('Action'), 44), col(t('Type'), 14), col(t('Owner'), 18), col(t('Due'), 12), col(t('Status'), 13), col(t('Cost')), col(t('Done by'), 18), col(t('Done on'), 12), col(t('Checked by'), 18), col(t('Checked on'), 12), col(t('Notes'), 36)],
      rows: acts.map(([r, a]) => [r.ref, r.title, a.title, CONTROL_TYPES[a.type] ? t(CONTROL_TYPES[a.type]) : '', a.owner ?? '', { date: a.due }, ACTION_STATUS[a.status] ? t(ACTION_STATUS[a.status]) : a.status, { money: a.cost, currency: costs }, a.done_name ?? '', { date: a.done_at }, a.check?.ok ? a.check.name : '', { date: a.check?.ok ? a.check.at : '' }, a.note ?? '']),
    });
  }
  if (options.suppliers?.length) {
    const refs = new Map(risks.map((r) => [r.id, r.ref]));
    const now = options.asOf?.at.slice(0, 10);
    sheets.push({
      name: t('Suppliers'),
      columns: [col(t('Ref'), 9), col(t('Supplier'), 28), col(t('Tier'), 12), col(t('Person in charge'), 18), col(t('Services and data that depend on it'), 40), col(t('Risks'), 16), col(t('Approval'), 20), col(t('Valid until'), 12), col(t('Questionnaire'), 13), col(t('Exit plan'), 20), col(t('Alternative'), 24), col(t('Next review'), 12), col(t('Next contract date'), 12), col(t('Needs attention'), 44)],
      rows: [...options.suppliers].sort(byTier).map((s) => [
        s.ref, s.name, { band: TIERS[s.tier] ? { label: t(TIERS[s.tier].label), color: TIERS[s.tier].color } : null }, s.owner, lines([...new Set(s.services)]), s.risks.map((id) => refs.get(id)).filter(Boolean).join(', '),
        t(APPROVAL_STATES[approvalOf(s, now).state].label), { date: approvalOf(s, now).d?.until }, { percent: lastCompleted(s)?.result.score ?? null }, t(EXIT_PLANS[s.exit_plan] ?? EXIT_PLANS.none), s.alternative ?? '', { date: s.review_date }, { date: s.contracts.map((x) => contractState(x, { now })).filter((x) => x.decide && x.state !== 'ended').map((x) => x.decide).sort()[0] },
        lines(supplierGaps(s, t, now).map((g) => g.text)),
      ]),
    });
    const went = options.suppliers.flatMap((s) => recentIncidents(s, now).map((x) => [s, x]));
    if (went.length) sheets.push({
      name: t('Supplier incidents'),
      columns: [col(t('Supplier'), 28), col(t('Incident'), 50), col(t('Severity'), 12), col(t('Date'), 12), col(t('The supplier told us on'), 16), col(t('Resolved on'), 12), col(t('State'), 14)],
      rows: went.map(([s, x]) => [s.name, x.title, { band: { label: t(SEVERITIES[x.severity].label), color: SEVERITIES[x.severity].color } }, { date: x.date }, { date: x.told }, { date: x.end }, t(INCIDENT_STATES[x.status].label)]),
    });
    const subs = options.suppliers.flatMap((s) => (s.subcontractors ?? []).map((x) => [s, x]));
    if (subs.length) sheets.push({
      name: t('Subcontractors'),
      columns: [col(t('Supplier'), 28), col(t('Subcontractor'), 28), col(t('Role'), 34), col(t('Country'), 16), col(t('Cannot work without it'), 14), col(t('Sees our data'), 12)],
      rows: subs.map(([s, x]) => [s.name, x.name, x.service, x.country, x.key ? t('Yes') : t('No'), x.data ? t('Yes') : t('No')]),
    });
    const shared = sharedAmong(options.suppliers.map((s) => ({ ...s, services: (s.services ?? []).map((name) => ({ id: name, name })) })), t);
    if (shared.length) sheets.push({
      name: t('Hidden dependencies'),
      columns: [col(t('Company or country'), 30), col(t('Suppliers'), 60), col(t('Services and data that depend on it'), 40)],
      rows: shared.map((g) => [g.name, lines(g.suppliers.map((s) => `${s.name} (${s.how.join(', ')})`)), lines(g.services)]),
    });
    const found = options.suppliers.flatMap((s) => (s.findings ?? []).map((f) => [s, f]));
    if (found.length) sheets.push({
      name: t('Supplier findings'),
      columns: [col(t('Supplier'), 28), col(t('Finding'), 60), col(t('Severity'), 12), col(t('State'), 20), col(t('Person in charge'), 20), col(t('Due'), 12)],
      rows: found.map(([s, f]) => [s.name, f.text, { band: { label: t(SEVERITIES[f.severity].label), color: SEVERITIES[f.severity].color } }, t(FINDING_STATES[f.status].label), f.owner ?? '', { date: f.due }]),
    });
  }
  for (const w of worksheets(m, risks, t)) sheets.push({ ...w, columns: w.columns.map((x) => col(x.label, Math.max(6, Math.round(x.width * 1.6)))) });
  for (const f of options.compliance ?? []) sheets.push(applicabilitySheet(f, options.tests ?? {}, t));
  if (options.indicators?.length) {
    const refs = new Map(risks.map((r) => [r.id, r.ref]));
    sheets.push({
      name: t('Indicators'),
      columns: [col(t('Indicator'), 40), col(t('Risk'), 9), col(t('Value'), 12), col(t('Unit'), 10), col(t('Date'), 12), col(t('State')), col(t('To watch from'), 12), col(t('Alert from'), 12), col(t('Person in charge'), 18)],
      rows: options.indicators.map((i) => {
        const s = indicatorState(i);
        return [i.name, refs.get(i.risk_id) ?? '', s.last?.value ?? '', i.unit ?? '', { date: s.last?.day }, { band: { label: t(INDICATOR_STATES[s.state].label), color: INDICATOR_STATES[s.state].color } }, i.warn, i.alert, i.owner_name ?? ''];
      }),
    });
  }
  return sheets;
}

// ---------- a job ----------
const dateFormat = (lang) => (lang === 'fr' ? 'dd/mm/yyyy' : 'yyyy-mm-dd');

/** job: { format: 'html' | 'docx' | 'xlsx' | 'soa', register, risks, branding, options } -> { body, type } */
export async function makeDocument(job) {
  const { options } = job;
  const t = makeT(options.lang);
  const b = sanitizeBranding(job.branding);
  const made = madeWith(b, t);
  const look = { primary: b.primaryColor, dateFormat: dateFormat(options.lang), made: made?.text };
  if (job.format === 'soa') return { body: workbook(options.compliance.map((f) => applicabilitySheet(f, options.tests ?? {}, t)), look), type: XLSX_TYPE };
  if (job.format === 'xlsx') return { body: workbook(registerSheets(job, t), look), type: XLSX_TYPE };
  const html = await renderReport({ ...job, options: { ...options, mapText: job.format === 'docx' } });
  if (job.format !== 'docx') return { body: html, type: 'text/html; charset=utf-8' };
  const title = `${options.title || brandText(b, 'reportTitle', t)} — ${job.register.name}`;
  const footer = [brandText(b, 'classification', t), brandText(b, 'orgName', t), b.footer].filter(Boolean).join(' · ');
  return { body: docxFromHtml(html, { title, lang: options.lang, primary: b.primaryColor, accent: b.accentColor, font: wordFont(b.font), footer, made }), type: DOCX_TYPE };
}

const LONG = 80; // risks from which a document is made beside the server
const MAX_WORKERS = 2;
let running = 0;
const queue = [];

/** Makes a document; a long one in a worker thread. knowledge: library packs the thread has to load as well. */
export async function produce(job, knowledge = []) {
  if (job.risks.length < LONG) return makeDocument(job);
  if (running >= MAX_WORKERS) await new Promise((r) => queue.push(r));
  running++;
  try {
    return await new Promise((resolve, reject) => {
      const w = new Worker(new URL('./document-worker.js', import.meta.url), { workerData: { job, knowledge }, env: {} });
      let settled = false;
      const end = (fn) => (x) => {
        if (settled) return;
        settled = true;
        fn(x);
      };
      w.on('message', end((m) => (m.error ? reject(new Error(m.error)) : resolve({ type: m.type, body: typeof m.body === 'string' ? m.body : Buffer.from(m.body) }))));
      w.on('error', end(reject));
      w.on('exit', end((code) => reject(new Error(`The document could not be made (code ${code})`))));
    });
  } finally {
    running--;
    queue.shift()?.();
  }
}
