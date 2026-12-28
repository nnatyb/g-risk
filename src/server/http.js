// Small HTTP toolkit: routing, JSON bodies, errors, raw/file responses. Built on node:http only.

import { gzip } from 'node:zlib';
import { Msg } from '../core/i18n.js';

// `message` is English text (translated by lookup when sent) or a Msg built with L(key, params) for text with values.
export class HttpError extends Error {
  constructor(status, message, details) {
    super(String(message));
    this.status = status;
    this.details = details;
    this.msg = message instanceof Msg ? message : String(message);
  }
}

export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
};

export function send(res, status, body, headers = {}) {
  const isText = Buffer.isBuffer(body) || typeof body === 'string';
  const out = isText ? body : JSON.stringify(body);
  const all = {
    'content-type': isText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...SECURITY_HEADERS,
    ...headers,
  };
  // Large answers travel compressed: the dashboard of 5,000 risks shrinks to a few percent of its size.
  if (res.acceptsGzip && out.length > 2000 && /json|text|javascript|svg/.test(all['content-type'])) {
    return gzip(out, { level: 4 }, (e, small) => {
      if (res.destroyed) return;
      res.writeHead(status, e ? all : { ...all, 'content-encoding': 'gzip', vary: 'accept-encoding' });
      res.end(e ? out : small);
    });
  }
  res.writeHead(status, all);
  res.end(out);
}

export async function readJson(req, limit = 5_000_000) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Request body too large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

/** A form posted by a browser (application/x-www-form-urlencoded). */
export async function readForm(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Request body too large');
    chunks.push(c);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

/** Raw (non-JSON) response, optionally as a file download. */
export const rawResponse = (body, type, { file = null, headers = {} } = {}) => ({ __raw: body, type, file, headers });
export const redirect = (location, headers = {}) => ({ __redirect: location, headers });

export class Router {
  constructor() {
    this.routes = [];
  }
  /**
   * opts.auth: 'none' (public), 'session' (signed in, MFA may be pending), 'user' (default), 'admin'
   * opts.limit: max JSON body size in bytes
   */
  add(method, pattern, opts, handler) {
    if (typeof opts === 'function') [opts, handler] = [{}, opts];
    const keys = [];
    const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}$`);
    this.routes.push({ method, pattern, re, keys, handler, opts: { auth: 'user', ...opts } });
  }
  get(p, o, h) {
    this.add('GET', p, o, h);
  }
  post(p, o, h) {
    this.add('POST', p, o, h);
  }
  put(p, o, h) {
    this.add('PUT', p, o, h);
  }
  del(p, o, h) {
    this.add('DELETE', p, o, h);
  }
  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = pathname.match(r.re);
      if (!m) continue;
      try {
        return { route: r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
      } catch {
        throw new HttpError(400, 'Bad request');
      }
    }
    return null;
  }
}

export function writeResult(res, out) {
  if (out && out.__redirect) {
    res.writeHead(302, { location: out.__redirect, 'cache-control': 'no-store', ...SECURITY_HEADERS, ...out.headers });
    return res.end();
  }
  if (out && out.__raw !== undefined) {
    const headers = { 'content-type': out.type, ...out.headers };
    if (out.file) headers['content-disposition'] = `attachment; filename="${out.file}"`;
    return send(res, 200, out.__raw, headers);
  }
  return send(res, 200, out ?? { ok: true });
}
