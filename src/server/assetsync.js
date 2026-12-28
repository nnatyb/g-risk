// Fills asset registers from CMDB and ITSM platforms, on request or on a schedule.
//
// Each asset brought in stays tied to its item on the platform (source_id, source_key), and CYPHER-Risk remembers the
// values it received (source_data). That tells a change made on the platform, which is brought in, from a change
// made by a person here, which is kept. What people add here (value, risks, owner, dependencies) is never lost.
import crypto from 'node:crypto';
import { L, makeT, localize, reviveMsg } from '../core/i18n.js';
import { normalizeAssetConfig } from '../core/assets.js';
import { connectorById, fieldApplies, SCHEDULES, MISSING, CONFLICT } from '../core/connectors.js';
import { HttpError } from './http.js';
import { cleanAsset } from './services.js';
import { withSource, text } from './connectors.js';
import { sameServer } from './net.js';

export const MASK = '••••••••';
const MAX_ASSETS = 20000;
const CHUNK = 250;
const MAX_LOGGED = 200; // changes recorded one by one in the event log, per synchronization
const HOUR = 3600_000;
const str = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const pause = () => new Promise((r) => setImmediate(r));

/**
 * Checks the settings of a connection (asset platform or log server) described by `def.fields`.
 * A stored secret was given for one server: after a change of address it must be typed again.
 */
export function cleanConnection(def, input = {}, previous = {}) {
  const out = {};
  const raw = (f) => input[f.id] ?? (f.type === 'select' || f.value !== undefined ? f.value : '');
  for (const f of def.fields) {
    if (f.secret) continue;
    let v = f.type === 'textarea' ? String(raw(f)).slice(0, 5000) : str(raw(f), 1000);
    if (f.type === 'select' && !f.options.some(([id]) => id === v)) v = f.value;
    if (f.type === 'number') {
      v = Math.round(Number(v));
      if (!(v >= 1 && v <= 65535)) throw new HttpError(400, 'The port is a number from 1 to 65535');
    }
    if (f.type === 'url' && v) {
      let u = null;
      try {
        u = new URL(v);
      } catch {
        /* refused below */
      }
      if (!u || !['http:', 'https:'].includes(u.protocol) || /[<>…]/.test(v)) throw new HttpError(400, L('“{url}” is not a web address', { url: v.slice(0, 200) }));
      if (u.username || u.password) throw new HttpError(400, 'Leave the user name and password out of the address: they have their own fields.');
      v = v.replace(/\/+$/, '');
    }
    out[f.id] = v;
  }
  if (out.host && /[\s/]/.test(out.host)) throw new HttpError(400, 'Enter the server name or address only, without http:// and without a page.');
  const moved = (out.url ?? '') !== '' && previous.url ? !sameServer(out.url, previous.url) : false;
  for (const f of def.fields) {
    if (!f.secret) continue;
    const given = input[f.id];
    if (given && given !== MASK) out[f.id] = String(given).trim().slice(0, 5000);
    else if (given === '') out[f.id] = '';
    else {
      if (previous[f.id] && moved && fieldApplies(f, out)) throw new HttpError(400, 'The server address changed: enter the password or secret again. A saved one is only sent to the server it was given for.');
      out[f.id] = moved ? '' : previous[f.id] ?? '';
    }
    if (/[\r\n]/.test(out[f.id])) throw new HttpError(400, 'A password or token holds on one line');
  }
  for (const f of def.fields) if (f.required && fieldApplies(f, out) && !out[f.id]) throw new HttpError(400, L('Fill in: {field}', { field: L(f.label) }));
  out.verifyCert = input.verifyCert !== false;
  return out;
}

/** The settings as the browser may see them: which secrets are set, never their values. */
export function publicConnection(def, config) {
  const out = { ...config };
  for (const f of def?.fields ?? []) if (f.secret) out[f.id] = config[f.id] ? MASK : '';
  return out;
}

/** The settings of a connection from a backup: known fields only, without any secret. */
export function restoredConnection(def, config = {}) {
  const out = Object.fromEntries(def.fields.map((f) => [f.id, f.secret ? '' : String(config?.[f.id] ?? f.value ?? '').replace(/[\r\n]+/g, f.type === 'textarea' ? '\n' : ' ').slice(0, 4000)]));
  return { ...out, verifyCert: config?.verifyCert !== false, ...(config?.filter ? { filter: String(config.filter).slice(0, 2000) } : {}) };
}
/** What a connection sends to whom, without its secrets: for the list of outbound connections and for backups. */
export const withoutSecrets = (def, config) => Object.fromEntries(Object.entries(config).filter(([k]) => !def.fields.some((f) => f.id === k && f.secret)));

/** Checks a source as sent by the settings page. `previous` is the stored one, when there is one. */
export function cleanSource(b, previous = null) {
  const def = connectorById.get(previous?.kind ?? b.kind);
  if (!def) throw new HttpError(400, 'Unknown platform');
  const config = cleanConnection(def, b.config ?? previous?.config, previous?.config);
  if (def.filter) {
    config.filter = str(b.config?.filter ?? previous?.config.filter, 2000);
    if (def.filter.required && !config.filter) throw new HttpError(400, L('Fill in: {field}', { field: L(def.filter.label) }));
  }
  const classes = (Array.isArray(b.classes) ? b.classes : previous?.classes ?? def.classes.filter((c) => c.on).map((c) => c.id)).filter((id) => def.classes.some((c) => c.id === id));
  if (!classes.length) throw new HttpError(400, 'Choose at least one kind of item to bring in');
  const options = { ...previous?.options, ...b.options };
  const every = Number(b.every ?? previous?.every ?? 0);
  return {
    kind: def.id,
    name: str(b.name ?? previous?.name, 100) || String(def.label),
    enabled: b.enabled !== undefined ? b.enabled !== false : previous?.enabled ?? true,
    config,
    classes: [...new Set(classes)],
    options: { missing: Object.hasOwn(MISSING, options.missing) ? options.missing : 'flag', conflict: Object.hasOwn(CONFLICT, options.conflict) ? options.conflict : 'keep', dependencies: options.dependencies !== false },
    every: Object.hasOwn(SCHEDULES, every) ? every : 0,
  };
}

const PLAIN = ['name', 'type', 'description', 'owner', 'custodian', 'location', 'classification', 'status', 'tags'];
/** The values of an asset that a platform can provide, as a flat list. */
function flat(a) {
  const out = {};
  for (const k of PLAIN) if (a[k]) out[k] = a[k];
  for (const k of ['data', 'tech']) for (const [id, v] of Object.entries(a[k] ?? {})) if (v) out[`${k}.${id}`] = v;
  return out;
}

export class AssetSync {
  constructor({ store, events, notifier, vulns, lang }) {
    Object.assign(this, { store, events, notifier, vulns, lang });
    this.running = new Map(); // source id -> { step, read, saved, total, startedAt }
    this.api = undefined; // tests replace the fixed address of a cloud service
    // A synchronization cut by a restart did not finish.
    store.db.prepare("UPDATE asset_source_runs SET finished_at = started_at, ok = 0, error = 'interrupted' WHERE finished_at IS NULL").run();
  }

  start() {
    setTimeout(() => this.tick(), 30_000).unref();
    setInterval(() => this.tick(), 60_000).unref();
  }

  /** Starts the synchronizations that are due. After a failure, it tries again within the hour. */
  tick(at = Date.now()) {
    for (const s of this.store.listAssetSources()) {
      if (!s.enabled || !s.every || this.running.has(s.id)) continue;
      const last = this.store.listSourceRuns(s.id, 1)[0];
      const wait = last && last.ok === false ? Math.min(s.every, 1) : s.every;
      if (last && at - Date.parse(last.started_at) < wait * HOUR - 30_000) continue;
      this.run(s.id).catch(() => {}); // recorded by run()
    }
  }

  #tell(source, progress) {
    this.events.publish('sync', { registerId: source.register_id, sourceId: source.id, name: source.name, ...progress }, this.store.registerUserIds(source.register_id));
  }

  /** Status of a source for the pages: last run, progress, number of assets. */
  status(source) {
    const n = this.store.db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(source_missing), 0) AS missing FROM assets WHERE source_id = ?').get(source.id);
    const last = this.store.listSourceRuns(source.id, 1)[0] ?? null;
    const progress = this.running.get(source.id) ?? null;
    const next = source.enabled && source.every ? new Date((last ? Date.parse(last.started_at) : Date.now()) + (last?.ok === false ? Math.min(source.every, 1) : source.every) * HOUR).toISOString() : null;
    return { assets: n.n, missing: n.missing, last, progress, next };
  }

  /**
   * Reads the first items of each kind without saving anything: proves that the connection works and shows
   * what would come in.
   */
  async preview(source, reg) {
    const config = normalizeAssetConfig(reg?.config);
    const existing = reg ? this.store.listAssets(reg.id) : [];
    const names = new Set(existing.filter((a) => !a.source_id).map((a) => a.name.toLowerCase()));
    const keys = new Set(existing.filter((a) => source.id && a.source_id === source.id).map((a) => a.source_key));
    const def = connectorById.get(source.kind);
    return withSource({ ...source, api: this.api }, async (s) => {
      const classes = [];
      const sample = [];
      for (const id of source.classes) {
        const label = def.classes.find((c) => c.id === id)?.label ?? id;
        try {
          let rows = [];
          for await (const page of s.items(id)) {
            rows = page;
            break;
          }
          classes.push({ id, label, read: rows.length });
          for (const r of rows.slice(0, 8)) sample.push({ name: r.name, kind: r.kind ?? '', type: config.types.find((x) => x.id === r.type)?.label ?? '', owner: r.owner ?? '', location: r.location ?? '', product: [r.vendor, r.product, r.version].filter(Boolean).join(' '), state: keys.has(r.key) ? 'known' : names.has(r.name.toLowerCase()) ? 'match' : 'new' });
        } catch (e) {
          // One kind of item that cannot be read must not hide that the others can.
          if (![400, 403, 404].includes(e.status)) throw e;
          classes.push({ id, label, read: 0, error: e.msg ?? e.message });
        }
      }
      if (classes.length && classes.every((c) => c.error)) throw Object.assign(new Error(String(classes[0].error)), { msg: classes[0].error });
      return { classes, sample };
    });
  }

  /** Synchronizes a source now. Resolves with the counts; a failure is recorded, told to the administrators, and thrown. */
  async run(sourceId, user = null) {
    const source = this.store.getAssetSource(sourceId);
    if (!source) throw new HttpError(404, 'Platform not found');
    if (this.running.has(sourceId)) throw new HttpError(409, 'This platform is already being synchronized');
    const progress = { step: 'reading', read: 0, saved: 0, total: 0, startedAt: new Date().toISOString() };
    this.running.set(sourceId, progress);
    const before = this.store.listSourceRuns(sourceId, 1)[0];
    const runId = this.store.startSourceRun(sourceId, user?.id ?? null);
    this.#tell(source, { step: 'reading', read: 0 });
    try {
      const counts = await this.#sync(source, progress, user);
      this.store.endSourceRun(runId, { ok: true, counts });
      this.store.audit({ userId: user?.id, registerId: source.register_id, entity: 'asset-source', entityId: source.id, action: 'sync', summary: `${source.name}: +${counts.added} / ~${counts.updated} / -${counts.missing}` });
      this.running.delete(sourceId);
      this.#tell(source, { step: 'done', counts });
      this.events.publish('assets', { registerId: source.register_id, action: 'synced', by: user?.display_name ?? source.name, byId: user?.id ?? null }, this.store.registerUserIds(source.register_id));
      if (!user && counts.missing) this.#notify(source, L('{n} assets are no longer on {name}. Check the risks that rely on them.', { n: counts.missing, name: source.name }), 'owners');
      return counts;
    } catch (e) {
      const gone = !this.store.getAssetSource(sourceId); // deleted meanwhile
      const message = e.msg ?? (e instanceof HttpError ? e.message : null);
      if (!message) console.error(e);
      const shown = message ?? L('Something went wrong on the server. Details are in the server console.');
      this.running.delete(sourceId);
      if (!gone) {
        this.store.endSourceRun(runId, { ok: false, error: JSON.stringify(shown) });
        this.store.audit({ userId: user?.id, registerId: source.register_id, entity: 'asset-source', entityId: source.id, action: 'sync-failed', summary: `${source.name}: ${localize('en', shown)}` });
        this.#tell(source, { step: 'failed' });
        // Told once, not every hour as long as the platform is down.
        if (!user && before?.ok !== false) this.#notify(source, L('The synchronization with {name} failed: {error}', { name: source.name, error: shown }), 'admins');
      }
      throw e;
    }
  }

  #notify(source, title, who) {
    const ids = who === 'admins' ? this.store.listUsers().filter((u) => u.role === 'admin' && !u.disabled).map((u) => u.id) : this.store.listMembers(source.register_id).filter((m) => m.role === 'owner' && m.principal_type === 'user').map((m) => m.principal_id);
    this.notifier.send(ids, { type: 'sync', title, link: who === 'admins' ? '#/admin/integrations' : `#/assets/${source.register_id}?missing=1`, actorId: null });
  }

  async #sync(source, progress, user) {
    const { store } = this;
    // 1. Read everything first: a platform that fails halfway changes nothing here.
    const records = new Map();
    let relations = [];
    await withSource({ ...source, api: this.api }, async (s) => {
      for (const c of source.classes) {
        for await (const page of s.items(c)) {
          for (const r of page) if (!records.has(r.key)) records.set(r.key, r);
          if (records.size > MAX_ASSETS) throw new HttpError(400, L('This platform has more than {max} items of these kinds. Choose fewer kinds, or add a condition.', { max: MAX_ASSETS }));
          progress.read = records.size;
          this.#tell(source, { step: 'reading', read: records.size });
        }
      }
      if (source.options.dependencies) relations = await s.relations(source.classes);
    });
    progress.step = 'saving';
    progress.total = records.size;

    const reg = store.getRegister(source.register_id);
    if (!reg || !store.getAssetSource(source.id)) throw new HttpError(404, 'Platform not found');
    let config = normalizeAssetConfig(reg.config);
    const t = makeT(store.getUser(source.created_by)?.lang || this.lang());

    // 2. Properties without a field of their own (serial number, IP address…) become fields of the register.
    const fieldId = new Map();
    for (const r of records.values()) for (const label of Object.keys(r.data ?? {})) if (!fieldId.has(label)) fieldId.set(label, null);
    const known = (label) => config.fields.find((f) => [label, t(label)].some((x) => x.toLowerCase() === f.label.toLowerCase()))?.id ?? null;
    const missingFields = [...fieldId.keys()].filter((label) => !known(label));
    if (missingFields.length) {
      config = normalizeAssetConfig({ ...config, fields: [...config.fields, ...missingFields.map((label) => ({ label: t(label) }))] });
      store.updateRegister(reg.id, { config }, user?.id ?? null);
    }
    for (const label of fieldId.keys()) fieldId.set(label, known(label));

    // 3. Find the asset of each item: already tied to it, or of the same name.
    const tied = new Map();
    const byName = new Map();
    const elsewhere = new Set();
    for (const a of store.assetsWithSource(reg.id)) {
      if (a.source_id === source.id) tied.set(a.source_key, a);
      else if (a.source_id) elsewhere.add(a.name.toLowerCase());
      else if (!byName.has(a.name.toLowerCase())) byName.set(a.name.toLowerCase(), a);
    }
    const people = new Map();
    for (const u of store.directory()) for (const x of [u.email, u.username, u.display_name]) if (x && !people.has(String(x).toLowerCase())) people.set(String(x).toLowerCase(), u);
    let nextRef = Number(store.nextAssetRef(reg.id).slice(2));

    const counts = { read: records.size, added: 0, updated: 0, unchanged: 0, missing: 0, elsewhere: 0, problems: 0 };
    const assetOf = new Map(); // key on the platform -> { id, relies: what the platform said last time }
    let techChanged = false;
    let logged = 0;
    const list = [...records.values()];
    const seenAt = new Date().toISOString();
    for (let i = 0; i < list.length; i += CHUNK) {
      store.tx(() => {
        for (const r of list.slice(i, i + CHUNK)) {
          const lower = str(r.name).toLowerCase();
          let cur = tied.get(r.key);
          if (!cur && byName.has(lower)) {
            cur = byName.get(lower);
            byName.delete(lower);
          }
          if (!cur && elsewhere.has(lower)) {
            counts.elsewhere++; // another platform already provides it
            continue;
          }
          const owner = people.get(String(r.owner ?? '').trim().toLowerCase());
          const given = {
            name: r.name, type: r.type, description: r.description, owner: owner?.display_name ?? r.owner, owner_id: owner?.id ?? null, custodian: r.custodian, location: r.location, classification: r.classification, status: r.status, tags: r.tags,
            data: Object.fromEntries(Object.entries(r.data ?? {}).map(([label, v]) => [fieldId.get(label), text(v)]).filter(([id]) => id)),
            tech: { platform: r.platform, vendor: r.vendor, product: r.product, version: r.version, cpe: r.cpe },
          };
          let next;
          try {
            next = cleanAsset(store, given, null, reg, config);
          } catch {
            counts.problems++;
            continue;
          }
          const values = flat(next);
          const said = cur?.source_id === source.id ? cur.source_data.values ?? {} : {};
          let id = cur?.id;
          if (!cur) {
            next.ref = `A-${String(nextRef++).padStart(3, '0')}`;
            id = store.saveAsset(next, user?.id ?? null, { audit: false }).id;
            counts.added++;
            techChanged ||= Object.keys(next.tech).length > 0;
          } else {
            const now = flat(cur);
            // What the platform says wins where nobody has written something else here.
            const take = Object.keys(values).filter((k) => values[k] !== now[k] && (source.options.conflict === 'replace' || !now[k] || now[k] === said[k] || (k === 'status' && !said[k])));
            if (take.length) {
              const merged = { ...cur, data: { ...cur.data }, tech: { ...cur.tech } };
              for (const k of take) {
                const [a, b] = k.split(/\.(.*)/);
                if (b) merged[a][b] = values[k];
                else merged[a] = values[k];
              }
              if (take.includes('owner')) merged.owner_id = next.owner_id;
              if (take.some((k) => k.startsWith('tech.'))) techChanged = true;
              store.saveAsset({ ...merged, supported_by: undefined }, user?.id ?? null, { audit: logged++ < MAX_LOGGED });
              counts.updated++;
            } else counts.unchanged++;
          }
          store.tieAsset(id, { sourceId: source.id, key: r.key, url: /^https?:\/\//.test(r.url ?? '') ? r.url.slice(0, 1000) : '', at: seenAt, data: { class: r.class, values, relies: cur?.source_data?.relies ?? [] } });
          assetOf.set(r.key, { id, data: { class: r.class, values, relies: cur?.source_data?.relies ?? [] } });
        }
      });
      progress.saved = Math.min(list.length, i + CHUNK);
      this.#tell(source, { step: 'saving', saved: progress.saved, total: list.length });
      await pause(); // other people's requests go in between
    }

    // 4. Dependencies: those the platform no longer has are removed, those people added are kept.
    if (source.options.dependencies) {
      const relies = new Map();
      const add = (key, on) => {
        const [a, b] = [assetOf.get(key), assetOf.get(on)];
        if (a && b && a.id !== b.id) (relies.get(key) ?? relies.set(key, new Set()).get(key)).add(b.id);
      };
      for (const [key, on] of relations) add(key, on);
      const keyOfName = new Map(list.map((r) => [r.name.toLowerCase(), r.key]));
      for (const r of list) for (const on of r.relies ?? []) add(r.key, records.has(on) ? on : keyOfName.get(String(on).toLowerCase()));
      store.tx(() => {
        const now = new Map();
        for (const s of store.listSupports(reg.id)) (now.get(s.asset_id) ?? now.set(s.asset_id, []).get(s.asset_id)).push(s.supported_by);
        for (const [key, { id, data }] of assetOf) {
          const said = new Set(data.relies);
          const says = [...(relies.get(key) ?? [])];
          if (!said.size && !says.length) continue;
          const have = now.get(id) ?? [];
          const next = [...new Set([...have.filter((x) => !said.has(x)), ...says])];
          if (next.length !== have.length || next.some((x) => !have.includes(x))) store.setSupports(id, next);
          store.setAssetSourceData(id, { ...data, relies: says });
        }
      });
    }

    // 5. What has gone from the platform. When half of it or more has gone at once, something else is wrong
    //    (rights removed, a condition changed): nothing is marked and the page says so.
    const gone = [...tied.values()].filter((a) => !assetOf.has(a.source_key) && !a.source_missing && source.classes.includes(a.source_data.class));
    const followed = [...tied.values()].filter((a) => !a.source_missing && source.classes.includes(a.source_data.class)).length;
    if (gone.length && (!records.size || (gone.length >= 10 && gone.length * 2 > followed))) counts.suspicious = gone.length;
    else if (gone.length) {
      store.tx(() => {
        for (const a of gone) {
          if (source.options.missing === 'retire' && a.status !== 'retired') {
            store.saveAsset({ ...a, status: 'retired', supported_by: undefined }, user?.id ?? null, { audit: logged++ < MAX_LOGGED });
            store.setAssetSourceData(a.id, { ...a.source_data, values: { ...a.source_data.values, status: 'retired' } });
          }
          store.markAssetMissing(a.id);
        }
      });
      counts.missing = gone.length;
    }
    if (techChanged) {
      const r = this.vulns.refreshRisks({ actor: user });
      counts.findings = r.findings;
    }
    return counts;
  }
}

/** A run as the pages show it, its error in the reader's language. */
export function publicRun(run, lang) {
  if (!run) return null;
  let error = run.error;
  if (error === 'interrupted') error = L('Interrupted: CYPHER-Risk was stopped during the synchronization.');
  else if (error) {
    try {
      error = reviveMsg(JSON.parse(error));
    } catch {
      /* plain text */
    }
  }
  return { ...run, error: error ? localize(lang, error) : null };
}

export const newSourceId = () => crypto.randomUUID();
