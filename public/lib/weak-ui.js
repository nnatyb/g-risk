// Weaknesses and vulnerabilities of assets, shared by the asset page, the risk page and the library:
// the technology fields of an asset, severity tags, and the panel listing what applies to linked assets.
import { html, raw, modal } from './dom.js';
import { t } from './i18n.js';
import { N_ } from '/core/i18n.js';
import { PLATFORMS, PLATFORM_FAMILIES, WEAKNESSES, weaknessById } from '/core/kb/weaknesses.js';
import { guessPlatform } from '/core/vulns.js';
import { THREATS } from '/core/assets.js';
import { controlById } from '/core/kb/index.js';

export { PLATFORMS, PLATFORM_FAMILIES, WEAKNESSES, weaknessById };
export const platformById = new Map(PLATFORMS.map((p) => [p.id, p]));
const threatById = new Map(THREATS.map((x) => [x.id, x]));

const SEV = { critical: ['red', N_('Critical')], high: ['amber', N_('High')], medium: ['blue', N_('Medium')], low: ['', N_('Low')] };
export const sevTag = (s) => (SEV[s] ? html`<span class="tag sev-${s} ${SEV[s][0]}">${t(SEV[s][1])}</span>` : '');
export const kevTag = (v) => (v.kev ? html`<span class="tag red" title="${t('Listed by CISA as exploited in the wild')}">${t('Exploited')}</span>${v.ransomware ? html` <span class="tag red">${t('Ransomware')}</span>` : ''}` : '');

export const STATUS = {
  new: ['amber', N_('New')],
  confirmed: ['blue', N_('Confirmed')],
  fixed: ['green', N_('Fixed')],
  dismissed: ['', N_('Not applicable')],
};
export const statusTag = (s) => (STATUS[s] ? html`<span class="tag ${STATUS[s][0]}">${t(STATUS[s][1])}</span>` : html`<span class="tag">${t('To review')}</span>`);
const CONFIDENCE = { version: N_('The version in use is affected'), product: N_('The product matches; check the version in use'), likely: N_('Guessed from the asset name; record its product to confirm') };
const REASON = { platform: N_('Typical of this platform'), family: N_('Typical of this kind of product'), type: N_('Typical of this type of asset') };

/** Platform options grouped by family, for a <select>. */
export function platformOptions(selected) {
  const fams = Object.keys(PLATFORM_FAMILIES);
  return fams.map((f) => {
    const list = PLATFORMS.filter((p) => p.family === f).sort((a, b) => a.label.localeCompare(b.label));
    return list.length ? html`<optgroup label="${t(PLATFORM_FAMILIES[f])}">${list.map((p) => html`<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${p.label}</option>`)}</optgroup>` : '';
  });
}

/** The technology block of the asset form. */
export function techFields(asset = {}) {
  const tech = asset.tech ?? {};
  const guess = !tech.platform ? guessPlatform(asset, PLATFORMS) : null;
  return html`<h3 style="margin-top:12px">${t('Technology')}</h3>
    <p class="help" style="margin-top:-4px">${t('For software, hardware and cloud services: what the asset is made of. CYPHER-Risk uses it to propose the usual weaknesses and to find known vulnerabilities in the database.')}</p>
    <div class="grid2">
      <label class="field"><span>${t('Platform')}</span><select name="t.platform"><option value="">—</option>${platformOptions(tech.platform)}</select>
        ${guess ? html`<div class="help">${t('Looks like {platform}.', { platform: guess.label })} <button type="button" class="link" data-use-platform="${guess.id}">${t('Use it')}</button></div>` : ''}</label>
      <label class="field"><span>${t('Version')}</span><input type="text" name="t.version" value="${tech.version ?? ''}" placeholder="${t('e.g. 2.4.58, 10.0.17763, 17.6')}"></label>
    </div>
    <div class="grid3">
      <label class="field"><span>${t('Vendor')}</span><input type="text" name="t.vendor" value="${tech.vendor ?? ''}" placeholder="${t('e.g. apache')}"></label>
      <label class="field"><span>${t('Product')}</span><input type="text" name="t.product" value="${tech.product ?? ''}" placeholder="${t('e.g. http_server')}"></label>
      <label class="field"><span>${t('CPE name')} <span class="muted">${t('(optional)')}</span></span><input type="text" name="t.cpe" value="${tech.cpe ?? ''}" placeholder="cpe:2.3:a:vendor:product:version"></label>
    </div>
    <p class="help" style="margin-top:-6px">${t('Vendor and product as the NVD spells them make matches exact; the platform alone is enough for the usual weaknesses.')}</p>`;
}

/** Read the technology inputs of a form into { platform, vendor, product, version, cpe }. */
export function readTech(form) {
  const out = {};
  for (const el of form.elements) if (el.name?.startsWith('t.') && el.value.trim()) out[el.name.slice(2)] = el.value.trim();
  return out;
}

export function bindTech(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-use-platform]');
    if (!b) return;
    root.querySelector('select[name="t.platform"]').value = b.dataset.usePlatform;
    b.closest('.help')?.remove();
  });
}

/** Detail of a catalog weakness. */
export function weaknessDetail(w) {
  return html`<div class="tags">${sevTag(w.severity)}${(w.cwe ?? []).map((c) => html`<span class="tag ref">${c}</span>`)}${(w.refs ?? []).map((r) => html`<span class="tag ref">${r}</span>`)}</div>
    <p>${t(w.description)}</p>
    ${w.check ? html`<h4>${t('How to check')}</h4><p class="small">${t(w.check)}</p>` : ''}
    ${w.threats?.length ? html`<h4>${t('Threats that exploit it')}</h4><p class="small">${w.threats.map((id) => (threatById.has(id) ? t(threatById.get(id).label) : id)).join(' · ')}</p>` : ''}
    ${w.controls?.length ? html`<h4>${t('Controls that treat it')}</h4><ul class="plain small">${w.controls.filter((id) => controlById.has(id)).map((id) => html`<li><b>${t(controlById.get(id).name)}</b> — ${t(controlById.get(id).description)}</li>`)}</ul>` : ''}`;
}

// Links come from imported files: only web addresses are made clickable.
const webLinks = (refs) => (refs ?? []).filter((r) => /^https?:\/\//i.test(r));

/** Detail of a vulnerability from the database. */
export function vulnDetail(v) {
  const cvss = v.cvss !== null && v.cvss !== undefined ? html`<span class="tag">CVSS ${v.cvss}</span>` : '';
  return html`<div class="tags">${sevTag(v.severity)}${cvss}${kevTag(v)}${(v.cwe ?? []).map((c) => html`<span class="tag ref">${c}</span>`)}</div>
    ${v.title ? html`<p><b>${v.title}</b></p>` : ''}
    <p>${v.description || html`<span class="muted">${t('No description in the imported feed.')}</span>`}</p>
    ${v.fix ? html`<h4>${t('Required action')}</h4><p class="small">${v.fix}${v.due ? html` <span class="tag amber">${t('Due {date}', { date: t.date(v.due) })}</span>` : ''}</p>` : ''}
    ${v.confidence ? html`<p class="small muted">${t(CONFIDENCE[v.confidence])}${v.product ? ` · ${v.product}` : ''}</p>` : ''}
    ${v.affected?.length ? html`<h4>${t('Affected products')}</h4><ul class="plain small mono">${v.affected.slice(0, 20).map((a) => html`<li>${a.vendor}:${a.product}${a.version ? ` ${a.version}` : ''}${a.start ? ` ≥${a.startIncl ? '' : '>'}${a.start}` : ''}${a.end ? ` ${a.endIncl ? '≤' : '<'}${a.end}` : ''}</li>`)}${v.affected.length > 20 ? html`<li class="muted">${t('and {n} more', { n: v.affected.length - 20 })}</li>` : ''}</ul>` : ''}
    ${v.published ? html`<p class="small muted">${t('Published {date}', { date: t.date(v.published) })}</p>` : ''}
    ${webLinks(v.refs).length ? html`<h4>${t('References')}</h4><ul class="plain small">${webLinks(v.refs).map((r) => html`<li><a href="${r}" target="_blank" rel="noopener noreferrer">${r}</a></li>`)}</ul>` : ''}`;
}

export const showWeakness = (w) => modal({ title: t(w.title), wide: true, body: weaknessDetail(w), actions: [{ label: t('Close'), kind: 'primary', value: () => null }] });
export const showVuln = (v) => modal({ title: v.id, wide: true, body: vulnDetail(v), actions: [{ label: t('Close'), kind: 'primary', value: () => null }] });

/**
 * The weaknesses and vulnerabilities of the assets linked to a risk (or of one asset). `data` is what
 * /api/risks/:id/weaknesses returns ({ assets: [...] }). With `editable`, each item has buttons carrying
 * data-wk-act (confirm, dismiss, fixed, reset, treat) and data-asset / data-key.
 */
export function weakPanel(data, { editable = false, showAll = false, decisions = null } = {}) {
  // On an asset page the decisions belong to each risk: show them with the risk's reference.
  const standing = (it) => {
    if (!decisions) return statusTag(it.status);
    return decisions.filter((d) => d.key === it.key).map((d) => html`<a class="small nowrap" href="#/registers/${d.register_id}/risks/${d.risk_id}?weak=1">${d.ref} ${statusTag(d.status)}</a>`);
  };
  const groups = data.assets ?? [];
  if (!groups.length) return html`<p class="muted small">${t('Link the assets this risk affects to see their usual weaknesses and known vulnerabilities.')}</p>`;
  const item = (asset, it, kind) => {
    const isVuln = kind === 'vuln';
    const w = isVuln ? null : weaknessById.get(it.id);
    if (!isVuln && !w) return '';
    const hidden = !showAll && ['dismissed', 'fixed'].includes(it.status);
    const title = isVuln ? html`<b>${it.id}</b> ${it.title || it.description.slice(0, 120)}` : html`<b>${t(w.title)}</b>`;
    const sub = isVuln ? t(CONFIDENCE[it.confidence]) : t(REASON[it.reason]);
    const btn = (act, label, extra = '') => html`<button type="button" class="btn btn-sm ${extra}" data-wk-act="${act}" data-asset="${asset.id}" data-key="${it.key}">${label}</button>`;
    return html`<div class="wk-row ${it.status === 'new' ? 'is-new' : ''} ${hidden ? 'hidden wk-done' : ''}">
      <div class="wk-main">${sevTag(isVuln ? it.severity : w.severity)} ${isVuln ? kevTag(it) : ''} ${title}
        <div class="small muted">${sub}${isVuln && it.fix ? ` · ${t('Fix')}: ${it.fix.slice(0, 140)}` : ''}</div>${it.note ? html`<div class="small">${it.note}</div>` : ''}</div>
      <div class="wk-side">${standing(it)}
        <button type="button" class="link small" data-wk-show="${it.key}" data-asset="${asset.id}">${t('Details')}</button>
        ${editable
          ? html`<div class="wk-acts">${it.status !== 'confirmed' ? btn('confirm', t('Applies')) : ''}${btn('treat', t('Treat'), 'primary')}${it.status !== 'dismissed' ? btn('dismiss', t('Not applicable')) : ''}${it.status !== 'fixed' ? btn('fixed', t('Fixed')) : ''}${it.status && it.status !== 'new' ? btn('reset', t('Reset')) : ''}</div>`
          : ''}</div></div>`;
  };
  return groups.map(({ asset, platform, weaknesses, vulns, vulnTotal }) => {
    const nNew = [...weaknesses, ...vulns].filter((x) => x.status === 'new').length;
    const nDone = [...weaknesses, ...vulns].filter((x) => ['dismissed', 'fixed'].includes(x.status)).length;
    // The most relevant first (they arrive ranked), with the ones already decided on; the rest is folded.
    const first = weaknesses.filter((w, i) => i < 6 || w.status);
    const rest = weaknesses.filter((w) => !first.includes(w));
    return html`<details class="wk-asset" ${nNew || groups.length === 1 ? 'open' : ''}>
      <summary><b>${asset.ref}</b> ${asset.name}
        ${platform ? html`<span class="tag">${platform.label}${platform.guessed ? ` (${t('guessed')})` : ''}${asset.tech?.version ? ` ${asset.tech.version}` : ''}</span>` : html`<span class="tag">${t('No platform recorded')}</span>`}
        <span class="small muted">${t.n(weaknesses.length, '{n} usual weakness', '{n} usual weaknesses')} · ${t.n(vulnTotal, '{n} known vulnerability', '{n} known vulnerabilities')}</span>
        ${nNew ? html`<span class="tag amber">${t.n(nNew, '{n} new', '{n} new')}</span>` : ''}</summary>
      ${vulns.length ? html`<h4>${t('Known vulnerabilities')}</h4>${vulns.map((v) => item(asset, v, 'vuln'))}${vulnTotal > vulns.length ? html`<p class="small muted">${t('Showing the {n} most relevant.', { n: vulns.length })}</p>` : ''}` : ''}
      ${weaknesses.length ? html`<h4>${t('Usual weaknesses')}</h4>${first.map((w) => item(asset, w, 'wk'))}${rest.length ? html`<details class="wk-more"><summary class="small">${t('Show {n} more', { n: rest.length })}</summary>${rest.map((w) => item(asset, w, 'wk'))}</details>` : ''}` : ''}
      ${!vulns.length && !weaknesses.length ? html`<p class="muted small">${t('Nothing known for this asset. Record its platform or product in the asset register.')}</p>` : ''}
      ${nDone && !showAll ? html`<button type="button" class="link small" data-wk-showall>${t.n(nDone, 'Show {n} fixed or not applicable', 'Show {n} fixed or not applicable')}</button>` : ''}
    </details>`;
  });
}

/** Find an item of the panel data by asset and key. */
export function findItem(data, assetId, key) {
  const g = (data.assets ?? []).find((x) => x.asset.id === assetId);
  if (!g) return null;
  return { group: g, item: [...g.weaknesses, ...g.vulns].find((x) => x.key === key) };
}

/** Show the detail of a panel item. */
export function showItem(data, assetId, key) {
  const f = findItem(data, assetId, key);
  if (!f?.item) return;
  if (key.startsWith('vuln:')) return showVuln(f.item);
  const w = weaknessById.get(f.item.id);
  if (w) showWeakness(w);
}

/** Text added to a risk's vulnerability field when an item is confirmed. */
export function itemLine(group, it) {
  const what = it.key.startsWith('vuln:') ? `${it.id}${it.title ? ` (${it.title})` : ''}` : t(weaknessById.get(it.id)?.title ?? it.id);
  return `• ${what} — ${group.asset.ref} ${group.asset.name}`;
}

void raw;
