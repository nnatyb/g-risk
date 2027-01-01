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

  const field = (name, label, value, help, extra = '') => html`<label class="field"><span>${label} <span class="req">*</span></span><input type="text" name="${name}" value="${value}" autocomplete="off" spellcheck="false" ${extra}><div class="help">${help}</div></label>`;
  const warnings = () => html`${d.localOnly ? html`<p class="note warn small">${t('CYPHER-Risk only answers on this computer ({url}). The GRC Hub can show its visuals only to people who use this computer. To show them to others, share CYPHER-Risk on the network.', { url: d.baseUrl })}</p>` : ''}${d.https ? '' : html`<p class="note warn small">${t('The GRC Hub can only show visuals from a CYPHER-Risk that uses HTTPS. Turn it on in the settings of CYPHER-Risk.')}</p>`}`;

  const connectCard = () => {
    const c = d.connection;
    return html`<div class="card"><h2>${c ? t('Change the connection') : t('Connect a GRC Hub')}</h2>
      <ol class="small"><li>${t('In the GRC Hub, open the CYPHER-Risk connection, enter this address and create a connection key:')} <code>${d.baseUrl}</code></li><li>${t('Paste the key below. The GRC Hub shows it only once.')}</li></ol>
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
      ${warnings()}${d.connection ? stateCard() : ''}${form ? connectCard() : ''}${d.connection ? html`${registersCard()}${signInCard()}` : ''}`);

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
