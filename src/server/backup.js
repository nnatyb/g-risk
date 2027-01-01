// Automatic copies of the whole database, one a day, kept in the data folder. SQLite writes a consistent copy
// while CYPHER-Risk runs. They hold everything, accounts and secrets included, so they are as private as the database.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { APP_ID } from '../core/app.js';
import { OLD } from '../core/legacy.js';

const NAME = new RegExp(`^(${APP_ID}|${OLD.id})-\\d{4}-\\d{2}-\\d{2}\\.db$`);
const day = (name) => name.slice(-13);

/** The rows of each table, after the check of SQLite. Throws when the file is not a complete database. */
export function rowsOf(db) {
  const state = Object.values(db.prepare('PRAGMA quick_check(1)').get())[0];
  if (state !== 'ok') throw new Error(`database disk image is malformed: ${state}`);
  return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({ name }) => [name, db.prepare(`SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n]));
}

export class DailyBackup {
  /** keep: how many days to keep; 0 turns the copies off. */
  constructor({ db, dataDir, keep = 7 }) {
    this.db = db;
    this.dir = path.join(dataDir, 'backups');
    this.keep = Number.isInteger(keep) && keep >= 0 ? Math.min(keep, 365) : 7;
    this.lastError = '';
  }

  list() {
    try {
      return fs.readdirSync(this.dir).filter((f) => NAME.test(f)).sort((a, b) => day(b).localeCompare(day(a))).map((name) => ({ name, day: name.slice(-13, -3), size: fs.statSync(path.join(this.dir, name)).size }));
    } catch {
      return []; // no copy yet
    }
  }

  /** Makes today's copy unless it exists, then removes the oldest ones. Returns the new file's name, or null. */
  run(now = new Date(), { free = null } = {}) {
    if (!this.keep) return null;
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    const name = `${APP_ID}-${today}.db`;
    const file = path.join(this.dir, name);
    if (fs.existsSync(file)) return null;
    const partial = `${file}.partial`;
    try {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      fs.rmSync(partial, { force: true }); // left by a copy that was interrupted
      // A copy must not be what fills the disk.
      const { bytes } = this.db.prepare('SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()').get();
      if (free !== null && free < bytes + 100 * 1048576) throw new Error(`not enough free space (${Math.floor(free / 1048576)} MB)`);
      this.db.prepare('VACUUM INTO ?').run(partial);
      // Opened and compared before it counts as a copy; the older ones are only removed after that.
      const copy = new DatabaseSync(partial, { readOnly: true });
      try {
        if (JSON.stringify(rowsOf(copy)) !== JSON.stringify(rowsOf(this.db))) throw new Error('the copy is not complete');
      } finally {
        copy.close();
      }
      fs.chmodSync(partial, 0o600);
      fs.renameSync(partial, file);
      for (const old of this.list().slice(this.keep)) fs.rmSync(path.join(this.dir, old.name), { force: true });
      this.lastError = '';
      return name;
    } catch (e) {
      this.lastError = e.message;
      try {
        fs.rmSync(partial, { force: true });
      } catch {
        /* tried again in an hour */
      }
      console.warn(`  ! The daily backup failed: ${e.message}`);
      return null;
    }
  }
}
