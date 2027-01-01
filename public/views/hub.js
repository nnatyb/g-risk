// The connection with the GRC Hub: its key, the registers it may receive, and how people sign in from its menu.
import { api } from '../lib/api.js';
import { html, mount, $, on, toast, confirmBox } from '../lib/dom.js';
import { liveScoped, timeAgo } from '../lib/shell.js';
import { t } from '../lib/i18n.js';

export async function hubPage(page) {
  const view = document.createElement('div'); // redrawn under its listeners, which the page area itself would drop
  mount(page, '');
  page.append(view);
  let d = await api.get('/api/admin/grc-hub');
  let form = !d.connection; // the address and key are only shown to connect, or to change them
  let typed = {};
  let trust = null; // the certificate to compare
  let help = false; // the way to another address stays open when the page is redrawn

  const field = (name, label, value, help, extra = '') => html`<label class="field"><span>${label} <span class="req">*</span></span><input type="text" name="${name}" value="${value}" autocomplete="off" spellcheck="false" ${extra}><div class="help">${help}</div></label>`;
  // The address people enter in the GRC Hub, or what to do when it would not work there.
  const message = () => [
    t('Hello,'),
    t('We want to show our risks in CYPHER GRC-Hub. CYPHER-Risk needs an address that works from everyone’s computer, with HTTPS. Its present address is {url}.', { url: d.baseUrl }),
    t('Could you do this on the computer where CYPHER-Risk is installed?'),
    [
      t('1. On Windows, open the Start menu, “CYPHER-Risk settings and repair”, then “Change who uses it, the port or the certificate”. On Linux, run: sudo cypher-risk setup. On a Mac, run: sudo /usr/local/bin/cypher-risk setup'),
      t('2. Choose use by colleagues through the network.'),
      t('3. Enter a name that all our computers can find, such as risk.example.com, without anything after it.'),
      t('4. Choose a certificate that our computers trust. With a temporary one, browsers show a warning and the visuals can stay empty.'),
    ].join('\n'),
    t('If CYPHER-Risk runs in a container or behind another web server, set CYPHER_RISK_PUBLIC_URL to its full address, such as https://risk.example.com.'),
    t('Then please send me the new address. It is in CYPHER-Risk, menu Administration, GRC Hub, under “Address of CYPHER-Risk”. Thank you.'),
  ].join('\n\n');

  const addressCard = () => {
    const ready = d.addressState === 'ready';
    const usable = ready || d.addressState === 'local';
    return html`<div class="card" id="hub-address"><h2>${t('Address of CYPHER-Risk')}</h2>
      ${usable ? html`<p class="small muted">${t('The GRC Hub asks for this address. Enter it there exactly as it is here.')}</p>
      <div class="actions" style="margin:8px 0 14px"><code class="secret" id="hub-own" style="letter-spacing:0;font-size:15px" tabindex="0">${d.baseUrl}</code><button type="button" class="btn" data-copy="hub-own">${t('Copy the address')}</button></div>` : ''}
      ${ready ? html`<p class="small">${t('Someone else manages the GRC Hub? Send them this address, and ask them for a connection key.')}</p>` : html`<div class="note warn small">${
        d.addressState === 'local' ? html`<b>${t('This address only works on the computer where CYPHER-Risk is installed.')}</b> ${t('Use it if you open the GRC Hub on that same computer. For people on other computers, CYPHER-Risk first needs an address on the network: otherwise they see the list of risks, but no visuals, reports or links.')}`
        : html`<b>${t('CYPHER-Risk does not have an address for the GRC Hub yet.')}</b> ${d.addressState === 'http' ? t('Its present address, {url}, does not use HTTPS, so the GRC Hub refuses it.', { url: d.baseUrl }) : t('The GRC Hub refuses its present address, {url}. It needs a name with nothing after it, such as https://risk.example.com.', { url: d.baseUrl })}`}</div>
      <details ${help || !usable ? 'open' : ''}><summary>${t('Get an address that works on every computer')}</summary>
        <p class="small" style="margin-top:8px">${t('This is done once, on the computer where CYPHER-Risk is installed. The message below explains how: follow it yourself, or send it to the person who manages that computer. The new address then appears here.')}</p>
        ${d.connection ? html`<p class="small">${t('Afterwards, enter the new address in the GRC Hub too.')}</p>` : ''}
        <textarea id="hub-message" readonly rows="17" style="field-sizing:content" aria-label="${t('Message to send')}">${message()}</textarea>
        <div class="actions" style="margin-top:10px"><button type="button" class="btn" data-copy="hub-message">${t('Copy the message')}</button></div></details>`}</div>`;
  };

  const connectCard = () => {
    const c = d.connection;
    return html`<div class="card"><h2>${c ? t('Change the connection') : t('Connect a GRC Hub')}</h2>
      <ol class="small"><li>${t('In the GRC Hub, open the CYPHER-Risk connection, enter the address of CYPHER-Risk shown above and create a connection key.')}</li><li>${t('Paste the key below. The GRC Hub shows it only once.')}</li></ol>
      <form id="hf"><div id="hub-err"></div>
        ${field('url', t('Address of the GRC Hub'), typed.url ?? c?.url ?? '', t('As people open it, such as https://hub.example.com'))}
        ${field('key', t('Connection key'), typed.key ?? '', c ? t('Leave empty to keep the current key.') : t('It starts with cypher-connect-1.'))}
        ${trust ? html`<div class="note warn"><p><b>${t('This computer does not know the certificate of the GRC Hub.')}</b> ${t('That is normal when the GRC Hub made its own. Compare this fingerprint with the one shown in the GRC Hub: accept it only if they are the same.')}</p><p class="mono brk">${trust.fingerprint}</p><p class="small">${trust.subject} · ${t('valid until {date}', { date: t.date(trust.until) })}</p><label class="check"><input type="checkbox" name="accept"> ${t('The two fingerprints are the same: accept this certificate for the GRC Hub only')}</label></div>` : ''}
        <div class="actions">${c ? html`<button type="button" class="btn" id="hub-cancel">${t('Cancel')}</button>` : ''}<button class="btn primary">${c ? t('Save') : t('Connect')}</button></div></form></div>`;
  };

  const stateCard = () => {
    const c = d.connection;
    const tag = c.paused ? html`<span class="tag red">✗ ${t('Stopped')}</span>` : c.error ? html`<span class="tag amber">${t('Not answering')}</span>` : html`<span class="tag green">✓ ${t('Connected')}</span>`;
    return html`<div class="card"><div class="card-head"><h2>${c.organisation.name || t('GRC Hub')}</h2>${tag}</div>
      <p class="brk">${c.url}${c.hub?.version ? html` <span class="muted small">CYPHER GRC-Hub ${c.hub.version}</span>` : ''}</p>
      ${c.error ? html`<p class="note warn small">${c.error}</p>` : ''}
      <p class="small muted">${c.lastOk ? t('Last answer {time}', { time: timeAgo(c.lastOk) }) : ''}${c.waiting ? ` · ${t.n(c.waiting, '{n} delivery waiting', '{n} deliveries waiting')}` : ''}</p>
      <div class="actions"><button class="btn" data-act="test">${c.paused || c.error ? t('Try again now') : t('Test')}</button><button class="btn" data-act="edit">${t('Change the address or key')}</button><button class="btn danger" data-act="del">${t('Disconnect')}</button></div></div>`;
  };

  const signInCard = () => {
    const c = d.connection;
    const choice = (id, label, help, off = false) => html`<label class="check"><input type="radio" name="signIn" value="${id}" ${c.signIn === id ? 'checked' : ''} ${off ? 'disabled' : ''}> ${label}</label><div class="help">${help}</div>`;
    return html`<div class="card"><h2>${t('Signing in from the GRC Hub')}</h2><p class="small muted">${t('When someone opens CYPHER-Risk from the menu of the GRC Hub:')}</p>
      ${choice('none', t('They sign in to CYPHER-Risk as usual'), '')}
      ${d.providers.map((p) => choice(p.id, t('They sign in with {name}', { name: p.name }), t('Best when the GRC Hub uses the same service: people are usually signed in already.')))}
      ${choice('hub', t('The GRC Hub signs them in'), c.offersSignIn ? t('Their account is created here at the first visit, with the role the GRC Hub gives: risk manager, member or auditor, never administrator. Registers still have to be shared with them.') : t('This GRC Hub does not offer it.'), !c.offersSignIn && c.signIn !== 'hub')}</div>`;
  };

  const registersCard = () => html`<div class="card"><h2>${t('Registers the GRC Hub may receive')}</h2><p class="small muted">${t('Nothing leaves CYPHER-Risk until someone who may edit the register chooses Send to GRC Hub, in its Versions tab. The GRC Hub receives the titles, levels, statuses, owners with their email address, dates and decisions of its risks, and shows the visuals and reports of that version.')}</p>
    ${d.registers.length
      ? html`<div class="x-scroll"><table class="data"><thead><tr><th>${t('Register')}</th><th>${t('May be sent')}</th><th>${t('What the GRC Hub shows')}</th></tr></thead><tbody>${d.registers.map((r) => html`<tr><td><a href="#/registers/${r.id}?view=versions">${r.name}</a></td><td><label class="check"><input type="checkbox" data-reg="${r.id}" aria-label="${t('{register} may be sent', { register: r.name })}" ${r.shared ? 'checked' : ''}></label></td>
          <td class="small">${r.shown ? html`${r.shown.name} <span class="muted">(${t.date(r.shown.at)})</span>` : html`<span class="muted">${t('Nothing')}</span>`}${r.waiting ? html` <span class="tag blue">${t('Waiting to be sent')}</span>` : ''}${r.error ? html`<div class="err-text">${r.error}</div>` : ''}</td></tr>`)}</tbody></table></div>`
      : html`<p class="muted">${t('No registers yet.')}</p>`}</div>`;

  const draw = () =>
    mount(view, html`<div class="page-head"><div><h1>${t('GRC Hub')}</h1><p>${t('Show the risks managed here in CYPHER GRC-Hub: a list, the visuals and the reports. Risks are still edited only in CYPHER-Risk.')}</p></div></div>
      ${addressCard()}${d.connection ? stateCard() : ''}${form ? connectCard() : ''}${d.connection ? html`${registersCard()}${signInCard()}` : ''}`);

  draw();
  on(view, 'submit', '#hf', async (e, f) => {
    e.preventDefault();
    typed = { url: f.url.value.trim(), key: f.key.value.trim() };
    const cert = trust && f.accept?.checked ? trust.pem : undefined;
    const button = $('button.primary', f);
    button.disabled = true;
    try {
      const r = await api.put('/api/admin/grc-hub', { ...typed, ...(cert ? { cert } : {}), signIn: d.connection?.signIn });
      if (!r.ok) {
        trust = r.certificate;
        draw();
        mount($('#hub-err'), trust ? '' : html`<div class="err-list">${r.message}</div>`);
        return;
      }
      toast(t('Connected to {name}', { name: r.organisation.name }));
      [d, form, typed, trust] = [r, false, {}, null];
      draw();
    } catch (x) {
      mount($('#hub-err'), html`<div class="err-list">${x.message}</div>`);
    } finally {
      button.disabled = false;
    }
  });
  view.addEventListener('toggle', (e) => (help = e.target.open), true);
  on(view, 'click', '[data-copy]', async (e, b) => {
    const from = document.getElementById(b.dataset.copy);
    try {
      await navigator.clipboard.writeText(from.value ?? from.textContent);
      toast(t('Copied'));
    } catch { // not allowed by the browser, or no HTTPS
      if (from.select) {
        from.focus();
        from.select();
      } else getSelection().selectAllChildren(from);
      toast(t('Press Ctrl+C to copy the selected text'), 'info');
    }
  });
  on(view, 'click', '#hub-cancel', () => {
    [form, typed, trust] = [false, {}, null];
    draw();
  });
  on(view, 'click', '[data-act]', async (e, b) => {
    try {
      if (b.dataset.act === 'edit') {
        form = true;
        draw();
        return $('[name=url]', view).focus();
      }
      if (b.dataset.act === 'del') {
        if (!(await confirmBox(t('Disconnect the GRC Hub? Its visuals of your risks stop at once. Remove the connection in the GRC Hub too: what it received stays there until then.'), { okLabel: t('Disconnect'), danger: true }))) return;
        await api.del('/api/admin/grc-hub');
        d = await api.get('/api/admin/grc-hub');
        form = true;
        return draw();
      }
      b.disabled = true;
      const r = await api.post('/api/admin/grc-hub/test');
      d = r;
      // Its certificate was renewed: the new one has to be compared.
      if (r.certificate) [trust, form] = [r.certificate, true];
      draw();
      toast(r.ok ? t('The GRC Hub answers') : r.message, r.ok ? undefined : 'error');
    } catch (x) {
      b.disabled = false;
      toast(x.message, 'error');
    }
  });
  on(view, 'change', '[data-reg]', async (e, c) => {
    const r = d.registers.find((x) => x.id === c.dataset.reg);
    try {
      if (!c.checked && r.shown && !(await confirmBox(t('Stop sharing {register}? The GRC Hub marks its risks as closed and no longer shows its visuals.', { register: r.name }), { okLabel: t('Stop sharing'), danger: true }))) return (c.checked = true);
      d = await api.put(`/api/admin/grc-hub/registers/${r.id}`, { shared: c.checked });
      draw();
    } catch (x) {
      c.checked = !c.checked;
      toast(x.message, 'error');
    }
  });
  on(view, 'change', '[name=signIn]', async (e, c) => {
    try {
      const r = await api.put('/api/admin/grc-hub', { signIn: c.value });
      if (!r.ok) throw new Error(r.message);
      d = r;
      toast(t('Saved'));
    } catch (x) {
      toast(x.message, 'error');
    }
    draw();
  });
  liveScoped('grc-hub', async () => {
    if (form || document.querySelector('.modal-back')) return;
    d = await api.get('/api/admin/grc-hub');
    if (!form) draw();
  });
}
