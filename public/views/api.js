// Access tokens (a card of the account page) and the page that explains the programming interface.
import { api } from '../lib/api.js';
import { html, mount, $, on, toast, modal, confirmBox, fmtDate } from '../lib/dom.js';
import { setCrumbs, timeAgo } from '../lib/shell.js';
import { t } from '../lib/i18n.js';
import { API_SECTIONS, TOKEN_SCOPES, TOKEN_DAYS } from '/core/api-doc.js';

/** Rows shared by the account page and the administrators' overview. */
const tokenRows = (list, withPerson = false) => html`<div class="x-scroll"><table class="data"><thead><tr><th>${t('Name')}</th>${withPerson ? html`<th>${t('Person')}</th>` : ''}<th>${t('May do')}</th><th>${t('Valid until')}</th><th>${t('Last used')}</th><th></th></tr></thead><tbody>
  ${list.map((x) => html`<tr><td><b>${x.name}</b> <span class="small muted">…${x.hint}</span></td>${withPerson ? html`<td>${x.user_name}</td>` : ''}<td>${t(TOKEN_SCOPES[x.scope])}</td><td class="nowrap">${x.expired ? html`<span class="tag red">${t('Expired')}</span>` : fmtDate(x.expires_at)}</td>
    <td class="small">${x.last_used ? html`${timeAgo(x.last_used)}<br><span class="muted">${x.last_ip}</span>` : t('Never')}</td><td class="right"><button type="button" class="btn btn-sm danger" data-revoke="${x.id}" data-name="${x.name}">${t('Revoke')}</button></td></tr>`)}</tbody></table></div>`;

const bindRevoke = (host, base, done) => on(host, 'click', '[data-revoke]', async (e, b) => {
  if (!(await confirmBox(t('Revoke "{name}"? The tool that uses it stops working at once.', { name: b.dataset.name }), { okLabel: t('Revoke'), danger: true }))) return;
  try {
    await api.del(`${base}/${b.dataset.revoke}`);
    toast(t('Token revoked'));
  } catch (x) {
    toast(x.message, 'error');
  }
  done();
});

export async function tokensCard(host) {
  const inner = document.createElement('div');
  host.replaceChildren(inner);
  const draw = async () => {
    const { allowed, tokens } = await api.get('/api/me/tokens');
    mount(inner, html`<h2>${t('Access tokens')}</h2>
      <p class="muted">${t('Let a script or another tool use CYPHER-Risk in your name, without your password.')} <a href="#/api">${t('How it works')}</a></p>
      ${tokens.length ? tokenRows(tokens) : ''}
      ${allowed ? html`<button type="button" class="btn" data-new style="margin-top:8px">${t('+ New token')}</button>` : html`<p class="small muted">${t('Your administrator has not opened the programming interface to you.')}</p>`}`);
  };
  bindRevoke(inner, '/api/me/tokens', draw);
  on(inner, 'click', '[data-new]', async () => {
    const made = await modal({
      title: t('New access token'),
      body: html`<form id="tk"><div class="tk-err"></div>
        <label class="field"><span>${t('What will use it?')}</span><input type="text" name="name" maxlength="80" required placeholder="${t('e.g. Monthly Power BI report')}"></label>
        <label class="field"><span>${t('May do')}</span><select name="scope">${Object.entries(TOKEN_SCOPES).map(([k, l]) => html`<option value="${k}">${t(l)}</option>`)}</select><div class="help">${t('Never more than you can do yourself. A token cannot delete anything, approve an acceptance, or reach your account and the administration.')}</div></label>
        <label class="field"><span>${t('Valid for')}</span><select name="days">${TOKEN_DAYS.map((n) => html`<option value="${n}" ${n === 90 ? 'selected' : ''}>${t('{n} days', { n })}</option>`)}</select></label></form>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Create'), kind: 'primary', value: async (root) => {
        const f = $('#tk', root);
        if (!f.reportValidity()) return false;
        try {
          return await api.post('/api/me/tokens', { name: f.name.value, scope: f.scope.value, days: Number(f.days.value) });
        } catch (x) {
          mount($('.tk-err', root), html`<div class="err-list">${x.message}</div>`);
          return false;
        }
      } }],
    });
    if (!made) return;
    await draw();
    await modal({
      title: t('Copy your token now'),
      body: html`<p>${t('It is shown only this once: CYPHER-Risk keeps a fingerprint, not the token. Store it like a password.')}</p><div class="secret" id="tk-value" style="overflow-wrap:anywhere;letter-spacing:0">${made.token}</div>`,
      actions: [{ label: t('Copy'), value: async () => {
        try {
          await navigator.clipboard.writeText(made.token);
          toast(t('Copied'));
        } catch {
          const r = document.createRange();
          r.selectNodeContents(document.getElementById('tk-value'));
          getSelection().removeAllRanges();
          getSelection().addRange(r);
          toast(t('Press Ctrl+C to copy the selected token'), 'info');
        }
        return false;
      } }, { label: t('I have stored it'), kind: 'primary', value: () => true }],
    });
  });
  await draw();
}

/** Administrators: every token of every person. */
export async function allTokensCard(host) {
  const inner = document.createElement('div');
  host.replaceChildren(inner);
  const draw = async () => {
    const list = await api.get('/api/admin/tokens');
    mount(inner, html`<h2>${t('Access tokens in use')}</h2>${list.length ? tokenRows(list, true) : html`<p class="muted">${t('Nobody has created an access token.')}</p>`}`);
  };
  bindRevoke(inner, '/api/admin/tokens', draw);
  await draw();
}

export async function renderApi(view) {
  setCrumbs([{ label: t('Programming interface') }]);
  const base = location.origin;
  const example = (title, code) => html`<h3>${title}</h3><pre class="code" tabindex="0">${code}</pre>`;
  mount(view, html`
    <div class="page-head"><div><h1>${t('Programming interface (API)')}</h1><p>${t('Read and write your registers from a script, a spreadsheet, a dashboard or another tool of your organization.')}</p></div>
      <div class="actions"><a class="btn" href="/api/openapi.json" download="cypher-risk-openapi.json">${t('Download the OpenAPI file')}</a><a class="btn primary" href="#/account">${t('Create an access token')}</a></div></div>
    <div class="card"><h2>${t('In three steps')}</h2>
      <ol class="explain-steps"><li>${t('Create an access token on your account page, and copy it.')}</li><li>${t('Send it with each request in the Authorization header.')}</li><li>${t('Read the answer, in JSON. An error comes with a status of 400 or more and a text in "error".')}</li></ol>
      ${example('curl', `curl -H "Authorization: Bearer $CYPHER_RISK_TOKEN" ${base}/api/registers`)}
      ${example('PowerShell', `Invoke-RestMethod ${base}/api/registers -Headers @{ Authorization = "Bearer $env:CYPHER_RISK_TOKEN" }`)}
      ${example('Python', `import json, os, urllib.request\nreq = urllib.request.Request("${base}/api/registers",\n    headers={"Authorization": "Bearer " + os.environ["CYPHER_RISK_TOKEN"]})\nfor register in json.load(urllib.request.urlopen(req)):\n    print(register["name"])`)}
    </div>
    <div class="card"><h2>${t('Good to know')}</h2><ul>
      <li>${t('A token sees what its owner sees, and nothing more. It stops when the account is disabled.')}</li>
      <li>${t('A token of a directory account (LDAP, Microsoft 365) also stops 30 days after the last sign-in of its owner.')}</li>
      <li>${t('Add the header X-Cypher-Risk-Lang: fr to receive the texts in French.')}</li>
      <li>${t('Each token may send 300 requests a minute.')}</li></ul></div>
    ${API_SECTIONS.map((s) => html`<div class="card"><h2>${t(s.title)}</h2><div class="x-scroll"><table class="data"><tbody>${s.items.map((e) => html`<tr><td class="nowrap" style="width:80px"><span class="tag ${e.method === 'GET' ? 'blue' : 'amber'}">${e.method}</span></td>
      <td><code>${e.path}</code><div class="small">${t(e.text)}</div>${e.query ? html`<div class="small muted">${Object.entries(e.query).map(([k, v]) => `?${k}= ${v}`).join(' · ')}</div>` : ''}${e.body ? html`<pre class="code" tabindex="0">${JSON.stringify(e.body)}</pre>` : ''}</td></tr>`)}</tbody></table></div></div>`)}`);
}
