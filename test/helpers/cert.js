// A self-signed certificate for tests, written by hand: Node can read certificates but not make them.
import crypto from 'node:crypto';

const der = (tag, ...parts) => {
  const body = Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
  const n = body.length;
  const head = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
  return Buffer.concat([Buffer.from([tag, ...head]), body]);
};
const SHA256_RSA = der(0x30, [0x06, 9, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 1, 0x0b], [5, 0]);

/** @returns {{ privateKey, pem, base64 }} */
export function testCertificate(name = 'Test sign-in service', until = new Date(Date.now() + 365 * 86400_000)) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const utc = (d) => der(0x17, d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z');
  const who = der(0x30, der(0x31, der(0x30, [0x06, 3, 0x55, 4, 3], der(0x0c, name))));
  const body = der(0x30, der(0xa0, [2, 1, 2]), der(2, [1], crypto.randomBytes(7)), SHA256_RSA, who, der(0x30, utc(new Date(Date.now() - 2 * 365 * 86400_000)), utc(until)), who, publicKey.export({ type: 'spki', format: 'der' }));
  const base64 = der(0x30, body, SHA256_RSA, der(3, [0], crypto.sign('sha256', body, privateKey))).toString('base64');
  return { privateKey, base64, pem: new crypto.X509Certificate(Buffer.from(base64, 'base64')).toString() };
}
