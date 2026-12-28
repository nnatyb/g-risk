// The questionnaire as a file for the supplier: a web page that works on its own, without a connection or an
// account, or an Excel workbook. The supplier sends back the answers file or the workbook, and it is read here.
// What comes back was written by someone outside: only known questions and answers are taken, as plain text.
import { ANSWERS, byTheme } from '../core/questionnaire.js';
import { LANGS, makeT } from '../core/i18n.js';
import { sameFormat } from '../core/legacy.js';
import { HttpError } from './http.js';
import { brandText } from './report.js';
import { readXlsx } from './xlsx.js';
import { workbook } from './xlsxwrite.js';
import { inkOn } from './zip.js';

const FORMAT = 'cypher-risk-answers';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
export const MAX_COMMENT = 4000;

/** Answers as they will be stored: { id: { a, c } } for the questions of this questionnaire only. */
export function cleanAnswers(questions, input) {
  const out = {};
  for (const q of questions) {
    const x = input && Object.hasOwn(input, q.id) ? input[q.id] : null;
    const a = Object.hasOwn(ANSWERS, String(x?.a)) ? String(x.a) : '';
    const c = clip(x?.c, MAX_COMMENT);
    if (a || c) out[q.id] = { a, c };
  }
  return out;
}
export const cleanRespondent = (r) => ({ name: clip(r?.name, 200), role: clip(r?.role, 200), email: clip(r?.email, 200), at: /^\d{4}-\d{2}-\d{2}/.test(r?.at ?? '') ? String(r.at).slice(0, 10) : '' });

/** What only we should know (tier, findings, notes, certificates) is not in the file. */
export function questionnaireHtml(a, supplier, branding) {
  const t = makeT(a.lang);
  const org = brandText(branding, 'orgName', t);
  const groups = byTheme(a.questions, t);
  const texts = {
    left: t('{n} of {m} answered', { n: '{n}', m: '{m}' }),
    missing: t('Questions without an answer: {n}. Click again to save the file anyway.', { n: '{n}' }),
    saved: t('File saved: {file}. Send it back by email to finish.', { file: '{file}' }),
    wrong: t('This is not an answers file for this questionnaire.'),
    loaded: t('Your saved answers are back.'),
  };
  const data = { format: FORMAT, assessment: a.id, file: `${t('answers')}-${supplier.name}`.normalize('NFKD').replace(/[^\w-]+/g, '-').slice(0, 80), given: { answers: a.answers ?? {}, respondent: a.respondent ?? {} }, texts };
  const options = Object.entries(ANSWERS).map(([id, x]) => [id, t(x.label)]);
  let n = 0;
  return `<!DOCTYPE html>
<html lang="${a.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; form-action 'none'">
<title>${esc(t('Supplier questionnaire'))} – ${esc(org)}</title>
<style>
:root{--p:${branding.primaryColor};--on:${inkOn(branding.primaryColor)};--ink:#1c2530;--mute:#5b6472;--line:#d8dde4}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 "Segoe UI","Helvetica Neue",Arial,sans-serif;color:var(--ink);background:#f4f6f8}
main{max-width:860px;margin:0 auto;padding:24px 16px 120px}
header{background:var(--p);color:var(--on);padding:28px 16px}header>div{max-width:828px;margin:0 auto}
header img{max-height:48px;max-width:220px;background:#fff;padding:6px;border-radius:6px;margin-bottom:12px}
h1{font-size:26px;line-height:1.25;margin:0 0 4px}h2{font-size:19px;margin:32px 0 10px}
.card{background:#fff;border:1px solid var(--line);border-radius:10px;padding:18px;margin:0 0 12px}
.card p{margin:0 0 10px}.mute{color:var(--mute)}
fieldset{border:1px solid var(--line);background:#fff;border-radius:10px;padding:16px 18px;margin:0 0 12px;min-width:0}
legend{float:left;width:100%;padding:0;font-weight:600;margin-bottom:10px}legend+*{clear:both}
.opts{display:flex;flex-wrap:wrap;gap:8px}.opts label{border:1px solid #8a94a3;border-radius:20px;padding:5px 14px 5px 10px;cursor:pointer;display:inline-flex;gap:7px;align-items:center}
.opts label:has(:checked){background:var(--p);border-color:var(--p);color:var(--on)}.opts label:focus-within,button:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #2f6fdb;outline-offset:2px}
textarea,input[type=text],input[type=email]{width:100%;font:inherit;padding:8px 10px;border:1px solid #8a94a3;border-radius:7px;background:#fff;color:inherit}
textarea{min-height:44px;margin-top:10px;resize:vertical}.who{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}.who label{font-size:14px;color:var(--mute)}
.bar{position:fixed;inset:auto 0 0;background:#fff;border-top:1px solid var(--line);padding:12px 16px}.bar>div{max-width:828px;margin:0 auto;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.bar p{margin:0;flex:1 1 220px}button{font:inherit;font-weight:600;border-radius:8px;padding:10px 18px;cursor:pointer;border:1px solid var(--p);background:var(--p);color:var(--on)}button.plain{background:#fff;color:var(--ink);border-color:#8a94a3}
</style>
</head>
<body>
<header><div>${branding.logo ? `<img src="${esc(branding.logo)}" alt="">` : ''}<h1>${esc(t('Supplier questionnaire'))}</h1><div>${esc(t('From {org} to {supplier}', { org, supplier: supplier.name }))}</div></div></header>
<main>
<div class="card">
${a.message ? `<p>${esc(a.message).replace(/\n/g, '<br>')}</p>` : ''}
<p>${esc(t('Answer for the service you provide to {org}. If something is only true in part, choose "Partly" and explain.', { org }))}</p>
<p>${esc(t('When you are done, save your answers: your browser puts a small file in your downloads. Send that file back to the person who sent you this page.'))}</p>
${a.due ? `<p><b>${esc(t('Please answer by {date}.', { date: t.date(a.due, { year: 'numeric', month: 'long', day: 'numeric' }) }))}</b></p>` : ''}
<p class="mute">${esc(t('This page works without an internet connection and sends nothing by itself. Nothing is kept when you close it: save your answers to continue later.'))}</p>
<button type="button" class="plain" id="load">${esc(t('Continue from a saved file'))}</button><input type="file" id="file" accept=".json,application/json" hidden>
</div>
<div class="card who"><label>${esc(t('Your name'))}<input type="text" id="r-name" autocomplete="name" maxlength="200"></label><label>${esc(t('Your role'))}<input type="text" id="r-role" maxlength="200"></label><label>${esc(t('Your email'))}<input type="email" id="r-email" autocomplete="email" maxlength="200"></label></div>
<form id="q">
${groups.map((g) => `<h2>${esc(g.label)}</h2>
${g.questions.map((q) => `<fieldset data-q="${esc(q.id)}"><legend>${++n}. ${esc(t(q.text))}</legend><div class="opts">${options.map(([id, label]) => `<label><input type="radio" name="${esc(q.id)}" value="${id}">${esc(label)}</label>`).join('')}</div><textarea aria-label="${esc(t('Comment on question {n}', { n }))}" placeholder="${esc(t('Comment, or the document that shows it (optional)'))}" maxlength="${MAX_COMMENT}"></textarea></fieldset>`).join('\n')}`).join('\n')}
</form>
</main>
<div class="bar"><div><p id="state" role="status"></p><button type="button" id="save">${esc(t('Save my answers'))}</button></div></div>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script>
(function () {
  var D = JSON.parse(document.getElementById('data').textContent), T = D.texts, el = function (id) { return document.getElementById(id); };
  var sets = [].slice.call(document.querySelectorAll('fieldset')), dirty = false, sure = false;
  function picked(f) { var r = f.querySelector('input:checked'); return r ? r.value : ''; }
  function say(text) { el('state').textContent = text; }
  function count() { return sets.filter(picked).length; }
  function show() { say(T.left.replace('{n}', count()).replace('{m}', sets.length)); }
  function fill(x) {
    sets.forEach(function (f) {
      var v = (x.answers || {})[f.dataset.q] || {};
      f.querySelectorAll('input').forEach(function (r) { r.checked = r.value === v.a; });
      f.querySelector('textarea').value = v.c || '';
    });
    ['name', 'role', 'email'].forEach(function (k) { el('r-' + k).value = (x.respondent || {})[k] || ''; });
    show();
  }
  document.addEventListener('input', function (e) { if (e.target.id !== 'file') { dirty = true; sure = false; show(); } });
  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  el('q').addEventListener('submit', function (e) { e.preventDefault(); });
  el('load').addEventListener('click', function () { el('file').click(); });
  el('file').addEventListener('change', function () {
    var file = this.files[0], input = this;
    if (!file) return;
    file.text().then(function (text) {
      var x = JSON.parse(text);
      if (x.format !== D.format || x.assessment !== D.assessment) throw new Error();
      fill(x); dirty = false; say(T.loaded);
    }).catch(function () { say(T.wrong); }).then(function () { input.value = ''; });
  });
  el('save').addEventListener('click', function () {
    var left = sets.length - count();
    if (left && !sure) { sure = true; say(T.missing.replace('{n}', left)); return; }
    var out = { format: D.format, version: 1, assessment: D.assessment, respondent: { name: el('r-name').value, role: el('r-role').value, email: el('r-email').value, at: new Date().toISOString() }, answers: {} };
    sets.forEach(function (f) { out.answers[f.dataset.q] = { a: picked(f), c: f.querySelector('textarea').value }; });
    var link = document.createElement('a'), name = D.file + '.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }));
    link.download = name; link.click(); dirty = false; say(T.saved.replace('{file}', name));
  });
  fill(D.given);
})();
</script>
</body>
</html>`;
}

const REFERENCE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
export function questionnaireXlsx(a, supplier, branding) {
  const t = makeT(a.lang);
  const org = brandText(branding, 'orgName', t);
  return workbook(
    [{
      name: t('Questions'),
      title: t('From {org} to {supplier}', { org, supplier: supplier.name }),
      note: `${a.due ? `${t('Please answer by {date}.', { date: t.date(a.due) })} ` : ''}${t('Choose an answer in the fourth column, then send the file back. Reference: {id}', { id: a.id })}`,
      columns: [{ label: t('Code'), width: 14 }, { label: t('Theme'), width: 22 }, { label: t('Question'), width: 70 }, { label: t('Answer'), width: 16, choices: Object.values(ANSWERS).map((x) => t(x.label)) }, { label: t('Comment'), width: 60 }],
      rows: byTheme(a.questions, t).flatMap((g) => g.questions.map((q) => [q.id, g.label, t(q.text), a.answers?.[q.id]?.a ? t(ANSWERS[a.answers[q.id].a].label) : '', a.answers?.[q.id]?.c ?? ''])),
    }],
    { primary: branding.primaryColor },
  );
}

const plain = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const LABELS = new Map(Object.keys(LANGS).flatMap((lang) => Object.entries(ANSWERS).flatMap(([id, x]) => [[plain(makeT(lang)(x.label)), id], [id, id]])));

/** The answers in a file that came back: { answers, respondent, total }. Refuses a file for another questionnaire. */
export function readAnswers(buf, a) {
  const other = () => new HttpError(400, 'These answers belong to another questionnaire. Open the one they were sent for.');
  let answers = {};
  let respondent = null;
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    let rows;
    try {
      rows = readXlsx(buf);
    } catch {
      throw new HttpError(400, 'This Excel file could not be read.');
    }
    const at = rows.findIndex((r) => a.questions.some((q) => q.id === String(r[0]).trim()));
    const id = rows.slice(0, at < 0 ? 5 : at).flat().map((c) => REFERENCE.exec(String(c))?.[0]).find(Boolean);
    if (id !== a.id) throw other();
    for (const r of rows.slice(Math.max(at, 0))) answers[String(r[0]).trim()] = { a: LABELS.get(plain(r[3])) ?? '', c: r[4] };
  } else {
    let x;
    try {
      x = JSON.parse(buf.toString('utf8').replace(/^\ufeff/, ''));
    } catch {
      throw new HttpError(400, 'Choose the answers file (.json) saved from the questionnaire page, or the completed Excel file. The page itself holds no answers.');
    }
    if (!sameFormat(x?.format, FORMAT)) throw new HttpError(400, 'This file does not come from a CYPHER-Risk questionnaire.');
    if (x.assessment !== a.id) throw other();
    answers = x.answers;
    respondent = cleanRespondent(x.respondent);
  }
  answers = cleanAnswers(a.questions, answers);
  const total = Object.values(answers).filter((x) => x.a).length;
  if (!total) throw new HttpError(400, 'There is no answer in this file.');
  return { answers, respondent, total };
}
