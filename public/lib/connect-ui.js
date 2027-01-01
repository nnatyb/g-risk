// Shared pieces of the pages that connect CYPHER-Risk to other systems: platform tiles, connection form, live progress.
import { html, raw, $, $$ } from './dom.js';
import { timeAgo } from './shell.js';
import { t } from './i18n.js';
import { fieldApplies } from '/core/connectors.js';

/** The initials of a platform on its color: CYPHER-Risk ships no logo of other companies. */
export function badge(def, cls = '') {
  const name = t(def.label).replace(/\(.*/, '');
  const words = name.match(/[A-Za-zÀ-ÿ0-9]+/g) ?? ['?'];
  const short = words.length > 1 && !/^[A-Z]{2,4}$/.test(words[0]) ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return html`<span class="plat ${cls}" style="background:${def.color}" aria-hidden="true">${short.toUpperCase()}</span>`;
}

/** The inputs of a connection. `config` is what is stored, its secrets replaced by dots. */
export function connectionFields(def, config = {}) {
  const fields = def.fields.map((f) => {
    const v = config[f.id] ?? f.value ?? '';
    const stored = f.secret && Boolean(config[f.id]);
    const name = `c.${f.id}`;
    const ph = stored ? t('Leave empty to keep the stored one') : f.placeholder ?? '';
    const input =
      f.type === 'select'
        ? html`<select name="${name}">${f.options.map(([id, l]) => html`<option value="${id}" ${id === String(v) ? 'selected' : ''}>${t(l)}</option>`)}</select>`
        : f.type === 'textarea'
          ? html`<textarea name="${name}" rows="4" class="mono" spellcheck="false" placeholder="${ph}">${v}</textarea>`
          : html`<input type="${f.type === 'url' ? 'text' : f.type}" name="${name}" value="${f.secret ? '' : v}" placeholder="${ph}" ${f.type === 'number' ? raw('min="1" max="65535"') : ''} autocomplete="${f.secret ? 'new-password' : 'off'}" spellcheck="false" ${f.secret ? raw(`data-secret="${stored ? 1 : 0}"`) : ''}>`;
    return html`<label class="field" data-field="${f.id}"><span>${t(f.label)} ${f.required ? html`<span class="req">*</span>` : ''}${stored ? html` <span class="tag green">${t('stored')}</span>` : ''}</span>${input}${f.help ? html`<div class="help">${t(f.help)}</div>` : ''}</label>`;
  });
  const secure = def.fields.some((f) => f.type === 'url' || f.id === 'protocol');
  return html`<div class="grid2 conn-fields">${fields}</div>
    ${secure ? html`<label class="check conn-cert"><input type="checkbox" name="verifyCert" ${config.verifyCert !== false ? 'checked' : ''}> ${t('Check the server certificate')}</label><div class="help conn-cert">${t('Untick only for an internal server whose certificate your computers do not trust; the connection stays encrypted.')}</div>` : ''}`;
}

/** What was entered; a stored secret left empty is sent as the dots, which mean "unchanged". */
export function connectionValues(def, root) {
  const out = {};
  for (const f of def.fields) {
    const el = root.querySelector(`[name="c.${f.id}"]`);
    if (!el) continue;
    out[f.id] = f.secret && !el.value && el.dataset.secret === '1' ? '••••••••' : el.value;
  }
  const cert = root.querySelector('[name=verifyCert]');
  if (cert) out.verifyCert = cert.checked;
  return out;
}

/** Shows the fields that apply to the choices made, now and after each change. */
export function bindConnection(def, root) {
  const sync = () => {
    const v = connectionValues(def, root);
    for (const f of def.fields) $(`[data-field="${f.id}"]`, root).hidden = !fieldApplies(f, v);
    const plain = v.protocol ? v.protocol !== 'tls' : /^http:/i.test(v.url ?? '');
    for (const el of $$('.conn-cert', root)) el.hidden = plain;
  };
  root.addEventListener('change', sync);
  root.addEventListener('input', (e) => e.target.matches('[name="c.url"]') && sync());
  sync();
}

export const setupSteps = (def) =>
  def.setup?.length || def.note
    ? html`<details class="prep" open><summary>${t('Prepare on the other side')}</summary><ol>${(def.setup ?? []).map((x) => html`<li>${t(x)}</li>`)}</ol>${def.note ? html`<p class="small">ⓘ ${t(def.note)}</p>` : ''}</details>`
    : '';

/** Cards of the platforms one can connect, filtered as one types. */
export function gallery(defs, groups = null) {
  const card = (d) => html`<button type="button" class="tile clickable plat-card" data-kind="${d.id}" data-find="${t(d.label).toLowerCase()}">${badge(d)}<b>${t(d.label)}</b></button>`;
  if (!groups) return html`<div class="plat-grid">${defs.map(card)}</div>`;
  return html`${Object.entries(groups).map(([g, label]) => html`<section data-group><h3 class="plat-group">${t(label)}</h3><div class="plat-grid">${defs.filter((d) => d.group === g).map(card)}</div></section>`)}`;
}
export function bindGallerySearch(input, host) {
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    for (const c of $$('.plat-card', host)) c.hidden = Boolean(q) && !c.dataset.find.includes(q);
    for (const s of $$('[data-group]', host)) s.hidden = $$('.plat-card', s).every((c) => c.hidden);
  });
}

export const countsText = (c = {}) =>
  [
    c.added ? t('{n} added', { n: t.num(c.added) }) : '',
    c.updated ? t('{n} updated', { n: t.num(c.updated) }) : '',
    c.unchanged ? t('{n} unchanged', { n: t.num(c.unchanged) }) : '',
    c.missing ? t('{n} no longer there', { n: t.num(c.missing) }) : '',
    c.elsewhere ? t('{n} already provided by another platform', { n: t.num(c.elsewhere) }) : '',
    c.problems ? t('{n} skipped', { n: t.num(c.problems) }) : '',
    c.findings ? t('{n} new vulnerabilities on risks', { n: t.num(c.findings) }) : '',
  ].filter(Boolean).join(' · ') || t('Nothing to bring in');

/** The state of a source in one line, or its progress. */
export function sourceState(s) {
  const p = s.progress;
  if (p) {
    const pct = p.step === 'saving' && p.total ? Math.round((p.saved / p.total) * 100) : null;
    return html`<div class="sync-live" role="status"><span class="spin" aria-hidden="true"></span>${pct === null ? t('Reading: {n} items…', { n: t.num(p.read ?? 0) }) : t('Saving: {n} of {total}', { n: t.num(p.saved), total: t.num(p.total) })}<div class="progress"><div style="width:${pct ?? 100}%" class="${pct === null ? 'wait' : ''}"></div></div></div>`;
  }
  if (!s.last) return html`<span class="tag">${t('Not synchronized yet')}</span>`;
  if (s.last.ok === false) return html`<span class="tag red">✗ ${t('Failed')}</span> <span class="small muted">${timeAgo(s.last.started_at)}</span><div class="small err-text">${s.last.error}</div>`;
  return html`<span class="tag green">✓ ${t('Up to date')}</span> <span class="small muted" title="${new Date(s.last.started_at).toLocaleString(t.locale)}">${timeAgo(s.last.started_at)} · ${countsText(s.last.counts)}</span>${s.last.counts?.suspicious ? html`<div class="small warn-text">⚠ ${t('{n} assets were absent from the answer at once. They were left as they are: check the rights of the account and the condition.', { n: t.num(s.last.counts.suspicious) })}</div>` : ''}`;
}

/** Moves a source forward from a live message. Returns true when it has just finished. */
export function applyProgress(s, d) {
  if (d.step === 'reading' || d.step === 'saving') {
    s.progress = { ...s.progress, ...d };
    return false;
  }
  s.progress = null;
  return true;
}
