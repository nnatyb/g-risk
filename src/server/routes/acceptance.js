// Accepting a risk above the risk appetite: request, approval by someone else, refusal, withdrawal, and its end.
import { HttpError } from '../http.js';
import { L } from '../../core/i18n.js';
import { currentResult } from '../../core/stats.js';
import { strategyOfOption } from '../../core/kb/index.js';
import { aboveAppetite, rankOf, latestDate, MIN_REASON } from '../../core/acceptance.js';
import { approversOf } from '../services.js';

const today = () => new Date().toISOString().slice(0, 10);

export function acceptanceRoutes(router, ctx) {
  const { store, iam, events, notifier } = ctx;
  const link = (reg, risk) => `#/registers/${reg.id}/risks/${risk.id}?at=acceptance`;
  const publish = (reg, risk, user) => events.publish('risk', { registerId: reg.id, riskId: risk.id, action: 'updated', version: risk.version, by: user?.display_name ?? '', byId: user?.id ?? null }, store.registerUserIds(reg.id));
  const log = (userId, reg, risk, action, text) => store.audit({ userId, registerId: reg.id, entity: 'risk', entityId: risk.id, action, summary: `${risk.ref} ${risk.title}: ${text}` });
  const load = (auth, id) => {
    const risk = store.getRisk(id);
    if (!risk) throw new HttpError(404, 'Risk not found');
    const { reg, role } = ctx.registerAccess(auth, risk.register_id, 'viewer');
    return { risk, reg, role, canEdit: iam.canEditRisk(auth.user, role, risk) };
  };
  // Saves the acceptance and, when it changes too, the status of the risk.
  const keep = (reg, risk, acceptance, userId, changes = null) => {
    if (changes) store.saveRisk({ ...risk, ...changes, asset_ids: undefined }, userId);
    store.saveAcceptance(risk.id, acceptance);
    return store.getRisk(risk.id);
  };
  const answer = (req, auth, reg, risk, role) => ({ ...ctx.localizeRisk(risk, ctx.localizeMethod(reg.methodology, ctx.lang(req, auth))), canEdit: iam.canEditRisk(auth.user, role, risk), approvers: approversOf(store, iam, reg.id) });

  /** Tells the owner of the risk, whoever asked and whoever approved that an acceptance no longer holds. */
  ctx.acceptanceEnded = (reg, risk, acceptance, actorId = null) => {
    const title = acceptance.ended_reason === 'expired' ? L('The acceptance of {ref} "{title}" has ended: treat the risk or ask for a renewal', { ref: risk.ref, title: risk.title }) : L('The level of {ref} "{title}" changed: its acceptance no longer holds', { ref: risk.ref, title: risk.title });
    const allowed = new Set(store.registerUserIds(reg.id));
    notifier.send([risk.owner_id, acceptance.requested_by, acceptance.decided_by].filter((id) => allowed.has(id)), { type: 'acceptance', title, link: link(reg, risk), actorId });
  };

  router.post('/api/risks/:id/acceptance', async ({ req, params, auth, body }) => {
    const { risk, reg, role, canEdit } = load(auth, params.id);
    if (!canEdit) throw new HttpError(403, 'Only people who may edit this risk can ask for its acceptance');
    const b = await body();
    const method = reg.methodology;
    const res = currentResult(risk);
    if (!res) throw new HttpError(400, 'Rate the risk first: an acceptance is approved for a known level');
    if (!aboveAppetite(method, res)) throw new HttpError(400, 'This risk is within your risk appetite: it can be accepted without an approval');
    if (risk.status === 'closed') throw new HttpError(400, 'This risk is closed');
    if (risk.acceptance?.state === 'requested') throw new HttpError(409, 'An approval has already been asked for. Withdraw that request first to change it.');
    const reason = String(b.reason ?? '').trim().slice(0, 4000);
    if (reason.length < MIN_REASON) throw new HttpError(400, L('Explain why this risk should be accepted ({n} characters at least)', { n: MIN_REASON }));
    const until = String(b.until ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(until)) || until <= today() || until > latestDate()) throw new HttpError(400, 'Choose an end date after today and within one year: the acceptance is then looked at again');
    const approvers = approversOf(store, iam, reg.id);
    const others = approvers.filter((u) => u.id !== auth.user.id);
    if (!approvers.length) throw new HttpError(400, 'Nobody can approve in this register: give someone the Approver role first');
    if (b.approver_id && !approvers.some((u) => u.id === b.approver_id)) throw new HttpError(400, 'This person cannot approve in this register');
    const chosen = others.filter((u) => !b.approver_id || u.id === b.approver_id);
    const bands = [...method.components.levels.bands].sort((x, y) => x.min - y.min);
    const acceptance = {
      state: 'requested',
      reason,
      until,
      level: { id: res.band.id, label: res.band.label, rank: rankOf(method, res), of: bands.length },
      requested_by: auth.user.id,
      requested_name: auth.user.display_name,
      requested_at: new Date().toISOString(),
      approver_id: b.approver_id || null,
    };
    const saved = keep(reg, risk, acceptance, auth.user.id);
    log(auth.user.id, reg, risk, 'accept-request', `${acceptance.level.label}, ${until}. ${reason}`);
    notifier.send(chosen.map((u) => u.id), { type: 'acceptance', title: L('{name} asks you to approve the acceptance of {ref} "{title}"', { name: auth.user.display_name, ref: risk.ref, title: risk.title }), link: link(reg, risk), actorId: auth.user.id });
    publish(reg, saved, auth.user);
    return answer(req, auth, reg, saved, role);
  });

  router.put('/api/risks/:id/acceptance', async ({ req, params, auth, body }) => {
    const { risk, reg, role, canEdit } = load(auth, params.id);
    const a = risk.acceptance ?? {};
    const b = await body();
    const me = auth.user;
    const note = String(b.note ?? '').trim().slice(0, 2000);
    const at = new Date().toISOString();
    const isApprover = iam.canApprove(me, reg.id);
    const tell = (ids, title) => notifier.send(ids, { type: 'acceptance', title, link: link(reg, risk), actorId: me.id });
    const names = { name: me.display_name, ref: risk.ref, title: risk.title };
    let saved;
    if (b.decision === 'approve' || b.decision === 'refuse') {
      if (a.state !== 'requested') throw new HttpError(409, 'There is no request waiting for a decision');
      if (!isApprover) throw new HttpError(403, 'Only the approvers and owners of this register and administrators can approve or refuse');
      // The person who asks cannot approve, unless nobody else could: the record then says so.
      const alone = !approversOf(store, iam, reg.id).some((u) => u.id !== me.id);
      if (a.requested_by === me.id && !alone) throw new HttpError(403, 'Someone else must decide: you asked for this approval');
      const decided = { ...a, decided_by: me.id, decided_name: me.display_name, decided_at: at, note, ...(a.requested_by === me.id ? { self: true } : {}) };
      if (b.decision === 'refuse') {
        if (!note) throw new HttpError(400, 'Say why you refuse, so that the risk can be treated or the request completed');
        saved = keep(reg, risk, { ...decided, state: 'refused' }, me.id);
        log(me.id, reg, risk, 'accept-refuse', note);
        tell([a.requested_by, risk.owner_id], L('{name} refused the acceptance of {ref} "{title}"', names));
      } else {
        if (a.until < today()) throw new HttpError(400, 'The end date of this request has passed: ask for a new one');
        // The level they saw is the level they approve.
        if (b.version !== undefined && Number(b.version) !== risk.version) throw new HttpError(409, 'This risk changed while you were reading it. Read it again, then decide.');
        const accept = reg.methodology.components.treatment.options.find((o) => strategyOfOption(o.id) === 'accept');
        const treatment = risk.treatment?.option || !accept ? risk.treatment : { ...risk.treatment, option: accept.id };
        saved = keep(reg, risk, { ...decided, state: 'approved' }, me.id, { status: 'accepted', treatment });
        log(me.id, reg, risk, 'accept-approve', `${a.level.label}, ${a.until}${decided.self ? ' (self)' : ''}. ${a.reason}`);
        tell([a.requested_by, risk.owner_id], L('{name} approved the acceptance of {ref} "{title}"', names));
      }
    } else if (b.decision === 'withdraw') {
      if (a.state !== 'requested') throw new HttpError(409, 'There is no request waiting for a decision');
      if (!canEdit && a.requested_by !== me.id) throw new HttpError(403, 'Only people who may edit this risk can withdraw the request');
      saved = keep(reg, risk, { ...a, state: 'ended', ended_reason: 'withdrawn', ended_at: at, note }, me.id);
      log(me.id, reg, risk, 'accept-end', 'withdrawn');
    } else if (b.decision === 'end') {
      if (a.state !== 'approved') throw new HttpError(409, 'There is no approval to end');
      if (!isApprover && !canEdit) throw new HttpError(403, 'Only people who may edit this risk can end its acceptance');
      saved = keep(reg, risk, { ...a, state: 'ended', ended_reason: 'revoked', ended_at: at, note }, me.id, risk.status === 'accepted' ? { status: 'open' } : null);
      log(me.id, reg, risk, 'accept-end', note ? `revoked. ${note}` : 'revoked');
      tell([a.requested_by, a.decided_by, risk.owner_id], L('{name} ended the acceptance of {ref} "{title}"', names));
    } else throw new HttpError(400, 'Unknown decision');
    publish(reg, saved, me);
    return answer(req, auth, reg, saved, role);
  });

  /** Every hour: what was accepted until a date that has passed comes back to the open risks. */
  ctx.endAcceptances = () => {
    for (const { id } of store.db.prepare("SELECT id FROM risks WHERE json_extract(acceptance, '$.state') IN ('approved', 'requested') AND json_extract(acceptance, '$.until') < ?").all(today())) {
      try {
        const risk = store.getRisk(id);
        const reg = store.getRegister(risk.register_id);
        const ended = { ...risk.acceptance, state: 'ended', ended_reason: 'expired', ended_at: new Date().toISOString() };
        const saved = keep(reg, risk, ended, null, risk.status === 'accepted' ? { status: 'open' } : null);
        log(null, reg, risk, 'accept-end', 'expired');
        if (risk.status !== 'closed') ctx.acceptanceEnded(reg, saved, ended);
        publish(reg, saved, null);
      } catch (e) {
        console.error(`  ! Acceptance of risk ${id}: ${e.message}`);
      }
    }
  };
}
