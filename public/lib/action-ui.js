// The details of a treatment action: note, cost, evidence, who finished it, and the check by someone else.
import { api } from './api.js';
import { html, mount, $, on, modal, toast } from './dom.js';
import { t } from './i18n.js';
import { state, can } from './shell.js';
import { evidenceBox } from './evidence.js';

/** One line on the state of a finished action, for lists. */
export function checkLine(a) {
  if (a.status === 'done') {
    const by = a.done_name ? t('done by {name}, {date}', { name: a.done_name, date: t.date(a.done_at) }) : '';
    if (a.check?.ok) return html`<span class="tag green" title="${a.check.note ?? ''}">✓✓ ${t('checked by {name}, {date}', { name: a.check.name, date: t.date(a.check.at) })}</span>`;
    return html`${by ? `${by} · ` : ''}<span class="tag amber">${t('not checked yet')}</span>`;
  }
  if (a.check && !a.check.ok) return html`<span class="tag red" title="${a.check.note ?? ''}">${t('sent back by {name}: {note}', { name: a.check.name, note: String(a.check.note ?? '').slice(0, 80) })}</span>`;
  return '';
}

/**
 * Opens the details. `saved`: the action as the server has it (none while the risk was not saved yet).
 * Resolves { patch } with the note and cost to keep in the form, { checked } after a check, or null.
 */
export function actionDialog({ reg, risk, action: a, saved, editable, currency }) {
  const me = state.user.id;
  const mayCheck = saved?.status === 'done' && !saved.check?.ok && a.status === 'done' && saved.owner_id !== me && saved.done_by !== me && (can(reg.myRole, 'editor') || (risk.approvers ?? []).some((u) => u.id === me) || risk.owner_id === me);
  return modal({
    title: a.title || t('Treatment action'),
    wide: true,
    body: html`
      <div class="small" style="margin-bottom:10px">${checkLine(a)}</div>
      <label class="field"><span>${t('Notes')}</span><textarea id="a-note" rows="3" ${editable ? '' : 'disabled'}>${a.note ?? ''}</textarea></label>
      <label class="field" style="max-width:260px"><span>${t('Cost')} (${currency})</span><input type="number" id="a-cost" min="0" step="any" value="${a.cost ?? ''}" ${editable ? '' : 'disabled'}><div class="help">${t('First year: purchase, setup and running. Used by the simulation.')}</div></label>
      <div class="field"><span class="field-label">${t('Evidence')}</span><div id="a-files">${saved ? '' : html`<p class="small muted">${t('Save the risk first, then attach files to this action.')}</p>`}</div></div>
      ${mayCheck
        ? html`<div class="card" style="margin:0"><h3>${t('Check this action')}</h3><p class="small muted">${t('It was marked as done. Look at the evidence, then say whether it is really in place.')}</p>
          <label class="field"><span>${t('What you checked')}</span><textarea id="c-note" rows="2"></textarea></label>
          <div class="actions"><button type="button" class="btn primary" data-check="1">${t('It is in place')}</button><button type="button" class="btn" data-check="0">${t('Send it back')}</button></div></div>`
        : saved?.status === 'done' && !saved.check?.ok && (saved.owner_id === me || saved.done_by === me)
          ? html`<p class="small muted">${t('Someone else has to check it: you own this action or marked it as done.')}</p>`
          : ''}`,
    actions: editable
      ? [{ label: t('Cancel'), value: () => null }, { label: t('Apply'), kind: 'primary', value: (root) => ({ patch: { note: $('#a-note', root).value, cost: $('#a-cost', root).value === '' ? '' : Number($('#a-cost', root).value) } }) }]
      : [{ label: t('Close'), value: () => null }],
    onMount(root, close) {
      if (saved) evidenceBox($('#a-files', root), { registerId: reg.id, kind: 'action', ref: `${risk.id}:${a.id}`, editable: editable || a.owner_id === me }).catch((e) => mount($('#a-files', root), html`${e.message}`));
      on(root, 'click', '[data-check]', async (e, b) => {
        b.disabled = true;
        try {
          close({ checked: await api.put(`/api/risks/${risk.id}/actions/${a.id}/check`, { ok: b.dataset.check === '1', note: $('#c-note', root).value }) });
        } catch (x) {
          toast(x.message, 'error');
          b.disabled = false;
        }
      });
    },
  });
}
