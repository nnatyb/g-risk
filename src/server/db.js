// Local SQLite storage using Node's built-in driver (no native modules to install).
import { DatabaseSync } from 'node:sqlite';
import { changesBetween } from '../core/eventlog.js';
import { EVENT_SCHEMA, migrateEvents, eventMethods } from './eventstore.js';
import { SUPPLIER_SCHEMA, supplierMethods } from './supplierstore.js';
import { HUB_SCHEMA } from './hub.js';
import { WORK_SCHEMA, migrateWork, workMethods } from './workstore.js';
import fs from 'node:fs';
import path from 'node:path';
import { adoptDatabase, databaseFile, modernStoredSettings } from './legacy.js';
import { Msg, reviveMsg } from '../core/i18n.js';
import { StartProblem } from './startup.js';

// Format of the database, kept in it (PRAGMA user_version). Raise it by one with a change that an earlier version could
// not live with: that version then refuses to open the data instead of damaging it. 0: before version 0.2.
export const DATA_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS methodologies (
  id TEXT PRIMARY KEY,
  doc TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS registers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  scope TEXT DEFAULT '',
  owner TEXT DEFAULT '',
  methodology_id TEXT NOT NULL,
  methodology TEXT NOT NULL,
  summary TEXT DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS risks (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
  ref TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  owner TEXT DEFAULT '',
  owner_id TEXT,
  stage TEXT DEFAULT '',
  review_date TEXT DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}',
  inherent TEXT NOT NULL DEFAULT '{}',
  residual TEXT NOT NULL DEFAULT '{}',
  treatment TEXT NOT NULL DEFAULT '{}',
  inherent_result TEXT,
  residual_result TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS risks_register ON risks(register_id);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT DEFAULT '' COLLATE NOCASE,
  display_name TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'local',
  external_id TEXT,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  role_source TEXT NOT NULL DEFAULT 'manual',
  mfa_secret TEXT,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  disabled INTEGER NOT NULL DEFAULT 0,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_login TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS users_external ON users(source, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  description TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'manual',
  PRIMARY KEY (group_id, user_id)
);
CREATE TABLE IF NOT EXISTS register_members (
  register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
  principal_type TEXT NOT NULL CHECK (principal_type IN ('user', 'group')),
  principal_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('viewer', 'approver', 'contributor', 'editor', 'owner')),
  PRIMARY KEY (register_id, principal_type, principal_id)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT, user_agent TEXT,
  mfa_pending INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS identity_providers (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('ldap', 'oidc', 'saml')),
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  config TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
  risk_id TEXT REFERENCES risks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  edited_at TEXT
);
CREATE INDEX IF NOT EXISTS comments_target ON comments(register_id, risk_id);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  link TEXT,
  actor_id TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, read);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  user_id TEXT,
  provider TEXT, model TEXT, purpose TEXT,
  request TEXT, response TEXT,
  ok INTEGER, ms INTEGER
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  user_id TEXT,
  register_id TEXT,
  entity TEXT, entity_id TEXT, action TEXT, summary TEXT
);
CREATE INDEX IF NOT EXISTS audit_register ON audit(register_id, id);

-- Asset registers are rows of "registers" with kind = 'asset' (they share sharing, discussion and activity).
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
  ref TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'supporting',
  description TEXT DEFAULT '',
  owner TEXT DEFAULT '',
  owner_id TEXT,
  custodian TEXT DEFAULT '',
  location TEXT DEFAULT '',
  classification TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  tags TEXT DEFAULT '',
  valuation TEXT NOT NULL DEFAULT '{}',
  data TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assets_register ON assets(register_id);
-- "asset_id relies on supported_by", e.g. a payment process relies on the payments application.
CREATE TABLE IF NOT EXISTS asset_supports (
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  supported_by TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  PRIMARY KEY (asset_id, supported_by)
);
CREATE TABLE IF NOT EXISTS risk_assets (
  risk_id TEXT NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  PRIMARY KEY (risk_id, asset_id)
);
CREATE INDEX IF NOT EXISTS risk_assets_asset ON risk_assets(asset_id);

-- Vulnerabilities imported from public feeds (NVD, CISA KEV, OSV…) or a scanner export, for the whole organization.
CREATE TABLE IF NOT EXISTS vulns (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL DEFAULT '',
  cvss REAL,
  published TEXT NOT NULL DEFAULT '',
  updated TEXT NOT NULL DEFAULT '',
  kev INTEGER NOT NULL DEFAULT 0,
  ransomware INTEGER NOT NULL DEFAULT 0,
  fix TEXT NOT NULL DEFAULT '',
  due TEXT NOT NULL DEFAULT '',
  refs TEXT NOT NULL DEFAULT '[]',
  cwe TEXT NOT NULL DEFAULT '[]',
  first_seen TEXT NOT NULL,
  import_id INTEGER
);
CREATE TABLE IF NOT EXISTS vuln_affected (
  vuln_id TEXT NOT NULL REFERENCES vulns(id) ON DELETE CASCADE,
  vendor TEXT NOT NULL DEFAULT '',
  product TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '',
  start TEXT NOT NULL DEFAULT '',
  start_incl INTEGER NOT NULL DEFAULT 1,
  end TEXT NOT NULL DEFAULT '',
  end_incl INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS vuln_affected_vuln ON vuln_affected(vuln_id);
CREATE INDEX IF NOT EXISTS vuln_affected_vendor ON vuln_affected(vendor, product);
CREATE INDEX IF NOT EXISTS vuln_affected_product ON vuln_affected(product);
CREATE TABLE IF NOT EXISTS vuln_imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  user_id TEXT,
  file TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT '',
  added INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL DEFAULT 0,
  unchanged INTEGER NOT NULL DEFAULT 0,
  risks INTEGER NOT NULL DEFAULT 0
);
-- Personal preferences (the dashboard layout) and daily counts of each register for the trend.
CREATE TABLE IF NOT EXISTS user_prefs (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
CREATE TABLE IF NOT EXISTS risk_snapshots (
  day TEXT NOT NULL,
  register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
  counts TEXT NOT NULL,
  PRIMARY KEY (day, register_id)
);
-- What people decided about a weakness or vulnerability of an asset linked to a risk.
-- key: 'wk:<catalog id>' or 'vuln:<CVE…>'. status: new (found by an import, not reviewed yet), confirmed,
-- fixed, dismissed (does not apply).
CREATE TABLE IF NOT EXISTS risk_weaknesses (
  risk_id TEXT NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  note TEXT NOT NULL DEFAULT '',
  added_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (risk_id, asset_id, key)
);
`;

export function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const adopted = adoptDatabase(dataDir);
  const db = new DatabaseSync(databaseFile(dataDir));
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    const found = db.prepare('PRAGMA user_version').get().user_version;
    if (found > DATA_VERSION) throw new StartProblem('dataNewer', { found, known: DATA_VERSION });
    // A damaged file is found now rather than in the middle of someone's work. Very large ones would take too long.
    if (fs.statSync(databaseFile(dataDir)).size < 256 * 1024 * 1024) {
      const state = Object.values(db.prepare('PRAGMA quick_check(1)').get())[0];
      if (state !== 'ok') throw new StartProblem('dataDamaged', { detail: state });
    }
    prepare(db, adopted);
    if (found !== DATA_VERSION) db.exec(`PRAGMA user_version = ${DATA_VERSION}`);
  } catch (e) {
    db.close(); // so that the file can be moved or replaced
    throw e;
  }
  return db;
}

function prepare(db, adopted) {
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  db.exec(EVENT_SCHEMA);
  db.exec(WORK_SCHEMA);
  db.exec(SUPPLIER_SCHEMA);
  db.exec(HUB_SCHEMA);
  migrate(db);
  if (adopted) modernStoredSettings(db);
}

// Columns added after the first release. Each runs once; existing data is kept.
function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS api_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    hash TEXT NOT NULL UNIQUE,
    hint TEXT NOT NULL,
    scope TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_used TEXT, last_ip TEXT
  )`);
  const has = (table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
  if (!has('users', 'lang')) db.exec('ALTER TABLE users ADD COLUMN lang TEXT');
  if (!has('notifications', 'title_i18n')) db.exec('ALTER TABLE notifications ADD COLUMN title_i18n TEXT');
  // Asset registers (kind = 'asset'), their settings, and the asset register a risk register works from.
  if (!has('registers', 'kind')) db.exec("ALTER TABLE registers ADD COLUMN kind TEXT NOT NULL DEFAULT 'risk'");
  if (!has('registers', 'config')) db.exec("ALTER TABLE registers ADD COLUMN config TEXT NOT NULL DEFAULT '{}'");
  if (!has('registers', 'asset_register_id')) db.exec('ALTER TABLE registers ADD COLUMN asset_register_id TEXT');
  // Risk category, the library scenario it came from and its risk source.
  if (!has('risks', 'meta')) db.exec("ALTER TABLE risks ADD COLUMN meta TEXT NOT NULL DEFAULT '{}'");
  // The analysis map of a risk: assets, vulnerabilities, threats and consequences selected, votes and remarks.
  // Acceptance above appetite: request, reason, date and approval (src/core/acceptance.js).
  if (!has('risks', 'acceptance')) db.exec("ALTER TABLE risks ADD COLUMN acceptance TEXT NOT NULL DEFAULT '{}'");
  if (!has('risks', 'analysis')) db.exec("ALTER TABLE risks ADD COLUMN analysis TEXT NOT NULL DEFAULT '{}'");
  // Technology of an asset (platform, vendor, product, version, CPE), to find its weaknesses and vulnerabilities.
  if (!has('assets', 'tech')) db.exec("ALTER TABLE assets ADD COLUMN tech TEXT NOT NULL DEFAULT '{}'");
  migrateEvents(db, has);
  migrateWork(db, has);
  // Whether a custom methodology is offered to everyone, or only seen by its author and the registers that use it.
  if (!has('methodologies', 'shared')) db.exec('ALTER TABLE methodologies ADD COLUMN shared INTEGER NOT NULL DEFAULT 0');
  // Whether a person also receives their notifications by email (when the organization set up a mail server).
  if (!has('users', 'mfa_step')) db.exec('ALTER TABLE users ADD COLUMN mfa_step INTEGER NOT NULL DEFAULT 0'); // last two-step code used
  if (!has('users', 'notify_email')) db.exec('ALTER TABLE users ADD COLUMN notify_email INTEGER NOT NULL DEFAULT 1');
}

export const now = () => new Date().toISOString();
const parse = (s, fallback = null) => {
  if (s === null || s === undefined) return fallback;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
};

export class Store {
  constructor(db) {
    this.db = db;
  }

  tx(fn) {
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  // Events, log servers and asset platforms: see eventstore.js (added below).

  // ----- custom methodologies -----
  listMethodologies() {
    return this.db.prepare('SELECT doc FROM methodologies ORDER BY updated_at DESC').all().map((r) => parse(r.doc));
  }
  getMethodology(id) {
    const r = this.db.prepare('SELECT doc FROM methodologies WHERE id = ?').get(id);
    return r ? parse(r.doc) : null;
  }
  /** Author and sharing of the custom methodologies, or of one. */
  methodologyMeta(id = null) {
    return this.db.prepare('SELECT id, created_by, shared FROM methodologies WHERE ?1 IS NULL OR id = ?1').all(id);
  }
  shareMethodology(id, shared, userId = null) {
    this.db.prepare('UPDATE methodologies SET shared = ? WHERE id = ?').run(shared ? 1 : 0, id);
    this.audit({ userId, entity: 'methodology', entityId: id, action: shared ? 'share' : 'unshare', summary: this.getMethodology(id)?.name });
  }
  saveMethodology(doc, userId = null) {
    const t = now();
    doc.updatedAt = t;
    if (this.getMethodology(doc.id)) {
      this.db.prepare('UPDATE methodologies SET doc = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(doc), t, doc.id);
      this.audit({ userId, entity: 'methodology', entityId: doc.id, action: 'update', summary: doc.name });
    } else {
      doc.createdAt = t;
      this.db.prepare('INSERT INTO methodologies (id, doc, created_by, created_at, updated_at) VALUES (?,?,?,?,?)').run(doc.id, JSON.stringify(doc), userId, t, t);
      this.audit({ userId, entity: 'methodology', entityId: doc.id, action: 'create', summary: doc.name });
    }
    return doc;
  }
  deleteMethodology(id, userId = null) {
    const r = this.db.prepare('DELETE FROM methodologies WHERE id = ?').run(id);
    if (r.changes) this.audit({ userId, entity: 'methodology', entityId: id, action: 'delete' });
    return r.changes > 0;
  }

  // ----- registers -----
  // kind: 'risk' (risk registers) or 'asset' (asset registers).
  listRegisters(kind = 'risk') {
    return this.db
      .prepare(
        `SELECT r.id, r.name, r.description, r.owner, r.methodology_id, r.asset_register_id, r.created_at, r.updated_at,
                json_extract(r.methodology, '$.name') AS methodology_name,
                (SELECT COUNT(*) FROM risks k WHERE k.register_id = r.id) AS risk_count,
                (SELECT COUNT(*) FROM assets a WHERE a.register_id = r.id) AS asset_count,
                (SELECT COUNT(*) FROM registers x WHERE x.asset_register_id = r.id) AS linked_count
         FROM registers r WHERE r.kind = ? ORDER BY r.updated_at DESC`,
      )
      .all(kind);
  }
  getRegister(id) {
    const r = this.db.prepare('SELECT * FROM registers WHERE id = ?').get(id);
    return r ? { ...r, methodology: parse(r.methodology), config: parse(r.config, {}) } : null;
  }
  createRegister({ id, name, description = '', scope = '', owner = '', methodology = null, kind = 'risk', config = {}, assetRegisterId = null, userId = null }) {
    const t = now();
    this.db
      .prepare('INSERT INTO registers (id, name, description, scope, owner, methodology_id, methodology, kind, config, asset_register_id, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, name, description, scope, owner, methodology?.id ?? '', JSON.stringify(methodology ?? {}), kind, JSON.stringify(config ?? {}), assetRegisterId, userId, t, t);
    if (userId) this.setMember(id, 'user', userId, 'owner');
    this.audit({ userId, registerId: id, entity: kind === 'asset' ? 'asset-register' : 'register', entityId: id, action: 'create', summary: name });
    return this.getRegister(id);
  }
  updateRegister(id, fields, userId = null) {
    const cur = this.getRegister(id);
    if (!cur) return null;
    const next = { ...cur, ...fields };
    this.db
      .prepare('UPDATE registers SET name = ?, description = ?, scope = ?, owner = ?, summary = ?, config = ?, asset_register_id = ?, updated_at = ? WHERE id = ?')
      .run(next.name, next.description ?? '', next.scope ?? '', next.owner ?? '', next.summary ?? '', JSON.stringify(next.config ?? {}), next.asset_register_id ?? null, now(), id);
    this.audit({ userId, registerId: id, entity: cur.kind === 'asset' ? 'asset-register' : 'register', entityId: id, action: 'update', summary: Object.keys(fields).join(', ') });
    return this.getRegister(id);
  }
  /** The register's own copy of its methodology: currency and loss thresholds. */
  setRegisterMethodology(id, methodology, userId = null, summary = '') {
    this.db.prepare('UPDATE registers SET methodology = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(methodology), now(), id);
    this.audit({ userId, registerId: id, entity: 'register', entityId: id, action: 'update', summary });
    return this.getRegister(id);
  }
  deleteRegister(id, userId = null) {
    const cur = this.getRegister(id);
    const r = this.db.prepare('DELETE FROM registers WHERE id = ?').run(id);
    if (r.changes) {
      // Risk registers that worked from this asset register keep their risks, without the asset links.
      if (cur?.kind === 'asset') this.db.prepare('UPDATE registers SET asset_register_id = NULL WHERE asset_register_id = ?').run(id);
      this.audit({ userId, entity: cur?.kind === 'asset' ? 'asset-register' : 'register', entityId: id, action: 'delete', summary: cur?.name });
    }
    return r.changes > 0;
  }
  // Risk registers that work from an asset register.
  linkedRiskRegisters(assetRegisterId) {
    return this.db.prepare("SELECT id, name, methodology_id, json_extract(methodology, '$.name') AS methodology_name FROM registers WHERE kind = 'risk' AND asset_register_id = ? ORDER BY name").all(assetRegisterId);
  }
  touchRegister(id) {
    this.db.prepare('UPDATE registers SET updated_at = ? WHERE id = ?').run(now(), id);
  }

  // ----- register membership -----
  listMembers(registerId) {
    return this.db
      .prepare(
        `SELECT m.principal_type, m.principal_id, m.role,
           CASE m.principal_type WHEN 'user' THEN u.display_name ELSE g.name END AS name,
           CASE m.principal_type WHEN 'user' THEN u.email ELSE g.description END AS detail
         FROM register_members m
         LEFT JOIN users u ON m.principal_type = 'user' AND u.id = m.principal_id
         LEFT JOIN groups g ON m.principal_type = 'group' AND g.id = m.principal_id
         WHERE m.register_id = ? ORDER BY m.principal_type DESC, name`,
      )
      .all(registerId);
  }
  setMember(registerId, type, principalId, role) {
    this.db
      .prepare('INSERT INTO register_members (register_id, principal_type, principal_id, role) VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET role = excluded.role')
      .run(registerId, type, principalId, role);
  }
  removeMember(registerId, type, principalId) {
    return this.db.prepare('DELETE FROM register_members WHERE register_id = ? AND principal_type = ? AND principal_id = ?').run(registerId, type, principalId).changes > 0;
  }
  // Every register role that applies to a user, directly or through groups.
  memberRoles(userId) {
    return this.db
      .prepare(
        `SELECT register_id, role FROM register_members WHERE principal_type = 'user' AND principal_id = ?
         UNION ALL
         SELECT m.register_id, m.role FROM register_members m JOIN group_members gm ON gm.group_id = m.principal_id
         WHERE m.principal_type = 'group' AND gm.user_id = ?`,
      )
      .all(userId, userId);
  }
  // Users who can see a register (for notifications, mentions and live events).
  registerUserIds(registerId) {
    const active = new Set(this.db.prepare('SELECT id FROM users WHERE disabled = 0').all().map((u) => u.id));
    return this.db
      .prepare(
        `SELECT principal_id AS id FROM register_members WHERE register_id = ? AND principal_type = 'user'
         UNION SELECT gm.user_id FROM register_members m JOIN group_members gm ON gm.group_id = m.principal_id
         WHERE m.register_id = ? AND m.principal_type = 'group'
         UNION SELECT id FROM users WHERE role IN ('admin', 'auditor')`,
      )
      .all(registerId, registerId)
      .map((r) => r.id)
      .filter((id) => active.has(id));
  }

  // ----- risks -----
  #risk(r) {
    if (!r) return null;
    return {
      ...r,
      asset_ids: this.db.prepare('SELECT asset_id FROM risk_assets WHERE risk_id = ?').all(r.id).map((x) => x.asset_id),
      data: parse(r.data, {}),
      inherent: parse(r.inherent, {}),
      residual: parse(r.residual, {}),
      treatment: parse(r.treatment, {}),
      meta: parse(r.meta, {}),
      analysis: parse(r.analysis, {}),
      acceptance: parse(r.acceptance, {}),
      translations: parse(r.translations, {}),
      inherent_result: parse(r.inherent_result),
      residual_result: parse(r.residual_result),
    };
  }
  listRisks(registerId) {
    return this.db
      .prepare(`SELECT r.*, (SELECT COUNT(*) FROM comments c WHERE c.risk_id = r.id) AS comment_count FROM risks r WHERE register_id = ? ORDER BY ref`)
      .all(registerId)
      .map((r) => this.#risk(r));
  }
  getRisk(id) {
    return this.#risk(this.db.prepare('SELECT * FROM risks WHERE id = ?').get(id));
  }
  nextRef(registerId) {
    const r = this.db.prepare('SELECT MAX(CAST(SUBSTR(ref, 3) AS INTEGER)) AS n FROM risks WHERE register_id = ?').get(registerId);
    return `R-${String((r?.n ?? 0) + 1).padStart(3, '0')}`;
  }
  saveRisk(risk, userId = null) {
    const t = now();
    const cols = [
      risk.title,
      risk.status ?? 'open',
      risk.owner ?? '',
      risk.owner_id ?? null,
      risk.stage ?? '',
      risk.review_date ?? '',
      JSON.stringify(risk.data ?? {}),
      JSON.stringify(risk.inherent ?? {}),
      JSON.stringify(risk.residual ?? {}),
      JSON.stringify(risk.treatment ?? {}),
      JSON.stringify(risk.meta ?? {}),
      risk.inherent_result ? JSON.stringify(risk.inherent_result) : null,
      risk.residual_result ? JSON.stringify(risk.residual_result) : null,
    ];
    const existing = this.getRisk(risk.id);
    if (existing) {
      this.db
        .prepare(
          `UPDATE risks SET title=?, status=?, owner=?, owner_id=?, stage=?, review_date=?, data=?, inherent=?, residual=?, treatment=?, meta=?,
           inherent_result=?, residual_result=?, version = version + 1, updated_by=?, updated_at=? WHERE id=?`,
        )
        .run(...cols, userId, t, risk.id);
      this.audit({ userId, registerId: risk.register_id, entity: 'risk', entityId: risk.id, action: 'update', summary: `${existing.ref} ${risk.title}`, changes: changesBetween(existing, risk) });
    } else {
      const ref = risk.ref ?? this.nextRef(risk.register_id);
      this.db
        .prepare(
          `INSERT INTO risks (id, register_id, ref, title, status, owner, owner_id, stage, review_date, data, inherent, residual, treatment, meta,
           inherent_result, residual_result, created_by, updated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(risk.id, risk.register_id, ref, ...cols, userId, userId, t, t);
      this.audit({ userId, registerId: risk.register_id, entity: 'risk', entityId: risk.id, action: 'create', summary: `${ref} ${risk.title}` });
    }
    if (Array.isArray(risk.asset_ids)) this.setRiskAssets(risk.id, risk.asset_ids);
    this.touchRegister(risk.register_id);
    return this.getRisk(risk.id);
  }
  setRiskAssets(riskId, assetIds) {
    this.db.prepare('DELETE FROM risk_assets WHERE risk_id = ?').run(riskId);
    const ins = this.db.prepare('INSERT OR IGNORE INTO risk_assets (risk_id, asset_id) VALUES (?, ?)');
    for (const a of assetIds) ins.run(riskId, a);
  }

  // ----- assets -----
  #asset(a) {
    if (!a) return null;
    const { source_data, ...x } = a; // what the platform said: only the synchronization needs it
    return { ...x, valuation: parse(a.valuation, {}), data: parse(a.data, {}), tech: parse(a.tech, {}) };
  }
  listAssets(registerId) {
    return this.db.prepare('SELECT * FROM assets WHERE register_id = ? ORDER BY ref').all(registerId).map((a) => this.#asset(a));
  }
  /** The assets with what their platform said last time, for the synchronization. */
  assetsWithSource(registerId) {
    return this.db.prepare('SELECT * FROM assets WHERE register_id = ? ORDER BY ref').all(registerId).map((a) => ({ ...this.#asset(a), source_data: parse(a.source_data, {}) }));
  }
  getAsset(id) {
    return this.#asset(this.db.prepare('SELECT * FROM assets WHERE id = ?').get(id));
  }
  listSupports(registerId) {
    return this.db.prepare('SELECT s.asset_id, s.supported_by FROM asset_supports s JOIN assets a ON a.id = s.asset_id WHERE a.register_id = ?').all(registerId);
  }
  setSupports(assetId, supportedBy) {
    this.db.prepare('DELETE FROM asset_supports WHERE asset_id = ?').run(assetId);
    const ins = this.db.prepare('INSERT OR IGNORE INTO asset_supports (asset_id, supported_by) VALUES (?, ?)');
    for (const s of supportedBy) if (s !== assetId) ins.run(assetId, s);
  }
  nextAssetRef(registerId) {
    const r = this.db.prepare("SELECT MAX(CAST(SUBSTR(ref, 3) AS INTEGER)) AS n FROM assets WHERE register_id = ? AND ref GLOB 'A-[0-9]*'").get(registerId);
    return `A-${String((r?.n ?? 0) + 1).padStart(3, '0')}`;
  }
  saveAsset(a, userId = null, { audit = true } = {}) {
    const t = now();
    const cols = [a.name, a.type ?? '', a.category ?? 'supporting', a.description ?? '', a.owner ?? '', a.owner_id ?? null, a.custodian ?? '', a.location ?? '', a.classification ?? '', a.status ?? 'active', a.tags ?? '', JSON.stringify(a.valuation ?? {}), JSON.stringify(a.data ?? {}), JSON.stringify(a.tech ?? {})];
    const existing = this.getAsset(a.id);
    if (existing) {
      this.db
        .prepare(
          `UPDATE assets SET name=?, type=?, category=?, description=?, owner=?, owner_id=?, custodian=?, location=?, classification=?, status=?, tags=?, valuation=?, data=?, tech=?,
           ref = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?`,
        )
        .run(...cols, a.ref || existing.ref, userId, t, a.id);
      if (audit) this.audit({ userId, registerId: a.register_id, entity: 'asset', entityId: a.id, action: 'update', summary: `${a.ref || existing.ref} ${a.name}`, changes: changesBetween(existing, { ...a, ref: a.ref || existing.ref }) });
    } else {
      const ref = a.ref || this.nextAssetRef(a.register_id);
      this.db
        .prepare(
          `INSERT INTO assets (id, register_id, ref, name, type, category, description, owner, owner_id, custodian, location, classification, status, tags, valuation, data, tech,
           created_by, updated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(a.id, a.register_id, ref, ...cols, userId, userId, t, t);
      if (audit) this.audit({ userId, registerId: a.register_id, entity: 'asset', entityId: a.id, action: 'create', summary: `${ref} ${a.name}` });
    }
    if (Array.isArray(a.supported_by)) this.setSupports(a.id, a.supported_by);
    this.touchRegister(a.register_id);
    return this.getAsset(a.id);
  }
  deleteAsset(id, userId = null) {
    const cur = this.getAsset(id);
    if (!cur) return false;
    this.db.prepare('DELETE FROM assets WHERE id = ?').run(id);
    this.audit({ userId, registerId: cur.register_id, entity: 'asset', entityId: id, action: 'delete', summary: `${cur.ref} ${cur.name}` });
    this.touchRegister(cur.register_id);
    return true;
  }
  // The map is saved on its own: it does not change the risk's version, so open forms stay valid.
  saveAnalysis(riskId, analysis) {
    this.db.prepare('UPDATE risks SET analysis = ? WHERE id = ?').run(JSON.stringify(analysis ?? {}), riskId);
  }

  saveAcceptance(riskId, acceptance) {
    this.db.prepare('UPDATE risks SET acceptance = ? WHERE id = ?').run(JSON.stringify(acceptance ?? {}), riskId);
  }

  // ----- preferences and daily counts -----
  getPref(userId, key) {
    return parse(this.db.prepare('SELECT value FROM user_prefs WHERE user_id = ? AND key = ?').get(userId, key)?.value ?? null);
  }
  setPref(userId, key, value) {
    if (value === null) this.db.prepare('DELETE FROM user_prefs WHERE user_id = ? AND key = ?').run(userId, key);
    else this.db.prepare('INSERT INTO user_prefs (user_id, key, value) VALUES (?,?,?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value').run(userId, key, JSON.stringify(value));
  }
  saveSnapshot(day, registerId, counts) {
    this.db.prepare('INSERT INTO risk_snapshots (day, register_id, counts) VALUES (?,?,?) ON CONFLICT(day, register_id) DO UPDATE SET counts = excluded.counts').run(day, registerId, JSON.stringify(counts));
  }
  listSnapshots(from = '') {
    return this.db.prepare('SELECT * FROM risk_snapshots WHERE day >= ? ORDER BY day').all(from).map((x) => ({ day: x.day, register_id: x.register_id, ...parse(x.counts, {}) }));
  }
  newVulnCounts() {
    return Object.fromEntries(this.db.prepare("SELECT risk_id, count(*) AS n FROM risk_weaknesses WHERE status = 'new' GROUP BY risk_id").all().map((x) => [x.risk_id, x.n]));
  }

  // ----- vulnerabilities -----
  #vuln(v) {
    if (!v) return null;
    return { ...v, kev: Boolean(v.kev), ransomware: Boolean(v.ransomware), refs: parse(v.refs, []), cwe: parse(v.cwe, []) };
  }
  /**
   * Add or update vulnerabilities from a feed. What a new source knows is combined with what is stored
   * (an NVD description and its KEV listing, say). Returns { added, updated, unchanged, addedIds }.
   */
  upsertVulns(list, importId, combine) {
    const get = this.db.prepare('SELECT * FROM vulns WHERE id = ?');
    const affOf = this.db.prepare('SELECT vendor, product, version, start, start_incl, end, end_incl FROM vuln_affected WHERE vuln_id = ?');
    const ins = this.db.prepare(
      'INSERT INTO vulns (id, source, title, description, severity, cvss, published, updated, kev, ransomware, fix, due, refs, cwe, first_seen, import_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    );
    const upd = this.db.prepare('UPDATE vulns SET source=?, title=?, description=?, severity=?, cvss=?, published=?, updated=?, kev=?, ransomware=?, fix=?, due=?, refs=?, cwe=? WHERE id = ?');
    const delAff = this.db.prepare('DELETE FROM vuln_affected WHERE vuln_id = ?');
    const insAff = this.db.prepare('INSERT INTO vuln_affected (vuln_id, vendor, product, version, start, start_incl, end, end_incl) VALUES (?,?,?,?,?,?,?,?)');
    const counts = { added: 0, updated: 0, unchanged: 0, addedIds: [] };
    const t = now();
    const row = (v) => [v.source, v.title ?? '', v.description ?? '', v.severity ?? '', v.cvss ?? null, v.published ?? '', v.updated ?? '', v.kev ? 1 : 0, v.ransomware ? 1 : 0, v.fix ?? '', v.due ?? '', JSON.stringify(v.refs ?? []), JSON.stringify(v.cwe ?? [])];
    const sig = (v) => JSON.stringify([...row(v), [...(v.affected ?? [])].map((a) => [a.vendor, a.product, a.version, a.start, Boolean(a.startIncl), a.end, Boolean(a.endIncl)].join('|')).sort()]);
    this.tx(() => {
      for (const v of list) {
        const cur = this.#vuln(get.get(v.id));
        let next = v;
        if (cur) {
          const old = { ...cur, affected: affOf.all(v.id).map((a) => ({ vendor: a.vendor, product: a.product, version: a.version, start: a.start, startIncl: Boolean(a.start_incl), end: a.end, endIncl: Boolean(a.end_incl) })) };
          next = combine(old, v);
          if (sig(next) === sig(old)) {
            counts.unchanged++;
            continue;
          }
          upd.run(...row(next), v.id);
          delAff.run(v.id);
          counts.updated++;
        } else {
          ins.run(v.id, ...row(v), t, importId);
          counts.added++;
          counts.addedIds.push(v.id);
        }
        for (const a of next.affected ?? []) insAff.run(v.id, a.vendor ?? '', a.product, a.version ?? '', a.start ?? '', a.startIncl === false ? 0 : 1, a.end ?? '', a.endIncl ? 1 : 0);
      }
    });
    return counts;
  }
  /** Vulnerabilities whose affected products could concern these vendors / products, with their affected entries. */
  vulnsForProducts(products) {
    const ids = new Set();
    const byVendor = this.db.prepare('SELECT DISTINCT vuln_id FROM vuln_affected WHERE vendor = ? AND (product = ? OR substr(product, 1, length(?)) = ? OR substr(?, 1, length(product) + 1) = product || \'_\')');
    const byProduct = this.db.prepare('SELECT DISTINCT vuln_id FROM vuln_affected WHERE product = ? OR (? = 1 AND product >= ? AND product < ?)');
    for (const p of products) {
      if (!p.product) continue;
      const rows = p.vendor ? byVendor.all(p.vendor, p.product, p.prefix ? p.product : '\u0000', p.prefix ? p.product : '\u0000', p.product) : byProduct.all(p.product, p.prefix ? 1 : 0, p.product, `${p.product}\uffff`);
      for (const r of rows) ids.add(r.vuln_id);
    }
    return this.getVulns([...ids]);
  }
  getVulns(ids) {
    if (!ids.length) return [];
    const out = [];
    const affOf = this.db.prepare('SELECT * FROM vuln_affected WHERE vuln_id = ?');
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rows = this.db.prepare(`SELECT * FROM vulns WHERE id IN (${chunk.map(() => '?').join(',')})`).all(...chunk);
      for (const r of rows) out.push({ ...this.#vuln(r), affected: affOf.all(r.id).map((a) => ({ vendor: a.vendor, product: a.product, version: a.version, start: a.start, startIncl: Boolean(a.start_incl), end: a.end, endIncl: Boolean(a.end_incl) })) });
    }
    return out;
  }
  searchVulns({ q = '', severity = '', kev = false, limit = 100, offset = 0 } = {}) {
    const where = [];
    const args = [];
    if (q) {
      where.push("(v.id LIKE ? OR v.title LIKE ? OR v.description LIKE ? OR EXISTS (SELECT 1 FROM vuln_affected a WHERE a.vuln_id = v.id AND (a.product LIKE ? OR a.vendor LIKE ?)))");
      const like = `%${q}%`;
      const k = `%${String(q).toLowerCase().replace(/[^a-z0-9.+]+/g, '_')}%`;
      args.push(like, like, like, k, k);
    }
    if (severity) {
      where.push('v.severity = ?');
      args.push(severity);
    }
    if (kev) where.push('v.kev = 1');
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = this.db.prepare(`SELECT count(*) AS n FROM vulns v ${w}`).get(...args).n;
    const rows = this.db.prepare(`SELECT v.* FROM vulns v ${w} ORDER BY v.kev DESC, v.published DESC, v.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
    return { total, items: this.getVulns(rows.map((r) => r.id)).sort((a, b) => rows.findIndex((r) => r.id === a.id) - rows.findIndex((r) => r.id === b.id)) };
  }
  vulnStats() {
    const r = this.db.prepare("SELECT count(*) AS total, sum(kev) AS kev, sum(severity = 'critical') AS critical, sum(severity = 'high') AS high FROM vulns").get();
    return { total: r.total ?? 0, kev: r.kev ?? 0, critical: r.critical ?? 0, high: r.high ?? 0 };
  }
  addVulnImport(i) {
    return Number(this.db.prepare('INSERT INTO vuln_imports (at, user_id, file, format) VALUES (?,?,?,?)').run(now(), i.userId ?? null, i.file ?? '', i.format ?? '').lastInsertRowid);
  }
  finishVulnImport(id, c) {
    this.db.prepare('UPDATE vuln_imports SET added=?, updated=?, unchanged=?, risks=? WHERE id = ?').run(c.added, c.updated, c.unchanged, c.risks ?? 0, id);
  }
  listVulnImports(limit = 20) {
    return this.db.prepare('SELECT i.*, u.display_name AS user_name FROM vuln_imports i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.id DESC LIMIT ?').all(limit);
  }
  deleteAllVulns() {
    this.db.exec("DELETE FROM vuln_affected; DELETE FROM vulns; DELETE FROM risk_weaknesses WHERE key LIKE 'vuln:%' AND status = 'new';");
  }

  // ----- weaknesses and vulnerabilities on a risk -----
  listRiskWeaknesses(riskId) {
    return this.db.prepare('SELECT * FROM risk_weaknesses WHERE risk_id = ?').all(riskId);
  }
  /** How many vulnerabilities wait for a decision on the open risks of a register, or on one risk. */
  countNewVulns({ registerId = null, riskId = null }) {
    return this.db.prepare("SELECT count(DISTINCT w.asset_id || w.key) AS n FROM risk_weaknesses w JOIN risks r ON r.id = w.risk_id WHERE w.status = 'new' AND w.key LIKE 'vuln:%' AND r.status != 'closed' AND (r.register_id = ? OR r.id = ?)").get(registerId, riskId).n;
  }
  setRiskWeakness({ riskId, assetId, key, status, note }, userId = null) {
    const t = now();
    this.db
      .prepare(
        `INSERT INTO risk_weaknesses (risk_id, asset_id, key, status, note, added_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(risk_id, asset_id, key) DO UPDATE SET status = excluded.status, note = CASE WHEN excluded.note = '' THEN risk_weaknesses.note ELSE excluded.note END, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      )
      .run(riskId, assetId, key, status, note ?? '', t, t, userId);
  }
  /** Records a newly found item as 'new' unless something is already recorded for it. Returns true if added. */
  addNewRiskWeakness(riskId, assetId, key) {
    const t = now();
    return this.db.prepare("INSERT OR IGNORE INTO risk_weaknesses (risk_id, asset_id, key, status, added_at, updated_at) VALUES (?,?,?,'new',?,?)").run(riskId, assetId, key, t, t).changes > 0;
  }
  /** Open risks linked to at least one asset: [{ risk, asset_ids }]. */
  risksWithAssets() {
    const rows = this.db.prepare("SELECT ra.risk_id, ra.asset_id FROM risk_assets ra JOIN risks r ON r.id = ra.risk_id WHERE r.status != 'closed'").all();
    const by = new Map();
    for (const r of rows) (by.get(r.risk_id) ?? by.set(r.risk_id, []).get(r.risk_id)).push(r.asset_id);
    return [...by.entries()].map(([riskId, assetIds]) => ({ riskId, assetIds }));
  }

  // Risks linked to the assets of an asset register: [{ asset_id, risk_id, register_id }].
  assetRiskLinks(assetRegisterId) {
    return this.db
      .prepare('SELECT ra.asset_id, ra.risk_id, r.register_id FROM risk_assets ra JOIN assets a ON a.id = ra.asset_id JOIN risks r ON r.id = ra.risk_id WHERE a.register_id = ?')
      .all(assetRegisterId);
  }
  deleteRisk(id, userId = null) {
    const cur = this.getRisk(id);
    if (!cur) return false;
    this.db.prepare('DELETE FROM risks WHERE id = ?').run(id);
    this.audit({ userId, registerId: cur.register_id, entity: 'risk', entityId: id, action: 'delete', summary: `${cur.ref} ${cur.title}` });
    this.touchRegister(cur.register_id);
    return true;
  }

  // ----- users -----
  countUsers() {
    return this.db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  }
  getUser(id) {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id ?? null) ?? null;
  }
  getUserByUsername(username) {
    return this.db.prepare('SELECT * FROM users WHERE username = ?').get(username) ?? null;
  }
  getUserByExternal(source, externalId) {
    return this.db.prepare('SELECT * FROM users WHERE source = ? AND external_id = ?').get(source, externalId) ?? null;
  }
  /** The only account of this sign-in source with this address; null when there is none or more than one. */
  getUserByEmail(email, source) {
    const found = email ? this.db.prepare('SELECT * FROM users WHERE lower(email) = lower(?) AND source = ?').all(email, source) : [];
    return found.length === 1 ? found[0] : null;
  }
  listUsers() {
    return this.db
      .prepare(
        `SELECT u.id, u.username, u.email, u.display_name, u.source, u.role, u.role_source, u.disabled, u.mfa_enabled, u.created_at, u.last_login,
           (SELECT group_concat(g.name, ', ') FROM group_members gm JOIN groups g ON g.id = gm.group_id WHERE gm.user_id = u.id) AS groups
         FROM users u ORDER BY u.display_name COLLATE NOCASE`,
      )
      .all();
  }
  directory() {
    return this.db.prepare('SELECT id, username, display_name, email FROM users WHERE disabled = 0 ORDER BY display_name COLLATE NOCASE').all();
  }
  createUser(u) {
    this.db
      .prepare(
        `INSERT INTO users (id, username, email, display_name, source, external_id, password_hash, role, role_source, must_change_password, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(u.id, u.username, u.email ?? '', u.display_name, u.source ?? 'local', u.external_id ?? null, u.password_hash ?? null, u.role ?? 'member', u.role_source ?? 'manual', u.must_change_password ? 1 : 0, now());
    return this.getUser(u.id);
  }
  updateUser(id, fields) {
    const allowed = ['username', 'email', 'display_name', 'password_hash', 'role', 'role_source', 'mfa_secret', 'mfa_enabled', 'disabled', 'must_change_password', 'last_login', 'external_id', 'lang', 'notify_email', 'mfa_step'];
    const keys = Object.keys(fields).filter((k) => allowed.includes(k));
    if (!keys.length) return this.getUser(id);
    this.db.prepare(`UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => fields[k]), id);
    return this.getUser(id);
  }
  deleteUser(id) {
    return this.db.prepare('DELETE FROM users WHERE id = ?').run(id).changes > 0;
  }
  countAdmins() {
    return this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0").get().n;
  }

  // ----- groups -----
  listGroups() {
    return this.db
      .prepare('SELECT g.*, (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS member_count FROM groups g ORDER BY name COLLATE NOCASE')
      .all();
  }
  getGroup(id) {
    return this.db.prepare('SELECT * FROM groups WHERE id = ?').get(id) ?? null;
  }
  createGroup({ id, name, description = '' }) {
    this.db.prepare('INSERT INTO groups (id, name, description, created_at) VALUES (?,?,?,?)').run(id, name, description, now());
    return this.getGroup(id);
  }
  updateGroup(id, { name, description }) {
    this.db.prepare('UPDATE groups SET name = ?, description = ? WHERE id = ?').run(name, description ?? '', id);
    return this.getGroup(id);
  }
  deleteGroup(id) {
    this.db.prepare("DELETE FROM register_members WHERE principal_type = 'group' AND principal_id = ?").run(id);
    return this.db.prepare('DELETE FROM groups WHERE id = ?').run(id).changes > 0;
  }
  groupMembers(groupId) {
    return this.db
      .prepare('SELECT u.id, u.display_name, u.email, gm.source FROM group_members gm JOIN users u ON u.id = gm.user_id WHERE gm.group_id = ? ORDER BY u.display_name')
      .all(groupId);
  }
  userGroupIds(userId) {
    return this.db.prepare('SELECT group_id FROM group_members WHERE user_id = ?').all(userId).map((r) => r.group_id);
  }
  addGroupMember(groupId, userId, source = 'manual') {
    this.db.prepare('INSERT INTO group_members (group_id, user_id, source) VALUES (?,?,?) ON CONFLICT DO NOTHING').run(groupId, userId, source);
  }
  removeGroupMember(groupId, userId) {
    this.db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, userId);
  }
  // Replace the memberships a given identity provider manages for a user.
  syncProviderGroups(userId, source, groupIds) {
    this.db.prepare('DELETE FROM group_members WHERE user_id = ? AND source = ?').run(userId, source);
    for (const g of groupIds) this.addGroupMember(g, userId, source);
  }

  // ----- sessions -----
  createSession(s) {
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen, expires_at, ip, user_agent, mfa_pending) VALUES (?,?,?,?,?,?,?,?)')
      .run(s.token_hash, s.user_id, now(), now(), s.expires_at, s.ip ?? '', s.user_agent ?? '', s.mfa_pending ? 1 : 0);
  }
  getSession(tokenHash) {
    return this.db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(tokenHash) ?? null;
  }
  touchSession(tokenHash) {
    this.db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').run(now(), tokenHash);
  }
  clearMfaPending(tokenHash) {
    this.db.prepare('UPDATE sessions SET mfa_pending = 0 WHERE token_hash = ?').run(tokenHash);
  }
  deleteSession(tokenHash) {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }
  deleteUserSessions(userId, exceptHash = '') {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, exceptHash);
  }
  purgeSessions() {
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
  }

  // ----- identity providers -----
  listProviders() {
    return this.db.prepare('SELECT * FROM identity_providers ORDER BY name').all().map((p) => ({ ...p, enabled: Boolean(p.enabled), config: parse(p.config, {}) }));
  }
  getProvider(id) {
    const p = this.db.prepare('SELECT * FROM identity_providers WHERE id = ?').get(id);
    return p ? { ...p, enabled: Boolean(p.enabled), config: parse(p.config, {}) } : null;
  }
  saveProvider({ id, type, name, enabled, config }) {
    const t = now();
    if (this.getProvider(id)) {
      this.db.prepare('UPDATE identity_providers SET name = ?, enabled = ?, config = ?, updated_at = ? WHERE id = ?').run(name, enabled ? 1 : 0, JSON.stringify(config), t, id);
    } else {
      this.db.prepare('INSERT INTO identity_providers (id, type, name, enabled, config, created_at, updated_at) VALUES (?,?,?,?,?,?,?)').run(id, type, name, enabled ? 1 : 0, JSON.stringify(config), t, t);
    }
    return this.getProvider(id);
  }
  deleteProvider(id) {
    return this.db.prepare('DELETE FROM identity_providers WHERE id = ?').run(id).changes > 0;
  }

  // ----- comments -----
  listComments(registerId, riskId = null) {
    const sql = `SELECT c.*, u.display_name AS user_name FROM comments c LEFT JOIN users u ON u.id = c.user_id
      WHERE c.register_id = ? AND ${riskId ? 'c.risk_id = ?' : 'c.risk_id IS NULL'} ORDER BY c.created_at`;
    return riskId ? this.db.prepare(sql).all(registerId, riskId) : this.db.prepare(sql).all(registerId);
  }
  getComment(id) {
    return this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id) ?? null;
  }
  addComment({ id, registerId, riskId, userId, body }) {
    this.db.prepare('INSERT INTO comments (id, register_id, risk_id, user_id, body, created_at) VALUES (?,?,?,?,?,?)').run(id, registerId, riskId ?? null, userId, body, now());
    return this.db.prepare('SELECT c.*, u.display_name AS user_name FROM comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?').get(id);
  }
  editComment(id, body) {
    this.db.prepare('UPDATE comments SET body = ?, edited_at = ? WHERE id = ?').run(body, now(), id);
  }
  deleteComment(id) {
    return this.db.prepare('DELETE FROM comments WHERE id = ?').run(id).changes > 0;
  }

  // ----- notifications -----
  // `title` may be a translatable message (a Msg built with L(key, params)); it is shown in each reader's language.
  notify({ userId, type, title, link = null, actorId = null }) {
    const i18n = title instanceof Msg ? JSON.stringify({ key: title.key, params: title.params ?? null }) : null;
    this.db
      .prepare('INSERT INTO notifications (user_id, type, title, link, actor_id, created_at, title_i18n) VALUES (?,?,?,?,?,?,?)')
      .run(userId, type, String(title), link, actorId, now(), i18n);
  }
  listNotifications(userId, limit = 50, lang = 'en') {
    return this.db
      .prepare('SELECT n.*, u.display_name AS actor_name FROM notifications n LEFT JOIN users u ON u.id = n.actor_id WHERE n.user_id = ? ORDER BY n.id DESC LIMIT ?')
      .all(userId, limit)
      .map(({ title_i18n, ...n }) => {
        const m = parse(title_i18n);
        if (!m?.key) return n;
        return { ...n, title: reviveMsg(m).in(lang) };
      });
  }
  unreadCount(userId) {
    return this.db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0').get(userId).n;
  }
  markRead(userId, id = null) {
    if (id) this.db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND id = ?').run(userId, id);
    else this.db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(userId);
  }

  // ----- settings -----
  getSetting(key, fallback = null) {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return r ? parse(r.value, fallback) : fallback;
  }
  setSetting(key, value, userId = null) {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
    this.audit({ userId, entity: 'settings', entityId: key, action: 'update' });
  }

  // ----- AI log -----
  logAi(entry) {
    this.db
      .prepare('INSERT INTO ai_log (at, user_id, provider, model, purpose, request, response, ok, ms) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(now(), entry.userId ?? null, entry.provider, entry.model, entry.purpose, entry.request, entry.response, entry.ok ? 1 : 0, entry.ms);
  }
  listAiLog(limit = 100) {
    return this.db.prepare('SELECT l.*, u.display_name AS user_name FROM ai_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT ?').all(limit);
  }
}

Object.assign(Store.prototype, eventMethods, workMethods, supplierMethods);
