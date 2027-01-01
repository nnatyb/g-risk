// The HTTPS certificate. One that the setup of CYPHER-Risk made is renewed here before it expires; one from your
// organization is only watched. The renewed files are kept in the data folder, the only one a service may write.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { APP_NAME } from '../core/app.js';
import { OLD } from '../core/legacy.js';
import { createSelfSignedCertificate } from './selfsigned.js';

const DAY = 86400_000;
export const RENEW_DAYS = 30;
const OURS = [APP_NAME, OLD.name].map((n) => `O=${n} (temporary certificate)`);

/** What a PEM certificate says: until when, for which names, and whether our own setup made it. */
export function readCertificate(pem) {
  const x = new crypto.X509Certificate(pem);
  const names = (x.subjectAltName ?? '').split(',').map((s) => /^\s*(?:DNS|IP Address):(.+?)\s*$/.exec(s)?.[1]).filter(Boolean);
  return { until: new Date(x.validTo), names, own: x.subject === x.issuer && x.subject.split('\n').some((l) => OURS.includes(l)) };
}

export class Certificate {
  /** cert, key: the files named in the settings. dataDir: where renewed ones go. */
  constructor({ cert, key, dataDir, now = () => new Date() }) {
    this.files = { cert, key };
    this.dir = path.join(dataDir, 'certificate');
    this.now = now;
    this.lastError = '';
    this.renewedAt = null;
  }
  #read(cert, key) {
    const pair = { cert: fs.readFileSync(cert, 'utf8'), key: fs.readFileSync(key, 'utf8') };
    return { ...pair, ...readCertificate(pair.cert) };
  }
  /** The pair to use: the renewed one when it continues the one in the settings, else the one in the settings. */
  load() {
    const set = this.#read(this.files.cert, this.files.key);
    this.current = set;
    if (!set.own) return set;
    try {
      const next = this.#read(path.join(this.dir, 'server.crt'), path.join(this.dir, 'server.key'));
      // Another certificate made by the setup since then (new names, later end) takes precedence.
      const fits = new crypto.X509Certificate(next.cert).checkPrivateKey(crypto.createPrivateKey(next.key));
      if (fits && next.own && next.until > set.until && next.names.join() === set.names.join()) this.current = next;
    } catch {
      /* none yet, or unreadable: the one of the settings is used and renewed again */
    }
    return this.current;
  }
  get daysLeft() {
    return Math.floor((this.current.until - this.now()) / DAY);
  }
  /** Makes a new certificate for the same names when ours ends soon. Returns it, or null. */
  renew() {
    if (!this.current.own || this.daysLeft >= RENEW_DAYS || !this.current.names.length) return null;
    try {
      const made = createSelfSignedCertificate({ names: this.current.names, now: this.now() });
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      for (const [name, text] of [['server.key', made.key], ['server.crt', made.cert]]) {
        fs.writeFileSync(path.join(this.dir, `${name}.new`), text, { mode: 0o600 });
      }
      // A stop between the two leaves a pair that does not fit, which load() refuses.
      for (const name of ['server.key', 'server.crt']) fs.renameSync(path.join(this.dir, `${name}.new`), path.join(this.dir, name));
      this.current = { ...made, ...readCertificate(made.cert) };
      this.renewedAt = this.now().toISOString();
      this.lastError = '';
      return this.current;
    } catch (e) {
      this.lastError = e.message;
      return null;
    }
  }
}
