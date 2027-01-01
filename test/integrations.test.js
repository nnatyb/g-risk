// Asset platforms, event log and log servers, against small servers that answer like the real ones.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { freePort } from './helpers/port.js';
import { withSource, guessType, text } from '../src/server/connectors.js';
import { CONNECTORS, fieldApplies } from '../src/core/connectors.js';
import { LOG_TARGETS, EVENT_ACTIONS, classify, changesBetween } from '../src/core/eventlog.js';
import { formatCef, formatLeef, syslogLine, eventEcs, WAZUH_RULES } from '../src/server/siem.js';
import { cleanConnection, MASK } from '../src/server/assetsync.js';
import { connectorById } from '../src/core/connectors.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const closers = [];
after(() => Promise.all(closers.map((f) => f())));

/** An HTTP server: handler(req, url, body) returns [status, body, headers] or a value sent as JSON. */
async function mock(handler) {
  const calls = [];
  const s = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const url = new URL(req.url, 'http://x');
    calls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers, body });
    let out = await handler(req, url, body);
    if (!Array.isArray(out) || typeof out[0] !== 'number') out = [200, out];
    const [status, data, headers = {}] = out;
    res.writeHead(status, headers);
    res.end(typeof data === 'string' ? data : JSON.stringify(data));
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  closers.push(() => new Promise((r) => (s.closeAllConnections(), s.close(r))));
  return { url: `http://127.0.0.1:${s.address().port}`, calls };
}
async function readAll(kind, config, classes, extra = {}) {
  return withSource({ kind, config, ...extra }, async (s) => {
    const items = [];
    for (const c of classes) for await (const page of s.items(c)) items.push(...page);
    return { items, relations: await s.relations(classes) };
  });
}

// ---------- adapters ----------
test('GLPI: session, pages, names of choices, operating systems, appliances', async () => {
  const all = Array.from({ length: 450 }, (_, i) => ({ id: i + 1, name: `PC-${i + 1}`, serial: `S${i + 1}`, is_deleted: i === 3 ? 1 : 0, states_id: i === 4 ? 'Retired' : 'Production', locations_id: 'Paris &#62; HQ', manufacturers_id: 'Dell', computermodels_id: 'R740', users_id: 0 }));
  const g = await mock((req, url) => {
    const p = url.pathname.replace('/glpi/apirest.php', '');
    if (p === '/initSession') return req.headers.authorization === 'user_token U' && req.headers['app-token'] === 'A' ? { session_token: 'SES' } : [401, ['ERROR_GLPI_LOGIN_USER_TOKEN', 'bad token']];
    if (req.headers['session-token'] !== 'SES') return [401, ['ERROR', 'no session']];
    if (p === '/killSession') return true;
    const rows = { '/Computer': all, '/Appliance': [{ id: 7, name: 'Billing', is_deleted: 0 }], '/Appliance_Item': [{ appliances_id: 7, itemtype: 'Computer', items_id: 1 }], '/OperatingSystem': [{ id: 1, name: 'Ubuntu' }], '/OperatingSystemVersion': [{ id: 2, name: '22.04' }], '/Item_OperatingSystem': [{ itemtype: 'Computer', items_id: 1, operatingsystems_id: 1, operatingsystemversions_id: 2 }] }[p];
    const [from, to] = url.searchParams.get('range').split('-').map(Number);
    if (from && from >= rows.length) return [400, ['ERROR_RANGE_EXCEED_TOTAL', 'range']];
    return [rows.length > to + 1 - from ? 206 : 200, rows.slice(from, to + 1), { 'content-range': `${from}-${to}/${rows.length}` }];
  });
  const { items, relations } = await readAll('glpi', { url: `${g.url}/glpi`, appToken: 'A', token: 'U' }, ['Computer', 'Appliance']);
  assert.equal(items.length, 450, 'every page is read, without the deleted one');
  const first = items[0];
  assert.deepEqual([first.key, first.platform, first.version, first.location, first.owner, first.type], ['Computer:1', 'Ubuntu', '22.04', 'Paris > HQ', '', 'hardware']);
  assert.equal(first.data['Serial number'], 'S1');
  assert.equal(items.find((x) => x.key === 'Computer:5').status, 'retired');
  assert.equal(items[1].product, 'R740');
  assert.deepEqual(relations, [['Appliance:7', 'Computer:1']]);
  assert.ok(g.calls.some((c) => c.path.endsWith('/killSession')), 'the session is closed');
  await assert.rejects(readAll('glpi', { url: `${g.url}/glpi`, appToken: 'A', token: 'wrong' }, ['Computer']), /refused the sign-in/);
});

test('ServiceNow: table API, condition, relations, rights', async () => {
  const servers = Array.from({ length: 250 }, (_, i) => ({ sys_id: `s${i}`, sys_class_name: 'Linux Server', name: `srv${i}`, os: 'Red Hat Enterprise Linux', os_version: '9.2', owned_by: 'Jane Doe', install_status: 'Installed', ip_address: `10.0.0.${i % 250}` }));
  const s = await mock((req, url) => {
    if (req.headers.authorization !== `Basic ${Buffer.from('u:p').toString('base64')}`) return [401, { error: { message: 'User Not Authenticated' } }];
    const q = url.searchParams;
    const table = url.pathname.split('/').at(-1);
    if (table === 'cmdb_rel_ci') return { result: [{ parent: 'app1', child: 's0' }, { parent: { value: 'app1' }, child: { value: 's1' } }] };
    if (table === 'cmdb_ci_service') return [403, { error: { message: 'Insufficient rights' } }];
    const rows = table === 'cmdb_ci_server' ? servers : [{ sys_id: 'app1', name: 'Payroll', sys_class_name: 'Business Application', vendor: 'SAP' }];
    return { result: rows.slice(+q.get('sysparm_offset'), +q.get('sysparm_offset') + +q.get('sysparm_limit')) };
  });
  const cfg = { url: s.url, username: 'u', password: 'p', filter: 'operational_status=1' };
  const { items, relations } = await readAll('servicenow', cfg, ['cmdb_ci_server', 'cmdb_ci_business_app']);
  assert.equal(items.length, 251);
  assert.deepEqual([items[0].platform, items[0].version, items[0].owner, items[0].data['IP address']], ['Red Hat Enterprise Linux', '9.2', 'Jane Doe', '10.0.0.0']);
  assert.equal(items.at(-1).type, 'application');
  assert.deepEqual(relations, [['app1', 's0'], ['app1', 's1']]);
  assert.equal(s.calls[0].query.sysparm_query, 'operational_status=1^ORDERBYsys_id');
  await assert.rejects(readAll('servicenow', cfg, ['cmdb_ci_service']), /Insufficient rights/);
});

test('BMC Remedy: token, qualification, dependencies read from provider to dependent', async () => {
  const b = await mock((req, url, body) => {
    if (url.pathname === '/api/jwt/login') return new URLSearchParams(body).get('password') === 'p&1' ? [200, 'JWT.TOKEN', { 'content-type': 'text/plain' }] : [401, 'Authentication failed'];
    if (req.headers.authorization !== 'AR-JWT JWT.TOKEN') return [401, ''];
    if (url.pathname === '/api/jwt/logout') return [204, ''];
    if (url.pathname.includes('Dependency')) return { entries: [{ values: { 'Source.InstanceId': 'OI-1', 'Destination.InstanceId': 'OI-9' } }] };
    return { entries: url.pathname.includes('ComputerSystem') ? [{ values: { InstanceId: 'OI-1', Name: 'db01', Type: 'Processing Unit', Item: 'Server', ManufacturerName: 'HPE', Model: 'DL380', SerialNumber: 'X1', Region: 'EMEA', Site: 'Lyon', OwnerName: 'DBA team' } }] : [{ values: { InstanceId: 'OI-9', Name: 'Invoicing' } }] };
  });
  const { items, relations } = await readAll('bmc', { url: b.url, username: 'u', password: 'p&1', dataset: 'BMC.ASSET', filter: "'Region' = \"EMEA\"" }, ['BMC.CORE:BMC_ComputerSystem', 'BMC.CORE:BMC_BusinessService']);
  assert.deepEqual([items[0].name, items[0].location, items[0].product, items[1].type], ['db01', 'EMEA / Lyon', 'DL380', 'process']);
  assert.deepEqual(relations, [['OI-9', 'OI-1']], 'the service relies on the server');
  assert.match(b.calls[1].query.q, /'DatasetId' = "BMC.ASSET".*\('Region' = "EMEA"\)$/);
  assert.ok(b.calls.some((c) => c.path === '/api/jwt/logout'));
});

test('UCMDB: whole and numbered results, whichever number the first part has', async () => {
  for (const start of [0, 1]) {
    const parts = [[1, 2], [3, 4], [5]].map((p) => p.map((i) => ({ ucmdbId: `id${i}`, type: i === 5 ? 'switch' : 'nt', properties: { display_label: `n${i}`, discovered_os_name: i === 5 ? '' : 'Windows Server 2019' } })));
    const u = await mock((req, url, body) => {
      if (url.pathname === '/rest-api/authenticate') return { token: 'T' };
      if (req.headers.authorization !== 'Bearer T') return [401, ''];
      if (url.pathname === '/rest-api/topologyQuery') return JSON.parse(body).nodes[0].type === 'node' ? { queryResultId: 'q1', numberOfChunks: 3 } : { cis: [{ ucmdbId: 'a1', type: 'business_application', properties: { name: 'CRM' } }], relations: [] };
      const n = Number(url.pathname.split('/').at(-1)) - start;
      return parts[n] ? { cis: parts[n] } : [404, 'no such chunk'];
    });
    const { items } = await readAll('ucmdb', { url: u.url, username: 'u', password: 'p' }, ['node', 'business_application']);
    assert.deepEqual(items.map((x) => x.name), ['n1', 'n2', 'n3', 'n4', 'n5', 'CRM']);
    assert.equal(items[4].type, 'network');
  }
});

test('ServiceDesk Plus, iTop, Jira, Freshservice, Snipe-IT, NetBox, Device42', async () => {
  const sdp = await mock((req, url) => {
    if (req.headers.authtoken !== 'K') return [401, {}];
    const { list_info: l } = JSON.parse(url.searchParams.get('input_data'));
    return { asset_assets: [{ id: String(l.start_index), name: `ws${l.start_index}`, product: { name: 'Latitude', manufacturer: 'Dell' }, product_type: { name: 'Workstation' }, state: { name: 'In Store' === '' ? '' : 'In Use' }, user: { name: 'Ali' } }], list_info: { has_more_rows: false } };
  });
  const a = await readAll('sdp', { url: sdp.url, token: 'K', edition: 'onprem' }, ['assets']);
  assert.deepEqual([a.items[0].name, a.items[0].type, a.items[0].vendor, a.items[0].owner], ['ws1', 'hardware', 'Dell', 'Ali']);

  const itop = await mock((req, url, body) => {
    const p = new URLSearchParams(body);
    if (p.get('auth_pwd') !== 'p') return { code: 1, message: 'Error: Invalid login' };
    const op = JSON.parse(p.get('json_data'));
    if (op.page !== '1') return { code: 0, objects: null };
    return { code: 0, objects: op.class === 'Server' ? { 'Server::3': { key: '3', fields: { name: 'web1', status: 'production', osfamily_name: 'Debian', osversion_name: '12', description: '<p>Main</p>' } } } : { 'ApplicationSolution::8': { key: '8', fields: { name: 'Shop', functionalcis_list: [{ functionalci_id: '3' }] } } } };
  });
  const i = await readAll('itop', { url: itop.url, username: 'u', password: 'p' }, ['Server', 'ApplicationSolution']);
  assert.deepEqual([i.items[0].platform, i.items[0].description, i.relations], ['Debian 12', 'Main', [['8', '3']]]);
  await assert.rejects(readAll('itop', { url: itop.url, username: 'u', password: 'no' }, ['Server']), /Invalid login/);

  const jira = await mock((req, url, body) => {
    if (url.pathname.endsWith('/assets/workspace')) return { values: [{ workspaceId: 'W' }] };
    if (url.pathname.endsWith('/attributes')) return [{ id: '1', name: 'Operating System' }, { id: '2', name: 'Depends on' }, { id: '3', name: 'Owner' }];
    assert.equal(JSON.parse(body).qlQuery, 'objectType = Server');
    return { values: [{ id: '10', label: 'app', objectType: { id: '5', name: 'Application' }, attributes: [{ objectTypeAttributeId: '2', objectAttributeValues: [{ referencedObject: { id: '11' } }] }, { objectTypeAttributeId: '3', objectAttributeValues: [{ displayValue: 'Bob' }] }] }, { id: '11', label: 'host', objectType: { id: '5', name: 'Server' }, attributes: [{ objectTypeAttributeId: '1', objectAttributeValues: [{ value: 'Windows Server 2022' }] }] }], isLast: true };
  });
  const j = await readAll('jira', { url: jira.url, username: 'a@b.c', token: 't', filter: 'objectType = Server' }, ['objects'], { api: jira.url });
  assert.deepEqual([j.items[0].owner, j.items[0].relies, j.items[1].platform, j.items[1].type], ['Bob', ['11'], 'Windows Server 2022', 'hardware']);

  const fresh = await mock((req, url) => (url.pathname.endsWith('asset_types') ? { asset_types: [{ id: 4000012345, name: 'Server' }] } : { assets: [{ id: 1, display_id: 9, name: 'f1', asset_type_id: 4000012345, type_fields: { os_4000012345: 'Windows 11', serial_number_4000012345: 'Z' } }] }));
  const f = await readAll('freshservice', { url: fresh.url, token: 'k' }, ['assets']);
  assert.deepEqual([f.items[0].platform, f.items[0].data['Serial number'], f.items[0].kind], ['Windows 11', 'Z', 'Server']);

  const snipe = await mock((req, url) => (req.headers.authorization === 'Bearer k' ? { total: 201, rows: +url.searchParams.get('offset') ? [{ id: 201, name: '', asset_tag: 'T201', model: { name: 'iPad' } }] : Array.from({ length: 200 }, (_, n) => ({ id: n + 1, name: `x${n}`, category: { name: 'Laptops' } })) } : { status: 'error', messages: 'Unauthorized' }));
  const s = await readAll('snipeit', { url: snipe.url, token: 'k' }, ['hardware']);
  assert.deepEqual([s.items.length, s.items[200].name], [201, 'iPad T201']);
  await assert.rejects(readAll('snipeit', { url: snipe.url, token: 'no' }, ['hardware']), /Unauthorized/);

  const nb = await mock((req, url) => ({ next: null, results: url.pathname.startsWith('/api/dcim') ? [{ id: 1, name: 'sw1', role: { name: 'Core switch' }, device_type: { model: 'C9300', manufacturer: { name: 'Cisco' } }, status: { value: 'active' }, tags: [{ name: 'core' }] }] : [{ id: 1, name: 'vm1', platform: { name: 'Ubuntu 22.04' }, device: { id: 1 } }] }));
  const n = await readAll('netbox', { url: nb.url, token: 'k', filter: 'site=paris' }, ['dcim/devices', 'virtualization/virtual-machines']);
  assert.deepEqual([n.items[0].type, n.items[0].vendor, n.items[0].tags, n.items[1].relies], ['network', 'Cisco', 'core', ['dcim/devices:1']]);
  assert.equal(nb.calls[0].query.site, 'paris');

  const d42 = await mock(() => ({ total_count: 1, Devices: [{ device_id: 5, name: 'd5', os: 'CentOS', osver: '7', in_service: false, ip_addresses: [{ ip: '10.1.1.1' }] }] }));
  const d = await readAll('device42', { url: d42.url, username: 'u', password: 'p' }, ['devices']);
  assert.deepEqual([d.items[0].status, d.items[0].data['IP address']], ['retired', '10.1.1.1']);
});

test('any JSON list: found by itself or by its path, usual names recognized, others mapped', async () => {
  const r = await mock((req, url) => (url.pathname === '/html' ? [200, '<html>login</html>'] : url.pathname === '/moved' ? [302, '', { location: 'http://elsewhere/' }] : { meta: { total: 2 }, data: { items: [{ uuid: 'a', hostname: 'h1', os: { name: 'Debian 12' }, contact: { mail: 'x@y.z' }, needs: 'h2' }, { uuid: 'b', hostname: 'h2', category: 'Firewall' }] } }));
  const { items } = await readAll('rest', { url: `${r.url}/api`, auth: 'bearer', password: 't', paging: 'page', mapping: 'owner = contact.mail\nrelies_on = needs' }, ['items']);
  assert.equal(items.length, 2, 'a platform that ignores the page number does not loop');
  assert.deepEqual([items[0].key, items[0].platform, items[0].owner, items[0].relies, items[1].type], ['a', 'Debian 12', 'x@y.z', ['h2'], 'network']);
  await assert.rejects(readAll('rest', { url: `${r.url}/html` }, ['items']), /sign-in page/);
  await assert.rejects(readAll('rest', { url: `${r.url}/moved` }, ['items']), /redirects/);
  await assert.rejects(readAll('rest', { url: 'http://127.0.0.1:1/' }, ['items']), /refused the connection/);
  assert.equal(guessType('Business Service'), 'process');
  assert.equal(text([{ name: 'a' }, { value: 'b' }]), 'a, b');
});

test('the catalogs are complete, and a stored secret never follows a change of address', () => {
  for (const c of [...CONNECTORS, ...LOG_TARGETS]) {
    assert.equal(new Set(c.fields.map((f) => f.id)).size, c.fields.length, c.id);
    for (const f of c.fields) if (f.type === 'select') assert.ok(f.options.some(([id]) => id === f.value), `${c.id}.${f.id}`);
    for (const f of c.fields) if (f.type === 'password') assert.ok(f.secret, `${c.id}.${f.id} is treated as a secret`);
  }
  assert.ok(fieldApplies({ when: { auth: ['basic'] } }, { auth: 'basic' }));
  const def = connectorById.get('servicenow');
  const saved = { url: 'https://a.corp', username: 'u', password: 'secret' };
  assert.equal(cleanConnection(def, { ...saved, password: MASK }, saved).password, 'secret');
  assert.throws(() => cleanConnection(def, { ...saved, url: 'https://evil.example', password: MASK }, saved), /address changed/);
  assert.throws(() => cleanConnection(def, { ...saved, url: 'https://evil.example', password: undefined }, saved), /address changed/);
  assert.throws(() => cleanConnection(def, { ...saved, url: 'file:///etc/passwd' }), /not a web address/);
  const sys = LOG_TARGETS.find((x) => x.id === 'wazuh');
  assert.throws(() => cleanConnection(sys, { host: 'http://x', port: 514 }), /without http/);
  assert.throws(() => cleanConnection(sys, { host: 'x', port: 99999 }), /65535/);
});

// ---------- formats ----------
const sample = { id: 42, at: '2026-12-17T10:00:00.000Z', user_id: 'u1', actor: 'Jane | Doe', ip: '10.0.0.9', register_id: 'r', register_name: 'IT = risks', entity: 'auth', entity_id: 'jane', action: 'login-failed', summary: 'bad\npassword', category: 'authentication', severity: 'warning', outcome: 'failure', changes: [{ field: 'owner', from: 'A', to: 'B' }], hash: 'h' };
test('events keep their meaning and cannot forge fields in CEF, LEEF, syslog and ECS', () => {
  const cef = formatCef(sample);
  assert.match(cef, /^CEF:0\|CYPHER-Risk\|CYPHER-Risk\|[^|]*\|auth:login-failed\|Sign-in: Sign-in failed\|6\|/);
  assert.match(cef, / cs1=IT \\= risks /);
  assert.match(cef, / src=10\.0\.0\.9 /);
  assert.ok(!/[\r\n]/.test(cef));
  const leef = formatLeef({ ...sample, summary: 'a\tusrName=root' });
  assert.equal(leef.split('\t').filter((x) => x.startsWith('usrName=')).length, 1, 'a tab cannot add a field');
  assert.match(syslogLine(sample, { header: 'rfc5424', format: 'json' }), /^<108>1 2026-12-17T10:00:00\.000Z \S+ cypher-risk - login-failed - \{/);
  assert.match(syslogLine(sample, { format: 'text' }), /^<108>Dec 17 \d\d:\d\d:\d\d \S+ cypher-risk: /);
  const ecs = eventEcs(sample);
  assert.deepEqual([ecs.event.outcome, ecs.event.category, ecs.source.ip], ['failure', ['authentication'], '10.0.0.9']);
  assert.equal((WAZUH_RULES.match(/<rule /g) ?? []).length, (WAZUH_RULES.match(/<\/rule>/g) ?? []).length);
  for (const a of Object.keys(EVENT_ACTIONS)) assert.ok(classify('risk', a).category);
});

test('what changed is listed field by field', () => {
  const c = changesBetween({ title: 'A', owner: 'x', inherent: { l: 1 }, inherent_result: { band: { label: 'Low' } }, treatment: { option: 'accept' } }, { title: 'B', owner: 'x', inherent: { l: 3 }, inherent_result: { band: { label: 'High' } }, treatment: { option: 'reduce' } });
  assert.deepEqual(c.map((x) => [x.field, x.from, x.to]), [['title', 'A', 'B'], ['inherent_level', 'Low', 'High'], ['inherent.l', '1', '3'], ['treatment.option', 'accept', 'reduce']]);
});

// ---------- the whole, through a running CYPHER-Risk ----------
let base;
let child;
let dataDir;
let cookie = '';
let port;
const password = crypto.randomBytes(12).toString('base64url') + 'aA1!';
async function api(method, url, body, { as = cookie } = {}) {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', 'x-cypher-risk-lang': 'en', cookie: as }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let data = t;
  try {
    data = JSON.parse(t);
  } catch {
    /* a file */
  }
  return { status: r.status, data, cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
const until = async (fn, what, ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 60));
  }
};
async function start() {
  child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: ROOT, env: { ...process.env, CYPHER_RISK_PORT: port, CYPHER_RISK_HOST: '127.0.0.1', CYPHER_RISK_DATA: dataDir, CYPHER_RISK_LOG: '', CYPHER_RISK_PUBLIC_URL: '' }, stdio: 'ignore' });
  await until(() => fetch(`${base}/api/health`).then((r) => r.ok, () => false), 'start');
}
const stop = () => new Promise((r) => (child.once('exit', r), child.kill()));

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-int-'));
  port = await freePort();
  base = `http://127.0.0.1:${port}`;
  await start();
  const r = await api('POST', '/api/auth/setup', { username: 'admin', displayName: 'Admin', password });
  cookie = r.cookie;
});
after(async () => {
  await stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const inventory = { items: [], down: false };
let reg;
let source;
const lastRun = async () => (await api('GET', `/api/admin/asset-sources/${source.id}/runs`)).data[0];
async function sync() {
  const before = (await lastRun())?.id ?? 0;
  const r = await api('POST', `/api/asset-sources/${source.id}/sync`);
  assert.equal(r.status, 200);
  return until(async () => {
    const x = await lastRun();
    return x?.id > before && x.finished_at ? x : null;
  }, 'synchronization');
}
const assets = async () => (await api('GET', `/api/asset-registers/${reg.id}`)).data.assets;

test('a platform fills a register, and later changes respect what people entered', async () => {
  const m = await mock(() => (inventory.down ? [500, { message: 'maintenance' }] : inventory.items));
  inventory.items = [
    { id: 1, name: 'web01', type: 'Server', os: 'Ubuntu 22.04', location: 'Paris', serial: 'SN1', owner: 'admin' },
    { id: 2, name: 'Shop', type: 'Application', location: 'Paris', needs: 'web01' },
    { id: 3, name: 'fw01', type: 'Firewall' },
  ];
  reg = (await api('POST', '/api/asset-registers', { name: 'Inventory' })).data;
  // One asset is already there, with a value.
  await api('POST', `/api/asset-registers/${reg.id}/assets`, { name: 'SHOP', type: 'application', valuation: { availability: 4 } });
  const input = { kind: 'rest', register_id: reg.id, name: 'CMDB', config: { url: `${m.url}/list`, auth: 'bearer', password: 'top-secret', mapping: 'relies_on = needs' }, every: 24 };
  const p = (await api('POST', '/api/admin/asset-sources/preview', input)).data;
  assert.equal(p.ok, true);
  assert.deepEqual(p.sample.map((x) => x.state), ['new', 'match', 'new']);
  assert.equal((await assets()).length, 1, 'a preview saves nothing');
  const r = await api('POST', '/api/admin/asset-sources', input);
  assert.equal(r.status, 200);
  source = r.data;
  assert.equal(source.config.password, MASK);
  const first = await until(async () => ((await lastRun())?.finished_at ? lastRun() : null), 'first synchronization');
  assert.deepEqual([first.ok, first.counts.added, first.counts.updated, first.counts.unchanged], [true, 2, 1, 0]);
  let list = await assets();
  assert.equal(list.length, 3);
  const by = (n) => list.find((a) => a.name.toLowerCase() === n);
  assert.equal(by('web01').tech.platform?.startsWith('ubuntu'), true);
  assert.equal(by('web01').owner, 'Admin', 'the owner is recognized among the accounts');
  assert.equal(Object.values(by('web01').data)[0], 'SN1');
  assert.deepEqual(by('shop').valuation, { availability: 4 }, 'the value entered here stays');
  assert.deepEqual(by('shop').supported_by, [by('web01').id]);
  assert.equal(by('web01').effective_criticality, 4, 'and flows to the server it relies on');
  assert.equal(by('web01').source_data, undefined);

  // Nothing new: nothing is touched.
  const same = await sync();
  assert.deepEqual([same.counts.unchanged, same.counts.updated], [3, 0]);

  // A person changes the location of one; the platform changes both, renames one, drops a dependency.
  await api('PUT', `/api/assets/${by('web01').id}`, { location: 'Room 12' });
  inventory.items[0] = { ...inventory.items[0], name: 'web01-new', location: 'Lyon' };
  inventory.items[1] = { ...inventory.items[1], location: 'Lyon', needs: '' };
  const second = await sync();
  assert.equal(second.counts.updated, 2);
  list = await assets();
  assert.equal(by('web01-new').location, 'Room 12', 'what a person wrote is kept');
  assert.equal(by('shop').location, 'Lyon');
  assert.deepEqual(by('shop').supported_by, []);
  const ev = (await api('GET', `/api/admin/events?entity=asset&action=update&q=Lyon`)).data;
  assert.equal(ev.total, 1, 'the change is in the event log');

  // One disappears, then the platform fails, then everything disappears.
  const fw = inventory.items.pop();
  assert.equal((await sync()).counts.missing, 1);
  list = await assets();
  assert.equal(by('fw01').source_missing, 1);
  assert.equal(by('fw01').status, 'active');
  inventory.down = true;
  const failed = await sync();
  assert.equal(failed.ok, false);
  assert.match(failed.error, /error 500\. maintenance/);
  inventory.down = false;
  const keep = inventory.items;
  inventory.items = [];
  const empty = await sync();
  assert.equal(empty.ok, true);
  assert.equal(empty.counts.suspicious, 2, 'an empty answer does not mark everything as gone');
  inventory.items = [...keep, fw];
  await sync();
  list = await assets();
  assert.equal(by('fw01').source_missing, 0, 'back on the platform');
});

test('secrets never come back, other people cannot reach the settings, removal keeps the assets', async () => {
  const all = JSON.stringify([(await api('GET', '/api/admin/asset-sources')).data, (await api('GET', `/api/asset-registers/${reg.id}/sources`)).data, (await api('GET', '/api/admin/events?limit=500')).data, (await api('GET', '/api/backup')).data]);
  assert.ok(!all.includes('top-secret'));
  const moved = await api('PUT', `/api/admin/asset-sources/${source.id}`, { config: { ...source.config, url: 'http://127.0.0.1:9/x' } });
  assert.equal(moved.status, 400);
  await api('POST', '/api/admin/users', { username: 'reader', displayName: 'Reader', password, mustChangePassword: false });
  const reader = (await api('POST', '/api/auth/login', { username: 'reader', password }, { as: '' })).cookie;
  for (const u of ['/api/admin/asset-sources', '/api/admin/events', '/api/admin/log-targets', '/api/admin/events/export']) assert.equal((await api('GET', u, null, { as: reader })).status, 403, u);
  assert.equal((await api('POST', `/api/asset-sources/${source.id}/sync`, null, { as: reader })).status, 404);
  assert.deepEqual((await api('GET', '/api/search?q=web01', null, { as: reader })).data.assets, [], 'search shows only what is shared');
  assert.equal((await api('GET', '/api/search?q=web01')).data.assets.length, 1);
  await api('DELETE', `/api/admin/asset-sources/${source.id}`);
  const list = await assets();
  assert.equal(list.length, 3);
  assert.ok(list.every((a) => !a.source_id));
});

test('backup and restore: connections come back paused, without secrets, still tied to their assets', async () => {
  const m = await mock(() => [{ id: 'a', name: 'nas01', type: 'Server', location: 'Paris' }]);
  const r1 = (await api('POST', '/api/asset-registers', { name: 'Backed up' })).data;
  const input = { kind: 'rest', register_id: r1.id, name: 'Backup CMDB', config: { url: `${m.url}/list`, auth: 'bearer', password: 'backup-secret' }, every: 6 };
  const s = (await api('POST', '/api/admin/asset-sources', input)).data;
  const list = async () => (await api('GET', `/api/asset-registers/${r1.id}`)).data.assets;
  await until(async () => (await list()).length === 1 && (await api('GET', '/api/admin/asset-sources')).data.find((x) => x.id === s.id).last?.finished_at, 'sync');
  const target = (await api('POST', '/api/admin/log-targets', { kind: 'webhook', name: 'SOC', config: { url: m.url, token: 'hook-secret', minSeverity: 'warning' } })).data;
  const file = (await api('GET', '/api/backup')).data;
  assert.ok(!/backup-secret|hook-secret/.test(JSON.stringify(file)));
  const outbound = (await api('GET', '/api/system')).data.outbound.map((o) => o.url);
  assert.ok(outbound.includes(`${m.url}/list`) && outbound.includes(m.url));

  // Over what is here: the connection keeps its password and goes on.
  assert.equal((await api('POST', '/api/restore', file)).status, 200);
  let src = (await api('GET', '/api/admin/asset-sources')).data.find((x) => x.id === s.id);
  assert.deepEqual([src.enabled, src.config.password, src.assets], [true, MASK, 1]);
  await api('POST', `/api/asset-sources/${s.id}/sync`);
  const run = await until(async () => {
    const x = (await api('GET', '/api/admin/asset-sources')).data.find((y) => y.id === s.id).last;
    return x?.finished_at ? x : null;
  }, 'sync after restore');
  assert.deepEqual([run.ok, run.counts.unchanged, run.counts.added], [true, 1, 0], 'the asset is recognized');

  // On a computer without them: back, paused, to be completed.
  await api('DELETE', `/api/asset-registers/${r1.id}`);
  await api('DELETE', `/api/admin/log-targets/${target.id}`);
  const back = (await api('POST', '/api/restore', file)).data;
  assert.deepEqual(back.settings.map((x) => [x.kind, x.name]).sort(), [['log-target', 'SOC'], ['source', 'Backup CMDB']]);
  src = (await api('GET', '/api/admin/asset-sources')).data.find((x) => x.id === s.id);
  assert.deepEqual([src.enabled, src.config.password, src.config.url, src.every, src.assets], [false, '', `${m.url}/list`, 6, 1]);
  const hook = (await api('GET', '/api/admin/log-targets')).data.find((x) => x.id === target.id);
  assert.deepEqual([hook.enabled, hook.config.token, hook.config.minSeverity], [false, '', 'warning']);
  assert.equal((await api('PUT', `/api/admin/asset-sources/${s.id}`, { config: { ...src.config, password: 'again' }, enabled: true })).status, 200);
  await api('DELETE', `/api/admin/log-targets/${target.id}`);
  await api('DELETE', `/api/asset-registers/${r1.id}`);
});

test('the event log shows any change made behind its back', async () => {
  const ok = (await api('POST', '/api/admin/events/verify')).data;
  assert.equal(ok.ok, true);
  assert.ok(ok.checked > 10);
  const page = (await api('GET', '/api/admin/events?category=authentication&limit=5')).data;
  assert.ok(page.items.length && page.items.every((e) => e.category === 'authentication' && e.ip === '127.0.0.1'));
  assert.ok(page.buckets.reduce((n, b) => n + b.n, 0) === page.total);
  const csv = await api('GET', '/api/admin/events/export?format=csv');
  assert.match(csv.data, /Fingerprint/);
  const db = new DatabaseSync(path.join(dataDir, fs.readdirSync(dataDir).find((f) => /\.(db|sqlite)$/.test(f))));
  db.exec('PRAGMA busy_timeout = 3000');
  const row = db.prepare('SELECT id, summary FROM audit ORDER BY id LIMIT 1 OFFSET 5').get();
  db.prepare('UPDATE audit SET summary = ? WHERE id = ?').run('forged', row.id);
  assert.deepEqual((({ ok: o, broken, reason }) => [o, broken, reason])((await api('POST', '/api/admin/events/verify')).data), [false, row.id, 'changed']);
  db.prepare('UPDATE audit SET summary = ? WHERE id = ?').run(row.summary, row.id);
  // A row removed from the middle, and one added without its fingerprint.
  const gone = db.prepare('SELECT * FROM audit WHERE id = ?').get(row.id);
  db.prepare('DELETE FROM audit WHERE id = ?').run(row.id);
  assert.equal((await api('POST', '/api/admin/events/verify')).data.ok, false);
  db.prepare(`INSERT INTO audit (${Object.keys(gone).join(',')}) VALUES (${Object.keys(gone).map(() => '?').join(',')})`).run(...Object.values(gone));
  assert.equal((await api('POST', '/api/admin/events/verify')).data.ok, true);
  db.close();
});

test('events reach syslog, Splunk, Elasticsearch, a webhook and a file; an outage loses nothing', async () => {
  const udp = dgram.createSocket('udp4');
  const datagrams = [];
  udp.on('message', (m) => datagrams.push(m.toString()));
  await new Promise((r) => udp.bind(0, '127.0.0.1', r));
  closers.push(() => new Promise((r) => udp.close(r)));
  let tcpText = '';
  const tcp = net.createServer((s) => s.on('data', (d) => (tcpText += d)).on('error', () => {}));
  await new Promise((r) => tcp.listen(0, '127.0.0.1', r));
  closers.push(() => new Promise((r) => tcp.close(r)));
  let down = true;
  const splunk = await mock((req) => (down ? [503, ''] : req.headers.authorization === 'Splunk tok' ? { text: 'Success', code: 0 } : [403, { text: 'Invalid token', code: 4 }]));
  const stored = new Map();
  const elastic = await mock((req, url, body) => {
    const lines = body.trim().split('\n').map((l) => JSON.parse(l));
    const items = [];
    for (let i = 0; i < lines.length; i += 2) {
      const id = lines[i].create._id;
      items.push({ create: { status: stored.has(id) ? 409 : 201 } });
      stored.set(id, lines[i + 1]);
    }
    return { errors: items.some((x) => x.create.status === 409), items };
  });
  const hook = await mock(() => ({}));

  const bad = (await api('POST', '/api/admin/log-targets/test', { kind: 'splunk', config: { url: splunk.url, token: 'nope' } })).data;
  assert.equal(bad.ok, false);
  const add = async (kind, config, extra = {}) => {
    const r = await api('POST', '/api/admin/log-targets', { kind, config, ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data;
  };
  const u = await add('syslog', { host: '127.0.0.1', port: udp.address().port, protocol: 'udp', format: 'cef' });
  await add('wazuh', { host: '127.0.0.1', port: tcp.address().port, protocol: 'tcp', format: 'json' });
  const s = await add('splunk', { url: splunk.url, token: 'tok' });
  await add('elastic', { url: elastic.url, auth: 'apikey', token: 'k', index: 'logs-cypher_risk-default' }, { history: true });
  await add('webhook', { url: hook.url, token: 'sign', minSeverity: 'notice', categories: ['access'] });
  const f = await add('file', {});
  assert.equal(s.config.token, MASK);
  await api('POST', '/api/admin/groups', { name: 'Security team' });
  const has = (t) => t.includes('Security team');
  await until(() => datagrams.some(has), 'UDP');
  assert.ok(datagrams.find(has).includes('CEF:0|CYPHER-Risk|'));
  await until(() => has(tcpText), 'TCP');
  assert.equal(JSON.parse(tcpText.split('\n').find(has).replace(/^.*? cypher-risk: /, '')).action, 'create');
  await until(() => [...stored.values()].some((x) => has(x.message)), 'Elasticsearch');
  const total = (await api('GET', '/api/admin/events?limit=1')).data.total;
  await until(() => stored.size >= total, 'the history is sent too');
  const call = await until(() => hook.calls.find((c) => has(c.body)), 'webhook');
  assert.equal(call.headers['x-cypher-risk-signature'], `sha256=${crypto.createHmac('sha256', 'sign').update(call.body).digest('hex')}`);
  assert.ok(hook.calls.every((c) => JSON.parse(c.body).events.every((e) => e.category === 'access' && e.severity !== 'info')), 'only what was chosen');
  await until(() => fs.existsSync(f.file) && has(fs.readFileSync(f.file, 'utf8')), 'file');

  // Splunk has been down all along: its events wait, survive a restart, and arrive once it is back.
  const state = (await until(async () => {
    const x = (await api('GET', '/api/admin/log-targets')).data.find((y) => y.id === s.id);
    return x.last_error ? x : null;
  }, 'error shown'));
  assert.ok(state.waiting > 0);
  await stop();
  down = false;
  await start();
  const got = await until(() => splunk.calls.find((c) => c.headers.authorization === 'Splunk tok' && has(c.body)) && splunk.calls.at(-1), 'Splunk after the outage');
  const ev = JSON.parse(got.body.split('\n')[0]);
  assert.deepEqual([ev.sourcetype, ev.event.product], ['cypher_risk:event', 'CYPHER-Risk']);
  await until(async () => (await api('GET', '/api/admin/log-targets')).data.find((y) => y.id === s.id).waiting === 0, 'nothing waits');
  assert.equal(new Set(datagrams.map((d) => d.match(/externalId=(\d+)/)[1])).size, datagrams.length, 'no event is sent twice');
  assert.equal((await api('DELETE', `/api/admin/log-targets/${u.id}`)).status, 200);
  const deleted = await until(() => [...stored.values()].find((x) => x.event.action === 'log-target-delete'), 'the removal itself is logged');
  assert.equal(deleted.user.name, 'Admin');
});

test('old events are deleted as asked, and the rest still verifies', async () => {
  const db = new DatabaseSync(path.join(dataDir, fs.readdirSync(dataDir).find((f) => /\.(db|sqlite)$/.test(f))));
  db.close();
  assert.equal((await api('PUT', '/api/admin/events/settings', { keepDays: 5 })).status, 400);
  assert.equal((await api('PUT', '/api/admin/events/settings', { keepDays: 90 })).data.keepDays, 90);
  const { Store, openDatabase } = await import('../src/server/db.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-log-'));
  const store = new Store(openDatabase(dir));
  for (let i = 0; i < 10; i++) store.audit({ entity: 'risk', entityId: String(i), action: 'create', summary: `r${i}` });
  const tomorrow = new Date(Date.now() + 1000).toISOString();
  assert.equal(store.purgeEvents(tomorrow, 4), 4, 'an event not sent yet is kept');
  assert.equal(store.verifyEvents().ok, true);
  assert.equal(store.verifyEvents().checked, 6);
  store.db.prepare('DELETE FROM audit WHERE id = 5').run();
  assert.equal(store.verifyEvents().ok, false, 'the first one left is tied to the last one deleted');
  store.db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
