// Frozen versions of a register: keep one, compare two dates, report from one.
import { api } from '../lib/api.js';
import { html, mount, $, on, toast, modal, confirmBox, chip, download } from '../lib/dom.js';
import { t, getLang } from '../lib/i18n.js';
import { can } from '../lib/shell.js';
import { N_ } from '/core/i18n.js';
import { formatMoney } from '/core/stats.js';

const KINDS = {
  up: [N_('Level went up'), 'red'],
  reopened: [N_('Reopened'), 'red'],
  new: [N_('New'), 'blue'],
  assessed: [N_('Rated for the first time'), 'blue'],
  down: [N_('Level went down'), 'green'],
  closed: [N_('Closed'), 'green'],
  removed: [N_('Deleted'), ''],
  decision: [N_('Decision changed'), 'amber'],
  owner: [N_('Owner changed'), ''],
  actions: [N_('Actions moved'), ''],
};

export async function renderVersions(outer, reg, role) {
  const host = document.createElement('div');
  outer.replaceChildren(host);
  const base = `/api/registers/${reg.id}/versions`;
  let { versions, auto } = await api.get(base);
  let cmp = null;
  let pick = { a: versions[0]?.id ?? '', b: 'now' };
  const reload = async () => {
    ({ versions, auto } = await api.get(base));
    if (!versions.some((v) => v.id === pick.a)) pick.a = versions[0]?.id ?? '';
    if (pick.b !== 'now' && !versions.some((v) => v.id === pick.b)) pick.b = 'now';
    draw();
  };
  const AUTO = { off: t('only when someone asks'), month: t('every month'), quarter: t('every quarter') };
  const option = (v, chosen) => html`<option value="${v.id}" ${v.id === chosen ? 'selected' : ''}>${v.name} (${t.date(v.created_at)})</option>`;

  function draw() {
    const editor = can(role, 'editor');
    mount(host, html`<div class="card"><div class="card-head"><h2>${t('Frozen versions')}</h2>${editor ? html`<button class="btn primary" id="freeze">${t('Keep a version now')}</button>` : ''}</div>
      <p class="muted small">${t('A version keeps the risks, ratings, plans, compliance and method exactly as they are, for a committee, an audit or a comparison. It cannot be edited: its fingerprint shows any change.')}</p>
      ${versions.length
        ? html`<div class="x-scroll"><table class="data"><thead><tr><th>${t('Version')}</th><th>${t('Kept')}</th><th>${t('Risks')}</th><th>${t('Fingerprint')}</th><th></th></tr></thead><tbody>${versions.map((v) => html`<tr><td style="min-width:160px"><b>${v.name}</b><div class="small muted">${v.note}</div></td><td class="small nowrap">${t.date(v.created_at)}<div class="muted">${v.by_name ?? t('Automatic')}</div></td><td>${v.risks}</td><td class="small"><code title="${v.sha256}">${v.sha256.slice(0, 12)}</code></td>
          <td class="right nowrap"><a class="btn btn-sm" target="_blank" rel="noopener" href="/api/registers/${reg.id}/report?version=${v.id}&lang=${getLang()}">${t('Report')}</a> <button class="btn btn-sm" data-dl="${v.id}">${t('Data')}</button>${can(role, 'owner') ? html` <button class="link" data-rm="${v.id}" aria-label="${t('Delete')}">✕</button>` : ''}</td></tr>`)}</tbody></table></div>`
        : html`<p class="muted">${t('No version yet.')}</p>`}
      ${editor ? html`<label class="auto-v"><span>${t('Keep a version:')}</span> <select id="auto">${Object.entries(AUTO).map(([k, l]) => html`<option value="${k}" ${k === auto ? 'selected' : ''}>${l}</option>`)}</select></label>` : ''}</div>
    ${versions.length
      ? html`<div class="card"><h2>${t('What changed')}</h2><div class="toolbar"><select id="cmp-a" aria-label="${t('From')}">${versions.map((v) => option(v, pick.a))}</select><span>→</span><select id="cmp-b" aria-label="${t('To')}"><option value="now">${t('Today')}</option>${versions.map((v) => option(v, pick.b))}</select><button class="btn primary" id="cmp">${t('Compare')}</button></div><div id="cmp-out"></div></div>`
      : ''}`);
    if (cmp && versions.length) drawCompare();
  }

  function drawCompare() {
    const c = cmp;
    const decision = (id) => c.treatments[id] ?? (id || '—');
    const figure = (label, a, b, good = 'down', f = (x) => t.num(x, { maximumFractionDigits: 1 })) => {
      if (a === null && b === null) return '';
      const d = (b ?? 0) - (a ?? 0);
      const tone = !d || good === 'none' ? 'muted' : (good === 'down' ? d < 0 : d > 0) ? 'txt-ok' : 'txt-bad';
      return html`<div class="kpi"><div class="v">${b === null ? '—' : f(b)}</div><div class="l">${label}</div><div class="small ${tone}">${d ? `${d > 0 ? '▲' : '▼'} ${t('was {n}', { n: a === null ? '—' : f(a) })}` : t('no change')}</div></div>`;
    };
    const details = (r) => html`${r.kinds.includes('decision') ? html`<div class="small muted">${decision(r.decision[0])} → ${decision(r.decision[1])}</div>` : ''}${r.kinds.includes('actions') ? html`<div class="small muted">${t('Actions done: {a} → {b}', { a: r.actions[0], b: r.actions[1] })}</div>` : ''}`;
    mount($('#cmp-out', host), html`<p class="small muted">${t('From {a} to {b}', { a: `${c.from.name} (${t.date(c.from.at)})`, b: c.to.now ? t('today') : `${c.to.name} (${t.date(c.to.at)})` })}</p>
      <div class="kpis">${figure(t('Open risks'), c.before.open, c.after.open, 'none')}${figure(t('Above risk appetite'), c.before.above, c.after.above)}${c.after.exposure !== null ? figure(t('Expected yearly loss'), c.before.exposure, c.after.exposure, 'down', (x) => formatMoney(x, c.currency, t)) : figure(t('Average level (1 to {n})', { n: c.bands.length }), c.before.average, c.after.average)}${figure(t('Actions completed'), c.before.done, c.after.done, 'up')}</div>
      ${c.rows.length
        ? html`<div class="x-scroll"><table class="data"><thead><tr><th>${t('Risk')}</th><th>${t('What changed')}</th><th>${t('Level before')}</th><th>${t('Level after')}</th></tr></thead><tbody>${c.rows.map((r) => html`<tr><td style="min-width:180px"><a href="#/registers/${reg.id}/risks/${r.id}"><b>${r.ref}</b></a> ${r.title}</td><td>${r.kinds.map((k) => html`<span class="tag ${KINDS[k][1]}">${t(KINDS[k][0])}</span> `)}${details(r)}</td><td>${r.from ? chip(r.from) : '—'}</td><td>${r.to ? chip(r.to) : '—'}</td></tr>`)}</tbody></table></div>`
        : html`<p class="muted">${t('Nothing changed between these two dates.')}</p>`}`);
  }

  on(host, 'click', '#freeze', async () => {
    const ok = await modal({
      title: t('Keep a version now'),
      body: html`<label class="field"><span>${t('Name')}</span><input type="text" name="name" maxlength="120" placeholder="${t('e.g. Risk committee, June')}"></label><label class="field"><span>${t('Comment')}</span><textarea name="note" rows="2"></textarea></label>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Keep it'), kind: 'primary', value: (root) => api.post(base, { name: $('[name=name]', root).value, note: $('[name=note]', root).value }) }],
    });
    if (!ok) return;
    toast(t('Version kept'));
    await reload();
  });
  on(host, 'click', '[data-dl]', (e, b) => download(`/api/versions/${b.dataset.dl}/export`));
  on(host, 'click', '[data-rm]', async (e, b) => {
    if (!(await confirmBox(t('Delete this version? It cannot be recovered.'), { okLabel: t('Delete'), danger: true }))) return;
    try {
      await api.del(`/api/versions/${b.dataset.rm}`);
      cmp = null;
      await reload();
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  on(host, 'change', '#auto', async (e, s) => {
    try {
      await api.put(`/api/registers/${reg.id}`, { autoVersion: s.value });
      auto = s.value;
      toast(t('Saved'));
    } catch (x) {
      s.value = auto;
      toast(x.message, 'error');
    }
  });
  on(host, 'change', '#cmp-a, #cmp-b', () => (pick = { a: $('#cmp-a', host).value, b: $('#cmp-b', host).value }));
  on(host, 'click', '#cmp', async () => {
    if (pick.a === pick.b) return toast(t('Choose two different versions'), 'error');
    try {
      cmp = await api.get(`/api/versions/${pick.a}/compare?with=${pick.b}`);
      drawCompare();
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  draw();
}
