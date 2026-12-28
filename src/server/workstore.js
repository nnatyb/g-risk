// What surrounds the risks of a register: compliance answers, evidence files, risk indicators, frozen versions
// and the reminders already sent. Methods of Store (db.js).
import crypto from 'node:crypto';

export const WORK_SCHEMA = `
-- Answers about a framework. kind 'item': ref is "<framework>|<item>"; kind 'control': ref is a control of the library.
CREATE TABLE IF NOT EXISTS compliance (
  register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (register_id, kind, ref)
);
-- Evidence: the files themselves are in the evidence folder of the data folder, named by id.
-- kind 'action': ref is "<risk>:<action>"; 'risk': a risk; 'control' and 'item': as in compliance.
CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS evidence_target ON evidence(register_id, kind, ref);
CREATE TABLE IF NOT EXISTS indicators (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
  risk_id TEXT REFERENCES risks(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  owner_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS indicators_register ON indicators(register_id);
CREATE TABLE IF NOT EXISTS indicator_values (
  indicator_id TEXT NOT NULL REFERENCES indicators(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  value REAL NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (indicator_id, day)
);
-- A register as it stood on a day, with a fingerprint of its content.
CREATE TABLE IF NOT EXISTS register_versions (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  doc TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  risks INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS register_versions_register ON register_versions(register_id, created_at);
CREATE TABLE IF NOT EXISTS reminders (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
`;

export function migrateWork(db, has) {
  // Texts of a risk in the other language: { fr: { title, data: { field: text }, plan } }.
  if (!has('risks', 'translations')) db.exec("ALTER TABLE risks ADD COLUMN translations TEXT NOT NULL DEFAULT '{}'");
  widen(db, 'register_members', "'viewer', 'contributor', 'editor', 'owner'", "'viewer', 'approver', 'contributor', 'editor', 'owner'");
  widen(db, 'identity_providers', "'ldap', 'oidc'", "'ldap', 'oidc', 'saml'");
}

/** Allows more values in a column: SQLite cannot change a CHECK, so the table is copied into a new one. */
function widen(db, table, from, to) {
  const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table).sql;
  if (!sql.includes(`(${from})`)) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(sql.replace(`(${from})`, `(${to})`).replace(table, `${table}_wider`));
    db.exec(`INSERT INTO ${table}_wider SELECT * FROM ${table}; DROP TABLE ${table}; ALTER TABLE ${table}_wider RENAME TO ${table};`);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const now = () => new Date().toISOString();
const parse = (s, fallback = {}) => {
  try {
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
};
export const sha256 = (x) => crypto.createHash('sha256').update(x).digest('hex');

const indicator = (x) => (x ? { ...parse(x.data), id: x.id, register_id: x.register_id, risk_id: x.risk_id, name: x.name, owner_id: x.owner_id, created_at: x.created_at } : null);

export const workMethods = {
  // ----- compliance -----
  listCompliance(registerId) {
    return this.db.prepare('SELECT * FROM compliance WHERE register_id = ?').all(registerId).map((x) => ({ ...x, data: parse(x.data) }));
  },
  /** Saves an answer; null removes it. */
  saveCompliance(registerId, kind, ref, data, userId = null, at = now()) {
    if (!data) return this.db.prepare('DELETE FROM compliance WHERE register_id = ? AND kind = ? AND ref = ?').run(registerId, kind, ref);
    return this.db.prepare('INSERT OR REPLACE INTO compliance (register_id, kind, ref, data, updated_by, updated_at) VALUES (?,?,?,?,?,?)').run(registerId, kind, ref, JSON.stringify(data), userId, at);
  },

  // ----- evidence -----
  listEvidence(registerId, kind = null) {
    return this.db
      .prepare('SELECT e.*, u.display_name AS by_name FROM evidence e LEFT JOIN users u ON u.id = e.created_by WHERE e.register_id = ?1 AND (?2 IS NULL OR e.kind = ?2) ORDER BY e.created_at')
      .all(registerId, kind);
  },
  getEvidence(id) {
    return this.db.prepare('SELECT * FROM evidence WHERE id = ?').get(id) ?? null;
  },
  addEvidence(e) {
    this.db.prepare('INSERT INTO evidence (id, register_id, kind, ref, name, size, sha256, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(e.id, e.register_id, e.kind, e.ref, e.name, e.size, e.sha256, e.note ?? '', e.created_by ?? null, now());
    return this.getEvidence(e.id);
  },
  removeEvidence(id) {
    this.db.prepare('DELETE FROM evidence WHERE id = ?').run(id);
  },
  /** Forgets the evidence of registers and risks that no longer exist; returns the ids still in use. */
  evidenceInUse() {
    this.db.exec(`DELETE FROM evidence WHERE register_id NOT IN (SELECT id FROM registers)
      OR (kind = 'risk' AND ref NOT IN (SELECT id FROM risks))
      OR (kind = 'action' AND substr(ref, 1, instr(ref, ':') - 1) NOT IN (SELECT id FROM risks))`);
    return new Set([...this.db.prepare('SELECT id FROM evidence').all().map((x) => x.id), ...this.supplierFiles()]);
  },

  // ----- indicators -----
  listIndicators(registerId, { values = 60 } = {}) {
    const recent = this.db.prepare('SELECT v.day, v.value, v.note, u.display_name AS by_name FROM indicator_values v LEFT JOIN users u ON u.id = v.created_by WHERE v.indicator_id = ? ORDER BY v.day DESC LIMIT ?');
    return this.db
      .prepare('SELECT * FROM indicators WHERE register_id = ? ORDER BY name COLLATE NOCASE')
      .all(registerId)
      .map((x) => ({ ...indicator(x), values: recent.all(x.id, values).reverse() }));
  },
  getIndicator(id) {
    return indicator(this.db.prepare('SELECT * FROM indicators WHERE id = ?').get(id));
  },
  saveIndicator({ id, register_id, risk_id, name, owner_id, created_at, ...data }) {
    this.db
      .prepare('INSERT INTO indicators (id, register_id, risk_id, name, data, owner_id, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET risk_id = excluded.risk_id, name = excluded.name, data = excluded.data, owner_id = excluded.owner_id')
      .run(id, register_id, risk_id ?? null, name, JSON.stringify(data), owner_id ?? null, created_at ?? now());
    return this.getIndicator(id);
  },
  deleteIndicator(id) {
    this.db.prepare('DELETE FROM indicators WHERE id = ?').run(id);
  },
  saveIndicatorValue(id, { day, value, note = '' }, userId = null) {
    this.db.prepare('INSERT OR REPLACE INTO indicator_values (indicator_id, day, value, note, created_by, created_at) VALUES (?,?,?,?,?,?)').run(id, day, value, note, userId, now());
  },
  deleteIndicatorValue(id, day) {
    return this.db.prepare('DELETE FROM indicator_values WHERE indicator_id = ? AND day = ?').run(id, day).changes > 0;
  },
  lastIndicatorValue(id, before = '9999') {
    return this.db.prepare('SELECT day, value FROM indicator_values WHERE indicator_id = ? AND day < ? ORDER BY day DESC LIMIT 1').get(id, before) ?? null;
  },

  // ----- frozen versions -----
  listVersions(registerId) {
    return this.db.prepare('SELECT v.id, v.name, v.note, v.sha256, v.risks, v.created_by, v.created_at, u.display_name AS by_name FROM register_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.register_id = ? ORDER BY v.created_at DESC').all(registerId);
  },
  /** A version with its content and whether the content still has the fingerprint it was saved with. */
  getVersion(id) {
    const v = this.db.prepare('SELECT * FROM register_versions WHERE id = ?').get(id);
    return v ? { ...v, intact: sha256(v.doc) === v.sha256, text: v.doc, doc: parse(v.doc, null) } : null;
  },
  saveVersion({ id = crypto.randomUUID(), register_id, name, note = '', doc, created_by = null, created_at = now() }) {
    const text = typeof doc === 'string' ? doc : JSON.stringify(doc);
    this.db.prepare('INSERT OR IGNORE INTO register_versions (id, register_id, name, note, doc, sha256, risks, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, register_id, name, note, text, sha256(text), parse(text, {}).risks?.length ?? 0, created_by, created_at);
    return id;
  },
  deleteVersion(id) {
    this.db.prepare('DELETE FROM register_versions WHERE id = ?').run(id);
  },

  // ----- backups -----
  evidenceRows(registerId) {
    return this.db.prepare('SELECT * FROM evidence WHERE register_id = ?').all(registerId);
  },
  /** Evidence of a register that is being replaced by its backup: the files are still here. */
  restoreEvidence(rows) {
    const add = this.db.prepare('INSERT OR IGNORE INTO evidence (id, register_id, kind, ref, name, size, sha256, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
    for (const e of rows) add.run(e.id, e.register_id, e.kind, e.ref, e.name, e.size, e.sha256, e.note, e.created_by, e.created_at);
  },
  /** All of this for one register, as a backup holds it. Evidence files stay in the data folder. */
  workOf(registerId) {
    return {
      compliance: this.listCompliance(registerId).map(({ kind, ref, data, updated_by, updated_at }) => ({ kind, ref, data, updated_by, updated_at })),
      indicators: this.listIndicators(registerId, { values: 100000 }),
      versions: this.db.prepare('SELECT id, name, note, doc, created_by, created_at FROM register_versions WHERE register_id = ?').all(registerId),
    };
  },
  /** known(id): the account here for an account of the backup. */
  restoreWork(registerId, w, known = (id) => id) {
    const list = (x) => (Array.isArray(x) ? x : []);
    for (const c of list(w.compliance)) if (['item', 'control'].includes(c?.kind) && c.ref && c.data && typeof c.data === 'object') this.saveCompliance(registerId, c.kind, String(c.ref).slice(0, 140), c.data, known(c.updated_by), String(c.updated_at || now()));
    for (const i of list(w.indicators)) {
      if (!i?.id || !i.name || this.getIndicator(i.id)) continue;
      const { values, by_name, ...rest } = i;
      const risk = i.risk_id && this.db.prepare('SELECT 1 AS x FROM risks WHERE id = ? AND register_id = ?').get(i.risk_id, registerId);
      this.saveIndicator({ ...rest, register_id: registerId, risk_id: risk ? i.risk_id : null, owner_id: known(i.owner_id) });
      for (const v of list(values)) if (/^\d{4}-\d{2}-\d{2}$/.test(v?.day ?? '') && Number.isFinite(v.value)) this.saveIndicatorValue(i.id, { day: v.day, value: v.value, note: String(v.note ?? '').slice(0, 500) }, null);
    }
    for (const v of list(w.versions)) if (v?.id && v.name && typeof v.doc === 'string' && parse(v.doc, null)?.methodology) this.saveVersion({ id: v.id, register_id: registerId, name: String(v.name).slice(0, 120), note: String(v.note ?? ''), doc: v.doc, created_by: known(v.created_by), created_at: String(v.created_at || now()) });
  },

  // ----- reminders -----
  remindedAt(userId, key) {
    return this.db.prepare('SELECT sent_at FROM reminders WHERE user_id = ? AND key = ?').get(userId, key)?.sent_at ?? null;
  },
  setReminded(userId, key) {
    this.db.prepare('INSERT OR REPLACE INTO reminders (user_id, key, sent_at) VALUES (?,?,?)').run(userId, key, now());
  },
  forgetReminders(before) {
    this.db.prepare('DELETE FROM reminders WHERE sent_at < ?').run(before);
  },

  // ----- texts in the other language -----
  saveTranslations(riskId, translations) {
    this.db.prepare('UPDATE risks SET translations = ? WHERE id = ?').run(JSON.stringify(translations ?? {}), riskId);
  },
};
