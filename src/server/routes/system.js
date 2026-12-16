// System information, branding, AI, exports, reports, backup and restore.
import { makeT, normalizeLang, L, N_ } from '../../core/i18n.js';
import { cleanTech, WEAKNESS_STATUSES } from '../vulnservice.js';
import { validKey } from '../../core/kb/analysis.js';
import { categoryById } from '../../core/kb/index.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { HttpError, rawResponse } from '../http.js';
import { validateMethodology } from '../../core/validate.js';
import { normalizeAssetConfig } from '../../core/assets.js';
import { registerStats, topRisks, currentResult, resultOf, formatScore } from '../../core/stats.js';
import { renderReport, sanitizeBranding, DEFAULT_BRANDING } from '../report.js';
import { PROVIDERS, DEFAULT_AI, TASKS, publicAiSettings, buildRequest, runTask } from '../ai.js';
import { cleanRisk, scoreRisk, assetRegisterView } from '../services.js';

const ACTION_STATUS_LABEL = { planned: N_('Planned'), 'in progress': N_('In progress'), done: N_('Done'), cancelled: N_('Cancelled') };

function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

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
    ];
  });
  return '﻿' + [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

const LANG_NAMES = { en: 'English', fr: 'French (France)' };
const fileSafe = (s) => String(s).replace(/[^\w.-]+/g, '_').slice(0, 80);

// An analysis map from a backup: valid items only, votes of people who exist here.
function restoredAnalysis(a, known) {
  const nodes = {};
  for (const [k, n] of Object.entries(a.nodes ?? {}).slice(0, 600)) if (validKey(k) && n && typeof n === 'object') nodes[k] = { on: Boolean(n.on), by: known(n.by), at: String(n.at ?? ''), ...(n.label ? { label: String(n.label).slice(0, 160) } : {}), ...(n.remark ? { remark: String(n.remark).slice(0, 1000) } : {}) };
  const votes = {};
  for (const [k, v] of Object.entries(a.votes ?? {}).slice(0, 600)) {
    const ids = Object.keys(v ?? {}).filter((id) => known(id));
    if (validKey(k) && ids.length) votes[k] = Object.fromEntries(ids.map((id) => [id, 1]));
  }
  return { nodes, votes, ...(a.lines && typeof a.lines === 'object' ? { lines: a.lines } : {}), ...(a.included ? { included: a.included } : {}) };
}

export function systemRoutes(router, ctx) {
  const { store, config } = ctx;
  const A = { auth: 'admin' };

  router.get('/api/health', { auth: 'none' }, () => ({ ok: true, name: 'G-Risk', version: ctx.pkg.version }));

  router.get('/api/system', A, ({ req, auth }) => {
    const t = makeT(ctx.lang(req, auth));
    const dbFile = path.join(config.dataDir, 'g-risk.db');
    const ai = { ...DEFAULT_AI, ...store.getSetting('ai', {}) };
    const outbound = [];
    const mail = store.getSetting('mail', {});
    if (mail?.enabled && mail.host) outbound.push({ purpose: t('Mail server — sends notifications by email'), url: `smtp://${mail.host}:${mail.port}` });
    if (ai.provider !== 'none') outbound.push({ purpose: t('AI provider — only when someone clicks an AI action'), url: buildRequest(ai, TASKS.testConnection(), { mask: true }).url });
    for (const p of store.listProviders().filter((x) => x.enabled)) {
      if (p.type === 'ldap') outbound.push({ purpose: t('Directory sign-in ({name})', { name: p.name }), url: p.config.url });
      else outbound.push({ purpose: t('Single sign-on ({name}) — server fetches keys and tokens; browsers are redirected there to sign in', { name: p.name }), url: p.config.issuer });
    }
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
      dbSizeBytes: fs.existsSync(dbFile) ? fs.statSync(dbFile).size : 0,
      dependencies: Object.keys(ctx.pkg.dependencies ?? {}),
      outbound,
      counts: {
        users: store.countUsers(),
        registers: store.listRegisters().length,
        methodologiesBuiltin: ctx.builtins.length,
        methodologiesCustom: store.listMethodologies().length,
        identityProviders: store.listProviders().length,
      },
    };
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
    if (!PROVIDERS[b.provider]) throw new HttpError(400, 'Unknown AI provider');
    if (b.baseUrl && !/^https?:\/\/[^\s]+$/i.test(b.baseUrl)) throw new HttpError(400, 'The endpoint must be an http(s) URL');
    const next = {
      provider: b.provider,
      baseUrl: String(b.baseUrl ?? '').trim(),
      model: String(b.model ?? '').trim(),
      apiKey: b.clearApiKey ? '' : typeof b.apiKey === 'string' && b.apiKey ? b.apiKey.trim() : cur.apiKey,
      timeoutSec: Math.min(Math.max(Number(b.timeoutSec) || 180, 10), 900),
      refusalFallback: b.refusalFallback !== false,
    };
    store.setSetting('ai', next, auth.user.id);
    return publicAiSettings(next);
  });

  // Ask the model to write in the language the person is using; field option values stay as defined.
  function aiTask(auth, b, lang) {
    const task = aiTaskFor(auth, b, lang);
    if (lang !== 'en' && b.purpose !== 'testConnection') {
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
    if (b.purpose === 'executiveSummary') {
      const risks = store.listRisks(reg.id).map((r) => ctx.localizeRisk(r, method));
      const top = topRisks(risks, 8).map((r) => ({ ref: r.ref, title: r.title, level: currentResult(r)?.band?.label, treatment: r.treatment?.option || null }));
      return TASKS.executiveSummary({ register: reg, methodology: method, stats: registerStats(method, risks), topRisks: top });
    }
    throw new HttpError(400, 'Unknown AI task');
  }

  router.post('/api/ai/preview', async ({ req, auth, body }) => {
    const settings = { ...DEFAULT_AI, ...store.getSetting('ai', {}) };
    const task = aiTask(auth, await body(), ctx.lang(req, auth));
    try {
      return buildRequest(settings, task, { mask: true });
    } catch (e) {
      throw new HttpError(400, e.msg ?? e.message);
    }
  });
  router.post('/api/ai/run', async ({ req, auth, body }) => {
    const b = await body();
    const settings = { ...DEFAULT_AI, ...store.getSetting('ai', {}) };
    const task = aiTask(auth, b, ctx.lang(req, auth));
    try {
      return { result: await runTask(store, settings, b.purpose, task, auth.user.id) };
    } catch (e) {
      throw new HttpError(502, e.msg ?? e.message);
    }
  });
  router.get('/api/ai/log', A, () => store.listAiLog(100));

  // ----- exports & reports -----
  // Language of a download: ?lang= chosen in the interface, otherwise the reader's language.
  const docLang = (req, auth, url) => normalizeLang(url.searchParams.get('lang')) ?? ctx.lang(req, auth);
  const localRegister = (reg, lang) => {
    const local = ctx.localizeRegister(reg, lang);
    return { reg: local, risks: store.listRisks(reg.id).map((r) => ctx.localizeRisk(r, local.methodology)) };
  };

  router.get('/api/registers/:id/export', ({ req, params, auth, url }) => {
    const lang = docLang(req, auth, url);
    const { reg, risks } = localRegister(ctx.registerAccess(auth, params.id, 'viewer').reg, lang);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'register', entityId: reg.id, action: 'export', summary: url.searchParams.get('format') ?? 'csv' });
    if (url.searchParams.get('format') === 'json') {
      return rawResponse(JSON.stringify({ generator: `G-Risk ${ctx.pkg.version}`, exportedAt: new Date().toISOString(), register: reg, risks }, null, 2), 'application/json', { file: `${fileSafe(reg.name)}.json` });
    }
    const view = reg.asset_register_id ? assetRegisterView(store, reg.asset_register_id) : null;
    return rawResponse(registerCsv(reg, risks, makeT(lang), view ? new Map(view.assets.map((a) => [a.id, a])) : null), 'text/csv; charset=utf-8', { file: `${fileSafe(reg.name)}.csv` });
  });

  router.get('/api/registers/:id/report', async ({ req, params, auth, url }) => {
    const lang = docLang(req, auth, url);
    const { reg, risks } = localRegister(ctx.registerAccess(auth, params.id, 'viewer').reg, lang);
    const format = url.searchParams.get('format') ?? 'html';
    const download = url.searchParams.get('download') === '1';
    const base = `/api/registers/${reg.id}/report`;
    const q = `lang=${lang}${url.searchParams.get('maps') === '0' ? '&maps=0' : ''}`;
    const view = reg.asset_register_id ? assetRegisterView(store, reg.asset_register_id) : null;
    const t = makeT(lang);
    const used = new Set(risks.flatMap((r) => r.asset_ids ?? []));
    const assets = view
      ? {
          name: view.reg.name,
          total: view.assets.filter((a) => a.status !== 'retired').length,
          covered: view.assets.filter((a) => a.status !== 'retired' && used.has(a.id)).length,
          assets: view.assets.map((a) => ({ id: a.id, ref: a.ref, name: a.name, status: a.status, typeLabel: t(view.config.types.find((x) => x.id === a.type)?.label ?? a.type), criticalityLabel: a.effective_criticality ? t(view.config.scale[a.effective_criticality - 1]?.label) : '—' })),
        }
      : null;
    const html = await renderReport({
      register: reg,
      risks,
      branding: store.getSetting('branding', DEFAULT_BRANDING),
      options: {
        preparedFor: auth.user.display_name,
        includeMaps: url.searchParams.get('maps') !== '0',
        assets,
        lang,
        toolbar: !download && format === 'html' ? { doc: `${base}?format=doc&download=1&${q}`, html: `${base}?format=html&download=1&${q}` } : null,
      },
    });
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'register', entityId: reg.id, action: 'report', summary: format });
    const name = fileSafe(`${reg.name}-risk-report`);
    if (format === 'doc') return rawResponse(html, 'application/msword', { file: `${name}.doc` });
    return rawResponse(html, 'text/html; charset=utf-8', {
      file: download ? `${name}.html` : null,
      headers: { 'content-security-policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" },
    });
  });

  // ----- backup & restore (administrators) -----
  router.get('/api/backup', A, ({ auth }) => {
    const registers = store.listRegisters().map((r) => store.getRegister(r.id));
    const comments = (id) => store.db.prepare('SELECT * FROM comments WHERE register_id = ?').all(id);
    const assetRegisters = store.listRegisters('asset').map((r) => store.getRegister(r.id));
    const backup = {
      generator: `G-Risk ${ctx.pkg.version}`,
      createdAt: new Date().toISOString(),
      note: 'Contains asset registers and assets (with their technology), risk registers, risks with the decisions on their weaknesses and vulnerabilities, comments, custom methodologies, groups, sharing and branding. User passwords, sessions and secrets are not included.',
      methodologies: store.listMethodologies(),
      groups: store.listGroups().map((g) => ({ ...g, members: store.groupMembers(g.id).map((m) => m.id) })),
      users: store.listUsers().map(({ id, username, email, display_name, source, role }) => ({ id, username, email, display_name, source, role })),
      assetRegisters: assetRegisters.map((r) => ({ ...r, assets: store.listAssets(r.id), supports: store.listSupports(r.id), members: store.listMembers(r.id), comments: comments(r.id) })),
      registers: registers.map((r) => ({ ...r, risks: store.listRisks(r.id).map((x) => ({ ...x, weaknesses: store.listRiskWeaknesses(x.id) })), members: store.listMembers(r.id), comments: comments(r.id) })),
      settings: { branding: store.getSetting('branding', DEFAULT_BRANDING) },
    };
    store.audit({ userId: auth.user.id, entity: 'system', entityId: 'backup', action: 'backup' });
    return rawResponse(JSON.stringify(backup, null, 2), 'application/json', { file: `g-risk-backup-${new Date().toISOString().slice(0, 10)}.json` });
  });

  router.post('/api/restore', { auth: 'admin', limit: 200_000_000 }, async ({ auth, body }) => {
    const b = await body();
    if (!Array.isArray(b.registers) || !Array.isArray(b.methodologies)) throw new HttpError(400, 'This is not a G-Risk backup file');
    const counts = { methodologies: 0, assetRegisters: 0, assets: 0, registers: 0, risks: 0, comments: 0 };
    const known = (id) => (id && store.getUser(id) ? id : null);
    const restoreShared = (reg) => {
      for (const m of reg.members ?? []) {
        const exists = m.principal_type === 'user' ? store.getUser(m.principal_id) : store.getGroup(m.principal_id);
        if (exists) store.setMember(reg.id, m.principal_type, m.principal_id, m.role);
      }
      for (const c of reg.comments ?? []) {
        if (!store.getUser(c.user_id)) continue;
        store.db.prepare('INSERT OR IGNORE INTO comments (id, register_id, risk_id, user_id, body, created_at, edited_at) VALUES (?,?,?,?,?,?,?)').run(c.id, reg.id, c.risk_id && store.getRisk(c.risk_id) ? c.risk_id : null, c.user_id, String(c.body).slice(0, 10000), c.created_at, c.edited_at ?? null);
        counts.comments++;
      }
    };
    try {
      store.tx(() => {
        for (const doc of b.methodologies) {
          if (doc?.id && !ctx.builtins.some((x) => x.id === doc.id) && validateMethodology(doc).valid) {
            store.saveMethodology({ ...doc, kind: 'custom' }, auth.user.id);
            counts.methodologies++;
          }
        }
        // Asset registers first: risk registers and risks link to them.
        for (const ar of Array.isArray(b.assetRegisters) ? b.assetRegisters : []) {
          if (!ar?.id || !ar.name) continue;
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
          restoreShared(ar);
        }
        for (const reg of b.registers) {
          if (!reg?.id || !reg.methodology || !validateMethodology(reg.methodology).valid) continue;
          if (store.getRegister(reg.id)) store.deleteRegister(reg.id, auth.user.id);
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
            if (risk.analysis?.nodes) store.saveAnalysis(risk.id, restoredAnalysis(risk.analysis, known));
            for (const w of Array.isArray(risk.weaknesses) ? risk.weaknesses : []) {
              if (!assetIds.includes(w.asset_id) || !WEAKNESS_STATUSES.includes(w.status) || !/^(wk|vuln):[\w.:-]{1,80}$/.test(String(w.key))) continue;
              store.db.prepare('INSERT OR REPLACE INTO risk_weaknesses (risk_id, asset_id, key, status, note, added_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?)').run(risk.id, w.asset_id, w.key, w.status, String(w.note ?? '').slice(0, 1000), w.added_at || new Date().toISOString(), w.updated_at || new Date().toISOString(), known(w.updated_by));
            }
          }
          restoreShared(reg);
        }
        if (b.settings?.branding) store.setSetting('branding', sanitizeBranding(b.settings.branding), auth.user.id);
      });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(400, L('Restore failed, nothing was changed: {error}', { error: e.msg ?? e.message }));
    }
    return counts;
  });

}
