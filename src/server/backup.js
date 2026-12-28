// Automatic copies of the whole database, one a day, kept in the data folder. SQLite writes a consistent copy
// while CYPHER-Risk runs. They hold everything, accounts and secrets included, so they are as private as the database.
import fs from 'node:fs';
import path from 'node:path';
import { APP_ID } from '../core/app.js';
import { OLD } from '../core/legacy.js';

const NAME = new RegExp(`^(${APP_ID}|${OLD.id})-\\d{4}-\\d{2}-\\d{2}\\.db$`);
const day = (name) => name.slice(-13);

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
      return fs.readdirSync(this.dir).filter((f) => NAME.test(f)).sort((a, b) => day(b).localeCompare(day(a))).map((name) => ({ name, size: fs.statSync(path.join(this.dir, name)).size }));
    } catch {
      return []; // no copy yet
    }
  }

  /** Makes today's copy unless it exists, then removes the oldest ones. Returns the new file's name, or null. */
  run(now = new Date()) {
    if (!this.keep) return null;
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    const name = `${APP_ID}-${today}.db`;
    const file = path.join(this.dir, name);
    if (fs.existsSync(file)) return null;
    const partial = `${file}.partial`;
    try {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      fs.rmSync(partial, { force: true }); // left by a copy that was interrupted
      this.db.prepare('VACUUM INTO ?').run(partial);
      fs.chmodSync(partial, 0o600);
      fs.renameSync(partial, file);
      for (const old of this.list().slice(this.keep)) fs.rmSync(path.join(this.dir, old.name), { force: true });
      this.lastError = '';
      return name;
    } catch (e) {
      this.lastError = e.message;
      console.warn(`  ! The daily backup failed: ${e.message}`);
      return null;
    }
  }
}
