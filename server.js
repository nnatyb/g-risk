#!/usr/bin/env node
// CYPHER-Risk server. Zero third-party dependencies: only Node.js built-in modules.
// Configuration comes from environment variables, usually set in cypher-risk.env (see cypher-risk.env.example).
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

import { openDatabase, Store } from './src/server/db.js';
import { Router, HttpError, send, readJson, writeResult, SECURITY_HEADERS } from './src/server/http.js';
import { EventHub } from './src/server/events.js';
import { Iam, REGISTER_ROLES, clientIp } from './src/server/iam/iam.js';
import { Notifier } from './src/server/services.js';
import { validateMethodology } from './src/core/validate.js';
import { L, normalizeLang, langFromAcceptLanguage, localize, LANGS, DEFAULT_LANG } from './src/core/i18n.js';
import { extractStrings, localizeMethodology } from './src/core/methodology-i18n.js';
import { parseCookies } from './src/server/iam/iam.js';
import { DEFAULT_BRANDING } from './src/server/report.js';
import { authRoutes } from './src/server/routes/auth.js';
import { adminRoutes } from './src/server/routes/admin.js';
import { workspaceRoutes } from './src/server/routes/workspace.js';
import { collabRoutes } from './src/server/routes/collab.js';
import { methodologyRoutes } from './src/server/routes/methodologies.js';
import { systemRoutes } from './src/server/routes/system.js';
import { assetRoutes } from './src/server/routes/assets.js';
import { vulnRoutes } from './src/server/routes/vulns.js';
import { insightRoutes } from './src/server/routes/insights.js';
import { tokenRoutes } from './src/server/routes/tokens.js';
import { Tokens } from './src/server/iam/tokens.js';
import { acceptanceRoutes } from './src/server/routes/acceptance.js';
import { Mailer, DEFAULT_MAIL } from './src/server/mail.js';
import { VulnService } from './src/server/vulnservice.js';
import { Visibility } from './src/server/visibility.js';
import { DailyBackup } from './src/server/backup.js';
import { AssetSync } from './src/server/assetsync.js';
import { Forwarder } from './src/server/siem.js';
import { integrationRoutes } from './src/server/routes/integrations.js';
import { HubLink, REPORTS, VISUALS } from './src/server/hub.js';
import { hubRoutes } from './src/server/routes/hub.js';
import { loadLibraries } from './src/server/libraries.js';
import { complianceRoutes } from './src/server/routes/compliance.js';
import { supplierRoutes } from './src/server/routes/suppliers.js';
import { versionRoutes } from './src/server/routes/versions.js';
import { assistRoutes } from './src/server/routes/assist.js';
import { workshopRoutes } from './src/server/routes/workshop.js';
import { followRoutes } from './src/server/routes/follow.js';
import { Evidence } from './src/server/evidence.js';
import { Reminders } from './src/server/reminders.js';
import { databaseFile, loadSettings, modernRequest } from './src/server/legacy.js';
import { Care } from './src/server/care.js';
import { Certificate } from './src/server/certificate.js';
import { LogFile } from './src/server/log.js';
import { startWatchdog } from './src/server/watchdog.js';
import { PROBLEMS, clearProblem, homeOf, problemOf, report } from './src/server/startup.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Settings, data and certificates: the program's folder, or CYPHER_RISK_HOME in an installed copy.
const HOME = homeOf(ROOT);
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  report('runtime', { found: process.versions.node }, { home: HOME });
  process.exit(PROBLEMS.runtime.exit);
}

// ---------- configuration ----------
const env = loadSettings(HOME);

// When CYPHER-Risk runs in the background (Windows scheduled task), nobody sees the console: CYPHER_RISK_LOG copies
// everything it prints to a file.
let logFile = null;
if (env.CYPHER_RISK_LOG) {
  logFile = path.resolve(HOME, env.CYPHER_RISK_LOG);
  try {
    const log = new LogFile(logFile);
    for (const level of ['log', 'warn', 'error']) {
      const original = console[level].bind(console);
      console[level] = (...args) => {
        original(...args);
        log.write(args.map((a) => (a instanceof Error ? a.stack : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      };
    }
  } catch (e) {
    console.error(`  ! Cannot write the log file ${logFile}: ${e.message}`);
  }
}

const tlsCert = env.CYPHER_RISK_TLS_CERT;
const tlsKey = env.CYPHER_RISK_TLS_KEY;
const tlsPfx = env.CYPHER_RISK_TLS_PFX; // alternative: one .pfx/.p12 file, as Windows certificate tools export it
const config = {
  port: Number(env.CYPHER_RISK_PORT || env.PORT || 4380),
  host: env.CYPHER_RISK_HOST || '127.0.0.1',
  dataDir: path.resolve(HOME, env.CYPHER_RISK_DATA || 'data'),
  publicUrl: (env.CYPHER_RISK_PUBLIC_URL || '').replace(/\/+$/, ''),
  https: Boolean((tlsCert && tlsKey) || tlsPfx),
  allowedHosts: (env.CYPHER_RISK_ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  trustProxy: env.CYPHER_RISK_TRUST_PROXY === '1',
};
const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];
// Other computers can reach CYPHER-Risk directly (shared mode) or through a reverse proxy.
config.exposed = !LOOPBACK.includes(config.host) || config.trustProxy;
config.listenUrl = `${config.https ? 'https' : 'http'}://${['0.0.0.0', '::'].includes(config.host) ? 'localhost' : config.host}:${config.port}`;

// ---------- problems that stop CYPHER-Risk ----------
function stopWith(id, values = {}) {
  report(id, { port: config.port, host: config.host, dataDir: config.dataDir, database: databaseFile(config.dataDir), backups: path.join(config.dataDir, 'backups'), settings: path.join(HOME, 'cypher-risk.env'), ...values }, { home: HOME });
  process.exit(PROBLEMS[id].exit);
}
for (const event of ['uncaughtException', 'unhandledRejection']) {
  process.on(event, (e) => {
    console.error(e);
    const id = problemOf(e ?? {});
    stopWith(['diskFull', 'dataDamaged'].includes(id) ? id : 'unexpected', { detail: e?.message ?? String(e) });
  });
}
if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) stopWith('settings', { detail: `CYPHER_RISK_PORT=${env.CYPHER_RISK_PORT}` });
if (config.publicUrl && !URL.canParse(config.publicUrl)) stopWith('settings', { detail: `CYPHER_RISK_PUBLIC_URL=${config.publicUrl}` });

// ---------- application context ----------
let store;
try {
  store = new Store(openDatabase(config.dataDir));
} catch (e) {
  stopWith(problemOf(e), { detail: e.message, ...e.values });
}

// First sign-in on a shared server: whoever opens the page first would become administrator, so the
// first administrator must type a one-time setup code that only the person installing CYPHER-Risk can read
// (server window, log file, or data/setup-code.txt). Not needed when CYPHER-Risk only answers on this computer.
const setupCodeFile = path.join(config.dataDir, 'setup-code.txt');
function prepareSetupCode() {
  if (store.countUsers() > 0 || !config.exposed) {
    fs.rmSync(setupCodeFile, { force: true });
    return null;
  }
  try {
    const existing = fs.readFileSync(setupCodeFile, 'utf8').trim();
    if (/^[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$/.test(existing)) return existing;
  } catch {
    /* no code yet */
  }
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I to misread
  const raw = Array.from(crypto.randomBytes(12), (b) => alphabet[b % alphabet.length]).join('');
  const code = raw.match(/.{4}/g).join('-');
  fs.writeFileSync(setupCodeFile, code + '\n', { mode: 0o600 });
  return code;
}
let setupCode = prepareSetupCode();
const events = new EventHub({ alive: (session) => iam.findSession(session) !== null, visible: (user) => visibility.userIds(user) });
const iam = new Iam(store, { secureCookies: config.https || config.publicUrl.startsWith('https://') });
const visibility = new Visibility(store, iam);
const tokens = new Tokens(store, iam);

function loadBuiltins() {
  const dir = path.join(ROOT, 'methodologies');
  const out = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    try {
      const doc = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const v = validateMethodology(doc);
      if (!v.valid) console.warn(`  ! ${f}: ${v.errors.map((e) => e.msg).join('; ')}`);
      else out.push({ ...doc, kind: 'builtin' });
    } catch (e) {
      console.warn(`  ! Could not read methodology ${f}: ${e.message}`);
    }
  }
  return out;
}

// Translations of the built-in methodologies: methodologies/i18n/<lang>/<id>.json.
function loadCatalog(builtins) {
  const catalog = { en: Object.fromEntries(builtins.map((m) => [m.id, extractStrings(m)])) };
  for (const lang of Object.keys(LANGS).filter((l) => l !== 'en')) {
    catalog[lang] = {};
    const dir = path.join(ROOT, 'methodologies', 'i18n', lang);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      try {
        const o = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        catalog[lang][o.id ?? f.replace(/\.json$/, '')] = o;
      } catch (e) {
        console.warn(`  ! Could not read translation ${lang}/${f}: ${e.message}`);
      }
    }
  }
  return catalog;
}

const builtins = loadBuiltins();
const catalog = loadCatalog(builtins);
const libraries = loadLibraries(ROOT, config.dataDir);
const orgDefaultLang = () => store.getSetting('branding', DEFAULT_BRANDING)?.defaultLang ?? 'auto';
// Address of CYPHER-Risk in emails: the public URL, else the address it listens on.
const defaultBaseUrl = () => config.publicUrl || config.listenUrl;
const mailer = new Mailer({
  settings: () => ({ ...DEFAULT_MAIL, ...store.getSetting('mail', {}) }),
  baseUrl: defaultBaseUrl,
  org: () => {
    const b = { ...DEFAULT_BRANDING, ...store.getSetting('branding', {}) };
    return { name: localize(normalizeLang(orgDefaultLang()) ?? DEFAULT_LANG, b.orgName), color: b.primaryColor };
  },
});

const ctx = {
  pkg: PKG,
  setup: {
    get required() {
      return Boolean(setupCode);
    },
    // Constant-time comparison; spaces, dashes and letter case do not matter.
    check(input) {
      if (!setupCode) return true;
      const norm = (x) => String(x ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const a = Buffer.from(norm(input).padEnd(12, '#').slice(0, 64));
      const b = Buffer.from(norm(setupCode).padEnd(12, '#'));
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    },
    done() {
      setupCode = null;
      fs.rmSync(setupCodeFile, { force: true });
    },
  },
  catalog,
  /**
   * Language of a request: the one the page is showing (X-Cypher-Risk-Lang header, or the cypher_risk_lang cookie for
   * downloads and redirects), then the person's saved choice, the organization default, the browser's
   * languages, and finally English.
   */
  lang(req, auth = null) {
    const org = orgDefaultLang();
    return (
      normalizeLang(req?.headers?.['x-cypher-risk-lang']) ??
      normalizeLang(parseCookies(req?.headers?.cookie ?? '').cypher_risk_lang) ??
      normalizeLang(auth?.user?.lang) ??
      normalizeLang(org === 'auto' ? null : org) ??
      langFromAcceptLanguage(req?.headers?.['accept-language']) ??
      DEFAULT_LANG
    );
  },
  // A methodology (or a register's copy of one) with its texts in `lang` where a translation is known.
  localizeMethod(m, lang) {
    return lang && m ? localizeMethodology(m, lang, catalog) : m;
  },
  // Show a risk's stored results with the level names of the (localized) methodology.
  localizeRisk(risk, method) {
    if (!risk) return risk;
    const bands = method?.components?.levels?.bands ?? [];
    const fix = (res) => {
      const b = res?.band && bands.find((x) => x.id === res.band.id);
      return b ? { ...res, band: { ...res.band, label: b.label, action: b.action } } : res;
    };
    return { ...risk, inherent_result: fix(risk.inherent_result), residual_result: fix(risk.residual_result) };
  },
  // A register with its methodology, risks and statistics in `lang`.
  localizeRegister(reg, lang) {
    const methodology = this.localizeMethod(reg.methodology, lang);
    return { ...reg, methodology };
  },
  config,
  store,
  tokens,
  events,
  iam,
  visibility,
  notifier: new Notifier(store, events, () => normalizeLang(orgDefaultLang()) ?? DEFAULT_LANG, mailer),
  mailer,
  defaultBaseUrl,
  builtins,
  libraries,
  // The methodologies a person may see.
  library(user) {
    const ids = visibility.methodologies(user);
    return [...this.builtins, ...store.listMethodologies().filter((m) => ids.has(m.id))];
  },
  findMethodology(id, user = null) {
    const builtin = this.builtins.find((m) => m.id === id);
    if (builtin) return builtin;
    return user && !visibility.methodologies(user).has(id) ? null : store.getMethodology(id);
  },
  publicUrl(req) {
    if (config.publicUrl) return config.publicUrl;
    const proto = config.trustProxy && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0] : config.https ? 'https' : 'http';
    return `${proto}://${req.headers.host}`;
  },
  // Load a register the signed-in user can access with at least `needed` role.
  // kind: 'risk' (default), 'asset', or 'any' for features both kinds share (sharing, discussion, activity).
  registerAccess(auth, registerId, needed, kind = 'risk') {
    const found = store.getRegister(registerId);
    const reg = found && (kind === 'any' || found.kind === kind) ? found : null;
    const role = reg ? iam.registerRole(auth.user, reg.id) : null;
    if (!reg || !role) throw new HttpError(404, 'Register not found, or it has not been shared with you');
    if (!iam.atLeast(role, needed)) {
      throw new HttpError(403, L('Your role in this register is {role}; this needs {needed} or higher.', { role: L(REGISTER_ROLES[role].label), needed: L(REGISTER_ROLES[needed].label) }));
    }
    return { reg, role };
  },
};

const router = new Router();
authRoutes(router, ctx);
adminRoutes(router, ctx);
workspaceRoutes(router, ctx);
collabRoutes(router, ctx);
methodologyRoutes(router, ctx);
systemRoutes(router, ctx);
assetRoutes(router, ctx);
ctx.backups = new DailyBackup({ db: store.db, dataDir: config.dataDir, keep: env.CYPHER_RISK_BACKUP_KEEP ? Number(env.CYPHER_RISK_BACKUP_KEEP) : 7 });
ctx.vulns = new VulnService({ store, notifier: ctx.notifier, events, iam });
vulnRoutes(router, ctx);
insightRoutes(router, ctx);
tokenRoutes(router, ctx);
acceptanceRoutes(router, ctx);
complianceRoutes(router, ctx);
versionRoutes(router, ctx);
supplierRoutes(router, ctx);
ctx.evidence = new Evidence({ store, dataDir: config.dataDir });
ctx.reminders = new Reminders({ store, notifier: ctx.notifier, suppliers: ctx.suppliers });
followRoutes(router, ctx);
workshopRoutes(router, ctx);
assistRoutes(router, ctx);
ctx.sync = new AssetSync({ store, events, notifier: ctx.notifier, vulns: ctx.vulns, lang: () => normalizeLang(orgDefaultLang()) ?? DEFAULT_LANG });
ctx.siem = new Forwarder({ store, notifier: ctx.notifier, events, dataDir: config.dataDir, version: PKG.version });
integrationRoutes(router, ctx);
ctx.hub = new HubLink({ store, notifier: ctx.notifier, version: PKG.version, instance: ctx.siem.instance, baseUrl: defaultBaseUrl, lang: () => normalizeLang(orgDefaultLang()) ?? DEFAULT_LANG, localizeMethod: (m, lang) => ctx.localizeMethod(m, lang) });
hubRoutes(router, ctx);

// Every event of the log carries the address of the person whose request caused it. Once the request has done its
// work, the event log pages that are open and the log servers are told.
const currentRequest = new AsyncLocalStorage();
store.requestIp = () => (currentRequest.getStore() ? clientIp(currentRequest.getStore()).replace(/^::ffff:/, '') : '');
let told = false;
store.onAudit = () => {
  ctx.siem.wake();
  if (told) return;
  told = true;
  setTimeout(() => {
    told = false;
    const admins = store.db.prepare("SELECT id FROM users WHERE role = 'admin' AND disabled = 0").all().map((u) => u.id);
    events.publish('log', { lastId: store.lastEventId() }, admins);
  }, 250).unref();
};

// ---------- request guard ----------
// Refuse requests addressed to unexpected host names (DNS rebinding) and cross-site writes (CSRF):
// API writes must carry the X-Cypher-Risk header, which other websites cannot add without a CORS
// preflight that this server never approves.
const allowedHosts = new Set(['localhost', '127.0.0.1', '[::1]', config.host.toLowerCase(), ...config.allowedHosts]);
if (config.publicUrl) allowedHosts.add(new URL(config.publicUrl).hostname.toLowerCase());
const anyHost = ['0.0.0.0', '::'].includes(config.host) && !config.publicUrl && !config.allowedHosts.length;

function guard(req, isApi) {
  const host = String(req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
  if (!anyHost && !allowedHosts.has(host)) throw new HttpError(421, L('This server does not answer to "{host}". Add it to CYPHER_RISK_ALLOWED_HOSTS or CYPHER_RISK_PUBLIC_URL.', { host }));
  // The answer of a SAML sign-in service is posted from its own site. It is signed, and it signs nobody in by itself.
  if (req.method === 'POST' && /^\/api\/auth\/saml\/[\w-]+\/acs$/.test(req.url)) return;
  if (isApi && !['GET', 'HEAD'].includes(req.method)) {
    // A browser never adds an access token by itself, so requests that carry one cannot be forged by another site.
    if (req.headers['x-cypher-risk'] !== '1' && !Tokens.of(req)) throw new HttpError(403, 'Missing X-Cypher-Risk header');
    const origin = req.headers.origin;
    if (origin) {
      let originHost = null;
      try {
        originHost = new URL(origin).host;
      } catch {
        /* "null" or malformed origin */
      }
      if (originHost !== req.headers.host) throw new HttpError(403, 'Cross-origin request refused');
    }
  }
}

// Users who must change their password or enrol MFA can only reach these endpoints.
const RESTRICTED_OK = /^\/api\/(me(\/|$)|auth\/|settings\/branding$|events$)/;

function authorize(route, req, pathname) {
  const token = Tokens.of(req);
  const auth = token ? tokens.open(req, token) : iam.readSession(req);
  if (token) tokens.check(auth, route);
  const need = route.opts.auth;
  if (need === 'none') return auth;
  if (!auth) throw new HttpError(401, 'Please sign in');
  if (need === 'session') return auth;
  if (auth.session.mfa_pending) throw new HttpError(401, 'Two-factor verification required');
  const sec = iam.security();
  const mustEnrol = sec.requireMfaForLocal && auth.user.source === 'local' && !auth.user.mfa_enabled;
  if ((auth.user.must_change_password || mustEnrol) && !RESTRICTED_OK.test(pathname)) {
    throw new HttpError(403, auth.user.must_change_password ? 'Please change your password first' : 'Please turn on two-factor authentication first');
  }
  if (need === 'admin' && auth.user.role !== 'admin') throw new HttpError(403, 'Administrators only');
  return auth;
}

// ---------- static files ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };
const STATIC_ROOTS = [
  ['/core/', path.join(ROOT, 'src', 'core')],
  ['/', path.join(ROOT, 'public')],
];
const APP_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

// The visuals and reports the GRC Hub shows in a frame: the only page another site may frame, and only that Hub.
const EMBED = /^\/embed\/v1\/(report\/)?([a-z]+)$/;
function serveEmbed(res, pathname) {
  const [, report, name] = EMBED.exec(pathname) ?? [];
  const origin = ctx.hub.origin();
  if (!origin || !(report ? REPORTS : VISUALS).includes(name)) return send(res, 404, 'Not found');
  const { 'x-frame-options': never, ...headers } = SECURITY_HEADERS;
  const page = fs.readFileSync(path.join(ROOT, 'public', 'embed.html'), 'utf8').replace('data-hub=""', `data-hub="${origin.replace(/[^\w.:/[\]-]/g, '')}"`);
  res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store', 'content-security-policy': APP_CSP.replace("frame-ancestors 'none'", `frame-ancestors ${origin}`).replace("form-action 'self'", "form-action 'none'"), ...headers });
  res.end(page);
}

function serveStatic(res, pathname) {
  if (pathname.startsWith('/embed/')) return serveEmbed(res, pathname);
  for (const [prefix, dir] of STATIC_ROOTS) {
    if (!pathname.startsWith(prefix)) continue;
    let rel;
    try {
      rel = decodeURIComponent(pathname.slice(prefix.length)) || 'index.html';
    } catch {
      return send(res, 400, 'Bad request');
    }
    if (rel.includes('\0')) return send(res, 400, 'Bad request');
    const file = path.resolve(dir, rel);
    if (!file.startsWith(dir + path.sep)) return send(res, 403, 'Forbidden');
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'content-security-policy': APP_CSP, ...SECURITY_HEADERS });
      return fs.createReadStream(file).pipe(res);
    }
    if (prefix === '/' && !path.extname(rel)) {
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache', 'content-security-policy': APP_CSP, ...SECURITY_HEADERS });
      return fs.createReadStream(path.join(dir, 'index.html')).pipe(res);
    }
  }
  return send(res, 404, 'Not found');
}

// ---------- server ----------
async function handle(req, res) {
  let url;
  try {
    url = new URL(req.url, 'http://placeholder');
  } catch {
    return send(res, 400, 'Bad request');
  }
  const isApi = url.pathname.startsWith('/api/');
  let auth = null;
  try {
    modernRequest(req.headers);
    guard(req, isApi);
    res.acceptsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    if (!isApi) return serveStatic(res, url.pathname);
    const hit = router.match(req.method, url.pathname);
    if (!hit) throw new HttpError(404, 'Unknown API endpoint');
    auth = authorize(hit.route, req, url.pathname);
    const out = await hit.route.handler({ params: hit.params, req, res, url, auth, body: () => readJson(req, hit.route.opts.limit) });
    if (out?.__handled) return;
    return writeResult(res, out);
  } catch (e) {
    const status = e.status ?? 500;
    if (status === 500) console.error(e);
    if (res.headersSent) return res.end();
    let lang = 'en';
    try {
      lang = ctx.lang(req, auth ?? (Tokens.of(req) ? null : iam.readSession(req))); // the person's saved language applies to error messages too
    } catch {
      /* answer in English rather than not at all */
    }
    const error = status === 500 ? localize(lang, 'Something went wrong on the server. Details are in the server console.') : localize(lang, e.msg ?? e.message);
    return send(res, status, { error, details: e.details });
  }
}

let certificate = null;
function tlsOptions() {
  const read = (file) => {
    const p = path.resolve(HOME, file);
    try {
      return fs.readFileSync(p);
    } catch (e) {
      stopWith('certMissing', { file: p, detail: e.code ?? e.message });
    }
  };
  // Ours is renewed before it ends, also while CYPHER-Risk runs.
  if (!tlsPfx) {
    for (const f of [tlsCert, tlsKey]) read(f);
    try {
      certificate = new Certificate({ cert: path.resolve(HOME, tlsCert), key: path.resolve(HOME, tlsKey), dataDir: config.dataDir });
      certificate.load();
      certificate.renew();
    } catch (e) {
      stopWith('certInvalid', { detail: e.message });
    }
  }
  const options = tlsPfx
    ? { pfx: read(tlsPfx), passphrase: env.CYPHER_RISK_TLS_PFX_PASSWORD ?? '' }
    : { cert: certificate.current.cert, key: certificate.current.key };
  try {
    https.createServer(options).close();
  } catch (e) {
    stopWith('certInvalid', { detail: e.message });
  }
  if (options.cert) {
    const until = new Date(new crypto.X509Certificate(options.cert).validTo);
    if (until < new Date()) report('certExpired', { date: until.toISOString().slice(0, 10) }, { home: HOME, print: console.warn });
  }
  return options;
}

// Whatever goes wrong with one request, the others must go on.
const listener = (req, res) =>
  currentRequest.run(req, () => handle(req, res)).catch((e) => {
    console.error(e);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    res.end();
  });

const server = config.https ? https.createServer(tlsOptions(), listener) : http.createServer(listener);

setInterval(() => store.purgeSessions(), 3600_000).unref();
ctx.snapshotAll();
setInterval(() => ctx.snapshotAll(), 3600_000).unref();
// Acceptances whose date has passed.
ctx.endAcceptances();
setInterval(() => ctx.endAcceptances(), 3600_000).unref();
// A minute after the start, so that the copy does not slow it down, then every hour: the copy of the day, free space
// and the certificate.
const care = new Care({
  dataDir: config.dataDir, backups: ctx.backups, certificate, notifier: ctx.notifier,
  admins: () => store.db.prepare("SELECT id FROM users WHERE role = 'admin' AND disabled = 0").all().map((u) => u.id),
});
care.onCertificate = ({ cert, key }) => server.setSecureContext({ cert, key });
ctx.care = care;
// Every hour: evidence nobody refers to, the reminders of the day and the versions kept every month or quarter.
const hourly = () => {
  ctx.evidence.clean();
  ctx.reminders.tick();
  ctx.autoVersions();
};
setTimeout(hourly, 120_000).unref();
setInterval(hourly, 3600_000).unref();
care.start([() => store.purgeSessions(), () => ctx.snapshotAll(), () => ctx.endAcceptances(), hourly]);
ctx.sync.start();
ctx.siem.start();
ctx.hub.start();

server.on('error', (e) => {
  stopWith({ EADDRINUSE: 'portUsed', EACCES: 'portDenied', EADDRNOTAVAIL: 'address', ENOTFOUND: 'address' }[e.code] ?? 'unexpected', { detail: e.message });
});

server.listen(config.port, config.host, () => {
  clearProblem(HOME, config.dataDir);
  care.started();
  startWatchdog({ log: logFile });
  const url = config.publicUrl || config.listenUrl;
  console.log(`\n  CYPHER-Risk ${PKG.version} is running.`);
  console.log(`  Open ${url} in your browser.`);
  console.log(`  Data folder: ${config.dataDir}`);
  console.log(`  ${ctx.builtins.length} built-in methodologies loaded. Press Ctrl+C to stop.`);
  if (setupCode) {
    console.log('  First run: open the address above and create the administrator account.');
    console.log(`  The page asks for this one-time setup code: ${setupCode}`);
    console.log(`  (also saved in ${setupCodeFile} until the administrator is created)`);
  } else if (store.countUsers() === 0) console.log('  First run: the browser will ask you to create the administrator account.');
  if (!LOOPBACK.includes(config.host)) {
    console.log(`  Shared mode: reachable from other computers on your network${config.https ? ' over HTTPS' : ''}.`);
    if (!config.https && !config.publicUrl.startsWith('https://')) console.warn('  ! Without HTTPS, passwords cross the network unencrypted. Set CYPHER_RISK_TLS_CERT and CYPHER_RISK_TLS_KEY, or put CYPHER-Risk behind an HTTPS reverse proxy.');
  }
  console.log('');
});

function stop() {
  server.close();
  store.db.close();
  care.stopped();
  process.exit(0);
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, stop);
// Windows has no such signals: its service asks by closing the input, which also happens if the service itself dies.
if (env.CYPHER_RISK_STOP_ON_INPUT_END === '1') process.stdin.on('end', stop).on('error', stop).resume();
