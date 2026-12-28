// Evidence files: kept in the evidence folder of the data folder, under a random name. They are only ever sent
// back as downloads, never shown by the browser, whatever they contain.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from './workstore.js';

export const MAX_EVIDENCE = 10 * 1024 * 1024;
const DAY = 86400_000;

export class Evidence {
  constructor({ store, dataDir }) {
    this.store = store;
    this.dir = path.join(dataDir, 'evidence');
  }
  #file(id) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Bad evidence id');
    return path.join(this.dir, id);
  }
  add(buf, meta) {
    const id = crypto.randomUUID();
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(this.#file(id), buf, { mode: 0o600 });
    try {
      return this.store.addEvidence({ ...meta, id, size: buf.length, sha256: sha256(buf) });
    } catch (e) {
      fs.rmSync(this.#file(id), { force: true });
      throw e;
    }
  }
  /** Keeps a file that is described elsewhere (certificates of suppliers): { id, size, sha256 }. */
  keep(buf) {
    const id = crypto.randomUUID();
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(this.#file(id), buf, { mode: 0o600 });
    return { id, size: buf.length, sha256: sha256(buf) };
  }
  forget(id) {
    fs.rmSync(this.#file(id), { force: true });
  }
  /** { data, intact }, or null when the file is no longer there. */
  read(e) {
    try {
      const data = fs.readFileSync(this.#file(e.id));
      return { data, intact: sha256(data) === e.sha256 };
    } catch {
      return null;
    }
  }
  remove(id) {
    this.store.removeEvidence(id);
    fs.rmSync(this.#file(id), { force: true });
  }
  /** Deletes the files nothing refers to any more. A week's delay leaves time to restore a backup. */
  clean() {
    if (!fs.existsSync(this.dir)) return;
    const used = this.store.evidenceInUse();
    for (const name of fs.readdirSync(this.dir)) {
      if (!/^[0-9a-f-]{36}$/.test(name) || used.has(name)) continue;
      const file = path.join(this.dir, name);
      if (Date.now() - fs.statSync(file).mtimeMs > 7 * DAY) fs.rmSync(file, { force: true });
    }
  }
}
