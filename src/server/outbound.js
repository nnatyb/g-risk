// Calls from CYPHER-Risk to the systems an administrator connected: asset platforms and log servers.
// Built on node:http(s) rather than fetch, so that an internal server with its own certificate can be accepted
// for that server alone. Redirections are refused: they could carry a password to another server.
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { L } from '../core/i18n.js';
import { APP_NAME } from '../core/app.js';

/** A failed call, with a message to show to the administrator. `status` is the HTTP answer, if there was one. */
export class OutboundError extends Error {
  constructor(msg, { status = 0, body = '', retryAfter = 0, untrusted = false } = {}) {
    super(String(msg));
    this.msg = msg;
    this.status = status;
    this.untrusted = untrusted; // the certificate is the problem
    this.body = body;
    this.retryAfter = retryAfter;
  }
}

const REASONS = {
  ENOTFOUND: (h) => L('The server name {host} was not found.', { host: h }),
  EAI_AGAIN: (h) => L('The server name {host} was not found.', { host: h }),
  ECONNREFUSED: (h) => L('{host} refused the connection: check the address and the port.', { host: h }),
  ECONNRESET: (h) => L('{host} closed the connection.', { host: h }),
  EHOSTUNREACH: (h) => L('{host} cannot be reached from this server.', { host: h }),
  ENETUNREACH: (h) => L('{host} cannot be reached from this server.', { host: h }),
  ETIMEDOUT: (h) => L('{host} did not answer in time.', { host: h }),
};

/** A network error in plain words. */
export function networkError(e, host) {
  if (e instanceof OutboundError) return e;
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ISSUER/.test(e.code ?? '')) return new OutboundError(L('The certificate of {host} is not trusted ({code}). Use a trusted certificate, or untick the certificate check for an internal server.', { host, code: e.code }), { untrusted: true });
  return new OutboundError(REASONS[e.code]?.(host) ?? L('The connection to {host} failed: {error}', { host, error: e.code ?? e.message }));
}

/**
 * One HTTP call. Resolves { status, headers, text, json } for a 2xx answer, rejects with OutboundError otherwise.
 * `ok` lists other accepted status codes. `cert`: the one certificate to accept (PEM), as shown by serverCertificate
 * and approved by an administrator, whatever its name or who signed it.
 */
export function request(url, { method = 'GET', headers = {}, body = null, timeout = 30000, verifyCert = true, cert = null, maxBytes = 60_000_000, ok = [] } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
      if (!['http:', 'https:'].includes(u.protocol)) throw new Error('protocol');
    } catch {
      return reject(new OutboundError(L('“{url}” is not a web address', { url: String(url).slice(0, 200) })));
    }
    const data = body === null ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body));
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      u,
      { method, headers: { accept: 'application/json', 'user-agent': APP_NAME, ...headers, ...(data ? { 'content-length': data.length } : {}) }, ...(mod === https ? cert ? { ca: [cert], allowPartialTrustChain: true, checkServerIdentity: () => undefined } : { rejectUnauthorized: verifyCert } : {}) },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > maxBytes) return req.destroy(new OutboundError(L('The answer of {host} is too large.', { host: u.host })));
          chunks.push(c);
        });
        res.on('error', (e) => reject(networkError(e, u.host)));
        res.on('end', () => {
          clearTimeout(timer);
          const text = Buffer.concat(chunks).toString('utf8');
          const status = res.statusCode;
          if ((status >= 200 && status < 300) || ok.includes(status)) {
            return resolve({
              status,
              headers: res.headers,
              text,
              get json() {
                try {
                  return JSON.parse(text);
                } catch {
                  throw new OutboundError(L('{host} did not answer with data CYPHER-Risk can read. Check the address: it may lead to a sign-in page.', { host: u.host }), { status });
                }
              },
            });
          }
          const extra = { status, body: text.slice(0, 500), retryAfter: Number(res.headers['retry-after']) || 0 };
          const detail = errorText(text);
          if (status >= 300 && status < 400) return reject(new OutboundError(L('{host} redirects to another address ({to}). Enter the final address.', { host: u.host, to: String(res.headers.location ?? '?').slice(0, 200) }), extra));
          if (status === 401) return reject(new OutboundError(L('{host} refused the sign-in: check the user name, password or token. {detail}', { host: u.host, detail }), extra));
          if (status === 403) return reject(new OutboundError(L('{host} does not allow this account to do that: check its rights. {detail}', { host: u.host, detail }), extra));
          if (status === 404) return reject(new OutboundError(L('{host} does not know this address ({path}).', { host: u.host, path: u.pathname }), extra));
          if (status === 429) return reject(new OutboundError(L('{host} asks to slow down: too many requests.', { host: u.host }), extra));
          reject(new OutboundError(L('{host} answered with an error {status}. {detail}', { host: u.host, status, detail }), extra));
        });
      },
    );
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), timeout);
    req.on('error', (e) => {
      clearTimeout(timer);
      reject(networkError(e, u.host));
    });
    req.end(data ?? undefined);
  });
}

/** The certificate a server shows, so that an administrator can compare its fingerprint before accepting it. */
export function serverCertificate(url, timeout = 15000) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port) || 443, servername: /^[\d.]+$|:/.test(u.hostname) ? undefined : u.hostname, rejectUnauthorized: false });
    s.setTimeout(timeout, () => s.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    s.once('error', (e) => reject(networkError(e, u.host)));
    s.once('secureConnect', () => {
      const x = new crypto.X509Certificate(s.getPeerCertificate().raw);
      s.destroy();
      resolve({ pem: x.toString(), fingerprint: x.fingerprint256, subject: x.subject.replace(/\n/g, ', ').slice(0, 300), until: new Date(x.validTo).toISOString() });
    });
  });
}

// The useful part of an error answer: a message in JSON, or the first words of a text.
function errorText(text) {
  let out = '';
  try {
    const j = JSON.parse(text);
    const x = Array.isArray(j) ? j.find((v) => typeof v === 'string' && /\s/.test(v)) ?? j[0] : j?.error?.message ?? j?.error?.reason ?? j?.message ?? j?.error_description ?? j?.errorMessages?.[0] ?? j?.detail ?? j?.text ?? j?.error;
    out = typeof x === 'string' ? x : x?.messageText ?? '';
  } catch {
    out = /<html|<!doctype/i.test(text) ? '' : text;
  }
  return String(out).replace(/\s+/g, ' ').trim().slice(0, 200);
}

export const basicAuth = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
