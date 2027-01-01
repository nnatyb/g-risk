// Weaknesses and vulnerabilities of the assets linked to risks: importing feeds, refreshing the risks after
// an import, alerting the people concerned, and the view a risk or an asset shows.
import zlib from 'node:zlib';
import { L } from '../core/i18n.js';
import { parseFeed, parseCpe, combine, matchAsset, worthAlerting, weaknessesFor, assetProducts, guessPlatform, key as cpeKey } from '../core/vulns.js';
import { parseCsv, tableToObjects } from '../core/assets.js';
import { PLATFORMS, WEAKNESSES } from '../core/kb/weaknesses.js';
import { unzip, readXlsx } from './xlsx.js';
import { HttpError } from './http.js';
import { APP_NAME } from '../core/app.js';

export const WEAKNESS_STATUSES = ['new', 'confirmed', 'fixed', 'dismissed'];
const MAX_VULNS_PER_ASSET = 300;

/** Clean the technology of an asset as sent by the browser. */
export function cleanTech(t = {}, existing = {}) {
  const src = t && typeof t === 'object' ? t : existing ?? {};
  const str = (v, n = 120) => String(v ?? '').trim().slice(0, n);
  const out = {};
  // A platform id, or a name as typed in a spreadsheet ("Windows Server 2019") matched to the catalog.
  const raw = str(src.platform, 120);
  const platform = PLATFORMS.find((p) => p.id === raw) ?? PLATFORMS.find((p) => p.label.toLowerCase() === raw.toLowerCase()) ?? (raw ? guessPlatform({ name: raw }, PLATFORMS) : null);
  if (platform) out.platform = platform.id;
  for (const k of ['vendor', 'product', 'version']) if (str(src[k])) out[k] = str(src[k]);
  const cpe = str(src.cpe, 300);
  if (cpe && parseCpe(cpe)) out.cpe = cpe;
  return out;
}

/** Read an uploaded feed: JSON, CSV, Excel, optionally gzip-compressed or in a ZIP archive. */
export function readFeedFile(name, buf) {
  try {
    return readFeed(name, buf);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (['ERR_BUFFER_TOO_LARGE', 'ERR_STRING_TOO_LONG'].includes(e.code)) throw new HttpError(400, 'This file is too large once decompressed. Import smaller feeds, such as one year at a time.');
    throw new HttpError(400, 'This file could not be read: it is damaged or incomplete. Download it again.');
  }
}

function readFeed(name, buf) {
  const lower = String(name ?? '').toLowerCase();
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    buf = zlib.gunzipSync(buf, { maxOutputLength: 500_000_000 });
  } else if (buf[0] === 0x50 && buf[1] === 0x4b && !lower.endsWith('.xlsx')) {
    const files = [...unzip(buf, { wanted: (n) => /\.(json|csv)$/i.test(n) }).entries()];
    if (!files.length) throw new HttpError(400, 'The archive holds no JSON or CSV file');
    // Several files (e.g. OSV per-package archives): read each and combine.
    const all = files.map(([n, b]) => readFeed(n, b));
    return { format: all[0].format, vulns: all.flatMap((x) => x.vulns), skipped: all.reduce((s, x) => s + x.skipped, 0) };
  }
  if (lower.endsWith('.xlsx')) return parseFeed(tableToObjects(readXlsx(buf)));
  let text = buf.toString('utf8').replace(/^﻿/, '');
  try {
    if (/^\s*[[{]/.test(text)) return parseFeed(JSON.parse(text));
    return parseFeed(parseCsv(text));
  } catch (e) {
    if (e.message === 'no-id-column') throw new HttpError(400, 'This table has no column with the vulnerability identifiers (CVE, ID…)');
    if (e.message === 'unknown-format' || e instanceof SyntaxError) throw new HttpError(400, 'This file is not a vulnerability feed CYPHER-Risk can read. Use a CISA KEV, NVD or OSV JSON file, or a CSV file with CVE and product columns.');
    throw e;
  } finally {
    text = null;
  }
}

export class VulnService {
  constructor({ store, notifier, events, iam }) {
    this.store = store;
    this.notifier = notifier;
    this.events = events;
    this.iam = iam;
  }

  /** Vulnerabilities matching an asset (best confidence first). */
  assetVulns(asset, cache = new Map()) {
    if (cache.has(asset.id)) return cache.get(asset.id);
    const products = assetProducts(asset, PLATFORMS);
    const found = products.length ? matchAsset(asset, this.store.vulnsForProducts(products), PLATFORMS) : [];
    cache.set(asset.id, found);
    return found;
  }

  /**
   * Import a feed, then refresh every open risk linked to an affected asset: new, solid matches are recorded
   * as 'new' on the risk and the people concerned are alerted.
   */
  importFeed({ name, buf, user }) {
    const { format, vulns, skipped } = readFeedFile(name, buf);
    if (!vulns.length) throw new HttpError(400, 'No vulnerability was found in this file');
    const importId = this.store.addVulnImport({ userId: user?.id, file: String(name ?? '').slice(0, 200), format });
    const counts = this.store.upsertVulns(vulns, importId, combine);
    const refreshed = this.refreshRisks({ changed: new Set(vulns.map((v) => v.id)), actor: user });
    this.store.finishVulnImport(importId, { ...counts, risks: refreshed.risks });
    this.store.audit({ userId: user?.id, entity: 'vulnerabilities', entityId: String(importId), action: 'import', summary: `${name}: ${counts.added} new, ${counts.updated} updated` });
    return { format, total: vulns.length, skipped, added: counts.added, updated: counts.updated, unchanged: counts.unchanged, risks: refreshed.risks, alerts: refreshed.alerts, findings: refreshed.findings };
  }

  /**
   * Look for vulnerabilities on the assets of open risks and record the new ones. `changed` limits this to
   * vulnerabilities touched by an import. Returns { risks, findings, alerts }.
   */
  refreshRisks({ changed = null, actor = null } = {}) {
    const cache = new Map();
    const assets = new Map();
    const told = new Set(); // assets whose outside owner was already told
    let risks = 0;
    let findings = 0;
    let alerts = 0;
    for (const { riskId, assetIds } of this.store.risksWithAssets()) {
      const risk = this.store.getRisk(riskId);
      if (!risk) continue;
      const added = [];
      for (const assetId of assetIds) {
        if (!assets.has(assetId)) assets.set(assetId, this.store.getAsset(assetId));
        const asset = assets.get(assetId);
        if (!asset || asset.status === 'retired') continue;
        for (const m of this.assetVulns(asset, cache)) {
          if (changed && !changed.has(m.vuln.id)) continue;
          if (!worthAlerting(m)) continue;
          if (this.store.addNewRiskWeakness(risk.id, asset.id, `vuln:${m.vuln.id}`)) added.push({ asset, m });
        }
      }
      if (!added.length) continue;
      risks++;
      findings += added.length;
      alerts += this.alert(risk, added, actor, told);
    }
    return { risks, findings, alerts };
  }

  /** Tell the risk owner, treatment and action owners, owners of the affected assets and register owners. */
  alert(risk, added, actor, told = new Set()) {
    const reg = this.store.getRegister(risk.register_id);
    if (!reg) return 0;
    const people = new Set([risk.owner_id, risk.treatment?.owner_id, ...(risk.treatment?.actions ?? []).map((a) => a.owner_id), ...added.map((x) => x.asset.owner_id)]);
    // Register owners as shared, not every administrator.
    for (const m of this.store.listMembers(reg.id)) {
      if (m.role !== 'owner') continue;
      for (const id of m.principal_type === 'group' ? this.store.groupMembers(m.principal_id).map((u) => u.id) : [m.principal_id]) people.add(id);
    }
    people.delete(null);
    people.delete(undefined);
    const active = [...people].map((id) => this.store.getUser(id)).filter((u) => u && !u.disabled);
    // The risk is only named to people who can open its register; other asset owners hear about the asset.
    const ids = active.filter((u) => this.iam.registerRole(u, reg.id)).map((u) => u.id);
    const outside = active.filter((u) => !ids.includes(u.id)).map((u) => u.id);
    const kev = added.filter((x) => x.m.vuln.kev).length;
    const first = added[0].m.vuln;
    const title =
      added.length === 1
        ? L('New vulnerability {id} on {asset}, linked to risk {ref} “{risk}”', { id: first.id, asset: `${added[0].asset.ref} ${added[0].asset.name}`, ref: String(risk.ref), risk: risk.title.slice(0, 80) })
        : kev
          ? L('{n} new vulnerabilities, {kev} exploited in the wild, on the assets of risk {ref} “{risk}”', { n: added.length, kev, ref: String(risk.ref), risk: risk.title.slice(0, 80) })
          : L('{n} new vulnerabilities on the assets of risk {ref} “{risk}”', { n: added.length, ref: String(risk.ref), risk: risk.title.slice(0, 80) });
    // The import is not "someone's" action here: everybody concerned is told, including the importer.
    this.notifier.send(ids, { type: 'vulnerability', title, link: `#/registers/${reg.id}/risks/${risk.id}?weak=1`, actorId: null });
    this.store.audit({ userId: actor?.id ?? null, registerId: reg.id, entity: 'risk', entityId: risk.id, action: 'vulnerabilities', summary: `${risk.ref}: ${added.map((x) => x.m.vuln.id).join(', ').slice(0, 400)}` });
    this.events.publish('risk', { registerId: reg.id, riskId: risk.id, action: 'updated', by: APP_NAME, byId: null }, this.store.registerUserIds(reg.id));
    return ids.length + this.alertAssetOwners(added, outside, told);
  }

  /** Asset owners without access to the risk register: once per asset, without naming the risk. */
  alertAssetOwners(added, userIds, told) {
    let sent = 0;
    for (const asset of new Set(added.map((x) => x.asset))) {
      if (!userIds.includes(asset.owner_id) || told.has(asset.id)) continue;
      told.add(asset.id);
      const found = added.filter((x) => x.asset === asset);
      const label = `${asset.ref} ${asset.name}`;
      const canOpen = this.iam.registerRole(this.store.getUser(asset.owner_id), asset.register_id);
      const title = found.length === 1 ? L('New vulnerability {id} on {asset}', { id: found[0].m.vuln.id, asset: label }) : L('{n} new vulnerabilities on {asset}', { n: found.length, asset: label });
      this.notifier.send([asset.owner_id], { type: 'vulnerability', title, link: canOpen ? `#/assets/${asset.register_id}/a/${asset.id}` : null, actorId: null });
      sent++;
    }
    return sent;
  }

  /** What a risk page shows: for each linked asset, catalog weaknesses and matching vulnerabilities. */
  riskView(risk) {
    const stored = this.store.listRiskWeaknesses(risk.id);
    const state = new Map(stored.map((s) => [`${s.asset_id}|${s.key}`, s]));
    const cache = new Map();
    const assets = (risk.asset_ids ?? []).map((id) => this.store.getAsset(id)).filter(Boolean);
    return {
      assets: assets.map((asset) => this.assetView(asset, { state, cache })),
      counts: {
        new: stored.filter((s) => s.status === 'new').length,
        confirmed: stored.filter((s) => s.status === 'confirmed').length,
      },
    };
  }

  /** One asset: its platform, catalog weaknesses and vulnerabilities, with what was decided for a risk. */
  assetView(asset, { state = new Map(), cache = new Map() } = {}) {
    const st = (k) => state.get(`${asset.id}|${k}`);
    const vulns = this.assetVulns(asset, cache);
    const weak = weaknessesFor(asset, { weaknesses: WEAKNESSES, platforms: PLATFORMS });
    const platform = weak[0]?.platform ?? PLATFORMS.find((p) => p.id === asset.tech?.platform) ?? null;
    return {
      asset: { id: asset.id, ref: asset.ref, name: asset.name, type: asset.type, status: asset.status, tech: asset.tech ?? {}, owner: asset.owner, register_id: asset.register_id },
      platform: platform ? { id: platform.id, label: platform.label, family: platform.family, guessed: platform.id !== asset.tech?.platform } : null,
      weaknesses: weak.map(({ weakness, reason }) => {
        const k = `wk:${weakness.id}`;
        return { key: k, id: weakness.id, reason, status: st(k)?.status ?? '', note: st(k)?.note ?? '' };
      }),
      vulns: vulns.slice(0, MAX_VULNS_PER_ASSET).map((m) => {
        const k = `vuln:${m.vuln.id}`;
        const v = m.vuln;
        return {
          key: k,
          id: v.id,
          title: v.title,
          description: v.description.slice(0, 600),
          severity: v.severity,
          cvss: v.cvss,
          kev: v.kev,
          ransomware: v.ransomware,
          fix: v.fix,
          due: v.due,
          published: v.published,
          refs: v.refs.slice(0, 5),
          confidence: m.confidence,
          product: m.product,
          alert: worthAlerting(m),
          status: st(k)?.status ?? '',
          note: st(k)?.note ?? '',
        };
      }),
      vulnTotal: vulns.length,
    };
  }
}

export { cpeKey };
