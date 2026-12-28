// Vulnerability database (imports from public feeds), weaknesses of assets on risks, and email settings.
import { HttpError } from '../http.js';
import { L, makeT } from '../../core/i18n.js';
import { weaknessById as WEAKNESS_IDS } from '../../core/kb/weaknesses.js';
import { SEVERITIES } from '../../core/vulns.js';
import { WEAKNESS_STATUSES } from '../vulnservice.js';
import { DEFAULT_MAIL, publicMail, cleanMail, sendMail } from '../mail.js';


const RETYPE = 'The server address changed: enter the password again. A saved password is only sent to the server it was given for.';

export function vulnRoutes(router, ctx) {
  const { store, vulns, mailer, iam } = ctx;
  const canImport = (auth) => ['admin', 'manager'].includes(auth.user.role);

  // ----- the vulnerability database -----
  router.get('/api/vulns', ({ url, auth }) => {
    const q = String(url.searchParams.get('q') ?? '').trim().slice(0, 100);
    const severity = SEVERITIES.includes(url.searchParams.get('severity')) ? url.searchParams.get('severity') : '';
    const kev = url.searchParams.get('kev') === '1';
    const offset = Math.max(0, Math.round(Number(url.searchParams.get('offset'))) || 0);
    const limit = Math.min(100, Math.max(1, Math.round(Number(url.searchParams.get('limit'))) || 50));
    const found = store.searchVulns({ q, severity, kev, limit, offset });
    return { ...found, stats: store.vulnStats(), imports: store.listVulnImports(10), canImport: canImport(auth), canClear: auth.user.role === 'admin' };
  });

  router.get('/api/vulns/:id', ({ params }) => {
    const v = store.getVulns([params.id])[0];
    if (!v) throw new HttpError(404, 'Vulnerability not found');
    return v;
  });

  // Feeds can be large: send them compressed (.json.gz or .zip) when possible.
  router.post('/api/vulns/import', { limit: 150_000_000 }, async ({ auth, body }) => {
    if (!canImport(auth)) throw new HttpError(403, 'Only administrators and risk managers can import vulnerabilities');
    const b = await body();
    let buf;
    try {
      buf = Buffer.from(String(b.content ?? ''), 'base64');
    } catch {
      buf = Buffer.alloc(0);
    }
    if (!buf.length) throw new HttpError(400, 'The file is empty');
    return vulns.importFeed({ name: String(b.name ?? 'feed'), buf, user: auth.user });
  });

  // Look again at every open risk (after assets were given a product or version, for example).
  router.post('/api/vulns/refresh', ({ auth }) => {
    if (!canImport(auth)) throw new HttpError(403, 'Only administrators and risk managers can do this');
    return vulns.refreshRisks({ actor: auth.user });
  });

  router.del('/api/vulns', { auth: 'admin' }, ({ auth }) => {
    store.deleteAllVulns();
    store.audit({ userId: auth.user.id, entity: 'vulnerabilities', entityId: 'all', action: 'delete' });
    return { ok: true };
  });

  // ----- on a risk -----
  router.get('/api/risks/:id/weaknesses', ({ params, auth }) => {
    const risk = store.getRisk(params.id);
    if (!risk) throw new HttpError(404, 'Risk not found');
    ctx.registerAccess(auth, risk.register_id, 'viewer');
    return vulns.riskView(risk);
  });

  router.put('/api/risks/:id/weaknesses', async ({ params, auth, body }) => {
    const risk = store.getRisk(params.id);
    if (!risk) throw new HttpError(404, 'Risk not found');
    const { role } = ctx.registerAccess(auth, risk.register_id, 'contributor');
    if (!iam.canEditRisk(auth.user, role, risk)) throw new HttpError(403, 'Contributors can only edit risks they own or are assigned');
    const b = await body();
    const items = Array.isArray(b.items) ? b.items : [b];
    if (items.length > 500) throw new HttpError(400, 'Too many items at once');
    for (const it of items) {
      const assetId = String(it.asset_id ?? '');
      if (!risk.asset_ids?.includes(assetId)) throw new HttpError(400, 'This asset is not linked to the risk');
      const key = String(it.key ?? '');
      const ok = (key.startsWith('wk:') && WEAKNESS_IDS.has(key.slice(3))) || (key.startsWith('vuln:') && store.getVulns([key.slice(5)]).length);
      if (!ok) throw new HttpError(400, 'Unknown weakness or vulnerability');
      const status = String(it.status ?? '');
      if (status && !WEAKNESS_STATUSES.includes(status)) throw new HttpError(400, 'Unknown status');
      if (!status) store.db.prepare('DELETE FROM risk_weaknesses WHERE risk_id = ? AND asset_id = ? AND key = ?').run(risk.id, assetId, key);
      else store.setRiskWeakness({ riskId: risk.id, assetId, key, status, note: String(it.note ?? '').slice(0, 1000) }, auth.user.id);
    }
    store.audit({ userId: auth.user.id, registerId: risk.register_id, entity: 'risk', entityId: risk.id, action: 'weaknesses', summary: `${risk.ref}: ${items.map((i) => `${String(i.key).replace(/^\w+:/, '')} ${i.status || 'reset'}`).join(', ').slice(0, 400)}` });
    return vulns.riskView(store.getRisk(risk.id));
  });

  // ----- on an asset -----
  router.get('/api/assets/:id/weaknesses', ({ params, auth }) => {
    const asset = store.getAsset(params.id);
    if (!asset) throw new HttpError(404, 'Asset not found');
    ctx.registerAccess(auth, asset.register_id, 'viewer', 'asset');
    // Decisions taken on the risks this asset is linked to, to show where each item stands.
    const links = store.db.prepare('SELECT rw.key, rw.status, r.id AS risk_id, r.ref, r.register_id FROM risk_weaknesses rw JOIN risks r ON r.id = rw.risk_id WHERE rw.asset_id = ?').all(asset.id).filter((d) => iam.registerRole(auth.user, d.register_id));
    return { ...vulns.assetView(asset), decisions: links };
  });

  // ----- email (administrators) -----
  router.get('/api/admin/mail', { auth: 'admin' }, () => ({ ...publicMail(store.getSetting('mail', DEFAULT_MAIL)), defaultBaseUrl: ctx.defaultBaseUrl(), sent: mailer.sent, failed: mailer.failed, lastError: mailer.lastError }));

  router.put('/api/admin/mail', { auth: 'admin' }, async ({ auth, body }) => {
    const { mail, problems } = cleanMail(await body(), store.getSetting('mail', DEFAULT_MAIL));
    if (problems.includes('host')) throw new HttpError(400, 'Enter the name or address of the mail server');
    if (problems.includes('from')) throw new HttpError(400, 'Enter the sender address, e.g. cypher-risk@your-company.com');
    if (problems.includes('password')) throw new HttpError(400, RETYPE);
    if (problems.includes('baseUrl')) throw new HttpError(400, 'The address of CYPHER-Risk must start with https:// or http://');
    store.setSetting('mail', mail, auth.user.id);
    return { ...publicMail(mail), defaultBaseUrl: ctx.defaultBaseUrl() };
  });

  // Send a test message with the settings on screen (saved or not), and report the server's answer.
  router.post('/api/admin/mail/test', { auth: 'admin' }, async ({ req, auth, body }) => {
    const b = await body();
    const { mail, problems } = cleanMail({ ...b, enabled: true }, store.getSetting('mail', DEFAULT_MAIL));
    if (problems.includes('password')) throw new HttpError(400, RETYPE);
    if (problems.length) throw new HttpError(400, 'Complete the mail server and sender address first');
    const to = String(b.to || auth.user.email || '').trim();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) throw new HttpError(400, 'Enter the address to send the test to');
    const t = makeT(ctx.lang(req, auth));
    const title = t('Test email from CYPHER-Risk: the mail server settings work.');
    const prev = mailer.settings;
    mailer.settings = () => mail;
    try {
      const { text, html } = mailer.compose({ title, link: '', lang: ctx.lang(req, auth), t });
      await sendMail(mail, { to, subject: title, text, html });
    } catch (e) {
      throw new HttpError(400, L('The test email could not be sent: {error}', { error: e.message }));
    } finally {
      mailer.settings = prev;
    }
    store.audit({ userId: auth.user.id, entity: 'settings', entityId: 'mail', action: 'test', summary: to });
    return { ok: true, to };
  });
}
