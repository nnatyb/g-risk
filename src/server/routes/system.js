// System information, branding, AI, exports, reports, backup and restore.
import { cleanContract, cleanSupplier } from '../suppliers.js';
import { restoredAssessment, restoredFinding, restoredParts } from '../assessments.js';
import { TIERS } from '../../core/suppliers.js';
import { makeT, normalizeLang, localize, L, N_ } from '../../core/i18n.js';
import { cleanTech, WEAKNESS_STATUSES } from '../vulnservice.js';
import { validKey } from '../../core/kb/analysis.js';
import { categoryById } from '../../core/kb/index.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { HttpError, rawResponse } from '../http.js';
import { csvFile } from '../csv.js';
import { validateMethodology } from '../../core/validate.js';
import { normalizeAssetConfig } from '../../core/assets.js';
import { registerStats, topRisks, currentResult, resultOf, formatScore } from '../../core/stats.js';
import { sanitizeBranding, DEFAULT_BRANDING } from '../report.js';
import { produce } from '../documents.js';
import { answersOf, complianceOf } from '../../core/compliance.js';
import { frameworkById, localFramework, packs, textOf } from '../../core/libraries.js';
import { AGENTS } from '../../core/agents.js';
import { PROVIDERS, DEFAULT_AI, TASKS, publicAiSettings, buildRequest, runTask, chooseAi, connectedAis } from '../ai.js';
import { cleanRisk, cleanTranslations, inLanguage, scoreRisk, assetRegisterView } from '../services.js';
import { DEFAULT_COMPARISON, cleanComparison } from '../../core/money.js';
import { ACCEPTANCE_STATES, END_REASONS } from '../../core/acceptance.js';
import { sameServer } from '../net.js';
import { DEFAULT_MAIL, cleanMail, publicMail } from '../mail.js';
import { GLOBAL_ROLES } from '../iam/iam.js';
import { SECRET_FIELDS, cleanProviderConfig } from './admin.js';
import { cleanSource, restoredConnection, withoutSecrets } from '../assetsync.js';
import { connectorById } from '../../core/connectors.js';
import { logTargetById, EVENT_CATEGORIES, SEVERITIES } from '../../core/eventlog.js';
import { APP_NAME } from '../../core/app.js';
import { databaseFile } from '../legacy.js';

const ACTION_STATUS_LABEL = { planned: N_('Planned'), 'in progress': N_('In progress'), done: N_('Done'), cancelled: N_('Cancelled') };

function registerCsv(reg, risks, t, assets = null) {
  const m = reg.methodology;
  const c = m.components;
  const phases = Object.fromEntries(c.process.phases.map((p) => [p.id, p.name]));
  const treatments = Object.fromEntries(c.treatment.options.map((o) => [o.id, o.label]));
  const fv = (res, f) => {
    const v = res?.values?.[f.id];
    if (v === null || v === undefined) return '';
    if (typeof v === 'object') return `${v.min} / ${v.likely} / ${v.max}`;
    return Number.isInteger(v) ? v : v.toFixed(2);
  };
  const header = [
    t('Ref'), t('Title'), t('Category'), t('Status'), t('Owner'), t('Process phase'), t('Next review'),
    ...(assets ? [t('Assets')] : []),
    ...c.fields.map((f) => f.label),
    ...c.factors.map((f) => t('Inherent: {factor}', { factor: f.label })), t('Inherent score'), t('Inherent level'),
    t('Treatment'), t('Treatment plan'), t('Treatment actions'), t('Action owner'), t('Due'), t('Cost'),
    ...c.factors.map((f) => t('Residual: {factor}', { factor: f.label })), t('Residual score'), t('Residual level'),
    t('Acceptance'), t('Reason for the acceptance'), t('Accepted until'), t('Approved by'),
  ];
  const rows = risks.map((r) => {
    const ih = resultOf(r, 'inherent');
    const rs = resultOf(r, 'residual');
    return [
      r.ref, r.title, r.meta?.category ? t(categoryById.get(r.meta.category)?.label ?? '') : '', r.status, r.owner, phases[r.stage] ?? r.stage, r.review_date,
      ...(assets ? [(r.asset_ids ?? []).map((id) => assets.get(id)).filter(Boolean).map((a) => `${a.ref} ${a.name}`).join('; ')] : []),
      ...c.fields.map((f) => r.data?.[f.id] ?? ''),
      ...c.factors.map((f) => fv(ih, f)), ih ? formatScore(m, ih, t) : '', ih?.band?.label ?? '',
      treatments[r.treatment?.option] ?? '', r.treatment?.plan ?? '', (r.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled').map((a) => `${a.title} (${t(ACTION_STATUS_LABEL[a.status] ?? a.status)}${a.owner ? `, ${a.owner}` : ''}${a.due ? `, ${a.due}` : ''})`).join('; '), r.treatment?.owner ?? '', r.treatment?.due ?? '', r.treatment?.cost ?? '',
      ...c.factors.map((f) => fv(rs, f)), rs ? formatScore(m, rs, t) : '', rs?.band?.label ?? '',
      ACCEPTANCE_STATES[r.acceptance?.state] ? t(ACCEPTANCE_STATES[r.acceptance.state]) : '', r.acceptance?.reason ?? '', r.acceptance?.until ?? '', r.acceptance?.state === 'approved' ? r.acceptance.decided_name ?? '' : '',
    ];
  });
  return csvFile([header, ...rows], t);
}

const LANG_NAMES = { en: 'English', fr: 'French (France)' };
const fileSafe = (s) => String(s).replace(/[^\w.-]+/g, '_').slice(0, 80);

// An analysis map from a backup: valid items only, votes of people who exist here.
function restoredAnalysis(a, known) {
  const nodes = {};
  for (const [k, n] of Object.entries(a.nodes ?? {}).slice(0, 600)) if (validKey(k) && n && typeof n === 'object') nodes[k] = { on: Boolean(n.on), by: known(n.by), at: String(n.at ?? ''), ...(n.label ? { label: String(n.label).slice(0, 160) } : {}), ...(n.remark ? { remark: String(n.remark).slice(0, 1000) } : {}) };
  const votes = {};
  for (const [k, v] of Object.entries(a.votes ?? {}).slice(0, 600)) {
    const ids = [...new Set(Object.keys(v ?? {}).map(known).filter(Boolean))];
    if (validKey(k) && ids.length) votes[k] = Object.fromEntries(ids.map((id) => [id, 1]));
  }
  return { nodes, votes, ...(a.lines && typeof a.lines === 'object' ? { lines: a.lines } : {}), ...(a.included ? { included: a.included } : {}) };
}

// The acceptance of a risk from a backup: known fields only, names kept as they were written.
function restoredAcceptance(a, known) {
  if (!Object.hasOwn(ACCEPTANCE_STATES, a?.state ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(a.until ?? '') || !Number.isInteger(a.level?.rank)) return null;
  const s = (v, n) => String(v ?? '').slice(0, n);
  return {
    state: a.state, reason: s(a.reason, 4000), until: a.until, note: s(a.note, 2000),
    level: { id: s(a.level.id, 100), label: s(a.level.label, 100), rank: a.level.rank, of: Number(a.level.of) || 0 },
    requested_by: known(a.requested_by), requested_name: s(a.requested_name, 200), requested_at: s(a.requested_at, 40), approver_id: known(a.approver_id),
    ...(a.decided_at ? { decided_by: known(a.decided_by), decided_name: s(a.decided_name, 200), decided_at: s(a.decided_at, 40), ...(a.self ? { self: true } : {}) } : {}),
    ...(a.ended_at ? { ended_at: s(a.ended_at, 40), ended_reason: Object.hasOwn(END_REASONS, a.ended_reason ?? '') ? a.ended_reason : 'revoked' } : {}),
  };
}

export function systemRoutes(router, ctx) {
  const { store, config } = ctx;
  const A = { auth: 'admin' };

  router.get('/api/health', { auth: 'none' }, () => ({ ok: true, name: APP_NAME, version: ctx.pkg.version }));

  router.get('/api/system', A, ({ req, auth }) => {
    const t = makeT(ctx.lang(req, auth));
    const dbFile = databaseFile(config.dataDir);
    const ai = { ...DEFAULT_AI, ...store.getSetting('ai', {}) };
    const outbound = [];
    const mail = store.getSetting('mail', {});
    if (mail?.enabled && mail.host) outbound.push({ purpose: t('Mail server — sends notifications by email'), url: `smtp://${mail.host}:${mail.port}` });
    for (const x of connectedAis(ai)) outbound.push({ purpose: t('AI provider — only when someone clicks an AI action'), url: buildRequest(x, TASKS.testConnection(), { mask: true }).url });
    for (const p of store.listProviders().filter((x) => x.enabled)) {
      if (p.type === 'ldap') outbound.push({ purpose: t('Directory sign-in ({name})', { name: p.name }), url: p.config.url });
      else if (p.type === 'saml') outbound.push({ purpose: t('Single sign-on ({name}) — browsers are redirected there to sign in; the server itself does not connect', { name: p.name }), url: p.config.ssoUrl });
      else outbound.push({ purpose: t('Single sign-on ({name}) — server fetches keys and tokens; browsers are redirected there to sign in', { name: p.name }), url: p.config.issuer });
    }
    const hub = ctx.hub.get();
    if (hub) outbound.push({ purpose: t('GRC Hub ({name}) — receives the registers people send to it', { name: hub.organisation?.name ?? '' }), url: hub.url });
    for (const s of store.listAssetSources().filter((x) => x.enabled)) {
      const purpose = t('Asset platform ({name}) — CYPHER-Risk reads assets from it', { name: s.name });
      for (const url of [s.config.url, ...(connectorById.get(s.kind)?.extraHosts ?? [])]) outbound.push({ purpose, url });
    }
    for (const x of store.listLogTargets().filter((y) => y.enabled && y.kind !== 'file')) outbound.push({ purpose: t('Log server ({name}) — receives the events', { name: x.name }), url: x.config.url || `${x.config.protocol}://${x.config.host}:${x.config.port}` });
    return {
      version: ctx.pkg.version,
      node: process.versions.node,
      sqlite: store.db.prepare('select sqlite_version() v').get().v,
      platform: `${os.type()} ${os.release()} (${process.arch})`,
      hostname: os.hostname(),
      listening: config.listenUrl,
      publicUrl: ctx.publicUrl(req),
      https: config.https,
      localOnly: ['127.0.0.1', 'localhost', '::1'].includes(config.host),
      dataDir: config.dataDir,
      care: { items: ctx.care.report().map((x) => ({ ...x, text: localize(ctx.lang(req, auth), x.text) })), since: ctx.care.startedAt, wokeAt: ctx.care.wokeAt },
      backups: { dir: ctx.backups.dir, keep: ctx.backups.keep, files: ctx.backups.list(), error: ctx.backups.lastError },
      dbSizeBytes: fs.existsSync(dbFile) ? fs.statSync(dbFile).size : 0,
      dependencies: Object.keys(ctx.pkg.dependencies ?? {}),
      outbound,
      libraries: { packs: packs.map((p) => ({ name: textOf(p.name, ctx.lang(req, auth)), version: p.version, own: p.own, counts: p.counts })), problems: ctx.libraries.problems, dir: path.join(config.dataDir, 'libraries') },
      counts: {
        users: store.countUsers(),
        registers: store.listRegisters().length,
        methodologiesBuiltin: ctx.builtins.length,
        methodologiesCustom: store.listMethodologies().length,
        identityProviders: store.listProviders().length,
        events: store.findEvents({}, { limit: 1 }).total,
      },
    };
  });

  // ----- currency, exchange rates and common scale -----
  const comparison = () => ({ ...DEFAULT_COMPARISON, ...store.getSetting('comparison', {}) });
  ctx.comparison = comparison;
  router.get('/api/settings/comparison', { auth: 'user' }, ({ auth }) => {
    const c = comparison();
    if (auth.user.role === 'admin') return c;
    // Identifiers of methodologies someone may not see stay out of the answer.
    const ids = new Set(ctx.library(auth.user).map((m) => m.id));
    return { ...c, levels: Object.fromEntries(Object.entries(c.levels).filter(([id]) => ids.has(id))) };
  });
  router.put('/api/settings/comparison', A, async ({ auth, body }) => {
    let next;
    try {
      next = cleanComparison(await body());
    } catch (e) {
      throw new HttpError(400, e.msg ?? e.message);
    }
    store.setSetting('comparison', next, auth.user.id);
    ctx.events.publish('register', {});
    return next;
  });

  // ----- branding -----
  router.get('/api/settings/branding', { auth: 'none' }, () => sanitizeBranding(store.getSetting('branding', DEFAULT_BRANDING)));
  router.put('/api/settings/branding', A, async ({ auth, body }) => {
    const b = sanitizeBranding(await body());
    store.setSetting('branding', b, auth.user.id);
    ctx.events.publish('branding', {});
    return b;
  });

  // ----- AI -----
  router.get('/api/settings/ai', ({ req, auth }) => {
    const t = makeT(ctx.lang(req, auth));
    return {
      settings: auth.user.role === 'admin' ? publicAiSettings(store.getSetting('ai', {})) : { provider: publicAiSettings(store.getSetting('ai', {})).provider },
      providers: Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [id, { ...p, label: t(p.label) }])),
    };
  });
  router.put('/api/settings/ai', A, async ({ auth, body }) => {
    const b = await body();
    const cur = { ...DEFAULT_AI, ...store.getSetting('ai', {}) };
    let keyRemoved = false;
    const connection = (x, was) => {
      if (!PROVIDERS[x.provider]) throw new HttpError(400, 'Unknown AI provider');
      if (x.baseUrl && !/^https?:\/\/[^\s]+$/i.test(x.baseUrl)) throw new HttpError(400, 'The endpoint must be an http(s) URL');
      const next = {
        provider: x.provider,
        baseUrl: String(x.baseUrl ?? '').trim(),
        model: String(x.model ?? '').trim(),
        apiKey: x.clearApiKey ? '' : typeof x.apiKey === 'string' && x.apiKey ? x.apiKey.trim() : was.apiKey,
        timeoutSec: Math.min(Math.max(Number(x.timeoutSec) || 180, 10), 900),
        refusalFallback: x.refusalFallback !== false,
      };
      // The key was given for one address: pointing CYPHER-Risk at another one must not send it there.
      if (next.apiKey && !x.apiKey && (next.provider !== was.provider || !sameServer(next.baseUrl, was.baseUrl))) {
        next.apiKey = '';
        keyRemoved = true;
      }
      return next;
    };
    const second = b.second === undefined ? cur.second : b.second && b.second.provider !== 'none' ? connection(b.second, { ...DEFAULT_AI, ...cur.second }) : null;
    const next = {
      ...connection(b, cur),
      scope: ['page', 'all'].includes(b.scope) ? b.scope : cur.scope,
      agentsOff: Array.isArray(b.agentsOff) ? AGENTS.map((a) => a.id).filter((id) => b.agentsOff.includes(id)) : cur.agentsOff,
      second,
    };
    store.setSetting('ai', next, auth.user.id);
    return { ...publicAiSettings(next), keyRemoved };
  });

  // Ask the model to write in the language the person is using; field option values stay as defined.
  function aiTask(auth, b, lang) {
    const task = aiTaskFor(auth, b, lang);
    if (lang !== 'en' && !['testConnection', 'translateRisk'].includes(b.purpose)) {
      task.user += `\n\nWrite all titles and text values in ${LANG_NAMES[lang] ?? 'English'}. Keep JSON keys, ids and select-field option values exactly as given.`;
    }
    return task;
  }
  function aiTaskFor(auth, b, lang) {
    if (b.purpose === 'testConnection') {
      if (auth.user.role !== 'admin') throw new HttpError(403, 'Only administrators can test the AI connection');
      return TASKS.testConnection();
    }
    const reg = ctx.localizeRegister(ctx.registerAccess(auth, b.registerId, 'contributor').reg, lang);
    const method = reg.methodology;
    if (b.purpose === 'suggestRisks') {
      return TASKS.suggestRisks({ register: reg, methodology: method, existingTitles: store.listRisks(reg.id).map((r) => r.title), count: Math.min(Number(b.count) || 5, 15), focus: String(b.focus ?? '').slice(0, 500) });
    }
    if (b.purpose === 'draftRisk') {
      return TASKS.draftRisk({ register: reg, methodology: method, risk: { title: String(b.risk?.title ?? ''), data: b.risk?.data ?? {} } });
    }
    if (b.purpose === 'translateRisk') {
      const risk = store.getRisk(String(b.riskId ?? ''));
      if (!risk || risk.register_id !== reg.id) throw new HttpError(404, 'Risk not found');
      const texts = { title: risk.title, ...Object.fromEntries(method.components.fields.filter((f) => ['text', 'textarea'].includes(f.type) && risk.data?.[f.id]).map((f) => [f.id, risk.data[f.id]])), ...(risk.treatment?.plan ? { plan: risk.treatment.plan } : {}) };
      return TASKS.translateRisk({ texts, language: LANG_NAMES[normalizeLang(b.to)] ?? 'English' });
    }
    if (b.purpose === 'executiveSummary') {
      const risks = store.listRisks(reg.id).map((r) => ctx.localizeRisk(r, method));
      const top = topRisks(risks, 8).map((r) => ({ ref: r.ref, title: r.title, level: currentResult(r)?.band?.label, treatment: r.treatment?.option || null }));
      return TASKS.executiveSummary({ register: reg, methodology: method, stats: registerStats(method, risks), topRisks: top });
    }
    throw new HttpError(400, 'Unknown AI task');
  }

  router.post('/api/ai/preview', async ({ req, auth, body }) => {
    const b = await body();
    const task = aiTask(auth, b, ctx.lang(req, auth));
    try {
      return buildRequest(chooseAi(store.getSetting('ai', {}), b.ai), task, { mask: true });
    } catch (e) {
      throw new HttpError(400, e.msg ?? e.message);
    }
  });
  router.post('/api/ai/run', async ({ req, auth, body }) => {
    const b = await body();
    const task = aiTask(auth, b, ctx.lang(req, auth));
    try {
      return { result: await runTask(store, chooseAi(store.getSetting('ai', {}), b.ai), b.purpose, task, auth.user.id) };
    } catch (e) {
      throw new HttpError(502, e.msg ?? e.message);
    }
  });
  router.get('/api/ai/log', A, () => store.listAiLog(100));

  // ----- exports & reports -----
  // Language of a download: ?lang= chosen in the interface, otherwise the reader's language.
  const docLang = (req, auth, url) => normalizeLang(url.searchParams.get('lang')) ?? ctx.lang(req, auth);
  /** What a document is made from: the register as it stands, or one of its frozen versions (?version=). */
  function documentJob({ req, params, auth, url }, format) {
    const id = url.searchParams.get('version');
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer');
    const v = id ? ctx.loadVersion(auth, id, reg.id).v : null;
    return ctx.documentJob(reg, v, { format, lang: docLang(req, auth, url), maps: url.searchParams.get('maps') !== '0', original: url.searchParams.get('texts') === 'original' });
  }
  /** `assets`: false leaves out the asset register, which is always shown as it is today. */
  ctx.documentJob = (reg, v, { format, lang, maps = true, original = false, assets = true }) => {
    const t = makeT(lang);
    const source = v ? { ...reg, ...v.doc.register, methodology: v.doc.methodology, asset_register_id: reg.asset_register_id } : reg;
    const register = ctx.localizeRegister(source, lang);
    const other = original ? null : lang;
    const risks = (v ? v.doc.risks : store.listRisks(reg.id)).map((r) => ctx.localizeRisk(inLanguage(r, other), register.methodology));
    const answers = answersOf(v ? v.doc.compliance ?? [] : store.listCompliance(reg.id));
    const view = assets && reg.asset_register_id ? assetRegisterView(store, reg.asset_register_id) : null;
    const used = new Set(risks.flatMap((r) => r.asset_ids ?? []));
    const inUse = view?.assets.filter((a) => a.status !== 'retired') ?? [];
    return {
      format,
      register,
      risks,
      branding: store.getSetting('branding', DEFAULT_BRANDING),
      options: {
        lang,
        includeMaps: maps,
        currency: comparison().currency,
        asOf: v ? { name: v.name, at: v.created_at, sha256: v.sha256 } : null,
        compliance: (register.config?.frameworks ?? []).map((x) => frameworkById.get(x)).filter(Boolean).map((f) => complianceOf(localFramework(f, lang), answers, risks, t)),
        tests: answers.controls,
        suppliers: v ? v.doc.suppliers ?? [] : ctx.suppliers.forRegister(reg),
        indicators: v ? v.doc.indicators ?? [] : store.listIndicators(reg.id, { values: 24 }),
        assets: view
          ? {
              name: view.reg.name,
              total: inUse.length,
              covered: inUse.filter((a) => used.has(a.id)).length,
              assets: view.assets.map((a) => ({ id: a.id, ref: a.ref, name: a.name, status: a.status, typeLabel: t(view.config.types.find((x) => x.id === a.type)?.label ?? a.type), criticalityLabel: a.effective_criticality ? t(view.config.scale[a.effective_criticality - 1]?.label ?? '') : '—' })),
            }
          : null,
      },
    };
  };
  const CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";

  router.get('/api/registers/:id/export', async (call) => {
    const { auth, url } = call;
    const format = url.searchParams.get('format') ?? 'csv';
    const job = documentJob(call, 'xlsx');
    const { register: reg, risks } = job;
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'register', entityId: reg.id, action: 'export', summary: format });
    if (format === 'json') {
      return rawResponse(JSON.stringify({ generator: `${APP_NAME} ${ctx.pkg.version}`, exportedAt: new Date().toISOString(), register: reg, risks }, null, 2), 'application/json', { file: `${fileSafe(reg.name)}.json` });
    }
    if (format === 'xlsx') {
      const out = await produce(job, ctx.libraries.knowledge);
      return rawResponse(out.body, out.type, { file: `${fileSafe(reg.name)}.xlsx` });
    }
    const assets = job.options.assets;
    return rawResponse(registerCsv(reg, risks, makeT(job.options.lang), assets ? new Map(assets.assets.map((a) => [a.id, a])) : null), 'text/csv; charset=utf-8', { file: `${fileSafe(reg.name)}.csv` });
  });

  // The Statement of Applicability alone.
  router.get('/api/registers/:id/compliance/export', async (call) => {
    const { auth, url } = call;
    const job = documentJob(call, 'soa');
    const one = url.searchParams.get('framework');
    if (one) job.options.compliance = job.options.compliance.filter((f) => f.id === one);
    if (!job.options.compliance.length) throw new HttpError(404, 'This register does not follow this framework');
    store.audit({ userId: auth.user.id, registerId: job.register.id, entity: 'compliance', entityId: job.register.id, action: 'export', summary: job.options.compliance.map((f) => f.name).join(', ') });
    const out = await produce(job, ctx.libraries.knowledge);
    return rawResponse(out.body, out.type, { file: `${fileSafe(`${job.register.name}-SoA`)}.xlsx` });
  });

  router.get('/api/registers/:id/report', async (call) => {
    const { auth, url } = call;
    // "doc" was the name before 0.2.0: it gives the Word document now.
    const asked = url.searchParams.get('format') ?? 'html';
    const format = ['doc', 'docx'].includes(asked) ? 'docx' : asked === 'xlsx' ? 'xlsx' : 'html';
    const download = url.searchParams.get('download') === '1';
    const job = documentJob(call, format);
    const { register: reg } = job;
    if (!download && format === 'html') {
      const link = (f) => `/api/registers/${reg.id}/report?format=${f}&download=1&${new URLSearchParams([...url.searchParams].filter(([k]) => ['lang', 'maps', 'version', 'texts'].includes(k)))}`;
      job.options.toolbar = { docx: link('docx'), xlsx: link('xlsx'), html: link('html') };
    }
    const out = await produce(job, ctx.libraries.knowledge);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'register', entityId: reg.id, action: 'report', summary: [format, job.options.asOf?.name].filter(Boolean).join(' · ') });
    const name = fileSafe(`${reg.name}-risk-report`);
    if (format !== 'html') return rawResponse(out.body, out.type, { file: `${name}.${format}` });
    return rawResponse(out.body, out.type, { file: download ? `${name}.html` : null, headers: { 'content-security-policy': CSP } });
  });

  // ----- backup & restore (administrators) -----
  router.get('/api/backup', A, ({ auth }) => {
    const registers = store.listRegisters().map((r) => store.getRegister(r.id));
    const comments = (id) => store.db.prepare('SELECT * FROM comments WHERE register_id = ?').all(id);
    const assetRegisters = store.listRegisters('asset').map((r) => store.getRegister(r.id));
    const backup = {
      generator: `${APP_NAME} ${ctx.pkg.version}`,
      createdAt: new Date().toISOString(),
      note: 'Contains asset registers and assets (with their technology), suppliers with their contracts, questionnaires, findings and decisions, risk registers, risks with the decisions on their weaknesses and vulnerabilities, compliance answers, indicators, frozen versions, comments, custom methodologies, groups, sharing and branding. Accounts come without their passwords, and the AI, email, sign-in, asset platform and log server settings without their secrets. The vulnerability database, the event log and the evidence files are not included: the first two are in the daily copies of the data folder, the files in its evidence folder.',
      methodologies: store.listMethodologies(),
      methodologyAccess: store.methodologyMeta(),
      groups: store.listGroups().map((g) => ({ ...g, members: store.groupMembers(g.id).map((m) => m.id) })),
      users: store.listUsers().map(({ id, username, email, display_name, source, role, external_id }) => ({ id, username, email, display_name, source, role, external_id })),
      assetRegisters: assetRegisters.map((r) => ({ ...r, assets: store.assetsWithSource(r.id), sources: store.listAssetSources(r.id).map((s) => ({ ...s, config: withoutSecrets(connectorById.get(s.kind), s.config) })), supports: store.listSupports(r.id), members: store.listMembers(r.id), comments: comments(r.id) })),
      registers: registers.map((r) => ({ ...r, risks: store.listRisks(r.id).map((x) => ({ ...x, weaknesses: store.listRiskWeaknesses(x.id) })), work: store.workOf(r.id), members: store.listMembers(r.id), comments: comments(r.id) })),
      suppliers: store.listSuppliers().map((s) => ({ ...s, contracts: store.listContracts(s.id), assessments: store.listAssessments(s.id), findings: store.listFindings(s.id) })),
      supplierLinks: store.supplierLinks(),
      settings: {
        branding: store.getSetting('branding', DEFAULT_BRANDING),
        comparison: comparison(),
        ai: publicAiSettings(store.getSetting('ai', {})),
        mail: publicMail(store.getSetting('mail', DEFAULT_MAIL)),
        providers: store.listProviders().map(({ id, type, name, config: c }) => ({ id, type, name, config: Object.fromEntries(Object.entries(c).filter(([k]) => !SECRET_FIELDS[type]?.includes(k))) })),
        logTargets: store.listLogTargets().map(({ id, kind, name, config: c }) => ({ id, kind, name, config: withoutSecrets(logTargetById.get(kind), c) })),
      },
    };
    store.audit({ userId: auth.user.id, entity: 'system', entityId: 'backup', action: 'backup' });
    return rawResponse(JSON.stringify(backup, null, 2), 'application/json', { file: `cypher-risk-backup-${new Date().toISOString().slice(0, 10)}.json` });
  });

  router.post('/api/restore', { auth: 'admin', limit: 200_000_000 }, async ({ auth, body }) => {
    const b = await body();
    if (!Array.isArray(b.registers) || !Array.isArray(b.methodologies)) throw new HttpError(400, 'This is not a CYPHER-Risk backup file');
    const counts = { methodologies: 0, assetRegisters: 0, assets: 0, registers: 0, risks: 0, suppliers: 0, comments: 0, accounts: [], settings: [] };
    // People and groups of the backup -> the ones here: the same account, one with the same name, or a new one.
    const people = new Map();
    const groups = new Map();
    const known = (id) => (id ? people.get(id) ?? (store.getUser(id) ? id : null) : null);
    const restorePeople = () => {
      for (const u of Array.isArray(b.users) ? b.users : []) {
        const username = String(u?.username ?? '').trim().slice(0, 100);
        if (!/^[\w-]{1,80}$/.test(String(u?.id ?? '')) || !username || store.getUser(u.id)) continue;
        const source = /^(ldap|oidc|saml):[\w-]{1,80}$/.test(u.source ?? '') ? u.source : 'local';
        const same = store.getUserByUsername(username);
        if (same?.source === source) {
          people.set(u.id, same.id);
          continue;
        }
        // Without a password nobody can sign in with it yet. A file never makes an administrator.
        const role = u.role === 'admin' ? 'manager' : GLOBAL_ROLES[u.role] ? u.role : 'member';
        store.createUser({ id: u.id, username: same ? `${username}-${u.id.slice(0, 6)}` : username, email: String(u.email ?? '').slice(0, 200), display_name: String(u.display_name ?? username).slice(0, 200), source, external_id: source === 'local' || !u.external_id ? null : String(u.external_id).slice(0, 500), role });
        counts.accounts.push({ name: String(u.display_name ?? username), local: source === 'local', wasAdmin: u.role === 'admin' });
      }
      for (const g of Array.isArray(b.groups) ? b.groups : []) {
        const name = String(g?.name ?? '').trim().slice(0, 100);
        if (!/^[\w-]{1,80}$/.test(String(g?.id ?? '')) || !name) continue;
        const here = store.getGroup(g.id) ?? store.listGroups().find((x) => x.name.toLowerCase() === name.toLowerCase());
        groups.set(g.id, here?.id ?? store.createGroup({ id: g.id, name, description: String(g.description ?? '').slice(0, 500) }).id);
        if (!here) for (const id of (g.members ?? []).map(known).filter(Boolean)) store.addGroupMember(g.id, id);
      }
    };
    // Settings only fill what is not set up here. Secrets are not in the file, so someone has to finish them.
    const restoreSettings = () => {
      const s = b.settings ?? {};
      if (s.branding) store.setSetting('branding', sanitizeBranding(s.branding), auth.user.id);
      if (s.comparison) {
        try {
          store.setSetting('comparison', cleanComparison(s.comparison), auth.user.id);
        } catch {
          /* unusable rates must not hold back the risks */
        }
      }
      for (const p of Array.isArray(s.providers) ? s.providers : []) {
        if (!SECRET_FIELDS[p?.type] || !/^[\w-]{1,80}$/.test(String(p.id ?? '')) || store.getProvider(p.id)) continue;
        const name = String(p.name ?? p.id).slice(0, 100);
        let config;
        try {
          const mappings = (Array.isArray(p.config?.groupMappings) ? p.config.groupMappings : []).map((m) => ({ ...m, groupId: groups.get(m.groupId) ?? m.groupId }));
          config = cleanProviderConfig(p.type, { ...p.config, groupMappings: mappings });
        } catch {
          continue; // unusable sign-in settings must not hold back the risks
        }
        store.saveProvider({ id: p.id, type: p.type, name, enabled: false, config });
        counts.settings.push({ kind: 'sign-in', name });
      }
      const { mail, problems } = cleanMail({ ...s.mail, password: '', enabled: false }, {});
      if (mail.host && !problems.length && !store.getSetting('mail', DEFAULT_MAIL)?.host) {
        store.setSetting('mail', mail, auth.user.id);
        counts.settings.push({ kind: 'mail', name: mail.host });
      }
      const ai = s.ai ?? {};
      if (PROVIDERS[ai.provider] && ai.provider !== 'none' && /^https?:\/\/[^\s]+$/i.test(ai.baseUrl ?? '') && !store.getSetting('ai', null)) {
        store.setSetting('ai', { ...DEFAULT_AI, provider: 'none', baseUrl: String(ai.baseUrl).slice(0, 500), model: String(ai.model ?? '').slice(0, 200) }, auth.user.id);
        counts.settings.push({ kind: 'ai', name: ai.baseUrl });
      }
    };
    // The platforms of an asset register. The ones set up here stay as they are, secrets included; the others come
    // back paused, for someone to enter their password or key.
    const restoreSources = (ar, kept) => {
      for (const s of kept) store.saveAssetSource(s, auth.user.id);
      for (const s of Array.isArray(ar.sources) ? ar.sources.slice(0, 50) : []) {
        const def = connectorById.get(s?.kind);
        if (!def || !/^[\w-]{1,80}$/.test(String(s.id ?? '')) || store.getAssetSource(s.id)) continue;
        let safe;
        try {
          // The choices are checked as if typed in; the connection is kept as it was, to be completed.
          safe = cleanSource({ kind: def.id, name: s.name, classes: s.classes, options: s.options, every: s.every }, { kind: def.id, name: s.name, classes: s.classes ?? [], options: s.options ?? {}, every: s.every, enabled: false, config: { ...Object.fromEntries(def.fields.map((f) => [f.id, f.options ? f.options[0][0] : f.type === 'url' ? 'https://x.invalid' : 'x'])), filter: 'x' } });
        } catch {
          continue;
        }
        const config = restoredConnection(def, s.config);
        if (config.url && !/^https?:\/\/[^\s]+$/i.test(config.url)) continue;
        store.saveAssetSource({ ...safe, id: s.id, register_id: ar.id, enabled: false, config }, auth.user.id);
        counts.settings.push({ kind: 'source', name: safe.name });
      }
      for (const a of ar.assets ?? []) {
        if (!a?.source_id || !a.source_key || store.getAsset(a.id)?.register_id !== ar.id || store.getAssetSource(a.source_id)?.register_id !== ar.id) continue;
        store.tieAsset(a.id, { sourceId: a.source_id, key: String(a.source_key).slice(0, 300), url: /^https?:\/\//i.test(a.source_url ?? '') ? String(a.source_url).slice(0, 1000) : '', at: String(a.source_seen ?? '').slice(0, 40), missing: a.source_missing, data: a.source_data && typeof a.source_data === 'object' ? a.source_data : {} });
      }
    };
    const restoreLogTargets = () => {
      for (const x of Array.isArray(b.settings?.logTargets) ? b.settings.logTargets.slice(0, 50) : []) {
        const def = logTargetById.get(x?.kind);
        if (!def || !/^[\w-]{1,80}$/.test(String(x.id ?? '')) || store.getLogTarget(x.id)) continue;
        const name = String(x.name ?? def.label).slice(0, 100);
        const config = { ...restoredConnection(def, x.config), minSeverity: Object.hasOwn(SEVERITIES, x.config?.minSeverity) ? x.config.minSeverity : 'info', categories: (Array.isArray(x.config?.categories) ? x.config.categories : []).filter((c) => Object.hasOwn(EVENT_CATEGORIES, c)) };
        store.saveLogTarget({ id: x.id, kind: def.id, name, enabled: false, config, cursor: store.lastEventId() });
        counts.settings.push({ kind: 'log-target', name });
      }
    };
    const restoreShared = (reg) => {
      for (const m of reg.members ?? []) {
        const id = m.principal_type === 'user' ? known(m.principal_id) : groups.get(m.principal_id) ?? store.getGroup(m.principal_id)?.id;
        if (id) store.setMember(reg.id, m.principal_type, id, m.role);
      }
      for (const c of reg.comments ?? []) {
        const author = known(c.user_id);
        if (!author) continue;
        store.db.prepare('INSERT OR IGNORE INTO comments (id, register_id, risk_id, user_id, body, created_at, edited_at) VALUES (?,?,?,?,?,?,?)').run(c.id, reg.id, c.risk_id && store.getRisk(c.risk_id) ? c.risk_id : null, author, String(c.body).slice(0, 10000), c.created_at, c.edited_at ?? null);
        counts.comments++;
      }
    };
    // Suppliers of the backup replace the ones here with the same identifier; the others stay. Replacing a register
    // removes its links to suppliers, so the ones of a backup without suppliers are put back as they were.
    const linksBefore = store.supplierLinks();
    const restoreSuppliers = () => {
      for (const s of Array.isArray(b.suppliers) ? b.suppliers.slice(0, 20000) : []) {
        if (!/^[\w-]{1,80}$/.test(String(s?.id ?? '')) || !s.name) continue;
        const here = store.getSupplier(s.id);
        const tier = Object.hasOwn(TIERS, String(s.tier_set?.tier)) ? s.tier_set : null;
        const text = (v, n) => String(v ?? '').slice(0, n);
        const clean = cleanSupplier(s, {
          demo: /^[\w-]{1,80}$/.test(s.demo ?? '') ? s.demo : undefined, id: s.id, ref: here?.ref ?? (/^SUP-\d{1,9}$/.test(s.ref ?? '') ? s.ref : undefined), created_by: known(s.created_by) ?? auth.user.id, created_at: text(s.created_at, 40) || undefined,
          tier_set: tier && { tier: Number(tier.tier), reason: text(tier.reason, 1000), calculated: Number(tier.calculated) || null, by: text(tier.by, 200), at: text(tier.at, 40) },
          reviews: (Array.isArray(s.reviews) ? s.reviews : []).slice(0, 50).map((x) => ({ at: text(x?.at, 40), by: text(x?.by, 200), tier: Number(x?.tier) || null, note: text(x?.note, 2000) })),
          ...restoredParts(s, known),
        });
        store.saveSupplier({ ...clean, owner_id: known(s.owner_id) }, auth.user.id);
        for (const c of store.listContracts(s.id)) store.deleteContract(c.id);
        for (const c of Array.isArray(s.contracts) ? s.contracts.slice(0, 500) : []) {
          if (!/^[\w-]{1,80}$/.test(String(c?.id ?? '')) || !c.title || store.getContract(c.id)) continue;
          store.saveContract(cleanContract(c, { id: c.id, supplier_id: s.id, created_at: text(c.created_at, 40) || undefined }));
        }
        for (const a of store.listAssessments(s.id)) store.deleteAssessment(a.id);
        for (const a of Array.isArray(s.assessments) ? s.assessments.slice(0, 500).reverse() : []) {
          const x = restoredAssessment(a, s.id, known);
          if (x && !store.getAssessment(x.id)) store.saveAssessment(x);
        }
        for (const f of store.listFindings(s.id)) store.deleteFinding(f.id);
        for (const f of Array.isArray(s.findings) ? s.findings.slice(0, 2000) : []) {
          const x = restoredFinding(f, s.id, known);
          if (x && !store.getFinding(x.id)) store.saveFinding(x);
        }
        counts.suppliers++;
      }
      store.restoreSupplierLinks(linksBefore);
      const list = (x) => (Array.isArray(x) ? x : []);
      store.restoreSupplierLinks({ assets: list(b.supplierLinks?.assets), risks: list(b.supplierLinks?.risks) });
    };
    try {
      store.tx(() => {
        restorePeople();
        for (const doc of b.methodologies) {
          if (doc?.id && !ctx.builtins.some((x) => x.id === doc.id) && validateMethodology(doc).valid) {
            const access = (Array.isArray(b.methodologyAccess) ? b.methodologyAccess : []).find((x) => x?.id === doc.id);
            store.saveMethodology({ ...doc, kind: 'custom' }, known(access?.created_by) ?? auth.user.id);
            if (access?.shared) store.shareMethodology(doc.id, true, auth.user.id);
            counts.methodologies++;
          }
        }
        // Asset registers first: risk registers and risks link to them.
        for (const ar of Array.isArray(b.assetRegisters) ? b.assetRegisters : []) {
          if (!ar?.id || !ar.name) continue;
          const kept = store.listAssetSources(ar.id);
          if (kept.some((s) => ctx.sync.running.has(s.id))) throw new HttpError(409, 'An asset platform is being synchronized: wait until it has finished, then restore.');
          if (store.getRegister(ar.id)) store.deleteRegister(ar.id, auth.user.id);
          store.createRegister({ id: ar.id, kind: 'asset', name: String(ar.name).slice(0, 200), description: ar.description ?? '', owner: ar.owner ?? '', config: normalizeAssetConfig(ar.config), userId: auth.user.id });
          counts.assetRegisters++;
          const ids = new Set();
          for (const a of ar.assets ?? []) {
            if (!a?.id || !a.name || store.getAsset(a.id)) continue;
            store.saveAsset({ ...a, register_id: ar.id, owner_id: known(a.owner_id), tech: cleanTech(a.tech), supported_by: undefined }, auth.user.id, { audit: false });
            ids.add(a.id);
            counts.assets++;
          }
          for (const s of ar.supports ?? []) if (ids.has(s.asset_id) && ids.has(s.supported_by)) store.db.prepare('INSERT OR IGNORE INTO asset_supports (asset_id, supported_by) VALUES (?, ?)').run(s.asset_id, s.supported_by);
          restoreSources(ar, kept);
          restoreShared(ar);
        }
        for (const reg of b.registers) {
          if (!reg?.id || !reg.methodology || !validateMethodology(reg.methodology).valid) continue;
          // What a backup made by an earlier version does not have is kept, as are the versions frozen since.
          const here = store.getRegister(reg.id) ? store.workOf(reg.id) : null;
          const files = here ? store.evidenceRows(reg.id) : [];
          if (here) store.deleteRegister(reg.id, auth.user.id);
          const assetRegisterId = reg.asset_register_id && store.getRegister(reg.asset_register_id)?.kind === 'asset' ? reg.asset_register_id : null;
          store.createRegister({ id: reg.id, name: reg.name, description: reg.description ?? '', scope: reg.scope ?? '', owner: reg.owner ?? '', methodology: reg.methodology, config: reg.config ?? {}, assetRegisterId, userId: auth.user.id });
          store.updateRegister(reg.id, { summary: reg.summary ?? '' }, auth.user.id);
          counts.registers++;
          const fresh = store.getRegister(reg.id);
          for (const risk of reg.risks ?? []) {
            const assetIds = (risk.asset_ids ?? []).filter((id) => assetRegisterId && store.getAsset(id)?.register_id === assetRegisterId);
            const input = { ...risk, asset_ids: assetIds, owner_id: known(risk.owner_id), treatment: { ...(risk.treatment ?? {}), owner_id: known(risk.treatment?.owner_id), actions: (risk.treatment?.actions ?? []).map((a) => ({ ...a, owner_id: known(a.owner_id) })) } };
            const clean = cleanRisk(store, input, { ...input, id: risk.id }, fresh);
            clean.ref = risk.ref;
            store.saveRisk(scoreRisk(fresh.methodology, clean), auth.user.id);
            counts.risks++;
            const acceptance = restoredAcceptance(risk.acceptance, known);
            if (acceptance) store.saveAcceptance(risk.id, acceptance);
            const other = cleanTranslations(fresh.methodology, risk.translations);
            if (Object.keys(other).length) store.saveTranslations(risk.id, other);
            if (risk.analysis?.nodes) store.saveAnalysis(risk.id, restoredAnalysis(risk.analysis, known));
            for (const w of Array.isArray(risk.weaknesses) ? risk.weaknesses : []) {
              if (!assetIds.includes(w.asset_id) || !WEAKNESS_STATUSES.includes(w.status) || !/^(wk|vuln):[\w.:-]{1,80}$/.test(String(w.key))) continue;
              store.db.prepare('INSERT OR REPLACE INTO risk_weaknesses (risk_id, asset_id, key, status, note, added_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?)').run(risk.id, w.asset_id, w.key, w.status, String(w.note ?? '').slice(0, 1000), w.added_at || new Date().toISOString(), w.updated_at || new Date().toISOString(), known(w.updated_by));
            }
          }
          if (reg.work) store.restoreWork(reg.id, reg.work, known);
          if (here) store.restoreWork(reg.id, reg.work ? { versions: here.versions } : here);
          store.restoreEvidence(files);
          restoreShared(reg);
        }
        restoreSuppliers();
        restoreSettings();
        restoreLogTargets();
      });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(400, L('Restore failed, nothing was changed: {error}', { error: e.msg ?? e.message }));
    }
    store.audit({ userId: auth.user.id, entity: 'system', entityId: 'backup', action: 'restore', summary: `${counts.registers} registers, ${counts.risks} risks, ${counts.accounts.length} accounts` });
    return counts;
  });

}
