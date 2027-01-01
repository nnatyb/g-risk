// Rating workshop: a facilitator puts a risk on everyone's screen, each person votes in secret, then the votes are shown.
// A session lives in memory only. What is decided is saved in the risk like any other change.
import { HttpError } from '../http.js';
import { cleanVote, voteItems } from '../../core/workshop.js';
import { cleanTranslations } from '../services.js';

const IDLE = 12 * 3600_000;

export function workshopRoutes(router, ctx) {
  const { store, events, iam } = ctx;
  const sessions = new Map(); // register → session

  const current = (id) => {
    const s = sessions.get(id);
    if (s && Date.now() - s.touched > IDLE) sessions.delete(id);
    return sessions.get(id) ?? null;
  };
  const tell = (reg) => events.publish('workshop', { registerId: reg.id }, store.registerUserIds(reg.id));
  const view = (s, user) =>
    s && {
      facilitator: s.facilitator, risk_id: s.riskId, shown: s.shown, started: s.started,
      people: [...s.votes].map(([id, v]) => ({ id, name: v.name, voted: Object.keys(v.values).length > 0 })),
      // Before the votes are shown, each person sees only their own.
      votes: s.shown ? [...s.votes].filter(([, v]) => Object.keys(v.values).length).map(([id, v]) => ({ id, name: v.name, values: v.values })) : [],
      mine: s.votes.get(user.id)?.values ?? {},
    };
  const open = (auth, id) => {
    const { reg, role } = ctx.registerAccess(auth, id, 'viewer');
    const s = current(id);
    if (!s) throw new HttpError(409, 'No workshop is running on this register');
    s.touched = Date.now();
    return { reg, role, s };
  };
  const lead = (auth, id) => {
    const x = open(auth, id);
    if (x.s.facilitator.id !== auth.user.id) throw new HttpError(403, 'Only the facilitator can do this');
    return x;
  };
  const riskIn = (reg, id) => {
    const r = store.getRisk(String(id ?? ''));
    if (!r || r.register_id !== reg.id) throw new HttpError(404, 'Risk not found');
    return r.id;
  };

  router.get('/api/registers/:id/workshop', ({ params, auth }) => {
    ctx.registerAccess(auth, params.id, 'viewer');
    return { session: view(current(params.id), auth.user) };
  });

  router.post('/api/registers/:id/workshop', async ({ params, auth, body }) => {
    const { reg } = ctx.registerAccess(auth, params.id, 'editor');
    const s = current(reg.id);
    if (s && s.facilitator.id !== auth.user.id) throw new HttpError(409, 'A workshop is already running on this register');
    const b = await body();
    sessions.set(reg.id, { facilitator: { id: auth.user.id, name: auth.user.display_name }, riskId: riskIn(reg, b.risk_id), shown: false, votes: new Map(), started: new Date().toISOString(), touched: Date.now() });
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'workshop', entityId: reg.id, action: 'create' });
    tell(reg);
    return { session: view(current(reg.id), auth.user) };
  });

  // Join, vote, or change one's vote.
  router.post('/api/registers/:id/workshop/vote', async ({ params, auth, body }) => {
    const { reg, role, s } = open(auth, params.id);
    if (!iam.atLeast(role, 'contributor')) throw new HttpError(403, 'Readers can watch a workshop, not vote');
    const b = await body();
    if (b.values && b.risk_id !== s.riskId) throw new HttpError(409, 'The workshop has moved to another risk');
    if (b.values && s.shown) throw new HttpError(409, 'The votes are already shown');
    s.votes.set(auth.user.id, { name: auth.user.display_name, values: b.values ? cleanVote(voteItems(reg.methodology), b.values) : s.votes.get(auth.user.id)?.values ?? {} });
    tell(reg);
    return { session: view(s, auth.user) };
  });

  // Facilitator: another risk, show the votes, or vote again.
  router.put('/api/registers/:id/workshop', async ({ params, auth, body }) => {
    const { reg, s } = lead(auth, params.id);
    const b = await body();
    const restart = () => {
      s.shown = false;
      for (const v of s.votes.values()) v.values = {};
    };
    if (b.risk_id) {
      s.riskId = riskIn(reg, b.risk_id);
      restart();
    } else if (b.shown === true) s.shown = true;
    else if (b.again === true) restart();
    tell(reg);
    return { session: view(s, auth.user) };
  });

  router.del('/api/registers/:id/workshop', ({ params, auth }) => {
    const { reg, role, s } = open(auth, params.id);
    if (s.facilitator.id !== auth.user.id && !iam.atLeast(role, 'owner')) throw new HttpError(403, 'Only the facilitator can do this');
    sessions.delete(reg.id);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'workshop', entityId: reg.id, action: 'delete' });
    tell(reg);
    return { ok: true };
  });

  // ----- the texts of a risk in another language -----
  router.put('/api/risks/:id/translations', async ({ params, auth, body }) => {
    const risk = store.getRisk(params.id);
    if (!risk) throw new HttpError(404, 'Risk not found');
    const { reg, role } = ctx.registerAccess(auth, risk.register_id, 'contributor');
    if (!iam.canEditRisk(auth.user, role, risk)) throw new HttpError(403, 'Contributors can only edit risks they own or are assigned');
    const b = await body();
    const texts = cleanTranslations(reg.methodology, b.translations);
    store.saveTranslations(risk.id, texts);
    store.audit({ userId: auth.user.id, registerId: reg.id, entity: 'risk', entityId: risk.id, action: 'translate', summary: `${risk.ref} ${risk.title}` });
    events.publish('risk', { registerId: reg.id, riskId: risk.id, action: 'updated', version: risk.version, by: auth.user.display_name, byId: auth.user.id }, store.registerUserIds(reg.id));
    return { translations: texts };
  });
}
