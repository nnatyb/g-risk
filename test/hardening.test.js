// What a hostile or careless client can send: broken cookies, floods of sign-ins, crafted spreadsheets, and
// streams kept open after an account was disabled. The server must refuse and go on working.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { freePort } from './helpers/port.js';
import { zipSync } from './helpers/zip.js';
import { readXlsx, unzip } from '../src/server/xlsx.js';
import { checkPassword, hashPassword } from '../src/server/iam/crypto.js';
import { parseCookies } from '../src/server/iam/iam.js';
import { totp } from '../src/server/iam/crypto.js';
import { csvFile } from '../src/server/csv.js';
import { parseCsv } from '../src/core/assets.js';
import { makeT } from '../src/core/i18n.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-hard-'));
const password = () => `Aa1!${randomBytes(16).toString('hex')}`;
let proc;

const request = async (method, url, { cookie = '', body, raw } = {}) => {
  const res = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const text = await res.text();
  return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0], data: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
};

before(async () => {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, CYPHER_RISK_PORT: String(PORT), CYPHER_RISK_DATA: dataDir, CYPHER_RISK_LOG: '' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server did not start');
});
after(async () => {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
  }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

let admin;
test('malformed cookies and addresses get an answer, and the server stays up', async () => {
  admin = (await request('POST', '/api/auth/setup', { body: { username: 'admin', displayName: 'Ada', password: password() } })).cookie;
  assert.deepEqual(parseCookies('a=%; b=%20x; c'), { a: '%', b: ' x' });
  for (const cookie of ['a=%', 'cypher_risk_sid=%E0%A4%A', 'cypher_risk_lang=%', `a=%; ${admin}`]) {
    const r = await request('GET', '/api/me', { cookie });
    assert.equal(r.status, cookie.includes(admin) ? 200 : 401, cookie);
  }
  assert.equal((await request('GET', '/api/registers/%', { cookie: admin })).status, 400);
  assert.equal((await fetch(`${BASE}/%00.js`)).status, 400);
  assert.equal((await fetch(`${BASE}/api/health`)).status, 200);
  assert.equal(proc.exitCode, null);
});

test('a flood of sign-ins stores little, leaves the app responsive and is slowed down', async () => {
  assert.equal((await request('POST', '/api/auth/login', { body: { username: 'x'.repeat(300), password: 'y' } })).status, 400);
  assert.equal((await request('POST', '/api/auth/login', { raw: JSON.stringify({ username: 'x'.repeat(50_000), password: 'y' }) })).status, 413);
  const flood = Array.from({ length: 60 }, (_, i) => request('POST', '/api/auth/login', { body: { username: `nobody${i}`, password: 'wrong' } }));
  await new Promise((r) => setTimeout(r, 50));
  const t0 = performance.now();
  assert.equal((await fetch(`${BASE}/api/health`)).status, 200);
  const waited = performance.now() - t0;
  assert.ok(waited < 1000, `health answered in ${Math.round(waited)} ms during the flood`);
  const statuses = (await Promise.all(flood)).map((r) => r.status);
  assert.ok(statuses.includes(401) && statuses.includes(429), [...new Set(statuses)].join());
  assert.ok(statuses.every((s) => s === 401 || s === 429));
  // One name: locked after five failures, even when the guesses arrive together.
  const same = [];
  for (let k = 0; k < 4; k++) same.push(...(await Promise.all([1, 2, 3].map(() => request('POST', '/api/auth/login', { body: { username: 'victim', password: 'wrong' } })))).map((r) => r.status));
  assert.ok(same.filter((s) => s === 401).length <= 6, same.join());
  assert.equal(same.at(-1), 429);
});

test('password checks run a few at a time and release their place when one fails', async () => {
  const pw = password();
  const hash = hashPassword(pw);
  const boom = checkPassword(pw, hash, { address: 'a', before: () => assert.fail('locked') });
  await assert.rejects(boom, /locked/);
  const r = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => checkPassword(i % 2 ? pw : 'no', hash, { address: `a${i}` })));
  assert.deepEqual(r, [true, false, true, false, true, false]);
});

test('a disabled user stops receiving live events at once', async () => {
  const made = await request('POST', '/api/admin/users', { cookie: admin, body: { username: 'leaver', displayName: 'Lee', password: password(), role: 'auditor' } });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const pw = password();
  const list = (await request('GET', '/api/admin/users', { cookie: admin })).data;
  const id = (list.users ?? list).find((u) => u.username === 'leaver').id;
  await request('POST', `/api/admin/users/${id}/password`, { cookie: admin, body: { password: pw } });
  const { cookie } = await request('POST', '/api/auth/login', { body: { username: 'leaver', password: pw } });
  assert.ok(cookie);
  let received = '';
  let ended = false;
  const stream = http.get(`${BASE}/api/events`, { headers: { cookie } }, (res) => {
    res.on('data', (d) => (received += d));
    res.on('end', () => (ended = true));
  });
  for (let i = 0; i < 40 && !received.includes('hello'); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(received, /hello/);
  const off = await request('PUT', `/api/admin/users/${id}`, { cookie: admin, body: { disabled: true } });
  assert.equal(off.status, 200, JSON.stringify(off.data));
  const reg = (await request('POST', '/api/registers', { cookie: admin, body: { name: 'After', methodologyId: 'iso-27005' } })).data;
  await request('POST', `/api/registers/${reg.id}/from-library`, { cookie: admin, body: { custom: [{ title: 'Secret plan' }] } });
  for (let i = 0; i < 40 && !ended; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(ended, 'the stream is closed');
  assert.ok(!received.includes(reg.id), 'nothing about the register was sent');
  stream.destroy();
});

const book = (rows) =>
  zipSync({
    'xl/workbook.xml': '<workbook><sheets><sheet name="A" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
  });

test('crafted spreadsheets and archives are refused before they use up the memory', () => {
  const cell = (ref) => `<row><c r="${ref}" t="inlineStr"><is><t>x</t></is></c></row>`;
  assert.equal(readXlsx(book(cell('XFD1')))[0].length, 16384, 'the last column Excel allows');
  assert.throws(() => readXlsx(book(cell('XFE1'))), /impossible column/);
  assert.throws(() => readXlsx(book(cell('AAAAAA1').repeat(60))), /impossible column/);
  assert.throws(() => readXlsx(book(cell('XFD1').repeat(400))), { code: 'ERR_BUFFER_TOO_LARGE' });
  const bomb = zipSync({ 'a.json': Buffer.alloc(3_000_000), 'b.json': Buffer.alloc(3_000_000), 'skip.bin': Buffer.alloc(9_000_000) });
  assert.ok(bomb.length < 50_000);
  assert.throws(() => unzip(bomb, { maxTotal: 5_000_000 }), { code: 'ERR_BUFFER_TOO_LARGE' });
  assert.equal(unzip(bomb, { maxTotal: 7_000_000, wanted: (n) => n.endsWith('.json') }).size, 2);
});

test('CSV cells never become formulas, whatever separator the spreadsheet uses', () => {
  const nasty = ['=1+1', '@x', 'x;=1+2', 'x,"=1+2', 'a\n=1+2', 'a\t-cmd', '-5', 'x;@y'];
  for (const lang of ['en', 'fr']) {
    const text = csvFile([['Ref', 'Title'], ...nasty.map((v, i) => [i, v])], makeT(lang));
    assert.ok(text.startsWith(lang === 'fr' ? '\ufeffRef;Title' : '\ufeffRef,Title'));
    for (const piece of text.replace(/^\ufeff/, '').split(/[;,\t\r\n]+/)) assert.ok(!/^"*(?:[=+@]|-\S)/.test(piece), piece);
  }
  // Ordinary text is left as it is, and reads back the same.
  const plain = 'Costs: 5, -10 % ; "quoted"\n- item one\n- item two';
  assert.equal(parseCsv(csvFile([['A', 'B'], [plain, 'x']], makeT('fr'))).rows[0].A ?? parseCsv(csvFile([['A', 'B'], [plain, 'x']], makeT('fr'))).rows[0][0], plain);
});

test('saved secrets stay with the server they were given for', async () => {
  const put = (url, body) => request('PUT', url, { cookie: admin, body });
  const ai = { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:9/v1', model: 'm', apiKey: 'key-1' };
  assert.equal((await put('/api/settings/ai', ai)).data.hasApiKey, true);
  assert.equal((await put('/api/settings/ai', { ...ai, apiKey: '', model: 'n' })).data.hasApiKey, true);
  const moved = (await put('/api/settings/ai', { ...ai, apiKey: '', baseUrl: 'http://127.0.0.1:10/v1' })).data;
  assert.deepEqual([moved.hasApiKey, moved.keyRemoved], [false, true]);
  const ldap = { url: 'ldap://127.0.0.1:1389', baseDn: 'dc=x', userFilter: '(uid={username})', bindDn: 'cn=svc', bindPassword: 'p-1' };
  const p = (await request('POST', '/api/admin/providers', { cookie: admin, body: { type: 'ldap', name: 'Dir', enabled: false, config: ldap } })).data;
  assert.equal((await put(`/api/admin/providers/${p.id}`, { name: 'Dir', enabled: false, config: { ...p.config, baseDn: 'dc=y' } })).status, 200);
  assert.equal((await put(`/api/admin/providers/${p.id}`, { name: 'Dir', enabled: false, config: { ...p.config, url: 'ldap://127.0.0.1:1390' } })).status, 400);
  const mail = { enabled: true, host: '127.0.0.1', port: 9, security: 'none', username: 'u', password: 'p-2', from: 'a@b.example' };
  assert.equal((await put('/api/admin/mail', mail)).status, 200);
  assert.equal((await put('/api/admin/mail', { ...mail, password: '', fromName: 'X' })).status, 200);
  assert.equal((await put('/api/admin/mail', { ...mail, password: '', host: 'localhost' })).status, 400);
  assert.match((await request('POST', '/api/admin/mail/test', { cookie: admin, body: { ...mail, password: '', port: 10, to: 'a@b.example' } })).data.error, /enter the password again/);
  await put('/api/admin/mail', { ...mail, enabled: false });
});

test('two-step codes work once, and failures and comment changes are in the audit log', async () => {
  const pw = password();
  await request('POST', '/api/admin/users', { cookie: admin, body: { username: 'twostep', displayName: 'Tia', password: pw, role: 'manager', mustChangePassword: false } });
  const signIn = async () => (await request('POST', '/api/auth/login', { body: { username: 'twostep', password: pw } })).cookie;
  const c1 = await signIn();
  const { secret } = (await request('POST', '/api/me/mfa/setup', { cookie: c1, body: {} })).data;
  const step = Math.floor(Date.now() / 30000);
  const first = totp(secret, (step - 1) * 30000);
  assert.equal((await request('POST', '/api/me/mfa/enable', { cookie: c1, body: { code: first } })).status, 200);
  const c2 = await signIn();
  assert.equal((await request('POST', '/api/auth/mfa', { cookie: c2, body: { code: first } })).status, 401, 'the code that turned it on is spent');
  const next = totp(secret, Date.now());
  assert.equal((await request('POST', '/api/auth/mfa', { cookie: c2, body: { code: next } })).status, 200);
  const c3 = await signIn();
  assert.equal((await request('POST', '/api/auth/mfa', { cookie: c3, body: { code: next } })).status, 401);
  const reg = (await request('POST', '/api/registers', { cookie: c2, body: { name: 'Talk', methodologyId: 'iso-27005' } })).data;
  const c = (await request('POST', `/api/registers/${reg.id}/comments`, { cookie: c2, body: { body: 'hello' } })).data;
  await request('PUT', `/api/comments/${c.id}`, { cookie: c2, body: { body: 'changed' } });
  await request('DELETE', `/api/comments/${c.id}`, { cookie: admin });
  const log = (await request('GET', '/api/admin/audit', { cookie: admin })).data;
  for (const a of ['mfa-failed', 'comment-edited', 'comment-deleted']) assert.ok(log.some((x) => x.action === a), a);
  assert.match(log.find((x) => x.action === 'comment-deleted').summary, /Talk \(Tia\)/);
});

test('single sign-on starts with a cookie and only returns to pages of CYPHER-Risk', async () => {
  let token = '';
  const idp = http.createServer((req, res) => {
    const me = `http://127.0.0.1:${idp.address().port}`;
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url.includes('openid-configuration')) return res.end(JSON.stringify({ issuer: me, authorization_endpoint: `${me}/a`, token_endpoint: `${me}/t`, jwks_uri: `${me}/k` }));
    return res.end(req.url === '/k' ? JSON.stringify({ keys: [jwk] }) : JSON.stringify({ id_token: token }));
  });
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k' };
  await new Promise((r) => idp.listen(0, '127.0.0.1', r));
  try {
    const issuer = `http://127.0.0.1:${idp.address().port}`;
    const p = (await request('POST', '/api/admin/providers', { cookie: admin, body: { type: 'oidc', name: 'SSO', config: { issuer, clientId: 'c' } } })).data;
    const go = async (returnTo, sendCookie = true) => {
      const start = await fetch(`${BASE}/api/auth/oidc/${p.id}/start?returnTo=${encodeURIComponent(returnTo)}`, { redirect: 'manual' });
      const at = new URL(start.headers.get('location'));
      const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const body = `${part({ alg: 'RS256', kid: 'k' })}.${part({ iss: issuer, aud: 'c', sub: 's1', exp: Math.floor(Date.now() / 1000) + 60, nonce: at.searchParams.get('nonce'), preferred_username: 'sso-user' })}`;
      token = `${body}.${sign('sha256', Buffer.from(body), privateKey).toString('base64url')}`;
      const back = await fetch(`${BASE}/api/auth/oidc/${p.id}/callback?code=x&state=${at.searchParams.get('state')}`, { redirect: 'manual', headers: sendCookie ? { cookie: start.headers.get('set-cookie').split(';')[0] } : {} });
      return back.headers.get('location');
    };
    assert.equal(await go('/#/registers/abc?view=risks'), '/#/registers/abc?view=risks');
    for (const evil of ['/\\evil.example', '//evil.example', '/\t/evil.example', 'https://evil.example', '/api/auth/x']) assert.equal(await go(evil), '/', evil);
    assert.match(await go('/', false), /^\/#\/login\?error=/, 'a browser that did not start the sign-in is refused');
  } finally {
    idp.closeAllConnections();
    idp.close();
  }
});

// Started from PowerShell 7, Windows PowerShell would look for its modules in the folders of version 7 and not load them.
const WINDOWS_POWERSHELL = { ...process.env, PSModulePath: undefined };

// The folder protection of the Windows install script, applied to a temporary folder.
test('the Windows install keeps other accounts out of its folder', { skip: process.platform !== 'win32' }, () => {
  const script = fs.readFileSync(path.join(ROOT, 'deploy', 'install-windows-service.ps1'), 'utf8');
  const fn = script.match(/function Protect-CypherRiskFolder[\s\S]*?\n\}/)[0];
  const account = script.match(/^if \(-not \$Account\).*$/m)[0];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-acl '));
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data', 'cypher-risk.db'), 'x');
  const ps1 = path.join(dataDir, 'acl.ps1');
  fs.writeFileSync(
    ps1,
    `param($dir)\n$ErrorActionPreference='Stop'\n$Account=''\n${account}\n${fn}
icacls $dir /grant '*S-1-5-11:(OI)(CI)M' /Q | Out-Null
icacls "$dir\\data\\cypher-risk.db" /grant '*S-1-1-0:F' /Q | Out-Null
Protect-CypherRiskFolder $dir 'RX'; Protect-CypherRiskFolder "$dir\\data" 'M'
foreach ($f in $dir, "$dir\\data", "$dir\\data\\cypher-risk.db") { (Get-Acl -LiteralPath $f).GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) | ForEach-Object { "$($_.IdentityReference.Value) $([int]$_.FileSystemRights)" }; '--' }`,
  );
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, dir], { encoding: 'utf8', env: WINDOWS_POWERSHELL });
    const [root, data, db] = out.split('--').map((x) => x.trim().split(/\r?\n/).map((l) => l.split(' ')));
    for (const list of [root, data, db]) {
      const sids = list.map(([s]) => s);
      assert.ok(!sids.includes('S-1-5-11') && !sids.includes('S-1-1-0') && !sids.includes('S-1-5-32-545'), sids.join());
      assert.ok(sids.includes('S-1-5-20') && sids.includes('S-1-5-18') && sids.includes('S-1-5-32-544'), sids.join());
    }
    const right = (list) => Number(list.find(([s]) => s === 'S-1-5-20')[1]);
    assert.equal(right(root) & 2, 0, 'the service account cannot write the program');
    assert.ok(right(db) & 2, 'and can write the data');
    fs.appendFileSync(path.join(dir, 'data', 'cypher-risk.db'), 'y'); // the person who installs keeps access
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
