// My account: profile, password, two-factor authentication, sessions.
import { api } from '../lib/api.js';
import { html, raw, esc, mount, $, toast, confirmBox } from '../lib/dom.js';
import { state, setCrumbs, avatar } from '../lib/shell.js';
import { tokensCard } from './api.js';
import { t } from '../lib/i18n.js';

export function passwordBox(host, onDone) {
  mount(host, html`<form class="pw-form">
    <div class="pw-err"></div>
    <label class="field"><span>${t('Current password')}</span><input type="password" name="current" autocomplete="current-password" required></label>
    <label class="field"><span>${t('New password')}</span><input type="password" name="next" autocomplete="new-password" required></label>
    <label class="field"><span>${t('Repeat new password')}</span><input type="password" name="next2" autocomplete="new-password" required></label>
    <p class="help" style="margin-top:-6px">${t('At least 12 characters mixing upper case, lower case, digits or symbols, or a passphrase of 20+ characters.')}</p>
    <button class="btn primary">${t('Change password')}</button>
  </form>`);
  $('.pw-form', host).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const err = $('.pw-err', host);
    if (f.next !== f.next2) return mount(err, html`<div class="err-list">${t('The new passwords do not match.')}</div>`);
    try {
      await api.post('/api/me/password', f);
      toast(t('Password changed. Your other sessions were signed out.'));
      e.target.reset();
      mount(err, '');
      onDone?.();
    } catch (x) {
      mount(err, html`<div class="err-list">${x.message}</div>`);
    }
  });
}

export async function mfaEnrollBox(host, onDone) {
  const { secret, uri } = await api.post('/api/me/mfa/setup');
  const grouped = secret.match(/.{1,4}/g).join(' ');
  mount(host, html`
    <ol style="padding-left:18px">
      <li>${t('Open an authenticator app on your phone (Microsoft Authenticator, Google Authenticator, FreeOTP, 1Password, Bitwarden…).')}</li>
      <li>${raw(t('Add an account → <b>Enter a setup key</b> (or "Enter code manually"), choose <b>time-based</b>, and type this key:'))}
        <div class="secret" style="margin:8px 0">${grouped}</div>
        <div class="help">${raw(t('On a phone you can also <a href="{uri}">open this link</a> to add it directly.', { uri: esc(uri) }))}</div></li>
      <li>${t('Enter the 6-digit code the app shows:')}</li>
    </ol>
    <div class="mfa-err"></div>
    <form class="inline mfa-form"><input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" required><button class="btn primary">${t('Turn on')}</button></form>`);
  $('.mfa-form', host).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/me/mfa/enable', { code: e.target.code.value.replace(/\s/g, '') });
      toast(t('Two-factor authentication is on.'));
      onDone?.();
    } catch (x) {
      mount($('.mfa-err', host), html`<div class="err-list">${x.message}</div>`);
    }
  });
}

export async function renderAccount(view) {
  setCrumbs([{ label: t('My account') }]);
  const me = await api.get('/api/me');
  state.me = me;
  const u = me.user;
  const local = u.source === 'local';
  mount(view, html`
    <div class="page-head"><div><h1>${t('My account')}</h1><p>${t('Your profile, password and sign-in security.')}</p></div></div>
    <div class="grid2" style="align-items:start">
      <div>
        <div class="card">
          <div class="inline" style="justify-content:flex-start;gap:14px;margin-bottom:14px"><span class="flex-none">${avatar(u.displayName, u.id)}</span><div><h2 style="margin:0">${u.displayName}</h2><div class="muted small">${u.username} · ${{ admin: t('Administrator'), manager: t('Risk manager'), member: t('Member'), auditor: t('Auditor') }[u.role]}</div></div></div>
          ${local
            ? html`<form id="profile">
              <label class="field"><span>${t('Display name')}</span><input type="text" name="displayName" value="${u.displayName}" required></label>
              <label class="field"><span>${t('Email')}</span><input type="email" name="email" value="${u.email ?? ''}"></label>
              <button class="btn primary">${t('Save profile')}</button></form>`
            : html`<p class="muted">${u.source.startsWith('ldap') ? t("Your name, email and password are managed by your organization's directory (LDAP / Active Directory). Changes there appear here at your next sign-in.") : t("Your name, email and password are managed by your organization's single sign-on. Changes there appear here at your next sign-in.")}</p>`}
        </div>
        ${local ? html`<div class="card"><h2>${t('Password')}</h2><div id="pw"></div></div>` : ''}
      </div>
      <div>
        <div class="card">
          <h2>${t('Two-factor authentication')}</h2>
          ${!local
            ? html`<p class="muted">${t("Handled by your organization's sign-in (for example Microsoft 365 MFA or your directory policy).")}</p>`
            : u.mfaEnabled
              ? html`<p><span class="tag green">${t('On')}</span> ${t('A code from your authenticator app is asked at every sign-in.')}</p>
                <form id="mfa-off" class="inline"><input type="password" name="password" placeholder="${t('Your password to confirm')}" required><button class="btn danger">${t('Turn off')}</button></form>`
              : html`<p><span class="tag amber">${t('Off')}</span> ${t('Protect your account with a code from an authenticator app.')}</p><div id="mfa"><button class="btn primary" id="mfa-start">${t('Set up two-factor authentication')}</button></div>`}
        </div>
        <div class="card">
          <h2>${t('Notifications by email')}</h2>
          ${me.mailEnabled
            ? html`<label class="check"><input type="checkbox" id="notify-email" ${u.notifyEmail ? 'checked' : ''} ${u.email ? '' : 'disabled'}> ${t('Also send my notifications to my email address')}</label>
              <p class="help">${u.email ? t('Sent to {email}.', { email: u.email }) : t('Add an email address to your profile to receive emails.')}</p>`
            : html`<p class="muted small">${t('Your organization has not set up email yet: notifications appear in CYPHER-Risk only.')}</p>`}
        </div>
        <div class="card">
          <h2>${t('Sessions')}</h2>
          <p class="muted">${t('Signed in somewhere you no longer use? Sign out everywhere else.')}</p>
          <button class="btn" id="logout-all">${t('Sign out all other sessions')}</button>
        </div>
      </div>
    </div>
    <div class="card" id="tokens"></div>`);
  tokensCard($('#tokens'));
  if (local) passwordBox($('#pw'));
  $('#notify-email')?.addEventListener('change', async (e) => {
    try {
      state.user = await api.put('/api/me/notifications', { email: e.target.checked });
      toast(e.target.checked ? t('You will also receive notifications by email.') : t('Notifications by email are off.'));
    } catch (x) {
      toast(x.message, 'error');
    }
  });
  $('#profile')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await api.put('/api/me', Object.fromEntries(new FormData(e.target)));
    state.user = r;
    toast(t('Profile saved'));
  });
  $('#mfa-start')?.addEventListener('click', () => mfaEnrollBox($('#mfa'), () => renderAccount(view)));
  $('#mfa-off')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!(await confirmBox(t('Turn off two-factor authentication? Your account will be protected by your password only.'), { okLabel: t('Turn off'), danger: true }))) return;
    await api.post('/api/me/mfa/disable', { password: e.target.password.value });
    toast(t('Two-factor authentication is off'));
    renderAccount(view);
  });
  $('#logout-all').addEventListener('click', async () => {
    await api.post('/api/me/logout-everywhere');
    toast(t('Other sessions signed out'));
  });
}
