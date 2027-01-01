// Asset platforms (CMDB, ITSM), the event log and the log servers it is sent to.
import crypto from 'node:crypto';
import { HttpError, rawResponse } from '../http.js';
import { L, localize, makeT } from '../../core/i18n.js';
import { connectorById } from '../../core/connectors.js';
import { EVENT_CATEGORIES, EVENT_ACTIONS, EVENT_ENTITIES, SEVERITIES, logTargetById } from '../../core/eventlog.js';
import { cleanSource, cleanConnection, publicConnection, publicRun } from '../assetsync.js';
import { csvFile } from '../csv.js';
import { eventJson, formatCef, WAZUH_RULES } from '../siem.js';

const str = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const DAY = 86400_000;

export function integrationRoutes(router, ctx) {
  const { store, sync, siem, iam } = ctx;
  const A = { auth: 'admin' };
  const audit = (auth, entity, entityId, action, summary = '', extra = {}) => store.audit({ userId: auth.user.id, entity, entityId, action, summary, ...extra });
  // A platform or log server that cannot be reached is an answer to show, not a failure of CYPHER-Risk.
  const failure = (lang, e) => {
    if (e instanceof HttpError) throw e;
    if (!e.msg) {
      console.error(e);
      return localize(lang, 'Something went wrong on the server. Details are in the server console.');
    }
    return localize(lang, e.msg);
  };

  // ---------- asset platforms ----------
  const publicSource = (s, lang, { admin = false } = {}) => {
    const st = sync.status(s);
    const base = { id: s.id, register_id: s.register_id, kind: s.kind, name: s.name, enabled: s.enabled, every: s.every, ...st, last: publicRun(st.last, lang) };
    return admin ? { ...base, config: publicConnection(connectorById.get(s.kind), s.config), classes: s.classes, options: s.options, register_name: store.getRegister(s.register_id)?.name ?? '' } : base;
  };
  const sourceOr404 = (id) => {
    const s = store.getAssetSource(id);
    if (!s) throw new HttpError(404, 'Platform not found');
    return s;
  };

  router.get('/api/admin/asset-sources', A, ({ req, auth }) => store.listAssetSources().map((s) => publicSource(s, ctx.lang(req, auth), { admin: true })));

  router.post('/api/admin/asset-sources/preview', A, async ({ req, auth, body }) => {
    const b = await body();
    const lang = ctx.lang(req, auth);
    const previous = b.id ? sourceOr404(b.id) : null;
    const source = { id: previous?.id ?? null, ...cleanSource(b, previous) };
    const reg = store.getRegister(previous?.register_id ?? b.register_id ?? '');
    try {
      const r = await sync.preview(source, reg?.kind === 'asset' ? reg : null);
      return { ok: true, sample: r.sample.map((x) => ({ ...x, type: localize(lang, x.type) })), classes: r.classes.map((c) => ({ ...c, label: localize(lang, c.label), error: c.error ? localize(lang, c.error) : undefined })) };
    } catch (e) {
      return { ok: false, message: failure(lang, e) };
    }
  });

  router.post('/api/admin/asset-sources', A, async ({ req, auth, body }) => {
    const b = await body();
    const source = cleanSource(b);
    let reg = b.register_id ? store.getRegister(b.register_id) : null;
    if (reg?.kind !== 'asset') reg = null;
    if (!reg) throw new HttpError(400, 'Choose the asset register to fill');
    const s = store.saveAssetSource({ ...source, id: crypto.randomUUID(), register_id: reg.id }, auth.user.id);
    audit(auth, 'asset-source', s.id, 'create', `${s.name} → ${reg.name}`);
    if (b.syncNow !== false && s.enabled) sync.run(s.id, auth.user).catch(() => {});
    return publicSource(s, ctx.lang(req, auth), { admin: true });
  });

  router.put('/api/admin/asset-sources/:id', A, async ({ req, params, auth, body }) => {
    const cur = sourceOr404(params.id);
    const s = store.saveAssetSource({ ...cur, ...cleanSource(await body(), cur) }, auth.user.id);
    audit(auth, 'asset-source', s.id, 'update', s.name);
    return publicSource(s, ctx.lang(req, auth), { admin: true });
  });

  router.del('/api/admin/asset-sources/:id', A, ({ params, auth }) => {
    const s = sourceOr404(params.id);
    if (sync.running.has(s.id)) throw new HttpError(409, 'This platform is being synchronized: wait until it has finished.');
    store.tx(() => store.deleteAssetSource(s.id));
    audit(auth, 'asset-source', s.id, 'delete', s.name);
    return { ok: true };
  });

  router.get('/api/admin/asset-sources/:id/runs', A, ({ req, params, auth }) => store.listSourceRuns(sourceOr404(params.id).id, 50).map((r) => publicRun(r, ctx.lang(req, auth))));

  // For the people who work in the register: where its assets come from, and "synchronize now".
  router.get('/api/asset-registers/:id/sources', ({ req, params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer', 'asset');
    return store.listAssetSources(reg.id).map((s) => publicSource(s, ctx.lang(req, auth)));
  });
  router.post('/api/asset-sources/:id/sync', async ({ params, auth }) => {
    const s = store.getAssetSource(params.id);
    if (!s) throw new HttpError(404, 'Platform not found');
    ctx.registerAccess(auth, s.register_id, 'editor', 'asset');
    if (sync.running.has(s.id)) throw new HttpError(409, 'This platform is already being synchronized');
    sync.run(s.id, auth.user).catch(() => {}); // followed through live messages and the history
    return { started: true };
  });

  // ---------- event log ----------
  const filterOf = (q) => {
    const f = {};
    for (const k of ['category', 'severity', 'entity', 'action', 'outcome', 'user_id', 'register_id', 'q']) if (q.get(k)) f[k] = str(q.get(k));
    for (const k of ['from', 'to']) {
      const at = Date.parse(q.get(k) ?? '');
      if (at) f[k] = new Date(at).toISOString();
    }
    return f;
  };

  router.get('/api/admin/events', A, ({ url }) => {
    const q = url.searchParams;
    const f = filterOf(q);
    const limit = Math.min(Math.max(Number(q.get('limit')) || 50, 1), 500);
    const offset = Math.max(Number(q.get('offset')) || 0, 0);
    const { total, items } = store.findEvents(f, { limit, offset });
    const span = (f.to ? Date.parse(f.to) : Date.now()) - (f.from ? Date.parse(f.from) : 0);
    const by = span <= 3 * DAY ? 'hour' : 'day';
    return { total, items: items.map(({ hash, ...e }) => ({ ...e, hash: hash.slice(0, 16) })), by, ...(q.get('chart') === '0' ? {} : store.countEvents(f, by, Math.min(Math.max(Number(q.get('offset_min')) || 0, -840), 840))) };
  });

  router.get('/api/admin/events/settings', A, () => ({ keepDays: 0, ...store.getSetting('eventlog', {}), total: store.findEvents({}, { limit: 1 }).total, oldest: store.db.prepare('SELECT MIN(at) AS at FROM audit').get().at, targets: store.listLogTargets().length, people: store.listUsers().map((u) => ({ id: u.id, name: u.display_name })) }));
  router.put('/api/admin/events/settings', A, async ({ auth, body }) => {
    const b = await body();
    const n = Math.round(Number(b.keepDays) || 0);
    if (n && (n < 30 || n > 3650)) throw new HttpError(400, 'Keep events from 30 to 3650 days, or for ever');
    store.setSetting('eventlog', { keepDays: n }, auth.user.id);
    siem.purge();
    return { keepDays: n };
  });

  router.post('/api/admin/events/verify', A, ({ auth }) => {
    const r = store.verifyEvents();
    audit(auth, 'event-log', 'audit', r.ok ? 'verify' : 'verify-failed', r.ok ? `${r.checked} events` : `#${r.broken} (${r.reason})`);
    return r;
  });

  const EXPORT_MAX = 100_000;
  router.get('/api/admin/events/export', A, ({ req, auth, url }) => {
    const f = filterOf(url.searchParams);
    const { items } = store.findEvents(f, { limit: EXPORT_MAX });
    const format = url.searchParams.get('format') ?? 'csv';
    const name = `cypher-risk-events-${new Date().toISOString().slice(0, 10)}`;
    audit(auth, 'event-log', 'audit', 'export', `${format}: ${items.length}`);
    if (format === 'json') return rawResponse(items.map((e) => JSON.stringify(eventJson(e))).join('\n') + '\n', 'application/x-ndjson; charset=utf-8', { file: `${name}.ndjson` });
    if (format === 'cef') return rawResponse(items.map((e) => formatCef(e)).join('\n') + '\n', 'text/plain; charset=utf-8', { file: `${name}.cef` });
    const t = makeT(ctx.lang(req, auth));
    const rows = items.map((e) => [e.id, e.at, t(SEVERITIES[e.severity]?.label ?? e.severity), t(EVENT_CATEGORIES[e.category]?.label ?? e.category), t(EVENT_ACTIONS[e.action] ?? e.action), t(EVENT_ENTITIES[e.entity] ?? e.entity), e.summary, e.actor ?? '', e.ip, e.register_name ?? '', e.changes.map((c) => `${c.field}: ${c.from} → ${c.to}`).join('\n'), e.hash]);
    return rawResponse(csvFile([[t('Number'), t('Date'), t('Severity'), t('Category'), t('Action'), t('On'), t('Details'), t('Person'), t('IP address'), t('Register'), t('Changes'), t('Fingerprint')], ...rows], t), 'text/csv; charset=utf-8', { file: `${name}.csv` });
  });

  // ---------- log servers ----------
  const publicTarget = (x, lang) => ({ ...x, config: publicConnection(logTargetById.get(x.kind), x.config), last_error: x.last_error ? publicRun({ error: x.last_error }, lang).error : null, waiting: siem.waiting(x), file: x.kind === 'file' ? siem.filePath(x) : undefined });
  const targetOr404 = (id) => {
    const x = store.getLogTarget(id);
    if (!x) throw new HttpError(404, 'Log server not found');
    return x;
  };
  const cleanTarget = (b, previous = null) => {
    const def = logTargetById.get(previous?.kind ?? b.kind);
    if (!def) throw new HttpError(400, 'Unknown log server');
    const config = cleanConnection(def, b.config ?? previous?.config, previous?.config);
    const min = b.config?.minSeverity ?? previous?.config.minSeverity;
    config.minSeverity = Object.hasOwn(SEVERITIES, min) ? min : 'info';
    const cats = b.config?.categories ?? previous?.config.categories ?? [];
    config.categories = (Array.isArray(cats) ? cats : []).filter((c) => Object.hasOwn(EVENT_CATEGORIES, c));
    return { kind: def.id, name: str(b.name ?? previous?.name, 100) || String(def.label), enabled: b.enabled !== undefined ? b.enabled !== false : previous?.enabled ?? true, config };
  };

  router.get('/api/admin/log-targets', A, ({ req, auth }) => store.listLogTargets().map((x) => publicTarget(x, ctx.lang(req, auth))));
  router.get('/api/admin/log-targets/wazuh-rules', A, () => rawResponse(WAZUH_RULES, 'application/xml; charset=utf-8', { file: 'cypher-risk_rules.xml' }));

  router.post('/api/admin/log-targets/test', A, async ({ req, auth, body }) => {
    const b = await body();
    const lang = ctx.lang(req, auth);
    const previous = b.id ? targetOr404(b.id) : null;
    const x = { id: previous?.id ?? 'test', ...cleanTarget(b, previous) };
    try {
      await siem.test(x, auth.user);
      return { ok: true, message: localize(lang, x.config.protocol === 'udp' ? 'Test event sent. UDP gives no confirmation: check that it arrived on the log server.' : x.kind === 'file' ? 'Test event written to the file.' : x.config.host ? 'Connected, and test event sent. Check that it arrived on the log server.' : 'The log server accepted the test event.') };
    } catch (e) {
      return { ok: false, message: failure(lang, e) };
    }
  });

  router.post('/api/admin/log-targets', A, async ({ req, auth, body }) => {
    const b = await body();
    const x = cleanTarget(b);
    // From now on, or with everything recorded so far.
    const saved = store.saveLogTarget({ ...x, id: crypto.randomUUID(), cursor: b.history ? 0 : store.lastEventId() });
    audit(auth, 'log-target', saved.id, 'create', saved.name);
    siem.wake();
    return publicTarget(saved, ctx.lang(req, auth));
  });
  router.put('/api/admin/log-targets/:id', A, async ({ req, params, auth, body }) => {
    const cur = targetOr404(params.id);
    const next = cleanTarget(await body(), cur);
    // Paused then resumed: it goes on from where it was, nothing is lost.
    audit(auth, 'log-target', cur.id, 'update', next.enabled === cur.enabled ? next.name : `${next.name} (${next.enabled ? 'on' : 'off'})`);
    const saved = store.saveLogTarget({ ...cur, ...next, cursor: store.getLogTarget(cur.id).cursor });
    siem.forget(saved.id);
    siem.wake();
    return publicTarget(saved, ctx.lang(req, auth));
  });
  router.del('/api/admin/log-targets/:id', A, async ({ params, auth }) => {
    const cur = targetOr404(params.id);
    audit(auth, 'log-target', cur.id, 'delete', cur.name);
    // The log server is told that nobody will write to it any more, if it answers.
    if (cur.enabled) await siem.flush(cur.id).catch(() => {});
    store.deleteLogTarget(cur.id);
    siem.forget(cur.id);
    return { ok: true };
  });

  // ---------- quick search (Ctrl+K) ----------
  router.get('/api/search', ({ req, auth, url }) => {
    const q = str(url.searchParams.get('q'), 100);
    if (q.length < 2) return { registers: [], risks: [], assets: [], suppliers: [] };
    const ids = iam.accessibleRegisterIds(auth.user);
    const may = (id) => !ids || ids.has(id);
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const all = (sql, n) => store.db.prepare(sql).all(...Array(n).fill(like));
    const words = q.toLowerCase();
    return {
      suppliers: ctx.suppliers.list(auth.user, ctx.lang(req, auth)).filter((s) => `${s.ref} ${s.name}`.toLowerCase().includes(words)).slice(0, 6).map(({ id, ref, name }) => ({ id, ref, name })),
      registers: all("SELECT id, name, kind FROM registers WHERE name LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 200", 1).filter((r) => may(r.id)).slice(0, 6),
      risks: all("SELECT k.id, k.ref, k.title, k.register_id, k.status, r.name AS register_name FROM risks k JOIN registers r ON r.id = k.register_id WHERE k.title LIKE ? ESCAPE '\\' OR k.ref LIKE ? ESCAPE '\\' OR k.owner LIKE ? ESCAPE '\\' ORDER BY k.updated_at DESC LIMIT 500", 3).filter((r) => may(r.register_id)).slice(0, 8),
      assets: all("SELECT a.id, a.ref, a.name, a.type, a.register_id, r.name AS register_name FROM assets a JOIN registers r ON r.id = a.register_id WHERE a.name LIKE ? ESCAPE '\\' OR a.ref LIKE ? ESCAPE '\\' OR a.data LIKE ? ESCAPE '\\' ORDER BY a.updated_at DESC LIMIT 500", 3).filter((r) => may(r.register_id)).slice(0, 8),
    };
  });
}
