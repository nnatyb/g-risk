// The parts of the installers that can be checked everywhere. The setups themselves: packaging/test.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzip, tar, untar } from '../packaging/lib/archives.mjs';
import { minimumMacOS } from '../packaging/mac/build.mjs';
import { PROBLEMS } from '../src/server/startup.js';
import { temporaryCertificate } from '../scripts/manage.mjs';
import { openDatabase } from '../src/server/db.js';
import { createSelfSignedCertificate } from '../src/server/selfsigned.js';
import { gunzipSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('an archive gives back what was put in it, long paths and accents included', () => {
  const entries = [
    { path: 'a/run.sh', type: 'file', mode: 0o755, data: Buffer.from('#!/bin/sh\n') },
    { path: `${'long-folder-name/'.repeat(12)}é.txt`, type: 'file', mode: 0o644, data: Buffer.from('é') },
    { path: 'empty', type: 'file', mode: 0o644, data: Buffer.alloc(0) },
  ];
  const back = [...untar(gunzipSync(gzip(tar(entries, { mtime: 1700000000 }))))];
  for (const e of entries) {
    const b = back.find((x) => x.path === e.path);
    assert.ok(b, e.path);
    assert.deepEqual(Buffer.from(b.data), e.data);
  }
});

test('the setup is told which certificate to trust: the temporary one in use, never another', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'trust-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const set = (lines) => fs.writeFileSync(path.join(home, 'cypher-risk.env'), lines.join('\n'));
  const der = (pem) => new crypto.X509Certificate(pem).raw.toString('base64');
  fs.mkdirSync(path.join(home, 'certs'));
  fs.mkdirSync(path.join(home, 'data', 'certificate'), { recursive: true });
  const write = (dir, name, made) => { fs.writeFileSync(path.join(home, dir, `${name}.crt`), made.cert); fs.writeFileSync(path.join(home, dir, `${name}.key`), made.key); };
  const names = ['risk.corp.test', 'localhost'];
  const made = createSelfSignedCertificate({ names, days: 20 });
  write('certs', 'a', made);
  set(['CYPHER_RISK_DATA=./data']);
  assert.equal(temporaryCertificate(home), null, 'no HTTPS');
  set(['CYPHER_RISK_DATA=./data', 'CYPHER_RISK_TLS_CERT=./certs/a.crt', 'CYPHER_RISK_TLS_KEY=./certs/a.key']);
  assert.equal(temporaryCertificate(home).der, der(made.cert));
  // The service may write its renewed certificate, but not one for other names.
  write('data/certificate', 'server', createSelfSignedCertificate({ names: ['bank.example'] }));
  assert.equal(temporaryCertificate(home).der, der(made.cert));
  const renewed = createSelfSignedCertificate({ names });
  write('data/certificate', 'server', renewed);
  assert.equal(temporaryCertificate(home).der, der(renewed.cert));
  const out = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'manage.mjs'), 'certificate', '--home', home, '--json'], { encoding: 'utf8' }));
  assert.equal(out.der, der(renewed.cert));
  set(['CYPHER_RISK_TLS_PFX=./certs/theirs.pfx']);
  assert.equal(temporaryCertificate(home), null, 'a .pfx file comes from the organization');
});

test('every error code is explained in both installation guides', () => {
  const codes = [...Object.values(PROBLEMS).map((p) => p.code), ...Array.from({ length: 24 }, (_, i) => `CR-${501 + i}`)];
  for (const guide of ['docs/INSTALL.md', 'docs/fr/INSTALL.md']) {
    const text = read(guide);
    assert.deepEqual(codes.filter((c) => !text.includes(c)), [], guide);
  }
});

test('the Windows service and the application agree on the causes that starting again cannot cure', () => {
  const permanent = Object.values(PROBLEMS).filter((p) => p.exit && !p.again).map((p) => p.exit).sort((a, b) => a - b);
  assert.deepEqual(permanent, [72, 74, 75, 78, 81, 82, 83, 84]);
  const cs = fs.readdirSync(path.join(ROOT, 'packaging/windows')).filter((f) => /\.(cs|mjs)$/.test(f)).map((f) => read(`packaging/windows/${f}`)).join('\n');
  assert.match(cs, /kit\.PERMANENT/); // the build writes this same list into the service
});

test('the bundled Node.js is pinned by its SHA-256 for every system', () => {
  const text = read('packaging/runtime.json');
  assert.equal(new Set(text.match(/\b[0-9a-f]{64}\b/g)).size, 6);
});

test('the oldest macOS is read from the program', () => {
  const b = Buffer.alloc(64);
  b.writeUInt32LE(1, 16); b.writeUInt32LE(0x32, 32); b.writeUInt32LE(24, 36); b.writeUInt32LE((13 << 16) | (5 << 8), 44);
  assert.equal(minimumMacOS(b), '13.5');
});

test('the shell scripts of the packages are valid', { skip: process.platform === 'win32' }, () => {
  for (const dir of ['unix', 'linux', 'mac']) for (const f of fs.readdirSync(path.join(ROOT, 'packaging', dir))) if (f.endsWith('.sh')) execFileSync('sh', ['-n'], { input: read(`packaging/${dir}/${f}`).replace(/\r\n/g, '\n') });
});

test('an earlier folder replaces an unused installation, and never one with accounts', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-import-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const make = (name, port, title) => {
    fs.mkdirSync(path.join(dir, name, 'data'), { recursive: true });
    fs.writeFileSync(path.join(dir, name, 'cypher-risk.env'), `CYPHER_RISK_PORT=${port}\nCYPHER_RISK_DATA=./data\n`);
    const db = openDatabase(path.join(dir, name, 'data'));
    db.close();
    const raw = new DatabaseSync(path.join(dir, name, 'data', 'cypher-risk.db'));
    raw.exec(`CREATE TABLE marker (v TEXT); INSERT INTO marker VALUES ('${title}')`);
    raw.close();
  };
  make('old', 45871, 'old'); make('new', 45872, 'new');
  const run = () => spawnSync(process.execPath, [path.join(ROOT, 'scripts/manage.mjs'), 'import', '--home', path.join(dir, 'new'), '--from', path.join(dir, 'old'), '--replace-empty'], { encoding: 'utf8' });
  const marker = () => { const d = new DatabaseSync(path.join(dir, 'new/data/cypher-risk.db')); try { return d.prepare('SELECT v FROM marker').get().v; } finally { d.close(); } };
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(marker(), 'old');
  assert.match(fs.readFileSync(path.join(dir, 'new/cypher-risk.env'), 'utf8'), /CYPHER_RISK_PORT=45871/);
  assert.match(fs.readFileSync(path.join(dir, 'new/cypher-risk.env.bak'), 'utf8'), /45872/);
  const d = new DatabaseSync(path.join(dir, 'new/data/cypher-risk.db'));
  const cols = d.prepare("SELECT name, type, \"notnull\" n, dflt_value v FROM pragma_table_info('users')").all().filter((c) => c.n || c.name === 'id');
  d.prepare(`INSERT INTO users (${cols.map((c) => c.name)}) VALUES (${cols.map(() => '?')})`).run(...cols.map((c) => (/INT/i.test(c.type) ? 1 : 'x')));
  d.close();
  assert.notEqual(run().status, 0);
  assert.equal(marker(), 'old');
});
