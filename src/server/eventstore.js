// Storage of the event log, the log servers and the asset platforms: the methods are added to Store (db.js).
import crypto from 'node:crypto';
import { classify } from '../core/eventlog.js';

export const EVENT_SCHEMA = `
-- The event log is a chain: each row carries a fingerprint of itself and of the row before. 'head' is the last
-- row written and 'anchor' the last one deleted by the retention rule, so a missing row shows at either end.
CREATE TABLE IF NOT EXISTS log_state (
  key TEXT PRIMARY KEY,
  id INTEGER NOT NULL,
  hash TEXT NOT NULL
);
-- Log servers that receive the events, each with the last event it confirmed.
CREATE TABLE IF NOT EXISTS log_targets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  config TEXT NOT NULL DEFAULT '{}',
  cursor INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  last_sent TEXT,
  last_error TEXT,
  error_at TEXT,
  created_at TEXT NOT NULL
);
-- CMDB and ITSM platforms that fill an asset register, and their synchronizations.
CREATE TABLE IF NOT EXISTS asset_sources (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  config TEXT NOT NULL DEFAULT '{}',
  classes TEXT NOT NULL DEFAULT '[]',
  options TEXT NOT NULL DEFAULT '{}',
  every INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS asset_source_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT NOT NULL REFERENCES asset_sources(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  user_id TEXT,
  ok INTEGER,
  counts TEXT NOT NULL DEFAULT '{}',
  error TEXT
);
CREATE INDEX IF NOT EXISTS asset_source_runs_source ON asset_source_runs(source_id, id);
`;

const now = () => new Date().toISOString();
const parse = (s, fallback) => {
  try {
    return s ? JSON.parse(s) ?? fallback : fallback;
  } catch {
    return fallback;
  }
};

/** Fingerprint of an event and of everything before it (`prev`, the fingerprint of the previous event). */
export function eventHash(e, prev) {
  const fields = [prev, e.id, e.at, e.user_id, e.actor, e.ip, e.register_id, e.entity, e.entity_id, e.action, e.summary, e.category, e.severity, e.outcome, e.changes];
  return crypto.createHash('sha256').update(JSON.stringify(fields.map((x) => (x === null || x === undefined ? '' : String(x))))).digest('hex');
}

/** Adds the columns of 0.3.0 to a database made by an earlier version. */
export function migrateEvents(db, has) {
  // Where an asset comes from: the platform, its identity and page there, and whether it has gone from there.
  if (!has('assets', 'source_id')) {
    for (const c of ['source_id TEXT', 'source_key TEXT', "source_url TEXT NOT NULL DEFAULT ''", 'source_seen TEXT', 'source_missing INTEGER NOT NULL DEFAULT 0', "source_data TEXT NOT NULL DEFAULT '{}'"]) db.exec(`ALTER TABLE assets ADD COLUMN ${c}`);
  }
  db.exec('CREATE INDEX IF NOT EXISTS assets_source ON assets(source_id, source_key)');
  // The event log: who (as named then), from where, what changed, and the chain of fingerprints.
  if (!has('audit', 'hash')) {
    db.exec('BEGIN');
    try {
      for (const c of ['actor TEXT', "ip TEXT NOT NULL DEFAULT ''", "category TEXT NOT NULL DEFAULT ''", "severity TEXT NOT NULL DEFAULT 'info'", "outcome TEXT NOT NULL DEFAULT 'success'", "changes TEXT NOT NULL DEFAULT ''", "hash TEXT NOT NULL DEFAULT ''"]) db.exec(`ALTER TABLE audit ADD COLUMN ${c}`);
      // What was recorded before is sealed as it stands today.
      const names = new Map(db.prepare('SELECT id, display_name FROM users').all().map((u) => [u.id, u.display_name]));
      const set = db.prepare('UPDATE audit SET actor = ?, category = ?, severity = ?, outcome = ?, hash = ? WHERE id = ?');
      let prev = '';
      let last = null;
      for (const row of db.prepare('SELECT * FROM audit ORDER BY id').all()) {
        const next = { ...row, actor: names.get(row.user_id) ?? null, ...classify(row.entity, row.action) };
        prev = eventHash(next, prev);
        set.run(next.actor, next.category, next.severity, next.outcome, prev, row.id);
        last = row.id;
      }
      if (last !== null) db.prepare("INSERT OR REPLACE INTO log_state (key, id, hash) VALUES ('head', ?, ?)").run(last, prev);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS audit_at ON audit(at)');
}

const event = (a) => ({ ...a, changes: parse(a.changes, []) });
const target = (x) => (x ? { ...x, enabled: Boolean(x.enabled), config: parse(x.config, {}) } : null);
const source = (x) => (x ? { ...x, enabled: Boolean(x.enabled), config: parse(x.config, {}), classes: parse(x.classes, []), options: parse(x.options, {}) } : null);
const EXACT = ['category', 'severity', 'entity', 'action', 'outcome', 'user_id', 'register_id'];
const SEARCHED = ['summary', 'actor', 'ip', 'entity_id', 'action', 'changes'];

function eventFilter(f = {}) {
  const where = [];
  const args = [];
  for (const k of EXACT) {
    if (!f[k]) continue;
    where.push(`a.${k} = ?`);
    args.push(f[k]);
  }
  if (f.from) where.push('a.at >= ?') && args.push(f.from);
  if (f.to) where.push('a.at < ?') && args.push(f.to);
  if (f.q) {
    const like = `%${String(f.q).replace(/[\\%_]/g, '\\$&')}%`;
    where.push(`(${SEARCHED.map((c) => `a.${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
    args.push(...SEARCHED.map(() => like));
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', args };
}

/** Methods of Store. `this.db` is the database; `this.requestIp()` gives the caller's address. */
export const eventMethods = {
  // ----- event log -----
  /** Records an action. `changes`: [{ field, from, to }]. `onAudit(id)` is told, once the event is stored. */
  audit({ userId = null, registerId = null, entity, entityId, action, summary = '', changes = null }) {
    const row = {
      at: now(),
      user_id: userId ?? null,
      actor: userId ? this.db.prepare('SELECT display_name FROM users WHERE id = ?').get(userId)?.display_name ?? null : null,
      ip: this.requestIp?.() ?? '',
      register_id: registerId ?? null,
      entity,
      entity_id: entityId ?? null,
      action,
      summary: String(summary ?? '').slice(0, 2000),
      ...classify(entity, action),
      changes: changes?.length ? JSON.stringify(changes) : '',
    };
    const id = Number(
      this.db
        .prepare('INSERT INTO audit (at, user_id, actor, ip, register_id, entity, entity_id, action, summary, category, severity, outcome, changes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(row.at, row.user_id, row.actor, row.ip, row.register_id, row.entity, row.entity_id, row.action, row.summary, row.category, row.severity, row.outcome, row.changes).lastInsertRowid,
    );
    const hash = eventHash({ id, ...row }, this.logState('head')?.hash ?? '');
    this.db.prepare('UPDATE audit SET hash = ? WHERE id = ?').run(hash, id);
    this.setLogState('head', id, hash);
    this.onAudit?.(id);
  },
  listAudit({ registerId = null, limit = 200 } = {}) {
    const sql = `SELECT a.*, COALESCE(a.actor, u.display_name) AS user_name FROM audit a LEFT JOIN users u ON u.id = a.user_id
      ${registerId ? 'WHERE a.register_id = ?' : ''} ORDER BY a.id DESC LIMIT ?`;
    return (registerId ? this.db.prepare(sql).all(registerId, limit) : this.db.prepare(sql).all(limit)).map(event);
  },
  logState(key) {
    return this.db.prepare('SELECT id, hash FROM log_state WHERE key = ?').get(key) ?? null;
  },
  setLogState(key, id, hash) {
    this.db.prepare('INSERT INTO log_state (key, id, hash) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET id = excluded.id, hash = excluded.hash').run(key, id, hash);
  },
  lastEventId() {
    return this.logState('head')?.id ?? 0;
  },
  eventsAfter(id, limit = 500) {
    return this.db.prepare('SELECT a.*, r.name AS register_name FROM audit a LEFT JOIN registers r ON r.id = a.register_id WHERE a.id > ? ORDER BY a.id LIMIT ?').all(id, limit).map(event);
  },
  /** A page of the event log, newest first, with the total. */
  findEvents(f, { limit = 50, offset = 0 } = {}) {
    const { sql, args } = eventFilter(f);
    return {
      total: this.db.prepare(`SELECT COUNT(*) AS n FROM audit a ${sql}`).get(...args).n,
      items: this.db.prepare(`SELECT a.*, r.name AS register_name FROM audit a LEFT JOIN registers r ON r.id = a.register_id ${sql} ORDER BY a.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset).map(event),
    };
  },
  /** Counts per hour or day (of a reader `offset` minutes ahead of UTC) and severity, and per category, for the chart above the list. */
  countEvents(f, by = 'day', offset = 0) {
    const { sql, args } = eventFilter(f);
    return {
      buckets: this.db.prepare(`SELECT strftime('${by === 'hour' ? '%Y-%m-%dT%H' : '%Y-%m-%d'}', a.at, '${Math.trunc(offset)} minutes') AS t, a.severity, COUNT(*) AS n FROM audit a ${sql} GROUP BY 1, 2 ORDER BY 1`).all(...args),
      categories: this.db.prepare(`SELECT a.category AS id, COUNT(*) AS n FROM audit a ${sql} GROUP BY 1`).all(...args),
    };
  },
  /** Recomputes the fingerprints. { ok, checked } or { ok: false, broken: id, reason: 'changed' | 'missing' }. */
  verifyEvents() {
    let prev = this.logState('anchor')?.hash ?? '';
    let checked = 0;
    let last = null;
    for (const row of this.db.prepare('SELECT * FROM audit ORDER BY id').iterate()) {
      const hash = eventHash(row, prev);
      if (hash !== row.hash) return { ok: false, checked, broken: row.id, at: row.at, reason: 'changed' };
      prev = hash;
      last = row.id;
      checked++;
    }
    const head = this.logState('head');
    if (head && (head.id !== last || head.hash !== prev)) return { ok: false, checked, broken: head.id, at: null, reason: 'missing' };
    return { ok: true, checked, hash: prev };
  },
  /** Deletes the events recorded before `before`, up to `maxId`. The chain then starts after the last one deleted. */
  purgeEvents(before, maxId) {
    const last = this.db.prepare('SELECT id, hash FROM audit WHERE at < ? AND id <= ? ORDER BY id DESC LIMIT 1').get(before, maxId);
    if (!last) return 0;
    const n = Number(this.db.prepare('DELETE FROM audit WHERE id <= ?').run(last.id).changes);
    this.setLogState('anchor', last.id, last.hash);
    return n;
  },

  // ----- log servers -----
  listLogTargets() {
    return this.db.prepare('SELECT * FROM log_targets ORDER BY created_at').all().map(target);
  },
  getLogTarget(id) {
    return target(this.db.prepare('SELECT * FROM log_targets WHERE id = ?').get(id));
  },
  saveLogTarget(x) {
    this.db
      .prepare(
        `INSERT INTO log_targets (id, kind, name, enabled, config, cursor, created_at) VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, enabled = excluded.enabled, config = excluded.config, cursor = excluded.cursor, failures = 0, last_error = NULL, error_at = NULL`,
      )
      .run(x.id, x.kind, x.name, x.enabled ? 1 : 0, JSON.stringify(x.config), x.cursor ?? 0, x.created_at ?? now());
    return this.getLogTarget(x.id);
  },
  markLogTarget(id, { cursor, sent = 0, error = null }) {
    if (error) this.db.prepare('UPDATE log_targets SET failures = failures + 1, last_error = ?, error_at = ? WHERE id = ?').run(error, now(), id);
    else this.db.prepare('UPDATE log_targets SET cursor = MAX(cursor, ?), sent = sent + ?, failures = 0, last_error = NULL, error_at = NULL, last_sent = CASE WHEN ? > 0 THEN ? ELSE last_sent END WHERE id = ?').run(cursor, sent, sent, now(), id);
  },
  deleteLogTarget(id) {
    return this.db.prepare('DELETE FROM log_targets WHERE id = ?').run(id).changes > 0;
  },

  // ----- asset platforms -----
  listAssetSources(registerId = null) {
    return (registerId ? this.db.prepare('SELECT * FROM asset_sources WHERE register_id = ? ORDER BY created_at').all(registerId) : this.db.prepare('SELECT * FROM asset_sources ORDER BY created_at').all()).map(source);
  },
  getAssetSource(id) {
    return source(this.db.prepare('SELECT * FROM asset_sources WHERE id = ?').get(id));
  },
  saveAssetSource(x, userId = null) {
    const t = now();
    this.db
      .prepare(
        `INSERT INTO asset_sources (id, register_id, kind, name, enabled, config, classes, options, every, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, enabled = excluded.enabled, config = excluded.config, classes = excluded.classes, options = excluded.options, every = excluded.every, updated_at = excluded.updated_at`,
      )
      .run(x.id, x.register_id, x.kind, x.name, x.enabled ? 1 : 0, JSON.stringify(x.config), JSON.stringify(x.classes), JSON.stringify(x.options ?? {}), x.every ?? 0, userId, t, t);
    return this.getAssetSource(x.id);
  },
  /** The assets stay: they only stop being tied to the platform. */
  deleteAssetSource(id) {
    this.db.prepare("UPDATE assets SET source_id = NULL, source_key = NULL, source_url = '', source_seen = NULL, source_missing = 0, source_data = '{}' WHERE source_id = ?").run(id);
    return this.db.prepare('DELETE FROM asset_sources WHERE id = ?').run(id).changes > 0;
  },
  startSourceRun(sourceId, userId = null) {
    return Number(this.db.prepare('INSERT INTO asset_source_runs (source_id, started_at, user_id) VALUES (?,?,?)').run(sourceId, now(), userId).lastInsertRowid);
  },
  endSourceRun(id, { ok, counts = {}, error = null }) {
    this.db.prepare('UPDATE asset_source_runs SET finished_at = ?, ok = ?, counts = ?, error = ? WHERE id = ?').run(now(), ok ? 1 : 0, JSON.stringify(counts), error, id);
    const sourceId = this.db.prepare('SELECT source_id FROM asset_source_runs WHERE id = ?').get(id)?.source_id;
    // The last 50 are enough to see what happens.
    this.db.prepare('DELETE FROM asset_source_runs WHERE source_id = ? AND id NOT IN (SELECT id FROM asset_source_runs WHERE source_id = ? ORDER BY id DESC LIMIT 50)').run(sourceId, sourceId);
  },
  listSourceRuns(sourceId, limit = 20) {
    return this.db
      .prepare('SELECT x.*, u.display_name AS user_name FROM asset_source_runs x LEFT JOIN users u ON u.id = x.user_id WHERE source_id = ? ORDER BY x.id DESC LIMIT ?')
      .all(sourceId, limit)
      .map((x) => ({ ...x, ok: x.ok === null ? null : Boolean(x.ok), counts: parse(x.counts, {}) }));
  },
  /** Ties an asset to an item of a platform, seen there at `at`. `data`: what the platform said about it. */
  tieAsset(assetId, { sourceId, key, url = '', at = now(), missing = 0, data = {} }) {
    this.db.prepare('UPDATE assets SET source_id = ?, source_key = ?, source_url = ?, source_seen = ?, source_missing = ?, source_data = ? WHERE id = ?').run(sourceId, key, url, at, missing ? 1 : 0, JSON.stringify(data), assetId);
  },
  setAssetSourceData(assetId, data) {
    this.db.prepare('UPDATE assets SET source_data = ? WHERE id = ?').run(JSON.stringify(data), assetId);
  },
  markAssetMissing(assetId) {
    this.db.prepare('UPDATE assets SET source_missing = 1 WHERE id = ?').run(assetId);
  },
};
