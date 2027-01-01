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

export const DEFAULT_AI = { provider: 'none', baseUrl: '', model: '', apiKey: '', timeoutSec: 180, refusalFallback: true };

export function publicAiSettings(s) {
  const { apiKey, ...rest } = { ...DEFAULT_AI, ...s };
  return { ...rest, hasApiKey: Boolean(apiKey) };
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

// Build the exact HTTP request that would be sent (API key masked for display).
export function buildRequest(settings, task, { mask = false } = {}) {
  const s = { ...DEFAULT_AI, ...settings };
  const def = PROVIDERS[s.provider];
  if (!def || s.provider === 'none') throw userError(L('AI is disabled. Configure a provider in Settings → AI.'));
  const baseUrl = (s.baseUrl || def.defaults.baseUrl).replace(/\/+$/, '');
  const model = s.model || def.defaults.model;
  const key = mask && s.apiKey ? '••••••••' : s.apiKey;

  if (s.provider === 'anthropic') {
    const headers = { 'content-type': 'application/json', 'anthropic-version': '2023-06-01' };
    if (key) headers['x-api-key'] = key;
    const body = { model, max_tokens: 16000, system: SYSTEM, messages: [{ role: 'user', content: task.user }] };
    // Server-side refusal fallback: if the model declines, the API retries on a fallback model in the same call.
    if (s.refusalFallback && baseUrl === PROVIDERS.anthropic.defaults.baseUrl) {
      headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
      body.fallbacks = 'default';
    }
    return { provider: s.provider, model, url: `${baseUrl}/v1/messages`, headers, body };
  }
  const headers = { 'content-type': 'application/json' };
  if (key) headers.authorization = `Bearer ${key}`;
  const body = {
    model,
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: task.user },
    ],
  };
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

export async function runTask(store, settings, purpose, task, userId = null) {
  const req = buildRequest(settings, task);
  const shown = buildRequest(settings, task, { mask: true });
  const started = Date.now();
  let text = '';
  try {
    const res = await fetch(req.url, {
      method: 'POST',
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout((Number(settings.timeoutSec) || 180) * 1000),
    });
    const raw = await res.text();
    if (!res.ok) throw userError(L('AI provider returned HTTP {status}: {text}', { status: res.status, text: raw.slice(0, 500) }));
    text = extractText(req.provider, JSON.parse(raw));
    const result = task.json ? parseJsonReply(text) : text.trim();
    store.logAi({ userId, provider: req.provider, model: req.model, purpose, request: JSON.stringify(shown), response: text, ok: true, ms: Date.now() - started });
    return result;
  } catch (e) {
    const msg = e.name === 'TimeoutError' ? L('The AI provider did not answer in time.') : e.msg ?? e.message;
    store.logAi({ userId, provider: req.provider, model: req.model, purpose, request: JSON.stringify(shown), response: text || String(msg), ok: false, ms: Date.now() - started });
    throw userError(msg);
  }
}
