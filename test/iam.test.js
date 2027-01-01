// Identity tests: LDAP against a mock directory speaking real LDAP/BER, OIDC against a mock provider
// signing real RS256 tokens, password hashing and TOTP (RFC 6238 test vector).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Iam } from '../src/server/iam/iam.js';
import { openDatabase, Store } from '../src/server/db.js';
import { decode, encodeFilter, escapeFilterValue, ldapAuthenticate } from '../src/server/iam/ldap.js';
import { startLogin, takeFlow, finishLogin, verifyIdToken } from '../src/server/iam/oidc.js';
import { hashPassword, verifyPassword, totp, verifyTotp, base32Encode, passwordProblems } from '../src/server/iam/crypto.js';

// ---------- tiny BER encoder for the mock server ----------
const len = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]));
const tlv = (tag, c) => Buffer.concat([Buffer.from([tag]), len(c.length), c]);
const seq = (tag, parts) => tlv(tag, Buffer.concat(parts));
const int = (tag, n) => tlv(tag, Buffer.from([n]));
const str = (tag, s) => tlv(tag, Buffer.from(s));
const result = (id, tag, code, msg = '') => seq(0x30, [int(0x02, id), seq(tag, [int(0x0a, code), str(0x04, ''), str(0x04, msg)])]);
const entry = (id, dn, attrs) =>
  seq(0x30, [int(0x02, id), seq(0x64, [str(0x04, dn), seq(0x30, Object.entries(attrs).map(([k, vs]) => seq(0x30, [str(0x04, k), seq(0x31, vs.map((v) => str(0x04, v)))])))])]);

const USER_DN = 'CN=Jane Doe,OU=Staff,DC=corp,DC=local';
let ldapServer;
let ldapPort;
const seenFilters = [];

before(async () => {
  ldapServer = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const msg = buf.length > 1 ? decode(buf) : null;
        if (!msg) return;
        buf = buf.subarray(msg.end);
        const id = msg.children[0].value[0];
        const op = msg.children[1];
        if (op.tag === 0x60) {
          const dn = op.children[1].value.toString();
          const pw = op.children[2].value.toString();
          const ok = (dn === 'CN=svc,DC=corp,DC=local' && pw === 'svc-pass') || (dn === USER_DN && pw === 'jane-pass');
          sock.write(result(id, 0x61, ok ? 0 : 49, ok ? '' : 'bad credentials'));
        } else if (op.tag === 0x63) {
          const filter = op.children[6];
          seenFilters.push(filter);
          if (filter.tag === 0xa9) {
            sock.write(entry(id, 'CN=Risk Managers,OU=Groups,DC=corp,DC=local', { cn: ['Risk Managers'] }));
          } else if (filter.value.includes(Buffer.from('jdoe'))) {
            sock.write(entry(id, USER_DN, { sAMAccountName: ['jdoe'], mail: ['jane@corp.local'], displayName: ['Jane Doe'], memberOf: ['CN=GRC,OU=Groups,DC=corp,DC=local'] }));
          }
          sock.write(result(id, 0x65, 0));
        } else if (op.tag === 0x42) sock.end();
      }
    });
  });
  await new Promise((r) => ldapServer.listen(0, '127.0.0.1', r));
  ldapPort = ldapServer.address().port;
});
after(() => ldapServer.close());

const ldapCfg = () => ({
  url: `ldap://127.0.0.1:${ldapPort}`,
  bindDn: 'CN=svc,DC=corp,DC=local',
  bindPassword: 'svc-pass',
  baseDn: 'DC=corp,DC=local',
  userFilter: '(&(objectClass=user)(sAMAccountName={username}))',
  attributes: { username: 'sAMAccountName', email: 'mail', displayName: 'displayName', groups: 'memberOf', id: 'objectGUID' },
  nestedGroups: true,
});

test('LDAP filters encode and user input is escaped', () => {
  assert.equal(escapeFilterValue('a*b(c)\\'), 'a\\2ab\\28c\\29\\5c');
  const f = encodeFilter('(&(objectClass=user)(|(uid=j*)(!(mail=*))))');
  assert.equal(f[0], 0xa0);
  assert.equal(encodeFilter('(member:1.2.840.113556.1.4.1941:=CN=x)')[0], 0xa9);
  assert.throws(() => encodeFilter('(uid=x'));
});

test('LDAP sign-in: correct password, nested groups and profile', async () => {
  const p = await ldapAuthenticate(ldapCfg(), 'jdoe', 'jane-pass');
  assert.equal(p.displayName, 'Jane Doe');
  assert.equal(p.email, 'jane@corp.local');
  assert.deepEqual(p.groups.sort(), ['CN=GRC,OU=Groups,DC=corp,DC=local', 'CN=Risk Managers,OU=Groups,DC=corp,DC=local']);
});

test('LDAP sign-in rejects wrong, empty and injected credentials', async () => {
  await assert.rejects(ldapAuthenticate(ldapCfg(), 'jdoe', 'nope'), /invalidCredentials/);
  await assert.rejects(ldapAuthenticate(ldapCfg(), 'jdoe', ''), /invalidCredentials|missing/);
  await assert.rejects(ldapAuthenticate(ldapCfg(), '*', 'jane-pass'), /user not found/);
});

// ---------- OIDC ----------
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
let idp;
let issuer;
let nextNonce = '';
let lastTokenForm;

function sign(claims, key = privateKey, kid = 'k1') {
  const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const s = crypto.sign('sha256', Buffer.from(`${h}.${p}`), key).toString('base64url');
  return `${h}.${p}.${s}`;
}

before(async () => {
  idp = http.createServer(async (req, res) => {
    const json = (o) => (res.writeHead(200, { 'content-type': 'application/json' }), res.end(JSON.stringify(o)));
    if (req.url === '/.well-known/openid-configuration') {
      return json({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` });
    }
    if (req.url === '/jwks') return json({ keys: [jwk] });
    if (req.url === '/token') {
      let body = '';
      for await (const c of req) body += c;
      lastTokenForm = new URLSearchParams(body);
      const now = Math.floor(Date.now() / 1000);
      return json({
        id_token: sign({ iss: issuer, aud: 'cypher-risk', sub: 'u-1', oid: 'oid-1', exp: now + 300, iat: now, nonce: nextNonce, preferred_username: 'jane@corp.example', name: 'Jane SSO', email: 'jane@corp.example', groups: ['cypher-risk-managers'] }),
      });
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => idp.listen(0, '127.0.0.1', r));
  issuer = `http://127.0.0.1:${idp.address().port}`;
});
after(() => idp.close());

test('OIDC: PKCE authorization flow and validated ID token', async () => {
  const provider = { id: 'oidc-test', type: 'oidc', config: { issuer, clientId: 'cypher-risk', clientSecret: 's3cret' } };
  const url = new URL(await startLogin(provider, 'http://localhost/cb', '/#/registers', 'browser-1'));
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  nextNonce = url.searchParams.get('nonce');
  assert.equal(takeFlow(url.searchParams.get('state')), null, 'another browser cannot finish the sign-in');
  assert.equal(takeFlow(url.searchParams.get('state'), 'browser-2'), null);
  const flow = takeFlow(url.searchParams.get('state'), 'browser-1');
  assert.ok(flow);
  assert.equal(takeFlow(url.searchParams.get('state'), 'browser-1'), null, 'state is single-use');
  const profile = await finishLogin(provider, flow, 'the-code', 'http://localhost/cb');
  assert.equal(profile.displayName, 'Jane SSO');
  assert.deepEqual(profile.groups, ['cypher-risk-managers']);
  assert.equal(lastTokenForm.get('code_verifier'), flow.verifier);
  assert.equal(crypto.createHash('sha256').update(flow.verifier).digest('base64url'), url.searchParams.get('code_challenge'));
});

test('OIDC: tampered, foreign, expired and replayed tokens are rejected', async () => {
  const now = Math.floor(Date.now() / 1000);
  const opts = { jwksUri: `${issuer}/jwks`, issuer, clientId: 'cypher-risk', nonce: 'n1' };
  const good = { iss: issuer, aud: 'cypher-risk', sub: 'x', exp: now + 60, nonce: 'n1' };
  assert.ok(await verifyIdToken(sign(good), opts));
  const [h, , s] = sign(good).split('.');
  const forged = `${h}.${Buffer.from(JSON.stringify({ ...good, sub: 'admin' })).toString('base64url')}.${s}`;
  await assert.rejects(verifyIdToken(forged, opts), /signature/);
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  await assert.rejects(verifyIdToken(sign(good, other), opts), /signature/);
  await assert.rejects(verifyIdToken(sign({ ...good, aud: 'someone-else' }), opts), /not issued for this application/);
  await assert.rejects(verifyIdToken(sign({ ...good, exp: now - 600 }), opts), /expired/);
  await assert.rejects(verifyIdToken(sign({ ...good, nonce: 'other' }), opts), /nonce/);
  await assert.rejects(verifyIdToken(sign({ ...good, iss: 'https://evil.example' }), opts), /issuer/);
});

test('linking by email: only a verified address, and only an account nobody has used', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-link-'));
  const db = openDatabase(dir);
  const store = new Store(db);
  const iam = new Iam(store);
  const provider = { id: 'sso', type: 'oidc', name: 'SSO', config: { linkByEmail: true } };
  const person = (externalId, over = {}) => ({ externalId, username: externalId, email: 'Jane@corp.example', emailVerified: true, displayName: 'X', groups: [], ...over });
  const jane = iam.provision(provider, person('jane'));
  assert.notEqual(iam.provision(provider, person('mallory')).id, jane.id, 'an account in use is never linked');
  store.createUser({ id: 'restored', username: 'old-bob', email: 'bob@corp.example', display_name: 'Bob', source: 'oidc:sso' });
  assert.notEqual(iam.provision(provider, person('eve', { email: 'bob@corp.example', emailVerified: false })).id, 'restored');
  store.db.prepare("DELETE FROM users WHERE username = 'eve'").run();
  assert.equal(iam.provision(provider, person('bob', { email: 'bob@corp.example' })).id, 'restored');
  assert.equal(iam.provision(provider, person('bob2', { email: 'bob@corp.example' })).id === 'restored', false, 'and only once');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// ---------- passwords & TOTP ----------
test('passwords are salted scrypt hashes', () => {
  const h1 = hashPassword('Correct-Horse-42!');
  const h2 = hashPassword('Correct-Horse-42!');
  assert.notEqual(h1, h2);
  assert.ok(verifyPassword('Correct-Horse-42!', h1));
  assert.ok(!verifyPassword('correct-horse-42!', h1));
  assert.ok(passwordProblems('password').length > 0);
  assert.deepEqual(passwordProblems('Correct-Horse-42!'), []);
});

test('TOTP matches the RFC 6238 test vector', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(totp(secret, 59 * 1000, 30, 8), '94287082');
  assert.equal(totp(secret, 1111111109 * 1000, 30, 8), '07081804');
  const code = totp(secret);
  const step = verifyTotp(secret, code);
  assert.ok(step > 0);
  assert.equal(verifyTotp(secret, code, { after: step }), 0, 'a code works once');
  assert.equal(verifyTotp(secret, 'abcdef'), 0);
});
