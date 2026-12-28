// Suppliers from the request to the decision: the request form, the questionnaire and its answers, the findings and
// what they change in the risks, the certificates, and the approval. Used by the page of a supplier (suppliers.js).
import { api } from '../lib/api.js';
import { html, mount, $, $$, on, toast, modal, confirmBox, formData, chip, fmtDate, download } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { state, setCrumbs, getDirectory, go, liveScoped } from '../lib/shell.js';
import { base64, size } from '../lib/evidence.js';
import { ACCESS, DATA, KINDS, REPLACE, nextReview } from '/core/suppliers.js';
import {
  ANSWERS, APPROVAL_STATES, ASSESSMENT_STATES, DECISIONS, FINDING_STATES, PROOFS, SETS, SEVERITIES,
  approvalOf, assessmentState, chooseQuestions, isOpenFinding, lastCompleted, scoreOf, setFor, verdict,
} from '/core/questionnaire.js';
import { LANGS } from '/core/i18n.js';

const badge = (x) => html`<span class="st-badge" style="--c:${x.color}">${t(x.label)}</span>`;
export const approvalBadge = (s) => badge(APPROVAL_STATES[s.approval]);
const percent = (v) => (v === null || v === undefined ? '—' : t.num(v, { style: 'percent', maximumFractionDigits: 0 }));
const options = (map, value, none = null) => html`${none === null ? '' : html`<option value="">${none}</option>`}${Object.entries(map).map(([k, l]) => html`<option value="${k}" ${k === String(value ?? '') ? 'selected' : ''}>${t(l.label ?? l)}</option>`)}`;
const people = async (id, name) => {
  const { users } = await getDirectory();
  return !id || users.some((u) => u.id === id) ? users : [...users, { id, display_name: name || '—' }];
};
const personPick = (users, id, name = 'owner_id') => html`<select name="${name}"><option value="">—</option>${users.map((u) => html`<option value="${u.id}" ${u.id === id ? 'selected' : ''}>${u.display_name}</option>`)}</select>`;
const valid = (form) => {
  for (const d of $$('details', form)) if (d.querySelector(':invalid')) d.open = true;
  return form.reportValidity();
};
const cancel = () => ({ label: t('Cancel'), value: () => null });
const inDays = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

// ---------- request ----------
export function requestSupplier(known = []) {
  const pick = (name, label, map) => html`<label class="field"><span>${label}</span><select name="${name}">${options(map, name === 'kind' ? 'ict' : '', name === 'kind' ? null : t('Not known yet'))}</select></label>`;
  return modal({
    title: t('Ask for a new supplier'),
    wide: true,
    body: html`<form id="rq"><p class="small muted">${t('A few answers are enough. A risk manager gets your request, checks the supplier and decides. You are told the result.')}</p>
      <label class="field"><span>${t('Name of the supplier')} <span class="req">*</span></span><input type="text" name="name" maxlength="200" required></label><p id="twin" class="note warn hidden" role="status"></p>
      <label class="field"><span>${t('What do you need it for?')} <span class="req">*</span></span><textarea name="why" rows="3" maxlength="4000" required></textarea></label>
      <div class="grid2">${pick('kind', t('Kind of service'), KINDS)}${pick('data', t('Which of our data would they hold or see?'), DATA)}${pick('access', t('What access would they need to our systems or premises?'), ACCESS)}${pick('replace', t('How hard would it be to replace them?'), REPLACE)}
        <label class="field"><span>${t('Needed by')}</span><input type="date" name="needed_by"></label><label class="field"><span>${t('Country of the head office')}</span><input type="text" name="country" maxlength="100"></label>
        <label class="field"><span>${t('Contact')}</span><input type="text" name="contact" maxlength="200"></label><label class="field"><span>${t('Contact email')}</span><input type="email" name="contact_email" maxlength="200"></label></div>
      <label class="check"><input type="checkbox" name="mine" checked> ${t('I will be the person in charge of this supplier')}</label></form>`,
    actions: [cancel(), { label: t('Send the request'), kind: 'primary', value: (root) => valid($('#rq', root)) && api.post('/api/supplier-requests', formData($('#rq', root))) }],
    onMount: (root) =>
      on(root, 'input', '[name=name]', (e, el) => {
        const same = known.find((x) => x.name.trim().toLowerCase() === el.value.trim().toLowerCase());
        $('#twin', root).classList.toggle('hidden', !same);
        if (same) $('#twin', root).textContent = t('{name} is already in the directory ({ref}).', { name: same.name, ref: same.ref });
      }),
  });
}

// ---------- cards on the page of a supplier ----------
/** From the request to the decision, with the next thing to do. */
export function processCard(s) {
  const { state: at, d } = approvalOf(s);
  const running = s.assessments.find((a) => a.status !== 'closed');
  const last = lastCompleted(s);
  const open = s.findings.filter(isOpenFinding);
  const asked = s.request && !s.request.closed;
  const decides = s.canDelete;
  const mine = asked && s.request.by_id === state.user.id;
  const score = (a) => (a.result.score === null ? '' : t('Score {score}', { score: percent(a.result.score) }));
  const step = (done, title, body, buttons = '') => html`<li class="${done}"><b>${title}</b><div class="small">${body}</div>${buttons ? html`<div class="row">${buttons}</div>` : ''}</li>`;
  const quiz = running
    ? step('now', t('Questionnaire'), html`${badge(ASSESSMENT_STATES[assessmentState(running)])} ${running.due && running.status === 'sent' ? html`<div class="muted">${t('Answers expected by {date}', { date: fmtDate(running.due) })}</div>` : running.status === 'answered' ? html`<div class="muted">${score(running)}</div>` : ''}`, html`<a class="btn btn-sm ${running.status === 'answered' ? 'primary' : ''}" href="#/supplier-assessments/${running.id}">${running.status === 'answered' && s.canEdit ? t('Review the answers') : t('Open')}</a>`)
    : last
      ? step('done', t('Questionnaire'), html`<a href="#/supplier-assessments/${last.id}">${score(last)}</a><div class="muted">${fmtDate(last.closed_at)}</div>`, s.canEdit ? html`<button class="btn btn-sm" id="new-quiz">${t('Assess again…')}</button>` : '')
      : step(s.tier > 2 ? '' : 'now', t('Questionnaire'), html`<span class="muted">${s.tier > 2 ? t('Not done; optional for this tier') : t('Not done yet')}</span>`, s.canEdit ? html`<button class="btn btn-sm" id="new-quiz">${t('Prepare it…')}</button>` : '');
  const late = open.filter((f) => f.due && f.due < inDays(0)).length;
  return html`<div class="card"><div class="card-head"><h2>${t('From request to approval')}</h2>${approvalBadge(s)}</div><ol class="steps3">
    ${step(s.request ? 'done' : '', t('Request'), s.request ? html`${t('{name}, {date}', { name: s.request.by, date: fmtDate(s.request.at) })}${s.request.needed_by && asked ? html`<div class="muted">${t('Needed by {date}', { date: fmtDate(s.request.needed_by) })}</div>` : ''}` : html`<span class="muted">${t('Added directly')}</span>`)}
    ${quiz}
    ${step(open.length ? 'now' : s.findings.length ? 'done' : '', t('Findings'), s.findings.length ? html`${open.length ? t.n(open.length, '{n} to fix', '{n} to fix') : t('All closed')}${late ? html` <span class="tag red">${t('{n} late', { n: late })}</span>` : ''}` : html`<span class="muted">${t('None')}</span>`)}
    ${step(asked ? 'now' : ['approved', 'conditional'].includes(at) ? 'done' : '', t('Decision'), d && !asked ? html`${t('{name}, {date}', { name: d.by, date: fmtDate(d.at) })}${d.until ? html`<div class="muted">${t('Valid until {date}', { date: fmtDate(d.until) })}</div>` : ''}` : asked ? html`<span class="muted">${mine && decides ? t('Someone else has to decide on your request') : t('A risk manager decides')}</span>` : html`<span class="muted">${t('None yet')}</span>`,
      html`${decides ? html`<button class="btn btn-sm ${asked && !mine ? 'primary' : ''}" id="decide">${t('Decide…')}</button>` : s.canEdit && !asked ? html`<button class="btn btn-sm" id="ask">${t('Ask for a decision…')}</button>` : ''}`)}
  </ol>${s.request?.why && asked ? html`<p class="note"><b>${t('Why it is needed')}</b><br><span style="white-space:pre-wrap">${s.request.why}</span></p>` : ''}
  ${s.twins?.length ? html`<p class="note warn">${t('Another supplier has the same name:')} ${s.twins.map((x) => html`<a href="#/suppliers/${x.id}">${x.ref} ${x.name}</a> `)}</p>` : ''}
  ${d && !asked ? html`<p class="small" style="white-space:pre-wrap">${d.reason}</p>` : ''}
  ${s.decisions.length > 1 ? html`<details><summary class="small">${t('Earlier decisions')}</summary><ul class="plain small">${s.decisions.slice(1).map((x) => html`<li>${fmtDate(x.at)} · ${t(DECISIONS[x.state].label)} · ${x.by}<div class="muted">${x.reason}</div></li>`)}</ul></details>` : ''}</div>`;
}

export const findingsCard = (s) => {
  const list = [...s.findings].sort((a, b) => Number(isOpenFinding(b)) - Number(isOpenFinding(a)) || Object.keys(SEVERITIES).indexOf(a.severity) - Object.keys(SEVERITIES).indexOf(b.severity));
  const row = (f) => html`<tr><td><b>${f.text}</b><div class="small muted">${[f.condition && t('Condition of the approval'), f.owner, f.risk_ids.length && t('in the risk plan')].filter(Boolean).join(' · ')}</div>${f.note ? html`<div class="small" style="white-space:pre-wrap">${f.note}</div>` : ''}${f.reason ? html`<div class="small">${t('Accepted because: {reason}', { reason: f.reason })}</div>` : ''}</td>
    <td>${isOpenFinding(f) ? badge(SEVERITIES[f.severity]) : ''}</td><td class="nowrap small">${isOpenFinding(f) && f.due ? html`<span class="${f.due < inDays(0) ? 'late' : ''}">${fmtDate(f.due)}</span>` : ''}</td><td>${badge(FINDING_STATES[f.status])}</td>
    <td class="right">${s.canEdit || f.owner_id === state.user.id ? html`<button class="btn btn-sm" data-finding="${f.id}">${t('Update')}</button>` : ''}</td></tr>`;
  const table = (x) => html`<div class="table-wrap"><table class="data"><thead><tr><th>${t('Finding')}</th><th>${t('Severity')}</th><th>${t('Due')}</th><th>${t('State')}</th><th></th></tr></thead><tbody>${x.map(row)}</tbody></table></div>`;
  const open = list.filter(isOpenFinding);
  const over = list.filter((f) => !isOpenFinding(f));
  return html`<div class="card" id="findings"><div class="card-head"><h2>${t('Findings')}</h2>${s.canEdit ? html`<button class="btn btn-sm" id="add-finding">${t('+ Add a finding')}</button>` : ''}</div>
    ${open.length ? table(open) : html`<p class="muted">${over.length ? t('Everything is closed.') : t('Nothing to fix so far. Weak answers in a questionnaire end up here.')}</p>`}
    ${over.length ? html`<details><summary class="small">${t.n(over.length, '{n} closed finding', '{n} closed findings')}</summary>${table(over)}</details>` : ''}
    <div id="effects"></div></div>`;
};

export const documentsCard = (s) => html`<div class="card"><h3>${t('Certificates and reports')}</h3>${s.documents.length ? html`<ul class="plain small docs">${s.documents.map((d) => html`<li><b>${d.file ? html`<a href="/api/suppliers/${s.id}/documents/${d.id}" download>${d.name}</a>` : d.name}</b><div class="muted">${[t(PROOFS[d.kind].label), d.file && size(d.size)].filter(Boolean).join(' · ')}</div>${d.until ? html`<div class="${d.until < inDays(0) ? 'late' : ''}">${d.until < inDays(0) ? t('Expired on {date}', { date: fmtDate(d.until) }) : t('Valid until {date}', { date: fmtDate(d.until) })}</div>` : ''}${d.note ? html`<div>${d.note}</div>` : ''}${s.canEdit ? html`<button class="link small" data-rm-doc="${d.id}">${t('Remove')}</button>` : ''}</li>`)}</ul>` : html`<p class="small muted">${t('A valid certificate answers part of the questionnaire, so the supplier has less to fill in.')}</p>`}
  ${s.canEdit ? html`<button class="btn btn-sm" id="add-doc">${t('+ Add a document')}</button>` : ''}</div>`;

async function drawEffects(host, s) {
  const el = $('#effects', host);
  if (!el || !s.findings.some(isOpenFinding) || !s.risks.length) return;
  const list = await api.get(`/api/suppliers/${s.id}/effects`);
  if (!el.isConnected || !list.length) return;
  mount(el, html`<h3 class="mt">${t('What this changes in your risks')}</h3><p class="small muted">${t('These risks count on a measure the supplier does not fully have. The level on the right is what is left without it.')}</p>
    <div class="table-wrap"><table class="data"><tbody>${list.map((x) => {
      const todo = x.findings.some((f) => !f.planned);
      return html`<tr><td><a href="#/registers/${x.risk.register_id}/risks/${x.risk.id}"><b>${x.risk.ref}</b> ${x.risk.title}</a><div class="small muted">${t('Counts on: {controls}', { controls: x.controls.join(', ') })}</div></td>
        <td class="nowrap">${chip(x.now)}${x.worse ? html` <span aria-label="${t('becomes')}">→</span> ${chip(x.then)}` : ''}</td><td class="right">${x.canEdit && (todo || x.worse) ? html`<button class="btn btn-sm" data-effect="${x.risk.id}">${t('Update the risk…')}</button>` : html`<span class="tag green">✓ ${t('Taken into account')}</span>`}</td></tr>`;
    })}</tbody></table></div>`);
  el.effects = list;
}

// ---------- dialogs ----------
async function newQuestionnaire(s) {
  const count = (form) => {
    const b = formData(form);
    const x = chooseQuestions(s, { set: b.set, certificates: b.certificates !== false, extra: b.extra.split('\n').filter((l) => l.trim()) });
    $('#n-q', form).textContent = `${t.n(x.questions.length, '{n} question', '{n} questions')}${x.covered.length ? ` · ${t('{n} answered by certificates', { n: x.covered.length })}` : ''}`;
  };
  return modal({
    title: t('Questionnaire for {name}', { name: s.name }),
    wide: true,
    body: html`<form id="qf"><p class="small muted">${t('The length follows the tier, and the questions follow the data and access of this supplier.')}</p>
      <div class="grid2"><label class="field"><span>${t('Questions')}</span><select name="set">${options(SETS, setFor(s.tier))}</select></label><label class="field"><span>${t('Language of the supplier')}</span><select name="lang">${Object.entries(LANGS).map(([k, l]) => html`<option value="${k}" ${k === t.lang ? 'selected' : ''}>${l.label}</option>`)}</select></label>
        <label class="field"><span>${t('Answers expected by')}</span><input type="date" name="due" value="${inDays(21)}"></label></div>
      ${s.documents.length ? html`<label class="check"><input type="checkbox" name="certificates" checked> ${t('Leave out what valid certificates already show')}</label>` : ''}
      <label class="field"><span>${t('Your own questions, one per line')}</span><textarea name="extra" rows="3"></textarea></label>
      <label class="field"><span>${t('Message to the supplier')}</span><textarea name="message" rows="3" maxlength="3000"></textarea></label><p><b id="n-q" role="status"></b></p></form>`,
    actions: [cancel(), { label: t('Prepare the questionnaire'), kind: 'primary', value: (root) => {
      const b = formData($('#qf', root));
      return api.post(`/api/suppliers/${s.id}/assessments`, { ...b, extra: b.extra.split('\n') });
    } }],
    onMount: (root) => {
      count($('#qf', root));
      for (const type of ['input', 'change']) $('#qf', root).addEventListener(type, () => count($('#qf', root)));
    },
  });
}

async function decide(s) {
  const last = lastCompleted(s);
  const open = s.findings.filter(isOpenFinding);
  const serious = open.filter((f) => f.severity === 'high').length;
  const facts = [
    last ? t('Questionnaire: {score}, completed on {date}', { score: percent(last.result.score), date: fmtDate(last.closed_at) }) : t('No completed questionnaire'),
    open.length ? t.n(open.length, '{n} open finding, {high} of high severity', '{n} open findings, {high} of high severity', { high: serious }) : t('No open finding'),
    ...s.gaps.filter((g) => ['exit', 'contract', 'clauses', 'document'].includes(g.id)).map((g) => g.text),
  ];
  return modal({
    title: t('Decision on {name}', { name: s.name }),
    wide: true,
    body: html`<form id="df"><div class="note"><b>${t('What is known')}</b><ul style="margin:4px 0 0">${facts.map((x) => html`<li>${x}</li>`)}</ul></div>
      <fieldset class="picks"><legend>${t('Decision')}</legend>${Object.entries(DECISIONS).map(([k, x]) => html`<label class="check"><input type="radio" name="state" value="${k}" required> ${t(x.label)}</label>`)}</fieldset>
      <div id="cond" class="hidden"><label class="field"><span>${t('Conditions, one per line')}</span><textarea id="c-text" rows="3"></textarea></label><label class="field"><span>${t('To be met by')}</span><input type="date" id="c-due" value="${inDays(90)}"></label><p class="small muted">${t('Each condition becomes a finding, followed until it is closed.')}</p></div>
      <label class="field"><span>${t('Reason')} <span class="req">*</span></span><textarea name="reason" rows="3" maxlength="4000" required></textarea></label>
      <label class="field" id="until"><span>${t('Valid until')}</span><input type="date" name="until" value="${nextReview(s.tier)}" min="${inDays(1)}" max="${inDays(1100)}"></label></form>`,
    actions: [cancel(), { label: t('Record the decision'), kind: 'primary', value: (root) => {
      const form = $('#df', root);
      if (!form.reportValidity()) return false;
      const b = { ...formData(form), state: $('[name=state]:checked', form).value };
      return api.post(`/api/suppliers/${s.id}/decision`, { ...b, conditions: $('#c-text', form).value.split('\n').map((text) => ({ text, due: $('#c-due', form).value })) });
    } }],
    onMount: (root) =>
      on(root, 'change', '[name=state]', (e, el) => {
        $('#cond', root).classList.toggle('hidden', el.value !== 'conditional');
        $('#until', root).classList.toggle('hidden', el.value === 'refused');
      }),
  });
}

async function editFinding(s, f) {
  const users = await people(f?.owner_id, f?.owner);
  const full = s.canEdit;
  const registers = f && full && isOpenFinding(f) ? (await api.get('/api/registers')).filter((r) => ['contributor', 'editor', 'owner'].includes(r.myRole)) : [];
  return modal({
    title: f ? t('Update the finding') : t('Add a finding'),
    wide: true,
    body: html`<form id="ff">${full ? html`<label class="field"><span>${t('What is to be fixed')} <span class="req">*</span></span><textarea name="text" rows="2" maxlength="500" required>${f?.text ?? ''}</textarea></label>` : html`<p><b>${f.text}</b></p>`}
      <div class="grid2"><label class="field"><span>${t('State')}</span><select name="status">${options(full ? FINDING_STATES : { open: FINDING_STATES.open, doing: FINDING_STATES.doing }, f?.status ?? 'open')}</select></label>
        ${full ? html`<label class="field"><span>${t('Severity')}</span><select name="severity">${options(SEVERITIES, f?.severity ?? 'medium')}</select></label><label class="field"><span>${t('Person in charge')}</span>${personPick(users, f ? f.owner_id : s.owner_id)}</label><label class="field"><span>${t('Due')}</span><input type="date" name="due" value="${f?.due ?? inDays(90)}"></label>` : ''}</div>
      ${full ? html`<label class="field ${f?.status === 'accepted' ? '' : 'hidden'}" id="why"><span>${t('Why is it accepted as it is?')}</span><textarea name="reason" rows="2" maxlength="2000">${f?.reason ?? ''}</textarea></label>` : ''}
      <label class="field"><span>${t('Notes')}</span><textarea name="note" rows="3" maxlength="4000">${f?.note ?? ''}</textarea></label>
      ${registers.length ? html`<details><summary>${t('Turn it into a risk')}</summary><p class="small muted">${t('The risk is tied to this supplier, with an action asking to fix the finding. You rate it afterwards.')}</p><div class="row"><select id="to-reg" aria-label="${t('Risk register')}">${registers.map((r) => html`<option value="${r.id}">${r.name}</option>`)}</select><button type="button" class="btn" id="make-risk">${t('Create the risk')}</button></div></details>` : ''}</form>`,
    actions: [...(f && full ? [{ label: t('Delete'), kind: 'danger', value: async () => ((await confirmBox(t('Delete this finding?'), { okLabel: t('Delete'), danger: true })) ? (await api.del(`/api/supplier-findings/${f.id}`), true) : false) }] : []), cancel(), { label: t('Save'), kind: 'primary', value: (root) => {
      const form = $('#ff', root);
      if (!form.reportValidity()) return false;
      return f ? api.put(`/api/supplier-findings/${f.id}`, formData(form)) : api.post(`/api/suppliers/${s.id}/findings`, formData(form));
    } }],
    onMount: (root, close) => {
      on(root, 'change', '[name=status]', (e, el) => $('#why', root)?.classList.toggle('hidden', el.value !== 'accepted'));
      on(root, 'click', '#make-risk', async (e, b) => {
        b.disabled = true;
        try {
          const r = await api.post(`/api/supplier-findings/${f.id}/risk`, { register_id: $('#to-reg', root).value });
          close(null);
          go(`#/registers/${r.register_id}/risks/${r.id}`);
        } catch (x) {
          b.disabled = false;
          toast(x.message, 'error');
        }
      });
    },
  });
}

const addDocument = (s) =>
  modal({
    title: t('Add a certificate or report'),
    body: html`<form id="doc"><label class="field"><span>${t('Kind')}</span><select name="kind">${options(PROOFS, 'iso27001')}</select></label><label class="field"><span>${t('Name')} <span class="req">*</span></span><input type="text" name="name" maxlength="200" required value="${t(PROOFS.iso27001.label)}"></label>
      <label class="field"><span>${t('Valid until')}</span><input type="date" name="until"></label><label class="field"><span>${t('File, up to 10 MB')}</span><input type="file" id="doc-file"></label><label class="field"><span>${t('Notes')}</span><input type="text" name="note" maxlength="2000" placeholder="${t('Scope of the certificate, reservations…')}"></label></form>`,
    actions: [cancel(), { label: t('Add'), kind: 'primary', value: async (root) => {
      const form = $('#doc', root);
      if (!form.reportValidity()) return false;
      const file = $('#doc-file', form).files[0];
      if (file?.size > 10 * 1024 * 1024) throw new Error(t('{name} is larger than 10 MB', { name: file.name }));
      return api.post(`/api/suppliers/${s.id}/documents`, { ...formData(form), ...(file ? { filename: file.name, content: await base64(file) } : {}) });
    } }],
    onMount: (root) =>
      on(root, 'change', '[name=kind]', (e, el) => {
        const name = $('[name=name]', root);
        if (Object.values(PROOFS).some((p) => t(p.label) === name.value)) name.value = t(PROOFS[el.value].label);
      }),
  });

const applyEffect = (s, x) => {
  const fix = x.findings.filter((f) => !f.planned);
  return modal({
    title: t('Update {ref}', { ref: x.risk.ref }),
    body: html`<form id="ef">${x.worse ? html`<label class="check"><input type="checkbox" name="level" checked> <span>${t('Set the residual level to what is left without this measure:')} ${chip(x.now)} → ${chip(x.then)}</span></label>` : ''}
      ${fix.length ? html`<label class="check"><input type="checkbox" name="actions" checked> <span>${t('Add to the treatment plan:')}</span></label><ul class="small">${fix.map((f) => html`<li>${t('{supplier} to fix: {finding}', { supplier: s.name, finding: f.text })}</li>`)}</ul>` : ''}
      <p class="small muted">${t('The new level is an estimate. Open the risk to adjust it.')}</p></form>`,
    actions: [cancel(), { label: t('Update the risk'), kind: 'primary', value: (root) => api.post(`/api/suppliers/${s.id}/effects/${x.risk.id}`, formData($('#ef', root))) }],
  });
};

/** Wires the cards above. `get()` is the supplier as shown, `reload()` shows it again. */
export function bindReview(host, get, reload) {
  const then = (fn) => async (e, b) => {
    try {
      const r = await fn(b);
      if (r) reload();
    } catch (x) {
      toast(x.message, 'error');
    }
  };
  on(host, 'click', '#new-quiz', then(async () => {
    const a = await newQuestionnaire(get());
    if (a) go(`#/supplier-assessments/${a.id}`);
  }));
  on(host, 'click', '#decide', then(() => decide(get())));
  on(host, 'click', '#ask', then(() => modal({
    title: t('Ask for a decision'),
    body: html`<form id="af"><label class="field"><span>${t('What should be decided, and why?')}</span><textarea name="why" rows="3" maxlength="4000"></textarea></label></form>`,
    actions: [cancel(), { label: t('Send the request'), kind: 'primary', value: (root) => api.post(`/api/suppliers/${get().id}/request`, formData($('#af', root))) }],
  })));
  on(host, 'click', '#add-finding', then(() => editFinding(get(), null)));
  on(host, 'click', '[data-finding]', then((b) => editFinding(get(), get().findings.find((f) => f.id === b.dataset.finding))));
  on(host, 'click', '[data-effect]', then((b) => applyEffect(get(), $('#effects', host).effects.find((x) => x.risk.id === b.dataset.effect))));
  on(host, 'click', '#add-doc', then(() => addDocument(get())));
  on(host, 'click', '[data-rm-doc]', then(async (b) => (await confirmBox(t('Remove this document? Its file cannot be recovered.'), { okLabel: t('Remove'), danger: true })) && api.del(`/api/suppliers/${get().id}/documents/${b.dataset.rmDoc}`)));
  return { drawn: () => drawEffects(host, get()).catch((e) => toast(e.message, 'error')) };
}

// ---------- the questionnaire ----------
export async function renderAssessment(view, [id]) {
  let a = await api.get(`/api/supplier-assessments/${id}`);
  let typing = false; // answers entered here, during a call or a meeting
  mount(view, html`<div id="quiz"></div>`);
  const host = $('#quiz');
  const edit = () => a.supplier.canEdit && a.status !== 'closed';

  const tag = (v) => (v ? badge(ANSWERS[v]) : html`<span class="chip chip-empty">${t('No answer')}</span>`);
  const summary = () => {
    const r = scoreOf(a);
    return html`<div class="card"><div class="card-head"><h2>${t('Result')}</h2>${badge(ASSESSMENT_STATES[assessmentState(a)])}</div><div class="big-score">${percent(r.score)}</div>
      <p class="small muted">${t('{answered} of {total} answered: {yes} yes, {partial} partly, {no} no, {na} not applicable.', r)} ${t('An empty answer counts as a no.')}</p>
      ${a.groups.map((g) => {
        const x = scoreOf({ ...a, questions: g.questions });
        return html`<div class="w-bar"><span class="small">${g.label}</span><span class="right small">${percent(x.score)}</span><span class="w-track"><span style="width:${Math.round((x.score ?? 0) * 100)}%"></span></span></div>`;
      })}</div>`;
  };
  const question = (q) => {
    const x = a.answers[q.id];
    const r = a.review[q.id];
    const v = verdict(a, q.id);
    if (typing) return html`<fieldset class="qa" data-q="${q.id}"><legend>${q.text}</legend><div class="opts">${Object.entries(ANSWERS).map(([k, l]) => html`<label class="check"><input type="radio" name="${q.id}" value="${k}" ${x?.a === k ? 'checked' : ''}> ${t(l.label)}</label>`)}</div><input type="text" data-c maxlength="4000" value="${x?.c ?? ''}" placeholder="${t('Comment')}" aria-label="${t('Comment')}"></fieldset>`;
    return html`<div class="qa ${v === 'no' || (!v && a.status !== 'sent') ? 'bad' : v === 'partial' ? 'half' : ''}" data-q="${q.id}"><div class="qa-q">${q.text}</div><div>${a.status === 'sent' ? '' : tag(x?.a)}${r?.a ? html` <span class="small">${t('Our view:')}</span> ${tag(r.a)}` : ''}</div>${x?.c ? html`<div class="qa-c">${x.c}</div>` : ''}
      ${edit() && a.status === 'answered' ? html`<details ${r ? 'open' : ''}><summary class="small">${t('Judge this answer')}</summary><div class="row"><select data-ra aria-label="${t('Our view:')}">${options(ANSWERS, r?.a, t('As answered'))}</select><input type="text" data-rn maxlength="2000" value="${r?.note ?? ''}" placeholder="${t('Why, or what you checked')}" aria-label="${t('Why, or what you checked')}"></div></details>` : r?.note ? html`<div class="small muted">${r.note}</div>` : ''}</div>`;
  };

  function draw() {
    setCrumbs([{ label: t('Suppliers'), href: '#/suppliers' }, { label: a.supplier.name, href: `#/suppliers/${a.supplier.id}` }, { label: t('Questionnaire') }]);
    mount(host, html`<div class="page-head"><div><h1>${t('Questionnaire for {name}', { name: a.supplier.name })}</h1><p>${[t(SETS[a.set].label), t.n(a.questions.length, '{n} question', '{n} questions'), a.by && t('prepared by {name}', { name: a.by }), a.due && a.status === 'sent' && t('Answers expected by {date}', { date: fmtDate(a.due) })].filter(Boolean).join(' · ')}</p></div>
        <div class="actions">${a.supplier.canEdit ? html`<button class="btn" id="rm">${t('Delete')}</button>` : ''}${edit() && a.status === 'answered' ? html`<button class="btn primary" id="finish">${t('Complete the review…')}</button>` : ''}${typing ? html`<button class="btn" id="untype">${t('Continue later')}</button><button class="btn primary" id="typed">${t('The answers are complete')}</button>` : ''}</div></div>
      ${edit() && a.status === 'sent' && !typing ? html`<div class="card"><h2>${t('Get the answers')}</h2><ol class="how">
          <li><b>${t('Save the questionnaire as a file.')}</b> ${t('It opens in any browser, without an account or a connection. Some mail systems block web pages: send the Excel file instead, or put the page in a ZIP file.')}<div class="row"><button class="btn primary" data-file="html">${t('Web page')}</button><button class="btn" data-file="xlsx">${t('Excel file')}</button><a class="btn" href="/api/supplier-assessments/${a.id}/file?view=1" target="_blank" rel="noopener">${t('Preview')}</a></div></li>
          <li><b>${t('Send it to the supplier.')}</b> ${a.supplier.name}</li>
          <li><b>${t('Load what they send back.')}</b> ${t('The answers file (.json) of the web page, or the completed Excel file.')}<div class="row"><label class="btn file-btn">${t('Load the answers…')}<input type="file" id="back" accept=".json,.xlsx"></label></div></li></ol>
          <p class="small muted">${t('Or go through the questions together:')} <button class="link accent" id="type">${t('enter the answers here')}</button></p></div>` : ''}
      <div class="split"><div>${a.groups.map((g) => html`<div class="card"><h2>${g.label}</h2>${g.questions.map(question)}</div>`)}
          ${a.covered.length ? html`<div class="card"><h2>${t('Answered by certificates')}</h2>${a.covered.map((q) => html`<div class="qa"><div class="qa-q">${q.text}</div><div class="small muted">✓ ${q.proof}</div></div>`)}</div>` : ''}</div>
        <aside class="sticky"><div id="sum">${a.status === 'sent' && !typing ? html`<div class="card"><h3>${t('State')}</h3>${badge(ASSESSMENT_STATES[assessmentState(a)])}</div>` : summary()}</div>
          ${a.respondent ? html`<div class="card"><h3>${t('Answered by')}</h3><p class="small">${[a.respondent.name, a.respondent.role, a.respondent.email].filter(Boolean).map((x) => html`<div>${x}</div>`)}<span class="muted">${fmtDate(a.respondent.at || a.answered_at)}</span></p></div>` : ''}
          ${edit() && a.status === 'answered' ? html`<div class="card"><h3>${t('A newer file?')}</h3><p class="small muted">${t('It replaces the answers. Your views stay on the answers that did not change.')}</p><label class="btn btn-sm file-btn">${t('Load the answers…')}<input type="file" id="back" accept=".json,.xlsx"></label></div>` : ''}
          ${a.status === 'closed' ? html`<div class="card"><h3>${t('Conclusion')}</h3><p class="small">${t('{name}, {date}', { name: a.closed_by, date: fmtDate(a.closed_at) })}</p>${a.note ? html`<p class="small" style="white-space:pre-wrap">${a.note}</p>` : ''}<a href="#/suppliers/${a.supplier.id}">${t('Back to {name}', { name: a.supplier.name })}</a></div>` : ''}</aside></div>`);
  }

  // Each change is saved at once, one after the other.
  let queue = Promise.resolve();
  const save = (body) =>
    (queue = queue.then(async () => {
      try {
        a = await api.put(`/api/supplier-assessments/${id}`, { ...body(), updated_at: a.updated_at });
        if ($('#sum', host)) mount($('#sum', host), summary());
        return true;
      } catch (e) {
        toast(e.message, 'error');
        return false;
      }
    }));
  const typed = () => ({ answers: Object.fromEntries($$('fieldset[data-q]', host).map((f) => [f.dataset.q, { a: $('input:checked', f)?.value ?? '', c: $('[data-c]', f).value }])) });
  on(host, 'change', 'fieldset[data-q] input', () => {
    const b = typed();
    save(() => b);
  });
  on(host, 'change', '[data-ra], [data-rn]', (e, el) => {
    const q = el.closest('[data-q]');
    const x = { a: $('[data-ra]', q).value, note: $('[data-rn]', q).value };
    save(() => ({ review: { ...a.review, [q.dataset.q]: x } }));
  });
  on(host, 'click', '#type', () => ((typing = true), draw()));
  on(host, 'click', '#untype', async () => {
    await queue;
    typing = false;
    draw();
  });
  on(host, 'click', '#typed', async () => {
    const b = typed();
    if (await save(() => ({ ...b, done: true }))) {
      typing = false;
      draw();
    }
  });
  on(host, 'click', '[data-file]', (e, b) => download(`/api/supplier-assessments/${id}/file?format=${b.dataset.file}`));
  on(host, 'change', '#back', async (e, input) => {
    const file = input.files[0];
    if (!file) return;
    try {
      await queue;
      const r = await api.post(`/api/supplier-assessments/${id}/answers`, { content: await base64(file) });
      a = r;
      toast(t('{n} answers read out of {m} questions', { n: r.read, m: r.questions.length }));
      draw();
    } catch (x) {
      toast(x.message, 'error');
      input.value = '';
    }
  });
  on(host, 'click', '#rm', async () => {
    if (!(await confirmBox(t('Delete this questionnaire and its answers? Findings stay.'), { okLabel: t('Delete'), danger: true }))) return;
    try {
      await api.del(`/api/supplier-assessments/${id}`);
      go(`#/suppliers/${a.supplier.id}`);
    } catch (e) {
      toast(e.message, 'error');
    }
  });
  on(host, 'click', '#finish', async () => {
    await queue;
    const s = await api.get(`/api/suppliers/${a.supplier.id}`);
    const users = await people(s.owner_id, s.owner);
    const known = new Set(s.findings.filter((f) => isOpenFinding(f) && f.question && !f.question.startsWith('own-')).map((f) => f.question));
    const list = a.proposed.filter((f) => !known.has(f.question));
    const r = await modal({
      title: t('Complete the review'),
      wide: true,
      body: html`<form id="cl"><p>${list.length ? t('These answers are weak. Keep the points the supplier has to fix.') : t('No new point to fix.')}${known.size ? html` <span class="muted">${t.n(known.size, '{n} point is already being followed.', '{n} points are already being followed.')}</span>` : ''}</p>
        ${list.map((f) => html`<div class="keep" data-question="${f.question}"><label class="check"><input type="checkbox" checked aria-label="${t('Keep')}"></label><input type="text" data-text value="${f.text}" maxlength="500" aria-label="${t('What is to be fixed')}"><select data-sev aria-label="${t('Severity')}">${options(SEVERITIES, f.severity)}</select><input type="date" data-due value="${f.due}" aria-label="${t('Due')}"></div>`)}
        ${list.length ? html`<label class="field"><span>${t('Person in charge')}</span>${personPick(users, s.owner_id)}</label>` : ''}
        <label class="field"><span>${t('Conclusion')}</span><textarea name="note" rows="3" maxlength="4000"></textarea></label></form>`,
      actions: [cancel(), { label: t('Complete'), kind: 'primary', value: (root) => {
        const b = formData($('#cl', root));
        return api.post(`/api/supplier-assessments/${id}/close`, { note: b.note, findings: $$('.keep', root).filter((x) => $('[type=checkbox]', x).checked).map((x) => ({ question: x.dataset.question, text: $('[data-text]', x).value, severity: $('[data-sev]', x).value, due: $('[data-due]', x).value, owner_id: b.owner_id })) });
      } }],
    });
    if (r) go(`#/suppliers/${a.supplier.id}`);
  });
  liveScoped('suppliers', async (d) => {
    if (d.supplierId !== a.supplier.id || d.byId === state.user.id || typing) return;
    try {
      a = await api.get(`/api/supplier-assessments/${id}`);
      if (host.isConnected) draw();
    } catch {
      go(`#/suppliers/${a.supplier.id}`);
    }
  });
  draw();
}
