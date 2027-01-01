// Following the treatment up: evidence, checking of finished actions by someone else, indicators, reminders.
import crypto from 'node:crypto';
import { HttpError, rawResponse } from '../http.js';
import { L } from '../../core/i18n.js';
import { controlById } from '../../core/kb/index.js';
import { frameworkById, frameworkItems } from '../../core/libraries.js';
import { DIRECTIONS, levelOfValue } from '../../core/indicators.js';
import { cleanRisk, commitRisk } from '../services.js';
import { MAX_EVIDENCE } from '../evidence.js';
import { cleanReminders } from '../reminders.js';

const A = { auth: 'admin' };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const today = () => new Date().toISOString().slice(0, 10);
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const isDate = (d) => DATE_RE.test(d ?? '') && !Number.isNaN(Date.parse(d));

export function followRoutes(router, ctx) {
  const { store, iam, events, notifier, evidence } = ctx;
  const publish = (registerId, type, data, auth) => events.publish(type, { registerId, ...data, by: auth.user.display_name, byId: auth.user.id }, store.registerUserIds(registerId));

  // ----- evidence -----
  // What a file is attached to, and whether this person may add or remove one there.
  function target(auth, registerId, kind, ref) {
    const { reg, role } = ctx.registerAccess(auth, registerId, 'viewer');
    const editor = iam.atLeast(role, 'editor');
    if (kind === 'risk' || kind === 'action') {
      const [riskId, actionId] = String(ref).split(':');
      const risk = store.getRisk(riskId);
      if (!risk || risk.register_id !== reg.id) throw new HttpError(404, 'Risk not found');
      if (kind === 'risk') return { reg, may: iam.canEditRisk(auth.user, role, risk), label: `${risk.ref} ${risk.title}` };
      const a = (risk.treatment?.actions ?? []).find((x) => x.id === actionId);
      if (!a) throw new HttpError(404, 'Action not found');
      return { reg, may: iam.canEditRisk(auth.user, role, risk) || a.owner_id === auth.user.id, label: `${risk.ref}: ${a.title}` };
    }
    if (kind === 'control') {
      if (!controlById.has(ref)) throw new HttpError(404, 'Control not found');
      return { reg, may: editor, label: controlById.get(ref).name };
    }
    if (kind === 'item') {
      const [f, item] = String(ref).split('|');
      if (!frameworkById.has(f) || !frameworkItems(frameworkById.get(f)).some((i) => i.id === item)) throw new HttpError(404, 'Item not found');
      return { reg, may: editor, label: `${f} ${item}` };
    }
    throw new HttpError(400, 'Unknown kind of evidence');
  }

  router.get('/api/registers/:id/evidence', ({ params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer');
    return store.listEvidence(reg.id);
  });
  router.post('/api/registers/:id/evidence', { limit: Math.ceil(MAX_EVIDENCE * 1.4) }, async ({ params, auth, body }) => {
    ctx.registerAccess(auth, params.id, 'contributor');
    const b = await body();
    const { reg, may, label } = target(auth, params.id, b.kind, b.ref);
    if (!may) throw new HttpError(403, 'Only people who may edit this can attach evidence to it');
    const name = str(b.name, 200).replace(/[\\/\u0000-\u001f]/g, '_');
    const buf = Buffer.from(String(b.content ?? ''), 'base64');
    if (!name || !buf.length) throw new HttpError(400, 'Choose a file');
    if (buf.length > MAX_EVIDENCE) throw new HttpError(413, 'Files are limited to 10 MB');
    if (store.listEvidence(reg.id).length >= 5000) throw new HttpError(400, 'This register already has 5,000 files');
    const e = evidence.add(buf, { register_id: reg.id, kind: b.kind, ref: String(b.ref), name, note: str(b.note, 500), created_by: auth.user.id });
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'evidence', entityId: e.id, action: 'create', summary: `${name} → ${label}` });
    publish(reg.id, 'evidence', { kind: b.kind, ref: String(b.ref) }, auth);
    return { ...e, by_name: auth.user.display_name };
  });
  const found = (auth, id) => {
    const e = store.getEvidence(id);
    if (!e) throw new HttpError(404, 'File not found');
    return { e, ...target(auth, e.register_id, e.kind, e.ref) };
  };
  router.get('/api/evidence/:id', ({ params, auth }) => {
    const { e, reg } = found(auth, params.id);
    const f = evidence.read(e);
    if (!f) throw new HttpError(404, 'This file is no longer in the data folder');
    if (!f.intact) throw new HttpError(409, 'This file was changed on the disk after it was added: it can no longer serve as evidence');
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'evidence', entityId: e.id, action: 'export', summary: e.name });
    const ascii = e.name.normalize('NFKD').replace(/[^\w.() -]+/g, '_');
    return rawResponse(f.data, 'application/octet-stream', { headers: { 'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(e.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`, 'content-security-policy': "default-src 'none'; sandbox" } });
  });
  router.del('/api/evidence/:id', ({ params, auth }) => {
    const { e, reg, may, label } = found(auth, params.id);
    if (!may) throw new HttpError(403, 'Only people who may edit this can remove its evidence');
    evidence.remove(e.id);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'evidence', entityId: e.id, action: 'delete', summary: `${e.name} → ${label}` });
    publish(reg.id, 'evidence', { kind: e.kind, ref: e.ref }, auth);
    return { ok: true };
  });

  // ----- checking a finished action -----
  // Someone other than the person who did it looks at the result: { ok, note }. Not ok puts it back in progress.
  router.put('/api/risks/:id/actions/:action/check', async ({ params, auth, body }) => {
    const risk = store.getRisk(params.id);
    if (!risk) throw new HttpError(404, 'Risk not found');
    const { reg, role } = ctx.registerAccess(auth, risk.register_id, 'viewer');
    const actions = risk.treatment?.actions ?? [];
    const a = actions.find((x) => x.id === params.action);
    if (!a) throw new HttpError(404, 'Action not found');
    if (a.status !== 'done') throw new HttpError(409, 'Only a finished action can be checked');
    const me = auth.user;
    if (a.owner_id === me.id || a.done_by === me.id) throw new HttpError(403, 'Someone else must check it: you own this action or marked it as done');
    if (!iam.atLeast(role, 'editor') && !iam.canApprove(me, reg.id) && !(iam.atLeast(role, 'contributor') && risk.owner_id === me.id)) throw new HttpError(403, 'Only the owner of the risk, editors, approvers and owners of the register can check an action');
    const b = await body();
    const note = str(b.note, 1000);
    const ok = b.ok === true;
    if (!ok && !note) throw new HttpError(400, 'Say what is missing, so that it can be completed');
    const check = { ok, by: me.id, name: me.display_name, at: new Date().toISOString(), note };
    const next = cleanRisk(store, {}, { ...risk, treatment: { ...risk.treatment, actions: actions.map((x) => (x.id === a.id ? { ...x, status: ok ? 'done' : 'in progress', check } : x)) } }, reg, { actor: me });
    const { saved, ended } = commitRisk(store, reg, next, risk, me.id);
    if (ended) ctx.acceptanceEnded(reg, saved, ended, me.id);
    store.audit({ userId: me.id, registerId: reg.id, entity: 'risk', entityId: risk.id, action: ok ? 'action-checked' : 'action-returned', summary: `${risk.ref} ${a.title}${note ? `: ${note}` : ''}` });
    const allowed = new Set(store.registerUserIds(reg.id));
    notifier.send([a.owner_id, a.done_by, risk.owner_id].filter((id) => allowed.has(id)), { type: 'action', title: ok ? L('{name} checked "{action}" on {ref}: it is in place', { name: me.display_name, action: a.title, ref: risk.ref }) : L('{name} sent "{action}" on {ref} back: {note}', { name: me.display_name, action: a.title, ref: risk.ref, note: note.slice(0, 200) }), link: `#/registers/${reg.id}/risks/${risk.id}`, actorId: me.id });
    publish(reg.id, 'risk', { riskId: risk.id, action: 'updated', version: saved.version }, auth);
    return { treatment: saved.treatment, version: saved.version };
  });

  // ----- indicators -----
  const indicatorAccess = (auth, id, needed) => {
    const ind = store.getIndicator(id);
    if (!ind) throw new HttpError(404, 'Indicator not found');
    const { reg, role } = ctx.registerAccess(auth, ind.register_id, 'viewer');
    if (needed === 'value' ? !iam.atLeast(role, 'editor') && ind.owner_id !== auth.user.id : needed && !iam.atLeast(role, needed)) throw new HttpError(403, needed === 'value' ? 'Only the person in charge of the indicator, editors and owners can enter a value' : 'Only editors and owners of the register can change its indicators');
    return { ind, reg };
  };
  const number = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  function cleanIndicator(b, reg, existing = null) {
    const name = str(b.name ?? existing?.name, 200);
    if (!name) throw new HttpError(400, 'Give the indicator a name');
    const direction = Object.hasOwn(DIRECTIONS, b.direction ?? '') ? b.direction : existing?.direction ?? 'up';
    const warn = number(b.warn !== undefined ? b.warn : existing?.warn);
    const alert = number(b.alert !== undefined ? b.alert : existing?.alert);
    if (warn !== null && alert !== null && (direction === 'up' ? warn > alert : warn < alert)) throw new HttpError(400, 'The warning threshold must come before the alert threshold');
    const riskId = b.risk_id !== undefined ? b.risk_id || null : existing?.risk_id ?? null;
    if (riskId && store.getRisk(riskId)?.register_id !== reg.id) throw new HttpError(400, 'Choose a risk of this register');
    const ownerId = b.owner_id !== undefined ? b.owner_id || null : existing?.owner_id ?? null;
    if (ownerId && ownerId !== existing?.owner_id && !store.registerUserIds(reg.id).includes(ownerId)) throw new HttpError(400, 'Choose someone who has access to this register');
    const every = number(b.every !== undefined ? b.every : existing?.every);
    return { ...(existing ?? {}), name, unit: str(b.unit ?? existing?.unit, 30), direction, warn, alert, every: every > 0 ? Math.min(400, Math.round(every)) : null, help: str(b.help ?? existing?.help, 1000), risk_id: riskId, owner_id: ownerId };
  }
  router.get('/api/registers/:id/indicators', ({ params, auth }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'viewer');
    return store.listIndicators(reg.id);
  });
  router.post('/api/registers/:id/indicators', async ({ params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'editor');
    if (store.listIndicators(reg.id, { values: 0 }).length >= 200) throw new HttpError(400, 'A register can have at most 200 indicators');
    const ind = store.saveIndicator({ ...cleanIndicator(await body(), reg), id: crypto.randomUUID(), register_id: reg.id });
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'indicator', entityId: ind.id, action: 'create', summary: ind.name });
    publish(reg.id, 'indicator', {}, auth);
    return ind;
  });
  router.put('/api/indicators/:id', async ({ params, auth, body }) => {
    const { ind, reg } = indicatorAccess(auth, params.id, 'editor');
    const next = cleanIndicator(await body(), reg, ind);
    const saved = store.saveIndicator(next);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'indicator', entityId: ind.id, action: 'update', summary: saved.name, changes: ['name', 'unit', 'direction', 'warn', 'alert', 'every'].filter((k) => String(ind[k] ?? '') !== String(saved[k] ?? '')).map((k) => ({ field: k, from: String(ind[k] ?? ''), to: String(saved[k] ?? '') })) });
    publish(reg.id, 'indicator', {}, auth);
    return saved;
  });
  router.del('/api/indicators/:id', ({ params, auth }) => {
    const { ind, reg } = indicatorAccess(auth, params.id, 'editor');
    store.deleteIndicator(ind.id);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'indicator', entityId: ind.id, action: 'delete', summary: ind.name });
    publish(reg.id, 'indicator', {}, auth);
    return { ok: true };
  });
  // One value a day: { value, day, note }. Monitoring tools can send them with an access token.
  router.post('/api/indicators/:id/values', async ({ params, auth, body }) => {
    const { ind, reg } = indicatorAccess(auth, params.id, 'value');
    const b = await body();
    const value = number(b.value);
    if (value === null) throw new HttpError(400, 'Enter a number');
    const day = b.day ? String(b.day) : today();
    if (!isDate(day) || day > today()) throw new HttpError(400, 'Choose today or a past date');
    const last = store.lastIndicatorValue(ind.id);
    const before = store.lastIndicatorValue(ind.id, day);
    store.saveIndicatorValue(ind.id, { day, value, note: str(b.note, 500) }, auth.user.id);
    const level = levelOfValue(ind, value);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'indicator', entityId: ind.id, action: 'update', summary: `${ind.name}: ${value}${ind.unit ? ` ${ind.unit}` : ''} (${day})` });
    // Tell people when the latest value gets worse, not each time it stays bad.
    const rank = { none: 0, ok: 0, warn: 1, alert: 2 };
    if ((!last || day >= last.day) && rank[level] > rank[before ? levelOfValue(ind, before.value) : 'none']) {
      const risk = ind.risk_id ? store.getRisk(ind.risk_id) : null;
      const allowed = new Set(store.registerUserIds(reg.id));
      const params = { name: ind.name, value: `${value}${ind.unit ? ` ${ind.unit}` : ''}`, register: reg.name };
      notifier.send([ind.owner_id, risk?.owner_id].filter((id) => allowed.has(id)), { type: 'indicator', title: level === 'alert' ? L('Alert: "{name}" reached {value} in "{register}"', params) : L('To watch: "{name}" reached {value} in "{register}"', params), link: risk ? `#/registers/${reg.id}/risks/${risk.id}` : `#/registers/${reg.id}?view=indicators`, actorId: null });
    }
    publish(reg.id, 'indicator', {}, auth);
    return { state: level, day, value };
  });
  router.del('/api/indicators/:id/values/:day', ({ params, auth }) => {
    const { ind, reg } = indicatorAccess(auth, params.id, 'value');
    if (!store.deleteIndicatorValue(ind.id, params.day)) throw new HttpError(404, 'Value not found');
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'indicator', entityId: ind.id, action: 'update', summary: `${ind.name}: − ${params.day}` });
    publish(reg.id, 'indicator', {}, auth);
    return { ok: true };
  });

  // ----- reminders -----
  router.get('/api/settings/reminders', A, () => cleanReminders(store.getSetting('reminders', {})));
  router.put('/api/settings/reminders', A, async ({ auth, body }) => {
    const s = cleanReminders(await body());
    store.setSetting('reminders', s, auth.user.id);
    return s;
  });
  router.post('/api/settings/reminders/run', A, () => ({ people: ctx.reminders.run() }));
}
