// The GRC Hub: its connection (administrators), sending a register to it, and the pages it shows in frames.
import { HttpError, rawResponse } from '../http.js';
import { N_, localize, makeT, normalizeLang, DEFAULT_LANG } from '../../core/i18n.js';
import { indicatorState } from '../../core/indicators.js';
import { answersOf, complianceOf } from '../../core/compliance.js';
import { frameworkById, localFramework } from '../../core/libraries.js';
import { supplierGaps } from '../../core/suppliers.js';
import { DEFAULT_COMPARISON } from '../../core/money.js';
import { inLanguage } from '../services.js';
import { publicRun } from '../assetsync.js';
import { produce } from '../documents.js';
import { DEFAULT_BRANDING, madeWith, sanitizeBranding } from '../report.js';
import { cleanHubUrl, readKey, REPORTS, VISUALS } from '../hub.js';

const REFUSED = {
  pass_expired: N_('This view has expired. Reload the page of the GRC Hub.'),
  pass_invalid: N_('This view was not opened from the GRC Hub this CYPHER-Risk is connected to.'),
  not_shared: N_('This register is not shared with the GRC Hub.'),
  nothing_sent: N_('Nothing has been sent to the GRC Hub yet. In CYPHER-Risk, open a register, then Versions, and choose Send to GRC Hub.'),
};
const fileSafe = (s) => String(s).replace(/[^\w.-]+/g, '_').slice(0, 80);

/** What the address of CYPHER-Risk is worth in the GRC Hub: 'ready', 'local' (this computer only), 'http' or 'refused' by its rules. */
export function addressState(base) {
  const u = URL.canParse(base) ? new URL(base) : null;
  if (!u || u.pathname !== '/' || u.search || u.hash || u.username || u.hostname === '[::1]') return 'refused';
  if (['localhost', '127.0.0.1'].includes(u.hostname)) return 'local';
  return u.protocol === 'https:' ? 'ready' : 'http';
}

export function hubRoutes(router, ctx) {
  const { store, hub, events } = ctx;
  const A = { auth: 'admin' };
  const audit = (auth, action, summary = '', registerId = null) => store.audit({ userId: auth.user.id, registerId, entity: 'grc-hub', entityId: registerId ?? hub.get()?.id ?? '', action, summary });
  const said = (error, lang) => (error ? publicRun({ error: typeof error === 'string' ? error : JSON.stringify(error) }, lang).error : null);
  hub.changed = (registerId) => events.publish('grc-hub', { registerId }, [...new Set([...(store.getRegister(registerId) ? store.registerUserIds(registerId) : []), ...store.listUsers().filter((u) => u.role === 'admin').map((u) => u.id)])]);

  // ---------- the connection ----------
  const status = (registerId, lang) => {
    const r = hub.register(registerId);
    const queue = hub.deliveries(registerId);
    const v = r?.version_id ? store.getVersion(r.version_id) : null;
    const last = queue.at(-1);
    return {
      shared: Boolean(r?.shared),
      shown: v ? { id: v.id, name: v.name, at: r.applied_at } : null,
      waiting: queue.filter((d) => d.state === 'waiting' && d.type === 'register.version').at(-1)?.version_id ?? null,
      error: last?.state === 'failed' ? said(last.error, lang) : null,
    };
  };
  const view = (lang) => {
    const x = hub.get();
    const base = hub.baseUrl();
    return {
      connection: x ? {
        id: x.id, url: x.url, organisation: x.organisation, hub: x.hub, wants: x.wants, signIn: x.signIn, offersSignIn: Boolean(x.hubSignIn), certificate: Boolean(x.cert),
        paused: x.paused, error: said(x.error, lang), lastOk: x.lastOk, waiting: hub.deliveries().filter((d) => d.state === 'waiting').length, startUrl: hub.startPath() ? base + hub.startPath() : null,
      } : null,
      baseUrl: base,
      addressState: addressState(base),
      providers: store.listProviders().filter((p) => p.enabled && p.id !== 'grc-hub' && ['oidc', 'saml'].includes(p.type)).map((p) => ({ id: p.id, name: p.name })),
      registers: store.listRegisters().map((r) => ({ id: r.id, name: r.name, ...status(r.id, lang) })),
    };
  };
  const candidateOf = (b) => {
    const cur = hub.get();
    const key = b.key ? readKey(b.key) : cur && { id: cur.id, secret: cur.secret };
    if (!key) throw new HttpError(400, 'Paste the whole connection key shown by the GRC Hub. It starts with cypher-connect-1.');
    let url;
    try {
      url = cleanHubUrl(b.url ?? cur?.url);
    } catch (e) {
      throw new HttpError(400, e.msg);
    }
    // A stored key is only used with the Hub it was given for.
    if (!b.key && cur && new URL(url).origin !== new URL(cur.url).origin) throw new HttpError(400, 'The address changed: paste the connection key again.');
    const signIn = ['none', 'hub'].includes(b.signIn) || store.getProvider(String(b.signIn ?? '')) ? b.signIn : cur?.signIn ?? 'none';
    const cert = b.cert === undefined ? (cur && cur.url === url ? cur.cert ?? null : null) : b.cert ? String(b.cert).slice(0, 20_000) : null;
    if (cert && !/^-----BEGIN CERTIFICATE-----[\s\w+/=]+-----END CERTIFICATE-----\s*$/.test(cert)) throw new HttpError(400, 'This certificate could not be read');
    return { ...key, url, signIn, cert };
  };
  const answer = (r, lang) => (r.ok ? { ok: true, organisation: r.answer.organisation, hub: r.answer.hub, offersSignIn: Boolean(r.answer.hubSignIn) } : { ok: false, message: localize(lang, r.error), certificate: r.certificate });

  router.get('/api/admin/grc-hub', A, ({ req, auth }) => view(ctx.lang(req, auth)));
  router.post('/api/admin/grc-hub/try', A, async ({ req, auth, body }) => answer(await hub.try(candidateOf(await body())), ctx.lang(req, auth)));
  router.put('/api/admin/grc-hub', A, async ({ req, auth, body }) => {
    const b = await body();
    const lang = ctx.lang(req, auth);
    const candidate = candidateOf(b);
    const before = hub.get();
    const r = await hub.try(candidate);
    if (!r.ok) return answer(r, lang);
    const start = before ? hub.startPath(before) : null;
    hub.save(candidate, r.answer);
    audit(auth, before ? 'update' : 'create', `${r.answer.organisation.name} (${candidate.url})`);
    if (hub.startPath() !== start) await hub.test(); // the Hub learns where its menu leads
    return { ...answer(r, lang), ...view(lang) };
  });
  router.post('/api/admin/grc-hub/test', A, async ({ req, auth }) => {
    if (!hub.get()) throw new HttpError(400, 'No GRC Hub is connected');
    const r = await hub.test();
    const lang = ctx.lang(req, auth);
    return { ...answer(r, lang), ...view(lang) };
  });
  router.put('/api/admin/grc-hub/registers/:id', A, async ({ req, params, auth, body }) => {
    const reg = store.getRegister(params.id);
    if (!reg || reg.kind !== 'risk') throw new HttpError(404, 'Register not found, or it has not been shared with you');
    if (!hub.get()) throw new HttpError(400, 'No GRC Hub is connected');
    const on = (await body()).shared === true;
    if (hub.share(reg.id, on)) audit(auth, on ? 'share' : 'unshare', reg.name, reg.id);
    hub.changed(reg.id);
    return view(ctx.lang(req, auth));
  });
  router.del('/api/admin/grc-hub', A, ({ auth }) => {
    const x = hub.get();
    if (!x) throw new HttpError(400, 'No GRC Hub is connected');
    audit(auth, 'delete', `${x.organisation?.name ?? ''} (${x.url})`);
    hub.disconnect();
    return { ok: true };
  });

  // ---------- sending a register ----------
  const state = (reg, lang) => {
    const x = hub.get();
    return x ? { connected: true, organisation: x.organisation?.name ?? '', origin: x.hub?.origin ?? x.url, stopped: Boolean(x.paused), problem: said(x.error, lang), ...status(reg.id, lang) } : { connected: false };
  };
  router.get('/api/registers/:id/grc-hub', ({ req, params, auth }) => state(ctx.registerAccess(auth, params.id, 'viewer').reg, ctx.lang(req, auth)));
  // { version } sends a version that exists; { name, note } keeps one now and sends it.
  router.post('/api/registers/:id/grc-hub', async ({ req, params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'editor');
    if (!hub.get()) throw new HttpError(400, 'No GRC Hub is connected');
    if (!hub.register(reg.id)?.shared) throw new HttpError(403, 'This register is not shared with the GRC Hub. An administrator can allow it in Administration, GRC Hub.');
    const b = await body();
    let v;
    if (b.version) v = ctx.loadVersion(auth, String(b.version), reg.id).v;
    else {
      const name = String(b.name ?? '').trim().slice(0, 120);
      if (!name) throw new HttpError(400, 'Give the version a name, such as “Committee of June”');
      if (store.listVersions(reg.id).length >= 200) throw new HttpError(400, 'A register keeps at most 200 versions: delete some first');
      v = store.getVersion(ctx.freeze(reg, name, String(b.note ?? '').trim().slice(0, 2000), auth.user.id));
      events.publish('version', { registerId: reg.id, by: auth.user.display_name, byId: auth.user.id }, store.registerUserIds(reg.id));
    }
    hub.send(reg.id, v.id, auth.user.id);
    audit(auth, 'send', `${reg.name}: ${v.name}`, reg.id);
    return state(reg, ctx.lang(req, auth));
  });

  // ---------- what the Hub shows ----------
  const PUBLIC = { auth: 'none', limit: 1000 };
  const refuse = (code) => {
    throw new HttpError(code === 'not_shared' ? 403 : code === 'nothing_sent' ? 404 : 401, REFUSED[code], { code });
  };
  // Who is signed in to CYPHER-Risk in this browser does not matter here: only the pass counts.
  const admitted = ({ req, url }, { ticket = false } = {}) => {
    const r = hub.admit(req.headers[ticket ? 'x-cypher-ticket' : 'x-cypher-pass'], { ticket });
    if (r.code) refuse(r.code);
    const id = url.searchParams.get('register') || null;
    const seen = hub.visible(r.fields, id);
    if (seen.code) refuse(seen.code);
    return { fields: r.fields, id, versions: seen.versions, lang: normalizeLang(url.searchParams.get('lang')) ?? DEFAULT_LANG };
  };

  const slimResult = (res) => (res?.fair ? { ...res, fair: { currency: res.fair.currency, mean: res.fair.mean } } : res);
  /** A version as the dashboard widgets read it, with only what this visual needs. */
  const registerOf = ({ register_id: id, version: v }, name, lang) => {
    const methodology = ctx.localizeMethod(v.doc.methodology, lang);
    const people = ['top', 'actions', 'owners'].includes(name);
    return {
      id, name: v.doc.register.name, config: {}, methodology, myRole: 'viewer', assetRegister: null,
      version: { name: v.name, at: v.created_at },
      risks: v.doc.risks.map((risk) => {
        const r = ctx.localizeRisk({ ...inLanguage(risk, lang), inherent_result: slimResult(risk.inherent_result), residual_result: slimResult(risk.residual_result) }, methodology);
        const actions = ['actions', 'controls'].includes(name) ? (r.treatment?.actions ?? []).map((a) => ({ id: a.id, title: a.title, control: a.control, status: a.status, due: a.due, owner: people ? a.owner : '' })) : [];
        return { id: r.id, ref: r.ref, title: r.title, status: r.status, review_date: r.review_date, meta: { category: r.meta?.category }, inherent_result: r.inherent_result, residual_result: r.residual_result, treatment: { option: r.treatment?.option ?? '', actions }, ...(people ? { owner_id: r.owner_id, owner: r.owner } : {}) };
      }),
    };
  };
  const complianceData = ({ version: v }, lang) => {
    const t = makeT(lang);
    const answers = answersOf(v.doc.compliance ?? []);
    return (v.doc.register.config?.frameworks ?? []).map((id) => frameworkById.get(id)).filter(Boolean).map((f) => complianceOf(localFramework(f, lang), answers, v.doc.risks, t));
  };
  const common = (fields, lang) => ({ ticket: hub.ticket({ v: 1, sub: fields.sub, reg: fields.reg }), start: hub.startPath(), lang });

  router.get('/api/embed/v1/:name', PUBLIC, (call) => {
    const { name } = call.params;
    if (!VISUALS.includes(name)) throw new HttpError(404, 'Unknown API endpoint');
    const { fields, versions, lang, id } = admitted(call);
    const t = makeT(lang);
    const data = {
      registers: versions.map((x) => registerOf(x, name, lang)),
      comparison: { ...DEFAULT_COMPARISON, ...store.getSetting('comparison', {}) },
      newVulns: {}, trend: [], suppliers: [], indicators: [], compliance: [], sources: [], activity: [], events: null,
    };
    if (name === 'trend') {
      // Nothing later than the version that was sent: drafts are not shown, not even as numbers.
      const until = new Map(versions.map((x) => [x.register_id, x.version.created_at.slice(0, 10)]));
      data.trend = store.listSnapshots(new Date(Date.now() - 400 * 86400_000).toISOString().slice(0, 10)).filter((x) => until.has(x.register_id) && x.day <= until.get(x.register_id));
    }
    if (name === 'indicators') data.indicators = versions.flatMap((x) => (x.version.doc.indicators ?? []).map((i) => ({ id: i.id, register_id: x.register_id, name: i.name, unit: i.unit, ...indicatorState(i) })));
    if (name === 'compliance') data.compliance = versions.flatMap((x) => complianceData(x, lang).map((f) => ({ register_id: x.register_id, framework: f.id, name: f.name, score: f.score, counts: f.counts, inScope: f.inScope })));
    if (name === 'suppliers') {
      const all = new Map();
      for (const x of versions) for (const s of x.version.doc.suppliers ?? []) all.set(s.id, s);
      data.suppliers = [...all.values()].map((s) => ({ id: s.id, name: s.name, tier: s.tier, status: s.status, exit_plan: s.exit_plan, gaps: supplierGaps(s, t), contracts: [], services: [], risks: [] }));
    }
    return { ...common(fields, lang), data, register: id };
  });

  /** The register of a report: always one, and always the version the Hub received. */
  const reportOf = (call, ticket) => {
    const { name } = call.params;
    if (!REPORTS.includes(name)) throw new HttpError(404, 'Unknown API endpoint');
    const a = admitted(call, { ticket });
    if (!a.id) throw new HttpError(400, 'Choose a register');
    return { name, ...a, v: a.versions[0].version, reg: store.getRegister(a.id) };
  };
  const log = ({ fields, reg, v, name }, format) => store.audit({ registerId: reg.id, entity: 'grc-hub', entityId: reg.id, action: 'report', summary: [name, format, v.name, `Hub: ${String(fields.sub ?? '').slice(0, 80)}`].join(' · ') });

  router.get('/api/embed/v1/report/:name', PUBLIC, async (call) => {
    const r = reportOf(call, false);
    const { lang, v, reg } = r;
    const out = { ...common(r.fields, lang), register: reg.id, registerName: v.doc.register.name, version: { name: v.name, at: v.created_at } };
    if (r.name === 'applicability') {
      const t = makeT(lang);
      out.frameworks = complianceData(r.versions[0], lang).map((f) => ({ id: f.id, name: f.name, counts: f.counts, score: f.score, groups: f.groups.map((g) => ({ name: g.name, items: g.items.map((i) => ({ id: i.id, name: i.title, applicable: i.applicable, state: i.state, why: i.why || (i.applicable ? '' : t('No reason given')) })) })) }));
      out.files = out.frameworks.length ? ['xlsx'] : [];
      out.made = madeWith(sanitizeBranding(store.getSetting('branding', DEFAULT_BRANDING)), t)?.text ?? null; // the other report carries its own
    } else {
      const doc = await produce(ctx.documentJob(reg, v, { format: 'html', lang, assets: false }), ctx.libraries.knowledge);
      out.html = String(doc.body);
      out.files = ['docx', 'xlsx'];
    }
    log(r, 'html');
    return out;
  });
  router.get('/api/embed/v1/report/:name/file', PUBLIC, async (call) => {
    const r = reportOf(call, true);
    const format = call.url.searchParams.get('format');
    if (format !== 'xlsx' && !(format === 'docx' && r.name === 'register')) throw new HttpError(400, 'Unknown format');
    const soa = r.name === 'applicability';
    const job = ctx.documentJob(r.reg, r.v, { format: soa ? 'soa' : format, lang: r.lang, assets: false });
    if (soa && !job.options.compliance.length) throw new HttpError(404, 'This register does not follow this framework');
    const out = await produce(job, ctx.libraries.knowledge);
    log(r, format);
    return rawResponse(out.body, out.type, { file: `${fileSafe(`${r.v.doc.register.name}-${soa ? 'SoA' : 'risk-report'}-${r.v.name}`)}.${format}` });
  });
}
