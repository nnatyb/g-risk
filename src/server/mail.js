// Email through the organization's own mail server (SMTP), with Node.js built-ins only.
// Supports plain, STARTTLS and implicit TLS connections, AUTH PLAIN / LOGIN, and multipart text + HTML.
// The password is kept in the settings like the AI key: never sent back to the browser, never logged.
import net from 'node:net';
import tls from 'node:tls';
import os from 'node:os';
import crypto from 'node:crypto';
import { APP_ID, APP_NAME } from '../core/app.js';
import { renamed } from '../core/legacy.js';

export const DEFAULT_MAIL = {
  enabled: false,
  host: '',
  port: 587,
  security: 'starttls', // starttls | tls | none
  verifyCert: true,
  username: '',
  password: '',
  from: '',
  fromName: APP_NAME,
  baseUrl: '', // address of CYPHER-Risk used in links; defaults to the public URL
};

/** Settings as the admin page sees them: the password is replaced by whether one is set. */
export function publicMail(s) {
  const { password, ...rest } = { ...DEFAULT_MAIL, ...s };
  return { ...rest, hasPassword: Boolean(password) };
}

/** Validate settings sent by the admin page; an empty password keeps the stored one. */
export function cleanMail(b, current = {}) {
  const str = (v, n = 300) => String(v ?? '').trim().slice(0, n);
  const port = Math.round(Number(b.port));
  const out = {
    enabled: Boolean(b.enabled),
    host: str(b.host, 253),
    port: port > 0 && port < 65536 ? port : DEFAULT_MAIL.port,
    security: ['starttls', 'tls', 'none'].includes(b.security) ? b.security : 'starttls',
    verifyCert: b.verifyCert !== false,
    username: str(b.username, 200),
    password: b.clearPassword ? '' : b.password ? String(b.password).slice(0, 500) : (current.password ?? ''),
    from: str(b.from, 200),
    fromName: renamed(str(b.fromName, 100)) || APP_NAME,
    baseUrl: str(b.baseUrl, 300).replace(/\/+$/, ''),
  };
  const problems = [];
  // The stored password was given for one server: it is not sent to another one.
  if (out.password && !b.password && out.username && current.host && (out.host.toLowerCase() !== String(current.host).toLowerCase() || out.port !== current.port)) problems.push('password');
  if (out.enabled || out.host) {
    if (!out.host || /[\s/]/.test(out.host)) problems.push('host');
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(out.from)) problems.push('from');
    if (out.baseUrl && !/^https?:\/\/[^\s]+$/.test(out.baseUrl)) problems.push('baseUrl');
  }
  return { mail: out, problems };
}

const CRLF = '\r\n';
const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');
// RFC 2047 encoded word for non-ASCII headers (subjects, names).
const encodeHeader = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const wrap76 = (s) => s.replace(/.{1,76}/g, (x) => `${x}${CRLF}`);
const addr = (s) => String(s).replace(/[\r\n<>]/g, '').trim();

/** The message source (headers + MIME body), dot-stuffed and ready for DATA. */
export function buildMessage({ from, fromName, to, subject, text, html }) {
  const boundary = `cypher-risk-${crypto.randomBytes(12).toString('hex')}`;
  const domain = addr(from).split('@')[1] || 'localhost';
  const headers = [
    `From: ${fromName ? `${encodeHeader(String(fromName).replace(/["\r\n]/g, ''))} ` : ''}<${addr(from)}>`,
    `To: ${to.map((x) => `<${addr(x)}>`).join(', ')}`,
    `Subject: ${encodeHeader(String(subject).replace(/[\r\n]+/g, ' '))}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const part = (type, body) => [`--${boundary}`, `Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', wrap76(b64(body)).trimEnd()].join(CRLF);
  const body = [part('text/plain', text), ...(html ? [part('text/html', html)] : []), `--${boundary}--`, ''].join(CRLF);
  return `${headers.join(CRLF)}${CRLF}${CRLF}${body}`.replace(/\r?\n/g, CRLF).replace(/^\./gm, '..');
}

/** One SMTP conversation: reads replies (multi-line aware) and sends commands. */
class Conversation {
  constructor(socket, timeoutMs) {
    this.timeoutMs = timeoutMs;
    this.buf = '';
    this.waiting = null;
    this.attach(socket);
  }
  attach(socket) {
    this.socket = socket;
    socket.setTimeout(this.timeoutMs, () => this.fail(new Error('The mail server did not answer in time')));
    socket.on('data', (d) => {
      this.buf += d.toString('utf8');
      this.flush();
    });
    socket.on('error', (e) => this.fail(e));
    socket.on('close', () => this.fail(new Error('The mail server closed the connection')));
  }
  fail(e) {
    if (this.waiting) {
      const w = this.waiting;
      this.waiting = null;
      w.reject(e);
    }
    this.error = e;
  }
  flush() {
    if (!this.waiting) return;
    const lines = this.buf.split(/\r?\n/);
    for (let i = 0; i < lines.length - 1; i++) {
      if (/^\d{3} /.test(lines[i]) || /^\d{3}$/.test(lines[i])) {
        const reply = lines.slice(0, i + 1);
        this.buf = lines.slice(i + 1).join('\n');
        const w = this.waiting;
        this.waiting = null;
        w.resolve({ code: Number(reply[i].slice(0, 3)), lines: reply.map((l) => l.slice(4)) });
        return;
      }
    }
  }
  read() {
    if (this.error) return Promise.reject(this.error);
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject };
      this.flush();
    });
  }
  async cmd(line, expect, what = line.split(' ')[0]) {
    this.socket.write(`${line}${CRLF}`);
    return this.expect(expect, what);
  }
  async expect(codes, what) {
    const r = await this.read();
    if (![].concat(codes).includes(r.code)) {
      const e = new Error(`The mail server refused ${what}: ${r.code} ${r.lines.join(' ').slice(0, 200)}`);
      e.code = r.code;
      throw e;
    }
    return r;
  }
}

function connect(cfg, timeoutMs) {
  return new Promise((resolve, reject) => {
    const opts = { host: cfg.host, port: cfg.port, servername: net.isIP(cfg.host) ? undefined : cfg.host, rejectUnauthorized: cfg.verifyCert !== false, timeout: timeoutMs };
    const socket = cfg.security === 'tls' ? tls.connect(opts) : net.connect(opts);
    const ready = cfg.security === 'tls' ? 'secureConnect' : 'connect';
    const onErr = (e) => reject(new Error(`Cannot reach the mail server ${cfg.host}:${cfg.port}: ${e.message}`));
    socket.once(ready, () => {
      socket.off('error', onErr);
      resolve(socket);
    });
    socket.once('error', onErr);
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error('connection timed out')));
  });
}

/** Send one message. Throws an Error with a readable message on failure. */
export async function sendMail(cfg, { to, subject, text, html }, { timeoutMs = 20000 } = {}) {
  const rcpts = [].concat(to).map(addr).filter(Boolean);
  if (!cfg.host || !cfg.from || !rcpts.length) throw new Error('Mail is not set up: host, sender and recipient are needed');
  const socket = await connect(cfg, timeoutMs);
  const c = new Conversation(socket, timeoutMs);
  const helo = (os.hostname() || APP_ID).replace(/[^A-Za-z0-9.-]/g, '') || APP_ID;
  try {
    await c.expect(220, 'the connection');
    let ehlo = await c.cmd(`EHLO ${helo}`, 250, 'EHLO');
    if (cfg.security === 'starttls') {
      if (!ehlo.lines.some((l) => /^STARTTLS\b/i.test(l))) throw new Error('The mail server does not offer STARTTLS: choose "TLS" or "None"');
      await c.cmd('STARTTLS', 220);
      // Hand the connection over to TLS: the plain-text reader must not see the handshake.
      socket.removeAllListeners('data');
      socket.removeAllListeners('timeout');
      socket.removeAllListeners('close');
      socket.setTimeout(0);
      const secure = await new Promise((resolve, reject) => {
        const s = tls.connect({ socket, servername: net.isIP(cfg.host) ? undefined : cfg.host, rejectUnauthorized: cfg.verifyCert !== false }, () => resolve(s));
        s.once('error', (e) => reject(new Error(`Secure connection failed: ${e.message}`)));
      });
      c.attach(secure);
      ehlo = await c.cmd(`EHLO ${helo}`, 250, 'EHLO');
    }
    if (cfg.username) {
      const auth = ehlo.lines.find((l) => /^AUTH\b/i.test(l)) ?? '';
      if (/\bPLAIN\b/i.test(auth) || !/\bLOGIN\b/i.test(auth)) await c.cmd(`AUTH PLAIN ${b64(`\u0000${cfg.username}\u0000${cfg.password ?? ''}`)}`, 235, 'the user name or password');
      else {
        await c.cmd('AUTH LOGIN', 334, 'AUTH LOGIN');
        await c.cmd(b64(cfg.username), 334, 'the user name');
        await c.cmd(b64(cfg.password ?? ''), 235, 'the user name or password');
      }
    }
    await c.cmd(`MAIL FROM:<${addr(cfg.from)}>`, 250, 'the sender address');
    for (const r of rcpts) await c.cmd(`RCPT TO:<${r}>`, [250, 251], `the recipient ${r}`);
    await c.cmd('DATA', 354);
    c.socket.write(`${buildMessage({ from: cfg.from, fromName: cfg.fromName, to: rcpts, subject, text, html })}${CRLF}.${CRLF}`);
    await c.expect(250, 'the message');
    try {
      await c.cmd('QUIT', 221);
    } catch {
      /* some servers close at once */
    }
  } finally {
    c.socket.removeAllListeners('close');
    c.socket.destroy();
  }
}

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

/**
 * Sends notifications by email, one message at a time, in the background. Failures are logged (never
 * with the password) and never stop the in-app notification.
 */
export class Mailer {
  constructor({ settings, baseUrl, org = () => ({}), log = console }) {
    this.settings = settings; // () => stored mail settings
    this.baseUrl = baseUrl; // () => default address of CYPHER-Risk
    this.org = org; // () => { name, color }
    this.log = log;
    this.queue = Promise.resolve();
    this.sent = 0;
    this.failed = 0;
    this.lastError = '';
  }
  get enabled() {
    const s = this.settings();
    return Boolean(s?.enabled && s.host && s.from);
  }
  link(path) {
    const base = this.settings()?.baseUrl || this.baseUrl();
    return path ? `${base}/${String(path).replace(/^\/+/, '')}` : base;
  }
  /** The text and HTML of a notification email. */
  compose({ title, link, lang, t }) {
    const org = this.org() ?? {};
    const url = link ? this.link(link.startsWith('#') ? `${link}` : link) : this.link('');
    const name = org.name || APP_NAME;
    const open = t('Open in CYPHER-Risk');
    const why = t('You receive this email because you have notifications in CYPHER-Risk. You can turn emails off in your account settings.');
    const text = `${title}\n\n${open}: ${url}\n\n--\n${name}\n${why}\n`;
    const color = /^#[0-9a-f]{6}$/i.test(org.color ?? '') ? org.color : '#1f4e8c';
    const html = `<!doctype html><html lang="${escHtml(lang)}"><body style="margin:0;padding:24px;background:#f4f6f9;font-family:Segoe UI,Arial,sans-serif;color:#1d2433">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;border:1px solid #e1e5ec"><tr><td style="padding:14px 20px;border-bottom:3px solid ${color};font-weight:600">${escHtml(name)}</td></tr>
<tr><td style="padding:20px;font-size:15px;line-height:1.5">${escHtml(title)}<p style="margin:20px 0 4px"><a href="${escHtml(url)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;padding:9px 16px;border-radius:6px">${escHtml(open)}</a></p></td></tr>
<tr><td style="padding:12px 20px;font-size:12px;color:#6b7280;border-top:1px solid #e1e5ec">${escHtml(why)}</td></tr></table></body></html>`;
    return { text, html };
  }
  /** Queue an email; returns at once. */
  enqueue(message) {
    if (!this.enabled) return;
    this.queue = this.queue
      .then(() => sendMail(this.settings(), message))
      .then(() => {
        this.sent++;
      })
      .catch((e) => {
        this.failed++;
        this.lastError = e.message;
        this.log.error(`  ! Email to ${[].concat(message.to).join(', ')} failed: ${e.message}`);
      });
  }
}
