// Suppliers after their approval: incidents, subcontractors, service levels, what several suppliers have in common,
// and leaving one. Part of the supplier routes (suppliers.js).
import { HttpError } from '../http.js';
import { L, makeT } from '../../core/i18n.js';
import { cleanFinding } from '../assessments.js';
import { LIFE, cleanExitTest, cleanIncident, cleanLevel, cleanStep, cleanSubcontractor, withValue } from '../supplierlife.js';
import { exitSteps, incidentControls, sharedAmong } from '../../core/supplierlife.js';

export function supplierLifeRoutes(router, ctx, { changed, log, checkOwner }) {
  const { store, notifier } = ctx;
  const all = ctx.suppliers;
  const editable = (req, auth, id) => all.editable(auth.user, id, ctx.lang(req, auth));
  const save = (auth, id, change) => {
    const x = store.getSupplier(id);
    return store.saveSupplier({ ...x, ...change(x) }, auth.user.id);
  };
  const itemOf = (id, key, itemId) => {
    const x = (store.getSupplier(id)[key] ?? []).find((y) => y.id === itemId);
    if (!x) throw new HttpError(404, 'This entry no longer exists');
    return x;
  };
  const put = (auth, id, key, item) => save(auth, id, (x) => ({ [key]: (x[key] ?? []).map((y) => (y.id === item.id ? item : y)) }));
  const add = (auth, id, key, item) => {
    if ((store.getSupplier(id)[key] ?? []).length >= LIFE[key]) throw new HttpError(400, 'This list is full: delete old entries first');
    save(auth, id, (x) => ({ [key]: [...(x[key] ?? []), item] }));
  };

  // What the suppliers this person sees have in common: companies behind them, countries.
  router.get('/api/suppliers/shared', ({ req, auth }) => {
    const lang = ctx.lang(req, auth);
    const cache = new Map();
    const list = all.list(auth.user, lang, { cache }).filter((s) => ['active', 'exiting'].includes(s.status));
    return sharedAmong(list.map((s) => ({ ...s, services: all.failure({ ...s, risks: [] }, lang, cache).registers.flatMap((r) => r.assets.filter((a) => a.category === 'primary')) })), makeT(lang));
  });

  // Adding, changing and deleting work the same way for the four lists.
  const LISTS = [
    ['incidents', 'incidents', cleanIncident, 'incident', (x) => x.title],
    ['subcontractors', 'subcontractors', cleanSubcontractor, 'subcontractor', (x) => x.name],
    ['levels', 'levels', cleanLevel, 'service level', (x) => x.name],
    ['exit-steps', 'exit_tasks', cleanStep, 'exit step', (x) => x.text],
  ];
  for (const [path, key, clean, what, label] of LISTS) {
    router.post(`/api/suppliers/:id/${path}`, async ({ req, params, auth, body }) => {
      const b = await body();
      const s = editable(req, auth, params.id);
      if (key === 'exit_tasks') checkOwner(auth, b.owner_id);
      const item = clean(b, null, auth.user);
      store.tx(() => {
        // What the supplier has to fix after an incident is a finding, tied to the controls the incident puts in doubt.
        if (key === 'incidents' && String(b.fix ?? '').trim()) item.finding = store.saveFinding({ ...cleanFinding({ text: b.fix, severity: item.severity, controls: incidentControls(item.kind) }, null), supplier_id: s.id, owner_id: s.owner_id }).id;
        add(auth, s.id, key, item);
      });
      log(auth, s, 'update', `${what} "${label(item)}"`);
      if (key === 'incidents') tell(auth, s, item);
      if (key === 'exit_tasks') tellStep(auth, s, item);
      changed(auth, s.id);
      return item;
    });
    router.put(`/api/suppliers/:id/${path}/:item`, async ({ req, params, auth, body }) => {
      let b = await body();
      const s = all.get(auth.user, params.id, ctx.lang(req, auth));
      const old = itemOf(s.id, key, params.item);
      // The person in charge of an exit step reports on it; the rest is for those who may change the supplier.
      if (!s.canEdit) {
        if (key !== 'exit_tasks' || old.owner_id !== auth.user.id) editable(req, auth, s.id);
        b = { status: b.status, note: b.note };
      }
      if (key === 'exit_tasks') checkOwner(auth, b.owner_id, old);
      const item = clean(b, old, auth.user);
      put(auth, s.id, key, item);
      log(auth, s, 'update', `${what} "${label(item)}"${item.status ? `: ${item.status}` : ''}`);
      if (key === 'incidents' && item.at !== old.at) tell(auth, s, item);
      if (key === 'exit_tasks' && item.owner_id !== old.owner_id) tellStep(auth, s, item);
      changed(auth, s.id);
      return item;
    });
    router.del(`/api/suppliers/:id/${path}/:item`, ({ req, params, auth }) => {
      const s = editable(req, auth, params.id);
      const old = itemOf(s.id, key, params.item);
      const people = all.audience(s.id);
      save(auth, s.id, (x) => ({ [key]: x[key].filter((y) => y.id !== old.id) }));
      log(auth, s, 'update', `${what} "${label(old)}" deleted`);
      changed(auth, s.id, people);
      return { ok: true };
    });
  }

  /** A serious incident reaches the person in charge of the supplier and the owners of the risks tied to it. */
  function tell(auth, s, x) {
    if (x.severity !== 'high' || x.status !== 'open') return;
    const owners = all.list(null, 'en', { only: s.id })[0].risks.map((r) => ({ id: store.getRisk(r.id).owner_id, reg: r.register_id })).filter((r) => r.id && store.registerUserIds(r.reg).includes(r.id)).map((r) => r.id);
    notifier.send([...new Set([s.owner_id, ...owners].filter(Boolean))], { type: 'supplier', title: L('Serious incident at the supplier {supplier}: {incident}', { supplier: s.name, incident: x.title.slice(0, 150) }), link: `#/suppliers/${s.id}`, actorId: auth.user.id });
  }
  function tellStep(auth, s, x) {
    if (x.owner_id) notifier.send([x.owner_id], { type: 'supplier', title: L('{name} asks you for a step to leave the supplier {supplier}: {step}', { name: auth.user.display_name, supplier: s.name, step: x.text.slice(0, 150) }), link: `#/suppliers/${s.id}`, actorId: auth.user.id });
  }

  router.post('/api/suppliers/:id/levels/:item/values', async ({ req, params, auth, body }) => {
    const b = await body();
    const s = editable(req, auth, params.id);
    const level = withValue(itemOf(s.id, 'levels', params.item), b);
    put(auth, s.id, 'levels', level);
    log(auth, s, 'update', `service level "${level.name}": ${level.values.at(-1).value}`);
    changed(auth, s.id);
    return level;
  });

  // ----- leaving -----
  router.post('/api/suppliers/:id/exit', async ({ req, params, auth, body }) => {
    const b = await body();
    const lang = ctx.lang(req, auth);
    const s = editable(req, auth, params.id);
    if (!['active', 'exiting'].includes(s.status)) throw new HttpError(400, 'Only a supplier in use can be left');
    const date = cleanStep({ text: '-', due: b.date }).due;
    if (!date) throw new HttpError(400, 'Choose the last day with this supplier');
    save(auth, s.id, (x) => ({
      status: 'exiting', exit_date: date,
      // Starting again keeps the steps already there.
      exit_tasks: x.exit_tasks?.length ? x.exit_tasks : exitSteps(s, date, makeT(lang)).map(({ text, due }) => cleanStep({ text, due, owner_id: x.owner_id })),
    }));
    log(auth, s, 'update', `leaving on ${date}`);
    changed(auth, s.id);
    return all.get(auth.user, s.id, lang);
  });
  // The supplier stays after all: the steps already done remain in the event log only.
  router.del('/api/suppliers/:id/exit', ({ req, params, auth }) => {
    const s = editable(req, auth, params.id);
    if (s.status !== 'exiting') throw new HttpError(400, 'This supplier is not being replaced');
    save(auth, s.id, () => ({ status: 'active', exit_date: '', exit_tasks: [] }));
    log(auth, s, 'update', 'exit cancelled');
    changed(auth, s.id);
    return all.list(auth.user, ctx.lang(req, auth), { only: s.id })[0] ?? { id: s.id, gone: true };
  });
  router.post('/api/suppliers/:id/exit-tests', async ({ req, params, auth, body }) => {
    const b = await body();
    const s = editable(req, auth, params.id);
    const test = cleanExitTest(b, auth.user);
    save(auth, s.id, (x) => {
      const exit_tests = [test, ...(x.exit_tests ?? [])].sort((p, q) => q.at.localeCompare(p.at)).slice(0, LIFE.exit_tests);
      // Only a plan that worked counts as tested; the latest test decides.
      return { exit_tests, exit_plan: exit_tests[0].result === 'ok' ? 'tested' : 'draft' };
    });
    log(auth, s, 'review', `exit plan tested: ${test.result}`);
    changed(auth, s.id);
    return all.get(auth.user, s.id, ctx.lang(req, auth));
  });
}
