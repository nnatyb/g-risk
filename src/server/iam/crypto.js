// Password hashing (scrypt), session tokens and TOTP (RFC 6238) using only node:crypto.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { N_ } from '../../core/i18n.js';
import { APP_NAME } from '../../core/app.js';

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password).normalize('NFKC'), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  const [, N, r, p, saltB64, hashB64] = stored.split('$');
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(String(password).normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return crypto.timingSafeEqual(expected, actual);
}

// Checking a password costs about 0.1 s of work on purpose. While the server runs it happens in the background,
// a few at a time, so that a flood of sign-ins can neither freeze the app nor keep others from signing in.
const scrypt = promisify(crypto.scrypt);
const CHECKS = { running: 0, max: 2, perAddress: 5, queue: 100 };
const waiting = []; // { address, go }

export class BusyError extends Error {
  constructor() {
    super('Too many sign-ins at the same time. Try again in a few seconds.');
    this.status = 429;
  }
}

async function checkSlot(address) {
  if (CHECKS.running < CHECKS.max) return void CHECKS.running++;
  if (waiting.length >= CHECKS.queue || waiting.filter((w) => w.address === address).length >= CHECKS.perAddress) throw new BusyError();
  await new Promise((go) => waiting.push({ address, go })); // the slot is handed over by whoever finishes
}

/**
 * Like verifyPassword, without blocking the server. `before` runs once it is this check's turn: what it throws
 * (an account locked in the meantime) ends the check.
 */
export async function checkPassword(password, stored, { address = '', before = null } = {}) {
  if (typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  await checkSlot(address);
  try {
    before?.();
    const [, N, r, p, saltB64, hashB64] = stored.split('$');
    const expected = Buffer.from(hashB64, 'base64');
    const actual = await scrypt(String(password).normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, { N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem });
    return crypto.timingSafeEqual(expected, actual);
  } finally {
    const next = waiting.shift();
    if (next) next.go();
    else CHECKS.running--;
  }
}

// A dummy hash so that unknown usernames take as long as wrong passwords (no user enumeration by timing).
export const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));

export function passwordProblems(pw, { username = '' } = {}) {
  const p = String(pw ?? '');
  const problems = [];
  if (p.length < 12) problems.push(N_('at least 12 characters'));
  if (p.length > 256) problems.push(N_('at most 256 characters'));
  if (username && p.toLowerCase().includes(String(username).toLowerCase())) problems.push(N_('must not contain the username'));
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(p)).length;
  if (classes < 3 && p.length < 20) problems.push(N_('mix upper case, lower case, digits and symbols (or use a 20+ character passphrase)'));
  return problems;
}

export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
export const sha256b64url = (s) => crypto.createHash('sha256').update(s).digest('base64url');
export const randomId = () => crypto.randomUUID();

// ---------- TOTP ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));

export function totp(secret, time = Date.now(), step = 30, digits = 6) {
  const counter = Math.floor(time / 1000 / step);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const off = h[h.length - 1] & 15;
  const code = ((h.readUInt32BE(off) & 0x7fffffff) % 10 ** digits).toString().padStart(digits, '0');
  return code;
}

/**
 * The time step of a valid code, or 0. Codes of steps up to `after`, the last one accepted, are refused: each
 * code works once.
 */
export function verifyTotp(secret, code, { window = 1, after = 0 } = {}) {
  const c = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return 0;
  const step = Math.floor(Date.now() / 30000);
  for (let s = step - window; s <= step + window; s++) {
    if (s > after && crypto.timingSafeEqual(Buffer.from(totp(secret, s * 30000)), Buffer.from(c))) return s;
  }
  return 0;
}

export function totpUri(secret, account, issuer = APP_NAME) {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
