// Third parties: one directory for the whole organization, their contracts, and the assets and risks they are tied
// to. Methods of Store (db.js).
export const SUPPLIER_SCHEMA = `
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  ref TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  owner_id TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS supplier_contracts (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS supplier_contracts_supplier ON supplier_contracts(supplier_id);
-- What the supplier provides or runs for us: its services among our assets.
CREATE TABLE IF NOT EXISTS supplier_assets (
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  PRIMARY KEY (supplier_id, asset_id)
);
CREATE INDEX IF NOT EXISTS supplier_assets_asset ON supplier_assets(asset_id);
-- Risks tied to the supplier directly; those on its assets are tied without being listed here.
CREATE TABLE IF NOT EXISTS supplier_risks (
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  risk_id TEXT NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
  PRIMARY KEY (supplier_id, risk_id)
);
CREATE INDEX IF NOT EXISTS supplier_risks_risk ON supplier_risks(risk_id);
-- Questionnaires sent to a supplier or filled in with it, with the answers and the review of them.
CREATE TABLE IF NOT EXISTS supplier_assessments (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS supplier_assessments_supplier ON supplier_assessments(supplier_id);
-- What the supplier has to fix.
CREATE TABLE IF NOT EXISTS supplier_findings (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  owner_id TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS supplier_findings_supplier ON supplier_findings(supplier_id);
`;

const now = () => new Date().toISOString();
const parse = (s) => {
  try {
    return JSON.parse(s) ?? {};
  } catch {
    return {};
  }
};
const supplier = (x) => (x ? { ...parse(x.data), id: x.id, ref: x.ref, name: x.name, status: x.status, owner_id: x.owner_id, owner: x.owner_name ?? '', version: x.version, created_by: x.created_by, updated_by: x.updated_by, created_at: x.created_at, updated_at: x.updated_at } : null);
const contract = (x) => (x ? { ...parse(x.data), id: x.id, supplier_id: x.supplier_id, title: x.title, created_at: x.created_at, updated_at: x.updated_at } : null);
const part = (x) => (x ? { ...parse(x.data), id: x.id, supplier_id: x.supplier_id, status: x.status, ...(x.owner_id !== undefined ? { owner_id: x.owner_id, owner: x.owner_name ?? '' } : {}), created_at: x.created_at, updated_at: x.updated_at } : null);
const SELECT = 'SELECT s.*, u.display_name AS owner_name FROM suppliers s LEFT JOIN users u ON u.id = s.owner_id';

export const supplierMethods = {
  listSuppliers() {
    return this.db.prepare(`${SELECT} ORDER BY s.name COLLATE NOCASE`).all().map(supplier);
  },
  getSupplier(id) {
    return supplier(this.db.prepare(`${SELECT} WHERE s.id = ?`).get(id));
  },
  nextSupplierRef() {
    const n = this.db.prepare("SELECT max(CAST(substr(ref, 5) AS INTEGER)) AS n FROM suppliers WHERE ref LIKE 'SUP-%'").get().n ?? 0;
    return `SUP-${String(n + 1).padStart(3, '0')}`;
  },
  /** Everything but the columns goes into `data`. */
  saveSupplier({ id, ref, name, status, owner_id, owner, version, created_by, updated_by, created_at, updated_at, ...data }, userId = null) {
    const t = now();
    this.db
      .prepare(
        `INSERT INTO suppliers (id, ref, name, status, owner_id, data, created_by, updated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, status = excluded.status, owner_id = excluded.owner_id, data = excluded.data, updated_by = excluded.updated_by, updated_at = excluded.updated_at, version = version + 1`,
      )
      .run(id, ref || this.nextSupplierRef(), name, status, owner_id ?? null, JSON.stringify(data), created_by ?? userId, userId, created_at ?? t, t);
    return this.getSupplier(id);
  },
  /** The suppliers that came with a demo register go with it, unless someone tied them to other registers since. */
  deleteDemoSuppliers(registerId) {
    this.db
      .prepare("DELETE FROM suppliers WHERE json_extract(data, '$.demo') = ? AND NOT EXISTS (SELECT 1 FROM supplier_assets a WHERE a.supplier_id = suppliers.id) AND NOT EXISTS (SELECT 1 FROM supplier_risks r WHERE r.supplier_id = suppliers.id)")
      .run(registerId);
  },
  deleteSupplier(id) {
    this.db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
  },

  listContracts(supplierId = null) {
    return this.db.prepare('SELECT * FROM supplier_contracts WHERE ?1 IS NULL OR supplier_id = ?1 ORDER BY title COLLATE NOCASE').all(supplierId).map(contract);
  },
  getContract(id) {
    return contract(this.db.prepare('SELECT * FROM supplier_contracts WHERE id = ?').get(id));
  },
  saveContract({ id, supplier_id, title, created_at, updated_at, ...data }) {
    const t = now();
    this.db
      .prepare('INSERT INTO supplier_contracts (id, supplier_id, title, data, created_at, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, data = excluded.data, updated_at = excluded.updated_at')
      .run(id, supplier_id, title, JSON.stringify(data), created_at ?? t, t);
    return this.getContract(id);
  },
  deleteContract(id) {
    this.db.prepare('DELETE FROM supplier_contracts WHERE id = ?').run(id);
  },

  listAssessments(supplierId = null) {
    return this.db.prepare('SELECT * FROM supplier_assessments WHERE ?1 IS NULL OR supplier_id = ?1 ORDER BY created_at DESC, rowid DESC').all(supplierId).map(part);
  },
  getAssessment(id) {
    return part(this.db.prepare('SELECT * FROM supplier_assessments WHERE id = ?').get(id));
  },
  saveAssessment({ id, supplier_id, status, created_at, updated_at, ...data }) {
    const t = now();
    this.db
      .prepare('INSERT INTO supplier_assessments (id, supplier_id, status, data, created_at, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, data = excluded.data, updated_at = excluded.updated_at')
      .run(id, supplier_id, status, JSON.stringify(data), created_at ?? t, t);
    return this.getAssessment(id);
  },
  deleteAssessment(id) {
    this.db.prepare('DELETE FROM supplier_assessments WHERE id = ?').run(id);
  },
  listFindings(supplierId = null) {
    return this.db
      .prepare('SELECT f.*, u.display_name AS owner_name FROM supplier_findings f LEFT JOIN users u ON u.id = f.owner_id WHERE ?1 IS NULL OR f.supplier_id = ?1 ORDER BY f.created_at, f.rowid')
      .all(supplierId)
      .map(part);
  },
  getFinding(id) {
    return part(this.db.prepare('SELECT f.*, u.display_name AS owner_name FROM supplier_findings f LEFT JOIN users u ON u.id = f.owner_id WHERE f.id = ?').get(id));
  },
  saveFinding({ id, supplier_id, status, owner_id, owner, created_at, updated_at, ...data }) {
    const t = now();
    this.db
      .prepare('INSERT INTO supplier_findings (id, supplier_id, status, owner_id, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, owner_id = excluded.owner_id, data = excluded.data, updated_at = excluded.updated_at')
      .run(id, supplier_id, status, owner_id ?? null, JSON.stringify(data), created_at ?? t, t);
    return this.getFinding(id);
  },
  deleteFinding(id) {
    this.db.prepare('DELETE FROM supplier_findings WHERE id = ?').run(id);
  },
  /** Ids of the files kept with the certificates and reports of suppliers. */
  supplierFiles() {
    return this.db.prepare("SELECT json_extract(d.value, '$.file') AS id FROM suppliers s, json_each(s.data, '$.documents') d").all().map((x) => x.id).filter(Boolean);
  },

  /** [{ supplier_id, asset_id, register_id }] */
  supplierAssetLinks() {
    return this.db.prepare('SELECT l.supplier_id, l.asset_id, a.register_id FROM supplier_assets l JOIN assets a ON a.id = l.asset_id').all();
  },
  /** [{ supplier_id, risk_id, register_id, direct }]: direct links, and risks on the supplier's assets. */
  supplierRiskLinks() {
    return this.db
      .prepare(
        `SELECT supplier_id, risk_id, register_id, max(direct) AS direct FROM (
           SELECT l.supplier_id, l.risk_id, r.register_id, 1 AS direct FROM supplier_risks l JOIN risks r ON r.id = l.risk_id
           UNION ALL
           SELECT l.supplier_id, x.risk_id, r.register_id, 0 FROM supplier_assets l JOIN risk_assets x ON x.asset_id = l.asset_id JOIN risks r ON r.id = x.risk_id)
         GROUP BY supplier_id, risk_id`,
      )
      .all();
  },
  /** Vulnerabilities used by attackers, found on assets of suppliers and not dismissed: [{ supplier_id, register_id, id, at }]. */
  supplierFlaws() {
    return this.db
      .prepare(
        `SELECT l.supplier_id, a.register_id, v.id, min(w.added_at) AS at FROM supplier_assets l JOIN assets a ON a.id = l.asset_id
         JOIN risk_weaknesses w ON w.asset_id = l.asset_id AND w.status IN ('new', 'confirmed') JOIN vulns v ON v.kev = 1 AND w.key = 'vuln:' || v.id
         GROUP BY l.supplier_id, a.register_id, v.id`,
      )
      .all();
  },
  linkSupplier(kind, supplierId, id, on) {
    const [table, col] = kind === 'asset' ? ['supplier_assets', 'asset_id'] : ['supplier_risks', 'risk_id'];
    this.db.prepare(on ? `INSERT OR IGNORE INTO ${table} (supplier_id, ${col}) VALUES (?, ?)` : `DELETE FROM ${table} WHERE supplier_id = ? AND ${col} = ?`).run(supplierId, id);
  },
  /** The links as they are, to put them back after registers were replaced by their backup. */
  supplierLinks() {
    return { assets: this.db.prepare('SELECT * FROM supplier_assets').all(), risks: this.db.prepare('SELECT * FROM supplier_risks').all() };
  },
  /** Puts links back, as far as both ends exist. */
  restoreSupplierLinks({ assets = [], risks = [] }) {
    const a = this.db.prepare('INSERT OR IGNORE INTO supplier_assets (supplier_id, asset_id) SELECT s.id, a.id FROM suppliers s, assets a WHERE s.id = ? AND a.id = ?');
    const r = this.db.prepare('INSERT OR IGNORE INTO supplier_risks (supplier_id, risk_id) SELECT s.id, r.id FROM suppliers s, risks r WHERE s.id = ? AND r.id = ?');
    for (const x of assets) a.run(String(x?.supplier_id ?? ''), String(x?.asset_id ?? ''));
    for (const x of risks) r.run(String(x?.supplier_id ?? ''), String(x?.risk_id ?? ''));
  },
};
