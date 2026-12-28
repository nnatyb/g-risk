// Library packs, and the compliance of a register with the frameworks it follows.
import { HttpError } from '../http.js';
import { makeT } from '../../core/i18n.js';
import { controlById } from '../../core/kb/index.js';
import { frameworkById, frameworkItems, localFramework, packs, textOf } from '../../core/libraries.js';
import { answersOf, complianceOf, controlState, controlUse, itemKey, MANUAL_STATES, TEST_RESULTS } from '../../core/compliance.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const today = () => new Date().toISOString().slice(0, 10);
const str = (v, n) => String(v ?? '').trim().slice(0, n);

/** The frameworks a register follows, worked out: used by the page, the report and the exports. */
export function registerCompliance(store, reg, risks, lang) {
  const answers = answersOf(store.listCompliance(reg.id));
  const t = makeT(lang);
  return (reg.config?.frameworks ?? []).map((id) => frameworkById.get(id)).filter(Boolean).map((f) => complianceOf(localFramework(f, lang), answers, risks, t));
}

export function complianceRoutes(router, ctx) {
  const { store, events } = ctx;
  const publish = (reg, auth) => events.publish('compliance', { registerId: reg.id, by: auth.user.display_name, byId: auth.user.id }, store.registerUserIds(reg.id));
  const log = (auth, reg, summary, changes = null) => store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'compliance', entityId: reg.id, action: 'update', summary, changes });

  // What the packs add to the knowledge base, for the browser.
  router.get('/api/libraries', () => ({ knowledge: ctx.libraries.knowledge }));
  router.get('/api/frameworks', ({ req, auth }) => {
    const lang = ctx.lang(req, auth);
    return {
      frameworks: [...frameworkById.values()].map((f) => ({ id: f.id, name: textOf(f.name, lang), reference: f.reference ?? '', note: textOf(f.note, lang), own: Boolean(f.own), items: frameworkItems(f).length })),
      packs: packs.map((p) => ({ ...p, name: textOf(p.name, lang) })),
      problems: auth.user.role === 'admin' ? ctx.libraries.problems : [],
    };
  });

  router.get('/api/registers/:id/compliance', ({ req, params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer');
    const lang = ctx.lang(req, auth);
    const t = makeT(lang);
    const risks = store.listRisks(reg.id);
    const answers = answersOf(store.listCompliance(reg.id));
    const use = controlUse(risks);
    const names = new Map();
    const nameOf = (id) => names.get(id) ?? names.set(id, store.getUser(id)?.display_name ?? '').get(id);
    return {
      frameworks: registerCompliance(store, reg, risks, lang),
      // The controls behind them, each tested once for all.
      controls: Object.fromEntries([...controlById.keys()].filter((id) => use.has(id) || answers.controls[id]).map((id) => [id, { name: t(controlById.get(id).name), state: controlState(id, { tests: answers.controls, use }), ...(answers.controls[id] ?? {}), by_name: nameOf(answers.controls[id]?.updated_by) }])),
      evidence: store.listEvidence(reg.id).filter((e) => e.kind === 'item' || e.kind === 'control'),
    };
  });

  router.put('/api/registers/:id/compliance/frameworks', async ({ params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'editor');
    const ids = [...new Set(((await body()).ids ?? []).map(String))].filter((id) => frameworkById.has(id)).slice(0, 20);
    store.updateRegister(reg.id, { config: { ...reg.config, frameworks: ids } }, auth.user.id);
    log(auth, reg, ids.join(', ') || '—', [{ field: 'frameworks', from: (reg.config?.frameworks ?? []).join(', '), to: ids.join(', ') }]);
    publish(reg, auth);
    return { frameworks: ids };
  });

  // One answer for one or several items: { framework, items: [id], applicable, justification, state, note }.
  router.put('/api/registers/:id/compliance/items', async ({ params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'editor');
    const b = await body();
    const f = frameworkById.get(String(b.framework));
    if (!f || !(reg.config?.frameworks ?? []).includes(f.id)) throw new HttpError(400, 'This register does not follow this framework');
    const all = new Map(frameworkItems(f).map((i) => [i.id, i]));
    const ids = [...new Set((Array.isArray(b.items) ? b.items : []).map(String))];
    if (!ids.length || ids.some((id) => !all.has(id))) throw new HttpError(400, 'Choose at least one item of the framework');
    if (b.state !== undefined && b.state !== '' && !MANUAL_STATES.includes(b.state)) throw new HttpError(400, 'Unknown state');
    const before = answersOf(store.listCompliance(reg.id)).items;
    const changes = [];
    store.tx(() => {
      for (const id of ids) {
        const key = itemKey(f.id, id);
        const { updated_at, updated_by, ...old } = before[key] ?? {};
        const next = { ...old };
        if (b.applicable !== undefined) next.applicable = b.applicable !== false;
        if (b.justification !== undefined) next.justification = str(b.justification, 2000);
        if (b.state !== undefined) next.state = b.state;
        if (b.note !== undefined) next.note = str(b.note, 4000);
        if (next.applicable === false && !next.justification) throw new HttpError(400, 'Say why the item does not apply: the Statement of Applicability must show it');
        const empty = next.applicable !== false && !next.justification && !next.state && !next.note;
        store.saveCompliance(reg.id, 'item', key, empty ? null : next, auth.user.id);
        for (const k of ['applicable', 'justification', 'state', 'note']) if (JSON.stringify(old[k] ?? '') !== JSON.stringify(next[k] ?? '') && changes.length < 40) changes.push({ field: `${id} ${k}`, from: String(old[k] ?? ''), to: String(next[k] ?? '').slice(0, 160) });
      }
    });
    if (changes.length) log(auth, reg, `${textOf(f.name)}: ${ids.slice(0, 10).join(', ')}${ids.length > 10 ? '…' : ''}`, changes);
    publish(reg, auth);
    return { ok: true, items: ids.length };
  });

  // The test of a control: { result: 'effective' | 'ineffective' | '', at, note }.
  router.put('/api/registers/:id/compliance/controls/:control', async ({ params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'editor');
    const c = controlById.get(params.control);
    if (!c) throw new HttpError(404, 'Control not found');
    const b = await body();
    if (b.result && !Object.hasOwn(TEST_RESULTS, b.result)) throw new HttpError(400, 'Unknown result');
    const at = DATE_RE.test(b.at ?? '') ? b.at : today();
    if (at > today()) throw new HttpError(400, 'A test cannot be dated in the future');
    const old = answersOf(store.listCompliance(reg.id)).controls[c.id];
    store.saveCompliance(reg.id, 'control', c.id, b.result ? { result: b.result, at, note: str(b.note, 4000), tested_by: auth.user.display_name } : null, auth.user.id);
    log(auth, reg, `${c.name}: ${b.result || '—'}`, [{ field: 'test', from: old ? `${old.result} ${old.at}` : '', to: b.result ? `${b.result} ${at}` : '' }]);
    publish(reg, auth);
    return { ok: true };
  });
}
