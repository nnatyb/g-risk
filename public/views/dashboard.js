// Home: what needs my attention, across every register I can see, with the portfolio mind map.
import { api, getBranding } from '../lib/api.js';
import { html, mount, $, chip, fmtDate } from '../lib/dom.js';
import { state, setCrumbs, liveScoped } from '../lib/shell.js';
import { registerStats, currentResult } from '/core/stats.js';
import { riskTasks, portfolioMap } from '/core/mindmaps.js';
import { mapInto } from '../lib/widgets.js';
import { t } from '../lib/i18n.js';

export async function renderDashboard(view) {
  setCrumbs([{ label: t('Home') }]);
  const [list, branding] = await Promise.all([api.get('/api/registers'), getBranding()]);
  const regs = await Promise.all(list.slice(0, 24).map((r) => api.get(`/api/registers/${r.id}`)));
  const me = state.user;

  // My work: risks I own or treatments assigned to me, with their open tasks.
  const mine = [];
  for (const reg of regs) {
    for (const r of reg.risks) {
      const isOwner = r.owner_id === me.id;
      const isAction = r.treatment?.owner_id === me.id;
      if (!isOwner && !isAction) continue;
      const open = riskTasks(r, reg.methodology, t).filter((task) => task.status !== 'done');
      if (open.length || isAction) mine.push({ reg, r, open, isOwner, isAction });
    }
  }
  mine.sort((a, b) => b.open.filter((task) => task.status === 'alert').length - a.open.filter((task) => task.status === 'alert').length);

  const totals = regs.reduce(
    (acc, reg) => {
      const s = registerStats(reg.methodology, reg.risks, t);
      acc.risks += s.total;
      acc.above += s.aboveAppetite ?? 0;
      acc.overdue += s.overdueReviews;
      acc.unassessed += s.inherent.unassessed;
      return acc;
    },
    { risks: 0, above: 0, overdue: 0, unassessed: 0 },
  );

  mount(view, html`
    <div class="page-head">
      <div><h1>${greeting(me.displayName.split(' ')[0])}</h1><p>${regs.length ? t('Here is what needs attention across the registers shared with you.') : t('Start by creating a risk register, or ask a risk manager to share one with you.')}</p></div>
      <div class="actions">
        <a class="btn" href="#/guide">${t('Which methodology fits?')}</a>
        ${state.me.canCreateRegisters ? html`<a class="btn primary" href="#/registers?new=1">${t('+ New register')}</a>` : ''}
      </div>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="v">${regs.length}</div><div class="l">${t('Registers you can see')}</div></div>
      <div class="kpi"><div class="v">${totals.risks}</div><div class="l">${t('Risks in them')}</div></div>
      <div class="kpi ${totals.above ? 'alert' : ''}"><div class="v">${totals.above}</div><div class="l">${t('Above risk appetite')}</div></div>
      <div class="kpi ${totals.overdue ? 'alert' : ''}"><div class="v">${totals.overdue}</div><div class="l">${t('Reviews overdue')}</div></div>
      <div class="kpi"><div class="v">${mine.length}</div><div class="l">${t('Risks waiting on you')}</div></div>
    </div>
    <div class="split">
      <div>
        <div class="card">
          <div class="card-head"><h2>${t('Portfolio mind map')}</h2><span class="small muted">${t('Every register, its method and open tasks. Click a branch to open it.')}</span></div>
          <div id="map"></div>
        </div>
      </div>
      <div>
        <div class="card">
          <h2>${t('My work')}</h2>
          ${mine.length
            ? html`<ul class="tasks">${mine.slice(0, 12).map(
                ({ reg, r, open, isAction }) => html`<li><span class="st ${open.some((task) => task.status === 'alert') ? 'alert' : open.length ? 'todo' : 'done'}">${open.some((task) => task.status === 'alert') ? '!' : ''}</span>
                  <div><a href="#/registers/${reg.id}/risks/${r.id}"><b>${r.ref}</b> ${r.title}</a>
                  <span class="note">${[reg.name, isAction ? t('treatment assigned to you') : '', open.length ? t('next: {task}', { task: open[0].label.toLowerCase() }) : '', r.treatment?.due && isAction ? t('due {date}', { date: fmtDate(r.treatment.due) }) : ''].filter(Boolean).join(' · ')}</span></div></li>`,
              )}</ul>`
            : html`<p class="muted small">${t('Nothing assigned to you. Risks you own and treatment actions assigned to you appear here.')}</p>`}
        </div>
        <div class="card">
          <h2>${t('Registers')}</h2>
          ${regs.length
            ? html`<ul class="tasks">${regs.map((reg) => {
                const s = registerStats(reg.methodology, reg.risks, t);
                const top = reg.risks.map(currentResult).filter(Boolean).sort((a, b) => (b.normalized ?? b.score) - (a.normalized ?? a.score))[0];
                return html`<li><div style="flex:1"><a href="#/registers/${reg.id}"><b>${reg.name}</b></a><span class="note">${[reg.methodology.name, t.n(s.total, '{n} risk', '{n} risks'), s.aboveAppetite ? t.n(s.aboveAppetite, '{n} above appetite', '{n} above appetite') : ''].filter(Boolean).join(' · ')}</span></div>${top ? chip(top.band) : ''}</li>`;
              })}</ul>`
            : html`<p class="muted small">${t('No registers yet.')}</p>`}
        </div>
      </div>
    </div>`);
  const widget = mapInto($('#map'), portfolioMap(branding.orgName, regs.map((reg) => ({ reg, risks: reg.risks })), t), { title: t('Portfolio'), key: 'portfolio', height: 500 });
  liveScoped('risk', async () => {
    const fresh = await Promise.all(list.slice(0, 24).map((r) => api.get(`/api/registers/${r.id}`)));
    widget.update(portfolioMap(branding.orgName, fresh.map((reg) => ({ reg, risks: reg.risks })), t));
  });
}

function greeting(name) {
  const h = new Date().getHours();
  return h < 12 ? t('Good morning, {name}', { name }) : h < 18 ? t('Good afternoon, {name}', { name }) : t('Good evening, {name}', { name });
}
