#!/usr/bin/env node
// CYPHER-Risk guided setup: asks a few questions and writes cypher-risk.env (and a temporary HTTPS certificate
// if you want one). Run it from the CYPHER-Risk folder:
//
//   node scripts/setup.mjs            answer the questions (Windows: double-click setup.bat)
//   node scripts/setup.mjs --check    check the current settings and explain any problem
//   node scripts/setup.mjs --upgrade  only rename the settings of an earlier version (the install scripts do it)
//
// Every question can also be answered on the command line, for scripted installs:
//   --mode personal|shared   --name cypher-risk.corp.local   --port 443   --run windows|linux|docker
//   --https selfsigned|pem|pfx|proxy|none   --cert FILE --key FILE   --pfx FILE --pfx-password X   --yes
//   (or the password in the environment variable CYPHER_RISK_SETUP_PFX_PASSWORD, which other programs cannot read)
//   --data FOLDER --log FILE   other places than ./data and ./data/cypher-risk.log (the installers use them)
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { parseArgs, parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { createSelfSignedCertificate } from '../src/server/selfsigned.js';
import { APP_NAME } from '../src/core/app.js';
import { OLD } from '../src/core/legacy.js';
import { homeOf } from '../src/server/startup.js';
import { ENV_PREFIX, modernSettings, readSettings, settingsFile, upgradeSettingsFile } from '../src/server/legacy.js';

// Where the settings are: this folder, or CYPHER_RISK_HOME in an installed copy.
const PROGRAM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = homeOf(PROGRAM);
const INSTALLED = ROOT !== PROGRAM;
const ENV_FILE = path.join(ROOT, 'cypher-risk.env');
const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];

const say = (...lines) => console.log(lines.map((l) => (l ? `  ${l}` : '')).join('\n'));
const ok = (m) => say(`OK    ${m}`);
const warn = (m) => say(`NOTE  ${m}`);
const bad = (m) => say(`FIX   ${m}`);

// ---------- helpers shared with --check ----------
export function readEnvFile(file = ENV_FILE) {
  return file === ENV_FILE ? readSettings(ROOT) : fs.existsSync(file) ? parseEnv(fs.readFileSync(file, 'utf8')) : null;
}

export function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .map((a) => a.address);
}

export function portFree(port, host = '0.0.0.0') {
  return new Promise((resolve) => {
    const srv = net.createServer().once('error', (e) => resolve(e.code)).once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}

const validName = (n) => /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(n) || net.isIP(n) !== 0;

/** The text of cypher-risk.env for the given answers. */
export function renderEnv(a) {
  const lines = [
    '# CYPHER-Risk settings, written by scripts/setup.mjs. Run it again to change them, or edit this file;',
    '# every setting is explained in cypher-risk.env.example. Restart CYPHER-Risk after a change.',
    '',
    `CYPHER_RISK_PORT=${a.port}`,
  ];
  const log = ['', '# Copy of everything CYPHER-Risk prints, for when it runs in the background.', `CYPHER_RISK_LOG=${a.log ?? './data/cypher-risk.log'}`];
  if (a.mode === 'personal') {
    lines.push('# Only this computer can open CYPHER-Risk.', 'CYPHER_RISK_HOST=127.0.0.1', `CYPHER_RISK_DATA=${a.data ?? './data'}`);
    if (a.log) lines.push(...log);
    return lines.join('\n') + '\n';
  }
  const scheme = a.https === 'none' ? 'http' : 'https';
  const defaultPort = scheme === 'https' ? 443 : 80;
  const shownPort = a.https === 'proxy' ? '' : Number(a.port) === defaultPort ? '' : `:${a.port}`;
  lines.push(
    a.https === 'proxy' ? '# Only the reverse proxy on this server talks to CYPHER-Risk.' : '# Other computers on the network can open CYPHER-Risk.',
    `CYPHER_RISK_HOST=${a.https === 'proxy' ? '127.0.0.1' : '0.0.0.0'}`,
    `CYPHER_RISK_DATA=${a.data ?? './data'}`,
    '',
    '# The address people type in their browser.',
    `CYPHER_RISK_PUBLIC_URL=${scheme}://${a.name}${shownPort}`,
  );
  if (a.aliases?.length) lines.push('# Other names and addresses that reach this server.', `CYPHER_RISK_ALLOWED_HOSTS=${a.aliases.join(',')}`);
  if (a.https === 'selfsigned' || a.https === 'pem') {
    lines.push('', a.https === 'selfsigned' ? '# Temporary certificate made by the setup: replace it with one from your organization when you can.' : '# HTTPS certificate (PEM, with its chain) and private key.');
    lines.push(`CYPHER_RISK_TLS_CERT=${a.cert}`, `CYPHER_RISK_TLS_KEY=${a.key}`);
  }
  if (a.https === 'pfx') {
    lines.push('', '# HTTPS certificate exported as .pfx / .p12, and its password.', `CYPHER_RISK_TLS_PFX=${a.pfx}`);
    if (a.pfxPassword) lines.push(`CYPHER_RISK_TLS_PFX_PASSWORD=${a.pfxPassword}`);
  }
  if (a.https === 'proxy') lines.push('', '# The reverse proxy handles HTTPS and tells CYPHER-Risk the real client address.', 'CYPHER_RISK_TRUST_PROXY=1');
  if (a.run !== 'docker') lines.push(...log);
  return lines.join('\n') + '\n';
}

// ---------- checks ----------
/** Check the settings in cypher-risk.env; returns the number of problems found. */
export async function check({ quiet = false } = {}) {
  const log = quiet ? { ok() {}, warn() {}, bad() {} } : { ok, warn, bad };
  let problems = 0;
  const fail = (m) => {
    problems++;
    log.bad(m);
  };
  if (!quiet) say('', 'Checking CYPHER-Risk settings', '');

  const [maj, min] = process.versions.node.split('.').map(Number);
  if (maj > 22 || (maj === 22 && min >= 13)) log.ok(`Node.js ${process.versions.node}`);
  else fail(`Node.js ${process.versions.node} is too old: install 22.13 or newer (LTS) from https://nodejs.org`);

  const fileEnv = readEnvFile();
  if (!fileEnv) {
    log.warn('No cypher-risk.env: CYPHER-Risk uses its defaults (only this computer, port 4380). Run "node scripts/setup.mjs" to share it.');
    return problems;
  }
  log.ok(`${path.basename(settingsFile(ROOT))} found`);
  // As for CYPHER-Risk itself, settings already in the environment win over the file.
  const env = { ...fileEnv, ...Object.fromEntries(Object.entries(modernSettings({ ...process.env })).filter(([k]) => k.startsWith(ENV_PREFIX))) };
  const port = Number(env.CYPHER_RISK_PORT || 4380);
  const host = env.CYPHER_RISK_HOST || '127.0.0.1';
  const exposed = !LOOPBACK.includes(host);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`CYPHER_RISK_PORT=${env.CYPHER_RISK_PORT} is not a port number (1-65535)`);

  let publicUrl = null;
  if (env.CYPHER_RISK_PUBLIC_URL) {
    try {
      publicUrl = new URL(env.CYPHER_RISK_PUBLIC_URL);
      log.ok(`People open ${publicUrl.origin}`);
    } catch {
      fail(`CYPHER_RISK_PUBLIC_URL=${env.CYPHER_RISK_PUBLIC_URL} is not a web address such as https://cypher-risk.corp.local`);
    }
  } else if (exposed) log.warn('CYPHER_RISK_PUBLIC_URL is not set: single sign-on needs it, and any host name will be accepted.');

  const pfx = env.CYPHER_RISK_TLS_PFX;
  const certFile = env.CYPHER_RISK_TLS_CERT;
  const keyFile = env.CYPHER_RISK_TLS_KEY;
  const httpsOn = Boolean(pfx || (certFile && keyFile));
  if ((certFile && !keyFile) || (!certFile && keyFile)) fail('Set both CYPHER_RISK_TLS_CERT and CYPHER_RISK_TLS_KEY, or neither');
  if (httpsOn) {
    try {
      const opts = pfx
        ? { pfx: fs.readFileSync(path.resolve(ROOT, pfx)), passphrase: env.CYPHER_RISK_TLS_PFX_PASSWORD ?? '' }
        : { cert: fs.readFileSync(path.resolve(ROOT, certFile)), key: fs.readFileSync(path.resolve(ROOT, keyFile)) };
      const ctx = https.createServer(opts);
      ctx.close();
      log.ok('HTTPS certificate and key can be read and belong together');
      if (opts.cert) {
        const x = new crypto.X509Certificate(opts.cert);
        const days = Math.floor((new Date(x.validTo) - Date.now()) / 86400000);
        if (days < 0) fail(`The HTTPS certificate expired on ${x.validTo}`);
        else if (days < 30) log.warn(`The HTTPS certificate expires in ${days} days (${x.validTo})`);
        else log.ok(`HTTPS certificate valid for ${days} more days`);
        if (publicUrl) {
          const h = publicUrl.hostname;
          if (net.isIP(h) ? x.checkIP(h) : x.checkHost(h)) log.ok(`The certificate covers ${h}`);
          else fail(`The certificate does not cover ${h}: browsers will refuse it. Use a certificate issued for ${h}.`);
        }
        if (x.issuer === x.subject) log.warn('The certificate is self-signed: browsers warn until it is trusted (see "Trust the temporary certificate" in docs/DEPLOYMENT.md).');
      }
    } catch (e) {
      fail(
        e.code === 'ENOENT'
          ? `Certificate file not found: ${e.path}`
          : /key values mismatch/i.test(e.message)
            ? 'The private key does not belong to the certificate: use the key that was made with this certificate'
            : /mac verify|password|decrypt/i.test(e.message)
            ? 'The .pfx password (CYPHER_RISK_TLS_PFX_PASSWORD) is wrong'
            : `The certificate cannot be used: ${e.message}`,
      );
    }
  } else if (exposed && env.CYPHER_RISK_TRUST_PROXY !== '1') {
    log.warn('HTTPS is off: passwords would cross the network unencrypted. Fine for a trial, not for daily use.');
  }
  if (publicUrl && publicUrl.protocol === 'https:' && !httpsOn && env.CYPHER_RISK_TRUST_PROXY !== '1') {
    fail('CYPHER_RISK_PUBLIC_URL starts with https:// but CYPHER-Risk has no certificate and no reverse proxy (CYPHER_RISK_TRUST_PROXY=1)');
  }

  const dataDir = path.resolve(ROOT, env.CYPHER_RISK_DATA || 'data');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const probe = path.join(dataDir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe);
    log.ok(`Data folder ${dataDir} is writable`);
  } catch (e) {
    fail(`Cannot write the data folder ${dataDir}: ${e.code ?? e.message}`);
  }
  const codeFile = path.join(dataDir, 'setup-code.txt');
  if (fs.existsSync(codeFile)) log.warn(`No administrator yet. The one-time setup code is in ${codeFile}`);

  const free = (await cypherRiskRunning(port, httpsOn)) ? 'CYPHER-RISK' : await portFree(port, exposed ? '0.0.0.0' : '127.0.0.1');
  if (free === 'CYPHER-RISK') log.ok(`CYPHER-Risk is already running on port ${port}`);
  else if (free === true) log.ok(`Port ${port} is free`);
  else if (free === 'EADDRINUSE') log.warn(`Port ${port} is used by another program. Stop it, or choose another port.`);
  else if (free === 'EACCES') fail(`This account may not use port ${port}. On Linux the install script allows it; otherwise use a port above 1023.`);
  else fail(`Port ${port} cannot be used: ${free}`);

  if (exposed && process.platform === 'win32' && !fs.existsSync(path.join(ROOT, '.env'))) warn('Other computers need the port open in Windows Defender Firewall (the service install script does this).');
  if (!quiet) say('', problems ? `${problems} problem(s) to fix.` : 'Everything looks right.', '');
  return problems;
}

/** Whether CYPHER-Risk answers on this port (any certificate accepted: it may be the temporary one). */
export function cypherRiskRunning(port, httpsOn) {
  return new Promise((resolve) => {
    const mod = httpsOn ? https : http;
    const req = mod.get({ host: '127.0.0.1', port, path: '/api/health', rejectUnauthorized: false, timeout: 3000 }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve([APP_NAME, OLD.name].some((n) => body.includes(`"name":"${n}"`))));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

// ---------- questions ----------
// Reads answers one line at a time, from a keyboard or from piped input alike.
function lineReader() {
  const rl = createInterface({ input: process.stdin, terminal: false });
  const lines = [];
  const waiting = [];
  let ended = false;
  rl.on('line', (l) => (waiting.length ? waiting.shift()(l) : lines.push(l)));
  rl.on('close', () => {
    ended = true;
    while (waiting.length) waiting.shift()(null);
  });
  return {
    async question(prompt) {
      process.stdout.write(prompt);
      const line = lines.length ? lines.shift() : ended ? null : await new Promise((r) => waiting.push(r));
      if (line === null) throw new Error('Setup stopped: no more answers.');
      if (!process.stdin.isTTY) process.stdout.write(line + '\n');
      return line;
    },
    close: () => rl.close(),
  };
}

async function ask(rl, question, { def, choices, validate } = {}) {
  for (;;) {
    if (choices) {
      say('', question);
      choices.forEach((c, i) => say(`  ${i + 1}. ${c.label}`));
    }
    const prompt = choices ? `  Your choice${def ? ` [${def}]` : ''}: ` : `  ${question}${def ? ` [${def}]` : ''}: `;
    const answer = (await rl.question(prompt)).trim() || String(def ?? '');
    if (choices) {
      const c = choices[Number(answer) - 1];
      if (c) return c.value;
      say(`Type a number from 1 to ${choices.length}.`);
      continue;
    }
    const problem = validate?.(answer);
    if (!problem) return answer;
    say(problem);
  }
}

async function main() {
  const { values: o } = parseArgs({
    options: {
      check: { type: 'boolean' },
      upgrade: { type: 'boolean' },
      mode: { type: 'string' },
      name: { type: 'string' },
      port: { type: 'string' },
      https: { type: 'string' },
      run: { type: 'string' },
      cert: { type: 'string' },
      key: { type: 'string' },
      pfx: { type: 'string' },
      'pfx-password': { type: 'string' },
      yes: { type: 'boolean' },
      data: { type: 'string' },
      log: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (o.help) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0].replace(/^#!.*\n/, '').replace(/^\/\/ ?/gm, ''));
    return 0;
  }
  if (o.check) return (await check()) ? 1 : 0;
  // Settings written before the application was renamed get their new names; the values do not change.
  const upgraded = upgradeSettingsFile(ROOT);
  if (upgraded) ok(`Your settings are now in ${path.basename(upgraded)}, with the same values`);
  if (o.upgrade) return 0;

  const interactive = !(o.mode && (o.mode === 'personal' || (o.name && o.https)));
  const rl = interactive ? lineReader() : null;
  try {
    say('', 'CYPHER-Risk setup', '', 'This writes the settings file cypher-risk.env. Press Enter to accept the value in [brackets].');
    const before = readEnvFile();
    // An installed copy keeps its folders when the questions are answered again.
    const a = { data: o.data ?? (INSTALLED ? before?.CYPHER_RISK_DATA : undefined), log: o.log ?? (INSTALLED ? before?.CYPHER_RISK_LOG : undefined) };
    a.mode = o.mode ?? (rl ? await ask(rl, 'How will CYPHER-Risk be used?', { def: 1, choices: [
      { label: 'Only on this computer, by me', value: 'personal' },
      { label: 'Shared: colleagues open it from their own computers', value: 'shared' },
    ] }) : 'personal');
    if (!['personal', 'shared'].includes(a.mode)) throw new Error('--mode must be personal or shared');

    if (a.mode === 'shared') {
      const guess = os.hostname().toLowerCase();
      a.name = (o.name ?? (rl ? await ask(rl, 'Server name people will type (ask IT for the DNS name, e.g. cypher-risk.corp.local)', {
        def: guess,
        validate: (v) => (validName(v) ? null : 'Use letters, digits, dots and dashes only, such as cypher-risk.corp.local, or an IP address.'),
      }) : null))?.toLowerCase();
      if (!a.name || !validName(a.name)) throw new Error('--name must be a host name such as cypher-risk.corp.local');

      a.run = o.run ?? (rl && !INSTALLED ? await ask(rl, 'How will it run on this server?', { def: process.platform === 'win32' ? 1 : 2, choices: [
        { label: 'Windows service (scheduled task)', value: 'windows' },
        { label: 'Linux service (systemd)', value: 'linux' },
        { label: 'Docker container', value: 'docker' },
      ] }) : process.platform === 'win32' ? 'windows' : 'linux');

      a.https = o.https ?? (rl ? await ask(rl, 'HTTPS encrypts passwords on the network. Which certificate?', { def: 1, choices: [
        { label: 'Make a temporary certificate now (browsers warn until it is trusted; replace it later)', value: 'selfsigned' },
        { label: 'I have a certificate and key as PEM files (.crt/.pem and .key)', value: 'pem' },
        { label: 'I have a certificate as one .pfx / .p12 file', value: 'pfx' },
        { label: 'An existing web server (IIS, nginx, Apache...) on this machine handles HTTPS', value: 'proxy' },
        { label: 'No HTTPS for now (trial only)', value: 'none' },
      ].filter((c) => !(a.run === 'docker' && c.value === 'proxy')) }) : 'selfsigned');
      if (!['selfsigned', 'pem', 'pfx', 'proxy', 'none'].includes(a.https)) throw new Error('--https must be selfsigned, pem, pfx, proxy or none');
      if (a.https === 'proxy' && a.run === 'docker') throw new Error('With Docker, put the reverse proxy in front of the published port and choose --https none, or let CYPHER-Risk serve HTTPS itself');

      const fileQ = async (flag, q) => {
        const v = o[flag] ?? (rl ? await ask(rl, q, { validate: (p) => (fs.existsSync(path.resolve(ROOT, p)) ? null : `File not found: ${path.resolve(ROOT, p)}`) }) : null);
        if (!v || !fs.existsSync(path.resolve(ROOT, v))) throw new Error(`File not found for --${flag}: ${v}`);
        return toRel(v);
      };
      if (a.https === 'pem') {
        a.cert = await fileQ('cert', 'Path of the certificate file (PEM, with its chain)');
        a.key = await fileQ('key', 'Path of the private key file (PEM)');
      }
      if (a.https === 'pfx') {
        a.pfx = await fileQ('pfx', 'Path of the .pfx / .p12 file');
        a.pfxPassword = o['pfx-password'] ?? process.env.CYPHER_RISK_SETUP_PFX_PASSWORD ?? (rl ? await ask(rl, 'Its password (leave empty if none)', {}) : '');
      }

      const short = a.name.split('.')[0];
      const aliases = new Set([short, os.hostname().toLowerCase(), ...lanAddresses()]);
      aliases.delete(a.name);
      if (net.isIP(a.name)) aliases.delete(short);
      a.aliases = [...aliases].filter(validName);

      const defPort = a.https === 'proxy' || a.https === 'none' || a.run === 'docker' ? 4380 : 443;
      a.port = o.port ?? (rl ? await ask(rl, a.https === 'proxy' ? 'Port the web server forwards to' : 'Port', {
        def: defPort,
        validate: (v) => (/^\d+$/.test(v) && v > 0 && v < 65536 ? null : 'A number from 1 to 65535.'),
      }) : defPort);
    } else {
      a.port = o.port ?? 4380;
    }
    a.port = Number(a.port);

    // Keep the previous settings file.
    if (fs.existsSync(ENV_FILE)) {
      const overwrite = o.yes || (rl ? /^y|^o/i.test(await rl.question('  cypher-risk.env already exists. Replace it? A copy is kept as cypher-risk.env.bak. [y/N] ')) : false);
      if (!overwrite) {
        say('', 'Nothing changed. (Use --yes to replace the file without asking.)', '');
        return 1;
      }
      fs.copyFileSync(ENV_FILE, ENV_FILE + '.bak');
    }

    if (a.https === 'selfsigned') {
      const certDir = path.join(ROOT, 'certs');
      fs.mkdirSync(certDir, { recursive: true });
      const { cert, key } = createSelfSignedCertificate({ names: [a.name, ...a.aliases, 'localhost', '127.0.0.1'] });
      fs.writeFileSync(path.join(certDir, 'cypher-risk.crt'), cert);
      // Docker runs CYPHER-Risk as another user id, which must be able to read the key: protect the certs folder instead.
      fs.writeFileSync(path.join(certDir, 'cypher-risk.key'), key, { mode: a.run === 'docker' ? 0o644 : 0o600 });
      a.cert = './certs/cypher-risk.crt';
      a.key = './certs/cypher-risk.key';
    }

    fs.writeFileSync(ENV_FILE, renderEnv(a), { mode: 0o600 });
    // Docker Compose reads the published port from .env.
    if (a.run === 'docker') fs.writeFileSync(path.join(ROOT, '.env'), `# Read by docker compose: the port people use on this server.\nCYPHER_RISK_PUBLISHED_PORT=${a.port}\n`);

    say('', `Saved ${ENV_FILE}`);
    if (a.https === 'selfsigned') say(`Created a temporary certificate in ${path.join(ROOT, 'certs')} for ${a.name} (valid 13 months).`);
    await check();
    nextSteps(a);
    return 0;
  } finally {
    rl?.close();
  }
}

function toRel(p) {
  const abs = path.resolve(ROOT, p);
  const rel = path.relative(ROOT, abs);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? `./${rel.split(path.sep).join('/')}` : abs;
}

function nextSteps(a) {
  if (INSTALLED) return say('Next: restart CYPHER-Risk to use these settings.', '');
  if (a.mode === 'personal') {
    say('Next: start CYPHER-Risk with start.bat (Windows), start.command (Mac) or ./start.sh (Linux).', '');
    return;
  }
  say('Next steps:');
  if (a.run === 'windows') say('  1. In PowerShell opened with "Run as administrator", in this folder:', '       powershell -ExecutionPolicy Bypass -File .\\deploy\\install-windows-service.ps1');
  if (a.run === 'linux') say('  1. In this folder:  sudo sh deploy/install-linux.sh');
  if (a.run === 'docker') say('  1. In this folder:  docker compose up -d --build');
  if (a.https === 'proxy') say('     Then point your web server at http://127.0.0.1:' + a.port + ' (examples in docs/DEPLOYMENT.md).');
  say(
    `  2. Open ${a.https === 'none' ? 'http' : 'https'}://${a.name}${a.https !== 'proxy' && ![443, 80].includes(a.port) ? `:${a.port}` : ''} and create the administrator.`,
    a.run === 'docker'
      ? '     It asks for a one-time setup code: see it with  docker compose logs cypher-risk'
      : `     It asks for a one-time setup code, which the install step prints (it is also in data${path.sep}setup-code.txt).`,
  );
  if (a.https === 'selfsigned') say('  3. Browsers warn about the temporary certificate until it is trusted: see "Trust the temporary certificate" in docs/DEPLOYMENT.md.');
  say('');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(`\n  ${e.message}\n`);
      process.exit(1);
    },
  );
}
