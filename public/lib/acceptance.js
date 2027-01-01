// The acceptance of a risk above the risk appetite, on its page: request, approval, refusal and end.
import { api } from './api.js';
import { html, mount, $, on, toast, modal, confirmBox } from './dom.js';
import { state } from './shell.js';
import { t } from './i18n.js';
import { bandsOf } from '/core/stats.js';
import { ACCEPTANCE_STATES, END_REASONS, MIN_REASON, SOON_DAYS, acceptanceOf, latestDate } from '/core/acceptance.js';
import { strategyOfOption } from '/core/kb/index.js';

const inDays = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

/**
 * Draws the box. `risk` is the risk as saved, `done(risk)` receives it after a change, and `unsaved()` tells whether
 * the form has changes that the request would miss.
 */
export function acceptanceBox(host, { risk, method, canEdit, isOwner, unsaved, done }) {
  const a = risk.acceptance ?? {};
  const s = acceptanceOf(risk, method, { strategy: strategyOfOption(risk.treatment?.option) });
  if (!s.above && !s.state) return mount(host, '');
  const others = (risk.approvers ?? []).filter((u) => u.id !== state.user.id);
  const mine = a.requested_by === state.user.id;
  const mayDecide = s.state === 'requested' && isOwner && (!mine || !others.length);
  const level = bandsOf(method).find((b) => b.id === a.level?.id)?.label ?? a.level?.label ?? '';
  const tag = { requested: 'amber', approved: s.valid ? 'green' : 'red', refused: 'red', ended: '' }[s.state];
  const row = (k, v) => (v ? html`<tr><td class="muted" style="width:34%">${k}</td><td style="white-space:pre-wrap">${v}</td></tr>` : '');
  const when = (iso) => t.date(String(iso ?? '').slice(0, 10));
  const canAsk = canEdit && s.above && risk.status !== 'closed' && s.state !== 'requested';
  mount(host, html`<div class="factor" id="sec-acceptance" style="margin-top:14px">
    <h4>${t('Acceptance above appetite')} ${s.state ? html`<span class="tag ${tag}">${s.state === 'approved' && !s.valid ? t('Expired') : t(ACCEPTANCE_STATES[s.state])}</span>` : ''}${a.state === 'ended' ? html` <span class="small muted">${END_REASONS[a.ended_reason] ? t(END_REASONS[a.ended_reason]) : ''}</span>` : ''}</h4>
    ${s.state
      ? html`<table class="data small"><tbody>
        ${row(t('Reason'), a.reason)}
        ${row(t('Accepted level'), level)}
        ${row(t('Until'), `${t.date(a.until)}${s.soon ? ` — ${t('ends within {n} days', { n: SOON_DAYS })}` : ''}`)}
        ${row(t('Asked by'), `${a.requested_name}, ${when(a.requested_at)}`)}
        ${a.decided_name ? row(a.state === 'refused' ? t('Refused by') : t('Approved by'), `${a.decided_name}, ${when(a.decided_at)}${a.self ? ` (${t('asked and approved by the same person: nobody else could approve')})` : ''}`) : ''}
        ${row(t('Comment'), a.note)}</tbody></table>`
      : html`<p class="small muted">${s.needed ? t('This risk is above your risk appetite. To accept it, give a reason and an end date, and have someone else approve it.') : t('This risk is above your risk appetite. If you decide to accept it as it is, ask for an approval.')}</p>`}
    <div class="actions" style="margin-top:8px">
      ${mayDecide ? html`<button type="button" class="btn btn-sm primary" data-acc="approve">${t('Approve…')}</button><button type="button" class="btn btn-sm" data-acc="refuse">${t('Refuse…')}</button>` : ''}
      ${s.state === 'requested' && canEdit ? html`<button type="button" class="btn btn-sm" data-acc="withdraw">${t('Withdraw the request')}</button>` : ''}
      ${canAsk ? html`<button type="button" class="btn btn-sm ${s.missing ? 'primary' : ''}" data-acc="ask">${s.state === 'approved' ? t('Ask for a renewal…') : t('Ask for an approval…')}</button>` : ''}
      ${s.state === 'approved' && canEdit ? html`<button type="button" class="btn btn-sm" data-acc="end">${t('End the acceptance')}</button>` : ''}
    </div>
    ${s.state === 'requested' && !mayDecide ? html`<p class="help">${others.length ? t('Can be decided by: {names}', { names: others.map((u) => u.name).join(', ') }) : t('Waiting for someone who may approve in this register.')}</p>` : ''}</div>`);
  const box = host.firstElementChild;

  const send = async (method_, body, message) => {
    try {
      const next = await api[method_](`/api/risks/${risk.id}/acceptance`, body);
      toast(message);
      done(next);
    } catch (e) {
      toast(e.message, 'error');
      if (e.status === 409) done(await api.get(`/api/risks/${risk.id}`));
    }
  };
  const ask = async () => {
    if (unsaved()) return toast(t('Save your changes first: the approval is given for the saved ratings.'), 'error');
    const form = (root) => ({ reason: $('[name=reason]', root).value.trim(), until: $('[name=until]', root).value, approver_id: $('[name=approver_id]', root)?.value || null });
    const body = await modal({
      title: t('Ask for the acceptance of {ref}', { ref: risk.ref }),
      body: html`<label class="field"><span>${t('Why should this risk be accepted as it is?')}</span><textarea name="reason" rows="5" placeholder="${t('e.g. the system is replaced in March; until then the cost of treatment exceeds the expected loss, and the alerts are watched every day')}">${['refused', 'approved'].includes(s.state) ? a.reason : ''}</textarea></label>
        <div class="grid2"><label class="field"><span>${t('Accepted until')}</span><input type="date" name="until" min="${inDays(1)}" max="${latestDate()}" value="${inDays(180)}"><div class="help">${t('One year at most. On that date the risk comes back to the open risks.')}</div></label>
        <label class="field"><span>${t('Approver')}</span><select name="approver_id"><option value="">${others.length ? t('Any approver or owner of the register') : t('You (nobody else can approve)')}</option>${others.map((u) => html`<option value="${u.id}">${u.name}</option>`)}</select><div class="help">${t('Owners of the register and administrators can approve. They are notified.')}</div></label></div>`,
      actions: [
        { label: t('Cancel'), value: () => null },
        {
          label: t('Send the request'),
          kind: 'primary',
          value: (root) => {
            const f = form(root);
            if (f.reason.length < MIN_REASON) return toast(t('Explain why this risk should be accepted ({n} characters at least)', { n: MIN_REASON }), 'error'), false;
            if (!f.until) return toast(t('Choose an end date.'), 'error'), false;
            return f;
          },
        },
      ],
    });
    if (body) send('post', body, t('Request sent.'));
  };
  const decide = async (decision) => {
    const approve = decision === 'approve';
    const note = await modal({
      title: approve ? t('Approve the acceptance of {ref}', { ref: risk.ref }) : t('Refuse the acceptance of {ref}', { ref: risk.ref }),
      body: html`<p>${approve ? t('You accept, for your organization, that this risk stays at the level "{level}" until {date}.', { level, date: t.date(a.until) }) : t('The risk stays open. Whoever asked sees your reason.')}</p>
        <label class="field"><span>${approve ? t('Comment or conditions (optional)') : t('Why do you refuse?')}</span><textarea name="note" rows="3"></textarea></label>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: approve ? t('Approve') : t('Refuse'), kind: 'primary', value: (root) => ({ note: $('[name=note]', root).value.trim() }) }],
    });
    if (note) send('put', { decision, ...note, version: risk.version }, approve ? t('Acceptance approved.') : t('Acceptance refused.'));
  };
  on(box, 'click', '[data-acc]', async (e, b) => {
    const act = b.dataset.acc;
    if (act === 'ask') return ask();
    if (act === 'approve' || act === 'refuse') return decide(act);
    if (act === 'withdraw') return send('put', { decision: 'withdraw' }, t('Request withdrawn.'));
    if (await confirmBox(t('End this acceptance now? The risk comes back to the open risks.'), { okLabel: t('End the acceptance') })) send('put', { decision: 'end' }, t('Acceptance ended.'));
  });
}
