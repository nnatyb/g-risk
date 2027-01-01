// Deployment helpers: temporary certificate, guided setup output, and the one-time setup code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { parseEnv } from 'node:util';
import { createSelfSignedCertificate } from '../src/server/selfsigned.js';
import { renderEnv } from '../scripts/setup.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('temporary certificate covers its names and works for HTTPS', async () => {
  const { cert, key } = createSelfSignedCertificate({ names: ['cypher-risk.corp.local', 'cypher-risk', '10.0.0.25'] });
  const x = new crypto.X509Certificate(cert);
  assert.ok(x.verify(x.publicKey), 'self-signature verifies');
  assert.equal(x.checkHost('cypher-risk.corp.local'), 'cypher-risk.corp.local');
  assert.equal(x.checkHost('cypher-risk'), 'cypher-risk');
  assert.equal(x.checkIP('10.0.0.25'), '10.0.0.25');
  assert.equal(x.checkHost('other.corp.local'), undefined);
  assert.equal(x.ca, false);
  const days = (new Date(x.validTo) - Date.now()) / 86400000;
  assert.ok(days > 390 && days < 398, `valid for about 13 months (${days})`);

  // A client that trusts the certificate connects with full host name checking.
  const srv = https.createServer({ cert, key }, (q, r) => r.end('ok'));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const body = await new Promise((resolve, reject) => {
      https
        .get({ hostname: 'cypher-risk.corp.local', port: srv.address().port, ca: cert, lookup: (h, o, cb) => (o?.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4)) }, (res) => {
          let b = '';
          res.on('data', (d) => (b += d));
          res.on('end', () => resolve(b));
        })
        .on('error', reject);
    });
    assert.equal(body, 'ok');
  } finally {
    srv.close();
  }
});

test('setup writes settings that match each choice', () => {
  const personal = parseEnv(renderEnv({ mode: 'personal', port: 4380 }));
  assert.equal(personal.CYPHER_RISK_HOST, '127.0.0.1');
  assert.equal(personal.CYPHER_RISK_PUBLIC_URL, undefined);

  const own = parseEnv(renderEnv({ mode: 'shared', name: 'cypher-risk.corp.local', port: 443, run: 'windows', https: 'pem', cert: './certs/a.crt', key: './certs/a.key', aliases: ['cypher-risk', '10.0.0.25'] }));
  assert.equal(own.CYPHER_RISK_HOST, '0.0.0.0');
  assert.equal(own.CYPHER_RISK_PUBLIC_URL, 'https://cypher-risk.corp.local');
  assert.equal(own.CYPHER_RISK_ALLOWED_HOSTS, 'cypher-risk,10.0.0.25');
  assert.equal(own.CYPHER_RISK_TLS_CERT, './certs/a.crt');
  assert.equal(own.CYPHER_RISK_LOG, './data/cypher-risk.log');

  const proxy = parseEnv(renderEnv({ mode: 'shared', name: 'cypher-risk.corp.local', port: 4380, run: 'linux', https: 'proxy', aliases: [] }));
  assert.equal(proxy.CYPHER_RISK_HOST, '127.0.0.1', 'behind a proxy, CYPHER-Risk only listens locally');
  assert.equal(proxy.CYPHER_RISK_TRUST_PROXY, '1');
  assert.equal(proxy.CYPHER_RISK_PUBLIC_URL, 'https://cypher-risk.corp.local');

  const trial = parseEnv(renderEnv({ mode: 'shared', name: 'cypher-risk', port: 4380, run: 'docker', https: 'none', aliases: [] }));
  assert.equal(trial.CYPHER_RISK_PUBLIC_URL, 'http://cypher-risk:4380');
  assert.equal(trial.CYPHER_RISK_LOG, undefined, 'Docker keeps its own logs');
});

test('guided setup runs without questions and its check passes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-setup-'));
  try {
    for (const p of ['scripts', 'src', 'cypher-risk.env.example', 'package.json']) fs.cpSync(path.join(ROOT, p), path.join(dir, p), { recursive: true });
    const run = (...args) => spawnSync(process.execPath, ['scripts/setup.mjs', ...args], { cwd: dir, encoding: 'utf8' });
    const r = run('--mode', 'shared', '--name', 'cypher-risk.example.test', '--run', 'linux', '--https', 'selfsigned', '--port', '4999');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const env = parseEnv(fs.readFileSync(path.join(dir, 'cypher-risk.env'), 'utf8'));
    assert.equal(env.CYPHER_RISK_PUBLIC_URL, 'https://cypher-risk.example.test:4999');
    const x = new crypto.X509Certificate(fs.readFileSync(path.join(dir, 'certs', 'cypher-risk.crt')));
    assert.equal(x.checkHost('cypher-risk.example.test'), 'cypher-risk.example.test');
    assert.match(r.stdout, /Everything looks right/);

    // An existing file is kept unless --yes is given.
    assert.equal(run('--mode', 'personal').status, 1);
    assert.equal(run('--mode', 'personal', '--yes').status, 0);
    assert.ok(fs.existsSync(path.join(dir, 'cypher-risk.env.bak')));

    // The check explains a broken certificate path.
    fs.appendFileSync(path.join(dir, 'cypher-risk.env'), 'CYPHER_RISK_TLS_CERT=./certs/missing.crt\nCYPHER_RISK_TLS_KEY=./certs/cypher-risk.key\n');
    const bad = run('--check');
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /Certificate file not found/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('a shared server asks for a one-time setup code before creating the administrator', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-code-'));
  const port = 5400 + Math.floor(Math.random() * 400);
  const base = `http://127.0.0.1:${port}`;
  // Behind a reverse proxy counts as shared, and keeps the test on 127.0.0.1.
  const env = { ...process.env, CYPHER_RISK_PORT: String(port), CYPHER_RISK_DATA: dataDir, CYPHER_RISK_TRUST_PROXY: '1', CYPHER_RISK_HOST: '127.0.0.1', CYPHER_RISK_LOG: path.join(dataDir, 'cypher-risk.log') };
  const start = async () => {
    const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    proc.stdout.on('data', (d) => (out += d));
    for (let i = 0; i < 600; i++) {
      try {
        if ((await fetch(`${base}/api/health`)).ok) return { proc, out: () => out };
      } catch {
        /* starting */
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('server did not start');
  };
  const stop = async ({ proc }) => {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
  };
  const headers = { 'content-type': 'application/json', 'x-cypher-risk': '1' };
  const setup = (setupCode) => fetch(`${base}/api/auth/setup`, { method: 'POST', headers, body: JSON.stringify({ username: 'admin', password: 'Correct-Horse-42!', setupCode }) });

  let s = await start();
  try {
    const codeFile = path.join(dataDir, 'setup-code.txt');
    const code = fs.readFileSync(codeFile, 'utf8').trim();
    assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.match(s.out(), new RegExp(code), 'the code is printed when CYPHER-Risk starts');
    assert.match(fs.readFileSync(path.join(dataDir, 'cypher-risk.log'), 'utf8'), new RegExp(code), 'and written to the log file');
    assert.equal((await (await fetch(`${base}/api/auth/status`)).json()).setupCodeRequired, true);

    assert.equal((await setup(undefined)).status, 403);
    assert.equal((await setup('AAAA-BBBB-CCCC')).status, 403);
    // A restart keeps the same code, so instructions already given stay valid.
    await stop(s);
    s = await start();
    assert.equal(fs.readFileSync(codeFile, 'utf8').trim(), code);
    assert.equal((await setup(code.toLowerCase().replace(/-/g, ' '))).status, 200, 'case and separators do not matter');
    assert.equal(fs.existsSync(codeFile), false, 'the code is deleted once used');
    assert.equal((await (await fetch(`${base}/api/auth/status`)).json()).setupCodeRequired, false);
  } finally {
    await stop(s);
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
