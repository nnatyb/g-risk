// Suppliers from the request to the decision: requests, questionnaires and their files, findings, certificates and
// approvals, and what the findings change in the risks. Part of the supplier routes (suppliers.js).
import { HttpError, rawResponse } from '../http.js';
import { L, makeT, N_ } from '../../core/i18n.js';
import { MAX_EVIDENCE } from '../evidence.js';
import { XLSX_TYPE } from '../xlsxwrite.js';
import { cleanRisk, commitRisk } from '../services.js';
import { DEFAULT_BRANDING, sanitizeBranding } from '../report.js';
import { cleanSupplier } from '../suppliers.js';
import { cleanDecision, cleanDocument, cleanFinding, cleanReview, day, effectsOf, fixAction, newAssessment, ownedBy, riskFromFinding, str } from '../assessments.js';
import { cleanAnswers, cleanRespondent, questionnaireHtml, questionnaireXlsx, readAnswers } from '../questionnairefile.js';
import { byTheme, isOpenFinding, proposedFindings, scoreOf } from '../../core/questionnaire.js';
import { nextReview } from '../../core/suppliers.js';

const HTML_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; form-action 'none'; sandbox allow-scripts allow-downloads";

export function assessmentRoutes(router, ctx, { changed, log, checkOwner }) {
  const { store, iam, notifier } = ctx;
  const all = ctx.suppliers;
  const get = (req, auth, id) => all.get(auth.user, id, ctx.lang(req, auth));
  const editable = (req, auth, id) => all.editable(auth.user, id, ctx.lang(req, auth));
  const deciders = () => store.listUsers().filter((u) => !u.disabled && ['admin', 'manager'].includes(u.role)).map((u) => u.id);
  const tell = (auth, ids, title, s) => notifier.send(ids, { type: 'supplier', title, link: `#/suppliers/${s.id}`, actorId: auth.user.id });

  // ----- requests -----
  router.post('/api/supplier-requests', async ({ req, auth, body }) => {
    if (!iam.isGlobal(auth.user, 'admin', 'manager', 'member')) throw new HttpError(403, 'Auditors only read');
    const b = await body();
    const why = str(b.why, 4000);
    if (!why) throw new HttpError(400, 'Say what you need this supplier for');
    const s = store.saveSupplier(
      { ...cleanSupplier({ ...b, status: 'candidate' }, null), request: { by_id: auth.user.id, by: auth.user.display_name, at: new Date().toISOString(), why, needed_by: day(b.needed_by), closed: false }, owner_id: b.mine === false ? null : auth.user.id },
      auth.user.id,
    );
    log(auth, s, 'create', 'request');
    tell(auth, deciders(), L('{name} asks for a new supplier: {supplier}', { name: auth.user.display_name, supplier: s.name }), s);
    changed(auth, s.id);
    return get(req, auth, s.id);
  });

  // The same for a supplier already in the directory: the assessment is done, or the approval runs out.
  router.post('/api/suppliers/:id/request', async ({ req, params, auth, body }) => {
    const s = editable(req, auth, params.id);
    if (s.request && !s.request.closed) throw new HttpError(409, 'A decision is already asked for');
    const b = await body();
    store.saveSupplier({ ...store.getSupplier(s.id), request: { by_id: auth.user.id, by: auth.user.display_name, at: new Date().toISOString(), why: str(b.why, 4000), needed_by: day(b.needed_by), closed: false } }, auth.user.id);
    log(auth, s, 'update', 'decision asked');
    tell(auth, deciders(), L('{name} asks for a decision on the supplier {supplier}', { name: auth.user.display_name, supplier: s.name }), s);
    changed(auth, s.id);
    return get(req, auth, s.id);
  });

  router.post('/api/suppliers/:id/decision', async ({ req, params, auth, body }) => {
    const s = get(req, auth, params.id);
    if (!all.mayCreate(auth.user)) throw new HttpError(403, 'Only risk managers and administrators decide on suppliers');
    // Four eyes: who asked does not decide, unless there is nobody else.
    const asked = s.request && !s.request.closed && s.request.by_id === auth.user.id;
    const alone = !deciders().some((id) => id !== auth.user.id);
    if (asked && !alone) throw new HttpError(403, 'You asked for this decision: another risk manager or administrator has to take it');
    const d = { ...cleanDecision(await body(), s, auth.user), ...(asked ? { alone: true } : {}) };
    store.tx(() => {
      const x = store.getSupplier(s.id);
      store.saveSupplier({ ...x, status: d.state !== 'refused' && x.status === 'candidate' ? 'active' : x.status, request: x.request ? { ...x.request, closed: true } : null, decisions: [d, ...(x.decisions ?? [])].slice(0, 50), ...(d.state !== 'refused' && !x.review_date ? { review_date: nextReview(s.tier) } : {}) }, auth.user.id);
      for (const c of d.conditions) store.saveFinding({ ...cleanFinding({ text: c.text, due: c.due, severity: 'medium' }, null), condition: true, supplier_id: s.id, owner_id: s.owner_id });
    });
    log(auth, s, 'decide', `${d.state}${d.until ? `, ${d.until}` : ''}`);
    const title = { approved: N_('{name} approved the supplier {supplier}'), conditional: N_('{name} approved the supplier {supplier} with conditions'), refused: N_('{name} refused the supplier {supplier}') }[d.state];
    tell(auth, [s.request?.by_id, s.owner_id], L(title, { name: auth.user.display_name, supplier: s.name }), s);
    changed(auth, s.id);
    return get(req, auth, s.id);
  });

  // ----- questionnaires -----
  router.post('/api/suppliers/:id/assessments', async ({ req, params, auth, body }) => {
    const s = editable(req, auth, params.id);
    const a = store.saveAssessment(newAssessment(s, await body(), auth.user));
    log(auth, s, 'update', `questionnaire, ${a.questions.length} questions`);
    changed(auth, s.id);
    return a;
  });
  const found = (req, auth, id, edit = true) => {
    const a = store.getAssessment(id);
    if (!a) throw new HttpError(404, 'Questionnaire not found');
    return { a, s: (edit ? editable : get)(req, auth, a.supplier_id) };
  };
  const running = (a) => {
    if (a.status === 'closed') throw new HttpError(409, 'This questionnaire is completed: start a new one');
  };
  const shown = (req, auth, a, s) => {
    const t = makeT(ctx.lang(req, auth));
    return { ...a, supplier: { id: s.id, ref: s.ref, name: s.name, canEdit: s.canEdit }, groups: byTheme(a.questions, t).map((g) => ({ ...g, questions: g.questions.map((q) => ({ ...q, text: t(q.text) })) })), covered: a.covered.map((q) => ({ ...q, text: t(q.text) })), result: scoreOf(a), proposed: proposedFindings(a, t) };
  };
  router.get('/api/supplier-assessments/:id', ({ req, params, auth }) => {
    const { a, s } = found(req, auth, params.id, false);
    return shown(req, auth, a, s);
  });

  // Answers typed here (a call, a meeting), and what the reviewer thinks of them.
  router.put('/api/supplier-assessments/:id', async ({ req, params, auth, body }) => {
    const { a, s } = found(req, auth, params.id);
    running(a);
    const b = await body();
    if (b.updated_at && b.updated_at !== a.updated_at) throw new HttpError(409, 'Someone changed this questionnaire while you were working on it. Reload the page to see the changes.');
    const next = { ...a };
    if (b.due !== undefined) next.due = day(b.due);
    if (b.review) next.review = cleanReview(a.questions, b.review);
    if (b.respondent) next.respondent = cleanRespondent(b.respondent);
    if (b.answers) {
      next.answers = cleanAnswers(a.questions, b.answers);
      if (a.status === 'sent' && b.done) Object.assign(next, { status: 'answered', answered_at: new Date().toISOString() });
    }
    const saved = store.saveAssessment(next);
    log(auth, s, 'update', 'questionnaire');
    changed(auth, s.id);
    return shown(req, auth, saved, s);
  });

  router.get('/api/supplier-assessments/:id/file', ({ req, params, auth, url }) => {
    const { a, s } = found(req, auth, params.id);
    const branding = sanitizeBranding(store.getSetting('branding', DEFAULT_BRANDING));
    const name = `${makeT(a.lang)('questionnaire')}-${s.name}`.normalize('NFKD').replace(/[^\w-]+/g, '-').slice(0, 80);
    log(auth, s, 'export', 'questionnaire');
    if (url.searchParams.get('format') === 'xlsx') return rawResponse(questionnaireXlsx(a, s, branding), XLSX_TYPE, { file: `${name}.xlsx` });
    return rawResponse(questionnaireHtml(a, s, branding), 'text/html; charset=utf-8', { file: url.searchParams.has('view') ? null : `${name}.html`, headers: { 'content-security-policy': HTML_CSP } });
  });

  router.post('/api/supplier-assessments/:id/answers', { limit: 8_000_000 }, async ({ req, params, auth, body }) => {
    const { a, s } = found(req, auth, params.id);
    running(a);
    const buf = Buffer.from(String((await body()).content ?? ''), 'base64');
    if (!buf.length) throw new HttpError(400, 'Choose a file');
    const { answers, respondent, total } = readAnswers(buf, a);
    // A judgment made on an answer that is now another one no longer holds.
    const review = Object.fromEntries(Object.entries(a.review).filter(([id]) => JSON.stringify(a.answers[id]) === JSON.stringify(answers[id])));
    const saved = store.saveAssessment({ ...a, answers, review, respondent: respondent ?? a.respondent, status: 'answered', answered_at: new Date().toISOString() });
    log(auth, s, 'update', `answers received, ${total} of ${a.questions.length}`);
    changed(auth, s.id);
    return { ...shown(req, auth, saved, s), read: total };
  });

  router.post('/api/supplier-assessments/:id/close', async ({ req, params, auth, body }) => {
    const lang = ctx.lang(req, auth);
    const { a, s } = found(req, auth, params.id);
    running(a);
    if (!scoreOf(a).answered) throw new HttpError(400, 'There is no answer yet');
    const b = await body();
    const wanted = (Array.isArray(b.findings) ? b.findings : []).slice(0, 200);
    const proposed = new Map(proposedFindings(a).map((f) => [f.question, f]));
    for (const f of wanted) checkOwner(auth, f?.owner_id);
    const made = store.tx(() => {
      store.saveAssessment({ ...a, status: 'closed', closed_at: new Date().toISOString(), closed_by: auth.user.display_name, note: str(b.note, 4000) });
      return wanted.map((f) => {
        const question = str(f.question, 40);
        // The same point found again: the open finding stays, with its history.
        if (question && store.listFindings(s.id).some((x) => x.question === question && isOpenFinding(x) && !question.startsWith('own-'))) return null;
        return store.saveFinding({ ...cleanFinding({ text: f.text, severity: f.severity, due: f.due, controls: proposed.get(question)?.controls ?? [] }, null), question: proposed.has(question) ? question : '', assessment_id: a.id, supplier_id: s.id, owner_id: f.owner_id || s.owner_id });
      }).filter(Boolean);
    });
    log(auth, s, 'review', `questionnaire completed, ${made.length} findings`);
    // People in charge of risks that count on what is missing.
    const now = get(req, auth, s.id);
    for (const x of effectsOf(ctx, all.list(null, lang, { only: s.id })[0], lang)) {
      const owner = store.getRisk(x.risk.id).owner_id;
      if (owner && store.registerUserIds(x.risk.register_id).includes(owner)) notifier.send([owner], { type: 'supplier', title: L('A weakness at the supplier {supplier} affects the risk {ref}', { supplier: s.name, ref: x.risk.ref }), link: `#/registers/${x.risk.register_id}/risks/${x.risk.id}`, actorId: auth.user.id });
    }
    changed(auth, s.id);
    return now;
  });

  router.del('/api/supplier-assessments/:id', ({ req, params, auth }) => {
    const { a, s } = found(req, auth, params.id);
    if (a.status === 'closed' && !all.mayCreate(auth.user)) throw new HttpError(403, 'Only risk managers and administrators can delete a completed questionnaire');
    store.deleteAssessment(a.id);
    log(auth, s, 'update', 'questionnaire deleted');
    changed(auth, s.id);
    return { ok: true };
  });

  // ----- findings -----
  router.post('/api/suppliers/:id/findings', async ({ req, params, auth, body }) => {
    const s = editable(req, auth, params.id);
    const b = await body();
    checkOwner(auth, b.owner_id);
    const f = store.saveFinding({ ...cleanFinding(b, null), supplier_id: s.id, owner_id: b.owner_id || null });
    log(auth, s, 'update', `finding "${f.text}"`);
    changed(auth, s.id);
    return f;
  });
  router.put('/api/supplier-findings/:id', async ({ req, params, auth, body }) => {
    const f = store.getFinding(params.id);
    if (!f) throw new HttpError(404, 'Finding not found');
    const s = get(req, auth, f.supplier_id);
    let b = await body();
    if (!s.canEdit) {
      // The person in charge of the finding reports progress; closing it is for the person in charge of the supplier.
      if (f.owner_id !== auth.user.id) throw new HttpError(403, 'Only the people in charge of this finding or this supplier can change it');
      if (b.status !== undefined && !['open', 'doing'].includes(b.status)) throw new HttpError(403, 'The person in charge of the supplier checks and closes findings');
      b = { status: b.status, note: b.note };
    }
    const owner = b.owner_id !== undefined ? b.owner_id || null : f.owner_id;
    checkOwner(auth, owner, f);
    const next = cleanFinding(b, f);
    const over = !isOpenFinding(next);
    if (over && isOpenFinding(f)) Object.assign(next, { closed_at: new Date().toISOString(), closed_by: auth.user.display_name });
    if (!over) Object.assign(next, { closed_at: '', closed_by: '' });
    const saved = store.saveFinding({ ...next, owner_id: owner });
    if (owner && owner !== f.owner_id) tell(auth, [owner], L('{name} put you in charge of a finding on {supplier}: {finding}', { name: auth.user.display_name, supplier: s.name, finding: saved.text.slice(0, 150) }), s);
    log(auth, s, 'update', `finding "${saved.text}": ${saved.status}`);
    changed(auth, s.id);
    return saved;
  });
  router.del('/api/supplier-findings/:id', ({ req, params, auth }) => {
    const f = store.getFinding(params.id);
    if (!f) throw new HttpError(404, 'Finding not found');
    const s = editable(req, auth, f.supplier_id);
    const people = all.audience(s.id);
    store.deleteFinding(f.id);
    log(auth, s, 'update', `finding "${f.text}" deleted`);
    changed(auth, s.id, people);
    return { ok: true };
  });

  const tellRegister = (auth, reg, risk, action) => ctx.events.publish('risk', { registerId: reg.id, riskId: risk.id, action, version: risk.version, by: auth.user.display_name, byId: auth.user.id }, store.registerUserIds(reg.id));

  // A finding that no risk covers yet becomes one, tied to the supplier.
  router.post('/api/supplier-findings/:id/risk', async ({ req, params, auth, body }) => {
    const f = store.getFinding(params.id);
    if (!f) throw new HttpError(404, 'Finding not found');
    const s = editable(req, auth, f.supplier_id);
    const { reg } = ctx.registerAccess(auth, String((await body()).register_id ?? ''), 'contributor');
    const risk = store.tx(() => {
      const { saved } = commitRisk(store, reg, riskFromFinding(ctx, f, s, reg, auth.user, makeT(ctx.lang(req, auth))), null, auth.user.id);
      store.linkSupplier('risk', s.id, saved.id, true);
      store.saveFinding({ ...f, risk_ids: [...f.risk_ids, saved.id] });
      return saved;
    });
    log(auth, s, 'update', `finding "${f.text}" → ${risk.ref}`);
    tellRegister(auth, reg, risk, 'created');
    changed(auth, s.id);
    return { id: risk.id, ref: risk.ref, register_id: reg.id };
  });

  // ----- what the findings change in the risks -----
  router.get('/api/suppliers/:id/effects', ({ req, params, auth }) => {
    const lang = ctx.lang(req, auth);
    return effectsOf(ctx, get(req, auth, params.id), lang).map(({ residual, ...x }) => {
      const { role } = ctx.registerAccess(auth, x.risk.register_id, 'viewer');
      return { ...x, canEdit: iam.canEditRisk(auth.user, role, store.getRisk(x.risk.id)) };
    });
  });
  router.post('/api/suppliers/:id/effects/:risk', async ({ req, params, auth, body }) => {
    const lang = ctx.lang(req, auth);
    const s = get(req, auth, params.id);
    const x = effectsOf(ctx, s, lang).find((e) => e.risk.id === params.risk);
    if (!x) throw new HttpError(404, 'This risk does not count on what the supplier is missing');
    const { reg, role } = ctx.registerAccess(auth, x.risk.register_id, 'contributor');
    const existing = store.getRisk(x.risk.id);
    if (!iam.canEditRisk(auth.user, role, existing)) throw new HttpError(403, 'You may not edit this risk');
    const b = await body();
    const t = makeT(lang);
    const fix = b.actions ? s.findings.filter((f) => x.findings.some((y) => y.id === f.id && !y.planned)) : [];
    if (!fix.length && !(b.level && x.worse)) throw new HttpError(400, 'Choose what to change in the risk');
    const actions = [...(existing.treatment?.actions ?? []), ...fix.map((f) => ownedBy(ctx, reg, fixAction(f, s, existing.treatment?.option, t)))];
    const { saved, ended } = store.tx(() => {
      const risk = cleanRisk(store, { ...(b.level && x.worse ? { residual: x.residual } : {}), treatment: { ...existing.treatment, actions } }, existing, reg, { sees: ctx.visibility.seer(auth.user), actor: auth.user });
      risk.reason = t('Weakness at the supplier {supplier}', { supplier: s.name });
      for (const f of fix) store.saveFinding({ ...f, risk_ids: [...f.risk_ids, existing.id] });
      return commitRisk(store, reg, risk, existing, auth.user.id);
    });
    if (ended) ctx.acceptanceEnded(reg, saved, ended, auth.user.id);
    log(auth, s, 'update', `${saved.ref} updated from findings`);
    tellRegister(auth, reg, saved, 'updated');
    changed(auth, s.id);
    return { ok: true, version: saved.version };
  });

  // ----- certificates and reports -----
  const file = (b) => {
    if (!b.content) return null;
    const buf = Buffer.from(String(b.content), 'base64');
    if (!buf.length) throw new HttpError(400, 'Choose a file');
    if (buf.length > MAX_EVIDENCE) throw new HttpError(413, 'Files are limited to 10 MB');
    const k = ctx.evidence.keep(buf);
    return { file: k.id, size: k.size, sha256: k.sha256, filename: str(b.filename, 200).replace(/[\\/\u0000-\u001f]/g, '_') || 'file' };
  };
  const setDocuments = (auth, s, change) => {
    const x = store.getSupplier(s.id);
    store.saveSupplier({ ...x, documents: change(x.documents ?? []) }, auth.user.id);
  };
  router.post('/api/suppliers/:id/documents', { limit: Math.ceil(MAX_EVIDENCE * 1.4) }, async ({ req, params, auth, body }) => {
    const s = editable(req, auth, params.id);
    if (s.documents.length >= 100) throw new HttpError(400, 'A supplier can have at most 100 documents');
    const b = await body();
    const d = { ...cleanDocument(b, null), by: auth.user.display_name };
    Object.assign(d, file(b));
    setDocuments(auth, s, (list) => [d, ...list]);
    log(auth, s, 'update', `document ${d.name}`);
    changed(auth, s.id);
    return d;
  });
  const documentOf = (s, id) => {
    const d = s.documents.find((x) => x.id === id);
    if (!d) throw new HttpError(404, 'Document not found');
    return d;
  };
  router.get('/api/suppliers/:id/documents/:doc', ({ req, params, auth }) => {
    const s = get(req, auth, params.id);
    const d = documentOf(s, params.doc);
    const f = d.file && ctx.evidence.read({ id: d.file, sha256: d.sha256 });
    if (!f) throw new HttpError(404, 'This file is no longer in the data folder');
    if (!f.intact) throw new HttpError(409, 'This file was changed on the disk after it was added: it can no longer serve as evidence');
    log(auth, s, 'export', d.name);
    return rawResponse(f.data, 'application/octet-stream', { headers: { 'content-disposition': `attachment; filename="${d.filename.normalize('NFKD').replace(/[^\w.() -]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(d.filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`, 'content-security-policy': "default-src 'none'; sandbox" } });
  });
  router.del('/api/suppliers/:id/documents/:doc', ({ req, params, auth }) => {
    const s = editable(req, auth, params.id);
    const d = documentOf(s, params.doc);
    setDocuments(auth, s, (list) => list.filter((x) => x.id !== d.id));
    if (d.file) ctx.evidence.forget(d.file);
    log(auth, s, 'update', `document ${d.name} deleted`);
    changed(auth, s.id);
    return { ok: true };
  });
}
