// The risks as a table to type in, like a spreadsheet: the way an FMEA worksheet or a HAZOP record is usually filled.
// Each row is saved when you leave it. Cells copied from a spreadsheet can be pasted over several rows and columns.
import { api } from '../lib/api.js';
import { html, mount, $, $$, on, chip, toast } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { state, can } from '../lib/shell.js';
import { optionLabel } from '/core/methodology-i18n.js';
import { assess, sortedLevels } from '/core/engine.js';
import { formatScore, resultOf } from '/core/stats.js';
import { currencyOf } from '/core/money.js';
import { followLinks } from '/core/links.js';

const PARTS = ['min', 'likely', 'max'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** The columns of a method: how each cell is read from a risk, written to it and shown. */
function columnsOf(method, { statuses, after }) {
  const c = method.components;
  const cols = [{ key: 'title', label: t('Risk'), type: 'area', width: 220, get: (r) => r.title, set: (r, v) => (r.title = v) }];
  for (const f of c.fields) {
    if (f.same) continue;
    const base = { key: `data.${f.id}`, label: f.label, get: (r) => r.data[f.id] ?? '', set: (r, v) => (r.data[f.id] = v) };
    if (f.type === 'select') cols.push({ ...base, type: 'select', width: 130, options: (f.options ?? []).map((o) => [o, optionLabel(f, o)]) });
    else cols.push({ ...base, type: f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'area', width: f.type === 'textarea' ? 220 : 150 });
  }
  const ratings = (which) => {
    const put = (r, id, part, v) => {
      const all = (r[which] ??= {});
      if (part) {
        const x = { ...all[id] };
        if (v === '') delete x[part];
        else x[part] = Number(v);
        if (Object.keys(x).length) all[id] = x;
        else delete all[id];
      } else if (v === '') delete all[id];
      else all[id] = Number(v);
    };
    for (const f of c.factors) {
      const col = (part, sub, rest) => ({ key: `${which}.${f.id}${part ? `.${part}` : ''}`, label: `${f.label}${sub ? ` · ${sub}` : ''}`, get: (r) => (part ? r[which]?.[f.id]?.[part] : r[which]?.[f.id]) ?? '', set: (r, v) => put(r, f.id, part, v), ...rest });
      if (f.scale.type === 'range') for (const part of PARTS) cols.push(col(part, { min: t('Min'), likely: t('Likely'), max: t('Max') }[part], { type: 'number', width: 100, unit: f.scale.unit === 'currency' ? currencyOf(method) : '' }));
      else {
        const options = sortedLevels(f.scale).map((l) => [String(l.value), l.label]);
        if (f.dimensions?.length) for (const d of f.dimensions) cols.push(col(d.id, d.label, { type: 'select', width: 110, options }));
        else cols.push(col(null, '', { type: 'select', width: 110, options }));
      }
    }
    cols.push({ key: `${which}.result`, label: which === 'inherent' ? t('Inherent level') : t('Residual level'), type: 'result', which, width: 120 });
  };
  ratings('inherent');
  cols.push({ key: 'treatment', label: t('Treatment'), type: 'select', width: 150, options: c.treatment.options.map((o) => [o.id, o.label]), get: (r) => r.treatment?.option ?? '', set: (r, v) => (r.treatment = { ...r.treatment, option: v }) });
  if (after) ratings('residual');
  cols.push({ key: 'status', label: t('Status'), type: 'select', width: 120, required: true, options: statuses, get: (r) => r.status, set: (r, v) => (r.status = v || r.status) });
  cols.push({ key: 'review', label: t('Next review'), type: 'date', width: 130, get: (r) => r.review_date ?? '', set: (r, v) => (r.review_date = v) });
  return cols;
}

/** A pasted or typed text as the value of a column; undefined when it does not fit. */
function toValue(col, text) {
  const s = String(text ?? '').trim();
  if (!s || col.type === 'area') return s;
  if (col.type === 'select') return (col.options.find(([id]) => id === s) ?? col.options.find(([, l]) => plain(l) === plain(s)) ?? col.options.find(([id, l]) => plain(l).startsWith(`${plain(s)} `) || (/^\d+$/.test(s) && id === s)))?.[0];
  if (col.type === 'date') {
    if (/^\d{4}-\d\d-\d\d$/.test(s)) return s;
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : undefined;
  }
  const n = Number(s.replace(/[\s  ]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) ? String(n) : undefined;
}

/** Cells of a text copied from a spreadsheet: tabs between cells, quotes around cells with line breaks. */
export function parseCells(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  const s = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === '\t') rows.at(-1).push(cell), (cell = '');
    else if (ch === '\n') rows.at(-1).push(cell), (cell = ''), rows.push([]);
    else cell += ch;
  }
  rows.at(-1).push(cell);
  return rows;
}

/**
 * Draws the table in `host`. options: { reg, role, risks: the risks to show, statuses: [[id, label]],
 * onSaved(risk): after each saved row }. Returns { save(): saves what is pending, busy(): true while something is }.
 */
export function riskGrid(host, { reg, role, risks, statuses, onSaved }) {
  const method = reg.methodology;
  const mayEdit = (r) => !r.id || can(role, 'editor') || (can(role, 'contributor') && [r.owner_id, r.created_by, r.treatment?.owner_id].includes(state.user.id));
  const reasons = reg.config?.reasons ?? 'off';
  let after = false;
  let cols = [];
  const blank = () => ({ id: null, ref: '', title: '', data: {}, inherent: {}, residual: {}, treatment: {}, status: 'open', review_date: '', owner_id: state.user.id });
  const copy = (r) => ({ data: {}, inherent: {}, residual: {}, ...structuredClone(r) });
  const rows = risks.map((r) => ({ now: copy(r), saved: copy(r), state: '' }));
  if (can(role, 'contributor')) rows.push({ now: blank(), saved: blank(), state: '' });

  const dirty = (row) => !same(row.now, row.saved);
  const input = (row, i, col, j) => {
    const r = row.now;
    if (col.type === 'result') return html`<td class="g-res" data-res="${i}.${col.which}">${result(r, col.which)}</td>`;
    const v = String(col.get(r) ?? '');
    const at = html`data-i="${i}" data-j="${j}" aria-label="${col.label}" ${mayEdit(r) ? '' : 'disabled'}`;
    if (col.type === 'select') return html`<td><select ${at}>${col.required ? '' : html`<option value=""></option>`}${col.options.map(([id, l]) => html`<option value="${id}" ${id === v ? 'selected' : ''}>${l}</option>`)}</select></td>`;
    if (col.type === 'area') return html`<td><textarea rows="1" ${at}>${v}</textarea></td>`;
    return html`<td><input type="${col.type}" step="any" ${at} value="${v}"></td>`;
  };
  const result = (r, which) => {
    const res = Object.keys(r[which] ?? {}).length ? assess(method, r[which], { seed: r.id ?? 'new' }) : null;
    return res?.complete ? html`${chip(res.band)} <span class="small muted">${formatScore(method, res, t)}</span>` : html`<span class="muted small">—</span>`;
  };
  const rowHtml = (row, i) => html`<tr data-row="${i}"><th scope="row" class="g-ref">${row.now.id ? html`<a href="#/registers/${reg.id}/risks/${row.now.id}">${row.now.ref}</a>` : html`<span class="muted">${t('New')}</span>`}<span class="g-st"></span></th>${cols.map((c, j) => input(row, i, c, j))}</tr>`;

  function draw() {
    cols = columnsOf(method, { statuses, after });
    mount(host, html`
      <div class="toolbar"><span class="small muted" style="flex:1">${t('Type in the cells. A row is saved when you leave it. You can paste cells copied from a spreadsheet.')}</span>
        ${reasons !== 'off' ? html`<input type="text" id="g-why" maxlength="1000" style="max-width:300px" aria-label="${t('Reason for these changes')}" placeholder="${t('Reason for these changes')}${reasons === 'require' ? ' *' : ''}">` : ''}
        <label class="check" style="margin:0"><input type="checkbox" id="g-after" ${after ? 'checked' : ''}> ${t('Ratings after treatment')}</label></div>
      <div class="table-wrap grid-edit" tabindex="-1"><table><thead><tr><th class="g-ref">${t('Ref')}</th>${cols.map((c) => html`<th style="min-width:${c.width}px">${c.label}${c.unit ? html` <span class="muted">(${c.unit})</span>` : ''}</th>`)}</tr></thead>
        <tbody>${rows.map(rowHtml)}</tbody></table></div>`);
    $$('textarea', host).forEach(fit);
    rows.forEach((_, i) => mark(i));
  }
  const fit = (el) => {
    el.style.height = 'auto';
    el.style.height = `${Math.min(180, el.scrollHeight + 2)}px`;
  };
  function mark(i, message = '') {
    const el = $(`tr[data-row="${i}"] .g-st`, host);
    if (!el) return;
    const s = rows[i].state || (dirty(rows[i]) && (rows[i].now.id || rows[i].now.title) ? 'changed' : '');
    el.className = `g-st ${s}`;
    el.textContent = { saving: '…', saved: ' ✓', error: ' !', changed: ' •' }[s] ?? '';
    el.title = message || ({ saving: t('Saving…'), saved: t('Saved'), changed: t('Not saved yet') }[s] ?? '');
  }
  function change(i, j, value) {
    const row = rows[i];
    cols[j].set(row.now, value);
    row.state = '';
    for (const which of ['inherent', 'residual']) {
      const cell = $(`[data-res="${i}.${which}"]`, host);
      if (cell && cols[j].key.startsWith(which)) mount(cell, result(row.now, which));
    }
    mark(i);
  }
  const addBlank = () => {
    rows.push({ now: blank(), saved: blank(), state: '' });
    const body = $('tbody', host);
    body.insertAdjacentHTML('beforeend', String(rowHtml(rows.at(-1), rows.length - 1)));
  };

  async function saveRow(i) {
    const row = rows[i];
    if (!dirty(row) || row.state === 'saving' || !mayEdit(row.now)) return true;
    if (!row.now.title.trim()) {
      // A new row takes its title from the method's own words, such as the failure mode.
      const main = method.components.fields.find((f) => f.required && f.type !== 'select' && row.now.data[f.id] && /event|mode|deviation|threat|description|concern/.test(f.id)) ?? method.components.fields.find((f) => f.type !== 'select' && row.now.data[f.id]);
      if (main) {
        row.now.title = String(row.now.data[main.id]).split('\n')[0].slice(0, 300);
        const el = $(`tr[data-row="${i}"] [data-j="0"]`, host);
        if (el) el.value = row.now.title;
      } else if (!row.now.id) return true;
    }
    const why = $('#g-why', host)?.value.trim() ?? '';
    const sent = structuredClone(row.now);
    const { title, data, inherent, residual, treatment, status, review_date } = sent;
    row.state = 'saving';
    mark(i);
    try {
      const body = { title, data: followLinks(method, { ...data }), inherent, residual, treatment, status, review_date, ...(why ? { reason: why } : {}) };
      const saved = row.now.id ? await api.put(`/api/risks/${row.now.id}`, { ...body, version: row.now.version }) : await api.post(`/api/registers/${reg.id}/risks`, { ...body, owner_id: state.user.id, stage: method.components.process.phases[1]?.id ?? '' });
      const isNew = !row.now.id;
      // What was typed while the row was being saved stays, to be saved next.
      const typed = !same(row.now, sent);
      row.saved = copy(saved);
      row.now = typed ? { ...copy(saved), title: row.now.title, data: row.now.data, inherent: row.now.inherent, residual: row.now.residual, treatment: { ...saved.treatment, option: row.now.treatment.option }, status: row.now.status, review_date: row.now.review_date } : copy(saved);
      row.state = typed ? '' : 'saved';
      if (isNew) {
        const ref = $(`tr[data-row="${i}"] .g-ref`, host);
        if (ref) mount(ref, html`<a href="#/registers/${reg.id}/risks/${saved.id}">${saved.ref}</a><span class="g-st"></span>`);
        if (i === rows.length - 1) addBlank();
      }
      mark(i);
      onSaved?.(saved);
      return true;
    } catch (e) {
      row.state = 'error';
      mark(i, e.message);
      toast(`${row.now.ref ? `${row.now.ref}: ` : ''}${e.message}`, 'error');
      return false;
    }
  }
  async function saveAll() {
    let ok = true;
    for (let i = 0; i < rows.length; i++) if (dirty(rows[i]) && !(await saveRow(i))) ok = false;
    return ok;
  }

  async function paste(e) {
    const el = e.target.closest?.('[data-i]');
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!el || !/[\t\n]/.test(text.trim())) return;
    const cells = parseCells(text);
    // Several lines for one cell are a text, not a list of risks, unless the cell is a whole column of a table.
    if (cells.every((r) => r.length === 1) && el.tagName === 'TEXTAREA' && !text.includes('\t') && !window.confirm(t('Paste these {n} lines in {n} rows? Cancel puts them all in this cell.', { n: cells.length }))) return;
    e.preventDefault();
    const [i0, j0] = [Number(el.dataset.i), Number(el.dataset.j)];
    let refused = 0;
    cells.slice(0, 500).forEach((line, di) => {
      const i = i0 + di;
      if (i >= rows.length) {
        if (!can(role, 'contributor')) return;
        addBlank();
      }
      if (!mayEdit(rows[i].now)) return void refused++;
      line.forEach((cell, dj) => {
        const col = cols[j0 + dj];
        if (!col || col.type === 'result') return;
        const v = toValue(col, cell);
        if (v === undefined) return void refused++;
        change(i, j0 + dj, v);
        const target = $(`[data-i="${i}"][data-j="${j0 + dj}"]`, host);
        if (target) (target.value = v), target.tagName === 'TEXTAREA' && fit(target);
      });
    });
    if (rows.at(-1).now.title || dirty(rows.at(-1))) addBlank();
    if (refused) toast(t.n(refused, '{n} cell was left out: its text is not one of the choices, or you cannot change this risk.', '{n} cells were left out: their text is not one of the choices, or you cannot change these risks.'), 'error');
    await saveAll();
  }

  draw();
  on(host, 'change', '#g-after', async (e, el) => {
    const on = el.checked;
    await saveAll();
    after = on;
    draw();
  });
  const typed = (e, el) => {
    change(Number(el.dataset.i), Number(el.dataset.j), el.value);
    if (el.tagName === 'TEXTAREA') fit(el);
  };
  on(host, 'input', '[data-i]', typed);
  host.addEventListener('paste', paste);
  // Leaving a row saves it.
  host.addEventListener('focusout', (e) => {
    const i = e.target.dataset?.i;
    if (i === undefined || e.relatedTarget?.dataset?.i === i) return;
    saveRow(Number(i));
  });
  // Enter goes down; Alt + arrows move from cell to cell; Shift + Enter starts a new line in a text.
  host.addEventListener('keydown', (e) => {
    const el = e.target.closest?.('[data-i]');
    if (!el) return;
    const move = { Enter: e.shiftKey || e.altKey ? null : [1, 0], ArrowDown: e.altKey ? [1, 0] : null, ArrowUp: e.altKey ? [-1, 0] : null, ArrowLeft: e.altKey ? [0, -1] : null, ArrowRight: e.altKey ? [0, 1] : null }[e.key];
    if (!move) return;
    e.preventDefault();
    const i = Number(el.dataset.i) + move[0];
    let j = Number(el.dataset.j) + move[1];
    if (cols[j]?.type === 'result') j += move[1];
    const next = $(`[data-i="${i}"][data-j="${j}"]`, host);
    if (next) next.focus();
    else el.blur(), el.focus();
  });
  return { save: saveAll, busy: () => rows.some((r) => r.state === 'saving' || (dirty(r) && (r.now.id || r.now.title))) };
}
