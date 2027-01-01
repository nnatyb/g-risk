// One visual or report, shown in a frame by the GRC Hub. It reads the last version sent, with the pass the Hub
// puts after # in the address, and tells the Hub how high it is. See docs/cypher-connect.md.
import { html, mount, $ } from './lib/dom.js';
import { t, setLang } from './lib/i18n.js';
import { DRAW, bindCharts, tasksOf } from './lib/dash-widgets.js';
import { portfolioRows } from '/core/portfolio.js';
import { COMPLIANCE_STATES } from '/core/compliance.js';

const hub = document.body.dataset.hub;
const host = $('#embed');
const query = new URLSearchParams(location.search);
const [, report, name] = /^\/embed\/v1\/(report\/)?([a-z]+)$/.exec(location.pathname) ?? [];
const pass = new URLSearchParams(location.hash.slice(1)).get('pass') ?? '';
const lang = query.get('lang') === 'fr' ? 'fr' : 'en';
const tell = (message) => hub && window.parent !== window && window.parent.postMessage(message, hub);

setLang(lang, { remember: false });
document.documentElement.dataset.theme = query.get('theme') === 'dark' ? 'dark' : 'light';

let height = 0;
const measure = () => {
  const h = Math.ceil(host.getBoundingClientRect().height);
  if (h > 10 && h !== height) tell({ type: 'cypher-connect:height', height: (height = h) });
};
new ResizeObserver(measure).observe(host);
// A browser may not render a frame that its page still hides, and then the observer stays silent. The Hub shows the
// frame only once it knows the height, so the height is also measured directly after each change.
document.fonts?.ready.then(measure);

async function call(path, headers) {
  const q = new URLSearchParams({ lang });
  if (query.get('register')) q.set('register', query.get('register'));
  const r = await fetch(`/api/embed/v1/${path}${path.includes('?') ? '&' : '?'}${q}`, { headers: { ...headers, 'x-cypher-risk-lang': lang }, credentials: 'omit' });
  if (r.ok) return r;
  const x = await r.json().catch(() => ({}));
  throw Object.assign(new Error(x.error ?? `HTTP ${r.status}`), { code: x.details?.code });
}
function fail(e) {
  console.error(e);
  mount(host, html`<p class="note warn">${e.message}</p>`);
  measure();
  if (e.code) tell({ type: 'cypher-connect:error', code: e.code });
}

/** Links open CYPHER-Risk in a new tab, by way of the sign-in service when there is one. */
function outside(root, start) {
  for (const a of root.querySelectorAll('a[href^="#/"]')) {
    const to = `/${a.getAttribute('href')}`;
    a.href = start ? `${start}?returnTo=${encodeURIComponent(to)}` : to;
    a.target = '_blank';
    a.rel = 'noopener';
  }
}
/** On the dashboard of CYPHER-Risk these filter the page. Here they are only figures. */
function still(root) {
  for (const b of root.querySelectorAll('button')) {
    const el = document.createElement(b.matches('.dcell') ? 'div' : 'span');
    for (const x of ['class', 'style', 'title', 'aria-label']) if (b.hasAttribute(x)) el.setAttribute(x, b.getAttribute(x));
    if (b.hasAttribute('aria-label')) el.setAttribute('role', 'img');
    el.classList.remove('link');
    el.append(...b.childNodes);
    b.replaceWith(el);
  }
}

function drawVisual({ data, register, start }) {
  const rows = portfolioRows(data.registers, data.comparison, data.suppliers);
  const suppliers = () => data.suppliers;
  const c = { data, me: { id: '', role: 'viewer' }, filters: {}, rows: () => rows, suppliers, sel: () => undefined, calc: { userId: '', tasksOf, newVulns: {}, suppliers: data.suppliers } };
  const many = data.registers.length > 1;
  const first = data.registers[0];
  mount(host, html`<div>${DRAW[name]({ id: 'embed', type: name, register: register ?? '', settings: { days: 365, count: 8 } }, c)}</div>
    <p class="emb-foot"><span>${many ? t.n(data.registers.length, '{n} register', '{n} registers') : `${first.name} · ${first.version.name} (${t.date(first.version.at)})`}</span><a href="${many ? '#/' : `#/registers/${first.id}`}">${t('Open in CYPHER-Risk')} ↗</a></p>`);
  still(host);
  outside(host, start);
  bindCharts(host);
}

function drawReport(r) {
  const label = { docx: t('Download for Word (.docx)'), xlsx: t('Download for Excel (.xlsx)') };
  mount(host, html`<div class="emb-tools"><b>${r.registerName} · ${r.version.name} (${t.date(r.version.at)})</b>${r.files.map((f) => html`<button class="btn btn-sm" data-file="${f}">${label[f]}</button>`)}<a class="btn btn-sm" href="#/registers/${r.register}">${t('Open in CYPHER-Risk')} ↗</a></div>
    <p class="note warn hidden" id="problem"></p>
    ${r.html ? html`<iframe class="emb-doc" sandbox="allow-same-origin" title="${t('Risk report')}"></iframe>` : soa(r.frameworks, r.made)}`);
  outside(host, r.start);
  if (r.html) {
    const f = $('iframe', host);
    f.addEventListener('load', () => {
      f.style.height = `${f.contentDocument.documentElement.scrollHeight + 4}px`;
      measure();
    });
    f.srcdoc = r.html;
  }
  for (const b of host.querySelectorAll('[data-file]')) {
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const res = await call(`report/${name}/file?format=${b.dataset.file}`, { 'x-cypher-ticket': r.ticket });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(await res.blob());
        a.download = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `report.${b.dataset.file}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      } catch (e) {
        if (e.code === 'pass_expired') return fail(e); // the Hub loads the page again with a new pass
        $('#problem', host).textContent = e.message;
        $('#problem', host).classList.remove('hidden');
      } finally {
        b.disabled = false;
      }
    });
  }
}
const soa = (frameworks, made) =>
  frameworks.length
    ? html`<div class="emb-table">${frameworks.map((f) => html`<h2>${t('Statement of Applicability — {framework}', { framework: f.name })}</h2>${f.groups.map((g) => html`<h3>${g.name}</h3><div class="x-scroll"><table class="data"><thead><tr><th>${t('Item')}</th><th>${t('Applies')}</th><th>${t('State')}</th><th>${t('Justification')}</th></tr></thead><tbody>${g.items.map((i) => html`<tr><td><b>${i.id}</b> ${i.name}</td><td>${i.applicable ? t('Yes') : t('No')}</td><td class="nowrap">${t(COMPLIANCE_STATES[i.state].label)}</td><td class="small">${i.why}</td></tr>`)}</tbody></table></div>`)}`)}</div>${made ? html`<p class="emb-made"><img src="/brand/mark.png" alt="" width="14" height="14">${made}</p>` : ''}`
    : html`<p class="muted">${t('No register follows a framework yet. Choose one in the Compliance tab of a register.')}</p>`;

try {
  const r = await (await call(`${report ?? ''}${name}`, { 'x-cypher-pass': pass })).json();
  if (report) drawReport(r);
  else drawVisual(r);
  measure();
} catch (e) {
  fail(e);
}
