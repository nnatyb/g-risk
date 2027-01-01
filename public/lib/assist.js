// The assistant: a panel on the right that follows the open page. It shows what the built-in checks found, offers the
// agents that can work on this page, and answers questions. What an agent prepares appears as a list to tick; only
// what the person applies is saved, by the same requests as the forms.
import { api } from './api.js';
import { html, esc, raw, mount, $, $$, on, toast, modal } from './dom.js';
import { state, onLive, parseHash } from './shell.js';
import { t, hasUnsaved } from './i18n.js';
import { icon } from './icons.js';
import { sidePanel } from './panels.js';
import { agentById } from '/core/agents.js';

const host = $('#assist');
let panel = null;
let reload = () => {};
let info = null; // what the server says about the open page
let seq = 0;
let path = '';
let talk = []; // { role: 'user'|'assistant', text, label?, proposals?, note?, failed? }
let busy = null; // { steps: [], stopped } while an answer is on its way
let draft = '';
let allChecks = false;
let asking = null; // { id, text } while an agent waits for the text it starts from
let chosen = ''; // the AI the person chose when two are connected; empty for the one that answers by default
let interview = null; // { id, path, title } while an agent asks its questions: they stay about the page it began on

// An interview is kept until the browser tab closes, so that reloading the page does not lose the answers.
const KEPT = 'cypher-risk:interview';
function keep() {
  try {
    if (interview) sessionStorage.setItem(KEPT, JSON.stringify({ user: state.user.id, interview, talk: talk.slice(interview.from) }));
    else sessionStorage.removeItem(KEPT);
  } catch {
    // Storage is full or blocked: the interview goes on, and is only lost by a reload.
  }
}
function restore() {
  try {
    const was = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null');
    if (was?.user === state.user?.id && agentById(was.interview?.id) && Array.isArray(was.talk)) {
      interview = { ...was.interview, from: 0 };
      talk = was.talk;
    } else sessionStorage.removeItem(KEPT);
  } catch {
    sessionStorage.removeItem(KEPT);
  }
}

const LEVEL_ICON = { alert: '!', warn: '!', todo: '→', tip: 'i' };

export function startAssist(options) {
  reload = options.reload;
  if (panel) return drawButton();
  panel = sidePanel({
    grip: $('#assist-grip'), name: 'assist', side: 'right', min: 320, max: 640, size: 380, closed: true,
    label: () => t('Width of the assistant'),
    onChange: (open) => {
      host.inert = !open;
      drawButton(open);
      if (open && state.user && !info) pageChanged();
    },
  });
  onLive('assist', ({ text }) => {
    if (!busy || busy.steps.at(-1) === text) return;
    busy.steps.push(text);
    drawTalk();
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('#assist-btn')) toggle();
    const ask = e.target.closest('[data-start-agent]');
    if (ask && !host.contains(ask)) start(ask.dataset.startAgent, ask.dataset.input);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') {
      e.preventDefault();
      toggle();
    }
  });
  restore();
  listen();
  draw();
  drawButton();
}

function drawButton(open = panel?.open) {
  $('#assist-btn')?.setAttribute('aria-expanded', String(Boolean(open)));
}

function toggle(force) {
  panel.toggle(force);
  if (panel.open) ($('#as-q') ?? $('button', host))?.focus({ preventScroll: true });
  else $('#assist-btn')?.focus({ preventScroll: true });
}

export function assistLang() {
  if (!panel) return;
  panel.names();
  draw();
}

/** Called after each page: the checks and the agents follow it; the conversation goes on. */
export async function pageChanged() {
  if (!panel?.open) {
    info = null;
    return;
  }
  const mine = ++seq;
  const now = parseHash().path;
  if (now !== path) {
    allChecks = false;
    asking = null;
  }
  path = now;
  // A page that cannot be read here (not found, not shared) still leaves the conversation.
  const next = await api.get(`/api/assist?path=${encodeURIComponent(now)}`).catch(() => api.get('/api/assist').catch(() => null));
  if (mine !== seq) return;
  info = next;
  draw();
}

// ---------- drawing ----------
const aiNow = () => info.ai.choices.find((x) => x.id === chosen) ?? info.ai.choices[0];
const aiName = (x) => {
  const name = (y) => (y.local ? t('Local AI') : y.provider === 'anthropic' ? 'Claude' : y.host);
  return info.ai.choices.filter((y) => name(y) === name(x)).length > 1 ? x.model : name(x);
};

function placeText() {
  const ai = aiNow();
  if (ai.local) return t('Answered by {model} on {host}: it stays on your network.', { model: ai.model, host: ai.host });
  return t('This conversation and the page go to {host} ({model}), outside your network.', { model: ai.model, host: ai.host });
}

function draw() {
  host.setAttribute('aria-label', t('Assistant'));
  const q = $('#as-q');
  const focused = q && document.activeElement === q;
  if (q) draft = q.value;
  mount(host, html`
    <header class="as-head"><span class="as-mark">${icon('spark')}</span><b>${t('Assistant')}</b>
      <button type="button" class="icon-btn" data-new title="${t('New conversation')}" aria-label="${t('New conversation')}">${icon('restart')}</button>
      <button type="button" class="icon-btn" data-close title="${t('Close (Ctrl+J)')}" aria-label="${t('Close the assistant')}">${icon('close')}</button></header>
    <div class="as-body" id="as-body"><div id="as-page"></div><div id="as-talk" aria-live="polite"></div></div>
    <div id="as-foot" class="as-foot"></div>`);
  drawPage();
  drawTalk();
  drawFoot();
  if (focused) $('#as-q')?.focus({ preventScroll: true });
}

function drawPage() {
  const el = $('#as-page', host);
  if (!info) return mount(el, html`<p class="small muted">${t('Loading…')}</p>`);
  const agents = info.agents.map(agentById);
  const shown = allChecks ? info.checks : info.checks.slice(0, 4);
  const what = { home: t('Your work today'), register: t('Register'), risk: t('Risk'), supplier: t('Supplier'), other: t('This page') }[info.page.kind];
  mount(el, html`
    <div class="as-where"><span class="small muted">${what}</span>${info.page.title ? html`<b>${info.page.title}</b>` : ''}</div>
    ${agents.length ? html`<section class="as-sec"><h3>${t('Agents for this page')}</h3><div class="as-agents">${agents.map((a) => html`<button type="button" class="as-agent" data-agent="${a.id}" ${busy || !info.ai.on ? 'disabled' : ''}><span class="as-ico">${icon(a.icon)}</span><span><b>${t(a.name)}</b><span class="small">${t(a.about)}</span></span></button>`)}</div>${asking ? askView() : ''}</section>` : ''}
    ${info.page.kind === 'other' ? '' : html`<section class="as-sec"><h3>${t('Checks')} <span class="small muted">${t('built in, without AI')}</span></h3>
      ${shown.length
        ? html`<ul class="as-checks">${shown.map((c) => html`<li class="adv-${c.level}"><span class="adv-ico" aria-hidden="true">${LEVEL_ICON[c.level]}</span><div>${c.href ? html`<a href="${c.href}">${c.text}</a>` : c.text}${c.note ? html`<div class="small muted">${c.note}</div>` : ''}</div></li>`)}</ul>
          ${info.checks.length > 4 ? html`<button type="button" class="link small accent" data-more>${allChecks ? t('Show fewer') : t('Show all ({n})', { n: info.checks.length })}</button>` : ''}`
        : html`<p class="small muted">✓ ${t('Nothing to point out here.')}</p>`}</section>`}`);
}

// The text an agent starts from, such as what happened in an incident.
function askView() {
  const a = agentById(asking.id);
  return html`<form class="as-ask" id="as-ask"><label><b>${t(a.ask.label)}</b><span class="small muted">${t(a.ask.hint)}</span><textarea name="text" rows="6" maxlength="8000" required>${asking.text}</textarea></label>
    <div class="as-acts"><button class="btn btn-sm primary">${t('Start')}</button><button type="button" class="btn btn-sm" data-ask-cancel>${t('Cancel')}</button></div></form>`;
}

// Answers hold paragraphs, "-" lists and **bold**. Everything is escaped first.
function rich(text) {
  const inline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  let out = '';
  let open = '';
  const close = () => {
    if (open) out += `</${open}>`;
    open = '';
  };
  for (const line of String(text).split('\n')) {
    const item = /^\s*(?:([-*•])|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      const tag = item[1] ? 'ul' : 'ol';
      if (open !== tag) {
        close();
        out += `<${tag}>`;
        open = tag;
      }
      out += `<li>${inline(item[2])}</li>`;
    } else if (line.trim()) {
      close();
      out += `<p>${inline(line.replace(/^#+\s*/, ''))}</p>`;
    } else if (open === 'ul') close();
  }
  close();
  return raw(out);
}

const APPLY = { risks: () => t('Add the selected risks'), actions: () => t('Add the selected actions'), text: () => t('Use the selected texts'), summary: () => t('Use this summary'), scope: () => t('Use the selected texts'), ratings: () => t('Use these ratings'), weaknesses: () => t('Save the selected decisions'), findings: () => t('Add the selected findings') };

function proposalView(p, m, i) {
  if (p.done) return html`<div class="as-done">✓ ${p.done}${p.href ? html` <a href="${p.href}">${t('Open')}</a>` : ''}</div>`;
  const line = (x) => {
    if (p.kind === 'risks') return html`<b>${x.title}</b><span class="small">${x.why}</span>`;
    if (p.kind === 'actions') return html`<b>${x.action.title}</b><span class="small">${x.why}</span><span class="small muted">${[x.type, x.action.due ? t('Due {date}', { date: t.date(x.action.due) }) : ''].filter(Boolean).join(' · ')}</span>`;
    if (p.kind === 'findings') return html`<b>${x.text}</b><span class="small">${x.why}</span><span class="small muted">${t('Severity')}: ${x.severityLabel}</span>`;
    if (p.kind === 'ratings') return html`<b>${x.label}: ${x.before} → ${x.after}</b>${x.changes.map((c) => html`<span class="small">${c.label}: ${c.before} → <b>${c.after}</b></span>`)}<span class="small">${x.why}</span>`;
    if (p.kind === 'weaknesses') return html`<span><span class="tag ${x.action ? 'blue' : ''}">${x.action ? t('Treat') : t('Not applicable')}</span> <b>${x.id}</b></span><span class="small">${x.asset}${x.title ? ` · ${x.title}` : ''}</span><span class="small">${x.why}</span><span class="small muted">${[x.signs.join(', '), x.risks.map((r) => r.ref).join(', ')].join(' · ')}</span>`;
    return html`<b>${x.label}</b>${x.before ? html`<del class="small">${x.before}</del>` : ''}<ins class="small">${x.after}</ins>`;
  };
  return html`<div class="as-prop" data-m="${m}" data-p="${i}">${p.ref ? html`<div class="small muted">${t('For {ref}', { ref: p.title ? `${p.ref} ${p.title}` : p.ref })}</div>` : ''}
    ${p.items.map((x, k) => html`<label class="as-pick"><input type="checkbox" data-k="${k}" checked><span>${line(x)}</span></label>`)}
    <div class="as-acts"><button type="button" class="btn btn-sm primary" data-apply>${APPLY[p.kind]()}</button><button type="button" class="btn btn-sm" data-drop>${t('Dismiss')}</button></div></div>`;
}

function drawTalk() {
  const el = $('#as-talk', host);
  if (!el) return;
  mount(el, html`${talk.map((m, i) => m.role === 'user'
      ? html`<div class="as-msg me">${m.label ? html`${icon(m.icon)} ${m.label}` : m.text}</div>`
      : html`<div class="as-msg ${m.failed ? 'failed' : ''}">${m.text ? (m.failed ? m.text : rich(m.text)) : ''}${(m.proposals ?? []).filter((p) => !p.dropped).map((p) => proposalView(p, i, m.proposals.indexOf(p)))}${m.note ? html`<p class="small muted">${m.note}</p>` : ''}</div>`)}
    ${busy ? html`<div class="as-msg as-busy"><div class="as-steps">${busy.steps.slice(0, -1).map((s) => html`<div class="small muted">✓ ${s}</div>`)}<div><span class="spin"></span>${busy.steps.at(-1) ?? t('Thinking…')}</div></div><button type="button" class="btn btn-sm" data-stop>${t('Stop')}</button></div>` : ''}`);
  const body = $('#as-body', host);
  body.classList.toggle('talking', Boolean(talk.length || busy));
  if (talk.length || busy) {
    // The start of a new answer matters more than its end.
    const at = busy ? el.lastElementChild : el.children[talk.length - 1];
    if (at) body.scrollTop = Math.max(0, at.offsetTop - (busy ? body.clientHeight - at.offsetHeight - 12 : 60));
  }
}

const answersSoFar = () => talk.slice(interview.from).filter((m) => m.role === 'user' && !m.label).length;
const questionForm = (label, hint) => html`<form id="as-form"><textarea id="as-q" rows="2" maxlength="4000" aria-label="${label}" placeholder="${hint}">${draft}</textarea><button class="as-send" aria-label="${t('Send')}" title="${t('Send')}" ${busy ? 'disabled' : ''}>${icon('send')}</button></form>`;

function drawFoot() {
  const el = $('#as-foot', host);
  if (!info) return mount(el, '');
  if (!info.ai.on) {
    return mount(el, html`<div class="as-off"><b>${t('AI is not connected')}</b><p class="small">${t('The checks above work without it. To ask questions and start agents, connect an AI of your choice; it can run on your own computer.')}</p>
      ${state.me.isAdmin ? html`<a class="btn btn-sm primary" href="#/admin/ai">${t('Connect an AI')}</a>` : html`<p class="small muted">${t('Ask your administrator.')}</p>`}</div>`);
  }
  const which = info.ai.choices.length > 1
    ? html`<div class="as-which" role="group" aria-label="${t('Which AI answers')}"><span class="small muted">${t('Ask')}</span>${info.ai.choices.map((x) => html`<button type="button" data-ai="${x.id}" aria-pressed="${x === aiNow()}" ${busy ? 'disabled' : ''} title="${x.model} · ${x.host}">${aiName(x)}</button>`)}</div>`
    : '';
  if (interview) {
    return mount(el, html`${which}<div class="as-talks"><span class="small"><b>${t(agentById(interview.id).name)}</b> ${interview.title}</span>
        ${answersSoFar() ? html`<button type="button" class="link small accent" data-finish ${busy ? 'disabled' : ''}>${t('Prepare the result now')}</button>` : ''}<button type="button" class="link small" data-end>${t('End the interview')}</button></div>
      ${questionForm(t('Your answer'), t('Answer in your own words. “I don’t know” is fine.'))}
      <p class="as-place ${aiNow().local ? '' : 'out'}">${placeText()}</p>`);
  }
  const hint = { home: t('e.g. What should I do first this week?'), register: t('e.g. What does this register miss?'), risk: t('e.g. Explain this risk to a manager'), supplier: t('e.g. What should I ask this supplier?'), other: t('e.g. How do I share a register?') }[info.page.kind];
  mount(el, html`${which}${questionForm(t('Your question'), hint)}
    <p class="as-place ${aiNow().local ? '' : 'out'}">${placeText()} <button type="button" class="link accent" data-preview>${t('See what is sent')}</button></p>`);
}

// ---------- asking ----------
function listen() {
  on(host, 'click', '[data-close]', () => toggle(false));
  on(host, 'click', '[data-new]', () => {
    if (busy) stop();
    talk = [];
    interview = null;
    asking = null;
    chosen = '';
    keep();
    draft = '';
    if ($('#as-q')) $('#as-q').value = '';
    draw();
  });
  on(host, 'click', '[data-more]', () => {
    allChecks = !allChecks;
    drawPage();
  });
  on(host, 'click', '[data-agent]', (e, b) => start(b.dataset.agent));
  on(host, 'click', '[data-ask-cancel]', () => {
    asking = null;
    drawPage();
  });
  on(host, 'input', '#as-ask textarea', (e, el) => {
    asking.text = el.value;
  });
  on(host, 'submit', '#as-ask', (e) => {
    e.preventDefault();
    const { id } = asking;
    const text = asking.text.trim();
    if (!text || busy) return;
    asking = null;
    const a = agentById(id);
    send({ agent: id, input: text }, { role: 'user', text: `${t(a.name)}: ${text}` });
  });
  on(host, 'click', '[data-finish]', () => answer(t('Prepare the result now with what you know.')));
  on(host, 'click', '[data-end]', () => {
    if (busy) stop();
    interview = null;
    keep();
    draw();
  });
  on(host, 'click', '[data-ai]', (e, b) => {
    chosen = b.dataset.ai;
    draft = $('#as-q').value;
    drawFoot();
    $(`[data-ai="${chosen}"]`, host)?.focus({ preventScroll: true });
  });
  on(host, 'click', '[data-stop]', stop);
  on(host, 'click', '[data-preview]', preview);
  on(host, 'click', '[data-drop]', (e, b) => {
    const box = b.closest('[data-p]');
    talk[box.dataset.m].proposals[box.dataset.p].dropped = true;
    drawTalk();
  });
  on(host, 'click', '[data-apply]', (e, b) => apply(b));
  on(host, 'keydown', '#as-q', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      ask();
    }
  });
  on(host, 'submit', '#as-form', ask);
}

async function start(id, text = '') {
  const a = agentById(id);
  if (!a || busy) return;
  if (!panel.open) {
    panel.toggle(true);
    await pageChanged();
  }
  if (!info?.ai.on) return;
  if (!info.agents.includes(id)) return toast(t('This agent cannot be used on this page'), 'error');
  if (interview) return toast(t('Finish or end the interview first.'), 'error');
  if (a.ask) {
    asking = { id, text };
    drawPage();
    $('#as-body', host).scrollTop = 0;
    return $('#as-ask textarea', host).focus();
  }
  asking = null;
  interview = a.talks ? { id, path: parseHash().path, title: info.page.title, from: talk.length } : null;
  send({ agent: id }, { role: 'user', text: t(a.name), label: t(a.name), icon: a.icon });
}

function ask() {
  const text = $('#as-q').value.trim();
  if (!text || busy) return;
  $('#as-q').value = '';
  draft = '';
  answer(text);
}
const answer = (text) => !busy && send(interview ? { agent: interview.id } : {}, { role: 'user', text });

const spoken = () => talk.slice(interview?.from ?? 0).filter((m) => !m.failed && m.text && !(interview && m.label)).slice(interview ? -40 : -12).map(({ role, text }) => ({ role, text }));

async function send(what, message) {
  const mine = { steps: [], stopped: false };
  talk.push(message);
  busy = mine;
  keep();
  drawPage();
  drawFoot();
  drawTalk();
  let answer;
  const talks = interview;
  const by = info.ai.choices.length > 1 ? aiName(aiNow()) : '';
  try {
    const r = await api.post('/api/assist', { path: talks?.path ?? parseHash().path, ai: aiNow().id, ...what, messages: what.agent && !talks ? [] : spoken() });
    const notes = by ? [t('Answered by {name}.', { name: by })] : [];
    if (r.cut) notes.push(t('The answer was cut because it was too long.'));
    if (!r.tools && what.agent) notes.push(t('This model cannot look things up or prepare proposals. A larger one can.'));
    answer = { role: 'assistant', text: r.text, proposals: r.proposals, note: notes.join(' ') };
  } catch (e) {
    answer = { role: 'assistant', text: e.message, failed: true };
  }
  if (busy !== mine) return; // stopped, or a new conversation
  busy = null;
  talk.push(answer);
  // The result is there: what the person writes next is an ordinary question.
  if (talks && answer.proposals?.length) interview = null;
  keep();
  drawPage();
  drawFoot();
  drawTalk();
  if (interview) $('#as-q')?.focus({ preventScroll: true });
}

function stop() {
  api.post('/api/assist/stop').catch(() => {});
  busy = null;
  talk.push({ role: 'assistant', text: t('Stopped.'), failed: true });
  drawPage();
  drawFoot();
  drawTalk();
}

async function preview() {
  const q = $('#as-q').value.trim();
  try {
    const r = await api.post('/api/assist/preview', { path: parseHash().path, ai: aiNow().id, messages: [...spoken(), { role: 'user', text: q || t('(your question)') }] });
    await modal({ title: t('What is sent'), wide: true, body: html`<p>${t('This is the request for a question on this page. The assistant can then ask for more with the tools listed in it; names of people and comments are never included, unless someone wrote them in a text. Administrators find every request in the log.')}</p><div class="field-label">${r.url}</div><pre class="code small">${JSON.stringify(r.body, null, 2)}</pre>`, actions: [{ label: t('Close'), kind: 'primary', value: () => null }] });
  } catch (e) {
    toast(e.message, 'error');
  }
}

// ---------- applying a proposal ----------
async function apply(button) {
  const box = button.closest('[data-p]');
  const p = talk[box.dataset.m].proposals[box.dataset.p];
  const picked = $$('input[data-k]:checked', box).map((c) => p.items[Number(c.dataset.k)]);
  if (!picked.length) return toast(t('Select at least one.'), 'error');
  if (hasUnsaved()) return toast(t('Save or undo your changes on the page first.'), 'error');
  button.disabled = true;
  try {
    if (p.kind === 'risks') {
      let n = 0;
      // One by one: what was added is no longer offered if the next one fails.
      for (const x of picked) {
        await api.post(`/api/registers/${p.registerId}/risks`, { title: x.title, data: x.data, meta: x.meta, asset_ids: x.asset_ids, owner_id: state.user.id });
        p.items = p.items.filter((y) => y !== x);
        n++;
      }
      p.done = t.n(n, '{n} risk added', '{n} risks added');
      p.href = `#/registers/${p.registerId}?view=risks`;
    } else if (p.kind === 'findings') {
      let n = 0;
      for (const x of picked) {
        await api.post(`/api/suppliers/${p.supplierId}/findings`, { text: x.text, severity: x.severity, note: x.why });
        p.items = p.items.filter((y) => y !== x);
        n++;
      }
      p.done = t.n(n, '{n} finding added', '{n} findings added');
    } else if (p.kind === 'scope') {
      await api.put(`/api/registers/${p.registerId}`, Object.fromEntries(picked.map((x) => [x.field, x.after])));
      p.done = t('The texts are updated');
    } else if (p.kind === 'weaknesses') {
      await decide(picked);
      p.done = t.n(picked.length, '{n} decision saved', '{n} decisions saved');
    } else if (p.kind === 'summary') {
      await api.put(`/api/registers/${p.registerId}`, { summary: picked[0].after });
      p.done = t('The summary is in the report');
      p.href = `#/registers/${p.registerId}?view=report`;
    } else {
      const risk = await api.get(`/api/risks/${p.riskId}`);
      const body = { version: risk.version };
      if (p.kind === 'actions') {
        body.treatment = { ...risk.treatment, actions: [...(risk.treatment?.actions ?? []), ...picked.map((x) => x.action)] };
        p.done = t.n(picked.length, '{n} action added', '{n} actions added');
      } else if (p.kind === 'ratings') {
        const [x] = picked;
        const next = { ...risk[x.on] };
        for (const c of x.changes) next[c.factor] = c.area ? { ...next[c.factor], [c.area]: c.value } : c.value;
        body[x.on] = next;
        body.reason = x.why;
        p.done = t('The ratings are updated');
      } else {
        body.data = { ...risk.data };
        for (const x of picked) {
          if (x.field === 'title') body.title = x.after;
          else body.data[x.field] = x.after;
        }
        p.done = t('The texts are updated');
      }
      await api.put(`/api/risks/${p.riskId}`, body).catch((e) => {
        delete p.done;
        throw e;
      });
    }
    toast(p.done);
    drawTalk();
    reload();
  } catch (e) {
    toast(e.message, 'error');
    drawTalk();
  }
}

/** Notes each decision on the risks it concerns, then adds the actions. Doing it twice changes nothing more. */
async function decide(items) {
  const byRisk = new Map();
  for (const x of items) for (const r of x.risks) (byRisk.get(r.id) ?? byRisk.set(r.id, []).get(r.id)).push(x);
  for (const [id, list] of byRisk) {
    await api.put(`/api/risks/${id}/weaknesses`, { items: list.map((x) => ({ asset_id: x.asset_id, key: x.key, status: x.status, note: x.why })) });
    const risk = await api.get(`/api/risks/${id}`);
    const have = risk.treatment?.actions ?? [];
    const add = list.filter((x) => x.action && x.risks[0].id === id && !have.some((a) => a.title === x.action.title)).map((x) => x.action);
    if (add.length) await api.put(`/api/risks/${id}`, { version: risk.version, treatment: { ...risk.treatment, actions: [...have, ...add] } });
  }
}
