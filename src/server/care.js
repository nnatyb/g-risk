// CYPHER-Risk looks after itself: daily copies that are checked, free space, the certificate, a start after a sudden
// stop, and a computer that slept. What needs a person is told to the administrators once, and shown in
// Administration, System. Nothing here connects to anything.
import fs from 'node:fs';
import path from 'node:path';
import { L, localize } from '../core/i18n.js';

const MB = 1048576;
const HOUR = 3600_000;
export const LOW_DISK = 1024 * MB;
export const VERY_LOW_DISK = 300 * MB;

export class Care {
  constructor({ dataDir, backups, certificate = null, admins = () => [], notifier = null, now = () => Date.now(), free, repairs = process.platform === 'win32' && Boolean(process.env.CYPHER_RISK_HOME) }) {
    Object.assign(this, { dataDir, backups, certificate, admins, notifier, now, repairs }); // repairs: installed by the Windows setup
    this.file = path.join(dataDir, 'care.json');
    this.freeSpace = free ?? (() => {
      const s = fs.statfsSync(dataDir);
      return s.bavail * s.bsize;
    });
    this.startedAt = new Date(now()).toISOString();
    this.wokeAt = null;
    this.suddenStop = null;
    this.state = {};
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (s && typeof s === 'object') this.state = s;
    } catch {
      /* the first start, or a file cut by a power failure: it holds nothing that matters */
    }
    // The mark of a run is taken away by a proper stop. Found at a start, the last run was cut: a crash, a power
    // failure, or someone ended the program. SQLite has already put the database right when it was opened.
    if (this.state.running) this.suddenStop = { lastSeen: this.state.seen ?? this.state.running };
  }

  #save(change) {
    Object.assign(this.state, change);
    try {
      fs.writeFileSync(`${this.file}.new`, JSON.stringify(this.state));
      fs.renameSync(`${this.file}.new`, this.file);
    } catch {
      /* a full disk is reported below */
    }
  }

  /** It runs: called once the port is open, so that a start that fails is not taken for a run that was cut. */
  started() {
    this.#save({ running: this.startedAt, seen: this.startedAt });
  }

  /** A proper stop. */
  stopped() {
    this.#save({ running: null });
  }

  /** Everything worth saying: [{ id, level: 'ok' | 'warn' | 'bad', text }]. Texts are translated by the caller. */
  report() {
    const out = [];
    let free = null;
    try {
      free = this.freeSpace();
    } catch {
      /* not every file system tells */
    }
    if (free !== null) {
      const n = Math.floor(free / MB);
      out.push(free < VERY_LOW_DISK ? { id: 'disk', level: 'bad', text: L('Only {n} MB are free on the disk of the data folder. CYPHER-Risk stops when it is full: free some space now.', { n }) }
        : free < LOW_DISK ? { id: 'disk', level: 'warn', text: L('{n} MB are free on the disk of the data folder. Free some space soon.', { n }) }
          : { id: 'disk', level: 'ok', text: L('{n} GB are free on the disk of the data folder.', { n: Math.floor(free / MB / 1024) }) });
    }
    if (!this.backups.keep) out.push({ id: 'backup', level: 'warn', text: L('Daily copies are turned off.') });
    else if (this.backups.lastError) out.push({ id: 'backup', level: 'bad', text: L('The last daily copy failed: {error}. CYPHER-Risk tries again every hour.', { error: this.backups.lastError }) });
    else {
      const last = this.backups.list()[0];
      const checked = last && this.state.checked?.name === last.name;
      if (last) out.push({ id: 'backup', level: 'ok', text: checked ? L('Last daily copy: {day}. It was opened and compared with the database: complete.', { day: last.day }) : L('Last daily copy: {day}.', { day: last.day }) });
      else out.push({ id: 'backup', level: 'ok', text: L('The first daily copy is made a minute after the start.') });
    }
    if (this.certificate) {
      const { current, daysLeft, lastError } = this.certificate;
      const day = current.until.toISOString().slice(0, 10);
      if (daysLeft < 0) out.push({ id: 'certificate', level: 'bad', text: L('The HTTPS certificate expired on {day}. Replace it: browsers warn people before they can open CYPHER-Risk.', { day }) });
      else if (current.own) out.push(lastError ? { id: 'certificate', level: 'warn', text: L('The HTTPS certificate ends on {day} and could not be renewed: {error}', { day, error: lastError }) } : { id: 'certificate', level: 'ok', text: L('HTTPS certificate valid until {day}. CYPHER-Risk renews it by itself; the browser may then ask you to accept it once more.', { day }) });
      else out.push(daysLeft < 30 ? { id: 'certificate', level: 'warn', text: L('The HTTPS certificate of your organization ends on {day}. Replace it before then.', { day }) } : { id: 'certificate', level: 'ok', text: L('HTTPS certificate of your organization, valid until {day}.', { day }) });
    }
    if (this.suddenStop) out.push({ id: 'stop', level: 'ok', text: L('The last stop was sudden (power failure, crash or forced end). CYPHER-Risk put the database in order when it started; nothing that was saved is lost.') });
    return out;
  }

  /** Once an hour, after a minute, and after the computer slept. */
  run() {
    try {
      const made = this.backups.run(new Date(this.now()), { free: this.#free() });
      if (made) this.#save({ checked: { name: made, at: new Date(this.now()).toISOString() } });
    } catch (e) {
      console.warn(`  ! Looking after the copies failed: ${e.message}`);
    }
    const renewed = this.certificate?.renew();
    if (renewed) {
      console.log(`  The HTTPS certificate was renewed, until ${renewed.until.toISOString().slice(0, 10)}.`);
      this.onCertificate?.(renewed);
      // Only an administrator may tell Windows to trust it: the setup does, and the service cannot.
      this.#tell('renewed', this.repairs
        ? L('CYPHER-Risk renewed its HTTPS certificate. So that browsers on the server trust the new one, open "CYPHER-Risk settings and repair" there and choose Repair.')
        : L('CYPHER-Risk renewed its HTTPS certificate. Your browser may ask you to accept it once more.'));
    }
    const told = { ...this.state.told };
    for (const x of this.report()) {
      if (x.level === 'ok') delete told[x.id];
      else if (told[x.id] !== x.level) {
        // Once when it appears, once more when it gets worse.
        told[x.id] = x.level;
        console.warn(`  ! ${localize('en', x.text)}`);
        this.#tell(x.id, x.text);
      }
    }
    this.#save({ told, seen: new Date(this.now()).toISOString() });
  }
  #free() {
    try {
      return this.freeSpace();
    } catch {
      return null;
    }
  }
  #tell(id, title) {
    try {
      this.notifier?.send(this.admins(), { type: 'care', title, link: '#/admin/system', actorId: null });
    } catch (e) {
      console.warn(`  ! ${id}: ${e.message}`);
    }
  }

  /** `others`: what else must catch up after a sleep. Timers stand still while a computer sleeps. */
  start(others = []) {
    setTimeout(() => this.run(), 60_000).unref();
    setInterval(() => this.run(), HOUR).unref();
    let last = this.now();
    this.look = () => {
      const now = this.now();
      const slept = now - last > 3 * 60_000;
      last = now;
      if (!slept) return false;
      this.wokeAt = new Date(now).toISOString();
      console.log('  The computer was asleep: CYPHER-Risk catches up.');
      for (const f of [() => this.run(), ...others]) {
        try {
          f();
        } catch (e) {
          console.error(e);
        }
      }
      return true;
    };
    setInterval(this.look, 30_000).unref();
  }
}
