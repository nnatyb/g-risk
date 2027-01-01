// The assistant panel: what it knows about the open page, conversations and agents.
import { HttpError } from '../http.js';
import { DEFAULT_AI, aiPlace, buildRequest, chooseAi, connectedAis, runAgent } from '../ai.js';
import { agentById } from '../../core/agents.js';
import { agentsFor, busyText, openPage, pageChecks, prepareRun } from '../agents.js';

export function assistRoutes(router, ctx) {
  const { store, events } = ctx;
  const running = new Map(); // user id -> AbortController: one request at a time for each person
  const settingsNow = () => ({ ...DEFAULT_AI, ...store.getSetting('ai', {}) });

  router.get('/api/assist', ({ req, auth, url }) => {
    const settings = settingsNow();
    const page = openPage(ctx, auth, url.searchParams.get('path'), ctx.lang(req, auth));
    return {
      ai: { on: connectedAis(settings).length > 0, scope: settings.scope, choices: connectedAis(settings).map((x) => ({ id: x.id, provider: x.provider, ...aiPlace(x) })) },
      page: { kind: page.kind, title: page.risk ? `${page.risk.ref} ${page.risk.title}` : page.supplier?.name ?? page.reg?.name ?? '' },
      agents: agentsFor(ctx, page, settings.agentsOff).map((a) => a.id),
      checks: pageChecks(ctx, page),
    };
  });

  /** `ai`: 'main' or 'second', for another AI than the one that answers by default. { path, agent, input?, messages? } starts an agent, or answers one that asks questions; { path, messages: [{ role, text }] } goes on with a conversation. */
  async function prepare({ req, auth, body }, step) {
    const b = await body();
    let settings;
    try {
      settings = chooseAi(settingsNow(), b.ai);
    } catch (e) {
      throw new HttpError(400, e.msg ?? e.message);
    }
    const page = openPage(ctx, auth, b.path, ctx.lang(req, auth));
    const agent = b.agent ? agentById(b.agent) : null;
    if (b.agent && !agentsFor(ctx, page, settings.agentsOff).includes(agent)) throw new HttpError(403, 'This agent cannot be used on this page');
    return { settings, ...prepareRun(ctx, page, { agent, messages: b.messages, input: b.input, settings, step }) };
  }

  // The first request exactly as it would leave, with the key masked.
  router.post('/api/assist/preview', async (call) => {
    const { settings, run } = await prepare(call);
    try {
      return buildRequest(settings, run, { mask: true });
    } catch (e) {
      throw new HttpError(400, e.msg ?? e.message);
    }
  });

  router.post('/api/assist', async (call) => {
    const me = call.auth.user.id;
    if (running.has(me)) throw new HttpError(409, busyText);
    const stop = new AbortController();
    running.set(me, stop);
    try {
      const { settings, proposals, run } = await prepare(call, (text) => events.publish('assist', { text }, [me]));
      try {
        const { text, cut, tools } = await runAgent(store, settings, { ...run, signal: stop.signal });
        return { text, cut, tools, proposals };
      } catch (e) {
        throw new HttpError(502, e.msg ?? e.message);
      }
    } finally {
      running.delete(me);
    }
  });
  router.post('/api/assist/stop', ({ auth }) => {
    running.get(auth.user.id)?.abort();
    return { ok: true };
  });
}
