// The connection with CYPHER GRC-Hub, against a stand-in that follows docs/cypher-connect.md.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startApp } from './helpers/app.js';
import { startHub } from './helpers/hub.js';
import { deliveryKey, makePass, readKey, readPass, signature, viewKey, cleanHubUrl } from '../src/server/hub.js';
import { addressState } from '../src/server/routes/hub.js';

// ---------- the examples of the format ----------
const SECRET = 'c2VjcmV0LWZvci10ZXN0LW9ubHktMzItYnl0ZXMhISE';
const PASS = 'eyJ2IjoxLCJjaWQiOiJvcmctN2YzYSIsInN1YiI6InVzZXItNDIiLCJyZWciOiJhbGwiLCJpYXQiOjE3OTg4MDAwMDAsImV4cCI6MTc5ODgwMDMwMH0.-5JZwwFaVF1XsLfgOoxwSnTk2FJbD5TUZDZ4L5ueclk';

test('the keys, signature and pass of the published examples', () => {
  assert.equal(deliveryKey(SECRET).toString('hex'), '8d2f681a36235dc4dd0c4d7dd08f6740e5477d370207098611850c3c9e493f6b');
  assert.equal(viewKey(SECRET).toString('hex'), '9e2a9ff5b8364c0a07540168a366d3eea8d23ff006a2761a5cf75f52b1906718');
  const sent = { path: '/api/connect/risk/v1/deliveries', timestamp: '1798800000', delivery: '3f0e8a52-5d0c-4a59-9a3b-0c5d3f7e9a11', body: '{"format":"cypher-connect/1","type":"connection.test"}' };
  assert.equal(signature(SECRET, sent), 'v1=5fc972f731cedafacec33e15b3c1c97af22f7210fc5bc4b83675a701fd536ea4');
  assert.notEqual(signature(SECRET, { ...sent, body: `${sent.body} ` }), signature(SECRET, sent));
  assert.equal(makePass(viewKey(SECRET), { v: 1, cid: 'org-7f3a', sub: 'user-42', reg: 'all', iat: 1798800000, exp: 1798800300 }), PASS);
  assert.deepEqual(readKey(` cypher-connect-1.org-7f3a.${SECRET}\n`), { id: 'org-7f3a', secret: SECRET });
  assert.equal(readKey('cypher-connect-1.org-7f3a.short'), null);
});

test('a pass is refused when it is old, too long, changed or from another connection', () => {
  const keyOf = (cid) => (cid === 'org-7f3a' ? viewKey(SECRET) : null);
  const at = (s) => (1798800000 + s) * 1000;
  assert.equal(readPass(PASS, keyOf, at(10)).fields.sub, 'user-42');
  assert.equal(readPass(PASS, keyOf, at(300)).code, 'pass_expired');
  assert.equal(readPass(PASS, keyOf, at(-400)).code, 'pass_invalid');
  assert.equal(readPass(PASS, () => null, at(10)).code, 'pass_invalid');
  const make = (x, key = viewKey(SECRET)) => makePass(key, { v: 1, cid: 'org-7f3a', sub: 'u', reg: 'all', iat: 1798800000, exp: 1798800300, ...x });
  assert.equal(readPass(make({ exp: 1798800301 }), keyOf, at(10)).code, 'pass_invalid');
  assert.equal(readPass(make({ reg: null }), keyOf, at(10)).code, 'pass_invalid');
  assert.equal(readPass(make({}, deliveryKey(SECRET)), keyOf, at(10)).code, 'pass_invalid');
  for (const x of ['', 'a', 'a.b', `${PASS}.c`, `${PASS}x`, null]) assert.equal(readPass(x, keyOf, at(10)).code, 'pass_invalid');
});

test('the Hub is reached over HTTPS, except on this computer', () => {
  assert.equal(cleanHubUrl('https://hub.example.com/grc/'), 'https://hub.example.com/grc');
  assert.equal(cleanHubUrl('http://127.0.0.1:5000'), 'http://127.0.0.1:5000');
  for (const x of ['http://hub.example.com', 'hub.example.com', 'javascript:alert(1)', 'https://a:b@hub.example.com', 'https://hub.example.com/?x=1']) assert.throws(() => cleanHubUrl(x), undefined, x);
});

// ---------- with the application ----------
let app, hub, reg, other, risk, viewer;
before(async () => {
  hub = await startHub({ tls: true });
  app = await startApp();
  const { admin } = app;
  const made = async (name, methodologyId = 'iso-27005') => (await admin('POST', '/api/registers', { name, methodologyId })).data.id;
  reg = await made('Payments <b>2027</b>');
  other = await made('Private');
  const method = (await admin('GET', `/api/registers/${reg}`)).data;
  const factors = (method.register ?? method).methodology.components.factors;
  const rate = (i) => Object.fromEntries(factors.map((f) => { const v = f.scale.levels.at(i).value; return [f.id, f.dimensions?.length ? Object.fromEntries(f.dimensions.map((d) => [d.id, v])) : v]; }));
  const r = await admin('POST', `/api/registers/${reg}/risks`, { title: '<img src=x onerror=alert(1)> Ransomware', status: 'in treatment', review_date: '2027-06-30', inherent: rate(-1), residual: rate(0), treatment: { option: 'modify', actions: [{ title: 'Test restores', control: 'gov-policy', due: '2027-03-01', note: 'On a spare server' }] } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  risk = r.data.id ?? r.data.risk.id;
  await admin('POST', `/api/registers/${reg}/risks`, { title: 'Not rated yet' });
  await admin('PUT', `/api/registers/${reg}/compliance/frameworks`, { ids: ['iso-27001'] });
  viewer = await app.person('vera');
  await admin('PUT', `/api/registers/${reg}/members`, { type: 'user', id: viewer.id, role: 'viewer' });
});
after(async () => {
  await app?.stop();
  await hub?.stop();
});

const until = async (what, fn) => {
  for (let i = 0; i < 100; i++) {
    const x = await fn();
    if (x) return x;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`did not happen: ${what}`);
};
const api = (...a) => app.admin(...a);
const stateOf = async (id = reg) => (await api('GET', `/api/registers/${id}/grc-hub`)).data;
const embed = (name, { pass = hub.pass(), register = reg, lang = 'en', headers = {} } = {}) =>
  fetch(`${app.base}/api/embed/v1/${name}${name.includes('?') ? '&' : '?'}lang=${lang}${register ? `&register=${register}` : ''}`, { headers: { 'x-cypher-pass': pass, ...headers } }).then(async (r) => ({ status: r.status, data: /json/.test(r.headers.get('content-type')) ? await r.json() : Buffer.from(await r.arrayBuffer()), headers: r.headers }));
/** The waits between two tries are minutes: brings them forward. */
const hurry = () => {
  const db = new DatabaseSync(path.join(app.dataDir, 'cypher-risk.db'));
  db.exec('PRAGMA busy_timeout = 5000; UPDATE hub_deliveries SET next_at = 0');
  db.close();
};

test('the address for the Hub: what it is worth there', () => {
  for (const [url, state] of Object.entries({
    'https://risk.example.com': 'ready', 'https://risk.example.com:8443': 'ready', 'https://localhost:4380': 'local', 'http://127.0.0.1:4380': 'local',
    'https://localhost.example.com': 'ready', 'http://risk.example.com': 'http', 'https://intranet.example.com/risk': 'refused', 'https://[::1]:4380': 'refused', '': 'refused',
  })) assert.equal(addressState(url), state, url);
});

test('connecting: an unknown certificate is shown, then accepted for this Hub alone', async () => {
  const key = hub.key('org-first');
  assert.equal((await viewer('GET', '/api/admin/grc-hub')).status, 403);
  assert.equal((await api('PUT', '/api/admin/grc-hub', { url: hub.url, key: 'nonsense' })).status, 400);
  const first = await api('PUT', '/api/admin/grc-hub', { url: hub.url, key });
  assert.equal(first.data.ok, false);
  assert.equal(first.data.certificate.fingerprint, hub.fingerprint);
  assert.equal(hub.state.log.length, 0, 'nothing is sent before the certificate is accepted');
  const before = (await api('GET', '/api/admin/grc-hub')).data;
  assert.equal(before.connection, null);
  assert.equal(before.addressState, 'local');
  assert.ok(before.baseUrl);
  const impostor = await startHub({ tls: true });
  assert.equal((await api('PUT', '/api/admin/grc-hub', { url: impostor.url, key, cert: first.data.certificate.pem })).data.ok, false);
  await impostor.stop();
  const ok = await api('PUT', '/api/admin/grc-hub', { url: hub.url, key, cert: first.data.certificate.pem });
  assert.equal(ok.data.ok, true, JSON.stringify(ok.data));
  assert.equal(ok.data.connection.organisation.name, 'Example SA');
  assert.ok(!JSON.stringify(ok.data).includes(key.split('.')[2]), 'the secret never comes back');
  assert.equal(hub.state.source.signIn.startUrl, null);
  assert.match((await api('GET', '/api/admin/events?q=Example')).data.items[0].action, /create/);
  const backup = await api('GET', '/api/backup');
  assert.ok(!backup.buffer.toString().includes(key.split('.')[2]), 'nor does it go in a backup');
});

test('only shared registers go, by people who may edit them', async () => {
  assert.equal((await api('POST', `/api/registers/${reg}/grc-hub`, { name: 'V1' })).status, 403);
  await api('PUT', `/api/admin/grc-hub/registers/${reg}`, { shared: true });
  assert.equal((await viewer('POST', `/api/registers/${reg}/grc-hub`, { name: 'V1' })).status, 403);
  assert.equal((await embed('levels')).data.details.code, 'nothing_sent');
  assert.equal((await api('POST', `/api/registers/${reg}/grc-hub`, { name: 'V1' })).status, 200);
  await until('V1 in the Hub', async () => (await stateOf()).shown?.name === 'V1');
  const m = hub.state.log.at(-1).body;
  assert.equal(m.type, 'register.version');
  assert.equal(m.sequence, 1);
  assert.deepEqual(m.summary, { open: 2, closed: 0, aboveAppetite: 0, notAssessed: 1 });
  const r = m.risks.find((x) => x.id === risk);
  assert.equal(r.status, 'in_treatment');
  assert.equal(r.treatment, 'reduce');
  assert.equal(r.reviewDate, '2027-06-30');
  assert.equal(r.level, m.register.levels[0].id);
  assert.equal(r.initialLevel, m.register.levels.at(-1).id);
  assert.equal(m.register.levels.at(-1).aboveAppetite, true);
  assert.equal(r.link, `/#/registers/${reg}/risks/${risk}`);
  assert.deepEqual({ ...r.actions[0], id: null }, { id: null, title: 'Test restores', description: 'On a spare server', status: 'planned', owner: null, due: '2027-03-01', doneAt: null, controls: r.actions[0].controls });
  assert.ok(r.actions[0].controls.some((c) => c.framework === 'iso-27001' && c.ref === 'A.5.1'));
  assert.equal(m.risks[1].level, null);
  const shown = (await stateOf()).shown.id;
  assert.equal((await api('DELETE', `/api/versions/${shown}`)).status, 409);
});

test('visuals show the version sent, never the draft or another register', async () => {
  await api('PUT', `/api/risks/${risk}`, { version: 1, title: 'Draft title' });
  for (const name of ['heatmap', 'levels', 'common', 'trend', 'categories', 'top', 'actions', 'reviews', 'owners', 'controls', 'indicators', 'exposure', 'compliance', 'suppliers']) {
    const r = await embed(name);
    assert.equal(r.status, 200, name);
    assert.equal(r.data.data.registers[0].version.name, 'V1');
    assert.ok(!JSON.stringify(r.data).includes('Draft title'), name);
  }
  assert.equal((await embed('compliance')).data.data.compliance[0].framework, 'iso-27001');
  assert.equal((await embed('levels')).data.data.registers[0].risks[0].owner, undefined, 'only what the visual needs');
  assert.equal((await embed('levels', { register: other })).data.details.code, 'not_shared');
  assert.equal((await embed('levels', { pass: hub.pass({ reg: [other] }) })).data.details.code, 'not_shared');
  assert.equal((await embed('levels', { pass: hub.pass({ reg: [other] }), register: null })).data.details.code, 'nothing_sent');
  const now = Math.floor(Date.now() / 1000);
  assert.equal((await embed('levels', { pass: hub.pass({ iat: now - 400, exp: now - 100 }) })).data.details.code, 'pass_expired');
  assert.equal((await embed('levels', { pass: 'x.y' })).status, 401);
  assert.equal((await embed('mywork')).status, 404);
  // The session of an administrator is worth nothing here.
  assert.equal((await api('GET', `/api/embed/v1/levels?register=${reg}`)).status, 401);
});

test('only the connected Hub may frame the visuals, and nothing else of CYPHER-Risk', async () => {
  const page = await fetch(`${app.base}/embed/v1/levels`);
  assert.ok(page.headers.get('content-security-policy').includes(`frame-ancestors ${hub.url};`));
  assert.equal(page.headers.get('x-frame-options'), null);
  assert.ok((await page.text()).includes(`data-hub="${hub.url}"`));
  for (const u of ['/', '/embed.html', '/embed/v1/nothing', '/embed/v1/report/levels', `/api/embed/v1/levels`]) assert.equal((await fetch(app.base + u)).headers.get('x-frame-options'), 'DENY', u);
});

test('reports come from the version sent, with their Word and Excel files', async () => {
  const r = await embed('report/register', { lang: 'fr' });
  assert.equal(r.status, 200);
  assert.ok(r.data.html.includes('V1') && !r.data.html.includes('Draft title'));
  assert.ok(!r.data.html.includes('<img src=x'), 'titles are text');
  assert.deepEqual(r.data.files, ['docx', 'xlsx']);
  const file = (name, format, ticket = r.data.ticket) => embed(`report/${name}/file?format=${format}`, { pass: '', headers: { 'x-cypher-ticket': ticket } });
  for (const [name, format] of [['register', 'docx'], ['register', 'xlsx'], ['applicability', 'xlsx']]) {
    const f = await file(name, format);
    assert.equal(f.status, 200, `${name} ${format}`);
    assert.equal(f.data.subarray(0, 2).toString(), 'PK');
  }
  assert.equal((await file('register', 'docx', hub.pass())).status, 401, 'a pass is not a ticket');
  assert.equal((await embed('levels', { pass: r.data.ticket })).status, 401, 'nor a ticket a pass');
  const soa = await embed('report/applicability');
  assert.equal(soa.data.frameworks[0].groups[0].items[0].id, 'A.5.1');
  assert.ok(soa.data.frameworks[0].groups[0].items[0].name);

  // Both say which application made them, unless Administration → Branding turns it off.
  assert.ok(r.data.html.includes('Produit avec CYPHER-Risk'));
  assert.equal(soa.data.made, 'Produced with CYPHER-Risk');
  const branding = (await api('GET', '/api/settings/branding')).data;
  await api('PUT', '/api/settings/branding', { ...branding, showPoweredBy: false });
  assert.equal((await embed('report/applicability').finally(() => api('PUT', '/api/settings/branding', branding))).data.made, null);
});

test('a Hub that stops: the deliveries wait, survive, and arrive in order', async () => {
  await hub.pause();
  await api('POST', `/api/registers/${reg}/grc-hub`, { name: 'V2' });
  await until('the failure is shown', async () => (await stateOf()).problem);
  await api('POST', `/api/registers/${reg}/grc-hub`, { name: 'V3' });
  assert.equal((await stateOf()).shown.name, 'V1');
  await hub.resume();
  const before = hub.state.log.length;
  assert.equal((await api('POST', '/api/admin/grc-hub/test')).data.ok, true); // also sends what waits
  await until('V3 in the Hub', async () => (await stateOf()).shown?.name === 'V3');
  assert.deepEqual(hub.state.log.slice(before).filter((x) => x.body.version).map((x) => [x.body.version.name, x.body.sequence]), [['V2', 2], ['V3', 3]]);
  assert.equal((await stateOf()).problem, null);
});

test('the licence of the Hub ended: nothing is lost', async () => {
  hub.state.answer = [403, { code: 'licence.readOnly', message: 'Ended' }];
  await api('POST', `/api/registers/${reg}/grc-hub`, { name: 'V4' });
  const s = await until('the reason is shown', async () => { const x = await stateOf(); return x.problem && x; });
  assert.match(s.problem, /licence/);
  assert.equal(s.stopped, false);
  hub.state.answer = null;
  const id = hub.state.log.at(-1).id;
  hurry();
  await api('POST', '/api/admin/grc-hub/test');
  await until('V4 in the Hub', async () => (await stateOf()).shown?.name === 'V4');
  assert.equal(hub.state.log.at(-1).id, id, 'a delivery keeps its number when it is tried again');
});

test('an older copy of the data: the numbers go on from those of the Hub', async () => {
  hub.state.registers.get(reg).sequence = 20;
  await api('POST', `/api/registers/${reg}/grc-hub`, { name: 'V5' });
  await until('V5 in the Hub', async () => (await stateOf()).shown?.name === 'V5');
  assert.equal(hub.state.registers.get(reg).sequence, 21);
  assert.equal(hub.state.registers.get(reg).version.name, 'V5');
});

test('the Hub wants something else: the last version goes again', async () => {
  hub.state.wants = { riskList: true, actions: false };
  const before = hub.state.log.length;
  await api('POST', '/api/admin/grc-hub/test');
  const again = await until('sent again', async () => hub.state.log.slice(before).find((x) => x.body.version));
  assert.equal(again.body.version.name, 'V5');
  assert.equal(again.body.risks[0].actions, undefined);
});

test('a new key: passes of the old one still work for a while, and its deliveries do not', async () => {
  await until('nothing waits', async () => (await stateOf()).waiting === null);
  const old = hub.pass();
  const r = await api('PUT', '/api/admin/grc-hub', { key: hub.key('org-second') });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.equal(hub.state.active, 'org-second');
  assert.equal((await embed('levels', { pass: old })).status, 200);
  assert.equal((await embed('levels')).status, 200);
  assert.equal((await api('PUT', '/api/admin/grc-hub', { url: 'https://other.example.com' })).status, 400, 'a key only goes to the Hub it was made for');
  const taken = hub.key('org-third');
  hub.state.keys.get('org-third').installation = 'someone-else';
  assert.match((await api('PUT', '/api/admin/grc-hub', { key: taken })).data.message, /another installation/);
});

test('signing in from the Hub: account, role and way back', async () => {
  const person = { sub: 'hub-7', preferred_username: 'nadia', name: 'Nadia', email: 'nadia@example.com', email_verified: true, groups: ['cypher-risk:member'] };
  hub.state.signIn = { issuer: `${hub.url}/connect`, clientId: 'cypher-risk-org-1' };
  await api('POST', '/api/admin/grc-hub/test');
  const r = await api('PUT', '/api/admin/grc-hub', { signIn: 'hub' });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  const start = hub.state.source.signIn.startUrl;
  assert.equal(start, `${hub.state.source.baseUrl}/api/auth/oidc/grc-hub/start`, 'the Hub learns where its menu leads');
  const local = (u) => u.replace(hub.state.source.baseUrl, app.base);
  const visit = async (who) => {
    hub.state.person = who;
    const one = await fetch(`${local(start)}?returnTo=${encodeURIComponent(`/#/registers/${reg}`)}`, { redirect: 'manual' });
    const cookie = one.headers.getSetCookie()[0].split(';')[0];
    const https = await import('node:https');
    const back = await new Promise((resolve, reject) => https.get(one.headers.get('location'), { rejectUnauthorized: false }, (x) => resolve(x.headers.location)).on('error', reject));
    return { cookie, back, end: await fetch(local(back), { redirect: 'manual', headers: { cookie } }) };
  };
  const a = await visit(person);
  assert.equal(a.end.headers.get('location'), `/#/registers/${reg}`);
  const me = await (await fetch(`${app.base}/api/me`, { headers: { cookie: a.end.headers.getSetCookie()[0].split(';')[0] } })).json();
  assert.equal((me.user ?? me).role, 'member');
  assert.match((await fetch(local(a.back), { redirect: 'manual', headers: { cookie: a.cookie } })).headers.get('location'), /error=/, 'a code works once');
  for (const groups of [[], ['cypher-risk:admin'], ['administrators']]) assert.match((await visit({ ...person, sub: 'hub-8', groups })).end.headers.get('location'), /error=/, String(groups));
  await api('PUT', '/api/admin/grc-hub', { signIn: 'none' });
  assert.equal(hub.state.source.signIn.startUrl, null);
  assert.equal((await fetch(local(start), { redirect: 'manual' })).status, 404);
});

test('stopping: the Hub is told, its visuals stop, and a removed connection stays quiet', async () => {
  await api('PUT', `/api/admin/grc-hub/registers/${reg}`, { shared: false });
  assert.equal((await embed('levels')).data.details.code, 'not_shared');
  await until('withdrawn', async () => hub.state.registers.get(reg).withdrawn);
  assert.ok([...hub.state.risks.values()].every((r) => r.status === 'closed'));
  // A register deleted in CYPHER-Risk.
  await api('PUT', `/api/admin/grc-hub/registers/${other}`, { shared: true });
  await api('POST', `/api/registers/${other}/grc-hub`, { name: 'Once' });
  await until('sent', async () => (await stateOf(other)).shown);
  await api('DELETE', `/api/registers/${other}`);
  await api('POST', '/api/admin/grc-hub/test');
  await until('withdrawn', async () => hub.state.registers.get(other).withdrawn);
  // Removed in the Hub.
  await api('PUT', `/api/admin/grc-hub/registers/${reg}`, { shared: true });
  hub.state.keys.get(hub.state.active).gone = true;
  await api('POST', `/api/registers/${reg}/grc-hub`, { name: 'Too late' });
  await until('stopped', async () => (await stateOf()).stopped);
  assert.equal((await fetch(`${app.base}/embed/v1/levels`)).status, 404);
  const n = hub.state.log.length;
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(hub.state.log.length, n);
  await api('DELETE', '/api/admin/grc-hub');
  assert.deepEqual(await stateOf(), { connected: false });
  assert.ok(!(await api('GET', '/api/admin/providers')).data.some((p) => p.id === 'grc-hub'));
});
