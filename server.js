#!/usr/bin/env node
// G-Risk server. Zero third-party dependencies: only Node.js built-in modules.
// Configuration comes from environment variables, usually set in g-risk.env (see g-risk.env.example).
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { openDatabase, Store } from './src/server/db.js';
import { Router, HttpError, send, readJson, writeResult, SECURITY_HEADERS } from './src/server/http.js';
import { EventHub } from './src/server/events.js';
import { Iam, REGISTER_ROLES } from './src/server/iam/iam.js';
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

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`\n  G-Risk needs Node.js 22.13 or newer (this computer has ${process.versions.node}).\n  Download the "LTS" version from https://nodejs.org and run G-Risk again.\n`);
  process.exit(1);
}

// ---------- configuration ----------
const env = process.env;
const tlsCert = env.GRISK_TLS_CERT;
const tlsKey = env.GRISK_TLS_KEY;
const config = {
  port: Number(env.GRISK_PORT || env.PORT || 4380),
  host: env.GRISK_HOST || '127.0.0.1',
  dataDir: path.resolve(ROOT, env.GRISK_DATA || 'data'),
  publicUrl: (env.GRISK_PUBLIC_URL || '').replace(/\/+$/, ''),
  https: Boolean(tlsCert && tlsKey),
  allowedHosts: (env.GRISK_ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  trustProxy: env.GRISK_TRUST_PROXY === '1',
};
config.listenUrl = `${config.https ? 'https' : 'http'}://${['0.0.0.0', '::'].includes(config.host) ? 'localhost' : config.host}:${config.port}`;

// ---------- application context ----------
const store = new Store(openDatabase(config.dataDir));
const events = new EventHub();
const iam = new Iam(store, { secureCookies: config.https || config.publicUrl.startsWith('https://') });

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
const orgDefaultLang = () => store.getSetting('branding', DEFAULT_BRANDING)?.defaultLang ?? 'auto';

const ctx = {
  pkg: PKG,
  catalog,
  /**
   * Language of a request: the one the page is showing (X-GRisk-Lang header, or the grisk_lang cookie for
   * downloads and redirects), then the person's saved choice, the organization default, the browser's
   * languages, and finally English.
   */
  lang(req, auth = null) {
    const org = orgDefaultLang();
    return (
      normalizeLang(req?.headers?.['x-grisk-lang']) ??
      normalizeLang(parseCookies(req?.headers?.cookie ?? '').grisk_lang) ??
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
  events,
  iam,
  notifier: new Notifier(store, events, () => normalizeLang(orgDefaultLang()) ?? DEFAULT_LANG),
  builtins,
  library() {
    return [...this.builtins, ...store.listMethodologies()];
  },
  findMethodology(id) {
    return this.builtins.find((m) => m.id === id) ?? store.getMethodology(id);
  },
  publicUrl(req) {
    if (config.publicUrl) return config.publicUrl;
    const proto = config.trustProxy && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0] : config.https ? 'https' : 'http';
    return `${proto}://${req.headers.host}`;
  },
  // Load a register the signed-in user can access with at least `needed` role.
  registerAccess(auth, registerId, needed) {
    const reg = store.getRegister(registerId);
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

// ---------- request guard ----------
// Refuse requests addressed to unexpected host names (DNS rebinding) and cross-site writes (CSRF):
// API writes must carry the X-GRisk header, which other websites cannot add without a CORS
// preflight that this server never approves.
const allowedHosts = new Set(['localhost', '127.0.0.1', '[::1]', config.host.toLowerCase(), ...config.allowedHosts]);
if (config.publicUrl) allowedHosts.add(new URL(config.publicUrl).hostname.toLowerCase());
const anyHost = ['0.0.0.0', '::'].includes(config.host) && !config.publicUrl && !config.allowedHosts.length;

function guard(req, isApi) {
  const host = String(req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
  if (!anyHost && !allowedHosts.has(host)) throw new HttpError(421, L('This server does not answer to "{host}". Add it to GRISK_ALLOWED_HOSTS or GRISK_PUBLIC_URL.', { host }));
  if (isApi && !['GET', 'HEAD'].includes(req.method)) {
    if (req.headers['x-grisk'] !== '1') throw new HttpError(403, 'Missing X-GRisk header');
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
  const auth = iam.readSession(req);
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
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };
const STATIC_ROOTS = [
  ['/core/', path.join(ROOT, 'src', 'core')],
  ['/', path.join(ROOT, 'public')],
];
const APP_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

function serveStatic(res, pathname) {
  for (const [prefix, dir] of STATIC_ROOTS) {
    if (!pathname.startsWith(prefix)) continue;
    let rel;
    try {
      rel = decodeURIComponent(pathname.slice(prefix.length)) || 'index.html';
    } catch {
      return send(res, 400, 'Bad request');
    }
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
  try {
    guard(req, isApi);
    if (!isApi) return serveStatic(res, url.pathname);
    const hit = router.match(req.method, url.pathname);
    if (!hit) throw new HttpError(404, 'Unknown API endpoint');
    const auth = authorize(hit.route, req, url.pathname);
    const out = await hit.route.handler({ params: hit.params, req, res, url, auth, body: () => readJson(req, hit.route.opts.limit) });
    if (out?.__handled) return;
    return writeResult(res, out);
  } catch (e) {
    const status = e.status ?? 500;
    if (status === 500) console.error(e);
    if (res.headersSent) return res.end();
    let who = null;
    try {
      who = iam.readSession(req); // the person's saved language applies to error messages too
    } catch {
      /* no session */
    }
    const lang = ctx.lang(req, who);
    const error = status === 500 ? localize(lang, 'Something went wrong on the server. Details are in the server console.') : localize(lang, e.msg ?? e.message);
    return send(res, status, { error, details: e.details });
  }
}

const server = config.https
  ? https.createServer({ cert: fs.readFileSync(path.resolve(ROOT, tlsCert)), key: fs.readFileSync(path.resolve(ROOT, tlsKey)) }, handle)
  : http.createServer(handle);

setInterval(() => store.purgeSessions(), 3600_000).unref();

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\n  Port ${config.port} is already in use. Set GRISK_PORT to another number in g-risk.env.\n`);
  else console.error(e);
  process.exit(1);
});

server.listen(config.port, config.host, () => {
  const url = config.publicUrl || config.listenUrl;
  console.log(`\n  G-Risk ${PKG.version} is running.`);
  console.log(`  Open ${url} in your browser.`);
  console.log(`  Data folder: ${config.dataDir}`);
  console.log(`  ${ctx.builtins.length} built-in methodologies loaded. Press Ctrl+C to stop.`);
  if (store.countUsers() === 0) console.log('  First run: the browser will ask you to create the administrator account.');
  if (!['127.0.0.1', 'localhost', '::1'].includes(config.host)) {
    console.log(`  Shared mode: reachable from other computers on your network${config.https ? ' over HTTPS' : ''}.`);
    if (!config.https && !config.publicUrl.startsWith('https://')) console.warn('  ! Without HTTPS, passwords cross the network unencrypted. Set GRISK_TLS_CERT and GRISK_TLS_KEY, or put G-Risk behind an HTTPS reverse proxy.');
  }
  console.log('');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close();
    store.db.close();
    process.exit(0);
  });
}
