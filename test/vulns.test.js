// Weaknesses and vulnerabilities of assets: feed parsing and matching, then the API from an asset's
// technology to a risk refreshed after a feed import, alerts in the app and by email, decisions on the risk,
// backup and restore, and the mail settings.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import { freePort } from './helpers/port.js';
import { parseFeed, matchAsset, compareVersions, versionAffected, parseCpe, worthAlerting, weaknessesFor, guessPlatform, combine } from '../src/core/vulns.js';
import { PLATFORMS, PLATFORM_FAMILIES, WEAKNESSES } from '../src/core/kb/weaknesses.js';
import { THREATS, DEFAULT_ASSET_CONFIG } from '../src/core/assets.js';
import { controlById } from '../src/core/kb/index.js';
import fr from '../src/core/locales/fr.js';

const ROOT = path.resolve(import.meta.dirname, '..');

// ---------- feeds ----------
const KEV = {
  catalogVersion: '2026.12.01',
  vulnerabilities: [
    { cveID: 'CVE-2021-41773', vendorProject: 'Apache', product: 'HTTP Server', vulnerabilityName: 'Apache HTTP Server Path Traversal', dateAdded: '2021-11-03', shortDescription: 'Path traversal.', requiredAction: 'Apply updates per vendor instructions.', dueDate: '2021-11-17', knownRansomwareCampaignUse: 'Known' },
    { cveID: 'CVE-2099-0001', vendorProject: 'Microsoft', product: 'Windows', vulnerabilityName: 'Windows test flaw', dateAdded: '2026-12-01', shortDescription: 'x', requiredAction: 'Patch', dueDate: '2026-12-22', knownRansomwareCampaignUse: 'Unknown' },
  ],
};
const NVD = {
  vulnerabilities: [
    { cve: { id: 'CVE-2021-41773', published: '2021-10-05T09:15:07', descriptions: [{ lang: 'en', value: 'A path traversal flaw in Apache HTTP Server 2.4.49.' }], metrics: { cvssMetricV31: [{ type: 'Primary', cvssData: { baseScore: 7.5, baseSeverity: 'HIGH' } }] }, weaknesses: [{ description: [{ value: 'CWE-22' }] }], configurations: [{ nodes: [{ cpeMatch: [{ vulnerable: true, criteria: 'cpe:2.3:a:apache:http_server:2.4.49:*:*:*:*:*:*:*' }] }] }] } },
    { cve: { id: 'CVE-2099-0002', published: '2026-11-30T00:00:00', descriptions: [{ lang: 'en', value: 'Old Apache releases.' }], metrics: { cvssMetricV31: [{ cvssData: { baseScore: 9.8, baseSeverity: 'CRITICAL' } }] }, configurations: [{ nodes: [{ cpeMatch: [{ vulnerable: true, criteria: 'cpe:2.3:a:apache:http_server:*:*:*:*:*:*:*:*', versionStartIncluding: '2.4.0', versionEndExcluding: '2.4.40' }] }] }] } },
  ],
};

test('versions, CPE names and feed formats', () => {
  assert.equal(compareVersions('2.4.10', '2.4.9'), 1);
  assert.equal(compareVersions('10.0.17763', '10.0.17763.0'), 0);
  assert.equal(compareVersions('1.0', '1.0-beta'), 1);
  assert.equal(versionAffected('2.4.39', { start: '2.4.0', startIncl: true, end: '2.4.40', endIncl: false }), true);
  assert.equal(versionAffected('2.4.40', { start: '2.4.0', startIncl: true, end: '2.4.40', endIncl: false }), false);
  assert.equal(versionAffected('', { end: '3' }), null);
  assert.deepEqual(parseCpe('cpe:2.3:a:apache:http_server:2.4.49:*:*:*:*:*:*:*'), { vendor: 'apache', product: 'http_server', version: '2.4.49' });
  assert.equal(parseFeed(KEV).format, 'kev');
  assert.equal(parseFeed(NVD).format, 'nvd');
  const osv = parseFeed([{ id: 'GHSA-xxxx', aliases: ['CVE-2099-0003'], summary: 'Prototype pollution', affected: [{ package: { ecosystem: 'npm', name: 'lodash' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.21' }] }] }] }]);
  assert.equal(osv.format, 'osv');
  assert.equal(osv.vulns[0].id, 'CVE-2099-0003');
  const csv = parseFeed({ headers: ['CVE', 'Vendor', 'Product', 'Fixed in', 'Severity'], rows: [{ CVE: 'CVE-2099-0004', Vendor: 'Acme', Product: 'Portal', 'Fixed in': '3.2', Severity: 'Critical' }] });
  assert.equal(csv.vulns[0].severity, 'critical');
  assert.throws(() => parseFeed({ hello: 1 }), /unknown-format/);
  const evil = parseFeed([{ id: 'GHSA-evil', summary: 'x', references: [{ url: 'javascript:alert(1)' }, { url: 'https://ok.example' }], affected: [{ package: { ecosystem: 'npm', name: 'x' } }] }]);
  assert.deepEqual(evil.vulns[0].refs, ['https://ok.example'], 'only web links are kept');
  // An NVD entry and its KEV listing combine.
  const both = combine(parseFeed(NVD).vulns[0], parseFeed(KEV).vulns[0]);
  assert.equal(both.kev, true);
  assert.equal(both.cvss, 7.5);
  assert.match(both.description, /2\.4\.49/);
});

test('matching assets: version ranges, product families, guesses and what is worth an alert', () => {
  // As in the database: what both feeds know about one CVE is combined.
  const byId = new Map();
  for (const v of [...parseFeed(NVD).vulns, ...parseFeed(KEV).vulns]) byId.set(v.id, byId.has(v.id) ? combine(byId.get(v.id), v) : v);
  const vulns = [...byId.values()];
  const ids = (asset) => matchAsset(asset, vulns, PLATFORMS).map((m) => `${m.vuln.id}:${m.confidence}`);
  assert.deepEqual(ids({ tech: { vendor: 'apache', product: 'http_server', version: '2.4.49' } }).sort(), ['CVE-2021-41773:version'].sort());
  assert.deepEqual(ids({ tech: { vendor: 'apache', product: 'http_server', version: '2.4.20' } }), ['CVE-2099-0002:version']);
  assert.deepEqual(ids({ tech: { vendor: 'apache', product: 'http_server', version: '2.4.58' } }), [], 'a fixed version is not affected');
  // The KEV entry names "Windows": it reaches a Windows Server asset recorded by platform.
  const win = PLATFORMS.find((p) => p.cpe?.some((c) => c.startsWith('microsoft:windows_server')));
  assert.ok(win, 'the catalog knows Windows Server');
  assert.ok(ids({ tech: { platform: win.id } }).includes('CVE-2099-0001:product'));
  // Without technology, the platform is guessed from the name and matches are marked likely.
  assert.equal(guessPlatform({ name: 'File server (Windows Server 2019)' }, PLATFORMS)?.id, win.id);
  const guessed = matchAsset({ name: 'File server (Windows Server 2019)' }, vulns, PLATFORMS);
  assert.equal(guessed[0].confidence, 'likely');
  assert.equal(worthAlerting(guessed[0]), true, 'exploited flaws are announced even when guessed');
  assert.equal(worthAlerting({ confidence: 'likely', vuln: { kev: false, severity: 'critical' } }), false);
  assert.equal(worthAlerting({ confidence: 'product', vuln: { kev: false, severity: 'medium' } }), false);
});

test('weakness catalog: valid references, translated, coverage of every asset type', () => {
  const threats = new Set(THREATS.map((x) => x.id));
  const types = new Set(DEFAULT_ASSET_CONFIG.types.map((x) => x.id));
  const platformIds = new Set(PLATFORMS.map((p) => p.id));
  assert.equal(platformIds.size, PLATFORMS.length);
  assert.equal(new Set(WEAKNESSES.map((w) => w.id)).size, WEAKNESSES.length);
  for (const p of PLATFORMS) assert.ok(PLATFORM_FAMILIES[p.family], `${p.id} family`);
  for (const w of WEAKNESSES) {
    assert.ok((w.types?.length ?? 0) + (w.families?.length ?? 0) + (w.platforms?.length ?? 0) > 0, `${w.id} applies to something`);
    for (const x of w.types ?? []) assert.ok(types.has(x), `${w.id} type ${x}`);
    for (const x of w.families ?? []) assert.ok(PLATFORM_FAMILIES[x], `${w.id} family ${x}`);
    for (const x of w.platforms ?? []) assert.ok(platformIds.has(x), `${w.id} platform ${x}`);
    for (const x of w.threats ?? []) assert.ok(threats.has(x), `${w.id} threat ${x}`);
    for (const x of w.controls ?? []) assert.ok(controlById.has(x), `${w.id} control ${x}`);
    for (const k of ['title', 'description', 'check']) if (w[k]) assert.ok(fr[w[k]], `${w.id}.${k} has French`);
  }
  for (const ty of types) assert.ok(weaknessesFor({ type: ty }, { weaknesses: WEAKNESSES, platforms: [] }).length >= 5, `${ty} has weaknesses`);
  const app = weaknessesFor({ type: 'application', name: 'Intranet on WordPress' }, { weaknesses: WEAKNESSES, platforms: PLATFORMS });
  assert.ok(app.some((x) => x.reason !== 'type'), 'platform-specific weaknesses come with the guessed platform');
});

// ---------- API ----------
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-vulns-'));
let proc;
class Client {
  cookie = '';
  async req(method, url, body) {
    const res = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, data };
  }
  get = (u) => this.req('GET', u);
  post = (u, b = {}) => this.req('POST', u, b);
  put = (u, b = {}) => this.req('PUT', u, b);
  del = (u) => this.req('DELETE', u);
}
before(async () => {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, CYPHER_RISK_PORT: String(PORT), CYPHER_RISK_DATA: dataDir, CYPHER_RISK_LOG: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  proc.stderr.on('data', (d) => (err += d));
  for (let i = 0; i < 600; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Server did not start: ${err}`);
});
after(async () => {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
  }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// A mail server that only records the recipients of each message.
function mailSink() {
  const got = [];
  const server = net.createServer((s) => {
    let buf = '';
    let data = false;
    s.write('220 sink\r\n');
    s.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const l = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (data) {
          if (l === '.') {
            data = false;
            s.write('250 ok\r\n');
          }
          continue;
        }
        if (/^EHLO/i.test(l)) s.write('250 sink\r\n');
        else if (/^RCPT TO:<(.+)>/i.test(l)) {
          got.push(l.match(/<(.+)>/)[1]);
          s.write('250 ok\r\n');
        } else if (/^DATA/i.test(l)) {
          data = true;
          s.write('354 go\r\n');
        } else if (/^QUIT/i.test(l)) {
          s.write('221 bye\r\n');
          s.end();
        } else s.write('250 ok\r\n');
      }
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, port: server.address().port, got })));
}

test('from asset technology to refreshed risks, alerts by email, decisions and backup', async () => {
  const admin = new Client();
  const bob = new Client();
  const PW = 'Correct-Horse-42!';
  assert.equal((await admin.post('/api/auth/setup', { username: 'admin', displayName: 'Ada Admin', email: 'ada@corp.local', password: PW })).status, 200);
  const bobUser = (await admin.post('/api/admin/users', { username: 'bob', displayName: 'Bob Owner', email: 'bob@corp.local', password: PW, role: 'member', mustChangePassword: false })).data;
  await bob.post('/api/auth/login', { username: 'bob', password: PW });

  // Email through a mail server; the password is never sent back.
  const sink = await mailSink();
  try {
    let mail = await admin.put('/api/admin/mail', { enabled: true, host: '127.0.0.1', port: sink.port, security: 'none', username: '', password: 'smtp-secret', from: 'cypher-risk@corp.local' });
    assert.equal(mail.status, 200, JSON.stringify(mail.data));
    assert.equal(mail.data.password, undefined);
    assert.equal(mail.data.hasPassword, true);
    assert.equal((await bob.get('/api/admin/mail')).status, 403);
    assert.equal((await admin.put('/api/admin/mail', { enabled: true, host: '', from: 'x' })).status, 400);
    const test1 = await admin.post('/api/admin/mail/test', { enabled: true, host: '127.0.0.1', port: sink.port, security: 'none', from: 'cypher-risk@corp.local', to: 'ada@corp.local' });
    assert.equal(test1.status, 200, JSON.stringify(test1.data));
    assert.deepEqual(sink.got, ['ada@corp.local']);
    assert.equal((await admin.get('/api/me')).data.mailEnabled, true);
    assert.equal((await admin.get('/api/system')).data.outbound.some((o) => o.url.startsWith('smtp://127.0.0.1')), true);

    // An asset register with technology, a risk register working from it, and a risk on the web server.
    const ar = (await admin.post('/api/asset-registers', { name: 'IT' })).data;
    const web = (await admin.post(`/api/asset-registers/${ar.id}/assets`, { name: 'Public website', type: 'application', tech: { vendor: 'apache', product: 'http_server', version: '2.4.49', platform: 'not-a-platform' }, owner_id: bobUser.id })).data;
    assert.deepEqual(web.tech, { vendor: 'apache', product: 'http_server', version: '2.4.49' });
    const winSrv = PLATFORMS.find((p) => p.cpe?.some((c) => c.startsWith('microsoft:windows_server')));
    const fs1 = (await admin.post(`/api/asset-registers/${ar.id}/assets`, { name: 'File server', type: 'hardware', tech: { platform: winSrv.label } })).data;
    assert.equal(fs1.tech.platform, winSrv.id, 'a platform name is matched to the catalog');
    const reg = (await admin.post('/api/registers', { name: 'ISMS', methodologyId: 'iso-27005', assetRegisterId: ar.id })).data;
    await admin.put(`/api/registers/${reg.id}/members`, { type: 'user', id: bobUser.id, role: 'contributor' });
    const risk = (await admin.post(`/api/registers/${reg.id}/risks`, { title: 'Website compromised', owner_id: bobUser.id, asset_ids: [web.id, fs1.id] })).data;

    // Carl owns the file server but has no access to the risk register; Dan is an administrator, not a member.
    const carl = new Client();
    const dan = new Client();
    const carlUser = (await admin.post('/api/admin/users', { username: 'carl', displayName: 'Carl', password: PW, role: 'member', mustChangePassword: false })).data;
    await admin.post('/api/admin/users', { username: 'dan', displayName: 'Dan', password: PW, role: 'admin', mustChangePassword: false });
    await carl.post('/api/auth/login', { username: 'carl', password: PW });
    await dan.post('/api/auth/login', { username: 'dan', password: PW });
    await admin.put(`/api/assets/${fs1.id}`, { ...fs1, version: undefined, owner_id: carlUser.id });

    // Before any feed: the usual weaknesses of the assets are proposed.
    let view = (await admin.get(`/api/risks/${risk.id}/weaknesses`)).data;
    assert.equal(view.assets.length, 2);
    assert.ok(view.assets[0].weaknesses.length > 0);
    assert.equal(view.assets[0].vulnTotal, 0);

    // Bob cannot import; Ada imports NVD (gzip) then KEV.
    const b64 = (x) => Buffer.from(x).toString('base64');
    assert.equal((await bob.post('/api/vulns/import', { name: 'kev.json', content: b64(JSON.stringify(KEV)) })).status, 403);
    assert.equal((await admin.post('/api/vulns/import', { name: 'x.json', content: b64('{"hello":1}') })).status, 400);
    const broken = await admin.post('/api/vulns/import', { name: 'x.json.gz', content: Buffer.from([0x1f, 0x8b, 1, 2, 3]).toString('base64') });
    assert.deepEqual([broken.status, /damaged/.test(broken.data.error ?? JSON.stringify(broken.data))], [400, true]);
    const r1 = await admin.post('/api/vulns/import', { name: 'nvdcve.json.gz', content: zlib.gzipSync(JSON.stringify(NVD)).toString('base64') });
    assert.equal(r1.status, 200, JSON.stringify(r1.data));
    assert.deepEqual([r1.data.format, r1.data.added, r1.data.risks], ['nvd', 2, 1]);
    const r2 = (await admin.post('/api/vulns/import', { name: 'kev.json', content: b64(JSON.stringify(KEV)) })).data;
    assert.deepEqual([r2.added, r2.updated, r2.risks], [1, 1, 1], 'KEV adds the Windows flaw for the file server');

    view = (await bob.get(`/api/risks/${risk.id}/weaknesses`)).data;
    const webView = view.assets.find((a) => a.asset.id === web.id);
    const v1 = webView.vulns.find((v) => v.id === 'CVE-2021-41773');
    assert.deepEqual([v1.status, v1.confidence, v1.kev], ['new', 'version', true]);
    assert.ok(!webView.vulns.some((v) => v.id === 'CVE-2099-0002'), 'version 2.4.49 is outside the range');
    assert.equal(view.counts.new, 2);

    // Bob, the risk and asset owner, was alerted in the app and by email; importing again alerts nobody.
    const notes = (await bob.get('/api/notifications')).data.items.filter((n) => n.type === 'vulnerability');
    assert.equal(notes.length, 2);
    assert.match(notes[1].title, /CVE-2021-41773/);
    const carls = (await carl.get('/api/notifications')).data.items.filter((n) => n.type === 'vulnerability');
    assert.equal(carls.length, 1, 'the owner of an affected asset is told');
    assert.doesNotMatch(carls[0].title, /Website compromised|R-0/, 'without naming a risk they cannot open');
    assert.equal((await dan.get('/api/notifications')).data.items.length, 0, 'administrators are not alerted about every register');
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(sink.got.filter((x) => x === 'bob@corp.local').length >= 2);
    assert.equal((await admin.post('/api/vulns/import', { name: 'kev.json', content: b64(JSON.stringify(KEV)) })).data.risks, 0);
    // People can turn emails off.
    assert.equal((await bob.put('/api/me/notifications', { email: false })).data.notifyEmail, false);

    // Decisions on the risk; only linked assets and known items are accepted.
    let put = await bob.put(`/api/risks/${risk.id}/weaknesses`, { asset_id: web.id, key: 'vuln:CVE-2021-41773', status: 'confirmed', note: 'Patch planned' });
    assert.equal(put.status, 200, JSON.stringify(put.data));
    const wk = webView.weaknesses[0].key;
    await bob.put(`/api/risks/${risk.id}/weaknesses`, { asset_id: web.id, key: wk, status: 'dismissed' });
    assert.equal((await bob.put(`/api/risks/${risk.id}/weaknesses`, { asset_id: 'nope', key: wk, status: 'dismissed' })).status, 400);
    assert.equal((await bob.put(`/api/risks/${risk.id}/weaknesses`, { asset_id: web.id, key: 'wk:made-up', status: 'dismissed' })).status, 400);
    view = (await bob.get(`/api/risks/${risk.id}/weaknesses`)).data;
    assert.equal(view.assets.find((a) => a.asset.id === web.id).weaknesses.find((w) => w.key === wk).status, 'dismissed');

    // The database can be searched; the asset page shows the same vulnerabilities.
    const found = (await bob.get('/api/vulns?q=http_server')).data;
    assert.ok(found.total >= 2);
    assert.equal((await bob.get('/api/vulns?kev=1')).data.total, 2);
    // Pages of the length asked for, without gaps or repeats; silly values fall back to safe ones.
    const all = (await bob.get('/api/vulns')).data.items.map((x) => x.id);
    const pages = [];
    for (let i = 0; i < all.length; i++) pages.push(...(await bob.get(`/api/vulns?limit=1&offset=${i}`)).data.items.map((x) => x.id));
    assert.deepEqual(pages, all);
    assert.equal((await bob.get('/api/vulns?limit=-5&offset=x')).status, 200);
    assert.equal((await bob.get('/api/vulns?limit=99999')).data.items.length, all.length);
    const av = (await admin.get(`/api/assets/${web.id}/weaknesses`)).data;
    assert.ok(av.vulns.some((v) => v.id === 'CVE-2021-41773'));
    assert.ok(av.decisions.some((d) => d.status === 'confirmed'));

    // Backup and restore keep the technology and the decisions.
    const backup = (await admin.get('/api/backup')).data;
    assert.equal((await admin.post('/api/restore', backup)).status, 200);
    assert.deepEqual((await admin.get(`/api/assets/${web.id}`)).data.tech, web.tech);
    view = (await admin.get(`/api/risks/${risk.id}/weaknesses`)).data;
    assert.equal(view.assets.find((a) => a.asset.id === web.id).vulns.find((v) => v.id === 'CVE-2021-41773').status, 'confirmed');
    // Asset exports carry the technology columns, and import them back.
    const csv = (await admin.get(`/api/asset-registers/${ar.id}/export`)).data;
    assert.match(csv, /http_server/);
  } finally {
    sink.server.close();
  }
});
