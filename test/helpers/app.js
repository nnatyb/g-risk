// Starts CYPHER-Risk with its own data folder, and calls it as one person or another.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './port.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const password = () => `Aa1!${randomBytes(16).toString('hex')}`;

/** @returns {{ admin, person(name): Promise<call & { id }>, dataDir, stop }} where call(method, url, body, headers) → { status, data, buffer, headers } */
export async function startApp(prepare) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-app-'));
  prepare?.(dataDir);
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, CYPHER_RISK_PORT: String(port), CYPHER_RISK_DATA: dataDir, CYPHER_RISK_LOG: '' }, stdio: ['ignore', 'ignore', 'inherit'] });
  const stop = async () => {
    const gone = new Promise((r) => proc.once('exit', r));
    if (proc.exitCode === null && proc.kill()) await gone;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  let up = false;
  for (let i = 0; i < 100 && !up; i++) {
    up = await fetch(`${base}/api/health`).then((r) => r.ok, () => false);
    if (!up) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(up, 'server did not start');
  const session = () => {
    let cookie = '';
    return async (method, url, body, headers = {}) => {
      const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      const buffer = Buffer.from(await res.arrayBuffer());
      const set = res.headers.getSetCookie()[0];
      if (set) cookie = set.split(';')[0];
      const json = /json/.test(res.headers.get('content-type') ?? '');
      return { status: res.status, headers: res.headers, buffer, data: json ? JSON.parse(buffer.toString()) : buffer.toString() };
    };
  };
  const admin = session();
  assert.equal((await admin('POST', '/api/auth/setup', { username: 'admin', displayName: 'Ada', password: password() })).status, 200);
  const person = async (name) => {
    const [first, next] = [password(), password()];
    const made = await admin('POST', '/api/admin/users', { username: name, displayName: name, role: 'member', password: first });
    assert.equal(made.status, 200, JSON.stringify(made.data));
    const call = session();
    assert.equal((await call('POST', '/api/auth/login', { username: name, password: first })).status, 200);
    await call('POST', '/api/me/password', { current: first, next });
    call.id = made.data.id;
    return call;
  };
  return { admin, person, dataDir, base, stop };
}
