// Administration: people & groups, sign-in sources (LDAP / Active Directory, OpenID Connect such as
// Microsoft Entra ID, ADFS, Keycloak), security policy, access map, branding, AI, system & audit.
import { AGENTS } from '/core/agents.js';
import { api, getBranding } from '../lib/api.js';
import { html, mount, $, $$, on, toast, modal, confirmBox, formData, download, raw } from '../lib/dom.js';
import { state, setCrumbs, avatar, timeAgo, go } from '../lib/shell.js';
import { mapInto } from '../lib/widgets.js';
import { t } from '../lib/i18n.js';
import { integrationsPage } from './integrations.js';
import { eventsPage, siemPage } from './events.js';
import { hubPage } from './hub.js';
import { comparisonPage } from './comparison.js';
import { allTokensCard } from './api.js';
import { TOKEN_MODES } from '/core/api-doc.js';
import { N_ } from '/core/i18n.js';

const TITLES = { users: N_('People & groups'), providers: N_('Sign-in & directories'), access: N_('Access map'), branding: N_('Branding'), comparison: N_('Currency & comparison'), ai: N_('AI assistant'), mail: N_('Email notifications'), integrations: N_('Integrations'), events: N_('Event log'), siem: N_('Log servers (SIEM)'), hub: N_('GRC Hub'), system: N_('System & requirements') };
const ROLE_LABEL = { admin: N_('Administrator'), manager: N_('Risk manager'), member: N_('Member'), auditor: N_('Auditor') };
const SOURCE = (s) => (s === 'local' ? t('Local') : s.startsWith('ldap') ? t('Directory (LDAP)') : t('Single sign-on'));

export async function renderAdmin(view, [tab = 'users'], query = {}) {
  if (!state.me.isAdmin) throw Object.assign(new Error(t('Administrators only')), { status: 403 });
  if (!Object.hasOwn(TITLES, tab)) tab = 'users';
  setCrumbs([{ label: t('Administration') }, { label: t(TITLES[tab]) }]);
  const own = { integrations: integrationsPage, events: eventsPage, siem: siemPage, hub: hubPage, comparison: comparisonPage }[tab];
  if (own) return own(view, query);
  const meta = await api.get('/api/admin/meta');
  await { users, providers, access, branding, ai, mail, system }[tab](view, meta);
}

// ---------- people & groups ----------
async function users(view, meta) {
  const [list, groups, providersList] = await Promise.all([api.get('/api/admin/users'), api.get('/api/admin/groups'), api.get('/api/admin/providers')]);
  mount(view, html`
    <div class="page-head"><div><h1>${t('People & groups')}</h1><p>${t('People sign in with a local CYPHER-Risk account or through your directory / single sign-on.')} ${providersList.length ? t('Directory users are created automatically at first sign-in.') : raw(t('Directory users are created automatically at first sign-in once you <a href="#/admin/providers">connect a directory</a>.'))}</p></div>
      <div class="actions"><button class="btn" id="new-group">+ ${t('New group')}</button><button class="btn primary" id="new-user">+ ${t('Local account')}</button></div></div>
    <div class="table-wrap" style="margin-bottom:22px"><table class="data"><thead><tr><th>${t('Person')}</th><th>${t('Sign-in')}</th><th>${t('Role')}</th><th>${t('Groups')}</th><th>${t('Last sign-in')}</th><th>${t('Status')}</th><th></th></tr></thead><tbody>
      ${list.map((u) => html`<tr>
        <td><div class="inline" style="justify-content:flex-start;gap:8px">${avatar(u.display_name, u.id, 'sm')}<div><b>${u.display_name}</b><div class="small muted">${u.username}${u.email ? ` · ${u.email}` : ''}</div></div></div></td>
        <td class="small">${SOURCE(u.source)}${u.source === 'local' ? (u.mfa_enabled ? html` <span class="tag green">${t('2FA')}</span>` : html` <span class="tag">${t('no 2FA')}</span>`) : ''}</td>
        <td><select data-role="${u.id}" aria-label="${t('Role of {name}', { name: u.display_name })}" style="width:auto">${Object.entries(ROLE_LABEL).map(([k, l]) => html`<option value="${k}" ${k === u.role ? 'selected' : ''}>${t(l)}</option>`)}</select>${u.role_source === 'idp' ? html`<div class="small muted">${t('from directory')}</div>` : ''}</td>
        <td class="small">${u.groups ?? ''}</td>
        <td class="small">${u.last_login ? timeAgo(u.last_login) : html`<span class="muted">${t('never')}</span>`}</td>
        <td>${u.disabled ? html`<span class="tag red">${t('Disabled')}</span>` : html`<span class="tag green">${t('Active')}</span>`}</td>
        <td class="right nowrap"><button class="btn btn-sm" data-more="${u.id}">${t('Manage')}</button></td></tr>`)}
    </tbody></table></div>
    <h2>${t('Groups')}</h2>
    <p class="muted">${t('Share registers with a group instead of person by person. Directory groups can fill CYPHER-Risk groups automatically through the mapping rules of a sign-in source.')}</p>
    ${groups.length ? html`<div class="cards">${groups.map((g) => html`<div class="tile clickable" data-group="${g.id}"><h3>👥 ${g.name}</h3><div class="meta">${t.n(g.member_count, '{n} member', '{n} members')}</div><div class="small">${g.description ?? ''}</div></div>`)}</div>` : html`<div class="card empty small">${t('No groups yet.')}</div>`}
    <div class="card" style="margin-top:20px"><h3>${t('Roles')}</h3><table class="data"><tbody>${Object.entries(meta.roles).map(([k, r]) => html`<tr><td class="nowrap"><b>${t(r.label)}</b></td><td class="small">${t(r.description)}</td></tr>`)}</tbody></table></div>`);

  on(view, 'change', '[data-role]', async (e, s) => {
    try {
      await api.put(`/api/admin/users/${s.dataset.role}`, { role: s.value });
      toast(t('Role updated'));
    } catch (x) {
      toast(x.message, 'error');
      users(view, meta);
    }
  });
  $('#new-user').addEventListener('click', async () => {
    const r = await modal({
      title: t('New local account'),
      body: html`<form id="nu"><div class="nu-err"></div>
        <div class="grid2"><label class="field"><span>${t('Full name')}</span><input type="text" name="displayName" required></label><label class="field"><span>${t('Username')}</span><input type="text" name="username" required></label></div>
        <label class="field"><span>${t('Email')}</span><input type="email" name="email"></label>
        <div class="grid2"><label class="field"><span>${t('Temporary password')}</span><input type="text" name="password" required autocomplete="off"></label>
        <label class="field"><span>${t('Role')}</span><select name="role">${Object.entries(ROLE_LABEL).map(([k, l]) => html`<option value="${k}" ${k === 'member' ? 'selected' : ''}>${t(l)}</option>`)}</select></label></div>
        <label class="check"><input type="checkbox" name="mustChangePassword" checked> ${t('Ask them to choose their own password at first sign-in')}</label></form>`,
      actions: [{ label: t('Cancel'), value: () => null }, { label: t('Create'), kind: 'primary', value: async (root) => {
        const f = $('#nu', root);
        if (!f.reportValidity()) return false;
        try {
          return await api.post('/api/admin/users', formData(f));
        } catch (x) {
          mount($('.nu-err', root), html`<div class="err-list">${x.message}</div>`);
          return false;
        }
      } }],
    });
    if (r) {
      toast(t('Account created. Give them the temporary password through a safe channel.'));
      users(view, meta);
    }
  });
  on(view, 'click', '[data-more]', async (e, b) => {
    const u = list.find((x) => x.id === b.dataset.more);
    const local = u.source === 'local';
    const act = await modal({
      title: u.display_name,
      body: html`<p class="muted small">${u.username} · ${SOURCE(u.source)} · ${t('created {when}', { when: timeAgo(u.created_at) })}</p>
        ${local ? html`<label class="field"><span>${t('Set a new temporary password')}</span><div class="inline"><input type="text" id="np" autocomplete="off"><button class="btn flex-none" data-a="pw">${t('Set')}</button></div></label>` : html`<p class="small">${t('Name, email and password come from the directory.')}</p>`}
        ${local && u.mfa_enabled ? html`<p><button class="btn" data-a="mfa">${t('Reset two-factor authentication')}</button> <span class="small muted">${t('if they lost their phone')}</span></p>` : ''}
        ${u.source !== 'local' ? html`<label class="check"><input type="checkbox" id="idp-role" ${u.role_source === 'idp' ? 'checked' : ''}> ${t("Let the directory's group mappings set this person's role")}</label>` : ''}`,
      actions: [
        { label: u.disabled ? t('Enable account') : t('Disable account'), value: () => 'toggle' },
        { label: t('Delete'), kind: 'danger', value: () => 'delete' },
        { label: t('Close'), kind: 'primary', value: (root) => ($('#idp-role', root) ? { idp: $('#idp-role', root).checked } : null) },
      ],
      onMount(root, close) {
        on(root, 'click', '[data-a]', async (ev, btn) => {
          try {
            if (btn.dataset.a === 'pw') await api.post(`/api/admin/users/${u.id}/password`, { password: $('#np', root).value });
            if (btn.dataset.a === 'mfa') await api.put(`/api/admin/users/${u.id}`, { resetMfa: true });
            toast(btn.dataset.a === 'pw' ? t('Password set. They must change it at next sign-in.') : t('Two-factor authentication reset'));
            close(null);
          } catch (x) {
            toast(x.message, 'error');
          }
        });
      },
    });
    try {
      if (act === 'toggle') await api.put(`/api/admin/users/${u.id}`, { disabled: !u.disabled });
      if (act === 'delete' && (await confirmBox(t('Delete {name}? Their risks and comments stay, shown as "former user".', { name: u.display_name }), { okLabel: t('Delete'), danger: true }))) await api.del(`/api/admin/users/${u.id}`);
      if (act?.idp !== undefined && act.idp !== (u.role_source === 'idp')) await api.put(`/api/admin/users/${u.id}`, { role: u.role, roleFromDirectory: act.idp });
    } catch (x) {
      toast(x.message, 'error');
    }
    users(view, meta);
  });
  $('#new-group').addEventListener('click', () => groupModal(null, list, () => users(view, meta)));
  on(view, 'click', '[data-group]', (e, el) => groupModal(groups.find((g) => g.id === el.dataset.group), list, () => users(view, meta)));
}

async function groupModal(g, people, done) {
  const members = g ? await api.get(`/api/admin/groups/${g.id}/members`) : [];
  const r = await modal({
    title: g ? g.name : t('New group'),
    body: html`<form id="gf"><label class="field"><span>${t('Name')}</span><input type="text" name="name" value="${g?.name ?? ''}" required></label>
      <label class="field"><span>${t('Description')}</span><input type="text" name="description" value="${g?.description ?? ''}"></label></form>
      ${g ? html`<h3>${t('Members')}</h3><ul class="tasks">${members.map((m) => html`<li>${avatar(m.display_name, m.id, 'sm')}<div style="flex:1">${m.display_name}<span class="note">${m.source === 'manual' ? t('added by hand') : t('from directory')}</span></div><button class="btn btn-sm" data-rm="${m.id}">${t('Remove')}</button></li>`)}</ul>
        <div class="inline" style="margin-top:8px"><select id="add-m" aria-label="${t('Add a person…')}"><option value="">${t('Add a person…')}</option>${people.filter((p) => !members.some((m) => m.id === p.id)).map((p) => html`<option value="${p.id}">${p.display_name}</option>`)}</select><button class="btn flex-none" id="add-btn">${t('Add')}</button></div>` : ''}`,
    actions: [
      ...(g ? [{ label: t('Delete group'), kind: 'danger', value: () => 'delete' }] : []),
      { label: t('Cancel'), value: () => null },
      { label: t('Save'), kind: 'primary', value: (root) => ($('#gf', root).reportValidity() ? formData($('#gf', root)) : false) },
    ],
    onMount(root, close) {
      on(root, 'click', '[data-rm]', async (e, b) => {
        await api.del(`/api/admin/groups/${g.id}/members/${b.dataset.rm}`);
        close(null);
        groupModal(g, people, done);
      });
      $('#add-btn', root)?.addEventListener('click', async () => {
        const id = $('#add-m', root).value;
        if (!id) return;
        await api.post(`/api/admin/groups/${g.id}/members`, { userId: id });
        close(null);
        groupModal(g, people, done);
      });
    },
  });
  try {
    if (r === 'delete') {
      if (await confirmBox(t('Delete group "{name}"? Registers shared with it lose that access.', { name: g.name }), { okLabel: t('Delete'), danger: true })) await api.del(`/api/admin/groups/${g.id}`);
    } else if (r) {
      if (g) await api.put(`/api/admin/groups/${g.id}`, r);
      else await api.post('/api/admin/groups', r);
      toast(t('Group saved'));
    }
  } catch (x) {
    toast(x.message, 'error');
  }
  done();
}

// ---------- sign-in sources & security ----------
async function providers(view, meta) {
  const [list, sec, groups] = await Promise.all([api.get('/api/admin/providers'), api.get('/api/admin/security'), api.get('/api/admin/groups')]);
  mount(view, html`
    <div class="page-head"><div><h1>${t('Sign-in & directories')}</h1><p>${t("Connect your organization's identity provider so people sign in with the account they already have. Group memberships can set their CYPHER-Risk role and groups automatically.")}</p></div>
      <div class="actions"><button class="btn" data-new="ldap">+ LDAP / Active Directory</button><button class="btn" data-new="saml">+ SAML 2.0</button><button class="btn primary" data-new="oidc">+ ${t('Single sign-on (OpenID Connect)')}</button></div></div>
    <div class="note"><b>${t('Working without the internet.')}</b> ${t('LDAP / Active Directory, ADFS, Keycloak and other on-premises providers keep sign-in entirely on your network. Microsoft 365 (Entra ID) sign-in needs browsers and this server to reach login.microsoftonline.com. If your Microsoft 365 accounts are synchronized from on-premises Active Directory, connect that Active Directory over LDAP for the same accounts without internet access.')}</div>
    ${list.length
      ? html`<div class="cards" style="margin-bottom:22px">${list.map((p) => html`<div class="tile"><div class="card-head" style="margin:0"><h3>${p.name}</h3>${p.enabled ? html`<span class="tag green">${t('On')}</span>` : html`<span class="tag">${t('Off')}</span>`}</div>
          <div class="meta">${p.type === 'ldap' ? 'LDAP / Active Directory' : p.type === 'saml' ? 'SAML 2.0' : 'OpenID Connect'} · ${p.type === 'ldap' ? p.config.url : p.type === 'saml' ? p.config.idpEntityId : p.config.issuer}</div>
          <div class="small">${t.n(p.config.groupMappings?.length ?? 0, '{n} group mapping rule', '{n} group mapping rules')} · ${p.config.autoProvision ? t('new users: created as {role}', { role: ROLE_LABEL[p.config.defaultRole] ? t(ROLE_LABEL[p.config.defaultRole]) : p.config.defaultRole }) : t('new users: must exist first')}${p.config.requireGroup ? ` · ${t('only mapped groups may sign in')}` : ''}</div>
          ${p.type === 'oidc' ? html`<div class="small muted">${t('Redirect URI:')} <code>${meta.callbackBase}${p.id}/callback</code></div>` : p.type === 'saml' ? samlAddresses(meta, p) : ''}
          <div class="actions" style="margin-top:8px"><button class="btn btn-sm" data-edit="${p.id}">${t('Edit')}</button><button class="btn btn-sm" data-test="${p.id}">${t('Test')}</button></div></div>`)}</div>`
      : html`<div class="card empty"><h3>${t('No directory connected')}</h3><p>${t('People sign in with local CYPHER-Risk accounts only.')}</p></div>`}
    <div class="card" style="max-width:820px"><h2>${t('Security policy')}</h2>
      <form id="sec">
        <label class="check"><input type="checkbox" name="allowLocalLogin" ${sec.allowLocalLogin ? 'checked' : ''}> <span>${t('Allow local CYPHER-Risk accounts to sign in')}<div class="help">${t('Turn off once everyone uses the directory or single sign-on. Administrators should keep a working way in.')}</div></span></label>
        <label class="check"><input type="checkbox" name="requireMfaForLocal" ${sec.requireMfaForLocal ? 'checked' : ''}> <span>${t('Require two-factor authentication for local accounts')}<div class="help">${t("Directory and SSO accounts follow your identity provider's own MFA policy.")}</div></span></label>
        <label class="field"><span>${t('Who finds whom')}</span><select name="directory"><option value="shared" ${sec.directory === 'shared' ? 'selected' : ''}>${t('People find those who share a register or a group with them')}</option><option value="everyone" ${sec.directory === 'everyone' ? 'selected' : ''}>${t('Everyone finds everyone')}</option></select>
          <div class="help">${t('Applies to names, email addresses, groups and custom methodologies. Keep the first choice when several clients or separate departments use this installation, with one group for each. Administrators and auditors see everything.')}</div></label>
        <label class="field"><span>${t('Who may create access tokens')}</span><select name="apiTokens">${Object.entries(TOKEN_MODES).map(([k, l]) => html`<option value="${k}" ${sec.apiTokens === k ? 'selected' : ''}>${t(l)}</option>`)}</select>
          <div class="help">${t('Tokens let scripts and other tools use CYPHER-Risk in the name of a person. A change here applies at once to the tokens that exist.')} <a href="#/api">${t('How it works')}</a></div></label>
        <div class="grid2">
          <label class="field"><span>${t('Session lifetime (hours)')}</span><input type="number" name="sessionHours" min="1" max="720" value="${sec.sessionHours}"></label>
          <label class="field"><span>${t('Sign out after inactivity (minutes)')}</span><input type="number" name="idleMinutes" min="5" max="1440" value="${sec.idleMinutes}"></label>
          <label class="field"><span>${t('Failed attempts before lockout')}</span><input type="number" name="maxFailedLogins" min="3" max="20" value="${sec.maxFailedLogins}"></label>
          <label class="field"><span>${t('Lockout duration (minutes)')}</span><input type="number" name="lockoutMinutes" min="1" max="1440" value="${sec.lockoutMinutes}"></label>
        </div>
        <button class="btn primary">${t('Save policy')}</button>
      </form></div>
    <div class="card" id="all-tokens"></div>`);
  allTokensCard($('#all-tokens'));
  $('#sec').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api.put('/api/admin/security', formData(e.target));
    toast(t('Security policy saved'));
  });
  const reload = () => providers(view, meta);
  on(view, 'click', '[data-new]', (e, b) => providerModal(b.dataset.new, null, meta, groups, reload));
  on(view, 'click', '[data-edit]', (e, b) => providerModal(null, list.find((p) => p.id === b.dataset.edit), meta, groups, reload));
  on(view, 'click', '[data-test]', (e, b) => testProvider(list.find((p) => p.id === b.dataset.test)));
}

function mappingRows(maps, groups) {
  return html`${maps.map((m) => html`<tr><td><input type="text" data-map="match" value="${m.match}" placeholder="CN=GRC-Managers,OU=Groups,DC=corp,DC=local"></td>
    <td><select data-map="role"><option value="">—</option>${Object.entries(ROLE_LABEL).map(([k, l]) => html`<option value="${k}" ${m.role === k ? 'selected' : ''}>${t(l)}</option>`)}</select></td>
    <td><select data-map="groupId"><option value="">—</option>${groups.map((g) => html`<option value="${g.id}" ${m.groupId === g.id ? 'selected' : ''}>${g.name}</option>`)}</select></td>
    <td><button type="button" class="icon-btn" data-delmap title="${t('Remove')}" aria-label="${t('Remove')}">✕</button></td></tr>`)}`;
}

// What the administrator of the sign-in service needs to know about CYPHER-Risk.
const samlAddresses = (meta, p) => html`<div class="small muted">${t('Identifier (entity ID):')} <code>${p.config.spEntityId || `${meta.samlBase}${p.id}/metadata`}</code><br>${t('Reply URL (ACS):')} <code>${meta.samlBase}${p.id}/acs</code><br>${t('Metadata:')} <a href="${meta.samlBase}${p.id}/metadata">${t('download')}</a></div>`;

async function providerModal(type, p, meta, groups, done) {
  type = p?.type ?? type;
  const c = p?.config ?? {};
  const presets = { ldap: meta.ldapPresets, oidc: meta.oidcPresets, saml: meta.samlPresets }[type];
  const a = c.attributes ?? {};
  const cl = c.claims ?? {};
  const ldapForm = html`
    <div class="grid2"><label class="field"><span>${t('Directory URL')}</span><input type="text" name="url" value="${c.url ?? ''}" placeholder="ldaps://dc01.corp.local:636" required><div class="help">${t('ldaps:// (port 636) encrypts the connection. With ldap:// (389), tick StartTLS.')}</div></label>
      <label class="field"><span>${t('Base DN (where to look for users)')}</span><input type="text" name="baseDn" value="${c.baseDn ?? ''}" required></label></div>
    <div class="grid2"><label class="check"><input type="checkbox" name="startTls" ${c.startTls ? 'checked' : ''}> ${t('Use StartTLS on ldap://')}</label><label class="check"><input type="checkbox" name="rejectUnauthorized" ${c.rejectUnauthorized !== false ? 'checked' : ''}> ${t('Verify the server certificate')}</label></div>
    <label class="field"><span>${t('Your CA certificate (PEM, optional)')}</span><textarea name="caCert" rows="2" placeholder="-----BEGIN CERTIFICATE-----">${c.caCert ?? ''}</textarea><div class="help">${t('Needed if your domain controllers use certificates from an internal certificate authority.')}</div></label>
    <div class="grid2"><label class="field"><span>${t('Service account DN')}</span><input type="text" name="bindDn" value="${c.bindDn ?? ''}"><div class="help">${t('A read-only account used to find users. Leave empty for anonymous search.')}</div></label>
      <label class="field"><span>${t('Service account password')}</span><input type="password" name="bindPassword" value="${c.bindPassword ?? ''}" autocomplete="new-password"></label></div>
    <label class="field"><span>${t('User filter')}</span><input type="text" name="userFilter" value="${c.userFilter ?? ''}" required><div class="help">${t('{username} is replaced by what the person types (safely escaped).', { username: '{username}' })}</div></label>
    <div class="grid3"><label class="field"><span>${t('Username attribute')}</span><input type="text" name="a.username" value="${a.username ?? ''}"></label><label class="field"><span>${t('Email attribute')}</span><input type="text" name="a.email" value="${a.email ?? ''}"></label><label class="field"><span>${t('Name attribute')}</span><input type="text" name="a.displayName" value="${a.displayName ?? ''}"></label>
      <label class="field"><span>${t('Groups attribute')}</span><input type="text" name="a.groups" value="${a.groups ?? ''}"></label><label class="field"><span>${t('Unique ID attribute')}</span><input type="text" name="a.id" value="${a.id ?? ''}"></label><label class="field"><span>${t('Timeout (seconds)')}</span><input type="number" name="timeoutSec" value="${c.timeoutSec ?? 10}"></label></div>
    <label class="check"><input type="checkbox" name="nestedGroups" ${c.nestedGroups ? 'checked' : ''}> ${t('Include nested groups (Active Directory)')}</label>`;
  const oidcForm = html`
    <div class="note small preset-note">${presets[c.preset ?? 'generic']?.note ? t(presets[c.preset ?? 'generic'].note) : ''}</div>
    <label class="field"><span>${t('Issuer URL')}</span><input type="text" name="issuer" value="${c.issuer ?? ''}" required><div class="help">${t('CYPHER-Risk reads <issuer>/.well-known/openid-configuration.')}</div></label>
    <div class="grid2"><label class="field"><span>${t('Client (application) ID')}</span><input type="text" name="clientId" value="${c.clientId ?? ''}" required></label>
      <label class="field"><span>${t('Client secret')}</span><input type="password" name="clientSecret" value="${c.clientSecret ?? ''}" autocomplete="new-password"></label></div>
    <div class="grid3"><label class="field"><span>${t('Scopes')}</span><input type="text" name="scopes" value="${c.scopes ?? 'openid profile email'}"></label>
      <label class="field"><span>${t('Client authentication')}</span><select name="tokenAuthMethod"><option value="client_secret_post">${t('Secret in body')}</option><option value="client_secret_basic" ${c.tokenAuthMethod === 'client_secret_basic' ? 'selected' : ''}>HTTP Basic</option></select></label>
      <label class="field"><span>${t('Prompt')}</span><select name="prompt">${['', 'select_account', 'login', 'consent'].map((x) => html`<option value="${x}" ${c.prompt === x ? 'selected' : ''}>${x || t('default')}</option>`)}</select></label></div>
    <div class="grid2"><label class="field"><span>${t('Button label')}</span><input type="text" name="buttonLabel" value="${c.buttonLabel ?? ''}" placeholder="${t('Sign in with Microsoft')}"></label><label class="field"><span>${t('Domain hint (optional)')}</span><input type="text" name="domainHint" value="${c.domainHint ?? ''}"></label></div>
    <div class="grid3"><label class="field"><span>${t('Username claim')}</span><input type="text" name="cl.username" value="${cl.username ?? ''}"></label><label class="field"><span>${t('Email claim')}</span><input type="text" name="cl.email" value="${cl.email ?? ''}"></label><label class="field"><span>${t('Name claim')}</span><input type="text" name="cl.name" value="${cl.name ?? ''}"></label></div>
    <label class="field"><span>${t('Groups claim')}</span><input type="text" name="cl.groups" value="${cl.groups ?? ''}"><div class="help">${t('Entra ID sends group Object IDs in "groups", and app roles in "roles" (map them as role:RoleName).')}</div></label>
    <div class="help">${t('Redirect URI to register at your provider:')} <code>${meta.callbackBase}${p ? p.id : t('<shown after saving>')}/callback</code></div>`;
  const samlForm = html`
    <div class="note small preset-note"></div>
    <label class="field"><span>${t('Metadata of the provider (XML)')}</span><textarea name="metadata" rows="4" placeholder="<EntityDescriptor …>" spellcheck="false"></textarea><div class="help">${t('Paste the federation metadata file of your provider: it fills the address, the identifier and the certificate. Paste it again when the provider changes its certificate.')}</div></label>
    <details ${p ? 'open' : ''}><summary>${t('Or enter the values by hand')}</summary>
      <label class="field"><span>${t('Sign-in address (HTTP-Redirect)')}</span><input type="text" name="ssoUrl" value="${c.ssoUrl ?? ''}"></label>
      <label class="field"><span>${t('Identifier of the provider (entity ID)')}</span><input type="text" name="idpEntityId" value="${c.idpEntityId ?? ''}"></label>
      <label class="field"><span>${t('Signing certificate (PEM)')}</span><textarea name="certificates" rows="3" spellcheck="false">${c.certificates ?? ''}</textarea></label>
      <label class="field"><span>${t('Identifier of CYPHER-Risk (optional)')}</span><input type="text" name="spEntityId" value="${c.spEntityId ?? ''}"><div class="help">${t('Leave empty to use the metadata address.')}</div></label></details>
    <div class="grid2" style="margin-top:10px">${[['username', t('Username attribute')], ['email', t('Email attribute')], ['name', t('Name attribute')], ['groups', t('Groups attribute')], ['id', t('Unique ID attribute')]].map(([k, l]) => html`<label class="field"><span>${l}</span><input type="text" name="cl.${k}" value="${cl[k] ?? ''}" ${k === 'id' ? html`placeholder="Name ID"` : ''}></label>`)}</div>
    ${p ? samlAddresses(meta, p) : html`<div class="help">${t('The addresses to enter at your provider are shown after saving.')}</div>`}`;
  const r = await modal({
    title: p ? t('Edit {name}', { name: p.name }) : type === 'ldap' ? t('Connect LDAP / Active Directory') : type === 'saml' ? t('Connect single sign-on (SAML 2.0)') : t('Connect single sign-on (OpenID Connect)'),
    wide: true,
    body: html`<form id="pf"><div class="pf-err"></div>
      <div class="grid2"><label class="field"><span>${t('Template')}</span><select id="preset"><option value="">—</option>${Object.entries(presets).map(([k, v]) => html`<option value="${k}">${t(v.label)}</option>`)}</select><div class="help">${t('Fills typical values for your product.')}</div></label>
        <label class="field"><span>${t('Display name')}</span><input type="text" name="name" value="${p?.name ?? ''}" required placeholder="${type === 'ldap' ? t('Corporate directory') : 'Microsoft 365'}"></label></div>
      ${{ ldap: ldapForm, oidc: oidcForm, saml: samlForm }[type]}
      <h3 style="margin-top:12px">${t('Who can sign in, and with which role')}</h3>
      <div class="grid2"><label class="check"><input type="checkbox" name="autoProvision" ${c.autoProvision !== false ? 'checked' : ''}> ${t('Create CYPHER-Risk accounts at first sign-in')}</label>
        <label class="field"><span>${t('Role for new accounts')}</span><select name="defaultRole">${Object.entries(ROLE_LABEL).map(([k, l]) => html`<option value="${k}" ${(c.defaultRole ?? 'member') === k ? 'selected' : ''}>${t(l)}</option>`)}</select></label>
        <label class="check"><input type="checkbox" name="requireGroup" ${c.requireGroup ? 'checked' : ''}> ${t('Only people in a mapped group may sign in')}</label>
        <label class="check ${type === 'saml' ? 'hidden' : ''}"><input type="checkbox" name="linkByEmail" ${c.linkByEmail ? 'checked' : ''}> <span>${t('Link by verified email address')}<div class="help">${t('For accounts restored from a backup: the first person with the same address, confirmed by the provider, gets the account. Accounts already in use are never linked.')}</div></span></label></div>
      <div class="field-label">${t('Group mapping rules')}</div>
      <table class="data"><thead><tr><th>${t('Directory group (DN, name or ID)')}</th><th>${t('CYPHER-Risk role')}</th><th>${t('CYPHER-Risk group')}</th><th></th></tr></thead><tbody id="maps">${mappingRows(c.groupMappings ?? [], groups)}</tbody></table>
      <button type="button" class="btn btn-sm" id="add-map" style="margin-top:6px">+ ${t('Add rule')}</button>
      <p class="help">${t('When several rules match, the highest role wins. Roles set by hand on the People page are kept unless you let the directory manage them.')}</p>
      <label class="check" style="margin-top:10px"><input type="checkbox" name="enabled" ${p?.enabled !== false ? 'checked' : ''}> ${t('Enabled')}</label></form>`,
    actions: [
      ...(p ? [{ label: t('Delete'), kind: 'danger', value: () => 'delete' }] : []),
      { label: t('Cancel'), value: () => null },
      { label: t('Save'), kind: 'primary', value: async (root) => {
        const f = $('#pf', root);
        if (!f.reportValidity()) return false;
        const d = formData(f);
        const config = {};
        for (const [k, v] of Object.entries(d)) {
          if (k === 'name' || k === 'enabled') continue;
          if (k.startsWith('a.')) (config.attributes ??= {})[k.slice(2)] = v;
          else if (k.startsWith('cl.')) (config.claims ??= {})[k.slice(3)] = v;
          else config[k] = v;
        }
        config.groupMappings = $$('#maps tr', root).map((tr) => ({ match: $('[data-map=match]', tr).value, role: $('[data-map=role]', tr).value, groupId: $('[data-map=groupId]', tr).value }));
        try {
          return p ? await api.put(`/api/admin/providers/${p.id}`, { name: d.name, enabled: d.enabled, config }) : await api.post('/api/admin/providers', { type, name: d.name, enabled: d.enabled, config });
        } catch (x) {
          mount($('.pf-err', root), html`<div class="err-list">${x.message}</div>`);
          root.querySelector('.modal-body').scrollTop = 0;
          return false;
        }
      } },
    ],
    onMount(root) {
      $('#add-map', root).addEventListener('click', () => $('#maps', root).insertAdjacentHTML('beforeend', String(mappingRows([{ match: '', role: '', groupId: '' }], groups))));
      on(root, 'click', '[data-delmap]', (e, b) => b.closest('tr').remove());
      $('#preset', root).addEventListener('change', (e) => {
        const pr = presets[e.target.value];
        if (!pr) return;
        const f = $('#pf', root);
        const set = (n, v) => {
          const el = f.elements[n];
          if (!el || v === undefined) return;
          if (el.type === 'checkbox') el.checked = Boolean(v);
          else el.value = v;
        };
        for (const [k, v] of Object.entries(pr)) if (typeof v !== 'object') set(k, v);
        for (const [k, v] of Object.entries(pr.attributes ?? {})) set(`a.${k}`, v);
        for (const [k, v] of Object.entries(pr.claims ?? {})) set(`cl.${k}`, v);
        if (!f.name.value) f.name.value = t(pr.label).replace(/ \(.*\)$/, '');
        const note = $('.preset-note', root);
        if (note) note.textContent = pr.note ? t(pr.note) : '';
      });
    },
  });
  if (r === 'delete') {
    if (await confirmBox(t('Remove "{name}"? People who signed in through it keep their CYPHER-Risk accounts but can no longer sign in this way.', { name: p.name }), { okLabel: t('Remove'), danger: true })) await api.del(`/api/admin/providers/${p.id}`);
  } else if (r?.id) {
    toast(t('Saved. Use Test to check the connection.'));
    if (r.type === 'saml' && !p) await modal({ title: t('One more step'), wide: true, body: html`<p>${t('Enter these addresses at your provider, or import the metadata file there:')}</p>${samlAddresses(meta, r)}`, actions: [{ label: t('Done'), kind: 'primary', value: () => true }] });
    if (r.type === 'oidc' && !p) await modal({ title: t('One more step'), body: html`<p>${t("Register this redirect URI in your identity provider's application settings:")}</p><div class="secret" style="font-size:13px">${meta.callbackBase}${r.id}/callback</div>`, actions: [{ label: t('Done'), kind: 'primary', value: () => true }] });
  }
  done();
}

async function testProvider(p) {
  const body = p.type === 'ldap'
    ? html`<p class="muted">${t("Without credentials, CYPHER-Risk checks it can reach the directory and that the service account can search. With a test person's username and password, it signs them in and lists their groups (nothing is saved).")}</p>
      <div class="grid2"><label class="field"><span>${t('Username (optional)')}</span><input type="text" id="tu"></label><label class="field"><span>${t('Password (optional)')}</span><input type="password" id="tp" autocomplete="off"></label></div><div id="tr"></div>`
    : p.type === 'saml' ? html`<p class="muted">${t('CYPHER-Risk checks the settings and the signing certificate.')}</p><div id="tr"></div>`
    : html`<p class="muted">${t("CYPHER-Risk reads the provider's discovery document and signing keys. To test a full sign-in, sign out and use the sign-in button.")}</p><div id="tr"></div>`;
  await modal({
    title: t('Test {name}', { name: p.name }),
    body,
    actions: [{ label: t('Close'), value: () => null }, { label: t('Run test'), kind: 'primary', value: async (root) => {
      mount($('#tr', root), html`<p class="muted">${t('Testing…')}</p>`);
      const r = await api.post(`/api/admin/providers/${p.id}/test`, { username: $('#tu', root)?.value, password: $('#tp', root)?.value });
      mount($('#tr', root), html`<div class="${r.ok ? 'note' : 'err-list'}">${r.ok ? '✓ ' : '✗ '}${r.message}${r.groups?.length ? html`<ul class="small">${r.groups.map((g) => html`<li><code>${g}</code></li>`)}</ul>` : ''}</div>`);
      return false;
    } }],
  });
}

// ---------- access map ----------
async function access(view, meta) {
  const [users, groups, provs, regs] = await Promise.all([api.get('/api/admin/users'), api.get('/api/admin/groups'), api.get('/api/admin/providers'), api.get('/api/registers')]);
  const full = await Promise.all(regs.map((r) => api.get(`/api/registers/${r.id}/members`).then((members) => ({ ...r, members }))));
  const gname = (id) => groups.find((g) => g.id === id)?.name ?? '?';
  const regRole = (role) => (meta?.registerRoles?.[role]?.label ? t(meta.registerRoles[role].label) : role);
  const tree = {
    id: 'acc',
    label: t('Who can access what'),
    children: [
      {
        id: 'src', label: t('Sign-in sources'), children: [
          { id: 'src-local', label: t('Local accounts ({n})', { n: users.filter((u) => u.source === 'local').length }), status: 'info' },
          ...provs.map((p) => ({ id: `src-${p.id}`, label: `${p.name} (${users.filter((u) => u.source === `${p.type}:${p.id}`).length})`, status: p.enabled ? 'done' : 'todo', note: p.type === 'ldap' ? p.config.url : p.config.issuer, href: '#/admin/providers',
            children: (p.config.groupMappings ?? []).map((m, i) => ({ id: `map-${p.id}-${i}`, label: `${m.match.slice(0, 40)} → ${[m.role && ROLE_LABEL[m.role] && t(ROLE_LABEL[m.role]), m.groupId && gname(m.groupId)].filter(Boolean).join(' + ')}` })) })),
        ],
      },
      { id: 'roles', label: t('Global roles'), children: Object.entries(ROLE_LABEL).map(([k, l]) => ({ id: `role-${k}`, label: `${t(l)} (${users.filter((u) => u.role === k && !u.disabled).length})`, collapsed: true, children: users.filter((u) => u.role === k && !u.disabled).map((u) => ({ id: `ru-${u.id}`, label: u.display_name })) })) },
      { id: 'groups', label: t('Groups'), href: '#/admin/users', children: groups.map((g) => ({ id: `g-${g.id}`, label: `${g.name} (${g.member_count})`, children: full.filter((r) => r.members.some((m) => m.principal_id === g.id)).map((r) => ({ id: `gr-${g.id}-${r.id}`, label: `${r.name} · ${regRole(r.members.find((m) => m.principal_id === g.id).role)}`, href: `#/registers/${r.id}?view=people` })) })) },
      { id: 'regs', label: t('Registers'), children: full.map((r) => ({ id: `r-${r.id}`, label: r.name, href: `#/registers/${r.id}?view=people`, collapsed: full.length > 3, children: r.members.map((m) => ({ id: `rm-${r.id}-${m.principal_id}`, label: `${m.principal_type === 'group' ? '👥 ' : ''}${m.name} · ${regRole(m.role)}` })) })) },
    ],
  };
  mount(view, html`<div class="page-head"><div><h1>${t('Access map')}</h1><p>${t('How people get in, which role they hold, and which registers they can open: directly or through a group. Click a branch to manage it.')}</p></div></div>
    <div class="card" style="padding:12px"><div id="mm"></div></div>`);
  mapInto($('#mm'), tree, { title: t('Access map'), key: 'access', height: 640 });
}

// ---------- branding ----------
const DEFAULT_TITLE = N_('Risk Assessment Report');
async function branding(view) {
  const b = await getBranding(true);
  mount(view, html`<div class="page-head"><div><h1>${t('Branding')}</h1><p>${t("Your organization's identity on the sign-in page, in the application and on every report.")}</p></div></div>
    <div class="split"><form id="bf" class="card">
      <div class="grid2"><label class="field"><span>${t('Organization name')}</span><input type="text" name="orgName" value="${b.orgName}"></label>
        <label class="field"><span>${t('Report title')}</span><input type="text" name="reportTitle" value="${b.reportTitle === DEFAULT_TITLE ? t(DEFAULT_TITLE) : b.reportTitle}"></label></div>
      <label class="field"><span>${t('Logo')}</span><div class="inline"><input type="file" id="logo-file" accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif"><button type="button" class="btn flex-none" id="logo-clear">${t('Remove')}</button></div><div class="help">${t('PNG, JPEG, SVG or WebP, up to 1 MB. Stored inside CYPHER-Risk; nothing is loaded from the internet.')}</div></label>
      <div class="grid3"><label class="field"><span>${t('Primary color')}</span><input type="color" name="primaryColor" value="${b.primaryColor}"></label><label class="field"><span>${t('Accent color')}</span><input type="color" name="accentColor" value="${b.accentColor}"></label>
        <label class="field"><span>${t('Report font')}</span><select name="font">${[['sans', t('Sans-serif (Segoe UI / Helvetica)')], ['serif', t('Serif (Georgia)')], ['humanist', t('Humanist (Calibri)')], ['mono', t('Monospace')]].map(([k, l]) => html`<option value="${k}" ${b.font === k ? 'selected' : ''}>${l}</option>`)}</select></label></div>
      <label class="field"><span>${t('Menu colors')}</span><select name="menuStyle">${[['cool', t('Light and quiet (recommended)')], ['brand', t('Your primary color')]].map(([k, l]) => html`<option value="${k}" ${(b.menuStyle ?? 'cool') === k ? 'selected' : ''}>${l}</option>`)}</select><div class="help">${t('The reports and the sign-in page keep your colors either way.')}</div></label>
      <div class="grid2"><label class="field"><span>${t('Classification marking')}</span><input type="text" name="classification" value="${b.classification}" placeholder="${t('CONFIDENTIAL')}"></label>
        <label class="field"><span>${t('Prepared by')}</span><input type="text" name="preparedBy" value="${b.preparedBy}" placeholder="${t('Risk Management Office')}"></label></div>
      <label class="field"><span>${t('Footer text')}</span><input type="text" name="footer" value="${b.footer}"></label>
      <label class="field"><span>${t('Default language')}</span><select name="defaultLang">${[['auto', t("Each person's browser language")], ['en', 'English'], ['fr', 'Français']].map(([k, l]) => html`<option value="${k}" ${(b.defaultLang ?? 'auto') === k ? 'selected' : ''}>${l}</option>`)}</select><div class="help">${t("Sets the language for new visitors and for people who haven't chosen one. Everyone can still switch with the EN | FR buttons.")}</div></label>
      <label class="check"><input type="checkbox" name="showPoweredBy" ${b.showPoweredBy ? 'checked' : ''}> ${t('Show "Produced with CYPHER-Risk" on reports')}</label>
      <button class="btn primary">${t('Save branding')}</button></form>
      <div class="card sticky"><h3>${t('Preview')}</h3><div id="pv"></div></div></div>`);
  let logo = b.logo;
  const preview = () => {
    const d = formData($('#bf'));
    mount($('#pv'), html`<div style="border:1px solid var(--line);border-radius:6px;overflow:hidden;font-family:${{ serif: 'Georgia,serif', humanist: 'Calibri,sans-serif', mono: 'Consolas,monospace' }[d.font] ?? 'inherit'}">
      <div style="height:6px;background:${d.accentColor}"></div><div style="padding:16px">${logo ? html`<img src="${logo}" alt="" style="max-height:48px;max-width:160px">` : ''}
      <div style="color:${d.primaryColor};font-weight:600;margin-top:10px">${d.orgName || t('Your organization')}</div>
      <div style="color:${d.primaryColor};font-size:20px;font-weight:700;margin:14px 0 4px">${d.reportTitle || t('Risk Assessment Report')}</div>
      <div class="small muted">${d.preparedBy}</div>${d.classification ? html`<div style="margin-top:10px;display:inline-block;border:1px solid ${d.primaryColor};color:${d.primaryColor};padding:1px 8px;font-size:11px;font-weight:700">${d.classification}</div>` : ''}</div></div>`);
  };
  $('#bf').addEventListener('input', preview);
  $('#logo-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 1_000_000) return toast(t('The logo must be under 1 MB'), 'error');
    const rd = new FileReader();
    rd.onload = () => {
      logo = rd.result;
      preview();
    };
    rd.readAsDataURL(file);
  });
  $('#logo-clear').addEventListener('click', () => {
    logo = '';
    $('#logo-file').value = '';
    preview();
  });
  $('#bf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    // The default title stays the default, so that each report shows it in its own language.
    if (d.reportTitle === t(DEFAULT_TITLE)) d.reportTitle = DEFAULT_TITLE;
    await api.put('/api/settings/branding', { ...d, logo });
    await getBranding(true);
    toast(t('Branding saved. Reports use it from now on.'));
  });
  preview();
}

// ---------- AI ----------
async function ai(view) {
  const [{ settings: s, providers: P }, log] = await Promise.all([api.get('/api/settings/ai'), api.get('/api/ai/log')]);
  // The fields of one connection; those of the second one start with "second.".
  const fields = (c, at = '') => html`
        <label class="field"><span>${t('Endpoint URL')}</span><input type="text" name="${at}baseUrl" value="${c.baseUrl}"><div class="help">${t('e.g. {examples}', { examples: 'http://localhost:11434/v1 (Ollama), http://localhost:1234/v1 (LM Studio), https://api.anthropic.com' })}</div></label>
        <div class="grid2"><label class="field"><span>${t('Model')}</span><input type="text" name="${at}model" value="${c.model}"></label>
          <label class="field"><span>${t('Timeout (seconds)')}</span><input type="number" name="${at}timeoutSec" value="${c.timeoutSec ?? 180}"></label></div>
        <label class="field"><span>${t('API key')} ${c.hasApiKey ? html`<span class="tag green">${t('stored')}</span>` : ''}</span><input type="password" name="${at}apiKey" placeholder="${c.hasApiKey ? t('Leave empty to keep the stored key') : t('Not needed for most local servers')}" autocomplete="new-password"><div class="help">${t('Stored on this server only, never shown again, and masked in previews and logs.')}</div></label>
        ${c.hasApiKey ? html`<label class="check"><input type="checkbox" name="${at}clearApiKey"> ${t('Remove the stored key')}</label>` : ''}
        <label class="check" data-claude="${at}"><input type="checkbox" name="${at}refusalFallback" ${c.refusalFallback !== false ? 'checked' : ''}> ${t('If Claude declines a request, retry automatically on a fallback model (Anthropic only)')}</label>`;
  const two = s.second ?? { provider: 'none', baseUrl: '', model: '' };
  const choices = (c, none) => Object.entries(P).map(([k, v]) => html`<option value="${k}" ${c.provider === k ? 'selected' : ''}>${k === 'none' && none ? none : t(v.label)}</option>`);
  mount(view, html`<div class="page-head"><div><h1>${t('AI assistant')}</h1><p>${t('Connect your own AI for the assistant on the right of every page, its agents and the AI buttons. Off by default. Nothing is sent until someone asks, and every call is logged below.')}</p></div></div>
    <div class="split"><form id="af" class="card">
      <label class="field"><span>${t('Provider')}</span><select name="provider">${choices(s)}</select>
        <div class="help">${t('For fully local AI, run Ollama, LM Studio or vLLM on your network and choose "OpenAI-compatible".')}</div></label>
      <div class="ai-on">
        ${fields(s)}
        <div class="ai-second"><label class="field"><span>${t('Second AI (optional)')}</span><select name="second.provider">${choices(two, t('None'))}</select>
          <div class="help">${t('For example Claude next to an AI on your own network. People choose in the assistant which one answers. The one on your network answers unless they choose the other, and nothing moves from one to the other by itself.')}</div></label>
          <div class="ai-two">${fields(two, 'second.')}</div></div>
        <label class="field"><span>${t('What the assistant may read')}</span><select name="scope"><option value="page" ${s.scope === 'all' ? '' : 'selected'}>${t('Only the page that is open')}</option><option value="all" ${s.scope === 'all' ? 'selected' : ''}>${t('Every register and supplier the person can open')}</option></select>
          <div class="help">${t('With the second choice people can ask about several registers at once, and more data goes to the AI provider.')}</div></label>
        <fieldset class="field" style="border:0;padding:0;margin:0 0 14px"><legend class="field-label" style="padding:0">${t('Agents people can start')}</legend>${AGENTS.map((a) => html`<label class="check"><input type="checkbox" data-agent-on="${a.id}" ${s.agentsOff?.includes(a.id) ? '' : 'checked'}><span><b>${t(a.name)}</b><br><span class="small muted">${t(a.about)}</span></span></label>`)}</fieldset>
      </div>
      <div class="actions"><button class="btn primary">${t('Save')}</button><button type="button" class="btn" data-ai-test="main">${t('Test connection')}</button>${s.second ? html`<button type="button" class="btn" data-ai-test="second">${t('Test the second AI')}</button>` : ''}<button type="button" class="btn" id="ai-preview">${t('Show what would be sent')}</button></div>
      <div id="ai-out" style="margin-top:12px"></div></form>
      <div class="card"><h3>${t('What is sent')}</h3><p class="small">${t("An AI button sends the register's name, description and scope, the methodology's fields and options, and the titles or fields of the risk concerned. The assistant and its agents send the page that is open, such as a register with its risks and the assets they concern, a risk or a supplier, and the other registers and suppliers only if you allow it. Never passwords, comments or the names of your users, unless someone wrote a name in a text.")}</p><p class="small">${t('Agents only prepare proposals. A person picks what to keep, and it is saved with that person’s rights.')}</p><p class="small muted">${t('Using a cloud AI provider sends that data to it, under your agreement with that provider. Local providers keep everything on your network.')}</p></div></div>
    <div class="card"><h2>${t('AI call log')}</h2>${log.length ? html`<div class="table-wrap"><table class="data"><thead><tr><th>${t('When')}</th><th>${t('Who')}</th><th>${t('Purpose')}</th><th>${t('Model')}</th><th>${t('Result')}</th><th>${t('Time')}</th></tr></thead><tbody>${log.map((l) => html`<tr><td class="small nowrap">${timeAgo(l.at)}</td><td class="small">${l.user_name ?? ''}</td><td class="small">${l.purpose}</td><td class="small">${l.provider} · ${l.model}</td><td>${l.ok ? html`<span class="tag green">${t('ok')}</span>` : html`<span class="tag red" title="${l.response}">${t('failed')}</span>`}</td><td class="small">${t('{s} s', { s: t.num(l.ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}</td></tr>`)}</tbody></table></div>` : html`<p class="muted small">${t('No AI calls yet.')}</p>`}</div>`);
  const f = $('#af');
  const sync = () => {
    $('.ai-on').classList.toggle('hidden', f.provider.value === 'none');
    $('.ai-two').classList.toggle('hidden', f['second.provider'].value === 'none');
    for (const x of $$('[data-claude]', f)) x.classList.toggle('hidden', f[`${x.dataset.claude}provider`].value !== 'anthropic');
  };
  for (const at of ['', 'second.']) {
    f[`${at}provider`].addEventListener('change', () => {
      const def = P[f[`${at}provider`].value]?.defaults;
      if (def) {
        f[`${at}baseUrl`].value = def.baseUrl;
        f[`${at}model`].value = def.model;
      }
      sync();
    });
  }
  sync();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mine = {};
    const theirs = {};
    for (const [k, v] of Object.entries(formData(f))) {
      if (k.startsWith('second.')) theirs[k.slice(7)] = v;
      else mine[k] = v;
    }
    try {
      const saved = await api.put('/api/settings/ai', { ...mine, second: theirs, agentsOff: $$('[data-agent-on]:not(:checked)', f).map((x) => x.dataset.agentOn) });
      toast(saved.keyRemoved ? t('Saved. The address changed, so the saved API key was removed: enter the key for the new one.') : t('AI settings saved'), saved.keyRemoved ? 'info' : undefined);
      ai(view);
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  const test = async (b) => {
    mount($('#ai-out'), html`<p class="muted">${t('Contacting the AI provider…')}</p>`);
    try {
      const { result } = await api.post('/api/ai/run', { purpose: 'testConnection', ai: b.dataset.aiTest });
      mount($('#ai-out'), html`<div class="note">✓ ${t('The AI replied: "{reply}"', { reply: String(result).slice(0, 200) })}</div>`);
    } catch (x) {
      mount($('#ai-out'), html`<div class="err-list">✗ ${x.message}</div>`);
    }
  };
  for (const b of $$('[data-ai-test]', f)) b.addEventListener('click', () => test(b));
  $('#ai-preview').addEventListener('click', async () => {
    try {
      const r = await api.post('/api/ai/preview', { purpose: 'testConnection' });
      mount($('#ai-out'), html`<div class="field-label">POST ${r.url}</div><pre class="mono small" style="background:#f4f6f9;padding:10px;border-radius:6px;overflow:auto;max-height:300px">${JSON.stringify({ headers: r.headers, body: r.body }, null, 2)}</pre>`);
    } catch (x) {
      mount($('#ai-out'), html`<div class="err-list">${x.message}</div>`);
    }
  });
}

// ---------- email ----------
async function mail(view) {
  const [s, rem] = await Promise.all([api.get('/api/admin/mail'), api.get('/api/settings/reminders')]);
  const SEC = { starttls: t('STARTTLS (usually port 587)'), tls: t('TLS from the start (usually port 465)'), none: t('None (port 25, internal relay only)') };
  mount(view, html`<div class="page-head"><div><h1>${t('Email notifications')}</h1><p>${t('Send notifications by email through your own mail server (Exchange, Postfix, Microsoft 365 or Google Workspace SMTP relay…). People receive the same alerts as in CYPHER-Risk: assignments, mentions, comments, shared registers and new vulnerabilities on their risks. Each person can turn emails off in their account.')}</p></div></div>
    <div class="split"><form id="mf" class="card" autocomplete="off">
      <label class="check"><input type="checkbox" name="enabled" ${s.enabled ? 'checked' : ''}> <b>${t('Send notifications by email')}</b></label>
      <div class="grid2" style="margin-top:12px"><label class="field"><span>${t('Mail server')}</span><input type="text" name="host" value="${s.host}" placeholder="smtp.corp.local"></label>
        <label class="field"><span>${t('Port')}</span><input type="number" name="port" value="${s.port}" min="1" max="65535"></label></div>
      <label class="field"><span>${t('Connection security')}</span><select name="security">${Object.entries(SEC).map(([k, v]) => html`<option value="${k}" ${s.security === k ? 'selected' : ''}>${v}</option>`)}</select></label>
      <label class="check"><input type="checkbox" name="verifyCert" ${s.verifyCert !== false ? 'checked' : ''}> ${t('Check the server certificate')}</label>
      <div class="help">${t('Untick only for an internal server whose certificate your computers do not trust; the connection stays encrypted.')}</div>
      <div class="grid2" style="margin-top:12px"><label class="field"><span>${t('User name')} <span class="muted">${t('(optional)')}</span></span><input type="text" name="username" value="${s.username}" autocomplete="off"></label>
        <label class="field"><span>${t('Password')} ${s.hasPassword ? html`<span class="tag green">${t('stored')}</span>` : ''}</span><input type="password" name="password" placeholder="${s.hasPassword ? t('Leave empty to keep the stored password') : ''}" autocomplete="new-password"></label></div>
      ${s.hasPassword ? html`<label class="check"><input type="checkbox" name="clearPassword"> ${t('Remove the stored password')}</label>` : ''}
      <div class="help">${t('Stored on this server only and never shown again. Leave the user name empty for a relay that accepts this server without signing in.')}</div>
      <div class="grid2" style="margin-top:12px"><label class="field"><span>${t('Sender address')}</span><input type="email" name="from" value="${s.from}" placeholder="cypher-risk@your-company.com"></label>
        <label class="field"><span>${t('Sender name')}</span><input type="text" name="fromName" value="${s.fromName}"></label></div>
      <label class="field"><span>${t('Address of CYPHER-Risk in emails')}</span><input type="url" name="baseUrl" value="${s.baseUrl}" placeholder="${s.defaultBaseUrl}"><div class="help">${t('Links in emails open this address. Leave empty to use {url}.', { url: s.defaultBaseUrl })}</div></label>
      <div class="actions"><button class="btn primary">${t('Save')}</button><input type="email" id="mail-to" aria-label="${t('Send the test to…')}" placeholder="${state.user.email || t('Send the test to…')}" style="max-width:240px"><button type="button" class="btn" id="mail-test">${t('Send a test email')}</button></div>
      <div id="mail-out" style="margin-top:12px"></div></form>
      <div class="card"><h3>${t('Good to know')}</h3><ul class="plain small">
        <li>${t('CYPHER-Risk connects only to the mail server you enter here; it is listed under Outbound connections.')}</li>
        <li>${t('People need an email address in their profile. Directory users get theirs from the directory.')}</li>
        <li>${t('Emails are sent in each person’s language, with a link back to the item in CYPHER-Risk.')}</li>
        <li>${t('Microsoft 365: use smtp.office365.com, port 587, STARTTLS, and a mailbox allowed to send with SMTP AUTH, or your organization’s SMTP relay.')}</li>
      </ul>
      ${s.sent || s.failed ? html`<p class="small">${t('Since CYPHER-Risk started: {sent} sent, {failed} failed.', { sent: s.sent, failed: s.failed })}</p>` : ''}
      ${s.lastError ? html`<div class="err-list small">${t('Last error: {error}', { error: s.lastError })}</div>` : ''}</div></div>
    <form id="rem" class="card" style="max-width:760px"><h2>${t('Reminders')}</h2>
      <p class="muted small">${t('Each morning, CYPHER-Risk tells people what is due or late: their actions, reviews, acceptances about to end and indicators. One notification per person, also by email when it is turned on above.')}</p>
      <label class="check"><input type="checkbox" name="enabled" ${rem.enabled ? 'checked' : ''}> <b>${t('Send reminders')}</b></label>
      <div class="grid2" style="margin-top:12px"><label class="field"><span>${t('Days before the date')}</span><input type="number" name="days" min="0" max="60" value="${rem.days}"></label>
        <label class="field"><span>${t('Repeat what is late every (days)')}</span><input type="number" name="every" min="1" max="60" value="${rem.every}"></label></div>
      <div class="actions"><button class="btn primary">${t('Save')}</button><button type="button" class="btn" id="rem-run">${t('Check now')}</button></div></form>`);
  $('#rem').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.put('/api/settings/reminders', { enabled: e.target.enabled.checked, days: Number(e.target.days.value), every: Number(e.target.every.value) });
      toast(t('Saved'));
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  $('#rem-run').addEventListener('click', async () => {
    try {
      const { people } = await api.post('/api/settings/reminders/run');
      toast(people ? t.n(people, '{n} person was reminded', '{n} people were reminded') : t('Nobody needs a reminder now'), 'info');
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  const f = $('#mf');
  const sync = () => {
    const sec = f.security.value;
    if (sec === 'tls' && ['587', '25'].includes(f.port.value)) f.port.value = 465;
    if (sec === 'starttls' && ['465', '25'].includes(f.port.value)) f.port.value = 587;
    if (sec === 'none' && ['465', '587'].includes(f.port.value)) f.port.value = 25;
  };
  f.security.addEventListener('change', sync);
  const values = () => ({ ...formData(f), port: Number(f.port.value) });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.put('/api/admin/mail', values());
      toast(t('Email settings saved'));
      mail(view);
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  $('#mail-test').addEventListener('click', async () => {
    mount($('#mail-out'), html`<p class="muted">${t('Contacting the mail server…')}</p>`);
    try {
      const r = await api.post('/api/admin/mail/test', { ...values(), to: $('#mail-to').value });
      mount($('#mail-out'), html`<div class="note">✓ ${t('Test email sent to {to}. Check the inbox (and the spam folder).', { to: r.to })}</div>`);
    } catch (x) {
      mount($('#mail-out'), html`<div class="err-list">✗ ${x.message}</div>`);
    }
  });
}

// What is left to do by hand after restoring a backup on another computer.
function restoredNotes(r) {
  const KIND = { 'sign-in': t('Sign-in source, turned off: {name}'), mail: t('Mail server, turned off: {name}'), ai: t('AI provider, turned off: {name}'), source: t('Asset platform, paused: {name}'), 'log-target': t('Log server, paused: {name}') };
  const local = r.accounts.filter((a) => a.local);
  const admins = r.accounts.filter((a) => a.wasAdmin);
  return modal({
    title: t('Restored: what is left to do'),
    body: html`${local.length ? html`<h3>${t('Passwords')}</h3><p>${t('These people are back with their risks and their access, but without a password. Set one on the People page:')}</p><p>${local.map((a) => html`<span class="tag">${a.name}</span>`)}</p>` : ''}
      ${admins.length ? html`<h3>${t('Administrators')}</h3><p>${t('These people were administrators. They are back as risk managers: change their role if needed.')}</p><p>${admins.map((a) => html`<span class="tag">${a.name}</span>`)}</p>` : ''}
      ${r.settings.length ? html`<h3>${t('Settings')}</h3><p>${t('Check these settings and enter their password or key again:')}</p><ul>${r.settings.map((x) => html`<li>${KIND[x.kind].replace('{name}', x.name)}</li>`)}</ul>` : ''}`,
    actions: [{ label: t('Close'), kind: 'primary', value: () => true }],
  });
}

// ---------- system, backup, audit ----------
async function system(view) {
  const s = await api.get('/api/system');
  const mb = (n) => t('{n} MB', { n: t.num(n / 1048576, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
  mount(view, html`<div class="page-head"><div><h1>${t('System & requirements')}</h1><p>${t('Everything CYPHER-Risk needs and every connection it makes, so your IT and security teams can review it.')}</p></div></div>
    <div class="card" id="care"><h2>${t('How CYPHER-Risk is doing')}</h2>
      <p class="muted">${t('CYPHER-Risk starts by itself when it is installed as a service, and looks after itself. Administrators get a notification when something here needs them.')}</p>
      <table class="data"><tbody>${s.care.items.map((x) => html`<tr><td style="width:1%;white-space:nowrap"><span class="tag ${{ ok: 'green', warn: 'amber', bad: 'red' }[x.level]}">${{ ok: t('All good'), warn: t('To watch'), bad: t('To do now') }[x.level]}</span></td><td>${x.text}</td></tr>`)}</tbody></table>
      <p class="small muted">${t('Running since {date}.', { date: new Date(s.care.since).toLocaleString(t.locale, { dateStyle: 'long', timeStyle: 'short' }) })} ${s.care.wokeAt ? t('The computer last woke up on {date}, and CYPHER-Risk caught up.', { date: new Date(s.care.wokeAt).toLocaleString(t.locale, { dateStyle: 'long', timeStyle: 'short' }) }) : ''}</p></div>
    <div class="grid2" style="align-items:start">
      <div class="card"><h2>${t('This installation')}</h2><table class="data"><tbody>
        <tr><td>${t('CYPHER-Risk version')}</td><td>${s.version}</td></tr>
        <tr><td>Node.js</td><td>${s.node} <span class="small muted">${t('(needs {version} or newer)', { version: '22.13' })}</span></td></tr>
        <tr><td>${t('Database')}</td><td>${t('SQLite {version}, built into Node.js', { version: s.sqlite })} · ${mb(s.dbSizeBytes)}</td></tr>
        <tr><td>${t('Third-party packages')}</td><td>${s.dependencies.length ? s.dependencies.join(', ') : html`<b>${t('None')}</b> <span class="small muted">${t('— only Node.js built-in modules')}</span>`}</td></tr>
        <tr><td>${t('Server')}</td><td>${s.hostname} · ${s.platform}</td></tr>
        <tr><td>${t('Listening on')}</td><td>${s.listening} ${s.localOnly ? html`<span class="tag">${t('this computer only')}</span>` : html`<span class="tag blue">${t('shared on the network')}</span>`} ${s.https ? html`<span class="tag green">HTTPS</span>` : ''}</td></tr>
        <tr><td>${t('Address used by people')}</td><td>${s.publicUrl}</td></tr>
        <tr><td>${t('Data folder')}</td><td><code>${s.dataDir}</code></td></tr>
        <tr><td>${t('Content')}</td><td class="small">${t.n(s.counts.users, '{n} person', '{n} people')} · ${t.n(s.counts.registers, '{n} register', '{n} registers')} · ${t('{builtin} built-in + {custom} custom methodologies', { builtin: s.counts.methodologiesBuiltin, custom: s.counts.methodologiesCustom })} · ${t.n(s.counts.identityProviders, '{n} sign-in source', '{n} sign-in sources')}</td></tr>
      </tbody></table>
      ${!s.localOnly && !s.https && !String(s.publicUrl).startsWith('https') ? html`<div class="note warn" style="margin-top:12px">${t('CYPHER-Risk is shared on the network without HTTPS: passwords travel unencrypted. Set CYPHER_RISK_TLS_CERT and CYPHER_RISK_TLS_KEY, or put it behind your HTTPS reverse proxy. See docs/DEPLOYMENT.md.')}</div>` : ''}</div>
      <div class="card"><h2>${t('Outbound connections')}</h2>
        ${s.outbound.length ? html`<table class="data"><tbody>${s.outbound.map((o) => html`<tr><td class="small">${t(o.purpose)}</td><td><code>${o.url}</code></td></tr>`)}</tbody></table>` : html`<p><span class="tag green">${t('None')}</span> ${t('CYPHER-Risk does not connect to anything outside this server. No telemetry, no update checks, no fonts or scripts from the internet.')}</p>`}
        <p class="help">${t('The list changes only when an administrator turns on a connection: AI, email, sign-in, an asset platform or a log server.')}</p></div>
    </div>
    <div class="card"><h2>${t('Library packs')}</h2>
      <p class="muted">${t('Frameworks, risk scenarios, controls and weaknesses. To add a pack, put its JSON file in this folder and restart CYPHER-Risk:')} <code>${s.libraries.dir}</code></p>
      ${s.libraries.problems.length ? html`<div class="err-list">${s.libraries.problems.map((p) => html`<div><b>${p.file}</b>: ${p.msg}</div>`)}</div>` : ''}
      <p class="small">${s.libraries.packs.map((p) => html`<span class="tag ${p.own ? 'blue' : ''}" title="${p.own ? t('Added by your organization') : t('Comes with CYPHER-Risk')}">${p.name}${p.version ? ` · ${p.version}` : ''}</span> `)}</p></div>
    <div class="card"><h2>${t('Backup & restore')}</h2>
      <p class="muted">${t('The file you download contains registers, risks, discussions, custom methodologies, people, groups, sharing, branding and settings. Use it to move to another computer. Passwords, API keys, the vulnerability database and the event log are not in it.')}</p>
      <div class="actions"><button class="btn primary" id="backup">${t('Download backup')}</button><label class="btn">${t('Restore from file')}<input type="file" id="restore" accept="application/json" class="hidden"></label></div>
      <h3 style="margin-top:16px">${t('Daily copies')}</h3>
      ${s.backups.error ? html`<div class="err-list">${t('The last daily copy failed: {error}', { error: s.backups.error })}</div>` : ''}
      <p class="muted">${s.backups.keep ? t.n(s.backups.keep, 'CYPHER-Risk copies its whole database once a day and keeps the last copy.', 'CYPHER-Risk copies its whole database once a day and keeps the last {n} copies.') : t('Daily copies are turned off (CYPHER_RISK_BACKUP_KEEP=0).')} ${t('They include accounts and secrets. Copy them to another computer or disk as well: they do not help if this one is lost.')}</p>
      <p class="small"><code>${s.backups.dir}</code></p>
      ${s.backups.files.length ? html`<p class="small">${s.backups.files.map((f) => html`<span class="tag">${f.name} · ${mb(f.size)}</span>`)}</p>` : s.backups.keep ? html`<p class="small muted">${t('No copy yet: the first one is made a minute after CYPHER-Risk starts.')}</p>` : ''}</div>
    <div class="card card-head"><div><h2>${t('Event log')}</h2><p class="muted" style="margin:4px 0 0">${t('{n} events recorded: sign-ins, access, changes with their values before and after, exports.', { n: t.num(s.counts.events) })}</p></div><a class="btn" href="#/admin/events">${t('Open the event log')}</a></div>`);
  $('#backup').addEventListener('click', () => download('/api/backup'));
  $('#restore').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!(await confirmBox(t('Restore from "{file}"? Registers in the backup replace registers with the same identity here.', { file: file.name }), { okLabel: t('Restore'), danger: true }))) return;
    try {
      const r = await api.post('/api/restore', JSON.parse(await file.text()));
      toast(t('Restored {registers} registers, {risks} risks, {methodologies} methodologies', { registers: r.registers, risks: r.risks, methodologies: r.methodologies }));
      if (r.accounts.length || r.settings.length) await restoredNotes(r);
      go('#/registers');
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  void raw;
}
