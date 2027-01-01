// Bring-your-own AI. CYPHER-Risk never ships with an AI provider enabled.
// Supported:
//   - "openai-compatible": any server speaking the /chat/completions protocol. Covers local runtimes
//     (Ollama, LM Studio, llama.cpp server, vLLM, LocalAI) and hosted ones (OpenAI, Azure OpenAI,
//     Mistral, Groq, OpenRouter, ...).
//   - "anthropic": Claude through the Anthropic Messages API (raw HTTP, so CYPHER-Risk keeps zero dependencies).
// Every request is logged locally (without the API key) and can be previewed before sending.

import { L, N_ } from '../core/i18n.js';

// An error whose message is shown to people: `m` is English text or L(key, params), kept in e.msg for translation.
const userError = (m) => Object.assign(new Error(String(m)), { msg: m });

export const PROVIDERS = {
  none: { label: N_('Disabled') },
  'openai-compatible': {
    label: N_('OpenAI-compatible (Ollama, LM Studio, vLLM, OpenAI, Azure, Mistral…)'),
    defaults: { baseUrl: 'http://localhost:11434/v1', model: 'llama3.1' },
  },
  anthropic: {
    label: 'Anthropic Claude',
    defaults: { baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5' },
  },
};

export const DEFAULT_AI = { provider: 'none', baseUrl: '', model: '', apiKey: '', timeoutSec: 180, refusalFallback: true, scope: 'page', agentsOff: [], second: null };

const withoutKey = ({ apiKey, ...rest }) => ({ ...rest, hasApiKey: Boolean(apiKey) });
export function publicAiSettings(s) {
  const all = { ...DEFAULT_AI, ...s };
  return { ...withoutKey(all), second: all.second ? withoutKey(all.second) : null };
}

// Addresses of this computer or of a private network: what is sent there does not leave the organization.
const PRIVATE = [/^localhost$/, /\.localhost$/, /^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^\[?::1\]?$/, /^\[?f[cd][0-9a-f]{2}:/, /\.(local|lan|internal|intranet|home\.arpa)$/];

/** Where the questions go, in words anyone may see: { on, model, host, local }. */
export function aiPlace(settings) {
  const s = { ...DEFAULT_AI, ...settings };
  const def = PROVIDERS[s.provider];
  if (!def?.defaults) return { on: false };
  let host = '';
  try {
    host = new URL(s.baseUrl || def.defaults.baseUrl).hostname.toLowerCase();
  } catch {
    /* an address that cannot be read: the call itself will say so */
  }
  return { on: true, model: s.model || def.defaults.model, host, local: PRIVATE.some((re) => re.test(host)) || (host !== '' && !/[.:]/.test(host)) };
}

/**
 * The AIs that are connected: none, one or two, as settings for one call each, with an id ('main' or 'second'). One on
 * the own network comes first: it answers unless the person asks for the other one. Nothing ever moves from one to
 * the other by itself, so a local AI that is down does not send its question outside.
 */
export function connectedAis(settings) {
  const { second, ...main } = { ...DEFAULT_AI, ...settings };
  if (!PROVIDERS[main.provider]?.defaults) return [];
  const { scope, agentsOff } = main;
  const all = [{ ...main, id: 'main' }, ...(PROVIDERS[second?.provider]?.defaults ? [{ ...DEFAULT_AI, ...second, scope, agentsOff, id: 'second' }] : [])];
  return all.sort((a, b) => Number(aiPlace(b).local) - Number(aiPlace(a).local));
}

/** The AI for a call: the one asked for, or the one that answers by default. */
export function chooseAi(settings, id = '') {
  const all = connectedAis(settings);
  const found = id ? all.find((x) => x.id === id) : all[0] ?? { ...DEFAULT_AI, ...settings };
  if (!found) throw userError(L('This AI is no longer connected. Choose again.'));
  return found;
}

const SYSTEM = `You are a risk management assistant inside CYPHER-Risk, an open-source risk management platform.
You help practitioners identify, describe, assess and treat risks using the methodology they selected.
Be specific, concrete and professional. Never invent facts about the organization beyond what is given.
When asked for JSON, reply with JSON only: no prose, no code fences.`;

function methodologyBrief(m) {
  const c = m.components;
  return {
    name: m.name,
    fields: c.fields.map((f) => ({ id: f.id, label: f.label, ...(f.options ? { options: f.options } : {}), ...(f.help ? { help: f.help } : {}) })),
    treatmentOptions: c.treatment.options.map((o) => ({ id: o.id, label: o.label })),
  };
}

// ---------- prompt builders: purpose -> { system, user, json } ----------
export const TASKS = {
  suggestRisks({ register, methodology, existingTitles = [], count = 5, focus = '' }) {
    return {
      json: true,
      user: `Suggest ${count} new risks for this risk register.

Register: ${register.name}
Description: ${register.description || '(none)'}
Scope: ${register.scope || '(none)'}
${focus ? `Focus on: ${focus}\n` : ''}Methodology: ${JSON.stringify(methodologyBrief(methodology))}
Risks already in the register (do not repeat): ${JSON.stringify(existingTitles)}

Reply with a JSON array. Each item: {"title": short risk title, "fields": {fieldId: value}} using only the field ids above.
For select fields use one of the listed options exactly.`,
    };
  },

  draftRisk({ register, methodology, risk }) {
    return {
      json: true,
      user: `Complete and improve the description of this risk, following the methodology's fields.

Register: ${register.name} — ${register.description || ''}
Methodology: ${JSON.stringify(methodologyBrief(methodology))}
Risk title: ${risk.title}
Current field values: ${JSON.stringify(risk.data ?? {})}

Reply with JSON: {"fields": {fieldId: value} for every field (keep good existing content, fill gaps),
"treatment": {"option": one treatment option id, "plan": concrete treatment actions as a short paragraph}}.`,
    };
  },

  executiveSummary({ register, methodology, stats, topRisks }) {
    return {
      json: false,
      user: `Write an executive summary (3 short paragraphs, plain text, no headings, no markdown) for a risk assessment report.

Register: ${register.name}
Scope: ${register.scope || register.description || '(not stated)'}
Methodology: ${methodology.name}
Statistics: ${JSON.stringify(stats)}
Top risks: ${JSON.stringify(topRisks)}

Cover: the overall risk posture, the most important risks and why, and recommended priorities. Be factual: use only the data given.`,
    };
  },

  translateRisk({ texts, language }) {
    return {
      json: true,
      user: `Translate these texts of a risk register into ${language}. Use the vocabulary of risk management professionals. Keep names, references, figures and line breaks.

${JSON.stringify(texts)}

Reply with a JSON object with the same keys and the translated values.`,
    };
  },

  testConnection() {
    return { json: false, user: 'Reply with exactly: CYPHER-Risk connection OK' };
  },
};

/**
 * The exact HTTP request that would be sent (API key masked for display). A task has `user`, one message, or
 * `messages` in the form of the provider; and, for an agent, its own `system` and `tools`.
 */
export function buildRequest(settings, task, { mask = false, noTools = false } = {}) {
  const s = { ...DEFAULT_AI, ...settings };
  const def = PROVIDERS[s.provider];
  if (!def || s.provider === 'none') throw userError(L('AI is disabled. Configure a provider in Settings → AI.'));
  const baseUrl = (s.baseUrl || def.defaults.baseUrl).replace(/\/+$/, '');
  const model = s.model || def.defaults.model;
  const key = mask && s.apiKey ? '••••••••' : s.apiKey;
  const system = task.system ?? SYSTEM;
  const messages = task.messages ?? [{ role: 'user', content: task.user }];

  if (s.provider === 'anthropic') {
    const headers = { 'content-type': 'application/json', 'anthropic-version': '2023-06-01' };
    if (key) headers['x-api-key'] = key;
    const body = { model, max_tokens: 16000, system, messages };
    if (task.tools) {
      body.tools = task.tools.map((x) => ({ name: x.name, description: x.description, input_schema: x.parameters }));
      if (noTools) body.tool_choice = { type: 'none' };
    }
    // Server-side refusal fallback: if the model declines, the API retries on a fallback model in the same call.
    if (s.refusalFallback && baseUrl === PROVIDERS.anthropic.defaults.baseUrl) {
      headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
      body.fallbacks = 'default';
    }
    return { provider: s.provider, model, url: `${baseUrl}/v1/messages`, headers, body };
  }
  const headers = { 'content-type': 'application/json' };
  if (key) headers.authorization = `Bearer ${key}`;
  const body = { model, messages: [{ role: 'system', content: system }, ...messages] };
  if (task.tools) {
    body.tools = task.tools.map((x) => ({ type: 'function', function: { name: x.name, description: x.description, parameters: x.parameters } }));
    if (noTools) body.tool_choice = 'none';
  }
  return { provider: s.provider, model, url: `${baseUrl}/chat/completions`, headers, body };
}

function extractText(provider, data) {
  if (provider === 'anthropic') {
    if (data.stop_reason === 'refusal') {
      throw userError(data.stop_details?.explanation ? L('The model declined this request: {reason}', { reason: data.stop_details.explanation }) : L('The model declined this request.'));
    }
    return (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  }
  return data.choices?.[0]?.message?.content ?? '';
}

export function parseJsonReply(text) {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf(']'), cleaned.lastIndexOf('}'));
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw userError(L('The AI reply was not valid JSON. Try again or use a more capable model.'));
  }
}

const failure = (e) => (e.name === 'TimeoutError' ? L('The AI provider did not answer in time.') : e.name === 'AbortError' ? L('Stopped') : e.msg ?? e.message);

async function post(settings, req, signal = null) {
  const limit = AbortSignal.timeout((Number(settings.timeoutSec) || 180) * 1000);
  const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: signal ? AbortSignal.any([limit, signal]) : limit });
  const raw = await res.text();
  if (!res.ok) throw Object.assign(userError(L('AI provider returned HTTP {status}: {text}', { status: res.status, text: raw.slice(0, 500) })), { status: res.status, reply: raw });
  return JSON.parse(raw);
}

export async function runTask(store, settings, purpose, task, userId = null) {
  const req = buildRequest(settings, task);
  const shown = buildRequest(settings, task, { mask: true });
  const started = Date.now();
  let text = '';
  try {
    text = extractText(req.provider, await post(settings, req));
    const result = task.json ? parseJsonReply(text) : text.trim();
    store.logAi({ userId, provider: req.provider, model: req.model, purpose, request: JSON.stringify(shown), response: text, ok: true, ms: Date.now() - started });
    return result;
  } catch (e) {
    const msg = failure(e);
    store.logAi({ userId, provider: req.provider, model: req.model, purpose, request: JSON.stringify(shown), response: text || String(msg), ok: false, ms: Date.now() - started });
    throw userError(msg);
  }
}

// ---------- agents: a model that may look things up before it answers ----------
const MAX_ROUNDS = 8;
const MAX_CALLS = 24;

const parseArgs = (v) => {
  if (v && typeof v === 'object') return v;
  try {
    return JSON.parse(v || '{}');
  } catch {
    return null;
  }
};

// When another model took over in the middle of an answer, what the first one thought or called before that point
// must not be sent back.
function echoed(content) {
  const at = content.findLastIndex((b) => b.type === 'fallback');
  return at < 0 ? content : content.filter((b, i) => i >= at || ['text', 'fallback'].includes(b.type));
}

/** One answer of the model: { text, calls: [{ id, name, args }], turn } where turn is added to the messages as it is. */
function readTurn(provider, data) {
  const text = extractText(provider, data).trim();
  if (provider === 'anthropic') {
    const content = echoed(data.content ?? []);
    // A call is only complete when the model stopped to make it.
    const calls = data.stop_reason === 'tool_use' ? content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, args: parseArgs(b.input) })) : [];
    return { text, calls, turn: { role: 'assistant', content }, cut: data.stop_reason === 'max_tokens' };
  }
  const choice = data.choices?.[0] ?? {};
  const m = choice.message ?? {};
  const cut = choice.finish_reason === 'length';
  const calls = cut ? [] : (m.tool_calls ?? []).map((c, i) => ({ id: c.id ?? `call_${i}`, name: c.function?.name, args: parseArgs(c.function?.arguments) }));
  return { text, calls, turn: m, cut };
}

const answers = (provider, results) =>
  provider === 'anthropic'
    ? [{ role: 'user', content: results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, ...(r.failed ? { is_error: true } : {}) })) }]
    : results.map((r) => ({ role: 'tool', tool_call_id: r.id, content: r.content }));

/**
 * Lets the model use `tools` until it answers.
 * @param o { purpose, system, messages: [{ role, content }], tools: [{ name, description, parameters, run(args) }], userId, signal }
 * @returns {{ text, cut, tools }} tools: false when this model cannot use any, and answered from what it was given.
 */
export async function runAgent(store, settings, { purpose, system, messages, tools, userId = null, signal = null }) {
  const started = Date.now();
  const task = { system, messages: [...messages], tools: tools.length ? tools : undefined };
  const byName = new Map(tools.map((x) => [x.name, x]));
  let used = 0;
  let last = '';
  const log = (ok, response) => {
    const shown = buildRequest(settings, task, { mask: true });
    store.logAi({ userId, provider: shown.provider, model: shown.model, purpose, request: JSON.stringify(shown), response, ok, ms: Date.now() - started });
  };
  buildRequest(settings, task); // refuses at once when AI is off
  try {
    for (let round = 1; ; round++) {
      const req = buildRequest(settings, task, { noTools: round >= MAX_ROUNDS || used >= MAX_CALLS });
      let data;
      try {
        data = await post(settings, req, signal);
      } catch (e) {
        // Small local models often cannot use tools: they still get what the page shows.
        if (!task.tools || round > 1 || ![400, 404, 422, 500, 501].includes(e.status) || !/tool|function/i.test(e.reply ?? '')) throw e;
        task.tools = undefined;
        data = await post(settings, buildRequest(settings, task), signal);
      }
      const turn = readTurn(req.provider, data);
      if (turn.text) last = turn.text;
      if (!turn.calls.length || round >= MAX_ROUNDS) {
        if (!last) throw userError(L('The AI gave no answer. Try again or use a more capable model.'));
        log(true, last);
        return { text: last, cut: Boolean(turn.cut), tools: Boolean(task.tools) };
      }
      const results = [];
      for (const c of turn.calls) {
        used++;
        const tool = byName.get(c.name);
        try {
          if (!tool) throw new Error(`There is no tool named ${c.name}`);
          if (!c.args || typeof c.args !== 'object') throw new Error('The arguments are not valid JSON');
          if (used > MAX_CALLS) throw new Error('No more look-ups: answer with what you have');
          results.push({ id: c.id, content: JSON.stringify((await tool.run(c.args)) ?? { ok: true }).slice(0, 40_000) });
        } catch (e) {
          results.push({ id: c.id, content: String(e.message ?? e).slice(0, 500), failed: true });
        }
      }
      task.messages.push(turn.turn, ...answers(req.provider, results));
    }
  } catch (e) {
    const msg = failure(e);
    log(false, String(msg));
    throw userError(msg);
  }
}
