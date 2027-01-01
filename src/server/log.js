// The log file: a copy of everything CYPHER-Risk prints. Past 10 MB it is renamed to .old, also in the middle of a
// run, because a service runs for months.
import fs from 'node:fs';
import path from 'node:path';

export class LogFile {
  constructor(file, { max = 10 * 1024 * 1024 } = {}) {
    this.file = file;
    this.max = max;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.size = fs.existsSync(file) ? fs.statSync(file).size : 0;
  }
  write(text) {
    const line = `${new Date().toISOString()} ${text}\n`;
    try {
      if (this.size > this.max) {
        fs.renameSync(this.file, `${this.file}.old`);
        this.size = 0;
      }
      fs.appendFileSync(this.file, line);
      this.size += Buffer.byteLength(line);
    } catch {
      /* the log must never stop CYPHER-Risk */
    }
  }
}
