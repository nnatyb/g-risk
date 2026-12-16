// Asset registers: their assets and dependencies, import and export, and the risks linked to each asset.
import crypto from 'node:crypto';
import { cleanTech } from '../vulnservice.js';
import { PLATFORMS } from '../../core/kb/weaknesses.js';
import { HttpError, rawResponse as raw } from '../http.js';
import { L, makeT, N_, localize } from '../../core/i18n.js';
import { normalizeAssetConfig, DEFAULT_ASSET_CONFIG, ASSET_STATUSES, guessMapping, rowsToAssets, parseCsv, parseJsonAssets, tableToObjects } from '../../core/assets.js';
import { currentResult, bandsOf } from '../../core/stats.js';
import { readXlsx } from '../xlsx.js';
import { assetRegisterView } from '../services.js';

const MAX_IMPORT_ROWS = 5000;
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const fileSafe = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'assets';

// A small example inventory, in the creator's language: an online shop and what it relies on.
const SAMPLE = [
  { key: 'customers', name: N_('Customer personal data'), type: 'information', category: 'primary', valuation: { confidentiality: 4, integrity: 3, availability: 2 }, classification: 'Confidential' },
  { key: 'orders', name: N_('Online ordering and payment'), type: 'process', category: 'primary', valuation: { confidentiality: 3, integrity: 4, availability: 4 } },
  { key: 'shop', name: N_('E-commerce website'), type: 'application', category: 'supporting', supported: ['customers', 'orders'] },
  { key: 'db', name: N_('Customer database'), type: 'application', category: 'supporting', supported: ['customers'] },
  { key: 'cloud', name: N_('Cloud hosting'), type: 'cloud', category: 'supporting', supported: ['shop', 'db'] },
  { key: 'psp', name: N_('Payment service provider'), type: 'supplier', category: 'supporting', supported: ['orders'] },
  { key: 'laptops', name: N_('Staff laptops'), type: 'hardware', category: 'supporting', supported: ['customers'], valuation: { confidentiality: 2, integrity: 2, availability: 2 } },
  { key: 'support', name: N_('Customer service team'), type: 'people', category: 'supporting', supported: ['customers', 'orders'] },
];

export function assetRoutes(router, ctx) {
  const { store, iam, events } = ctx;
  const publish = (registerId, data) => events.publish('assets', { registerId, ...data }, store.registerUserIds(registerId));
  const access = (auth, id, needed) => ctx.registerAccess(auth, id, needed, 'asset');

  // ----- asset registers -----
  router.get('/api/asset-registers', ({ auth }) => {
    const ids = iam.accessibleRegisterIds(auth.user);
    return store
      .listRegisters('asset')
      .filter((r) => !ids || ids.has(r.id))
      .map((r) => ({ ...r, myRole: iam.registerRole(auth.user, r.id) }));
  });

  router.post('/api/asset-registers', async ({ req, auth, body }) => {
    if (!iam.isGlobal(auth.user, 'admin', 'manager')) throw new HttpError(403, 'Only risk managers and administrators can create asset registers');
    const b = await body();
    const name = str(b.name, 200);
    if (!name) throw new HttpError(400, 'An asset register name is required');
    const t = makeT(ctx.lang(req, auth));
    // The default settings are stored in the creator's language, so the register reads naturally to them.
    const config = normalizeAssetConfig(b.config ?? localizedDefaults(t));
    const reg = store.createRegister({ id: crypto.randomUUID(), kind: 'asset', name, description: str(b.description, 5000), owner: str(b.owner ?? auth.user.display_name, 200), config, userId: auth.user.id });
    if (b.sample) {
      const ids = {};
      for (const s of SAMPLE) ids[s.key] = crypto.randomUUID();
      store.tx(() => {
        for (const s of SAMPLE) {
          store.saveAsset({ id: ids[s.key], register_id: reg.id, name: t(s.name), type: s.type, category: s.category, valuation: s.valuation ?? {}, classification: s.classification ? t(s.classification) : '', owner: '', status: 'active', data: {} }, auth.user.id, { audit: false });
        }
        for (const s of SAMPLE) if (s.supported) for (const k of s.supported) store.db.prepare('INSERT OR IGNORE INTO asset_supports (asset_id, supported_by) VALUES (?, ?)').run(ids[k], ids[s.key]);
      });
    }
    return store.getRegister(reg.id);
  });

  router.get('/api/asset-registers/:id', ({ req, params, auth }) => {
    const { reg, role } = access(auth, params.id, 'viewer');
    const view = assetRegisterView(store, reg.id);
    const lang = ctx.lang(req, auth);
    // Risks on these assets, from the risk registers this person can open.
    const linked = store.linkedRiskRegisters(reg.id).map((r) => ({ ...r, methodology_name: ctx.catalog[lang]?.[r.methodology_id]?.name || r.methodology_name, myRole: iam.registerRole(auth.user, r.id) }));
    const visible = new Map();
    const risksByAsset = {};
    for (const link of store.assetRiskLinks(reg.id)) {
      if (!visible.has(link.register_id)) {
        const rr = store.getRegister(link.register_id);
        const ok = rr && iam.registerRole(auth.user, rr.id);
        const method = ok ? ctx.localizeMethod(rr.methodology, lang) : null;
        const order = ok ? bandsOf(method).map((x) => x.id) : [];
        visible.set(link.register_id, ok ? { reg: rr, method, order, appetite: order.indexOf(method.components.levels.appetite), risks: new Map() } : null);
      }
      const v = visible.get(link.register_id);
      if (!v) continue;
      let risk = v.risks.get(link.risk_id);
      if (!risk) {
        risk = ctx.localizeRisk(store.getRisk(link.risk_id), v.method);
        v.risks.set(link.risk_id, risk);
      }
      const cur = currentResult(risk);
      (risksByAsset[link.asset_id] ??= []).push({ id: risk.id, register_id: v.reg.id, register_name: v.reg.name, ref: risk.ref, title: risk.title, status: risk.status, band: cur?.band ?? null, normalized: cur?.normalized ?? null, aboveAppetite: Boolean(cur?.band) && v.appetite >= 0 && v.order.indexOf(cur.band.id) > v.appetite });
    }
    return {
      ...reg,
      config: view.config,
      assets: view.assets.map((a) => ({ ...a, risks: risksByAsset[a.id] ?? [] })),
      supports: view.supports,
      linked,
      myRole: role,
      members: store.listMembers(reg.id),
    };
  });

  router.put('/api/asset-registers/:id', async ({ params, auth, body }) => {
    const { reg } = access(auth, params.id, 'editor');
    const b = await body();
    const fields = {};
    for (const k of ['name', 'description', 'owner', 'scope']) if (typeof b[k] === 'string') fields[k] = b[k].slice(0, k === 'name' ? 200 : 20000);
    if (fields.name !== undefined && !fields.name.trim()) throw new HttpError(400, 'An asset register name is required');
    if (b.config) fields.config = normalizeAssetConfig(b.config);
    const out = store.updateRegister(reg.id, fields, auth.user.id);
    publish(reg.id, { action: 'register', by: auth.user.display_name, byId: auth.user.id });
    return out;
  });

  router.del('/api/asset-registers/:id', ({ params, auth }) => {
    const { reg } = access(auth, params.id, 'owner');
    store.deleteRegister(reg.id, auth.user.id);
    return { ok: true };
  });

  // ----- assets -----
  function cleanAsset(b, existing, reg, config) {
    const name = str(b.name ?? existing?.name, 200);
    if (!name) throw new HttpError(400, 'An asset name is required');
    const ref = str(b.ref ?? existing?.ref ?? '', 40);
    if (ref) {
      const clash = store.db.prepare('SELECT id FROM assets WHERE register_id = ? AND lower(ref) = lower(?) AND id != ?').get(reg.id, ref, existing?.id ?? '');
      if (clash) throw new HttpError(400, L('Another asset already has the reference {ref}', { ref }));
    }
    const typeIn = b.type ?? existing?.type ?? '';
    const type = config.types.some((x) => x.id === typeIn) ? typeIn : '';
    const typeCategory = config.types.find((x) => x.id === type)?.category;
    const category = ['primary', 'supporting'].includes(b.category) ? b.category : existing?.category ?? typeCategory ?? 'supporting';
    const max = config.scale.length;
    const valIn = b.valuation ?? existing?.valuation ?? {};
    const valuation = {};
    for (const c of config.criteria) {
      const v = Math.round(Number(valIn[c.id]));
      if (Number.isFinite(v) && v > 0) valuation[c.id] = Math.min(max, v);
    }
    const dataIn = b.data ?? existing?.data ?? {};
    const data = {};
    for (const f of config.fields) if (dataIn[f.id] !== undefined && dataIn[f.id] !== '') data[f.id] = str(dataIn[f.id], 2000);
    const ownerId = b.owner_id !== undefined ? b.owner_id || null : existing?.owner_id ?? null;
    const owner = ownerId ? store.getUser(ownerId) : null;
    if (ownerId && !owner) throw new HttpError(400, 'Unknown asset owner');
    let supportedBy;
    if (Array.isArray(b.supported_by)) {
      const ids = new Set(store.listAssets(reg.id).map((a) => a.id));
      supportedBy = [...new Set(b.supported_by.map(String))].filter((id) => ids.has(id) && id !== existing?.id);
    }
    return {
      id: existing?.id ?? crypto.randomUUID(),
      register_id: reg.id,
      ref,
      name,
      type,
      category,
      description: str(b.description ?? existing?.description, 10000),
      owner_id: ownerId,
      owner: owner?.display_name ?? str(b.owner ?? existing?.owner, 200),
      custodian: str(b.custodian ?? existing?.custodian, 200),
      location: str(b.location ?? existing?.location, 200),
      classification: str(b.classification ?? existing?.classification, 60),
      status: Object.hasOwn(ASSET_STATUSES, b.status) ? b.status : existing?.status ?? 'active',
      tags: str(b.tags ?? existing?.tags, 300),
      valuation,
      data,
      tech: cleanTech(b.tech, existing?.tech),
      supported_by: supportedBy,
    };
  }

  const canEditAsset = (auth, role, asset) => iam.atLeast(role, 'editor') || (role === 'contributor' && [asset.owner_id, asset.created_by].includes(auth.user.id));
  const withComputed = (regId, id) => assetRegisterView(store, regId).assets.find((a) => a.id === id);

  router.post('/api/asset-registers/:id/assets', async ({ params, auth, body }) => {
    const { reg } = access(auth, params.id, 'contributor');
    const a = cleanAsset(await body(), null, reg, normalizeAssetConfig(reg.config));
    const saved = store.saveAsset(a, auth.user.id);
    publish(reg.id, { action: 'created', assetId: saved.id, by: auth.user.display_name, byId: auth.user.id });
    return withComputed(reg.id, saved.id);
  });

  router.get('/api/assets/:id', ({ params, auth }) => {
    const asset = store.getAsset(params.id);
    if (!asset) throw new HttpError(404, 'Asset not found');
    const { reg, role } = access(auth, asset.register_id, 'viewer');
    return { ...withComputed(reg.id, asset.id), canEdit: canEditAsset(auth, role, asset) };
  });

  router.put('/api/assets/:id', async ({ params, auth, body }) => {
    const existing = store.getAsset(params.id);
    if (!existing) throw new HttpError(404, 'Asset not found');
    const { reg, role } = access(auth, existing.register_id, 'contributor');
    if (!canEditAsset(auth, role, existing)) throw new HttpError(403, 'Contributors can only edit assets they own or added');
    const b = await body();
    if (b.version !== undefined && Number(b.version) !== existing.version && !b.force) {
      const by = existing.updated_by ? store.getUser(existing.updated_by)?.display_name : null;
      throw new HttpError(409, by ? L('{name} saved this asset while you were editing it.', { name: by }) : L('Someone saved this asset while you were editing it.'), { current: withComputed(reg.id, existing.id) });
    }
    const saved = store.saveAsset(cleanAsset(b, existing, reg, normalizeAssetConfig(reg.config)), auth.user.id);
    publish(reg.id, { action: 'updated', assetId: saved.id, by: auth.user.display_name, byId: auth.user.id });
    return withComputed(reg.id, saved.id);
  });

  router.del('/api/assets/:id', ({ params, auth }) => {
    const existing = store.getAsset(params.id);
    if (!existing) throw new HttpError(404, 'Asset not found');
    const { reg } = access(auth, existing.register_id, 'editor');
    store.deleteAsset(existing.id, auth.user.id);
    publish(reg.id, { action: 'deleted', assetId: existing.id, by: auth.user.display_name, byId: auth.user.id });
    return { ok: true };
  });

  // ----- import -----
  function readFile(b) {
    const name = String(b.name ?? '').toLowerCase();
    let buf;
    try {
      buf = Buffer.from(String(b.content ?? ''), 'base64');
    } catch {
      buf = Buffer.alloc(0);
    }
    if (!buf.length) throw new HttpError(400, 'The file is empty');
    try {
      let table;
      if (name.endsWith('.xlsx') || (buf[0] === 0x50 && buf[1] === 0x4b)) table = tableToObjects(readXlsx(buf));
      else {
        let text;
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        } catch {
          text = buf.toString('latin1'); // spreadsheets saved as "CSV" on Windows
        }
        table = name.endsWith('.json') || /^\s*[[{]/.test(text) ? parseJsonAssets(text) : parseCsv(text);
      }
      if (!table.headers.length || !table.rows.length) throw new Error('empty');
      if (table.rows.length > MAX_IMPORT_ROWS) throw new HttpError(400, L('This file has {n} rows; the limit is {max} per import.', { n: table.rows.length, max: MAX_IMPORT_ROWS }));
      return table;
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(400, 'This file could not be read. Use a CSV file, an Excel workbook (.xlsx) or a G-Risk JSON export, with column names in the first row.');
    }
  }

  router.post('/api/asset-registers/:id/import/preview', { limit: 30_000_000 }, async ({ req, params, auth, body }) => {
    const { reg } = access(auth, params.id, 'editor');
    const { headers, rows } = readFile(await body());
    return { headers, rows: rows.slice(0, 20), total: rows.length, mapping: guessMapping(headers, normalizeAssetConfig(reg.config), makeT(ctx.lang(req, auth))) };
  });

  router.post('/api/asset-registers/:id/import', { limit: 30_000_000 }, async ({ req, params, auth, body }) => {
    const { reg } = access(auth, params.id, 'editor');
    const b = await body();
    const { headers, rows } = readFile(b);
    const t = makeT(ctx.lang(req, auth));
    let config = normalizeAssetConfig(reg.config);
    const mapping = {};
    for (const h of headers) mapping[h] = typeof b.mapping?.[h] === 'string' ? b.mapping[h] : 'ignore';
    if (!Object.values(mapping).includes('name')) throw new HttpError(400, 'Choose the column that holds the asset names');
    const { assets, newTypes, newFields, problems } = rowsToAssets(rows, mapping, config, t);
    const update = b.mode !== 'add';
    const counts = { added: 0, updated: 0, skipped: rows.length - assets.length, problems: problems.map((p) => ({ row: p.row, message: t(p.message) })), newTypes: newTypes.map((x) => x.label), newFields: newFields.map((x) => x.label) };
    store.tx(() => {
      if (newTypes.length || newFields.length) {
        config = normalizeAssetConfig({ ...config, types: [...config.types, ...newTypes], fields: [...config.fields, ...newFields] });
        store.updateRegister(reg.id, { config }, auth.user.id);
      }
      const existing = store.listAssets(reg.id);
      const byRef = new Map(existing.filter((a) => a.ref).map((a) => [a.ref.toLowerCase(), a]));
      const byName = new Map(existing.map((a) => [a.name.toLowerCase(), a]));
      const users = store.directory();
      const findUser = (s) => {
        const n = String(s ?? '').trim().toLowerCase();
        return n ? users.find((u) => [u.display_name, u.username, u.email].some((x) => String(x ?? '').toLowerCase() === n)) : null;
      };
      const saved = [];
      for (const a of assets) {
        const match = update ? (a.ref && byRef.get(a.ref.toLowerCase())) || byName.get(a.name.toLowerCase()) : null;
        const input = { ...a };
        delete input.supported_by;
        if (!update && input.ref && byRef.has(input.ref.toLowerCase())) delete input.ref; // keep both: the new one gets a new reference
        const user = findUser(a.owner);
        if (user) input.owner_id = user.id;
        if (match) {
          // Only what the file provides changes; values and custom fields are merged.
          for (const k of Object.keys(input)) if (input[k] === undefined || input[k] === '') delete input[k];
          input.valuation = { ...match.valuation, ...Object.fromEntries(Object.entries(a.valuation).filter(([, v]) => v)) };
          input.data = { ...match.data, ...a.data };
          if (a.tech) input.tech = { ...match.tech, ...a.tech };
        }
        let clean;
        try {
          clean = cleanAsset(input, match ?? null, reg, config);
        } catch (e) {
          counts.problems.push({ row: a.row, message: localize(ctx.lang(req, auth), e.msg ?? e.message) });
          counts.skipped++;
          continue;
        }
        const out = store.saveAsset(clean, auth.user.id, { audit: false });
        if (match) counts.updated++;
        else counts.added++;
        if (out.ref) byRef.set(out.ref.toLowerCase(), out);
        byName.set(out.name.toLowerCase(), out);
        saved.push({ out, supported: a.supported_by });
      }
      // Dependencies, once every asset exists: by reference or by name.
      for (const { out, supported } of saved) {
        if (!supported) continue;
        const ids = supported.map((x) => (byRef.get(x.toLowerCase()) ?? byName.get(x.toLowerCase()))?.id).filter((id) => id && id !== out.id);
        const keep = store.listSupports(reg.id).filter((s) => s.asset_id === out.id).map((s) => s.supported_by);
        store.setSupports(out.id, [...new Set([...keep, ...ids])]);
      }
      store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'asset', entityId: reg.id, action: 'import', summary: `${String(b.name ?? '').slice(0, 100)}: +${counts.added} / ~${counts.updated}` });
    });
    publish(reg.id, { action: 'imported', by: auth.user.display_name, byId: auth.user.id });
    return counts;
  });

  // ----- export -----
  router.get('/api/asset-registers/:id/export', ({ req, params, auth, url }) => {
    const { reg } = access(auth, params.id, 'viewer');
    const lang = url.searchParams.get('lang') ?? ctx.lang(req, auth);
    const t = makeT(lang);
    const view = assetRegisterView(store, reg.id);
    const format = url.searchParams.get('format') ?? 'csv';
    const byId = new Map(view.assets.map((a) => [a.id, a]));
    if (format === 'json') {
      store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'asset-register', entityId: reg.id, action: 'export', summary: 'json' });
      const assets = view.assets.map(({ inherited, ...a }) => ({ ...a, supported_by: a.supported_by.map((id) => byId.get(id)?.ref || byId.get(id)?.name) }));
      return rawResponse(JSON.stringify({ generator: `G-Risk ${ctx.pkg.version}`, exportedAt: new Date().toISOString(), register: { id: reg.id, name: reg.name, description: reg.description, config: view.config }, assets }, null, 2), 'application/json', `${fileSafe(reg.name)}.json`);
    }
    const typeLabel = (id) => t(view.config.types.find((x) => x.id === id)?.label ?? id);
    const head = [t('Reference'), t('Name'), t('Type'), t('Primary or supporting'), t('Description'), t('Owner'), t('Custodian'), t('Location'), t('Classification'), t('Status'), t('Tags'), t('Platform (product family)'), t('Vendor'), t('Product'), t('Version'), t('CPE name'), ...view.config.criteria.map((c) => t(c.label)), t('Relies on (references or names)'), ...view.config.fields.map((f) => f.label)];
    let rows;
    if (format === 'template') {
      rows = [[`A-001`, t('Customer personal data'), typeLabel('information'), t('Primary asset'), '', '', '', '', t('Confidential'), t('In use'), '', '', '', '', '', '', ...view.config.criteria.map(() => '3'), '', ...view.config.fields.map(() => '')], [`A-002`, t('Customer database'), typeLabel('application'), t('Supporting asset'), '', '', '', '', '', t('In use'), '', 'PostgreSQL', 'postgresql', 'postgresql', '16.2', '', ...view.config.criteria.map(() => ''), 'A-001', ...view.config.fields.map(() => '')]];
    } else {
      store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'asset-register', entityId: reg.id, action: 'export', summary: 'csv' });
      rows = view.assets.map((a) => [a.ref, a.name, typeLabel(a.type), t(a.category === 'primary' ? 'Primary asset' : 'Supporting asset'), a.description, a.owner, a.custodian, a.location, a.classification, t(ASSET_STATUSES[a.status] ?? a.status), a.tags, PLATFORMS.find((p) => p.id === a.tech?.platform)?.label ?? '', a.tech?.vendor ?? '', a.tech?.product ?? '', a.tech?.version ?? '', a.tech?.cpe ?? '', ...view.config.criteria.map((c) => a.valuation[c.id] ?? ''), a.supported_by.map((id) => byId.get(id)?.ref || byId.get(id)?.name).join('; '), ...view.config.fields.map((f) => a.data[f.id] ?? '')]);
    }
    const cell = (v) => {
      const s = String(v ?? '');
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // no formulas when opened in a spreadsheet
      return /[",;\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const csv = '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
    return rawResponse(csv, 'text/csv; charset=utf-8', format === 'template' ? `${fileSafe(t('Asset register template'))}.csv` : `${fileSafe(reg.name)}.csv`);
  });

  const rawResponse = (content, type, file) => raw(content, type, { file });
}

// The default settings with their labels in the reader's language.
export function localizedDefaults(t) {
  const c = DEFAULT_ASSET_CONFIG;
  return {
    types: c.types.map((x) => ({ ...x, label: t(x.label) })),
    criteria: c.criteria.map((x) => ({ ...x, label: t(x.label) })),
    scale: c.scale.map((x) => ({ ...x, label: t(x.label) })),
    classifications: c.classifications.map((x) => t(x)),
    fields: [],
  };
}
