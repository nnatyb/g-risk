// Sends the event log to log servers (SIEM): syslog (JSON, CEF, LEEF), Splunk HEC, Elasticsearch bulk, webhooks,
// or a file that an agent reads. Each server has its own place in the log (`cursor`): when one does not answer,
// the events wait in the database and go out, in order, when it is back.
import net from 'node:net';
import tls from 'node:tls';
import dgram from 'node:dgram';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { L, localize } from '../core/i18n.js';
import { SEVERITIES, EVENT_ACTIONS, EVENT_ENTITIES, logTargetById } from '../core/eventlog.js';
import { request, basicAuth, networkError, OutboundError } from './outbound.js';
import { APP_ID, APP_NAME } from '../core/app.js';
import { OLD } from '../core/legacy.js';

const BATCH = 200;
const FILE_MAX = 50_000_000;
const MIN_WAIT = 5000;
const MAX_WAIT = 600_000;
const HOST = os.hostname();
const DAY = 86400_000;
let VERSION = '';

// ---------- formats ----------
const label = (table, id) => localize('en', table[id] ?? id);
export const eventName = (e) => `${label(EVENT_ENTITIES, e.entity)}: ${label(EVENT_ACTIONS, e.action)}`;

/** An event in CYPHER-Risk's own JSON form: flat, always in English, the same for every log server. */
export function eventJson(e) {
  return {
    product: APP_NAME,
    version: VERSION,
    host: HOST,
    event_id: e.id,
    timestamp: e.at,
    category: e.category,
    severity: e.severity,
    action: e.action,
    object_type: e.entity,
    object_id: e.entity_id ?? '',
    outcome: e.outcome,
    message: `${eventName(e)}${e.summary ? ` - ${e.summary}` : ''}`,
    summary: e.summary ?? '',
    user: e.actor ?? '',
    user_id: e.user_id ?? '',
    src_ip: e.ip ?? '',
    register_id: e.register_id ?? '',
    register: e.register_name ?? '',
    ...(e.changes?.length ? { changes: e.changes } : {}),
    hash: e.hash,
  };
}

/** The same event in the Elastic Common Schema. */
export function eventEcs(e) {
  const CATEGORY = { authentication: ['authentication'], access: ['iam'], configuration: ['configuration'], integration: ['configuration'], data: ['file'], risk: ['database'], asset: ['database'] };
  const TYPE = { create: 'creation', delete: 'deletion', update: 'change', login: 'start', logout: 'end' };
  return {
    '@timestamp': e.at,
    ecs: { version: '8.11.0' },
    message: eventJson(e).message,
    event: { id: String(e.id), kind: 'event', category: CATEGORY[e.category] ?? ['configuration'], type: [TYPE[e.action] ?? 'info'], action: `${e.entity}-${e.action}`, outcome: e.outcome, severity: SEVERITIES[e.severity]?.cef ?? 2, dataset: 'cypher_risk.audit', module: 'cypher_risk', hash: e.hash },
    log: { level: e.severity },
    host: { name: HOST },
    observer: { vendor: APP_NAME, product: APP_NAME, version: VERSION, type: 'grc' },
    ...(e.actor || e.user_id ? { user: { name: e.actor ?? '', id: e.user_id ?? '' } } : {}),
    ...(net.isIP(e.ip ?? '') ? { source: { ip: e.ip } } : {}),
    cypher_risk: { category: e.category, object: { type: e.entity, id: e.entity_id ?? '' }, summary: e.summary ?? '', ...(e.register_id ? { register: { id: e.register_id, name: e.register_name ?? '' } } : {}), ...(e.changes?.length ? { changes: e.changes } : {}) },
  };
}

const oneLine = (s) => String(s ?? '').replace(/[\r\n\t]+/g, ' ');
const changesText = (e) => (e.changes ?? []).map((c) => `${c.field}: ${c.from || '-'} -> ${c.to || '-'}`).join('; ').slice(0, 1000);

export function formatCef(e) {
  const head = (s) => oneLine(s).replace(/([\\|])/g, '\\$1');
  const ext = (s) => oneLine(s).replace(/([\\=])/g, '\\$1');
  const fields = { rt: Date.parse(e.at), cat: e.category, act: e.action, outcome: e.outcome, externalId: e.id, dvchost: HOST, suser: e.actor, suid: e.user_id, ...(net.isIPv4(String(e.ip ?? '').replace(/^::ffff:/, '')) ? { src: e.ip.replace(/^::ffff:/, '') } : net.isIPv6(e.ip ?? '') ? { c6a2: e.ip, c6a2Label: 'Source IPv6 Address' } : {}), msg: e.summary, cs1: e.register_name, cs1Label: e.register_name ? 'Register' : '', cs2: e.entity, cs2Label: 'ObjectType', cs3: e.entity_id, cs3Label: e.entity_id ? 'ObjectId' : '', cs4: changesText(e), cs4Label: e.changes?.length ? 'Changes' : '' };
  return `CEF:0|${APP_NAME}|${APP_NAME}|${head(VERSION)}|${head(`${e.entity}:${e.action}`)}|${head(eventName(e))}|${SEVERITIES[e.severity]?.cef ?? 2}|${Object.entries(fields).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => `${k}=${ext(v)}`).join(' ')}`;
}

export function formatLeef(e) {
  const head = (s) => oneLine(s).replace(/\|/g, '/');
  const fields = { devTime: Date.parse(e.at), cat: e.category, sev: SEVERITIES[e.severity]?.cef ?? 2, usrName: e.actor, src: String(e.ip ?? '').replace(/^::ffff:/, ''), action: e.action, outcome: e.outcome, objectType: e.entity, objectId: e.entity_id, register: e.register_name, summary: e.summary, changes: changesText(e), eventNumber: e.id };
  return `LEEF:1.0|${APP_NAME}|${APP_NAME}|${head(VERSION)}|${head(`${e.entity}:${e.action}`)}|${Object.entries(fields).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => `${k}=${oneLine(v)}`).join('\t')}`;
}

const formatText = (e) => oneLine(`${eventName(e)}${e.summary ? ` - ${e.summary}` : ''} (severity=${e.severity} outcome=${e.outcome} user="${e.actor ?? '-'}" ip=${e.ip || '-'} id=${e.id})`);
const FORMATS = { json: (e) => JSON.stringify(eventJson(e)), cef: formatCef, leef: formatLeef, text: formatText };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A syslog message: facility 13 (log audit), severity of the event, header of the chosen standard. */
export function syslogLine(e, { header = 'rfc3164', format = 'json' } = {}) {
  const pri = 13 * 8 + (SEVERITIES[e.severity]?.syslog ?? 6);
  const body = (FORMATS[format] ?? FORMATS.json)(e);
  const d = new Date(e.at);
  const name = HOST.replace(/[^\x21-\x7e]/g, '-').slice(0, 255) || '-';
  if (header === 'rfc5424') return `<${pri}>1 ${d.toISOString()} ${name} cypher-risk - ${String(e.action).slice(0, 32)} - ${body}`;
  const two = (n, c = '0') => String(n).padStart(2, c);
  return `<${pri}>${MONTHS[d.getMonth()]} ${two(d.getDate(), ' ')} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())} ${name.split('.')[0]} cypher-risk: ${body}`;
}

/** Rules for the Wazuh manager: levels by severity, and an alert for repeated refused sign-ins. */
// Receivers set up under the first name of the application check the old header.
function signatures(secret, body) {
  const value = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
  return { [`x-${APP_ID}-signature`]: value, [`${OLD.header}-signature`]: value };
}

export const WAZUH_RULES = `<!-- CYPHER-Risk events, received as JSON by syslog or read by an agent. Change the numbers if they are already used. -->
<group name="cypher-risk,audit,">
  <rule id="110200" level="3">
    <decoded_as>json</decoded_as>
    <field name="product">^CYPHER-Risk$</field>
    <description>CYPHER-Risk: $(message)</description>
    <options>no_full_log</options>
  </rule>
  <rule id="110201" level="5">
    <if_sid>110200</if_sid>
    <field name="severity">^warning$</field>
    <description>CYPHER-Risk warning: $(message)</description>
  </rule>
  <rule id="110202" level="12">
    <if_sid>110200</if_sid>
    <field name="severity">^error$</field>
    <description>CYPHER-Risk: $(message)</description>
  </rule>
  <rule id="110203" level="5">
    <if_sid>110201</if_sid>
    <field name="action">^login-failed$|^mfa-failed$|^sso-failed$</field>
    <description>CYPHER-Risk: sign-in refused from $(src_ip)</description>
    <group>authentication_failed,</group>
  </rule>
  <rule id="110204" level="10" frequency="5" timeframe="300">
    <if_matched_sid>110203</if_matched_sid>
    <description>CYPHER-Risk: several refused sign-ins in a few minutes</description>
    <group>authentication_failures,</group>
  </rule>
</group>
`;

// ---------- transports ----------
function sendUdp(cfg, lines) {
  return new Promise((resolve, reject) => {
    // One datagram per event. Longer ones would be cut on the way: they lose their list of changes first.
    const s = dgram.createSocket(net.isIPv6(cfg.host) ? 'udp6' : 'udp4');
    const fail = (e) => {
      s.close();
      reject(networkError(e, cfg.host));
    };
    s.once('error', fail);
    const next = (i) => {
      if (i === lines.length) return s.close(() => resolve());
      s.send(lines[i], cfg.port, cfg.host, (e) => (e ? fail(e) : next(i + 1)));
    };
    next(0);
  });
}

function sendTcp(cfg, lines) {
  return new Promise((resolve, reject) => {
    const opts = { host: cfg.host, port: cfg.port };
    const s = cfg.protocol === 'tls' ? tls.connect({ ...opts, servername: net.isIP(cfg.host) ? undefined : cfg.host, rejectUnauthorized: cfg.verifyCert !== false }) : net.connect(opts);
    const done = (e) => {
      s.destroy();
      if (e) reject(networkError(e, cfg.host));
      else resolve();
    };
    s.setTimeout(15000, () => done(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    s.once('error', done);
    s.once(cfg.protocol === 'tls' ? 'secureConnect' : 'connect', () => {
      // One event per line. The end of our side, then of theirs, says that everything was read.
      s.end(lines.map((l) => `${l}\n`).join(''));
    });
    s.resume();
    let sent = false;
    s.once('finish', () => {
      sent = true;
      // Some servers keep the connection open for ever: one second without an error is enough.
      setTimeout(() => done(), 1000).unref();
    });
    s.once('close', () => done(sent ? null : Object.assign(new Error('closed'), { code: 'ECONNRESET' })));
  });
}

const SENDERS = {
  async syslog(cfg, events) {
    const lines = events.map((e) => {
      const l = syslogLine(e, cfg);
      return cfg.protocol === 'udp' && Buffer.byteLength(l) > 8000 ? syslogLine({ ...e, changes: [], summary: String(e.summary).slice(0, 500) }, cfg) : l;
    });
    await (cfg.protocol === 'udp' ? sendUdp(cfg, lines) : sendTcp(cfg, lines));
  },

  // Splunk HTTP Event Collector, and CrowdStrike's compatible one.
  async hec(cfg, events, def) {
    const url = /\/services\/collector/.test(cfg.url) ? cfg.url : `${cfg.url}/services/collector/event`;
    const body = events.map((e) => JSON.stringify({ time: Date.parse(e.at) / 1000, host: HOST, source: 'cypher-risk', ...(cfg.sourcetype ? { sourcetype: cfg.sourcetype } : {}), ...(cfg.index ? { index: cfg.index } : {}), event: eventJson(e) })).join('\n');
    await request(url, { method: 'POST', headers: { Authorization: `${def.scheme} ${cfg.token}`, 'content-type': 'application/json' }, body, verifyCert: cfg.verifyCert });
  },

  // Elasticsearch and OpenSearch. The document id is the event's: sent twice, it is stored once.
  async bulk(cfg, events) {
    const instance = events[0].instance;
    const body = events.map((e) => `${JSON.stringify({ create: { _index: cfg.index, _id: `${instance}-${e.id}` } })}\n${JSON.stringify(eventEcs(e))}\n`).join('');
    const auth = cfg.auth === 'basic' ? { Authorization: basicAuth(cfg.username, cfg.token) } : cfg.auth === 'none' ? {} : { Authorization: `ApiKey ${cfg.token}` };
    const r = await request(`${cfg.url}/_bulk`, { method: 'POST', headers: { ...auth, 'content-type': 'application/x-ndjson' }, body, verifyCert: cfg.verifyCert });
    const answer = r.json;
    if (!answer.errors) return;
    const bad = (answer.items ?? []).map((x) => x.create ?? x.index ?? {}).find((x) => x.status >= 300 && x.status !== 409); // 409: already there
    if (bad) throw new OutboundError(L('{host} answered with an error {status}. {detail}', { host: new URL(cfg.url).host, status: bad.status, detail: String(bad.error?.reason ?? bad.error?.type ?? '').slice(0, 200) }), { status: bad.status });
  },

  async webhook(cfg, events) {
    const body = JSON.stringify({ events: events.map(eventJson) });
    const sign = cfg.token ? signatures(cfg.token, body) : {};
    await request(cfg.url, { method: 'POST', headers: { 'content-type': 'application/json', ...sign }, body, verifyCert: cfg.verifyCert });
  },
};

// ---------- forwarding ----------
export class Forwarder {
  constructor({ store, notifier, events, dataDir, version }) {
    Object.assign(this, { store, notifier, events, dataDir });
    VERSION = version;
    this.busy = new Map(); // target id -> the sending under way
    this.next = new Map(); // target id -> not before
    this.timer = null;
    // Tells the events of this installation from those of another one sent to the same index.
    let instance = store.getSetting('instance', null);
    if (!instance) {
      instance = crypto.randomBytes(6).toString('hex');
      store.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('instance', JSON.stringify(instance));
    }
    this.instance = instance;
  }

  start() {
    setInterval(() => this.wake(), 15_000).unref();
    setInterval(() => this.purge(), 3600_000).unref();
    this.wake();
  }

  /** New events: send them in a moment, together. */
  wake() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const now = Date.now();
      let last;
      for (const x of this.store.listLogTargets()) {
        if (!x.enabled || this.busy.has(x.id) || now < (this.next.get(x.id) ?? 0)) continue;
        last ??= this.store.lastEventId();
        if (x.cursor < last) this.flush(x.id).catch(() => {}); // recorded by flush()
      }
    }, 300);
    this.timer.unref();
  }

  forget(id) {
    this.next.delete(id);
  }

  wants(x, e) {
    return (SEVERITIES[e.severity]?.rank ?? 0) >= (SEVERITIES[x.config.minSeverity]?.rank ?? 0) && (!x.config.categories?.length || x.config.categories.includes(e.category));
  }

  waiting(x) {
    return this.store.db.prepare('SELECT COUNT(*) AS n FROM audit WHERE id > ?').get(x.cursor).n;
  }

  filePath(x) {
    const [now, before] = [APP_ID, OLD.id].map((n) => path.join(this.dataDir, 'events', `${n}-${x.id.slice(0, 8)}.ndjson`));
    return !fs.existsSync(now) && fs.existsSync(before) ? before : now; // an agent may be reading the old file
  }

  async #send(x, events) {
    const def = logTargetById.get(x.kind);
    if (def.transport === 'file') return this.#write(x, events);
    await SENDERS[def.transport](x.config, events.map((e) => ({ ...e, instance: this.instance })), def);
  }

  #write(x, events) {
    const file = this.filePath(x);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > FILE_MAX) fs.renameSync(file, `${file}.1`); // agents follow the new file
    fs.appendFileSync(file, events.map((e) => `${JSON.stringify(eventJson(e))}\n`).join(''), { mode: 0o600 });
  }

  /** Sends everything that waits for a log server. */
  async flush(id) {
    if (this.busy.has(id)) return this.busy.get(id);
    const p = this.#flush(id).finally(() => this.busy.delete(id));
    this.busy.set(id, p);
    return p;
  }

  async #flush(id) {
    for (;;) {
      const x = this.store.getLogTarget(id);
      if (!x || !x.enabled) return;
      const rows = this.store.eventsAfter(x.cursor, BATCH);
      if (!rows.length) return;
      const events = rows.filter((e) => this.wants(x, e));
      try {
        if (events.length) await this.#send(x, events);
      } catch (e) {
        if (!e.msg) console.error(e);
        this.#failed(x, e.msg ?? L('{error}', { error: e.code ?? e.message }));
        throw e;
      }
      // "Restored" is worth an event; it goes out with the next batch.
      if (x.failures >= 3) this.store.audit({ entity: 'log-target', entityId: id, action: 'forward-restored', summary: x.name });
      this.next.delete(id);
      this.store.markLogTarget(id, { cursor: rows.at(-1).id, sent: events.length });
    }
  }

  #failed(x, msg) {
    const n = x.failures + 1;
    this.next.set(x.id, Date.now() + Math.min(MAX_WAIT, MIN_WAIT * 2 ** Math.min(n - 1, 10)));
    this.store.markLogTarget(x.id, { error: JSON.stringify(msg) });
    // After three attempts it is no longer a hiccup: recorded once, and the administrators are told once.
    if (n !== 3) return;
    this.store.audit({ entity: 'log-target', entityId: x.id, action: 'forward-failed', summary: `${x.name}: ${localize('en', msg)}` });
    const admins = this.store.listUsers().filter((u) => u.role === 'admin' && !u.disabled).map((u) => u.id);
    this.notifier.send(admins, { type: 'siem', title: L('{name} no longer receives the events: {error}', { name: x.name, error: msg }), link: '#/admin/siem', actorId: null });
  }

  /** Sends one test event, which is not part of the log. */
  async test(x, user) {
    await this.#send(x, [{ id: 0, at: new Date().toISOString(), user_id: user.id, actor: user.display_name, ip: '', register_id: null, entity: 'log-target', entity_id: x.id, action: 'test', summary: 'Test event sent from the CYPHER-Risk settings', category: 'integration', severity: 'info', outcome: 'success', changes: [], hash: '' }]);
  }

  /** Applies the retention rule. An event that still waits for a log server is kept. */
  purge() {
    const days = Number(this.store.getSetting('eventlog', {})?.keepDays) || 0;
    if (!days) return 0;
    const sent = this.store.listLogTargets().filter((x) => x.enabled).map((x) => x.cursor);
    const before = new Date(Date.now() - days * DAY).toISOString();
    const n = this.store.tx(() => this.store.purgeEvents(before, Math.min(this.store.lastEventId(), ...sent)));
    if (n) this.store.audit({ entity: 'event-log', entityId: 'audit', action: 'purge', summary: `${n} (< ${before.slice(0, 10)})` });
    return n;
  }
}
