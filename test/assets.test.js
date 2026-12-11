// Asset registers: valuation logic, file parsing, and the API from import to asset-based risk assessment.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { normalizeAssetConfig, criticality, effectiveValuations, suggestImpact, fieldFill, guessMapping, rowsToAssets, parseCsv, parseLevel, suggestedThreats, DEFAULT_ASSET_CONFIG } from '../src/core/assets.js';
import { readXlsx } from '../src/server/xlsx.js';
import { makeT } from '../src/core/i18n.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const method = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'methodologies', `${id}.json`), 'utf8'));
const config = normalizeAssetConfig(DEFAULT_ASSET_CONFIG);

// ---------- core ----------
test('supporting assets inherit the value of what relies on them, through chains and despite cycles', () => {
  const assets = [
    { id: 'data', valuation: { confidentiality: 4, integrity: 2 } },
    { id: 'proc', valuation: { availability: 3 } },
    { id: 'app', valuation: { availability: 1 } },
    { id: 'server', valuation: {} },
    { id: 'alone', valuation: {} },
  ];
  const supports = [
    { asset_id: 'data', supported_by: 'app' },
    { asset_id: 'proc', supported_by: 'app' },
    { asset_id: 'app', supported_by: 'server' },
    { asset_id: 'server', supported_by: 'app' }, // a cycle must not loop forever
  ];
  const eff = effectiveValuations(assets, supports, config);
  assert.deepEqual(eff.get('server').valuation, { confidentiality: 4, integrity: 2, availability: 3 });
  assert.deepEqual(eff.get('app').inheritedFrom.availability, ['proc']);
  assert.deepEqual(eff.get('server').inheritedFrom.confidentiality, ['data'], 'the origin of the value is named');
  assert.equal(criticality(eff.get('server').valuation, config), 4);
  assert.equal(criticality(eff.get('alone').valuation, config), 0);
  assert.equal(criticality({ confidentiality: 99 }, config), 4, 'values are capped to the scale');
});

test('impact is suggested on each methodology from the asset values', () => {
  // ISO 27005 rates impact per criterion: the ends of the asset scale map to the ends of the impact scale.
  const iso = method('iso-27005');
  const impact = iso.components.factors.find((f) => f.role === 'impact');
  const top = Math.max(...impact.scale.levels.map((l) => l.value));
  const bottom = Math.min(...impact.scale.levels.map((l) => l.value));
  const s = suggestImpact(iso, [{ confidentiality: 4, integrity: 1 }], config);
  assert.equal(s[impact.id].confidentiality, top);
  assert.equal(s[impact.id].integrity, bottom);
  // A threat harming only integrity rates only integrity.
  assert.deepEqual(suggestImpact(iso, [{ confidentiality: 4, integrity: 1 }], config, ['integrity']), { [impact.id]: { integrity: bottom } });
  // A single impact factor gets the highest value (lightweight 3×3).
  const light = method('lightweight-3x3');
  const li = light.components.factors.find((f) => f.role === 'impact');
  assert.equal(suggestImpact(light, [{ availability: 4 }], config)[li.id], Math.max(...li.scale.levels.map((l) => l.value)));
  // FAIR impact is a money range: nothing is suggested.
  assert.deepEqual(suggestImpact(method('fair'), [{ confidentiality: 4 }], config), {});
  // Every built-in gets something for a valued asset, except FAIR.
  for (const id of fs.readdirSync(path.join(ROOT, 'methodologies')).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''))) {
    if (id === 'fair') continue;
    assert.ok(Object.keys(suggestImpact(method(id), [{ confidentiality: 3, integrity: 3, availability: 3 }], config)).length, id);
  }
});

test('methodology fields are filled from assets, dependencies and the threat', () => {
  const ebios = method('ebios-rm');
  const all = [
    { id: 'p', name: 'Payments', category: 'primary', type: 'process' },
    { id: 's', name: 'Payment app', category: 'supporting', type: 'application' },
  ];
  const supports = [{ asset_id: 'p', supported_by: 's' }];
  const d = fieldFill(ebios, { assets: [all[1]], all, supports, threat: 'Ransomware' });
  assert.equal(d.business_value, 'Payments', 'the primary asset is found through the dependency');
  assert.equal(d.supporting_assets, 'Payment app');
  assert.equal(d.feared_event, 'Ransomware');
  const iso = fieldFill(method('iso-27005'), { assets: all, threat: 'Theft' });
  assert.equal(iso.asset, 'Payments, Payment app');
  assert.equal(iso.threat, 'Theft');
});

test('suggested threats match asset types', () => {
  const ids = suggestedThreats(['people']).map((x) => x.id);
  assert.ok(ids.includes('social-engineering'));
  assert.ok(!ids.includes('denial-of-service'));
});

test('CSV: delimiters, quotes, BOM, line endings; column guessing and row conversion', () => {
  const csv = '﻿Asset ID;Nom;Type;C;I;D;Propriétaire;Dépend de;Serial\r\nA-1;"Customer data; EU";Information / data;Very high;2;3;Ana;;\r\nA-2;CRM;Logiciel métier;;;;;"A-1";SN-9\r\n;;;;;;;;\r\n;nameless? no;;;;;;;\n';
  const { headers, rows } = parseCsv(csv);
  assert.deepEqual(headers, ['Asset ID', 'Nom', 'Type', 'C', 'I', 'D', 'Propriétaire', 'Dépend de', 'Serial']);
  assert.equal(rows[0].Nom, 'Customer data; EU');
  const map = guessMapping(headers, config);
  assert.deepEqual(map, { 'Asset ID': 'ref', Nom: 'name', Type: 'type', C: 'value:confidentiality', I: 'value:integrity', D: 'value:availability', Propriétaire: 'owner', 'Dépend de': 'supported_by', Serial: 'custom' });
  const out = rowsToAssets(rows, map, config);
  assert.equal(out.assets.length, 3);
  assert.deepEqual(out.assets[0].valuation, { confidentiality: 4, integrity: 2, availability: 3 });
  assert.equal(out.assets[0].type, 'information');
  assert.deepEqual(out.assets[1].supported_by, ['A-1']);
  assert.deepEqual(out.newTypes.map((x) => x.label), ['Logiciel métier']);
  assert.deepEqual(out.newFields, [{ id: 'serial', label: 'Serial' }]);
  assert.equal(out.assets[1].data.serial, 'SN-9');
  // Comma-separated with a French export's headers
  const fr = makeT('fr');
  const m2 = guessMapping(['Référence', 'Nom', fr('Primary or supporting'), fr('Relies on (references or names)')], config, fr);
  assert.deepEqual(Object.values(m2), ['ref', 'name', 'category', 'supported_by']);
  assert.equal(parseLevel('élevé', config), 3);
  assert.equal(parseLevel('7', config), 4);
});

// A small .xlsx written here: shared strings, an inline string, a number, a gap and a deflated entry.
function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const data = zlib.deflateRawSync(raw);
    const nameBuf = Buffer.from(name);
    const crc = zlib.crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const XLSX = zip({
  'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Inventory" sheetId="1" r:id="rId7"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId7" Type="worksheet" Target="worksheets/inv.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><t>Name</t></si><si><t>Type</t></si><si><r><t>Payroll </t></r><r><t>&amp; HR data</t></r></si><si><t>Information</t></si><si><t>Confidentiality</t></si></sst>',
  'xl/worksheets/inv.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="s"><v>4</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c><c r="D2"><v>4</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>HR laptop</t></is></c></row><row r="4"/></sheetData></worksheet>',
});

test('XLSX: first sheet through the relationships, shared and inline strings, gaps', () => {
  assert.deepEqual(readXlsx(XLSX), [
    ['Name', 'Type', '', 'Confidentiality'],
    ['Payroll & HR data', 'Information', '', '4'],
    ['HR laptop'],
  ]);
  assert.throws(() => readXlsx(Buffer.from('not a zip at all, definitely')), /ZIP/);
});

// ---------- API ----------
const PORT = 5400 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'g-risk-assets-'));
let proc;

class Client {
  cookie = '';
  async req(method, url, body) {
    const res = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json', 'x-grisk': '1', cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, data, headers: res.headers };
  }
  get = (u) => this.req('GET', u);
  post = (u, b = {}) => this.req('POST', u, b);
  put = (u, b = {}) => this.req('PUT', u, b);
  del = (u) => this.req('DELETE', u);
}

before(async () => {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, GRISK_PORT: String(PORT), GRISK_DATA: dataDir, GRISK_LOG: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  proc.stderr.on('data', (d) => (err += d));
  for (let i = 0; i < 100; i++) {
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

const admin = new Client();
const bob = new Client();
const PW = 'Correct-Horse-42!';
const b64 = (s) => Buffer.from(s).toString('base64');

test('asset registers: create, import, value, link, assess, report, export, back up and restore', async () => {
  assert.equal((await admin.post('/api/auth/setup', { username: 'admin', displayName: 'Ada Admin', password: PW })).status, 200);
  const bobUser = await admin.post('/api/admin/users', { username: 'bob', displayName: 'Bob Member', password: PW, role: 'member', mustChangePassword: false });
  assert.equal((await bob.post('/api/auth/login', { username: 'bob', password: PW })).status, 200);

  // Members cannot create asset registers; risk managers and admins can.
  assert.equal((await bob.post('/api/asset-registers', { name: 'Nope' })).status, 403);
  const ar = (await admin.post('/api/asset-registers', { name: 'Head office', sample: true })).data;
  assert.equal(ar.kind, 'asset');
  // Asset registers are not risk registers, and the other way round.
  assert.equal((await admin.get('/api/registers')).data.length, 0);
  assert.equal((await admin.get(`/api/registers/${ar.id}`)).status, 404);
  let view = (await admin.get(`/api/asset-registers/${ar.id}`)).data;
  assert.equal(view.assets.length, 8);
  const cloud = view.assets.find((a) => a.type === 'cloud');
  assert.equal(cloud.criticality, 0);
  assert.equal(cloud.effective_criticality, 4, 'cloud hosting inherits from the data and processes through the website');

  // Bob sees nothing until it is shared; then edits only as allowed.
  assert.equal((await bob.get(`/api/asset-registers/${ar.id}`)).status, 404);
  assert.equal((await admin.put(`/api/registers/${ar.id}/members`, { type: 'user', id: bobUser.data.id, role: 'contributor' })).status, 200);
  assert.equal((await bob.get('/api/asset-registers')).data.length, 1);
  const bobs = await bob.post(`/api/asset-registers/${ar.id}/assets`, { name: 'Bob laptop', type: 'hardware', valuation: { confidentiality: 2 } });
  assert.equal(bobs.status, 200);
  assert.equal((await bob.put(`/api/assets/${cloud.id}`, { name: 'x' })).status, 403, 'contributors edit only their own assets');
  assert.equal((await bob.del(`/api/assets/${bobs.data.id}`)).status, 403, 'only editors delete');
  // Version conflicts are detected.
  const v1 = (await admin.get(`/api/assets/${cloud.id}`)).data;
  assert.equal((await admin.put(`/api/assets/${cloud.id}`, { location: 'EU', version: v1.version })).status, 200);
  assert.equal((await admin.put(`/api/assets/${cloud.id}`, { location: 'US', version: v1.version })).status, 409);
  // Duplicate references are refused.
  assert.equal((await admin.post(`/api/asset-registers/${ar.id}/assets`, { name: 'Dup', ref: cloud.ref.toLowerCase() })).status, 400);

  // Import: preview guesses the columns; upsert updates by reference or name and adds the rest.
  const csv = `Ref,Name,Type,Confidentiality,Relies on,Contract end\r\n${cloud.ref},Cloud hosting,Cloud service,3,,2027-03\r\n,Backup service,Cloud service,,${cloud.ref},\r\n,New HR app,Application / software,,"Backup service; Customer database",\r\n,,,,,\r\n`;
  const prev = await admin.post(`/api/asset-registers/${ar.id}/import/preview`, { name: 'inv.csv', content: b64(csv) });
  assert.equal(prev.status, 200, JSON.stringify(prev.data));
  assert.equal(prev.data.total, 3);
  assert.equal(prev.data.mapping['Relies on'], 'supported_by');
  assert.equal(prev.data.mapping['Contract end'], 'custom');
  const imp = await admin.post(`/api/asset-registers/${ar.id}/import`, { name: 'inv.csv', content: b64(csv), mapping: prev.data.mapping, mode: 'upsert' });
  assert.equal(imp.status, 200, JSON.stringify(imp.data));
  assert.deepEqual([imp.data.added, imp.data.updated], [2, 1]);
  assert.deepEqual(imp.data.newFields, ['Contract end']);
  view = (await admin.get(`/api/asset-registers/${ar.id}`)).data;
  const byName = (n) => view.assets.find((a) => a.name === n);
  assert.equal(byName('Cloud hosting').valuation.confidentiality, 3);
  assert.equal(byName('Cloud hosting').location, 'EU', 'values not in the file are kept');
  assert.equal(byName('Cloud hosting').data['contract-end'], '2027-03');
  assert.deepEqual(byName('New HR app').supported_by.sort(), [byName('Backup service').id, byName('Customer database').id].sort());
  // XLSX import and bad files
  const x = await admin.post(`/api/asset-registers/${ar.id}/import/preview`, { name: 'inv.xlsx', content: XLSX.toString('base64') });
  assert.equal(x.status, 200, JSON.stringify(x.data));
  assert.deepEqual(x.data.headers, ['Name', 'Type', 'Column 3', 'Confidentiality']);
  assert.equal((await admin.post(`/api/asset-registers/${ar.id}/import/preview`, { name: 'x.xlsx', content: b64('garbage') })).status, 400);
  assert.equal((await admin.post(`/api/asset-registers/${ar.id}/import`, { name: 'inv.csv', content: b64(csv), mapping: {} })).status, 400, 'a name column is required');

  // A risk register working from the asset register (ISO 27005, created before the link: linked afterwards).
  const rr = (await admin.post('/api/registers', { name: 'ISMS risks', methodologyId: 'iso-27005' })).data;
  assert.equal((await bob.put(`/api/registers/${rr.id}`, { assetRegisterId: ar.id })).status, 404);
  assert.equal((await admin.put(`/api/registers/${rr.id}`, { assetRegisterId: ar.id })).status, 200);
  assert.equal((await admin.put(`/api/registers/${rr.id}`, { assetRegisterId: rr.id })).status, 404, 'only an asset register can be linked');
  const rv = (await admin.get(`/api/registers/${rr.id}`)).data;
  assert.equal(rv.assetRegister.id, ar.id);
  assert.equal(rv.assetRegister.fill.asset, 'asset');

  // Asset-based assessment: one draft per asset and threat, impact pre-filled, duplicates skipped.
  const data = byName('Customer personal data');
  const app = byName('E-commerce website');
  const res = await admin.post(`/api/registers/${rr.id}/assess-assets`, { asset_ids: [data.id, app.id], threats: ['data-leak', 'outage'], custom_threats: ['Regulator audit'], mode: 'pair' });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.created, 5, 'an outage does not fit an information asset; custom threats fit every asset');
  const again = await admin.post(`/api/registers/${rr.id}/assess-assets`, { asset_ids: [data.id], threats: ['data-leak', 'outage'], mode: 'pair', relevant_only: false });
  assert.deepEqual([again.data.created, again.data.skipped], [1, 1], 'every pair when asked; the pair already assessed is skipped');
  const risks = (await admin.get(`/api/registers/${rr.id}`)).data.risks;
  const leak = risks.find((r) => r.asset_ids.includes(data.id) && r.data.threat === 'Data leak or disclosure');
  assert.ok(leak, JSON.stringify(risks.map((r) => r.title)));
  assert.equal(leak.data.asset, 'Customer personal data');
  const iso = rv.methodology.components.factors.find((f) => f.role === 'impact');
  assert.equal(leak.inherent[iso.id].confidentiality, Math.max(...iso.scale.levels.map((l) => l.value)), 'a very high confidentiality asset gets the top impact');
  assert.equal(leak.inherent[iso.id].availability, undefined, 'a leak does not harm availability');
  assert.equal(leak.inherent_result.complete, false, 'likelihood is left to rate');
  assert.equal((await admin.post(`/api/registers/${rr.id}/assess-assets`, { asset_ids: [], threats: ['outage'] })).status, 400);

  // Risks can only link assets of the linked asset register.
  const other = (await admin.post('/api/asset-registers', { name: 'Other' })).data;
  const foreign = (await admin.post(`/api/asset-registers/${other.id}/assets`, { name: 'Elsewhere' })).data;
  assert.equal((await admin.post(`/api/registers/${rr.id}/risks`, { title: 'Bad link', asset_ids: [foreign.id] })).status, 400);
  const manual = await admin.post(`/api/registers/${rr.id}/risks`, { title: 'Manual', asset_ids: [cloud.id] });
  assert.equal(manual.status, 200);
  assert.deepEqual(manual.data.asset_ids, [cloud.id]);
  // Saving without asset_ids keeps the links.
  assert.deepEqual((await admin.put(`/api/risks/${manual.data.id}`, { title: 'Manual 2', version: manual.data.version })).data.asset_ids, [cloud.id]);

  // The asset register shows the risks of each asset, to people who can open the risk register.
  view = (await admin.get(`/api/asset-registers/${ar.id}`)).data;
  assert.equal(view.assets.find((a) => a.id === data.id).risks.length, 3);
  assert.equal(view.linked[0].id, rr.id);
  assert.equal((await bob.get(`/api/asset-registers/${ar.id}`)).data.assets.find((a) => a.id === data.id).risks.length, 0, 'Bob cannot open the risk register');

  // Report and CSV mention the assets.
  const report = await admin.get(`/api/registers/${rr.id}/report`);
  assert.match(report.data, /2\.1 Assets/);
  assert.match(report.data, /Customer personal data/);
  const rcsv = await admin.get(`/api/registers/${rr.id}/export?format=csv`);
  assert.match(rcsv.data.split('\r\n')[0], /,Assets,/);
  // Asset export and template, without spreadsheet formulas.
  await admin.put(`/api/assets/${cloud.id}`, { description: '=HYPERLINK("x")' });
  const acsv = await admin.get(`/api/asset-registers/${ar.id}/export?format=csv`);
  assert.equal(acsv.status, 200);
  assert.match(acsv.headers.get('content-disposition'), /Head-office\.csv/);
  assert.ok(!acsv.data.includes(',=HYPERLINK'), 'formula is neutralized');
  const tpl = await admin.get(`/api/asset-registers/${ar.id}/export?format=template&lang=fr`);
  assert.match(tpl.data, /Référence/);
  // An export imports back into a new register.
  const copy = (await admin.post('/api/asset-registers', { name: 'Copy' })).data;
  const cp = await admin.post(`/api/asset-registers/${copy.id}/import/preview`, { name: 'x.csv', content: b64(acsv.data) });
  assert.equal(Object.values(cp.data.mapping).filter((v) => v === 'custom').length, 1, JSON.stringify(cp.data.mapping)); // "Contract end"
  const ci = await admin.post(`/api/asset-registers/${copy.id}/import`, { name: 'x.csv', content: b64(acsv.data), mapping: cp.data.mapping });
  assert.equal(ci.data.added, view.assets.length);
  const copied = (await admin.get(`/api/asset-registers/${copy.id}`)).data;
  assert.equal(copied.assets.find((a) => a.name === 'New HR app').supported_by.length, 2);
  assert.equal(copied.assets.find((a) => a.name === 'Customer personal data').category, 'primary');

  // Activity and discussion work on asset registers.
  assert.equal((await admin.post(`/api/registers/${ar.id}/comments`, { body: 'Who owns the laptops?' })).status, 200);
  assert.ok((await admin.get(`/api/registers/${ar.id}/activity`)).data.some((a) => a.action === 'import'));

  // Backup and restore keep asset registers, dependencies and risk links.
  const backup = (await admin.get('/api/backup')).data;
  assert.equal(backup.assetRegisters.length, 3);
  assert.equal((await admin.del(`/api/asset-registers/${ar.id}`)).status, 200);
  assert.equal((await admin.get(`/api/registers/${rr.id}`)).data.assetRegister, null, 'deleting the asset register unlinks the risk register');
  assert.equal((await admin.get(`/api/risks/${manual.data.id}`)).data.asset_ids.length, 0);
  const restored = await admin.post('/api/restore', backup);
  assert.equal(restored.status, 200, JSON.stringify(restored.data));
  assert.equal(restored.data.assetRegisters, 3);
  const after = (await admin.get(`/api/asset-registers/${ar.id}`)).data;
  assert.equal(after.assets.length, view.assets.length);
  assert.equal(after.assets.find((a) => a.name === 'New HR app').supported_by.length, 2);
  assert.deepEqual((await admin.get(`/api/risks/${manual.data.id}`)).data.asset_ids, [cloud.id]);
  assert.equal(after.assets.find((a) => a.id === data.id).risks.length, 3);
});
