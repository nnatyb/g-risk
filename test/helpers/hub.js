// A stand-in for CYPHER GRC-Hub: receives deliveries as docs/cypher-connect.md says, makes viewing passes, signs people in
// with OpenID Connect, and shows a page with our visuals in frames. It shares no code with the real one.
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { testCertificate } from './cert.js';
import { freePort } from './port.js';

const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
const mac = (key, text) => crypto.createHmac('sha256', key).update(text).digest();

/** options: { tls, port }. state: what it stored, and switches for the tests. */
export async function startHub({ tls = false, port } = {}) {
  const cert = tls ? testCertificate('Stand-in GRC Hub') : null;
  const signer = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const state = { keys: new Map(), active: null, installation: null, registers: new Map(), risks: new Map(), seen: new Set(), log: [], wants: { riskList: true, actions: true }, signIn: null, organisation: { id: 'org-1', name: 'Example SA' }, person: null, answer: null, pages: new Map(), source: null };
  const codes = new Map();

  function deliver(req, path, raw) {
    const h = (k) => req.headers[`x-cypher-${k}`] ?? '';
    const key = state.keys.get(h('connection'));
    if (!key) return [401, { code: 'bad_signature', message: 'Unknown connection' }];
    if (key.gone) return [410, { code: 'disconnected', message: 'Removed' }];
    if (Math.abs(Date.now() / 1000 - Number(h('timestamp'))) > 300) return [401, { code: 'clock', message: 'Clock' }];
    const text = ['POST', path, h('timestamp'), h('delivery'), crypto.createHash('sha256').update(raw).digest('hex')].join('\n');
    const want = Buffer.from(`v1=${mac(mac(key.secret, 'cypher-connect/v1/delivery'), text).toString('hex')}`);
    const got = Buffer.from(h('signature'));
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return [401, { code: 'bad_signature', message: 'Signature' }];
    if (state.answer) return state.answer;
    const b = JSON.parse(raw);
    if (b.format !== 'cypher-connect/1') return [400, { code: 'unsupported_format', message: 'Format' }];
    if (key.installation && key.installation !== b.source.installationId) return [403, { code: 'other_installation', message: 'Used elsewhere' }];
    key.installation = b.source.installationId;
    if (state.active !== h('connection')) {
      if (state.active) state.keys.get(state.active).gone = true;
      state.active = h('connection');
      for (const r of state.registers.values()) r.sequence = 0;
    }
    if (b.type === 'connection.test') {
      state.source = b.source;
      return [200, { format: 'cypher-connect/1', hub: { version: '0.3.0', origin: hub.url }, organisation: state.organisation, wants: state.wants, signIn: state.signIn }];
    }
    const reg = state.registers.get(b.register.id) ?? { sequence: 0 };
    if (state.seen.has(h('delivery'))) return [200, { status: 'duplicate', sequence: reg.sequence }];
    if (b.sequence <= reg.sequence) return [200, { status: 'stale', sequence: reg.sequence }];
    state.seen.add(h('delivery'));
    const mine = new Set((b.risks ?? []).map((r) => r.id));
    for (const r of state.risks.values()) if (r.register === b.register.id && !mine.has(r.id)) r.status = 'closed';
    for (const r of b.risks ?? []) state.risks.set(r.id, { ...r, register: b.register.id });
    state.registers.set(b.register.id, { ...reg, ...b.register, sequence: b.sequence, version: b.version, summary: b.summary, withdrawn: b.type === 'register.withdrawn' });
    return [200, { status: 'applied', sequence: b.sequence, added: 0, updated: mine.size, closed: 0 }];
  }

  async function handle(req, res) {
    const url = new URL(req.url, hub.url);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const json = (status, body) => (res.writeHead(status, { 'content-type': 'application/json' }), res.end(JSON.stringify(body)));
    if (req.method === 'POST' && url.pathname === '/api/connect/risk/v1/deliveries') {
      const [status, body] = deliver(req, url.pathname, raw);
      state.log.push({ status, id: req.headers['x-cypher-delivery'], body: JSON.parse(raw) });
      return json(status, body);
    }
    if (url.pathname === '/connect/.well-known/openid-configuration') return json(200, { issuer: `${hub.url}/connect`, authorization_endpoint: `${hub.url}/connect/authorize`, token_endpoint: `${hub.url}/connect/token`, jwks_uri: `${hub.url}/connect/keys` });
    if (url.pathname === '/connect/keys') return json(200, { keys: [{ ...signer.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'ES256', use: 'sig' }] });
    if (url.pathname === '/connect/authorize') {
      const q = Object.fromEntries(url.searchParams);
      if (q.redirect_uri !== state.source.signIn.redirectUri || q.client_id !== state.signIn.clientId || q.code_challenge_method !== 'S256' || !state.person) return json(400, { error: 'invalid_request' });
      const code = crypto.randomUUID();
      codes.set(code, q);
      res.writeHead(302, { location: `${q.redirect_uri}?${new URLSearchParams({ code, state: q.state })}` });
      return res.end();
    }
    if (url.pathname === '/connect/token') {
      const f = new URLSearchParams(raw.toString());
      const q = codes.get(f.get('code'));
      codes.delete(f.get('code'));
      if (!q || crypto.createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') !== q.code_challenge) return json(400, { error: 'invalid_grant' });
      const now = Math.floor(Date.now() / 1000);
      const text = `${b64({ alg: 'ES256', kid: 'k1' })}.${b64({ iss: `${hub.url}/connect`, aud: q.client_id, iat: now, exp: now + 300, nonce: q.nonce, ...state.person })}`;
      return json(200, { token_type: 'Bearer', access_token: 'x', id_token: `${text}.${crypto.sign('sha256', Buffer.from(text), { key: signer.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}` });
    }
    const page = state.pages.get(url.pathname);
    res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page ?? 'Not found');
  }

  const server = tls ? https.createServer({ key: cert.privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: cert.pem }, handle) : http.createServer(handle);
  const listen = (p) => new Promise((resolve, reject) => server.once('error', reject).listen(p, '127.0.0.1', resolve));
  await listen(port ?? (await freePort())); // a port the Hub can take again after an outage
  const at = server.address().port;
  const hub = {
    state,
    url: `${tls ? 'https' : 'http'}://127.0.0.1:${at}`,
    fingerprint: cert ? new crypto.X509Certificate(cert.pem).fingerprint256 : null,
    /** A new connection key; the earlier one works until this one is used. */
    key(id = `org-${crypto.randomBytes(3).toString('hex')}`) {
      const secret = crypto.randomBytes(32).toString('base64url');
      state.keys.set(id, { secret });
      return `cypher-connect-1.${id}.${secret}`;
    },
    pass(fields = {}, cid = state.active) {
      const now = Math.floor(Date.now() / 1000);
      const payload = b64({ v: 1, cid, sub: 'user-42', reg: 'all', iat: now, exp: now + 300, ...fields });
      return `${payload}.${mac(mac(state.keys.get(cid).secret, 'cypher-connect/v1/view'), payload).toString('base64url')}`;
    },
    pause: () => new Promise((r) => (server.close(r), server.closeAllConnections())),
    resume: () => listen(at),
    stop: () => new Promise((r) => (server.listening ? (server.close(r), server.closeAllConnections()) : r())),
  };
  return hub;
}
