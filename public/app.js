// CYPHER-Risk single-page application: sign-in, shell, routing, live collaboration.
import { api, getBranding } from './lib/api.js';
import { html, raw, mount, $, on, toast, modal } from './lib/dom.js';
import { state, emitLive, onLive, parseHash, go, clearScoped, avatar, timeAgo, announcePath, getDirectory } from './lib/shell.js';
import { renderDashboard } from './views/dashboard.js';
import { renderRegisters, renderRegister } from './views/registers.js';
import { renderAssetRegisters, renderAssetRegister, renderAsset } from './views/assets.js';
import { renderRisk } from './views/risk.js';
import { renderSuppliers, renderSupplier } from './views/suppliers.js';
import { renderAssessment } from './views/supplier-review.js';
import { renderShared } from './views/supplier-life.js';
import { renderLibrary, renderMethodology, renderGuide, renderComposer } from './views/methodologies.js';
import { renderAdmin } from './views/admin.js';
import { renderLibrary as renderRiskLibrary } from './views/library.js';
import { renderApi } from './views/api.js';
import { renderLearn, renderLesson } from './views/learn.js';
import { renderAccount, mfaEnrollBox, passwordBox } from './views/account.js';
import { N_ } from '/core/i18n.js';
import { useLibrary } from '/core/libraries.js';
import { openPalette } from './lib/palette.js';
import { t, setLang, getLang, storedLang, initialLang, onLangChange, hasUnsaved, langSwitchHtml } from './lib/i18n.js';
import { APP_NAME } from '/core/app.js';
import { icon } from './lib/icons.js';
import { sidePanel } from './lib/panels.js';
import { startAssist, pageChanged, assistLang } from './lib/assist.js';

const appEl = $('#app');
const view = $('#view');

const ROUTES = [
  [/^\/$/, renderDashboard],
  [/^\/registers$/, renderRegisters],
  [/^\/registers\/([\w-]+)$/, renderRegister],
  [/^\/registers\/([\w-]+)\/risks\/(new|[\w-]+)$/, renderRisk],
  [/^\/assets$/, renderAssetRegisters],
  [/^\/assets\/([\w-]+)$/, renderAssetRegister],
  [/^\/assets\/([\w-]+)\/a\/([\w-]+)$/, renderAsset],
  [/^\/suppliers$/, renderSuppliers],
  [/^\/supplier-links$/, renderShared],
  [/^\/supplier-assessments\/([\w-]+)$/, renderAssessment],
  [/^\/suppliers\/([\w-]+)$/, renderSupplier],
  [/^\/library$/, renderRiskLibrary],
  [/^\/methodologies$/, renderLibrary],
  [/^\/methodologies\/([\w-]+)$/, renderMethodology],
  [/^\/guide$/, renderGuide],
  [/^\/compose$/, renderComposer],
  [/^\/admin(?:\/([\w-]+))?$/, renderAdmin],
  [/^\/account$/, renderAccount],
  [/^\/api$/, renderApi],
  [/^\/learn$/, renderLearn],
  [/^\/learn\/([\w-]+)$/, renderLesson],
];

// Forms are always sent by code. Without this, Enter in a form with a single field would reload the page and put
// what was typed in the address.
document.addEventListener('submit', (e) => e.preventDefault());

// ---------- boot & authentication ----------
async function boot() {
  let status;
  try {
    status = await api.get('/api/auth/status');
  } catch (e) {
    bare(html`<div class="auth"><div class="auth-box"><h2>${t('CYPHER-Risk cannot be reached')}</h2><p class="muted">${e.message}</p><button class="btn primary" id="boot-again">${t('Try again')}</button></div></div>`);
    $('#boot-again').addEventListener('click', () => location.reload());
    return;
  }
  const branding = await getBranding().catch(() => ({}));
  if (!langReady) {
    setLang(initialLang(branding.defaultLang), { remember: false, notify: false });
    langReady = true;
  }
  applyBranding(branding);
  if (status.setupRequired) return setupScreen(branding, status.setupCodeRequired);
  if (status.mfaPending) return mfaScreen(branding);
  if (!status.user) return loginScreen(status, branding);
  state.me = await api.get('/api/me');
  state.user = state.me.user;
  syncSavedLang();
  if (state.user.mustChangePassword) return forcedPasswordScreen(branding);
  if (state.me.mustSetupMfa) return forcedMfaScreen(branding);
  startShell(branding);
}

function bare(content) {
  appEl.className = 'bare';
  mount(view, content);
  view.style.padding = '0';
  view.style.maxWidth = 'none';
}

// The name a new installation has until an administrator enters one.
const UNNAMED_ORG = 'Your Organization';

const companyName = (b) => (b.orgName === UNNAMED_ORG ? '' : b.orgName);

/** The CYPHER logo, the name of the app, then the company that uses it: on the sign-in pages. */
function brandBlock(b) {
  const name = companyName(b);
  return html`<img class="brand-logo" src="/brand/logo-on-light.svg" alt="CYPHER Solutions">
    <b class="brand-app">${APP_NAME}</b>
    ${name || b.logo ? html`<div class="brand-org">${b.logo ? html`<img src="${b.logo}" alt="">` : ''}${name ? html`<span title="${name}">${name}</span>` : ''}</div>` : ''}`;
}

function authLogo(b) {
  return html`${raw(langSwitchHtml('auth-lang'))}<div class="auth-logo">${brandBlock(b)}</div>`;
}

function loginScreen(status, b) {
  const { query } = parseHash();
  const returnTo = location.hash && !location.hash.startsWith('#/login') ? location.hash.slice(1) : '/';
  const sso = status.providers.filter((p) => p.type !== 'ldap');
  const ldap = status.providers.filter((p) => p.type === 'ldap');
  const showForm = status.localLogin || ldap.length;
  bare(html`<div class="auth"><div class="auth-box">
    ${authLogo(b)}
    <h2>${t('Sign in')}</h2>
    ${query.error ? html`<div class="err-list">${query.error}</div>` : ''}
    <div id="login-err"></div>
    ${sso.map((p) => html`<a class="btn sso-btn" href="/api/auth/${p.type}/${encodeURIComponent(p.id)}/start?returnTo=${encodeURIComponent('/#' + returnTo)}">${p.buttonLabel}</a>`)}
    ${sso.length && showForm ? html`<div class="divider">${t('or')}</div>` : ''}
    ${showForm
      ? html`<form id="login">
        <label class="field"><span>${t('Username')}</span><input type="text" name="username" autocomplete="username" required autofocus></label>
        <label class="field"><span>${t('Password')}</span><input type="password" name="password" autocomplete="current-password" required></label>
        ${ldap.length > 1 ? html`<label class="field"><span>${t('Directory')}</span><select name="providerId"><option value="">${t('Automatic')}</option>${ldap.map((p) => html`<option value="${p.id}">${p.name}</option>`)}</select></label>` : ''}
        <button class="btn primary" style="width:100%;justify-content:center;height:40px">${t('Sign in')}</button>
        ${ldap.length ? html`<p class="help">${status.localLogin ? t('Use your {directory} account or a local CYPHER-Risk account.', { directory: ldap.map((p) => p.name).join(' / ') }) : t('Use your {directory} account.', { directory: ldap.map((p) => p.name).join(' / ') })}</p>` : ''}
      </form>`
      : ''}
    ${!sso.length && !showForm ? html`<p class="muted">${t('No sign-in method is enabled. Ask your administrator.')}</p>` : ''}
  </div></div>`);
  $('#login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button');
    btn.disabled = true;
    try {
      const r = await api.post('/api/auth/login', { username: f.username.value, password: f.password.value, providerId: f.providerId?.value || undefined });
      if (location.hash.startsWith('#/login')) location.hash = '#/';
      if (r.mfaRequired) return mfaScreen(b);
      boot();
    } catch (err) {
      mount($('#login-err'), html`<div class="err-list">${err.message}</div>`);
      btn.disabled = false;
      f.password.select();
    }
  });
}

function mfaScreen(b) {
  bare(html`<div class="auth"><div class="auth-box">
    ${authLogo(b)}
    <h2>${t('Two-factor verification')}</h2>
    <p class="muted">${t('Enter the 6-digit code from your authenticator app.')}</p>
    <div id="mfa-err"></div>
    <form id="mfa">
      <label class="field"><span>${t('Code')}</span><input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus></label>
      <button class="btn primary" style="width:100%;justify-content:center;height:40px">${t('Verify')}</button>
    </form>
    <p class="help"><a href="#" id="mfa-cancel">${t('Use a different account')}</a></p>
  </div></div>`);
  $('#mfa').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/auth/mfa', { code: e.target.code.value.replace(/\s/g, '') });
      boot();
    } catch (err) {
      mount($('#mfa-err'), html`<div class="err-list">${err.message}</div>`);
      if (err.status === 401) setTimeout(boot, 1500);
    }
  });
  $('#mfa-cancel').addEventListener('click', async (e) => {
    e.preventDefault();
    await api.post('/api/auth/logout').catch(() => {});
    boot();
  });
}

function setupScreen(b, needCode) {
  bare(html`<div class="auth"><div class="auth-box wide">
    ${authLogo(b)}
    <h2>${t('Welcome to CYPHER-Risk')}</h2>
    <p class="muted">${t("Create the administrator account. You can add colleagues, groups and your organization's sign-in (Active Directory, LDAP, Microsoft 365, ADFS, Keycloak…) afterwards.")}</p>
    <div id="setup-err"></div>
    <form id="setup">
      ${needCode ? html`<label class="field"><span>${t('Setup code')}</span><input type="text" name="setupCode" required autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX" style="font-family:var(--mono, monospace);letter-spacing:.08em"><div class="help">${t('This server is shared, so only the person who installed it can create the administrator. The code is shown in the window where CYPHER-Risk started, in its log file, and in setup-code.txt in the data folder.')}</div></label>` : ''}
      <label class="field"><span>${t('Organization name')}</span><input type="text" name="orgName" placeholder="${t('Acme Ltd')}" value="${b.orgName ?? ''}"><div class="help">${t('Shown on the sign-in page and on reports. You can change it later.')}</div></label>
      <div class="grid2">
        <label class="field"><span>${t('Your name')}</span><input type="text" name="displayName" required autocomplete="name"></label>
        <label class="field"><span>${t('Email')} <span class="muted">${t('(optional)')}</span></span><input type="email" name="email" autocomplete="email"></label>
      </div>
      <label class="field"><span>${t('Administrator username')}</span><input type="text" name="username" required value="admin" autocomplete="username"></label>
      <div class="grid2">
        <label class="field"><span>${t('Password')}</span><input type="password" name="password" required autocomplete="new-password"></label>
        <label class="field"><span>${t('Repeat password')}</span><input type="password" name="password2" required autocomplete="new-password"></label>
      </div>
      <p class="help" style="margin-top:-6px">${t('At least 12 characters mixing upper case, lower case, digits or symbols, or a passphrase of 20+ characters.')}</p>
      <button class="btn primary" style="width:100%;justify-content:center;height:40px">${t('Create administrator and start')}</button>
    </form>
  </div></div>`);
  $('#setup').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.password !== f.password2) return mount($('#setup-err'), html`<div class="err-list">${t('The passwords do not match.')}</div>`);
    try {
      await api.post('/api/auth/setup', f);
      await getBranding(true);
      location.hash = '#/';
      boot();
    } catch (err) {
      mount($('#setup-err'), html`<div class="err-list">${err.message}</div>`);
    }
  });
}

function forcedPasswordScreen(b) {
  bare(html`<div class="auth"><div class="auth-box">${authLogo(b)}<h2>${t('Choose a new password')}</h2><p class="muted">${t('Your administrator asked you to set your own password before continuing.')}</p><div id="pw"></div></div></div>`);
  passwordBox($('#pw'), () => boot());
}

function forcedMfaScreen(b) {
  bare(html`<div class="auth"><div class="auth-box wide">${authLogo(b)}<h2>${t('Turn on two-factor authentication')}</h2><p class="muted">${t('Your organization requires a second factor for local accounts.')}</p><div id="mfa-box"></div></div></div>`);
  mfaEnrollBox($('#mfa-box'), () => boot());
}

function applyBranding(b) {
  const r = document.documentElement.style;
  if (b.primaryColor) r.setProperty('--brand', b.primaryColor);
  if (b.accentColor) r.setProperty('--accent', b.accentColor);
  document.documentElement.dataset.menuStyle = b.menuStyle === 'brand' ? 'brand' : 'cool';
}

// ---------- language ----------
let langReady = false;

// The person's saved choice follows them to other computers; a choice made on this device wins and is saved.
function syncSavedLang() {
  const saved = state.user?.lang;
  const local = storedLang();
  if (!local && saved && saved !== getLang()) setLang(saved, { notify: false });
  else if (local && local !== saved) api.put('/api/me/lang', { lang: local }).catch(() => {});
}

async function switchLang(lang) {
  if (lang === getLang()) return;
  if (hasUnsaved()) return toast(t('Save your changes first, then switch language.'), 'error');
  setLang(lang);
  if (state.user) api.put('/api/me/lang', { lang }).then((u) => (state.user.lang = u.lang)).catch(() => {});
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.lang-switch [data-lang]');
  if (b) switchLang(b.dataset.lang);
});

// Redraw everything in the new language, staying on the same page and scroll position.
onLangChange(async () => {
  if (!state.user || appEl.className === 'bare') return boot();
  const y = window.scrollY;
  const b = await getBranding().catch(() => ({}));
  renderSidebar(b);
  renderTopbar(b);
  assistLang();
  await route({ keepScroll: true });
  window.scrollTo(0, y);
});

// ---------- shell ----------
let events = null;

async function startShell(branding) {
  // Scenarios, controls and weaknesses of library packs, if there are any.
  for (const doc of (await api.get('/api/libraries').catch(() => ({ knowledge: [] }))).knowledge) useLibrary(doc);
  appEl.className = '';
  view.style.padding = '';
  view.style.maxWidth = '';
  renderSidebar(branding);
  renderTopbar(branding);
  startAssist({ reload: () => route({ keepScroll: true }) });
  connectEvents();
  getDirectory().catch(() => {});
  route();
}

const CLOSED = 'cypher-risk:menu-closed';
// Until a person folds or unfolds something, the settings stay folded: most days they are not needed.
function closedSections() {
  try {
    return new Set(JSON.parse(localStorage.getItem(CLOSED) ?? '["admin"]'));
  } catch {
    return new Set(['admin']);
  }
}

const menu = sidePanel({
  grip: $('#side-grip'), name: 'menu', side: 'left', min: 200, max: 400, size: 252,
  label: () => t('Width of the menu'),
  onChange: (open) => foldButton(open),
});
// Pages in two columns go to one when the menu and the assistant leave little room (look.css).
new ResizeObserver(([e]) => {
  document.documentElement.dataset.room = e.contentRect.width < 860 ? 'tight' : 'wide';
}).observe($('#main'));

function foldButton(open = menu.open) {
  const b = $('#menu-toggle');
  if (!b) return;
  b.setAttribute('aria-expanded', String(Boolean(open)));
  b.title = open ? t('Fold the menu') : t('Unfold the menu');
}
$('#sidebar').addEventListener('click', (e) => {
  const b = e.target.closest('button.nav-label');
  if (!b) return;
  const sec = b.closest('[data-sec]');
  const isClosed = sec.classList.toggle('closed');
  b.setAttribute('aria-expanded', String(!isClosed));
  try {
    localStorage.setItem(CLOSED, JSON.stringify([...document.querySelectorAll('.nav-sec.closed')].map((x) => x.dataset.sec)));
  } catch {
    /* not remembered in a private window */
  }
});

function renderSidebar(b) {
  const me = state.me;
  const closed = closedSections();
  // A section of the menu: its title folds and unfolds it, remembered in this browser.
  const section = (id, label, items) => html`<div class="nav-sec ${closed.has(id) ? 'closed' : ''}" data-sec="${id}"><button type="button" class="nav-label" aria-expanded="${!closed.has(id)}" aria-controls="nav-${id}"><span>${label}</span><i aria-hidden="true"></i></button><ul class="nav" id="nav-${id}">${items}</ul></div>`;
  const item = (href, ico, label) => html`<li><a href="${href}" data-nav="${href}" data-ico="${ico}" title="${label}"><span class="ico">${icon(ico)}</span><span class="lbl">${label}</span></a></li>`;
  const side = $('#sidebar');
  side.setAttribute('aria-label', t('Main navigation'));
  mount(side, html`
    <nav class="nav-scroll" tabindex="-1" aria-label="${t('Menu')}">
    ${section('workspace', t('Workspace'), html`${item('#/', 'home', t('Home'))}
      ${item('#/assets', 'assets', t('Asset registers'))}
      ${item('#/registers', 'registers', t('Risk registers'))}
      ${item('#/suppliers', 'suppliers', t('Suppliers'))}
      ${item('#/library', 'library', t('Risk library'))}
      ${item('#/learn', 'learn', t('Learn'))}`)}
    ${section('methods', t('Methodologies'), html`${item('#/methodologies', 'methods', t('Library'))}
      ${item('#/guide', 'guide', t('Selection guide'))}
      ${me.canManageMethodologies ? item('#/compose', 'compose', t('Build your own')) : ''}`)}
    ${me.isAdmin
      ? section('admin', t('Administration'), html`${item('#/admin/users', 'people', t('People & groups'))}
          ${item('#/admin/providers', 'key', t('Sign-in & directories'))}
          ${item('#/admin/access', 'access', t('Access map'))}
          ${item('#/admin/branding', 'palette', t('Branding'))}
          ${item('#/admin/comparison', 'scale', t('Currency & comparison'))}
          ${item('#/admin/ai', 'spark', t('AI assistant'))}
          ${item('#/admin/mail', 'mail', t('Email notifications'))}
          ${item('#/admin/integrations', 'link', t('Integrations'))}
          ${item('#/admin/events', 'log', t('Event log'))}
          ${item('#/admin/siem', 'signal', t('Log servers (SIEM)'))}
          ${item('#/admin/hub', 'hub', t('GRC Hub'))}
          ${item('#/admin/system', 'system', t('System & requirements'))}`)
      : ''}
    </nav>
    <div class="side-foot">${t('CYPHER-Risk · open source (GPL-3.0)')}<br>${t('Runs on your own server')}</div>`);
}

const isNarrow = () => matchMedia('(max-width: 860px)').matches;

function renderTopbar(b) {
  const u = state.user;
  const company = companyName(b);
  mount($('#topbar'), html`
    <button class="icon-btn" id="menu-toggle" aria-controls="sidebar" aria-label="${t('Menu')}">${icon('menu')}</button>
    <a class="brand" href="#/" aria-label="${t('Home')}"><picture><source media="(max-width: 1020px)" srcset="/brand/shield.svg"><img class="brand-logo" src="/brand/logo-row-on-dark.svg" alt="CYPHER Solutions"></picture><b class="brand-app">${APP_NAME}</b></a>
    ${company || b.logo ? html`<div class="brand-org">${b.logo ? html`<img src="${b.logo}" alt="">` : ''}${company ? html`<span title="${company}">${company}</span>` : ''}</div>` : ''}
    <span class="bar-space"></span>
    <button class="find-btn" id="find" aria-keyshortcuts="Control+K Meta+K" aria-label="${t('Search…')}">${icon('search')} <span class="find-t">${t('Search…')}</span> <kbd>Ctrl K</kbd></button>
    <button class="ai-btn" id="assist-btn" aria-controls="assist" aria-keyshortcuts="Control+J Meta+J" title="${t('Help with this page (Ctrl+J)')}">${icon('spark')} <span>${t('Assistant')}</span></button>
    ${raw(langSwitchHtml())}
    <div class="drop"><button class="icon-btn bell" id="bell" aria-label="${t('Notifications')}">${icon('bell')}<span class="count hidden" id="bell-count"></span></button></div>
    <div class="drop"><button class="user-btn" id="user-btn" aria-label="${u.displayName}">${avatar(u.displayName, u.id, 'sm')}<span class="user-name">${u.displayName}</span></button></div>`);
  menu.names();
  foldButton();
  setUnread(state.me.unread);
  $('#menu-toggle').addEventListener('click', () => (isNarrow() ? $('#sidebar').classList.toggle('open') : menu.toggle()));
  $('#find').addEventListener('click', openPalette);
  $('#bell').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleNotifications();
  });
  $('#user-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleUserMenu();
  });
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menu')) document.querySelectorAll('.menu').forEach((m) => m.remove());
});

const ROLE_LABEL = { admin: N_('Administrator'), manager: N_('Risk manager'), member: N_('Member'), auditor: N_('Auditor') };

function toggleUserMenu() {
  const host = $('#user-btn').parentElement;
  if (host.querySelector('.menu')) return host.querySelector('.menu').remove();
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const u = state.user;
  const src = u.source === 'local' ? t('Local account') : u.source.startsWith('ldap') ? t('Directory account (LDAP)') : t('Single sign-on account');
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = String(html`<div class="who"><b>${u.displayName}</b><div class="small muted">${u.username} · ${t(ROLE_LABEL[u.role] ?? u.role)}</div><div class="small muted">${src}</div></div>
    <a href="#/account">${t('My account & security')}</a>
    <button id="logout">${t('Sign out')}</button>`);
  host.append(m);
  m.querySelector('#logout').addEventListener('click', async () => {
    if (!(await mayLeave())) return;
    await api.post('/api/auth/logout').catch(() => {});
    events?.close();
    sessionStorage.removeItem('cypher-risk:interview');
    location.hash = '#/';
    location.reload();
  });
  m.querySelector('a').addEventListener('click', () => m.remove());
}

function setUnread(n) {
  const el = $('#bell-count');
  if (!el) return;
  el.textContent = n > 99 ? '99+' : String(n);
  el.classList.toggle('hidden', !n);
}

async function toggleNotifications() {
  const host = $('#bell').parentElement;
  if (host.querySelector('.menu')) return host.querySelector('.menu').remove();
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const m = document.createElement('div');
  m.className = 'menu notif-list';
  m.innerHTML = String(html`<div class="muted small" style="padding:10px">${t('Loading…')}</div>`);
  host.append(m);
  const { items, unread } = await api.get('/api/notifications');
  setUnread(unread);
  m.innerHTML = String(html`
    <div class="card-head" style="padding:6px 10px;margin:0"><b>${t('Notifications')}</b>${unread ? html`<button class="btn btn-sm ghost" id="read-all" style="width:auto">${t('Mark all read')}</button>` : ''}</div>
    ${items.length
      ? items.map((n) => html`<div class="notif ${n.read ? '' : 'unread'}" data-id="${n.id}" data-link="${n.link ?? ''}">${avatar(n.actor_name || APP_NAME, n.actor_id || 'sys', 'sm')}<div><div class="t">${n.title}</div><div class="small muted">${timeAgo(n.created_at)}</div></div></div>`)
      : html`<div class="empty small">${t("You're all caught up. Mentions, assignments and shares will appear here.")}</div>`}`);
  on(m, 'click', '.notif', async (e, el) => {
    m.remove();
    const r = await api.post('/api/notifications/read', { id: Number(el.dataset.id) });
    setUnread(r.unread);
    if (el.dataset.link) go(el.dataset.link);
  });
  m.querySelector('#read-all')?.addEventListener('click', async () => {
    const r = await api.post('/api/notifications/read', {});
    setUnread(r.unread);
    m.remove();
  });
}

function connectEvents() {
  events?.close();
  events = new EventSource('/api/events');
  events.addEventListener('hello', (e) => {
    state.clientId = JSON.parse(e.data).clientId;
    announcePath();
  });
  for (const type of ['risk', 'comment', 'register', 'presence', 'branding', 'analysis', 'assets', 'sync', 'log', 'workshop', 'suppliers', 'grc-hub', 'assist']) {
    events.addEventListener(type, (e) => emitLive(type, JSON.parse(e.data)));
  }
  events.addEventListener('notification', (e) => {
    const d = JSON.parse(e.data);
    setUnread(d.unread);
    toast(d.title, 'info');
  });
  events.onerror = () => {
    // The browser reconnects by itself; if the session ended, go back to sign-in.
    setTimeout(async () => {
      if (events.readyState === EventSource.CLOSED) {
        try {
          await api.get('/api/me');
          connectEvents();
        } catch (err) {
          if (err.status === 401) boot();
        }
      }
    }, 3000);
  };
}

onLive('presence', ({ path, people }) => {
  if (path !== `#${parseHash().path}`) return;
  const others = people.filter((p) => p.id !== state.user.id);
  const el = $('#presence');
  if (!el) return;
  mount(el, others.length ? html`<span class="lbl">${t('Also here')}</span>${others.slice(0, 6).map((p) => avatar(p.editing ? t('{name} (editing)', { name: p.name }) : p.name, p.id, `sm ${p.editing ? 'editing' : ''}`))}${others.length > 6 ? html`<span class="small muted">+${others.length - 6}</span>` : ''}` : '');
});
onLive('branding', async () => {
  const b = await getBranding(true);
  applyBranding(b);
  renderSidebar(b);
  renderTopbar(b);
  highlightNav();
});

// ---------- routing ----------
const AREAS = [[/^\/assets/, 'assets'], [/^\/registers/, 'registers'], [/^\/suppl/, 'suppliers'], [/^\/library/, 'library'], [/^\/learn/, 'learn'], [/^\/(methodologies|guide|compose)/, 'methods'], [/^\/(admin|account|api)/, 'admin']];
function highlightNav() {
  const { path } = parseHash();
  let best = null;
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const p = a.dataset.nav.slice(1);
    if (path === p || (p !== '/' && path.startsWith(p))) if (!best || p.length > best.dataset.nav.length - 1) best = a;
  });
  document.querySelectorAll('[data-nav]').forEach((a) => {
    a.classList.toggle('active', a === best);
    if (a === best) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  // Each part of the application has its own quiet color, in the menu and at the top of its pages.
  document.documentElement.dataset.area = AREAS.find(([re]) => re.test(path))?.[1] ?? 'home';
  // A folded section still shows that the current page is in it; an open one scrolls to it.
  document.querySelectorAll('.nav-sec').forEach((s) => s.classList.toggle('has-active', s.contains(best)));
  if (best && !best.closest('.closed')) best.scrollIntoView({ block: 'nearest' });
}

let routeSeq = 0;
async function route({ keepScroll = false } = {}) {
  if (!state.user) return;
  const seq = ++routeSeq;
  const { path, query } = parseHash();
  clearScoped();
  $('#sidebar').classList.remove('open');
  mount($('#presence'), '');
  highlightNav();
  const hit = ROUTES.find(([re]) => re.test(path));
  if (!hit) return mount(view, html`<div class="empty"><h3>${t('Page not found')}</h3><p><a href="#/">${t('Go to the home page')}</a></p></div>`);
  const params = path.match(hit[0]).slice(1);
  if (!keepScroll) mount(view, html`<div class="loading">${t('Loading…')}</div>`);
  try {
    await hit[1](view, params, query, () => seq !== routeSeq);
    if (seq === routeSeq) {
      announcePath();
      view.focus({ preventScroll: true });
      pageChanged();
    }
  } catch (e) {
    if (e.status === 401) return boot();
    console.error(e);
    if (seq === routeSeq) mount(view, html`<div class="empty"><h3>${e.status === 404 ? t('Not found') : e.status === 403 ? t('Access denied') : t('Something went wrong')}</h3><p>${e.message}</p><p>${e.offline ? html`<button class="btn primary" id="route-again">${t('Try again')}</button> ` : ''}<a href="#/">${t('Go to the home page')}</a></p></div>`);
    $('#route-again')?.addEventListener('click', () => route());
  }
}

// Unsaved edits: ask before leaving the page, whatever the way out (link, notification, back button, closing
// the tab, signing out).
let asking = false;
async function mayLeave() {
  if (!hasUnsaved()) return true;
  if (asking) return false;
  asking = true;
  const leave = await modal({
    title: t('Leave without saving?'),
    body: html`<p>${t('You have changes on this page that are not saved.')}</p>`,
    actions: [
      { label: t('Leave without saving'), kind: 'danger', value: () => true },
      { label: t('Stay on the page'), kind: 'primary', value: () => null },
    ],
  });
  asking = false;
  if (leave === true) clearScoped();
  return leave === true;
}
window.addEventListener('beforeunload', (e) => {
  if (hasUnsaved()) e.preventDefault();
});

let lastPath = parseHash().path;
window.addEventListener('hashchange', async (e) => {
  const { path } = parseHash();
  // Query-only changes inside a view (tabs) are handled by the view when it listens for them.
  if (path === lastPath && window.__cypherRiskQueryHandler) return window.__cypherRiskQueryHandler(parseHash().query);
  if (hasUnsaved()) {
    // Show the address of the page still open while the person decides.
    const target = location.hash;
    if (e.oldURL) history.replaceState(null, '', new URL(e.oldURL).hash || '#/');
    if (await mayLeave()) location.hash = target;
    return;
  }
  lastPath = path;
  window.__cypherRiskQueryHandler = null;
  if (path === '/login') return boot();
  route();
  window.scrollTo(0, 0);
});

window.addEventListener('unhandledrejection', (e) => {
  if (e.reason?.status === 401) return boot();
  if (e.reason?.message) toast(e.reason.message, 'error');
});


boot();
