// Minimal LDAP v3 client (RFC 4511) over node:net / node:tls: simple bind, search, StartTLS.
// Enough to authenticate users against Active Directory, OpenLDAP, FreeIPA and similar directories
// without any third-party package.
import net from 'node:net';
import tls from 'node:tls';
import { L } from '../../core/i18n.js';

// An error whose message is shown to people: `m` is English text or L(key, params), kept in e.msg for translation.
const userError = (m) => Object.assign(new Error(String(m)), { msg: m });

// ---------- BER encoding ----------
function encLength(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag, content) => Buffer.concat([Buffer.from([tag]), encLength(content.length), content]);
const seq = (tag, parts) => tlv(tag, Buffer.concat(parts));
function encInt(tag, n) {
  const bytes = [];
  let v = n;
  do {
    bytes.unshift(v & 0xff);
    v >>= 8;
  } while (v > 0);
  if (bytes[0] & 0x80) bytes.unshift(0);
  return tlv(tag, Buffer.from(bytes));
}
const encStr = (tag, s) => tlv(tag, Buffer.from(String(s), 'utf8'));
const encBool = (tag, b) => tlv(tag, Buffer.from([b ? 0xff : 0]));

// ---------- BER decoding ----------
export function decode(buf, offset = 0) {
  const tag = buf[offset];
  let len = buf[offset + 1];
  let pos = offset + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[pos + i];
    pos += n;
  }
  const end = pos + len;
  if (end > buf.length) return null;
  const node = { tag, value: buf.subarray(pos, end), end };
  if (tag & 0x20) {
    node.children = [];
    let p = pos;
    while (p < end) {
      const child = decode(buf, p);
      node.children.push(child);
      p = child.end;
    }
  }
  return node;
}
const decInt = (n) => n.value.reduce((v, b) => v * 256 + b, 0);
const decStr = (n) => n.value.toString('utf8');

// ---------- search filters (RFC 4515) ----------
export function escapeFilterValue(s) {
  return String(s).replace(/[\\*()\0]/g, (c) => `\\${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
}
// Filter values may contain \XX hex escapes (RFC 4515); turn them back into raw bytes.
function unescapeValue(s) {
  const bytes = [];
  for (const m of s.matchAll(/\\([0-9a-fA-F]{2})|([\s\S])/gu)) {
    if (m[1]) bytes.push(parseInt(m[1], 16));
    else bytes.push(...Buffer.from(m[2], 'utf8'));
  }
  return Buffer.from(bytes);
}

export function encodeFilter(str) {
  let i = 0;
  const s = String(str).trim();
  function parse() {
    if (s[i] !== '(') throw userError(L('Invalid LDAP filter near position {i}', { i }));
    i++;
    let out;
    const op = s[i];
    if (op === '&' || op === '|') {
      i++;
      const parts = [];
      while (s[i] === '(') parts.push(parse());
      out = seq(op === '&' ? 0xa0 : 0xa1, parts);
    } else if (op === '!') {
      i++;
      out = seq(0xa2, [parse()]);
    } else {
      const start = i;
      let depth = 0;
      while (i < s.length && !(s[i] === ')' && depth === 0)) i++;
      out = encodeItem(s.slice(start, i));
    }
    if (s[i] !== ')') throw userError(L('Invalid LDAP filter: missing ")"'));
    i++;
    return out;
  }
  const f = parse();
  if (i !== s.length) throw userError(L('Invalid LDAP filter: trailing characters'));
  return f;
}

function encodeItem(item) {
  const m = item.match(/^([^=~<>:]*)(:[^=]*)?(~=|>=|<=|:=|=)([\s\S]*)$/);
  if (!m) throw userError(L('Invalid LDAP filter item "{item}"', { item }));
  let [, attr, ext, op, value] = m;
  if (ext !== undefined || op === ':=') {
    // extensible match: attr:dn:rule:=value
    const parts = (ext ?? '').split(':').filter(Boolean);
    const dnAttrs = parts.includes('dn');
    const rule = parts.find((p) => p !== 'dn');
    const kids = [];
    if (rule) kids.push(encStr(0x81, rule));
    if (attr) kids.push(encStr(0x82, attr));
    kids.push(tlv(0x83, unescapeValue(value)));
    if (dnAttrs) kids.push(encBool(0x84, true));
    return seq(0xa9, kids);
  }
  if (op === '=' && value === '*') return encStr(0x87, attr);
  if (op === '=' && value.includes('*')) {
    const pieces = value.split('*');
    const subs = [];
    pieces.forEach((p, idx) => {
      if (!p) return;
      const tag = idx === 0 ? 0x80 : idx === pieces.length - 1 ? 0x82 : 0x81;
      subs.push(tlv(tag, unescapeValue(p)));
    });
    return seq(0xa4, [encStr(0x04, attr), seq(0x30, subs)]);
  }
  const tag = { '=': 0xa3, '>=': 0xa5, '<=': 0xa6, '~=': 0xa8 }[op];
  return seq(tag, [encStr(0x04, attr), tlv(0x04, unescapeValue(value))]);
}

// ---------- client ----------
export const RESULT_CODES = { 0: 'success', 32: 'noSuchObject', 34: 'invalidDNSyntax', 49: 'invalidCredentials', 50: 'insufficientAccessRights', 51: 'busy', 52: 'unavailable', 53: 'unwillingToPerform' };

export class LdapError extends Error {
  constructor(code, message) {
    super(`${RESULT_CODES[code] ?? `LDAP error ${code}`}${message ? `: ${message}` : ''}`);
    this.code = code;
  }
}

export class LdapClient {
  constructor({ url, tlsOptions = {}, timeoutMs = 10000 }) {
    const u = new URL(url);
    if (!['ldap:', 'ldaps:'].includes(u.protocol)) throw userError(L('The directory URL must start with ldap:// or ldaps://'));
    this.secure = u.protocol === 'ldaps:';
    this.host = u.hostname;
    this.port = Number(u.port) || (this.secure ? 636 : 389);
    this.tlsOptions = { servername: net.isIP(this.host) ? undefined : this.host, ...tlsOptions };
    this.timeoutMs = timeoutMs;
    this.msgId = 0;
    this.pending = new Map();
    this.buf = Buffer.alloc(0);
  }

  connect() {
    return new Promise((resolve, reject) => {
      const onError = (e) => reject(userError(L('Cannot reach directory {host}:{port} — {error}', { host: this.host, port: this.port, error: e.msg ?? e.message })));
      const sock = this.secure ? tls.connect({ host: this.host, port: this.port, ...this.tlsOptions }) : net.connect({ host: this.host, port: this.port });
      sock.setTimeout(this.timeoutMs, () => sock.destroy(userError(L('connection timed out'))));
      sock.once('error', onError);
      sock.once(this.secure ? 'secureConnect' : 'connect', () => {
        sock.off('error', onError);
        this.#attach(sock);
        resolve();
      });
    });
  }

  #attach(sock) {
    this.sock = sock;
    sock.on('data', (d) => this.#onData(d));
    sock.on('error', (e) => this.#failAll(e));
    sock.on('close', () => this.#failAll(userError(L('Directory connection closed'))));
  }

  #failAll(err) {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  #onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      if (this.buf.length < 2) return;
      let msg;
      try {
        msg = decode(this.buf, 0);
      } catch {
        return;
      }
      if (!msg) return;
      this.buf = this.buf.subarray(msg.end);
      const id = decInt(msg.children[0]);
      const op = msg.children[1];
      const p = this.pending.get(id);
      if (!p) continue;
      if (op.tag === 0x64) {
        // SearchResultEntry
        const dn = decStr(op.children[0]);
        const attrs = {};
        for (const a of op.children[1].children ?? []) attrs[decStr(a.children[0]).toLowerCase()] = (a.children[1].children ?? []).map(decStr);
        p.entries.push({ dn, attrs });
        continue;
      }
      if (op.tag === 0x73) continue; // referral, ignored
      this.pending.delete(id);
      const code = decInt(op.children[0]);
      const diag = op.children[2] ? decStr(op.children[2]) : '';
      if (code !== 0) p.reject(new LdapError(code, diag));
      else p.resolve(p.entries);
    }
  }

  #send(op) {
    const id = ++this.msgId;
    const message = seq(0x30, [encInt(0x02, id), op]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(userError(L('The directory did not answer in time')));
      }, this.timeoutMs);
      this.pending.set(id, {
        entries: [],
        resolve: (v) => (clearTimeout(timer), resolve(v)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      this.sock.write(message);
    });
  }

  async startTls() {
    if (this.secure) return;
    await this.#send(seq(0x77, [encStr(0x80, '1.3.6.1.4.1.1466.20037')]));
    const plain = this.sock;
    plain.removeAllListeners('data');
    plain.removeAllListeners('close');
    plain.removeAllListeners('error');
    await new Promise((resolve, reject) => {
      const secure = tls.connect({ socket: plain, ...this.tlsOptions }, () => resolve());
      secure.once('error', (e) => reject(userError(L('StartTLS failed: {error}', { error: e.message }))));
      this.#attach(secure);
    });
    this.secure = true;
  }

  async bind(dn, password) {
    // An empty password would be an "unauthenticated bind", which many servers accept: never allow it.
    if (!password) throw new LdapError(49, 'empty password');
    await this.#send(seq(0x60, [encInt(0x02, 3), encStr(0x04, dn), encStr(0x80, password)]));
  }

  search(base, { scope = 2, filter = '(objectClass=*)', attributes = [], sizeLimit = 50 } = {}) {
    return this.#send(
      seq(0x63, [
        encStr(0x04, base),
        encInt(0x0a, scope),
        encInt(0x0a, 0),
        encInt(0x02, sizeLimit),
        encInt(0x02, Math.ceil(this.timeoutMs / 1000)),
        encBool(0x01, false),
        encodeFilter(filter),
        seq(0x30, attributes.map((a) => encStr(0x04, a))),
      ]),
    );
  }

  close() {
    try {
      this.sock?.write(seq(0x30, [encInt(0x02, ++this.msgId), Buffer.from([0x42, 0x00])]));
      this.sock?.end();
    } catch {
      /* already closed */
    }
  }
}

// ---------- provider-level helpers ----------
export const LDAP_PRESETS = {
  activeDirectory: {
    label: 'Microsoft Active Directory',
    url: 'ldaps://dc01.corp.example.com:636',
    baseDn: 'DC=corp,DC=example,DC=com',
    bindDn: 'CN=svc-cypher-risk,OU=Service Accounts,DC=corp,DC=example,DC=com',
    userFilter: '(&(objectCategory=person)(objectClass=user)(|(sAMAccountName={username})(userPrincipalName={username})))',
    attributes: { username: 'sAMAccountName', email: 'mail', displayName: 'displayName', groups: 'memberOf', id: 'objectGUID' },
    nestedGroups: true,
  },
  openldap: {
    label: 'OpenLDAP',
    url: 'ldap://ldap.example.com:389',
    baseDn: 'dc=example,dc=com',
    bindDn: 'cn=readonly,dc=example,dc=com',
    userFilter: '(&(objectClass=inetOrgPerson)(uid={username}))',
    attributes: { username: 'uid', email: 'mail', displayName: 'cn', groups: 'memberOf', id: 'entryUUID' },
    startTls: true,
    nestedGroups: false,
  },
  freeipa: {
    label: 'FreeIPA / Red Hat IdM',
    url: 'ldaps://ipa.example.com:636',
    baseDn: 'cn=users,cn=accounts,dc=example,dc=com',
    bindDn: 'uid=svc-cypher-risk,cn=sysaccounts,cn=etc,dc=example,dc=com',
    userFilter: '(&(objectClass=person)(uid={username}))',
    attributes: { username: 'uid', email: 'mail', displayName: 'displayName', groups: 'memberOf', id: 'ipaUniqueID' },
    nestedGroups: false,
  },
};

function clientFor(cfg) {
  const tlsOptions = { rejectUnauthorized: cfg.rejectUnauthorized !== false };
  if (cfg.caCert) tlsOptions.ca = cfg.caCert;
  return new LdapClient({ url: cfg.url, tlsOptions, timeoutMs: (Number(cfg.timeoutSec) || 10) * 1000 });
}

// AD returns objectGUID as binary; keep it stable as hex.
function stableId(entry, attr) {
  const v = entry.attrs[String(attr ?? '').toLowerCase()]?.[0];
  return v ? Buffer.from(v, 'latin1').toString('hex') : entry.dn.toLowerCase();
}

/**
 * Authenticate `username`/`password` against a directory.
 * Returns { externalId, username, email, displayName, groups: [dn...] } or throws.
 */
export async function ldapAuthenticate(cfg, username, password) {
  if (!username || !password) throw new LdapError(49, 'missing credentials');
  const a = { username: 'uid', email: 'mail', displayName: 'cn', groups: 'memberOf', ...(cfg.attributes ?? {}) };
  const client = clientFor(cfg);
  await client.connect();
  try {
    if (cfg.startTls) await client.startTls();
    if (cfg.bindDn) await client.bind(cfg.bindDn, cfg.bindPassword);
    const filter = String(cfg.userFilter).replaceAll('{username}', escapeFilterValue(username));
    const found = await client.search(cfg.baseDn, { filter, attributes: Object.values(a), sizeLimit: 2 });
    if (found.length !== 1) throw new LdapError(49, found.length ? 'ambiguous user' : 'user not found');
    const entry = found[0];
    await client.bind(entry.dn, password); // proves the password
    let groups = entry.attrs[a.groups.toLowerCase()] ?? [];
    if (cfg.nestedGroups) {
      if (cfg.bindDn) await client.bind(cfg.bindDn, cfg.bindPassword);
      const nested = await client.search(cfg.groupBaseDn || cfg.baseDn, {
        filter: `(member:1.2.840.113556.1.4.1941:=${escapeFilterValue(entry.dn)})`,
        attributes: ['cn'],
        sizeLimit: 500,
      });
      groups = [...new Set([...groups, ...nested.map((g) => g.dn)])];
    }
    const first = (k) => entry.attrs[String(a[k]).toLowerCase()]?.[0] ?? '';
    return {
      externalId: stableId(entry, a.id),
      username: first('username') || username,
      email: first('email'),
      emailVerified: true, // the directory is managed by the organization
      displayName: first('displayName') || first('username') || username,
      groups,
    };
  } finally {
    client.close();
  }
}

// Used by the "Test connection" button: binds with the service account and counts matching users.
export async function ldapTest(cfg, sampleUser = '') {
  const client = clientFor(cfg);
  await client.connect();
  try {
    if (cfg.startTls) await client.startTls();
    if (cfg.bindDn) await client.bind(cfg.bindDn, cfg.bindPassword);
    const filter = sampleUser ? String(cfg.userFilter).replaceAll('{username}', escapeFilterValue(sampleUser)) : '(objectClass=*)';
    const found = await client.search(cfg.baseDn, { filter, attributes: ['cn'], sizeLimit: 5, scope: sampleUser ? 2 : 0 });
    return { ok: true, message: sampleUser ? L('Connected. {n} user(s) match "{user}".', { n: found.length, user: sampleUser }) : L('Connected and bound successfully.') };
  } finally {
    client.close();
  }
}
