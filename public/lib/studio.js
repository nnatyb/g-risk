// The risk analysis studio: a full-screen pop-up in three steps.
//   1. Map    every possible asset, vulnerability, threat and consequence, linked together; people pick what
//             applies. The selection is shared live: colleagues see each other's choices, vote and add items.
//   2. Assess ratings proposed from the selection, with the reasons, adjusted by the person.
//   3. Treat  the treatment options side by side, control packages and what each control covers.
// The result is handed to the risk page (onApply), which writes it into the risk.
import { api } from './api.js';
import { html, mount, $, $$, on, chip, toast, modal } from './dom.js';
import { t } from './i18n.js';
import { state, onLive, avatar, userName } from './shell.js';
import { sevTag } from './weak-ui.js';
import { controlDetail } from './kb-ui.js';
import { assess, sortedLevels } from '/core/engine.js';
import { formatScore, scoreBreakdown } from '/core/stats.js';
import { actionFor, controlById, estimateResidual, strategyOfOption, CONTROL_TYPES, EFFORT } from '/core/kb/index.js';
import { N_ } from '/core/i18n.js';
import { buildGraph, connected, gaps, suggestRatings, rankControls, controlPackages, coverage, compareOptions, serves, sharedControls, selectedKeys, normalizeAnalysis, STAGES, STAGE_LABEL, STAGE_QUESTION, IMPACT_AREAS } from '/core/kb/analysis.js';

const TAGS = { linked: N_('Linked to this risk'), usual: N_('Usually affected'), exploited: N_('Exploited'), new: N_('New'), source: N_('From the scenario'), own: N_('Added by hand') };
const PACKAGES = { quick: [N_('Quick wins'), N_('Easy measures you can start now')], balanced: [N_('Balanced'), N_('Few controls that together cover the selection')], strong: [N_('Strong'), N_('Every item covered twice where possible')] };
const ADD_LABEL = { asset: N_('Add an asset…'), weakness: N_('Add a vulnerability…'), threat: N_('Add a threat…'), consequence: N_('Add a consequence…') };
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * @param o { reg, risk, users, editable, step: 'map'|'assess'|'treat', domains, onApply(graph, choices), onChange(analysis) }
 */
export async function openStudio(o) {
  const { reg, users, domains = [] } = o;
  const risk = o.risk;
  const method = reg.methodology;
  const ar = reg.assetRegister;
  const me = state.user;
  let analysis = normalizeAnalysis(risk.analysis);
  let canEdit = o.editable;
  let weak = null;
  try {
    const [a, w] = await Promise.all([api.get(`/api/risks/${risk.id}/analysis`), ar ? api.get(`/api/risks/${risk.id}/weaknesses`) : null]);
    analysis = a.analysis;
    canEdit = canEdit && a.canEdit;
    weak = w;
  } catch (e) {
    return toast(e.message, 'error');
  }

  let step = ['map', 'assess', 'treat'].includes(o.step) ? o.step : 'map';
  let show = 'all';
  let query = '';
  let focusKey = null;
  let graph;
  const shared = sharedControls(reg.risks, risk.id);
  const choices = { ratings: structuredClone(risk.inherent ?? {}), rated: new Set(Object.keys(risk.inherent ?? {})), option: risk.treatment?.option ?? '', controls: null, pack: '', owner_id: risk.treatment?.owner_id || risk.owner_id || '', due: risk.treatment?.due ?? '', residual: true };
  const linked = new Set(risk.asset_ids ?? []);
  const assets = (ar?.assets ?? []).map((a) => ({ ...a, linked: linked.has(a.id) }));
  const scaleSize = ar?.config?.scale?.length || 4;
  const build = () => (graph = buildGraph({ risk, t, assets, weak, analysis, domains }));
  build();
  const nodeOf = (k) => graph.nodes.find((n) => n.key === k);

  // ---------- frame ----------
  const root = document.createElement('div');
  root.className = 'studio';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('Risk analysis'));
  const before = document.activeElement;
  document.body.append(root);
  document.body.classList.add('no-scroll');
  mount(root, html`<header class="st-head">
      <div class="st-title"><span class="muted">${risk.ref}</span> <b>${risk.title}</b></div>
      <nav class="st-steps" aria-label="${t('Steps')}">${[['map', t('Map')], ['assess', t('Assess')], ['treat', t('Treat')]].map(([k, l], i) => html`<button type="button" data-step="${k}"><i>${i + 1}</i>${l}</button>`)}</nav>
      <div class="st-right"><span class="st-live small muted" aria-live="polite"></span><span class="st-people"></span>
        <button type="button" class="btn btn-sm" data-invite>${t('Ask colleagues…')}</button>
        <button type="button" class="icon-btn" data-close aria-label="${t('Close')}">✕</button></div>
    </header><div class="st-body"></div><footer class="st-foot"></footer>`);
  const body = $('.st-body', root);
  const foot = $('.st-foot', root);

  const offs = [];
  let resizer = null;
  function close() {
    offs.forEach((f) => f());
    resizer?.disconnect();
    document.removeEventListener('keydown', onKey, true);
    document.body.classList.remove('no-scroll');
    root.remove();
    before?.focus?.();
  }
  function onKey(e) {
    if (document.querySelector('.modal-back')) return; // a dialog opened above the studio handles its own keys
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      const f = $$('button, input, select, textarea, a[href], [tabindex="0"]', root).filter((x) => !x.disabled && x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) (f.at(-1).focus(), e.preventDefault());
      else if (!e.shiftKey && document.activeElement === f.at(-1)) (f[0].focus(), e.preventDefault());
    }
  }
  document.addEventListener('keydown', onKey, true);

  // ---------- shared changes ----------
  let queue = Promise.resolve();
  let pending = 0;
  function send(ops) {
    pending++;
    const run = queue.then(() => api.post(`/api/risks/${risk.id}/analysis`, { ops }));
    queue = run.then(
      (r) => {
        pending--;
        if (!pending) accept(r.analysis);
        return r;
      },
      async (e) => {
        pending--;
        toast(e.message, 'error');
        if (!pending) {
          try {
            accept((await api.get(`/api/risks/${risk.id}/analysis`)).analysis);
          } catch {
            /* offline: the next change will tell */
          }
        }
      },
    );
    return run.catch(() => null);
  }
  function accept(next) {
    if (JSON.stringify(next) === JSON.stringify(analysis)) return;
    analysis = next;
    o.onChange?.(analysis);
    build();
    if (step === 'map') drawMap();
    drawFoot();
  }
  let liveTimer;
  offs.push(
    onLive('analysis', (d) => {
      if (d.riskId !== risk.id || d.byId === me.id) return;
      if (!pending) accept(normalizeAnalysis(d.analysis));
      $('.st-live', root).textContent = t('{name} updated the map', { name: d.by });
      clearTimeout(liveTimer);
      liveTimer = setTimeout(() => ($('.st-live', root).textContent = ''), 5000);
    }),
    onLive('presence', (d) => {
      if (!location.hash.startsWith(d.path)) return;
      const others = d.people.filter((p) => p.id !== me.id);
      mount($('.st-people', root), others.length ? html`${others.slice(0, 5).map((p) => avatar(p.name, p.id, 'sm'))}` : '');
    }),
  );
  const toggle = (keys, value) => {
    const at = new Date().toISOString();
    for (const k of keys) {
      const cur = analysis.nodes[k];
      if (value) analysis.nodes[k] = { ...(cur ?? {}), on: true, by: me.id, at };
      else if (cur?.label || cur?.remark) analysis.nodes[k] = { ...cur, on: false };
      else delete analysis.nodes[k];
    }
    o.onChange?.(analysis);
    build();
    drawMap();
    drawFoot();
    send([{ op: 'set', keys, on: value }]);
  };

  // ---------- step 1: the map ----------
  const words = () => query.toLowerCase().split(/\s+/).filter(Boolean);
  function visible() {
    const q = words();
    return graph.nodes.filter((n) => {
      if (q.length && !q.every((w) => `${n.label} ${n.note}`.toLowerCase().includes(w))) return false;
      if (n.on || n.votes.length || n.own) return true;
      if (show === 'selected') return false;
      if (show === 'likely') return n.score >= 0.45;
      return true;
    });
  }
  function nodeHtml(n) {
    const sev = n.stage === 'weakness' ? sevTag(n.sev) : '';
    const tags = n.tags.filter((x) => x !== 'own' || !n.by);
    const decided = { fixed: t('Fixed'), dismissed: t('Not applicable') }[n.decided];
    return html`<div class="av-node st-${n.stage} ${n.on ? 'on' : ''} ${n.key === focusKey ? 'focus' : ''} ${decided ? 'is-out' : ''}" data-key="${n.key}">
      <button type="button" class="av-pick" aria-pressed="${n.on}" aria-disabled="${!canEdit}"><span class="av-box" aria-hidden="true">${n.on ? '✓' : ''}</span><span class="av-label">${n.label}</span></button>
      <div class="av-meta">${sev}${tags.map((x) => html`<span class="tag ${x === 'exploited' ? 'red' : x === 'new' ? 'amber' : ''}">${t(TAGS[x])}</span>`)}${decided ? html`<span class="tag">${decided}</span>` : ''}${n.remark ? html`<span class="tag" title="${n.remark}">✎ ${t('Note')}</span>` : ''}
        <span class="av-tools"><button type="button" class="av-vote ${n.votes.includes(me.id) ? 'mine' : ''}" data-vote aria-pressed="${n.votes.includes(me.id)}" title="${n.votes.length ? n.votes.map(userName).filter(Boolean).join(', ') : t('This applies to us')}" aria-label="${t('This applies to us')}">👍${n.votes.length ? ` ${n.votes.length}` : ''}</button><button type="button" data-info aria-label="${t('Details')}" title="${t('Details')}">ⓘ</button></span></div></div>`;
  }
  function drawStepMap() {
    mount(body, html`<div class="st-map">
      <div class="st-bar">
        <input type="search" class="st-q" placeholder="${t('Search the map…')}" value="${query}" aria-label="${t('Search the map…')}">
        <div class="seg" role="group" aria-label="${t('Show')}">${[['all', t('All possibilities')], ['likely', t('Most likely')], ['selected', t('Selected')]].map(([k, l]) => html`<button type="button" data-show="${k}" aria-pressed="${k === show}">${l}</button>`)}</div>
        ${canEdit ? html`<button type="button" class="btn btn-sm" data-suggest title="${t('Select the items that usually go with this risk, then correct the selection')}">${t('✦ Suggest a path')}</button>
          <button type="button" class="btn btn-sm" data-clear>${t('Clear')}</button>` : html`<span class="small muted">${t('You can vote 👍 and propose items; people who may edit the risk choose.')}</span>`}
        <span class="st-sum small muted"></span></div>
      <div class="av-scroll"><div class="av-map"><svg class="av-lines" aria-hidden="true"></svg><div class="av-cols"></div></div></div>
      <aside class="av-side" aria-live="polite"></aside></div>`);
    const scroll = $('.av-scroll', body);
    resizer?.disconnect();
    resizer = new ResizeObserver(() => drawLines());
    resizer.observe(scroll);
    drawMap();
  }
  let shownKeys = new Set();
  function drawMap() {
    const cols = $('.av-cols', body);
    if (!cols) return;
    const typing = document.activeElement?.closest?.('[data-add]');
    const keep = typing && { stage: typing.dataset.add, value: $('input', typing).value };
    const focusNode = document.activeElement?.closest?.('.av-node')?.dataset.key;
    const list = visible();
    shownKeys = new Set(list.map((n) => n.key));
    mount(cols, html`<div class="av-col av-root"><div class="av-center"><span class="muted small">${risk.ref}</span><b>${risk.title}</b></div></div>
      ${STAGES.map((s) => {
        const mine = list.filter((n) => n.stage === s);
        const total = graph.nodes.filter((n) => n.stage === s).length;
        return html`<section class="av-col st-${s}" aria-label="${t(STAGE_LABEL[s])}"><header><b>${t(STAGE_LABEL[s])}</b><span class="badge">${graph.nodes.filter((n) => n.stage === s && n.on).length}/${total}</span><div class="small muted">${t(STAGE_QUESTION[s])}</div></header>
          ${mine.map(nodeHtml)}${mine.length ? '' : html`<p class="small muted">${t('Nothing to show here with this filter.')}</p>`}
          <form class="av-add" data-add="${s}"><input type="text" maxlength="160" placeholder="${t(ADD_LABEL[s])}" aria-label="${t(ADD_LABEL[s])}"><button class="btn btn-sm" aria-label="${t('Add')}">+</button></form></section>`;
      })}`);
    if (keep) {
      const input = $(`[data-add="${keep.stage}"] input`, cols);
      input.value = keep.value;
      input.focus();
    } else if (focusNode) $$('.av-node', cols).find((x) => x.dataset.key === focusNode)?.querySelector('.av-pick')?.focus({ preventScroll: true });
    drawLines();
    drawSide();
    const g = gaps(graph);
    $('.st-sum', body).textContent = g.paths ? t.n(g.paths, '{n} complete path', '{n} complete paths') : t.n(selectedKeys(analysis).length, '{n} item selected', '{n} items selected');
  }
  let hover = null;
  function drawLines() {
    const svg = $('.av-lines', body);
    const map = $('.av-map', body);
    if (!svg || !map) return;
    const box = map.getBoundingClientRect();
    const at = new Map($$('.av-node', map).map((el) => [el.dataset.key, el.getBoundingClientRect()]));
    const center = $('.av-center', map).getBoundingClientRect();
    const onSet = new Set(graph.nodes.filter((n) => n.on).map((n) => n.key));
    const lit = hover ? connected(graph, hover) : null;
    const path = (a, b) => {
      const x1 = a.right - box.left;
      const y1 = a.top + a.height / 2 - box.top;
      const x2 = b.left - box.left;
      const y2 = b.top + b.height / 2 - box.top;
      const m = (x1 + x2) / 2;
      return `M${x1.toFixed(0)} ${y1.toFixed(0)}C${m.toFixed(0)} ${y1.toFixed(0)} ${m.toFixed(0)} ${y2.toFixed(0)} ${x2.toFixed(0)} ${y2.toFixed(0)}`;
    };
    const layers = { faint: '', on: '', lit: '' };
    for (const n of graph.nodes) if (n.stage === 'asset' && at.has(n.key) && (n.on || lit?.has(n.key))) layers[lit?.has(n.key) ? 'lit' : 'on'] += path(center, at.get(n.key));
    // Behind the selection, only the most likely links: all of them would be a blur. Hovering shows the rest.
    const strong = new Set(graph.nodes.filter((n) => n.score >= 0.5).map((n) => n.key));
    let faint = 0;
    for (const [a, b] of graph.edges) {
      if (!at.has(a) || !at.has(b)) continue;
      const isOn = onSet.has(a) && onSet.has(b);
      if (lit?.has(a) && lit.has(b)) layers.lit += path(at.get(a), at.get(b));
      else if (isOn) layers.on += path(at.get(a), at.get(b));
      else if (!lit && faint < 60 && strong.has(a) && strong.has(b)) (layers.faint += path(at.get(a), at.get(b))), faint++;
    }
    svg.setAttribute('width', map.scrollWidth);
    svg.setAttribute('height', map.scrollHeight);
    svg.innerHTML = ['faint', 'on', 'lit'].map((k) => `<path class="l-${k}" d="${layers[k]}"/>`).join('');
    map.classList.toggle('has-hover', Boolean(lit));
    for (const el of $$('.av-node', map)) el.classList.toggle('lit', Boolean(lit?.has(el.dataset.key)));
  }
  function drawSide() {
    const side = $('.av-side', body);
    if (!side) return;
    const n = focusKey ? nodeOf(focusKey) : null;
    if (!n) {
      const g = gaps(graph);
      const hints = [
        ...g.empty.map((s) => ({ asset: t('Select what is at stake: at least one asset.'), weakness: t('Select why it could happen: at least one vulnerability.'), threat: t('Select what could happen: at least one threat.'), consequence: t('Select what it would lead to: at least one consequence.') })[s]),
        ...(g.loose.length ? [t('Nothing selected leads to: {items}. Select its cause, or keep it if you are sure.', { items: g.loose.slice(0, 3).map((k) => nodeOf(k)?.label).join(', ') })] : []),
      ];
      const proposed = graph.nodes.filter((x) => !x.on && (x.votes.length || (x.own && x.by !== me.id)));
      mount(side, html`<h3>${t('Your selection')}</h3>
        ${STAGES.map((s) => {
          const list = graph.nodes.filter((x) => x.on && x.stage === s);
          return list.length ? html`<h4>${t(STAGE_LABEL[s])}</h4><ul class="plain small">${list.map((x) => html`<li><button type="button" class="link" data-focus="${x.key}">${x.label}</button></li>`)}</ul>` : '';
        })}
        ${hints.length ? html`<h4>${t('To complete')}</h4><ul class="plain small">${hints.map((h) => html`<li>○ ${h}</li>`)}</ul>` : html`<p class="note small">✓ ${t('The analysis is complete from assets to consequences. Go on to the assessment.')}</p>`}
        ${proposed.length ? html`<h4>${t('Proposed by colleagues')}</h4><ul class="plain small">${proposed.slice(0, 10).map((x) => html`<li><button type="button" class="link" data-focus="${x.key}">${x.label}</button> <span class="muted">${x.votes.length ? `👍 ${x.votes.length}` : userName(x.by)}</span></li>`)}</ul>` : ''}`);
      return;
    }
    const inRisks = reg.risks.filter((r) => r.id !== risk.id && r.status !== 'closed' && (selectedKeys(r.analysis).includes(n.key) || (n.key.startsWith('as:') && r.asset_ids?.includes(n.key.slice(3)))));
    const ctl = n.controls.filter((id) => controlById.has(id));
    mount(side, html`<div class="card-head"><h3>${n.label}</h3><button type="button" class="icon-btn" data-unfocus aria-label="${t('Back to the selection')}">✕</button></div>
      <div class="tags">${sevTag(n.stage === 'weakness' ? n.sev : '')}${n.area ? html`<span class="tag">${t(IMPACT_AREAS[n.area])}</span>` : ''}${n.severity && n.stage === 'consequence' ? html`<span class="tag">${t('Typical severity {n} of 5', { n: n.severity })}</span>` : ''}</div>
      ${n.note ? html`<p class="small">${n.note}</p>` : ''}
      ${n.by && n.on ? html`<p class="small muted">${t('Selected by {name}', { name: userName(n.by) || t('a colleague') })}</p>` : ''}
      ${n.votes.length ? html`<p class="small">👍 ${n.votes.map(userName).filter(Boolean).join(', ')}</p>` : ''}
      <label class="field"><span>${t('Why it applies, evidence')}</span><textarea rows="3" data-remark="${n.key}" ${canEdit ? '' : 'disabled'} placeholder="${t('e.g. Last audit found two servers without updates')}">${n.remark}</textarea></label>
      ${ctl.length ? html`<h4>${t('Controls that treat it')}</h4><ul class="plain small">${ctl.map((id) => html`<li><button type="button" class="link" data-ctl="${id}">${t(controlById.get(id).name)}</button></li>`)}</ul>` : ''}
      ${inRisks.length ? html`<h4>${t('Also in')}</h4><ul class="plain small">${inRisks.slice(0, 8).map((r) => html`<li><a href="#/registers/${reg.id}/risks/${r.id}" target="_blank" rel="noopener">${r.ref}</a> ${r.title}</li>`)}</ul>` : ''}
      ${n.own && (canEdit || n.by === me.id) ? html`<button type="button" class="btn btn-sm danger" data-remove="${n.key}">${t('Remove this item')}</button>` : ''}`);
  }

  // ---------- step 2: assess ----------
  const factors = method.components.factors;
  function proposal() {
    return suggestRatings(graph, method, { t, criticalityScale: scaleSize });
  }
  function fillMissing() {
    for (const [k, v] of Object.entries(proposal().ratings)) if (!choices.rated.has(k)) choices.ratings[k] = structuredClone(v);
  }
  const result = (inputs) => (Object.keys(inputs ?? {}).length ? assess(method, inputs, { seed: risk.id }) : null);
  const resultHtml = (r) => (r?.complete ? html`${chip(r.band)} <b>${formatScore(method, r, t)}</b>${r.modifiers?.length ? html` <span class="small muted">${scoreBreakdown(method, r, t)}</span>` : ''}` : html`<span class="chip chip-empty">${t('Not assessed')}</span>`);
  function drawStepAssess() {
    fillMissing();
    const p = proposal();
    const pick = (name, f, value, sug, label = f.label) => html`<select name="${name}" aria-label="${label}" ${canEdit ? '' : 'disabled'}><option value="">—</option>${sortedLevels(f.scale).map((l) => html`<option value="${l.value}" ${Number(value) === l.value ? 'selected' : ''}>${l.value} · ${l.label}${f.effect === 'modifier' ? ` (×${t.num(l.multiplier)})` : ''}${Number(sug) === l.value ? ` ★` : ''}</option>`)}</select>`;
    mount(body, html`<div class="st-assess"><form class="card" id="st-rate">
        <div class="card-head"><h2>${t('Inherent risk')}</h2>${Object.keys(p.ratings).length && canEdit ? html`<button type="button" class="btn btn-sm" data-use>${t('Use the proposed ratings ★')}</button>` : ''}</div>
        <p class="small muted">${t('Proposed from what you selected on the map. The star marks the proposal; you decide.')}</p>
        ${factors.filter((f) => f.inScore !== false).map((f) => {
          const v = choices.ratings[f.id];
          const s = p.ratings[f.id];
          const help = f.help ? html`<div class="help">${f.help}</div>` : '';
          if (f.scale.type === 'range') return html`<div class="factor"><h4>${f.label}</h4>${help}<div class="grid3">${[['min', t('Minimum')], ['likely', t('Most likely')], ['max', t('Maximum')]].map(([k, l]) => html`<label class="field"><span class="small">${l}</span><input type="number" step="any" min="0" name="${f.id}.${k}" value="${v?.[k] ?? ''}" ${canEdit ? '' : 'disabled'}></label>`)}</div></div>`;
          if (f.dimensions?.length) return html`<div class="factor"><h4>${f.label}</h4>${help}${f.dimensions.map((d) => html`<div class="dim-row"><span class="small">${d.label}</span>${pick(`${f.id}.${d.id}`, f, v?.[d.id], s?.[d.id], `${f.label}: ${d.label}`)}</div>`)}</div>`;
          return html`<div class="factor"><h4>${f.label}</h4>${help}${pick(f.id, f, v, s)}</div>`;
        })}</form>
      <aside class="st-aside"><div class="card"><h3>${t('Result')}</h3><div class="small muted">${t('In the risk today')}</div><div>${resultHtml(result(risk.inherent))}</div><div class="small muted" style="margin-top:8px">${t('With these ratings')}</div><div data-now></div></div>
        <div class="card"><h3>${t('Why these ratings')}</h3>${p.likelihood || p.impact ? html`${p.reasons.likelihood.length ? html`<h4>${t('Likelihood')}</h4><ul class="plain small">${p.reasons.likelihood.map((x) => html`<li>• ${x}</li>`)}</ul>` : ''}${p.reasons.impact.length ? html`<h4>${t('Impact')}</h4><ul class="plain small">${p.reasons.impact.map((x) => html`<li>• ${x}</li>`)}</ul>` : ''}` : html`<p class="small muted">${t('Select vulnerabilities and consequences on the map to get a proposal.')}</p>`}</div></aside></div>`);
    drawNow();
  }
  function drawNow() {
    const el = $('[data-now]', body);
    if (el) mount(el, resultHtml(result(choices.ratings)));
  }
  function readRatings() {
    const out = {};
    for (const el of $('#st-rate', body).elements) {
      if (!el.name || el.value === '') continue;
      const [f, sub] = el.name.split('.');
      if (sub) (out[f] ??= {})[sub] = Number(el.value);
      else out[f] = Number(el.value);
    }
    choices.ratings = out;
    drawNow();
  }

  // ---------- step 3: treat ----------
  const rankedNow = () => rankControls(graph, { risk: { ...risk, treatment: { ...risk.treatment, option: choices.option } }, method, t, domains, shared });
  const packOf = (ranked, k) => controlPackages({ ...ranked, controls: ranked.controls.filter((x) => x.planned || serves(x.control, choices.option)) })[k];
  const isPassive = () => ['accept', 'pursue'].includes(strategyOfOption(choices.option));
  function drawStepTreat() {
    fillMissing();
    let ranked = rankedNow();
    const cmp = compareOptions({ method, ranked, inherent: choices.ratings, t, seed: risk.id });
    if (!choices.option) choices.option = cmp.options.find((x) => x.recommended)?.option.id ?? '';
    ranked = rankedNow();
    if (!choices.controls) {
      choices.pack = 'balanced';
      choices.controls = new Set(packOf(ranked, 'balanced'));
    }
    const passive = isPassive();
    const label = (k) => nodeOf(k)?.label ?? k;
    const rows = [...ranked.controls].filter((x) => x.score > 0.4 || choices.controls.has(x.control.id));
    const fits = rows.filter((x) => serves(x.control, choices.option) || choices.controls.has(x.control.id)).slice(0, 24);
    const others = rows.filter((x) => !fits.includes(x)).slice(0, 12);
    const row = (x) => html`<label class="st-ctl ${choices.controls.has(x.control.id) ? 'on' : ''}"><input type="checkbox" data-pickctl="${x.control.id}" ${choices.controls.has(x.control.id) ? 'checked' : ''} ${x.planned || !canEdit ? 'disabled' : ''}>
      <div><div><b>${t(x.control.name)}</b> <span class="tag">${t(CONTROL_TYPES[x.control.type] ?? x.control.type)}</span><span class="tag">${t(EFFORT[x.control.effort])}</span>${x.planned ? html`<span class="tag green">${t('Already in the plan')}</span>` : ''}</div>
        <div class="small muted">${t(x.control.description)}</div>
        ${x.covers.length ? html`<div class="small why">${t('Acts on: {items}', { items: x.covers.slice(0, 3).map(label).join(' · ') })}${x.covers.length > 3 ? ` ${t('and {n} more', { n: x.covers.length - 3 })}` : ''}</div>` : ''}
        ${x.reasons.length ? html`<div class="small muted">${x.reasons[0]}</div>` : ''}</div>
      <button type="button" class="link small" data-ctl="${x.control.id}">${t('Details')}</button></label>`;
    const at = $('.st-treat', body)?.scrollTop ?? 0;
    mount(body, html`<div class="st-treat"><div>
        <div class="card"><h2>${t('How to treat it')}</h2><div class="opt-cards" role="radiogroup" aria-label="${t('Treatment options')}">
          ${cmp.options.map((x) => html`<button type="button" class="opt-card ${x.option.id === choices.option ? 'on' : ''}" role="radio" aria-checked="${x.option.id === choices.option}" data-option="${x.option.id}" ${canEdit ? '' : 'disabled'}>
            <span class="opt-name">${x.option.label}${x.recommended ? html` <span class="tag green">${t('Best fit')}</span>` : ''}</span>
            <span class="small">${x.effect}</span>
            <span class="small muted">${x.residual ? html`${t('Estimated after treatment:')} ${chip(x.residual.band)}` : ''}${x.within === false ? html` <span class="opt-warn">${t('still above appetite')}</span>` : ''}</span>
            <span class="small muted">${[x.controls.length ? t.n(x.controls.length, '{n} matching control', '{n} matching controls') : '', x.effort ? t(EFFORT[x.effort]) : ''].filter(Boolean).join(' · ')}</span></button>`)}</div></div>
        ${passive
          ? html`<div class="card"><p>${t('No controls are added with this option. Record why in the notes of the plan, and set a review date.')}</p></div>`
          : html`<div class="card"><div class="card-head"><h2>${t('Controls')}</h2><div class="seg" role="group" aria-label="${t('Ready-made selections')}">${Object.entries(PACKAGES).map(([k, [l, h]]) => html`<button type="button" data-pack="${k}" title="${t(h)}" aria-pressed="${choices.pack === k}" ${canEdit ? '' : 'disabled'}>${t(l)}</button>`)}</div></div>
            <p class="small muted">${choices.pack ? t(PACKAGES[choices.pack][1]) : t('Your own selection')}</p>
            <div class="st-ctls">${fits.map(row)}</div>
            ${others.length ? html`<details><summary class="small">${t('Controls that serve another option ({n})', { n: others.length })}</summary><div class="st-ctls">${others.map(row)}</div></details>` : ''}</div>`}
      </div><aside class="st-aside" data-plan></aside></div>`);
    body.scrollTop = at;
    drawPlan(ranked);
  }
  function drawPlan(ranked = rankedNow()) {
    const host = $('[data-plan]', body);
    if (!host) return;
    const passive = isPassive();
    const picked = passive ? [] : [...choices.controls];
    const cov = coverage(ranked, picked);
    const pct = cov.total ? Math.round((100 * cov.covered) / cov.total) : 0;
    const vulns = passive ? [] : graph.nodes.filter((n) => n.on && n.key.startsWith('vu:'));
    const plan = [...(risk.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled' && !picked.includes(a.control)), ...picked.map((id) => actionFor(controlById.get(id), choices.option, t)), ...vulns.map(() => ({ status: 'planned', strategy: 'likelihood', type: 'corrective' }))];
    const avoid = strategyOfOption(choices.option) === 'avoid';
    const after = Object.keys(choices.ratings).length ? (avoid ? compareOptions({ method, ranked, inherent: choices.ratings, t, seed: risk.id }).options.find((x) => x.option.id === choices.option)?.residual : result(estimateResidual(method, choices.ratings, plan))) : null;
    mount(host, html`<div class="card"><h3>${t('Effect of the plan')}</h3>
        <div class="st-effect"><div><div class="small muted">${t('Inherent')}</div>${resultHtml(result(choices.ratings))}</div><span aria-hidden="true">→</span><div><div class="small muted">${t('Estimated after treatment')}</div>${resultHtml(after)}</div></div>
        <p class="help">${t('If the actions are in place and effective.')}</p>
        ${cov.total && !passive ? html`<div class="small" style="margin-top:12px">${t('{n} of {total} selected items covered', { n: cov.covered, total: cov.total })}</div><div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div style="width:${pct}%"></div></div>
          ${cov.missing.length ? html`<div class="small muted">${t('Not covered: {items}', { items: cov.missing.slice(0, 4).map((k) => nodeOf(k)?.label).join(', ') })}</div>` : ''}` : ''}</div>
      <div class="card"><h3>${t('Plan')}</h3>
        <p class="small">${t.n(picked.filter((id) => !ranked.controls.find((x) => x.control.id === id)?.planned).length + vulns.length, '{n} action to add', '{n} actions to add')}</p>
        <label class="field"><span>${t('Owner of the new actions')}</span><select data-owner ${canEdit ? '' : 'disabled'}><option value="">—</option>${users.map((u) => html`<option value="${u.id}" ${u.id === choices.owner_id ? 'selected' : ''}>${u.display_name}</option>`)}</select></label>
        <label class="field"><span>${t('Due date')}</span><input type="date" data-due value="${choices.due}" ${canEdit ? '' : 'disabled'}></label>
        <label class="check"><input type="checkbox" data-residual ${choices.residual ? 'checked' : ''} ${canEdit ? '' : 'disabled'}> ${t('Record the estimated residual risk')}</label></div>`);
  }

  // ---------- footer and steps ----------
  function drawFoot() {
    const n = selectedKeys(analysis).length;
    const next = { map: ['assess', t('Assess the risk →')], assess: ['treat', t('Plan the treatment →')] }[step];
    mount(foot, html`<span class="small muted">${step === 'map' ? t('The selection is saved as you go and shared with the register.') : t('Nothing changes in the risk until you include it.')}</span><span class="st-space"></span>
      ${step !== 'map' ? html`<button type="button" class="btn" data-go="${step === 'treat' ? 'assess' : 'map'}">${t('← Back')}</button>` : ''}
      ${canEdit && step !== 'treat' ? html`<button type="button" class="btn" data-include ${n ? '' : 'disabled'}>${t('Include in the risk')}</button>` : ''}
      ${next ? html`<button type="button" class="btn primary" data-go="${next[0]}">${next[1]}</button>` : canEdit ? html`<button type="button" class="btn primary" data-treat>${t('Include and send to treatment')}</button>` : ''}`);
  }
  function goStep(s) {
    step = s;
    hover = null;
    resizer?.disconnect();
    for (const b of $$('.st-steps button', root)) {
      b.classList.toggle('active', b.dataset.step === s);
      b.setAttribute('aria-current', b.dataset.step === s ? 'step' : 'false');
    }
    body.scrollTop = 0;
    ({ map: drawStepMap, assess: drawStepAssess, treat: drawStepTreat })[s]();
    drawFoot();
  }
  async function apply(treat) {
    await queue;
    if (step === 'assess') readRatings();
    const picked = { ratings: step === 'map' && !Object.keys(risk.inherent ?? {}).length ? proposal().ratings : choices.ratings, treat, option: choices.option, controls: treat ? [...choices.controls] : [], owner_id: choices.owner_id, due: choices.due, residual: choices.residual };
    if (step === 'map' && Object.keys(risk.inherent ?? {}).length) picked.ratings = {};
    const done = { graph, choices: picked, previous: analysis.lines ?? {} };
    close();
    o.onApply(done);
  }

  // ---------- events ----------
  on(root, 'click', '[data-close]', close);
  on(root, 'click', '[data-step]', (e, b) => goStep(b.dataset.step));
  on(root, 'click', '[data-go]', (e, b) => goStep(b.dataset.go));
  on(root, 'click', '[data-include]', () => apply(false));
  on(root, 'click', '[data-treat]', () => apply(true));
  on(root, 'click', '[data-invite]', invite);
  on(root, 'click', '[data-show]', (e, b) => {
    show = b.dataset.show;
    $$('[data-show]', body).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    drawMap();
  });
  on(root, 'click', '[data-suggest]', () => {
    const keys = graph.suggested.filter((k) => !nodeOf(k)?.on);
    if (!keys.length) return toast(t('The usual items are already selected.'), 'info');
    toggle(keys, true);
    toast(t.n(keys.length, '{n} usual item selected. Keep what applies to you and clear the rest.', '{n} usual items selected. Keep what applies to you and clear the rest.'), 'info');
  });
  on(root, 'click', '[data-clear]', () => {
    const keys = selectedKeys(analysis);
    if (keys.length) toggle(keys, false);
  });
  on(root, 'click', '.av-pick', (e, b) => {
    const key = b.closest('.av-node').dataset.key;
    focusKey = key;
    if (!canEdit) return drawMap();
    toggle([key], !nodeOf(key).on);
  });
  on(root, 'click', '[data-info]', (e, b) => {
    focusKey = b.closest('.av-node').dataset.key;
    drawMap();
  });
  on(root, 'click', '[data-vote]', (e, b) => {
    const key = b.closest('.av-node').dataset.key;
    const v = { ...(analysis.votes[key] ?? {}) };
    if (v[me.id]) delete v[me.id];
    else v[me.id] = 1;
    analysis.votes[key] = v;
    build();
    drawMap();
    send([{ op: 'vote', key }]);
  });
  on(root, 'click', '[data-focus]', (e, b) => {
    focusKey = b.dataset.focus;
    drawMap();
    $$('.av-node', body).find((x) => x.dataset.key === focusKey)?.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
  });
  on(root, 'click', '[data-unfocus]', () => {
    focusKey = null;
    drawMap();
  });
  on(root, 'click', '[data-remove]', (e, b) => {
    delete analysis.nodes[b.dataset.remove];
    focusKey = null;
    build();
    drawMap();
    send([{ op: 'remove', key: b.dataset.remove }]);
  });
  on(root, 'click', '[data-ctl]', (e, b) => {
    e.preventDefault();
    const c = controlById.get(b.dataset.ctl);
    modal({ title: t(c.name), wide: true, body: controlDetail(c), actions: [{ label: t('Close'), value: () => null }] });
  });
  on(root, 'click', '[data-use]', () => {
    choices.ratings = { ...choices.ratings, ...structuredClone(proposal().ratings) };
    Object.keys(choices.ratings).forEach((k) => choices.rated.add(k));
    drawStepAssess();
  });
  on(root, 'click', '[data-option]', (e, b) => {
    choices.option = b.dataset.option;
    if (choices.pack) choices.controls = new Set(packOf(rankedNow(), choices.pack));
    drawStepTreat();
    $(`[data-option="${choices.option}"]`, body)?.focus({ preventScroll: true });
  });
  on(root, 'click', '[data-pack]', (e, b) => {
    choices.pack = b.dataset.pack;
    choices.controls = new Set(packOf(rankedNow(), choices.pack));
    drawStepTreat();
    $(`[data-pack="${choices.pack}"]`, body)?.focus({ preventScroll: true });
  });
  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target.closest('[data-add]');
    if (!f) return;
    const label = $('input', f).value.trim();
    if (!label) return;
    $('input', f).value = '';
    const r = await send([{ op: 'own', stage: f.dataset.add, label }]);
    if (r && !canEdit) toast(t('Proposed. People who may edit the risk can select it.'), 'info');
  });
  root.addEventListener('input', (e) => {
    if (e.target.matches('.st-q')) {
      query = e.target.value;
      drawMap();
    }
  });
  root.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.remark) {
      const cur = analysis.nodes[el.dataset.remark] ?? { on: false };
      analysis.nodes[el.dataset.remark] = { ...cur, remark: el.value.trim() };
      send([{ op: 'remark', key: el.dataset.remark, text: el.value }]);
    } else if (el.closest('#st-rate')) {
      choices.rated.add(el.name.split('.')[0]);
      readRatings();
    } else if (el.dataset.pickctl) {
      choices.pack = '';
      el.checked ? choices.controls.add(el.dataset.pickctl) : choices.controls.delete(el.dataset.pickctl);
      el.closest('.st-ctl').classList.toggle('on', el.checked);
      $$('[data-pack]', body).forEach((x) => x.setAttribute('aria-pressed', 'false'));
      drawPlan();
    } else if ('owner' in el.dataset) choices.owner_id = el.value;
    else if ('due' in el.dataset) choices.due = el.value;
    else if ('residual' in el.dataset) choices.residual = el.checked;
  });
  const setHover = (k) => {
    if (k === hover) return;
    hover = k;
    drawLines();
  };
  root.addEventListener('mouseover', (e) => setHover(e.target.closest?.('.av-node')?.dataset.key ?? null));
  root.addEventListener('focusin', (e) => {
    if (e.target.matches('.av-pick:focus-visible')) setHover(e.target.closest('.av-node').dataset.key);
  });

  async function invite() {
    const people = (reg.members ?? []).filter((m) => m.principal_type === 'user' && m.principal_id !== me.id);
    if (!people.length) return toast(t('Share the register with colleagues first, in its People tab.'), 'info');
    const ids = await modal({
      title: t('Ask colleagues for their input'),
      body: html`<p class="small muted">${t('They receive a notification with a link to this map, can vote, and add what you missed. You see their changes live.')}</p>${people.map((m) => html`<label class="check"><input type="checkbox" value="${m.principal_id}"> ${m.name}</label>`)}`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Send'), kind: 'primary', value: (r) => $$('input:checked', r).map((x) => x.value) }],
    });
    if (!ids?.length) return;
    try {
      const r = await api.post(`/api/risks/${risk.id}/invite`, { user_ids: ids });
      toast(t.n(r.sent, '{n} person notified', '{n} people notified'));
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  goStep(step);
  $('.st-steps .active', root)?.focus();
  return { close };
}
