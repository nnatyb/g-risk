// SAML sign-in against a pretend identity provider, and the forged answers it must refuse.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { freePort } from './helpers/port.js';
import { testCertificate } from './helpers/cert.js';
import { canonicalize, parseXml, readCertificates, readMetadata, readResponse, samlTest } from '../src/server/iam/saml.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const idp = testCertificate();
const other = testCertificate('Someone else');
const IDP = 'https://idp.corp.example/saml';
const BASE = 'http://localhost:1/api/auth/saml/x';
const A = 'xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"';
const P = 'xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"';
const DS = 'xmlns:ds="http://www.w3.org/2000/09/xmldsig#"';
const EXC = 'http://www.w3.org/2001/10/xml-exc-c14n#';
const iso = (ms) => new Date(ms).toISOString();

// The texts below are already in canonical form, so they are signed as written: this checks the canonicalization too.
function signature(canonical, id, { key = idp.privateKey, sig = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', hash = 'sha256' } = {}) {
  const digest = crypto.createHash('sha256').update(canonical).digest('base64');
  const info = (ns) => `<ds:SignedInfo${ns}><ds:CanonicalizationMethod Algorithm="${EXC}"></ds:CanonicalizationMethod><ds:SignatureMethod Algorithm="${sig}"></ds:SignatureMethod><ds:Reference URI="#${id}"><ds:Transforms><ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></ds:Transform><ds:Transform Algorithm="${EXC}"></ds:Transform></ds:Transforms><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod><ds:DigestValue>${digest}</ds:DigestValue></ds:Reference></ds:SignedInfo>`;
  const value = crypto.sign(hash, Buffer.from(info(` ${DS}`)), key).toString('base64');
  return `<ds:Signature ${DS}>${info('')}<ds:SignatureValue>${value}</ds:SignatureValue></ds:Signature>`;
}
function answer({ base = BASE, requestId = '_r1', now = Date.now(), email = 'jane@corp.example', name = 'Jane &amp; Co', nameId = 'u-1', audience = `${base}/metadata`, recipient = `${base}/acs`, issuer = IDP, confirmUntil = now + 300_000, id = '_a1', sign = {}, signed = 'assertion', format = 'persistent' } = {}) {
  const attribute = (n, ...v) => `<saml:Attribute Name="${n}">${v.map((x) => `<saml:AttributeValue>${x}</saml:AttributeValue>`).join('')}</saml:Attribute>`;
  const head = `<saml:Assertion ${A} ID="${id}" IssueInstant="${iso(now)}" Version="2.0"><saml:Issuer>${issuer}</saml:Issuer>`;
  const rest = `<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:2.0:nameid-format:${format}">${nameId}</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${requestId}" NotOnOrAfter="${iso(confirmUntil)}" Recipient="${recipient}"></saml:SubjectConfirmationData></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="${iso(now - 60_000)}" NotOnOrAfter="${iso(now + 300_000)}"><saml:AudienceRestriction><saml:Audience>${audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AttributeStatement>${attribute('username', 'jane')}${attribute('email', email)}${attribute('name', name)}${attribute('groups', 'GRC', 'Staff')}</saml:AttributeStatement></saml:Assertion>`;
  const assertion = head + (signed === 'assertion' ? signature(head + rest, id, sign) : '') + rest;
  const top = `<samlp:Response ${P} Destination="${base}/acs" ID="_resp" InResponseTo="${requestId}" Version="2.0">`;
  const tail = `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"></samlp:StatusCode></samlp:Status>${assertion}</samlp:Response>`;
  return top + (signed === 'response' ? signature(top + tail, '_resp', sign) : '') + tail;
}
const b64 = (s) => Buffer.from(s).toString('base64');
const CFG = { ssoUrl: 'https://idp.corp.example/sso', idpEntityId: IDP, certificates: idp.pem, claims: { username: 'username', email: 'email', name: 'name', groups: 'groups' } };
const read = (xml, cfg = CFG) => readResponse(cfg, b64(xml), { base: BASE, requestId: '_r1' });

test('SAML: a signed answer gives the person', () => {
  const p = read(answer());
  assert.deepEqual([p.externalId, p.username, p.email, p.displayName, p.groups, p.emailVerified], [`${IDP}|u-1`, 'jane', 'jane@corp.example', 'Jane & Co', ['GRC', 'Staff'], false]);
  assert.equal(read(answer({ signed: 'response' })).username, 'jane');
  // Either certificate is fine while a provider changes its own.
  assert.equal(read(answer(), { ...CFG, certificates: `${other.pem}\n${idp.pem}` }).username, 'jane');
  // A comment inside a signed value does not shorten it.
  assert.equal(read(answer({ nameId: 'u-1.evil' }).replace('>u-1.evil<', '>u-1<!-- x -->.evil<')).externalId, `${IDP}|u-1.evil`);
});

test('SAML: forged, replayed and misdirected answers are refused', () => {
  const good = answer();
  const assertion = good.match(/<saml:Assertion[\s\S]*<\/saml:Assertion>/)[0];
  const forged = assertion.replace(/<ds:Signature[\s\S]*<\/ds:Signature>/, '').replace('u-1', 'admin').replace('_a1', '_evil');
  const cases = {
    unsigned: answer({ signed: 'none' }),
    'changed after signing': good.replace('>jane<', '>admin<'),
    'signed by someone else': answer({ sign: { key: other.privateKey } }),
    'SHA-1 signature': answer({ sign: { sig: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1', hash: 'sha1' } }),
    'another application': answer({ audience: 'https://other.example' }),
    'another address': answer({ recipient: 'https://other.example/acs' }),
    'another request': answer({ requestId: '_r2' }),
    'another issuer': answer({ issuer: 'https://evil.example' }),
    'too old': answer({ now: Date.now() - 3600_000 }),
    'confirmation ended': answer({ confirmUntil: Date.now() - 3600_000 }),
    'temporary identifier': answer({ format: 'transient' }),
    'second assertion before': good.replace('<saml:Assertion', `${forged}<saml:Assertion`),
    'second assertion after': good.replace('</samlp:Response>', `${forged}</samlp:Response>`),
    'signed one hidden inside the forged one': good.replace(assertion, forged.replace('</saml:Assertion>', `<saml:Advice>${assertion}</saml:Advice></saml:Assertion>`)),
    'signature moved to the forged one': good.replace(assertion, forged.replace('</saml:Issuer>', `</saml:Issuer>${assertion.match(/<ds:Signature[\s\S]*<\/ds:Signature>/)[0]}`).replace('</samlp:Status>', '</samlp:Status>')),
    'repeated identifier': good.replace('ID="_resp"', 'ID="_a1"'),
    'document type': `<!DOCTYPE x [<!ENTITY e "admin">]>${good}`,
    'not XML': 'hello',
    empty: '',
    'refused by the provider': good.replace('status:Success', 'status:Responder'),
    encrypted: good.replace('</samlp:Response>', `<saml:EncryptedAssertion ${A}></saml:EncryptedAssertion></samlp:Response>`),
  };
  for (const [name, xml] of Object.entries(cases)) assert.throws(() => read(xml), (e) => Boolean(e.msg), name);
});

test('SAML: XML reading and canonical form', () => {
  const c = (s, o) => canonicalize(parseXml(s), o);
  assert.equal(c('<a xmlns="urn:1" xmlns:u="urn:unused" z="1" b=\'2\'><b/><!-- c --></a>'), '<a xmlns="urn:1" b="2" z="1"><b></b></a>');
  assert.equal(c('<p:a xmlns:p="urn:p" xmlns:q="urn:q"><q:b q:y="1" x="&lt;&quot;"/>&gt;&#xD;</p:a>'), '<p:a xmlns:p="urn:p"><q:b xmlns:q="urn:q" x="&lt;&quot;" q:y="1"></q:b>&gt;&#xD;</p:a>');
  assert.equal(c('<a xmlns:q="urn:q"/>', { inclusive: ['q'] }), '<a xmlns:q="urn:q"></a>');
  for (const x of ['<a>', '<a></b>', '<a/><b/>', '<a b="1" b="2"/>', '<x:a/>', '<a>&nope;</a>', '<a>&#0;</a>', '<a><![CDATA[x]]></a>', '<a><?pi?></a>', 'x<a/>', `${'<a>'.repeat(99)}${'</a>'.repeat(99)}`]) assert.throws(() => parseXml(x), x.slice(0, 30));
});

const METADATA = `<?xml version="1.0"?><EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${IDP}"><IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><KeyDescriptor use="signing"><KeyInfo xmlns="http://www.w3.org/2000/09/xmldsig#"><X509Data><X509Certificate>${idp.base64}</X509Certificate></X509Data></KeyInfo></KeyDescriptor><SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="https://idp.corp.example/sso?x=1"/></IDPSSODescriptor></EntityDescriptor>`;

test('SAML: provider metadata and certificates', () => {
  const m = readMetadata(METADATA);
  assert.deepEqual([m.idpEntityId, m.ssoUrl], [IDP, 'https://idp.corp.example/sso?x=1']);
  assert.equal(readCertificates(m.certificates).length, 1);
  assert.throws(() => readMetadata('<a/>'));
  assert.throws(() => readCertificates('-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----'));
  assert.equal(samlTest(CFG).ok, true);
  assert.equal(samlTest({ certificates: testCertificate('old', new Date(Date.now() - 86400_000)).pem }).ok, false);
});

// ---------- through the server ----------
let child;
let url;
let admin = '';
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-saml-'));
const call = async (p, { method = 'GET', body, cookie = admin } = {}) => {
  const r = await fetch(url + p, { method, redirect: 'manual', headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', ...(cookie ? { cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: r.status, json, text, location: r.headers.get('location') ?? '', cookie: (r.headers.getSetCookie() ?? []).map((c) => c.split(';')[0]).join('; '), setCookie: r.headers.getSetCookie() };
};

before(async () => {
  const port = await freePort();
  url = `http://localhost:${port}`;
  child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, CYPHER_RISK_PORT: String(port), CYPHER_RISK_HOST: '127.0.0.1', CYPHER_RISK_DATA: DATA, CYPHER_RISK_OPEN: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 600; i++) {
    if (await fetch(`${url}/api/health`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const s = await call('/api/auth/setup', { method: 'POST', cookie: '', body: { username: 'admin', displayName: 'Ada', password: crypto.randomBytes(18).toString('base64url') + 'aA1!' } });
  assert.equal(s.status, 200, s.text);
  admin = s.cookie;
});
after(async () => {
  const gone = new Promise((r) => child.once('exit', r));
  child.kill();
  await gone;
  fs.rmSync(DATA, { recursive: true, force: true });
});

test('SAML: from the sign-in button to a session, in the browser that started it', async () => {
  const group = (await call('/api/admin/groups', { method: 'POST', body: { name: 'Risk team' } })).json;
  const p = (await call('/api/admin/providers', { method: 'POST', body: { type: 'saml', name: 'Corp', config: { metadata: METADATA, claims: CFG.claims, groupMappings: [{ match: 'grc', role: 'manager', groupId: group.id }] } } })).json;
  assert.equal(p.config.idpEntityId, IDP);
  assert.equal(p.config.metadata, undefined);
  assert.equal((await call(`/api/admin/providers/${p.id}/test`, { method: 'POST', body: {} })).json.ok, true);
  const base = `${url}/api/auth/saml/${p.id}`;
  assert.match((await call(`/api/auth/saml/${p.id}/metadata`, { cookie: '' })).text, new RegExp(`entityID="${base}/metadata"`));

  const start = async () => {
    const r = await call(`/api/auth/saml/${p.id}/start?returnTo=${encodeURIComponent('/#/assets')}`, { cookie: '' });
    assert.equal(r.status, 302);
    const to = new URL(r.location);
    assert.equal(to.searchParams.get('x'), '1', 'the address of the provider keeps its own parameters');
    const request = zlib.inflateRawSync(Buffer.from(to.searchParams.get('SAMLRequest'), 'base64')).toString();
    return { cookie: r.cookie, state: to.searchParams.get('RelayState'), id: request.match(/ ID="([^"]+)"/)[1] };
  };
  // Posted by the browser from the site of the provider: another origin, and no cookie.
  const post = (s, xml) => fetch(`${base}/acs`, { method: 'POST', redirect: 'manual', headers: { origin: 'https://idp.corp.example', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ SAMLResponse: b64(xml), RelayState: s.state }) }).then((r) => ({ status: r.status, location: r.headers.get('location'), cookies: r.headers.getSetCookie() }));

  const s = await start();
  const done = await post(s, answer({ base, requestId: s.id }));
  assert.equal(done.status, 302);
  assert.match(done.location, /\/finish\?ticket=/);
  assert.deepEqual(done.cookies, [], 'nobody is signed in by the post itself');
  assert.match((await call(done.location, { cookie: '' })).location, /login\?error/, 'another browser cannot finish the sign-in');
  const end = await call(done.location, { cookie: s.cookie });
  assert.equal(end.location, '/#/assets');
  const me = (await call('/api/me', { cookie: end.cookie })).json;
  assert.equal(me.user.role, 'manager');
  assert.equal(me.user.displayName, 'Jane & Co');
  assert.match((await call(done.location, { cookie: s.cookie })).location, /login\?error/, 'a ticket is good once');
  assert.match((await post(s, answer({ base, requestId: s.id }))).location, /login\?error/, 'an answer is good once');

  const s2 = await start();
  assert.match((await post(s2, answer({ base, requestId: s2.id, sign: { key: other.privateKey } }))).location, /login\?error/);
  const s3 = await start();
  const again = await post(s3, answer({ base, requestId: s3.id, name: 'Jane Doe' }));
  await call(again.location, { cookie: s3.cookie });
  const users = (await call('/api/admin/users')).json;
  assert.deepEqual(users.filter((u) => u.source.startsWith('saml')).map((u) => u.display_name ?? u.displayName), ['Jane Doe'], 'the same person keeps one account');
  // Only this one address takes posts from elsewhere.
  assert.equal((await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403);
});

test('the Approver role decides on acceptances and checks actions, without changing risks', async () => {
  const make = async (username) => {
    const password = crypto.randomBytes(18).toString('base64url') + 'aA1!';
    const u = (await call('/api/admin/users', { method: 'POST', body: { username, displayName: username, password, role: 'member' } })).json;
    let cookie = (await call('/api/auth/login', { method: 'POST', cookie: '', body: { username, password } })).cookie;
    const next = crypto.randomBytes(18).toString('base64url') + 'bB2!';
    await call('/api/me/password', { method: 'POST', cookie, body: { current: password, next } });
    return { id: u.id ?? u.user?.id, cookie };
  };
  const [boss, chief, worker] = [await make('boss'), await make('chief'), await make('worker')];
  const reg = (await call('/api/registers', { method: 'POST', body: { name: 'R', methodologyId: 'iso-27005' } })).json;
  const share = (id, role) => call(`/api/registers/${reg.id}/members`, { method: 'PUT', body: { type: 'user', id, role } });
  assert.equal((await share(boss.id, 'approver')).status, 200);
  await share(worker.id, 'editor');
  await share(chief.id, 'viewer');
  const full = (await call(`/api/registers/${reg.id}`)).json;
  const method = full.methodology;
  const high = Object.fromEntries(method.components.factors.map((f) => [f.id, f.dimensions?.length ? Object.fromEntries(f.dimensions.map((d) => [d.id, f.scale.levels.at(-1).value])) : f.scale.levels.at(-1).value]));
  const risk = (await call(`/api/registers/${reg.id}/risks`, { method: 'POST', cookie: worker.cookie, body: { title: 'Fire', inherent: high, treatment: { actions: [{ title: 'Alarm', status: 'done' }] } } })).json;
  const until = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  const ask = await call(`/api/risks/${risk.id}/acceptance`, { method: 'POST', cookie: worker.cookie, body: { reason: 'The building is sold in the spring, until then we watch it.', until, approver_id: boss.id } });
  assert.equal(ask.status, 200, ask.text);
  assert.equal((await call(`/api/risks/${risk.id}/acceptance`, { method: 'PUT', cookie: chief.cookie, body: { decision: 'approve' } })).status, 403, 'a viewer cannot decide');
  assert.equal((await call(`/api/risks/${risk.id}`, { method: 'PUT', cookie: boss.cookie, body: { title: 'Changed', version: ask.json.version } })).status, 403, 'an approver cannot change the risk');
  const ok = await call(`/api/risks/${risk.id}/acceptance`, { method: 'PUT', cookie: boss.cookie, body: { decision: 'approve' } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.status, 'accepted');
  const action = ok.json.treatment.actions[0];
  assert.equal((await call(`/api/risks/${risk.id}/actions/${action.id}/check`, { method: 'PUT', cookie: chief.cookie, body: { ok: true } })).status, 403);
  const check = await call(`/api/risks/${risk.id}/actions/${action.id}/check`, { method: 'PUT', cookie: boss.cookie, body: { ok: true, note: 'Heard it' } });
  assert.equal(check.status, 200, check.text);
  // Contributor in person and approver through a group: both count.
  const g = (await call('/api/admin/groups', { method: 'POST', body: { name: 'Approvers' } })).json;
  await call(`/api/admin/groups/${g.id}/members`, { method: 'POST', body: { userId: chief.id } });
  await call(`/api/registers/${reg.id}/members`, { method: 'PUT', body: { type: 'group', id: g.id, role: 'approver' } });
  await share(chief.id, 'contributor');
  const list = (await call(`/api/risks/${risk.id}`)).json.approvers.map((a) => a.id);
  assert.ok(list.includes(chief.id), 'approver through a group');
});
