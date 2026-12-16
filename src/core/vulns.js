// Vulnerabilities of assets: reading the feeds people download from public databases, and matching them to
// the technology of each asset.
//
// Supported feeds (detected from their content):
//   - CISA Known Exploited Vulnerabilities (KEV), JSON or CSV
//   - NVD CVE API 2.0 JSON (one page or a saved response) and the older NVD 1.1 JSON yearly feeds
//   - OSV / GitHub advisories JSON (one advisory, a list, or { vulns: [...] })
//   - Any CSV or JSON table with an id column (CVE, ID…) and a product column, e.g. a scanner export
// Compressed files (.gz, .zip) are opened by the server before parsing.
//
// Matching is by vendor and product, as the NVD CPE dictionary spells them ("microsoft", "windows_server_2019"),
// and by version when both sides have one. A match has a confidence:
//   version  the asset's version is in an affected range (or exactly an affected version)
//   product  the product matches but the version could not be checked
//   likely   the product was guessed from the asset's name (no technology recorded on the asset)
//
// Shared by the server and the browser. No dependencies.

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'none'];
export const SOURCES = { kev: 'CISA KEV', nvd: 'NVD', osv: 'OSV', csv: 'CSV', custom: 'Custom' };
const MAX_TEXT = 4000;

/** Lower-case token as NVD CPE writes vendors and products: "Microsoft Exchange Server" -> "microsoft_exchange_server". */
export function key(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\\(.)/g, '$1')
    .replace(/[^a-z0-9.+]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
}

const text = (v, n = MAX_TEXT) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const isoDate = (v) => {
  const s = String(v ?? '').trim();
  const d = /^\d{4}-\d{2}-\d{2}/.exec(s);
  return d ? d[0] : '';
};
const cveLike = (s) => /^(CVE|GHSA|OSV|PYSEC|GO|RUSTSEC|MAL|DSA|RHSA|USN|ZDI|EUVD)-/i.test(String(s));

export function severityOf(score) {
  const n = Number(score);
  if (!Number.isFinite(n) || n <= 0) return '';
  return n >= 9 ? 'critical' : n >= 7 ? 'high' : n >= 4 ? 'medium' : 'low';
}
const sevWord = (s) => {
  const k = String(s ?? '').toLowerCase().trim();
  if (['critical', 'critique'].includes(k)) return 'critical';
  if (['high', 'important', 'élevée', 'elevee', 'haute'].includes(k)) return 'high';
  if (['medium', 'moderate', 'moyenne', 'modérée', 'moderee'].includes(k)) return 'medium';
  if (['low', 'faible', 'basse', 'info', 'informational'].includes(k)) return 'low';
  return '';
};

// ---------- versions ----------
/** Compare two version strings: numbers numerically, text alphabetically ("2.4.10" > "2.4.9", "10.0.17763"…). */
export function compareVersions(a, b) {
  const pa = String(a ?? '').toLowerCase().split(/[.\-_+:\s]+/).filter(Boolean);
  const pb = String(b ?? '').toLowerCase().split(/[.\-_+:\s]+/).filter(Boolean);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '0';
    const y = pb[i] ?? '0';
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) {
      const d = Number(x) - Number(y);
      if (d) return Math.sign(d);
    } else if (nx !== ny) return nx ? 1 : -1; // 1.0 > 1.0-beta
    else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** Whether a version is in an affected entry: an exact version, a range, or "all versions" (null = cannot tell). */
export function versionAffected(version, aff) {
  const v = String(version ?? '').trim();
  const exact = aff.version && !['*', '-', ''].includes(aff.version) ? aff.version : '';
  const hasRange = aff.start || aff.end;
  if (!exact && !hasRange) return null; // all versions, or not stated
  if (!v) return null;
  if (exact) return compareVersions(v, exact) === 0 || v.toLowerCase().startsWith(`${exact.toLowerCase()}.`);
  if (aff.start) {
    const c = compareVersions(v, aff.start);
    if (c < 0 || (c === 0 && !aff.startIncl)) return false;
  }
  if (aff.end) {
    const c = compareVersions(v, aff.end);
    if (c > 0 || (c === 0 && !aff.endIncl)) return false;
  }
  return true;
}

/** "cpe:2.3:a:apache:http_server:2.4.49:*:…" -> { vendor, product, version }. Also accepts "vendor:product[:version]". */
export function parseCpe(s) {
  const str = String(s ?? '').trim();
  if (!str) return null;
  const parts = str.replace(/\\:/g, '\u0000').split(':').map((p) => p.replace(/\u0000/g, ':'));
  let vendor;
  let product;
  let version;
  if (parts[0] === 'cpe' && parts[1] === '2.3') [, , , vendor, product, version] = parts;
  else if (parts[0] === 'cpe' && parts[1]?.startsWith('/')) [, , vendor, product, version] = parts; // cpe:/a:vendor:product:version
  else [vendor, product, version] = parts;
  if (!vendor || !product || vendor === '*' || product === '*') return null;
  return { vendor: key(vendor), product: key(product), version: version && !['*', '-'].includes(version) ? version.replace(/\\/g, '') : '' };
}

// ---------- parsing ----------
const blank = (id, source) => ({ id, source, title: '', description: '', severity: '', cvss: null, published: '', updated: '', kev: false, ransomware: false, fix: '', due: '', refs: [], cwe: [], affected: [] });

function fromKev(v) {
  const id = text(v.cveID ?? v.cveId ?? v.cve_id, 40).toUpperCase();
  if (!id) return null;
  const out = blank(id, 'kev');
  out.title = text(v.vulnerabilityName, 300);
  out.description = text(v.shortDescription);
  out.published = isoDate(v.dateAdded);
  out.kev = true;
  out.ransomware = /^known$/i.test(String(v.knownRansomwareCampaignUse ?? ''));
  out.fix = text(v.requiredAction, 1000);
  out.due = isoDate(v.dueDate);
  out.cwe = (Array.isArray(v.cwes) ? v.cwes : String(v.cwes ?? '').split(/[,;\s]+/)).map((c) => text(c, 20)).filter((c) => /^CWE-\d+$/.test(c));
  if (v.notes) out.refs = String(v.notes).match(/https?:\/\/[^\s;]+/g)?.slice(0, 10) ?? [];
  const vendor = key(v.vendorProject);
  const product = key(v.product);
  if (vendor && product) out.affected.push({ vendor, product, version: '', start: '', startIncl: true, end: '', endIncl: false });
  out.severity = 'high'; // actively exploited: at least high, refined by NVD when imported too
  return out;
}

function cpeMatchesOf(nodes, list = []) {
  for (const n of nodes ?? []) {
    for (const m of n.cpeMatch ?? n.cpe_match ?? []) {
      if (m.vulnerable === false) continue;
      const c = parseCpe(m.criteria ?? m.cpe23Uri);
      if (!c) continue;
      list.push({
        vendor: c.vendor,
        product: c.product,
        version: c.version,
        start: text(m.versionStartIncluding ?? m.versionStartExcluding, 60),
        startIncl: m.versionStartExcluding === undefined,
        end: text(m.versionEndExcluding ?? m.versionEndIncluding, 60),
        endIncl: m.versionEndIncluding !== undefined && m.versionEndExcluding === undefined,
      });
    }
    if (n.children) cpeMatchesOf(n.children, list);
  }
  return list;
}

function fromNvd2(item) {
  const c = item.cve ?? item;
  const id = text(c.id, 40).toUpperCase();
  if (!id) return null;
  const out = blank(id, 'nvd');
  out.description = text((c.descriptions ?? []).find((d) => d.lang === 'en')?.value ?? c.descriptions?.[0]?.value);
  out.published = isoDate(c.published);
  out.updated = isoDate(c.lastModified);
  const m = c.metrics ?? {};
  const metric = [...(m.cvssMetricV40 ?? []), ...(m.cvssMetricV31 ?? []), ...(m.cvssMetricV30 ?? []), ...(m.cvssMetricV2 ?? [])].sort((a, b) => (a.type === 'Primary' ? -1 : 0) - (b.type === 'Primary' ? -1 : 0))[0];
  const score = metric?.cvssData?.baseScore;
  if (score !== undefined) out.cvss = Number(score);
  out.severity = sevWord(metric?.cvssData?.baseSeverity ?? metric?.baseSeverity) || severityOf(score);
  if (c.cisaExploitAdd) {
    out.kev = true;
    out.fix = text(c.cisaRequiredAction, 1000);
    out.due = isoDate(c.cisaActionDue);
    out.title = text(c.cisaVulnerabilityName, 300);
  }
  out.cwe = [...new Set((c.weaknesses ?? []).flatMap((w) => (w.description ?? []).map((d) => d.value)).filter((x) => /^CWE-\d+$/.test(x)))];
  out.refs = (c.references ?? []).map((r) => r.url).filter(Boolean).slice(0, 10);
  out.affected = (c.configurations ?? []).flatMap((cfg) => cpeMatchesOf(cfg.nodes));
  return out;
}

function fromNvd11(item) {
  const c = item.cve ?? {};
  const id = text(c.CVE_data_meta?.ID, 40).toUpperCase();
  if (!id) return null;
  const out = blank(id, 'nvd');
  out.description = text(c.description?.description_data?.[0]?.value);
  out.published = isoDate(item.publishedDate);
  out.updated = isoDate(item.lastModifiedDate);
  const v3 = item.impact?.baseMetricV3?.cvssV3;
  const v2 = item.impact?.baseMetricV2;
  out.cvss = v3?.baseScore ?? v2?.cvssV2?.baseScore ?? null;
  out.severity = sevWord(v3?.baseSeverity ?? v2?.severity) || severityOf(out.cvss);
  out.cwe = [...new Set((c.problemtype?.problemtype_data ?? []).flatMap((p) => (p.description ?? []).map((d) => d.value)).filter((x) => /^CWE-\d+$/.test(x)))];
  out.refs = (c.references?.reference_data ?? []).map((r) => r.url).filter(Boolean).slice(0, 10);
  out.affected = cpeMatchesOf(item.configurations?.nodes);
  return out;
}

function fromOsv(v) {
  const aliases = Array.isArray(v.aliases) ? v.aliases : [];
  const id = text(aliases.find((a) => /^CVE-/i.test(a)) ?? v.id, 60).toUpperCase();
  if (!id) return null;
  const out = blank(id, 'osv');
  out.title = text(v.summary, 300);
  out.description = text(v.details ?? v.summary);
  out.published = isoDate(v.published);
  out.updated = isoDate(v.modified);
  const score = Number(String(v.database_specific?.cvss?.score ?? ''));
  if (Number.isFinite(score) && score > 0) out.cvss = score;
  out.severity = sevWord(v.database_specific?.severity) || severityOf(out.cvss);
  out.cwe = (v.database_specific?.cwe_ids ?? []).filter((x) => /^CWE-\d+$/.test(x));
  out.refs = (v.references ?? []).map((r) => r.url).filter(Boolean).slice(0, 10);
  for (const a of v.affected ?? []) {
    const name = a.package?.name;
    if (!name) continue;
    const eco = key(a.package?.ecosystem);
    const product = key(String(name).split(/[/:]/).pop());
    const vendor = String(name).includes('/') || String(name).includes(':') ? key(String(name).split(/[/:]/)[0]) : eco;
    let added = false;
    for (const r of a.ranges ?? []) {
      if (!['SEMVER', 'ECOSYSTEM'].includes(r.type)) continue;
      let start = '';
      for (const e of r.events ?? []) {
        if (e.introduced !== undefined) start = e.introduced === '0' ? '' : e.introduced;
        if (e.fixed !== undefined || e.last_affected !== undefined) {
          out.affected.push({ vendor, product, version: '', start, startIncl: true, end: e.fixed ?? e.last_affected, endIncl: e.fixed === undefined });
          added = true;
          start = '';
        }
      }
      if (start || (!added && (r.events ?? []).some((e) => e.introduced !== undefined))) {
        out.affected.push({ vendor, product, version: '', start, startIncl: true, end: '', endIncl: false });
        added = true;
      }
    }
    for (const ver of (a.versions ?? []).slice(0, 200)) {
      out.affected.push({ vendor, product, version: String(ver), start: '', startIncl: true, end: '', endIncl: false });
      added = true;
    }
    if (!added) out.affected.push({ vendor, product, version: '', start: '', startIncl: true, end: '', endIncl: false });
  }
  return out;
}

// Generic tables (CSV or JSON rows): columns guessed from common names in English and French.
const COLS = {
  id: ['cve', 'cve id', 'cveid', 'cve_id', 'id', 'vulnerability id', 'vuln id', 'identifier', 'identifiant', 'reference', 'référence', 'plugin cve'],
  title: ['title', 'name', 'vulnerability', 'vulnerability name', 'vulnerabilityname', 'summary', 'titre', 'nom', 'plugin name', 'synopsis'],
  description: ['description', 'details', 'short description', 'shortdescription', 'détails', 'resume', 'résumé'],
  vendor: ['vendor', 'vendorproject', 'vendor project', 'editor', 'éditeur', 'editeur', 'fournisseur', 'publisher'],
  product: ['product', 'produit', 'software', 'logiciel', 'application', 'package', 'component', 'composant'],
  version: ['version', 'versions', 'affected version', 'affected versions', 'version affectée'],
  fixed: ['fixed version', 'fixed in', 'version corrigée', 'patched version'],
  cpe: ['cpe', 'cpe23', 'cpe 2.3', 'cpe uri'],
  severity: ['severity', 'risk', 'sévérité', 'severite', 'criticité', 'criticite', 'gravité', 'gravite', 'base severity'],
  cvss: ['cvss', 'cvss score', 'cvss3', 'cvss v3', 'cvss v3.1 base score', 'base score', 'score'],
  published: ['published', 'date', 'date added', 'dateadded', 'publication', 'publié', 'publie', 'first seen'],
  fix: ['solution', 'fix', 'remediation', 'required action', 'requiredaction', 'correctif', 'remédiation', 'remediation action'],
  due: ['due date', 'duedate', 'échéance', 'echeance'],
  ransomware: ['knownransomwarecampaignuse', 'ransomware'],
};
const normHead = (h) => String(h ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_\-./]+/g, ' ').replace(/\s+/g, ' ').trim();

export function guessColumns(headers) {
  const out = {};
  const taken = new Set();
  for (const [field, names] of Object.entries(COLS)) {
    const wanted = names.map(normHead);
    const h = headers.find((x) => !taken.has(x) && wanted.includes(normHead(x)));
    if (h) {
      out[field] = h;
      taken.add(h);
    }
  }
  return out;
}

function fromRow(row, cols, source) {
  const get = (f) => (cols[f] ? String(row[cols[f]] ?? '').trim() : '');
  const rawId = get('id');
  const id = (rawId.match(/\b(CVE-\d{4}-\d{4,})\b/i)?.[1] ?? rawId).toUpperCase().slice(0, 60);
  if (!id) return null;
  const out = blank(id, source);
  out.title = text(get('title'), 300);
  out.description = text(get('description'));
  const score = Number(get('cvss').replace(',', '.'));
  if (Number.isFinite(score) && score > 0) out.cvss = score;
  out.severity = sevWord(get('severity')) || severityOf(out.cvss);
  out.published = isoDate(get('published'));
  out.fix = text(get('fix'), 1000);
  out.due = isoDate(get('due'));
  out.ransomware = /^(known|yes|oui|true)$/i.test(get('ransomware'));
  if (cols.ransomware && cols.due) out.kev = true; // a KEV export saved as CSV
  for (const c of get('cpe').split(/[\s;,]+/).filter(Boolean)) {
    const p = parseCpe(c);
    if (p) out.affected.push({ vendor: p.vendor, product: p.product, version: p.version, start: '', startIncl: true, end: '', endIncl: false });
  }
  const product = key(get('product'));
  if (product) {
    const vendor = key(get('vendor'));
    const fixed = get('fixed');
    const versions = get('version')
      .split(/[;,|]+/)
      .map((v) => v.trim())
      .filter(Boolean);
    const ranged = versions.map((v) => /^(<=?|>=?)\s*(.+)$/.exec(v)).filter(Boolean);
    if (fixed) out.affected.push({ vendor, product, version: '', start: '', startIncl: true, end: fixed, endIncl: false });
    else if (ranged.length) {
      const aff = { vendor, product, version: '', start: '', startIncl: true, end: '', endIncl: false };
      for (const [, op, v] of ranged) {
        if (op.startsWith('<')) Object.assign(aff, { end: v, endIncl: op === '<=' });
        else Object.assign(aff, { start: v, startIncl: op === '>=' });
      }
      out.affected.push(aff);
    } else if (versions.length) for (const v of versions.slice(0, 50)) out.affected.push({ vendor, product, version: v, start: '', startIncl: true, end: '', endIncl: false });
    else out.affected.push({ vendor, product, version: '', start: '', startIncl: true, end: '', endIncl: false });
  }
  if (!out.affected.length && !cveLike(id)) return null;
  return out;
}

/**
 * Read a feed. `data` is parsed JSON (object or array) or a table { headers, rows } from a CSV.
 * @returns {{ format: string, vulns: object[], skipped: number }}
 */
export function parseFeed(data) {
  const done = (format, list) => {
    const vulns = merge(list.filter(Boolean));
    return { format, vulns, skipped: list.length - list.filter(Boolean).length };
  };
  if (data && Array.isArray(data.headers) && Array.isArray(data.rows)) {
    const cols = guessColumns(data.headers);
    if (!cols.id) throw new Error('no-id-column');
    const kev = Boolean(cols.ransomware && cols.vendor && cols.due);
    return done(kev ? 'kev' : 'csv', data.rows.map((r) => (kev ? fromKev(Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/[^a-zA-Z]/g, '').replace(/^cveid$/i, 'cveID'), v]))) : fromRow(r, cols, 'csv'))));
  }
  if (data && Array.isArray(data.vulnerabilities) && (data.catalogVersion || data.vulnerabilities[0]?.cveID)) return done('kev', data.vulnerabilities.map(fromKev));
  if (data && Array.isArray(data.vulnerabilities) && data.vulnerabilities[0]?.cve) return done('nvd', data.vulnerabilities.map(fromNvd2));
  if (data && Array.isArray(data.CVE_Items)) return done('nvd', data.CVE_Items.map(fromNvd11));
  const osvList = Array.isArray(data) ? data : Array.isArray(data?.vulns) ? data.vulns : data?.affected ? [data] : null;
  if (osvList && osvList.some((v) => v?.affected || (v?.id && (v.summary || v.details)))) return done('osv', osvList.map(fromOsv));
  if (Array.isArray(data) && data.length && typeof data[0] === 'object') {
    const headers = [...new Set(data.slice(0, 50).flatMap((r) => Object.keys(r ?? {})))];
    return parseFeed({ headers, rows: data.map((r) => Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : v]))) });
  }
  throw new Error('unknown-format');
}

/** Entries with the same id in one file are combined. */
function merge(list) {
  const byId = new Map();
  for (const v of list) {
    v.refs = (v.refs ?? []).filter((r) => /^https?:\/\//i.test(r)).map((r) => String(r).slice(0, 500));
    const prev = byId.get(v.id);
    byId.set(v.id, prev ? combine(prev, v) : v);
  }
  return [...byId.values()].map((v) => ({ ...v, affected: dedupe(v.affected).slice(0, 500) }));
}

const affKey = (a) => [a.vendor, a.product, a.version, a.start, a.startIncl, a.end, a.endIncl].join('|');
const dedupe = (list) => [...new Map(list.map((a) => [affKey(a), a])).values()];

/** Combine what two sources know about one vulnerability (an NVD entry and its KEV listing, say). */
export function combine(a, b) {
  const pick = (x, y) => (x !== '' && x !== null && x !== undefined ? x : y);
  return {
    id: a.id,
    source: a.source === b.source ? a.source : [...new Set(`${a.source},${b.source}`.split(','))].join(','),
    title: pick(a.title, b.title),
    description: (b.description?.length ?? 0) > (a.description?.length ?? 0) ? b.description : a.description,
    severity: SEVERITIES.indexOf(a.severity || 'none') <= SEVERITIES.indexOf(b.severity || 'none') ? a.severity || b.severity : b.severity,
    cvss: pick(a.cvss, b.cvss),
    published: [a.published, b.published].filter(Boolean).sort()[0] ?? '',
    updated: [a.updated, b.updated].filter(Boolean).sort().pop() ?? '',
    kev: a.kev || b.kev,
    ransomware: a.ransomware || b.ransomware,
    fix: pick(a.fix, b.fix),
    due: pick(a.due, b.due),
    refs: [...new Set([...(a.refs ?? []), ...(b.refs ?? [])])].slice(0, 15),
    cwe: [...new Set([...(a.cwe ?? []), ...(b.cwe ?? [])])],
    affected: dedupe([...(a.affected ?? []), ...(b.affected ?? [])]),
  };
}

// ---------- matching ----------
/**
 * The products an asset is made of, from its technology: { vendor, product, prefix, version, guessed }.
 * `platforms` is the catalog (PLATFORMS) used to expand a platform id into its CPE names, and to guess the
 * platform from the asset's name when no technology is recorded.
 */
export function assetProducts(asset, platforms = []) {
  const tech = asset?.tech ?? {};
  const version = String(tech.version ?? '').trim();
  const out = [];
  const cpe = parseCpe(tech.cpe);
  if (cpe) out.push({ vendor: cpe.vendor, product: cpe.product, prefix: false, version: cpe.version || version, guessed: false });
  if (tech.product) out.push({ vendor: key(tech.vendor), product: key(tech.product), prefix: false, version, guessed: false });
  const platform = platforms.find((p) => p.id === tech.platform) ?? (out.length ? null : guessPlatform(asset, platforms));
  if (platform) {
    const guessed = platform.id !== tech.platform;
    for (const c of platform.cpe ?? []) {
      const [vendor, product = ''] = c.split(':');
      out.push({ vendor: key(vendor), product: key(product.replace(/\*$/, '')), prefix: product.endsWith('*'), version, guessed });
    }
  }
  return dedupe(out.map((x) => ({ ...x, start: '', end: '' }))).map(({ start, end, ...x }) => x);
}

/** The catalog platform an asset's name, description or tags mention, if any (longest keyword wins). */
export function guessPlatform(asset, platforms = []) {
  const hay = ` ${[asset?.name, asset?.description, asset?.tags, asset?.tech?.product].filter(Boolean).join(' ').toLowerCase().replace(/[^a-z0-9.+]+/g, ' ')} `;
  let best = null;
  let len = 0;
  for (const p of platforms) {
    for (const k of p.keywords ?? []) {
      const kw = ` ${String(k).toLowerCase().replace(/[^a-z0-9.+]+/g, ' ').trim()} `;
      if (kw.length > len && hay.includes(kw)) {
        best = p;
        len = kw.length;
      }
    }
  }
  return best;
}

/** Whether an affected product entry names one of the asset's products. */
export function productMatches(ap, aff) {
  if (ap.vendor && aff.vendor && ap.vendor !== aff.vendor) return false;
  if (!ap.product) return false;
  if (aff.product === ap.product) return true;
  if (ap.prefix && aff.product.startsWith(ap.product)) return true;
  // A feed naming the product family ("windows") matches an asset on a member of it ("windows_server_2019").
  if (ap.vendor && aff.vendor && ap.product.startsWith(`${aff.product}_`)) return true;
  return false;
}

/**
 * Match vulnerabilities to an asset. Each vulnerability is { id, …, affected: [...] }.
 * @returns {{ vuln, confidence: 'version'|'product'|'likely', product }[]} best confidence per vulnerability
 */
export function matchAsset(asset, vulns, platforms = []) {
  const products = assetProducts(asset, platforms);
  if (!products.length) return [];
  const rank = { version: 0, product: 1, likely: 2 };
  const out = [];
  for (const v of vulns) {
    let best = null;
    for (const ap of products) {
      const entries = (v.affected ?? []).filter((aff) => productMatches(ap, aff));
      if (!entries.length) continue;
      // When a feed states which versions are affected, that decides: an entry without versions (a KEV
      // listing, say) does not override a range that leaves the asset's version out.
      const checked = entries.map((aff) => ({ aff, inRange: versionAffected(ap.version, aff) }));
      const stated = checked.filter((x) => x.inRange !== null);
      let hit;
      if (stated.length) hit = stated.find((x) => x.inRange);
      else hit = checked[0];
      if (!hit) continue;
      const confidence = ap.guessed ? 'likely' : hit.inRange ? 'version' : 'product';
      if (!best || rank[confidence] < rank[best.confidence]) best = { vuln: v, confidence, product: `${hit.aff.vendor}:${hit.aff.product}` };
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => rank[a.confidence] - rank[b.confidence] || SEVERITIES.indexOf(a.vuln.severity || 'none') - SEVERITIES.indexOf(b.vuln.severity || 'none') || Number(b.vuln.kev) - Number(a.vuln.kev));
}

/**
 * Whether a match is solid enough to be added to the risks automatically after an import and announced:
 * the version is affected, or the product is recorded and the flaw is exploited in the wild or high/critical,
 * or (when the product was only guessed from the name) the flaw is known to be exploited.
 */
export function worthAlerting(m) {
  if (m.confidence === 'version') return true;
  if (m.confidence === 'product') return m.vuln.kev || ['critical', 'high'].includes(m.vuln.severity);
  return m.vuln.kev;
}

/** Catalog weaknesses that usually apply to an asset, from its type and platform. */
export function weaknessesFor(asset, { weaknesses = [], platforms = [] } = {}) {
  const tech = asset?.tech ?? {};
  const platform = platforms.find((p) => p.id === tech.platform) ?? guessPlatform(asset, platforms);
  return weaknesses
    .map((w) => {
      const why = [];
      if (platform && w.platforms?.includes(platform.id)) why.push('platform');
      else if (platform && w.families?.includes(platform.family)) why.push('family');
      else if (w.types?.includes(asset?.type)) why.push('type');
      return why.length ? { weakness: w, reason: why[0], platform } : null;
    })
    .filter(Boolean)
    .sort((a, b) => ['platform', 'family', 'type'].indexOf(a.reason) - ['platform', 'family', 'type'].indexOf(b.reason) || SEVERITIES.indexOf(a.weakness.severity) - SEVERITIES.indexOf(b.weakness.severity));
}
