// The connection with CYPHER GRC-Hub: sends the versions of a register people chose to send, and checks the
// passes with which the Hub shows our visuals and reports. CYPHER-Risk always calls the Hub, never the reverse.
// The format is "CYPHER Connect" version 1, described in docs/cypher-connect.md.
import crypto from 'node:crypto';
import { L, localize } from '../core/i18n.js';
import { bandsOf, currentResult } from '../core/stats.js';
import { aboveAppetite } from '../core/acceptance.js';
import { commonLevels, DEFAULT_COMPARISON } from '../core/money.js';
import { controlById, strategyOfOption } from '../core/kb/index.js';
import { frameworkById, frameworkItems } from '../core/libraries.js';
import { APP_NAME } from '../core/app.js';
import { request, serverCertificate, OutboundError } from './outbound.js';

export const FORMAT = 'cypher-connect/1';
export const PROVIDER_ID = 'grc-hub';
export const VISUALS = ['heatmap', 'levels', 'common', 'trend', 'categories', 'top', 'actions', 'reviews', 'owners', 'controls', 'indicators', 'exposure', 'compliance', 'suppliers'];
export const REPORTS = ['register', 'applicability'];
export const MAX_BYTES = 20_000_000;
const PATH = '/api/connect/risk/v1/deliveries';
const KEY = PROVIDER_ID; // of the setting that holds the connection
const MIN = 60_000;
const HOUR = 60 * MIN;
const WAITS = [MIN, 5 * MIN, 15 * MIN, HOUR];
const PASS_SECONDS = 300;
const OLD_KEY = 10 * MIN; // passes made with the key before the last one

export const HUB_SCHEMA = `
-- Registers an administrator allows to be sent to the GRC Hub, and the version the Hub has.
-- A row outlives its register: the numbers of the deliveries must never go back.
CREATE TABLE IF NOT EXISTS hub_registers (
  register_id TEXT PRIMARY KEY,
  shared INTEGER NOT NULL DEFAULT 0,
  sequence INTEGER NOT NULL DEFAULT 0,
  version_id TEXT,
  applied_at TEXT
);
CREATE TABLE IF NOT EXISTS hub_deliveries (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  register_id TEXT NOT NULL,
  version_id TEXT,
  sequence INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);
`;

// ---------- keys, signatures and passes ----------
const hmac = (key, text) => crypto.createHmac('sha256', key).update(text).digest();
export const deliveryKey = (secret) => hmac(secret, 'cypher-connect/v1/delivery');
export const viewKey = (secret) => hmac(secret, 'cypher-connect/v1/view');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);

/** { id, secret } of a connection key made by the Hub, or null. */
export function readKey(text) {
  const m = /^cypher-connect-1\.([A-Za-z0-9-]{1,80})\.([\w-]{43,200})$/.exec(String(text ?? '').trim());
  return m ? { id: m[1], secret: m[2] } : null;
}
export function signature(secret, { path, timestamp, delivery, body }) {
  const digest = crypto.createHash('sha256').update(body).digest('hex');
  return `v1=${hmac(deliveryKey(secret), ['POST', path, timestamp, delivery, digest].join('\n')).toString('hex')}`;
}
export const makePass = (key, fields) => {
  const payload = Buffer.from(JSON.stringify(fields)).toString('base64url');
  return `${payload}.${hmac(key, payload).toString('base64url')}`;
};
/** The fields of a pass: { fields }, or { code } that says why it is refused. keyOf(cid) gives the key, or null. */
export function readPass(pass, keyOf, now = Date.now(), seconds = PASS_SECONDS) {
  const [payload, mac, more] = String(pass ?? '').slice(0, 20_000).split('.');
  const bad = { code: 'pass_invalid' };
  if (!payload || !mac || more !== undefined) return bad;
  let f;
  try {
    f = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return bad;
  }
  const key = f && typeof f === 'object' ? keyOf(f.cid) : null;
  if (!key || !same(hmac(key, payload), Buffer.from(mac, 'base64url'))) return bad;
  if (f.v !== 1 || !Number.isInteger(f.iat) || !Number.isInteger(f.exp) || f.exp - f.iat > seconds || !(f.reg === 'all' || Array.isArray(f.reg))) return bad;
  const at = now / 1000;
  if (f.iat > at + PASS_SECONDS) return bad; // the clocks may differ a little, as for deliveries
  return at >= f.exp ? { code: 'pass_expired' } : { fields: f };
}

// ---------- what a delivery holds ----------
const STATUS = { open: 'open', 'in treatment': 'in_treatment', monitoring: 'monitoring', accepted: 'accepted', closed: 'closed' };
const STRATEGY = { likelihood: 'reduce', impact: 'reduce' };

/** The ISO/IEC 27001 controls and PCI DSS requirements each control of the library helps to meet. */
function controlReferences() {
  const out = new Map();
  const add = (control, framework, ref) => {
    const list = out.get(control) ?? out.set(control, []).get(control);
    if (!list.some((x) => x.framework === framework && x.ref === ref)) list.push({ framework, ref });
  };
  const iso = frameworkById.get('iso-27001');
  if (iso) for (const item of frameworkItems(iso)) for (const c of item.controls ?? []) add(c, 'iso-27001', item.id);
  for (const c of controlById.values()) {
    for (const r of c.refs ?? []) {
      const [, a] = /^ISO\/IEC 27001 (A\.[\d.]+)$/.exec(r) ?? [];
      const [, p] = /^PCI DSS v[\d.]+ Req\. ([\w.]+)$/.exec(r) ?? [];
      if (a) add(c.id, 'iso-27001', a);
      if (p) add(c.id, 'pci-dss', p);
    }
  }
  return out;
}

/** The body of a version: `doc` as kept by versions.js, its methodology already in the language of the organization. */
export function registerMessage({ source, sequence, version, doc, wants, comparison = DEFAULT_COMPARISON, person = () => null }) {
  const m = doc.methodology;
  const bands = bandsOf(m);
  const common = commonLevels(m, comparison);
  const appetite = bands.findIndex((b) => b.id === m.components.levels?.appetite);
  const open = doc.risks.filter((r) => r.status !== 'closed');
  const who = (id, name) => (id || name ? { name: name || person(id)?.display_name || '', email: person(id)?.email || null } : null);
  const refs = wants.actions ? controlReferences() : null;
  const level = (res) => (res?.complete ? res.band?.id ?? null : null);
  const home = `/#/registers/${doc.register.id}`;
  return {
    format: FORMAT,
    type: 'register.version',
    source,
    sequence,
    register: {
      id: doc.register.id,
      name: doc.register.name,
      method: { id: m.id, name: m.name },
      levels: bands.map((b, i) => ({ id: b.id, label: b.label, color: b.color, rank: i + 1, common: common[b.id] ?? null, aboveAppetite: appetite >= 0 && i > appetite })),
      link: home,
    },
    version: { id: version.id, name: version.name, createdAt: version.created_at, createdBy: person(version.created_by)?.display_name ?? null },
    summary: { open: open.length, closed: doc.risks.length - open.length, aboveAppetite: open.filter((r) => aboveAppetite(m, currentResult(r))).length, notAssessed: open.filter((r) => !currentResult(r)).length },
    risks: wants.riskList === false ? [] : doc.risks.map((r) => {
      const decision = strategyOfOption(r.treatment?.option);
      return {
        id: r.id,
        ref: r.ref,
        title: r.title,
        status: STATUS[r.status] ?? 'open',
        level: level(currentResult(r)),
        initialLevel: level(r.inherent_result),
        owner: who(r.owner_id, r.owner),
        reviewDate: r.review_date || null,
        treatment: STRATEGY[decision] ?? decision,
        acceptance: r.acceptance?.state === 'approved' ? { until: r.acceptance.until, approvedBy: r.acceptance.decided_name || null } : null,
        link: `${home}/risks/${r.id}`,
        ...(refs ? { actions: (r.treatment?.actions ?? []).map((a) => ({ id: a.id, title: a.title, description: a.note || '', status: a.status.replace(' ', '_'), owner: who(a.owner_id, a.owner), due: a.due || null, doneAt: a.done_at || null, controls: refs.get(a.control) ?? [] })) } : {}),
      };
    }),
  };
}

// ---------- the connection ----------
const isLocal = (host) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
/** The address of the Hub, checked. Plain HTTP only inside this computer. */
export function cleanHubUrl(value) {
  const s = String(value ?? '').trim().replace(/\/+$/, '');
  const u = URL.canParse(s) ? new URL(s) : null;
  if (!u || !['http:', 'https:'].includes(u.protocol) || u.username || u.search || u.hash) throw new OutboundError(L('Enter the address of the GRC Hub, such as https://hub.example.com'));
  if (u.protocol === 'http:' && !isLocal(u.hostname)) throw new OutboundError(L('The address of the GRC Hub must start with https://'));
  return s;
}
const cleanOrigin = (value) => {
  const u = URL.canParse(String(value ?? '')) ? new URL(value) : null;
  return u && ['http:', 'https:'].includes(u.protocol) ? u.origin : null;
};
const iso = () => new Date().toISOString();

export class HubLink {
  /** options: store, notifier, version, instance, baseUrl(), lang(), localizeMethod(m, lang) */
  constructor(options) {
    Object.assign(this, options);
    this.timer = null;
    this.busy = null;
  }

  // ----- what is stored -----
  get() {
    return this.store.getSetting(KEY, null);
  }
  #save(x) {
    // Not through setSetting: this is written after each delivery, and would fill the event log.
    this.store.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(x));
    return x;
  }
  #patch(fields) {
    const cur = this.get();
    return cur ? this.#save({ ...cur, ...fields }) : null;
  }
  register(id) {
    return this.store.db.prepare('SELECT * FROM hub_registers WHERE register_id = ?').get(id) ?? null;
  }
  registers() {
    return this.store.db.prepare('SELECT * FROM hub_registers WHERE shared = 1').all();
  }
  deliveries(registerId = null) {
    return this.store.db.prepare('SELECT * FROM hub_deliveries WHERE ?1 IS NULL OR register_id = ?1 ORDER BY n').all(registerId);
  }

  // ----- connecting -----
  start() {
    setInterval(() => this.wake(), 20_000).unref();
    setInterval(() => this.daily(), HOUR).unref();
    this.wake();
  }

  /** Tries a connection before it is saved. Answers { ok, answer } or { ok: false, error, certificate }. */
  async try(candidate) {
    try {
      return { ok: true, answer: await this.#hello(candidate) };
    } catch (e) {
      if (!e.msg) throw e;
      let certificate = null;
      if (e.untrusted) certificate = await serverCertificate(candidate.url).catch(() => null);
      return { ok: false, error: e.msg, code: e.code ?? null, certificate };
    }
  }

  /** Saves the connection after it was tried. `input`: { url, id, secret, cert, signIn }. */
  save(input, answer) {
    const before = this.get();
    const newKey = before && (before.id !== input.id || before.secret !== input.secret);
    if (before?.organisation?.id && before.organisation.id !== answer.organisation.id) this.#forgetApplied();
    this.#save({
      ...(before ?? { createdAt: iso() }), ...input,
      ...(newKey ? { previous: { id: before.id, secret: before.secret, until: Date.now() + OLD_KEY } } : {}),
    });
    return this.#heard(answer);
  }

  disconnect() {
    this.store.tx(() => {
      this.store.db.prepare('DELETE FROM settings WHERE key = ?').run(KEY);
      this.store.db.exec('DELETE FROM hub_deliveries; UPDATE hub_registers SET shared = 0, version_id = NULL, applied_at = NULL');
    });
    this.store.deleteProvider(PROVIDER_ID);
  }

  #forgetApplied() {
    this.store.db.exec('DELETE FROM hub_deliveries; UPDATE hub_registers SET version_id = NULL, applied_at = NULL');
  }

  /** Where the Hub's menu leads, so that people are signed in on the way. Null when nothing was set up. */
  startPath(x = this.get()) {
    const p = x?.signIn && x.signIn !== 'none' ? this.store.getProvider(x.signIn === 'hub' ? PROVIDER_ID : x.signIn) : null;
    return p?.enabled && ['oidc', 'saml'].includes(p.type) ? `/api/auth/${p.type}/${encodeURIComponent(p.id)}/start` : null;
  }

  source() {
    return { app: APP_NAME, version: this.version, installationId: this.instance, baseUrl: this.baseUrl() };
  }

  async #hello(x) {
    const start = this.startPath(x);
    const base = this.baseUrl();
    const body = { format: FORMAT, type: 'connection.test', source: { ...this.source(), signIn: { redirectUri: `${base}/api/auth/oidc/${PROVIDER_ID}/callback`, startUrl: start ? base + start : null }, visuals: VISUALS, reports: REPORTS } };
    const a = await this.#post(x, crypto.randomUUID(), JSON.stringify(body));
    const origin = cleanOrigin(a.hub?.origin);
    if (a.format !== FORMAT || !origin || !a.organisation?.id) throw new OutboundError(L('This address answers, but not as a GRC Hub that can work with this version of CYPHER-Risk.'));
    const str = (v, n = 200) => String(v ?? '').slice(0, n);
    // People are only sent to sign in at the Hub itself.
    const issuer = str(a.signIn?.issuer, 300).replace(/\/+$/, '');
    const signIn = a.signIn?.clientId && [origin, new URL(x.url).origin].includes(cleanOrigin(issuer)) ? { issuer, clientId: str(a.signIn.clientId, 300) } : null;
    return { hub: { version: str(a.hub.version, 40), origin }, organisation: { id: str(a.organisation.id), name: str(a.organisation.name) }, wants: { riskList: a.wants?.riskList !== false, actions: a.wants?.actions === true }, hubSignIn: signIn };
  }

  /** What the Hub answered: kept, and put to use. */
  #heard(answer) {
    const before = this.get();
    const x = this.#save({ ...before, ...answer, paused: null, error: null, failures: 0, lastOk: iso() });
    this.#provider(x);
    this.store.db.prepare("UPDATE hub_deliveries SET next_at = 0 WHERE state = 'waiting'").run();
    // The Hub now wants more or less than what it has: the last version of each register goes again.
    if (before.wants && JSON.stringify(before.wants) !== JSON.stringify(answer.wants)) {
      for (const r of this.registers()) if (r.version_id && !this.#waiting(r.register_id)) this.#queue('register.version', r.register_id, r.version_id, null);
    }
    this.wake();
    return x;
  }

  /** The Hub as a sign-in service: made and kept up to date from what it answers. It never makes an administrator. */
  #provider(x) {
    const cur = this.store.getProvider(PROVIDER_ID);
    if (x.signIn !== 'hub' || !x.hubSignIn) {
      if (cur?.enabled) this.store.saveProvider({ ...cur, enabled: false });
      return;
    }
    const config = {
      defaultRole: 'member', autoProvision: true, requireGroup: true, linkByEmail: false, buttonLabel: '', scopes: 'openid profile email', clientSecret: '',
      groupMappings: ['manager', 'member', 'auditor'].map((role) => ({ match: `cypher-risk:${role}`, role, groupId: '' })),
      ...cur?.config, ...x.hubSignIn, cert: x.cert ?? null,
    };
    this.store.saveProvider({ id: PROVIDER_ID, type: 'oidc', name: cur?.name ?? 'GRC Hub', enabled: true, config });
  }

  /** Asks the Hub again what it wants, and tells it how we can be reached. */
  async test() {
    const x = this.get();
    const start = this.startPath(x);
    const r = await this.try(x);
    if (r.ok) {
      this.#heard(r.answer);
      // The first answer may have set up the sign-in: the Hub must know the address that results.
      if (this.startPath() !== start) this.#heard(await this.#hello(this.get()));
    } else this.#patch({ error: r.error, lastTry: iso() });
    return r;
  }

  async daily() {
    const x = this.get();
    if (!x || x.paused || Date.now() - Date.parse(x.lastOk ?? 0) < 23 * HOUR) return;
    await this.test().catch((e) => console.error(e));
  }

  // ----- sending -----
  #waiting(registerId) {
    return Boolean(this.store.db.prepare("SELECT 1 AS x FROM hub_deliveries WHERE register_id = ? AND state = 'waiting'").get(registerId));
  }

  #queue(type, registerId, versionId, userId) {
    const db = this.store.db;
    db.prepare('INSERT OR IGNORE INTO hub_registers (register_id) VALUES (?)').run(registerId);
    const { sequence } = db.prepare('UPDATE hub_registers SET sequence = sequence + 1 WHERE register_id = ? RETURNING sequence').get(registerId);
    db.prepare("DELETE FROM hub_deliveries WHERE register_id = ? AND state = 'failed'").run(registerId);
    db.prepare('INSERT INTO hub_deliveries (id, type, register_id, version_id, sequence, created_by, created_at) VALUES (?,?,?,?,?,?,?)').run(crypto.randomUUID(), type, registerId, versionId, sequence, userId, iso());
  }

  send(registerId, versionId, userId) {
    this.#queue('register.version', registerId, versionId, userId);
    this.wake();
  }

  /** Allows or stops the sending of a register. Stopped: the Hub is told, and its visuals stop at once. */
  share(registerId, on) {
    const r = this.register(registerId);
    if (Boolean(r?.shared) === on) return false;
    const db = this.store.db;
    this.store.tx(() => {
      if (on) return db.prepare('INSERT INTO hub_registers (register_id, shared) VALUES (?, 1) ON CONFLICT(register_id) DO UPDATE SET shared = 1').run(registerId);
      const known = r.version_id || this.#waiting(registerId);
      db.prepare('DELETE FROM hub_deliveries WHERE register_id = ?').run(registerId);
      db.prepare('UPDATE hub_registers SET shared = 0, version_id = NULL, applied_at = NULL WHERE register_id = ?').run(registerId);
      if (known) this.#queue('register.withdrawn', registerId, null, null);
    });
    this.wake();
    return true;
  }

  /** Whether a version must stay, because the Hub shows it or is about to. */
  uses(versionId) {
    return Boolean(this.store.db.prepare("SELECT 1 AS x FROM hub_registers WHERE version_id = ?1 UNION SELECT 1 FROM hub_deliveries WHERE version_id = ?1 AND state = 'waiting'").get(versionId));
  }

  wake() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush().catch((e) => console.error(e));
    }, 300);
    this.timer.unref();
  }

  /** Sends everything that is due, in order for each register. */
  flush() {
    this.busy ??= this.#flush().finally(() => (this.busy = null));
    return this.busy;
  }

  async #flush() {
    // Registers deleted since they were shared.
    for (const r of this.registers()) if (!this.store.getRegister(r.register_id)) this.share(r.register_id, false);
    for (;;) {
      const x = this.get();
      if (!x || x.paused) return;
      const d = this.store.db.prepare("SELECT * FROM hub_deliveries d WHERE state = 'waiting' AND next_at <= ? AND NOT EXISTS (SELECT 1 FROM hub_deliveries e WHERE e.register_id = d.register_id AND e.state = 'waiting' AND e.n < d.n) ORDER BY n LIMIT 1").get(Date.now());
      if (!d) return;
      try {
        const body = this.#body(d, x);
        if (body.length > MAX_BYTES) throw Object.assign(new OutboundError(L('This register is larger than the 20 MB a delivery can hold.')), { give: 'up' });
        const a = await this.#post(x, d.id, body);
        this.#delivered(d, a);
      } catch (e) {
        if (!e.msg) console.error(e);
        if (!this.#failed(d, e)) return;
      }
    }
  }

  #body(d, x) {
    const source = this.source();
    if (d.type === 'register.withdrawn') return Buffer.from(JSON.stringify({ format: FORMAT, type: d.type, source, sequence: d.sequence, register: { id: d.register_id } }));
    const v = this.store.getVersion(d.version_id);
    if (!v?.intact || !v.doc) throw Object.assign(new OutboundError(L('This version was deleted or changed since it was sent.')), { give: 'up' });
    const doc = { ...v.doc, methodology: this.localizeMethod(v.doc.methodology, this.lang()) };
    const message = registerMessage({ source, sequence: d.sequence, version: v, doc, wants: x.wants ?? {}, comparison: { ...DEFAULT_COMPARISON, ...this.store.getSetting('comparison', {}) }, person: (id) => (id ? this.store.getUser(id) : null) });
    return Buffer.from(JSON.stringify(message));
  }

  async #post(x, delivery, body) {
    const url = new URL(x.url + PATH);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const r = await request(url, {
      method: 'POST',
      cert: x.cert || null,
      headers: { 'content-type': 'application/json', 'x-cypher-connection': x.id, 'x-cypher-timestamp': timestamp, 'x-cypher-delivery': delivery, 'x-cypher-signature': signature(x.secret, { path: url.pathname, timestamp, delivery, body }) },
      body,
      maxBytes: 1_000_000,
      ok: [400, 401, 403, 409, 410, 413, 422],
    });
    if (r.status < 300) return r.json;
    let j = {};
    try {
      j = JSON.parse(r.text);
    } catch {
      /* an answer without explanation */
    }
    const code = typeof j?.code === 'string' ? j.code.slice(0, 60) : '';
    const detail = typeof j?.message === 'string' ? j.message.slice(0, 300) : '';
    const host = url.host;
    const msg =
      code === 'clock' ? L('The clocks of CYPHER-Risk and the GRC Hub differ by more than 5 minutes. Correct them, then test the connection.')
      : r.status === 401 ? L('The GRC Hub refused the connection key. Create a new one there and enter it here. {detail}', { detail })
      : /^licence[._]read_?only$/i.test(code) ? L('The licence of the GRC Hub has ended. What you send waits here and goes out once it is renewed.')
      : code === 'other_installation' ? L('This connection key is already used by another installation of CYPHER-Risk. Create a new one in the GRC Hub.')
      : r.status === 410 ? L('This connection was removed in the GRC Hub.')
      : L('{host} refused: {detail}', { host, detail: detail || code || `HTTP ${r.status}` });
    const give = r.status === 401 || r.status === 410 ? 'pause' : r.status === 403 ? (/^licence[._]read_?only$/i.test(code) ? 'hour' : 'pause') : 'up';
    throw Object.assign(new OutboundError(msg, { status: r.status }), { give, code: r.status === 410 ? 'disconnected' : code });
  }

  #delivered(d, answer) {
    const db = this.store.db;
    const last = Number.isSafeInteger(answer?.sequence) ? answer.sequence : 0;
    if (answer?.status === 'stale' && last >= d.sequence) {
      // This installation went back to an older copy of its data: the numbers go on from what the Hub has.
      db.prepare('UPDATE hub_registers SET sequence = MAX(sequence, ?) WHERE register_id = ?').run(last, d.register_id);
      const { sequence } = db.prepare('UPDATE hub_registers SET sequence = sequence + 1 WHERE register_id = ? RETURNING sequence').get(d.register_id);
      db.prepare('UPDATE hub_deliveries SET id = ?, sequence = ? WHERE n = ?').run(crypto.randomUUID(), sequence, d.n);
      return;
    }
    db.prepare('DELETE FROM hub_deliveries WHERE n = ?').run(d.n);
    // Still shared? It may have been stopped while this was on its way.
    if (d.type === 'register.version') db.prepare('UPDATE hub_registers SET version_id = ?, applied_at = ? WHERE register_id = ? AND shared = 1').run(d.version_id, iso(), d.register_id);
    if ((this.get()?.failures ?? 0) >= 3) this.store.audit({ entity: 'grc-hub', entityId: this.get().id, action: 'forward-restored', summary: this.get().organisation?.name ?? '' });
    this.#patch({ error: null, failures: 0, lastOk: iso() });
    this.changed?.(d.register_id);
  }

  /** Decides what happens to a delivery that did not go through. Answers whether the next ones may be tried now. */
  #failed(d, e) {
    const msg = e.msg ?? L('{error}', { error: e.code ?? e.message });
    const db = this.store.db;
    const x = this.get();
    if (!x) return false;
    const error = JSON.stringify(msg);
    if (e.give === 'up') {
      db.prepare("UPDATE hub_deliveries SET state = 'failed', error = ?, attempts = attempts + 1 WHERE n = ?").run(error, d.n);
      this.#tell([d.created_by], L('A register could not be sent to the GRC Hub: {error}', { error: msg }), d, msg);
      this.changed?.(d.register_id);
      return true;
    }
    if (e.give === 'pause') {
      this.#patch({ paused: e.code || 'refused', error: msg });
      this.#tell([d.created_by], L('The connection with the GRC Hub has stopped: {error}', { error: msg }), d, msg);
      this.changed?.(d.register_id);
      return false;
    }
    const wait = e.give === 'hour' ? HOUR : WAITS[Math.min(d.attempts, WAITS.length - 1)];
    // The Hub does not answer: every register waits, and the first one tries again for all.
    db.prepare('UPDATE hub_deliveries SET attempts = attempts + 1, next_at = ?, error = ? WHERE n = ?').run(Date.now() + wait, error, d.n);
    db.prepare("UPDATE hub_deliveries SET next_at = MAX(next_at, ?) WHERE state = 'waiting'").run(Date.now() + wait);
    const failures = (x.failures ?? 0) + 1;
    this.#patch({ error: msg, failures });
    // Once it is no longer a hiccup: recorded and told once.
    if (failures === 3) this.#tell([], L('The GRC Hub does not answer: {error} What you send waits here.', { error: msg }), d, msg);
    this.changed?.(d.register_id);
    return false;
  }

  #tell(people, title, d, msg) {
    this.store.audit({ entity: 'grc-hub', entityId: this.get()?.id ?? '', registerId: d.register_id, action: 'forward-failed', summary: localize('en', msg) });
    const admins = this.store.listUsers().filter((u) => u.role === 'admin' && !u.disabled).map((u) => u.id);
    this.notifier.send(admins, { type: 'grc-hub', title, link: '#/admin/hub', actorId: null });
    this.notifier.send(people.filter((id) => id && !admins.includes(id)), { type: 'grc-hub', title, link: `#/registers/${d.register_id}?view=versions`, actorId: null });
  }

  // ----- viewing -----
  /** The only site allowed to show our visuals, or null. */
  origin() {
    const x = this.get();
    return x && x.paused !== 'disconnected' ? x.hub?.origin ?? null : null;
  }

  #viewKey = (cid) => {
    const x = this.get();
    if (!x || x.paused === 'disconnected') return null;
    if (cid === x.id) return viewKey(x.secret);
    return x.previous?.id === cid && x.previous.until > Date.now() ? viewKey(x.previous.secret) : null;
  };

  // A page that stays open may still download its files: it gets a ticket of ours in exchange for the pass.
  #own = crypto.randomBytes(32);
  ticket(fields) {
    const iat = Math.floor(Date.now() / 1000);
    return makePass(this.#own, { ...fields, cid: this.get().id, iat, exp: iat + 1800 });
  }

  /** { fields } of a pass from the Hub, or of our own ticket; or { code }. */
  admit(pass, { ticket = false } = {}) {
    return ticket ? readPass(pass, (cid) => (cid === this.get()?.id ? this.#own : null), Date.now(), 1800) : readPass(pass, this.#viewKey);
  }

  /** The versions a pass may see: { versions: [{ register_id, version }] } or { code }. */
  visible(fields, registerId = null) {
    const may = (id) => fields.reg === 'all' || fields.reg.includes(id);
    if (registerId && (!may(registerId) || !this.register(registerId)?.shared)) return { code: 'not_shared' };
    const rows = this.registers().filter((r) => may(r.register_id) && (!registerId || r.register_id === registerId) && r.version_id);
    const versions = rows.map((r) => ({ register_id: r.register_id, version: this.store.getVersion(r.version_id) })).filter((x) => x.version?.intact && x.version.doc && this.store.getRegister(x.register_id));
    return versions.length ? { versions } : { code: 'nothing_sent' };
  }
}
