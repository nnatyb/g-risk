// The rating workshop of a register: one risk at a time, secret votes, then the results and the discussion.
import { api } from '../lib/api.js';
import { html, mount, $, $$, on, chip, toast, confirmBox } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { state, can, liveScoped, avatar } from '../lib/shell.js';
import { N_ } from '/core/i18n.js';
import { assess } from '/core/engine.js';
import { formatScore, currentResult, resultOf } from '/core/stats.js';
import { currencyOf } from '/core/money.js';
import { summarizeVotes, toInputs, voteItems } from '/core/workshop.js';

const PART = { min: N_('Min'), likely: N_('Likely'), max: N_('Max') };

export async function renderWorkshop(outer, reg, role, { onSaved } = {}) {
  const host = document.createElement('div');
  outer.replaceChildren(host);
  const method = reg.methodology;
  const items = voteItems(method);
  const base = `/api/registers/${reg.id}/workshop`;
  const label = (i) => `${i.label}${i.sub ? ` · ${i.sub}` : i.levels ? '' : ` · ${t(PART[i.part])}`}`;
  const unit = (i) => (i.unit === 'currency' ? currencyOf(method) : '');
  let s = (await api.get(base)).session;
  let mine = { ...s?.mine };
  let kept = null; // the values the facilitator is about to keep
  let shownRisk = s?.risk_id;

  const lead = () => s?.facilitator.id === state.user.id;
  const act = async (fn) => {
    try {
      const out = await fn();
      if (out && 'session' in out) s = out.session;
      sync();
      draw();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  function sync() {
    if (s?.risk_id !== shownRisk || (!s?.shown && !Object.keys(s?.mine ?? {}).length && kept)) mine = {};
    shownRisk = s?.risk_id;
    if (!s?.shown) kept = null;
    else if (!kept) {
      const sum = summarizeVotes(items, s.votes.map((v) => v.values));
      kept = Object.fromEntries(items.map((i) => [i.key, sum.get(i.key).middle]).filter(([, v]) => v !== undefined));
    }
  }

  const nextRisk = () => {
    const open = reg.risks.filter((r) => r.status !== 'closed');
    const at = open.findIndex((r) => r.id === s.risk_id);
    return open[at + 1] ?? null;
  };
  const options = (selected) => reg.risks.filter((r) => r.status !== 'closed' || r.id === selected).map((r) => html`<option value="${r.id}" ${r.id === selected ? 'selected' : ''}>${r.ref} ${r.title}${currentResult(r) ? '' : ` — ${t('Not assessed')}`}</option>`);
  const choice = (i, value, name) =>
    i.levels
      ? html`<select name="${name}" data-key="${i.key}" aria-label="${label(i)}"><option value="">—</option>${i.levels.map((l) => html`<option value="${l.value}" ${l.value === value ? 'selected' : ''} title="${l.description}">${l.label}</option>`)}</select>`
      : html`<input type="number" min="0" step="any" name="${name}" data-key="${i.key}" value="${value ?? ''}" aria-label="${label(i)}">`;

  function startHtml() {
    const first = reg.risks.find((r) => r.status !== 'closed' && !resultOf(r, 'inherent')) ?? reg.risks.find((r) => r.status !== 'closed');
    return html`<div class="card"><h2>${t('Rating workshop')}</h2>
      <p>${t('Rate the risks together, in a room or remotely. You put a risk on everyone’s screen, each person votes without seeing the others, then you show the votes, talk about the gaps and keep a rating.')}</p>
      ${!can(role, 'editor') ? html`<p class="muted">${t('No workshop is running. An editor of this register can start one; it then appears here.')}</p>`
        : !first ? html`<p class="muted">${t('Add risks first.')}</p>`
          : html`<div class="inline" style="justify-content:flex-start;flex-wrap:wrap"><label class="field" style="margin:0;flex:1;max-width:480px"><span>${t('First risk')}</span><select id="w-first">${options(first.id)}</select></label><button class="btn primary" id="w-start" style="align-self:flex-end">${t('Start the workshop')}</button></div>`}</div>`;
  }

  function riskHtml(r) {
    const fields = method.components.fields.filter((f) => !f.same && r.data?.[f.id]);
    return html`<div class="card"><div class="card-head"><h2><span class="muted">${r.ref}</span> ${r.title}</h2><a class="small" href="#/registers/${reg.id}/risks/${r.id}" target="_blank" rel="noopener">${t('Open the risk')}</a></div>
      ${fields.length ? html`<dl class="w-facts">${fields.slice(0, 8).map((f) => html`<dt>${f.label}</dt><dd>${f.optionLabels?.[f.options?.indexOf(r.data[f.id])] ?? r.data[f.id]}</dd>`)}</dl>` : html`<p class="muted small">${t('This risk has no description yet.')}</p>`}</div>`;
  }

  function votesHtml() {
    const sum = summarizeVotes(items, s.votes.map((v) => v.values));
    const total = Math.max(1, s.votes.length);
    return html`<div class="card"><h2>${t('The votes')}</h2>${items.map((i) => {
      const x = sum.get(i.key);
      const who = (v) => s.votes.filter((p) => p.values[i.key] === v).map((p) => p.name).join(', ');
      return html`<div class="w-item"><div class="card-head" style="margin-bottom:4px"><b>${label(i)}</b>${x.apart ? html`<span class="tag amber">${t('Votes far apart: talk about it')}</span>` : x.n > 1 && x.low === x.high ? html`<span class="tag green">${t('Everyone agrees')}</span>` : ''}</div>
        ${!x.n ? html`<p class="muted small">${t('No vote')}</p>` : i.levels
          ? i.levels.filter((l) => x.counts.has(l.value)).map((l) => html`<div class="w-bar"><span class="small">${l.label}</span><span class="w-track"><span style="width:${(100 * x.counts.get(l.value)) / total}%"></span></span><b class="small">${x.counts.get(l.value)}</b><span class="small muted">${who(l.value)}</span></div>`)
          : html`<p class="small">${t('From {low} to {high}, middle {middle}', { low: t.num(x.low), high: t.num(x.high), middle: t.num(x.middle) })} ${unit(i)}</p>`}</div>`;
    })}</div>`;
  }

  function keepHtml(r) {
    const res = assess(method, toInputs(items, kept), { seed: r.id });
    return html`<div class="card"><h2>${t('Rating to keep')}</h2><p class="muted small">${t('Starts from the middle vote. Change it after the discussion.')}</p>
      ${items.map((i) => html`<label class="dim-row"><span class="small">${label(i)} ${unit(i)}</span>${choice(i, kept[i.key], 'keep')}</label>`)}
      <p id="w-res">${res?.complete ? html`${chip(res.band)} <b>${formatScore(method, res, t)}</b>` : html`<span class="muted small">${t('Not assessed')}</span>`}</p>
      ${(reg.config?.reasons ?? 'off') !== 'off' ? html`<label class="field"><span>${t('Reason')}</span><input type="text" id="w-why" maxlength="1000" value="${t('Decided in a workshop')}"></label>` : ''}
      <div class="actions"><button class="btn primary" id="w-keep">${nextRisk() ? t('Keep and go to the next risk') : t('Keep this rating')}</button><button class="btn" id="w-again">${t('Vote again')}</button></div></div>`;
  }

  function draw() {
    if (!s) return mount(host, startHtml());
    const r = reg.risks.find((x) => x.id === s.risk_id);
    if (!r) return mount(host, html`<div class="card"><p>${t('This risk no longer exists.')}</p>${lead() ? html`<select id="w-go">${options()}</select>` : ''}</div>`);
    const voter = can(role, 'contributor');
    const voted = s.people.filter((p) => p.voted).length;
    mount(host, html`
      <div class="note w-head"><span>${t('Workshop led by {name}', { name: s.facilitator.name })} · ${t('{voted} of {n} have voted', { voted, n: s.people.length })}</span>
        <span class="w-people">${s.people.map((p) => html`<span title="${p.name}${p.voted ? ` — ${t('has voted')}` : ''}" class="${p.voted ? 'done' : ''}">${avatar(p.name, p.id, 'sm')}</span>`)}</span><span style="flex:1"></span>
        ${lead() ? html`<select id="w-go" aria-label="${t('Go to another risk')}" style="max-width:260px">${options(r.id)}</select>` : ''}
        ${lead() || can(role, 'owner') ? html`<button class="btn btn-sm" id="w-end">${t('End the workshop')}</button>` : ''}</div>
      <div class="grid2" style="align-items:start"><div>${riskHtml(r)}${s.shown ? votesHtml() : ''}</div>
        <div>${s.shown
          ? lead() ? keepHtml(r) : html`<div class="card"><p class="muted">${t('The facilitator is choosing the rating to keep.')}</p></div>`
          : html`<div class="card"><h2>${t('Your vote')}</h2>${voter
            ? html`<p class="muted small">${t('Rate the risk as it stands today. Nobody sees your vote until the facilitator shows them all.')}</p>${items.map((i) => html`<label class="dim-row"><span class="small">${label(i)} ${unit(i)}</span>${choice(i, mine[i.key], 'vote')}</label>`)}
              <div class="actions"><button class="btn ${Object.keys(s.mine).length ? '' : 'primary'}" id="w-vote">${Object.keys(s.mine).length ? t('Change my vote') : t('Vote')}</button>${Object.keys(s.mine).length ? html`<span class="small txt-ok">✓ ${t('Your vote is in.')}</span>` : ''}</div>`
            : html`<p class="muted">${t('Readers can watch a workshop, not vote')}</p>`}</div>
            ${lead() ? html`<div class="card"><button class="btn primary" id="w-show" ${voted ? '' : 'disabled'}>${t('Show the votes')}</button></div>` : ''}`}</div></div>`);
  }

  const read = (name) => Object.fromEntries($$(`[name="${name}"]`, host).filter((el) => el.value !== '').map((el) => [el.dataset.key, Number(el.value)]));
  on(host, 'click', '#w-start', () => act(async () => {
    await api.post(base, { risk_id: $('#w-first', host).value });
    return api.post(`${base}/vote`, {});
  }));
  on(host, 'change', '[name=vote]', () => (mine = read('vote')));
  on(host, 'change', '[name=keep]', () => {
    kept = read('keep');
    const res = assess(method, toInputs(items, kept), { seed: s.risk_id });
    mount($('#w-res', host), res?.complete ? html`${chip(res.band)} <b>${formatScore(method, res, t)}</b>` : html`<span class="muted small">${t('Not assessed')}</span>`);
  });
  on(host, 'click', '#w-vote', () => {
    mine = read('vote');
    if (!Object.keys(mine).length) return toast(t('Choose at least one rating.'), 'error');
    act(() => api.post(`${base}/vote`, { risk_id: s.risk_id, values: mine }));
  });
  on(host, 'click', '#w-show', () => act(() => api.put(base, { shown: true })));
  on(host, 'click', '#w-again', () => {
    mine = {};
    act(() => api.put(base, { again: true }));
  });
  on(host, 'change', '#w-go', (e, el) => act(() => api.put(base, { risk_id: el.value })));
  on(host, 'click', '#w-end', async () => {
    if (await confirmBox(t('End the workshop for everyone? Votes that were not kept are lost.'), { okLabel: t('End the workshop') })) act(async () => (await api.del(base), { session: null }));
  });
  on(host, 'click', '#w-keep', () => act(async () => {
    const r = reg.risks.find((x) => x.id === s.risk_id);
    const fresh = await api.get(`/api/risks/${r.id}`);
    const saved = await api.put(`/api/risks/${r.id}`, { inherent: { ...fresh.inherent, ...toInputs(items, read('keep')) }, version: fresh.version, reason: $('#w-why', host)?.value ?? '' });
    reg.risks = reg.risks.map((x) => (x.id === saved.id ? { ...x, ...saved } : x));
    onSaved?.(saved);
    toast(t('Saved'));
    const next = nextRisk();
    return next ? api.put(base, { risk_id: next.id }) : { session: s };
  }));

  let joined = false;
  const join = async () => {
    if (!s || joined || !can(role, 'contributor') || s.people.some((p) => p.id === state.user.id)) return;
    joined = true;
    await act(() => api.post(`${base}/vote`, {}));
  };
  liveScoped('workshop', async (d) => {
    if (d.registerId !== reg.id || !host.isConnected) return;
    const typing = host.contains(document.activeElement) && ['vote', 'keep'].includes(document.activeElement?.name);
    if (!s?.shown && $('[name=vote]', host)) mine = read('vote');
    const before = s;
    s = (await api.get(base)).session;
    if (!s) joined = false;
    if (s && s.risk_id !== before?.risk_id) mine = {};
    sync();
    // Someone else voting must not move the list a person has open.
    if (typing && before && s && s.risk_id === before.risk_id && s.shown === before.shown) return;
    draw();
    join();
  });
  sync();
  draw();
  join();
}
