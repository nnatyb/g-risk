// Knowledge-base widgets shared by the library, the registers and the risk page: category and sector
// pickers, scenario and control details, adding scenarios to a register and the identification workshop.
import { html, raw, mount, $, $$, on, toast, modal } from './dom.js';
import { t } from './i18n.js';
import { api } from './api.js';
import { can, go } from './shell.js';
import {
  CATEGORIES,
  DOMAINS,
  CONTROL_TYPES,
  CONTROL_TYPE_HELP,
  CONTROL_NATURES,
  STRATEGIES,
  EFFORT,
  CONTROL_FAMILIES,
  SCENARIOS,
  categoryById,
  domainById,
  sourceById,
  controlById,
  familyOf,
  rankScenarios,
} from '/core/kb/index.js';
import { THREATS } from '/core/assets.js';

export const catLabel = (id) => (categoryById.get(id) ? t(categoryById.get(id).label) : '');
export const catTag = (id) => (categoryById.get(id) ? html`<span class="tag cat nowrap">${categoryById.get(id).icon} ${catLabel(id)}</span>` : '');
export const domainLabel = (id) => (domainById.get(id) ? t(domainById.get(id).label) : id);

export function categorySelect(name, value, { empty = t('No category'), attrs = '' } = {}) {
  return html`<select name="${name}" ${raw(attrs)}><option value="">${empty}</option>${CATEGORIES.map((c) => html`<option value="${c.id}" ${c.id === value ? 'selected' : ''}>${c.icon} ${t(c.label)}</option>`)}</select>`;
}

/** Sector checkboxes (name="domains"). */
export function domainChecks(selected = [], { compact = false } = {}) {
  return html`<div class="dom-checks ${compact ? 'compact' : ''}">${DOMAINS.map((d) => html`<label class="pill-check" title="${t(d.description)}"><input type="checkbox" name="domains" value="${d.id}" ${selected.includes(d.id) ? 'checked' : ''}> ${t(d.label)}</label>`)}</div>`;
}
export const readDomains = (root) => $$('input[name=domains]:checked', root).map((x) => x.value);

/** Five dots for a 1–5 rating. */
export const dots = (n, label) => html`<span class="dots" title="${label}: ${n}/5">${'●'.repeat(n)}<span class="off">${'●'.repeat(5 - n)}</span></span>`;

const refList = (refs) => (refs?.length ? html`<div class="refs">${refs.map((r) => html`<span class="tag ref">${r}</span>`)}</div>` : '');

export function controlLine(c, extra = '') {
  return html`<div class="ctl-line"><div><b>${t(c.name)}</b> <span class="tag" title="${t(CONTROL_TYPE_HELP[c.type] ?? '')}">${t(CONTROL_TYPES[c.type] ?? c.type)}</span><span class="tag">${t(EFFORT[c.effort] ?? '')}</span>${extra}</div><div class="small muted">${t(c.description)}</div></div>`;
}

export function scenarioDetail(s) {
  const src = sourceById.get(s.source);
  const threat = THREATS.find((x) => x.id === s.threat);
  const ctls = s.controls.map((id) => controlById.get(id)).filter(Boolean);
  return html`<div class="scn-detail">
    <div style="margin-bottom:8px">${catTag(s.cat)}${(s.domains ?? []).map((d) => html`<span class="tag blue">${domainLabel(d)}</span>`)}${src ? html`<span class="tag">${t('Source: {source}', { source: t(src.label) })}</span>` : ''}${threat ? html`<span class="tag">${t(threat.label)}</span>` : ''}</div>
    <p>${t(s.description)}</p>
    <div class="grid2 small">
      ${s.cause ? html`<div><div class="field-label">${t('Cause')}</div>${t(s.cause)}</div>` : ''}
      ${s.consequence ? html`<div><div class="field-label">${t('Consequence')}</div>${t(s.consequence)}</div>` : ''}
      ${s.vulnerability ? html`<div><div class="field-label">${t('Vulnerability')}</div>${t(s.vulnerability)}</div>` : ''}
      <div><div class="field-label">${t('Typical rating')}</div>${t('Likelihood')} ${dots(s.likelihood, t('Likelihood'))} · ${t('Impact')} ${dots(s.impact, t('Impact'))}</div>
    </div>
    ${s.kri ? html`<div class="small" style="margin-top:8px"><span class="field-label">${t('Indicator to watch')}</span> ${t(s.kri)}</div>` : ''}
    <h3 style="margin-top:14px">${t('Proposed controls')}</h3>
    <div class="ctl-list">${ctls.map((c) => controlLine(c))}</div>
    ${refList(s.refs)}
  </div>`;
}

export function controlDetail(c) {
  const used = SCENARIOS.filter((s) => s.controls.includes(c.id));
  return html`<div>
    <div style="margin-bottom:8px"><span class="tag blue">${t(CONTROL_FAMILIES[familyOf(c)] ?? '')}</span><span class="tag" title="${t(CONTROL_TYPE_HELP[c.type] ?? '')}">${t(CONTROL_TYPES[c.type] ?? c.type)}</span><span class="tag">${t(CONTROL_NATURES[c.nature] ?? c.nature)}</span>${c.strategy.map((x) => html`<span class="tag green">${t(STRATEGIES[x] ?? x)}</span>`)}<span class="tag amber">${t(EFFORT[c.effort] ?? '')}</span>${(c.domains ?? []).map((d) => html`<span class="tag blue">${domainLabel(d)}</span>`)}</div>
    <p>${t(c.description)}</p>
    ${c.guidance ? html`<div class="small"><div class="field-label">${t('How to start')}</div>${t(c.guidance)}</div>` : ''}
    ${c.evidence ? html`<div class="small" style="margin-top:8px"><div class="field-label">${t('Evidence an auditor would ask for')}</div>${t(c.evidence)}</div>` : ''}
    ${refList(c.refs)}
    ${used.length ? html`<h3 style="margin-top:14px">${t.n(used.length, 'Treats {n} library scenario', 'Treats {n} library scenarios')}</h3><ul class="plain small">${used.slice(0, 12).map((s) => html`<li>${categoryById.get(s.cat)?.icon} ${t(s.title)}</li>`)}${used.length > 12 ? html`<li class="muted">…</li>` : ''}</ul>` : ''}
  </div>`;
}

export async function showScenario(s, { addable = true } = {}) {
  const r = await modal({
    title: t(s.title),
    wide: true,
    body: scenarioDetail(s),
    actions: [{ label: t('Close'), value: () => null }, ...(addable ? [{ label: t('Add to a register…'), kind: 'primary', value: () => 'add' }] : [])],
  });
  if (r === 'add') addScenariosToRegister([s.id]);
}

export async function showControl(c) {
  await modal({ title: t(c.name), wide: true, body: controlDetail(c), actions: [{ label: t('Close'), value: () => null }] });
}

/** Ask which register, then create draft risks from these scenarios there. */
export async function addScenariosToRegister(ids, { registerId = null } = {}) {
  const regs = (await api.get('/api/registers')).filter((r) => can(r.myRole, 'contributor'));
  if (!regs.length) return toast(t('You need a register where you can add risks. Ask a risk manager to share one with you.'), 'error');
  const res = await modal({
    title: t.n(ids.length, 'Add {n} scenario to a register', 'Add {n} scenarios to a register'),
    body: html`<label class="field"><span>${t('Register')}</span><select id="lib-reg">${regs.map((r) => html`<option value="${r.id}" ${r.id === registerId ? 'selected' : ''}>${r.name}</option>`)}</select></label>
      <label class="check"><input type="checkbox" id="lib-rate" checked> <div>${t('Use typical ratings as a starting point')}<div class="help">${t('Each risk starts with the scenario’s typical likelihood and impact, to review.')}</div></div></label>
      <p class="help">${t('Each scenario becomes a draft risk with its fields filled from the library. Scenarios already in the register are skipped.')}</p>`,
    actions: [{ label: t('Cancel'), value: () => null }, { label: t('Add'), kind: 'primary', value: (root) => ({ id: $('#lib-reg', root).value, ratings: $('#lib-rate', root).checked }) }],
  });
  if (!res) return;
  try {
    const out = await api.post(`/api/registers/${res.id}/from-library`, { scenario_ids: ids, ratings: res.ratings });
    toast(createdMessage(out));
    if (out.created === 1) go(`#/registers/${res.id}/risks/${out.risks[0]}`);
    else go(`#/registers/${res.id}?view=risks`);
  } catch (e) {
    toast(e.message, 'error');
  }
}

export const createdMessage = (out) =>
  out.skipped ? t('{created} — {skipped}', { created: t.n(out.created, '{n} risk created', '{n} risks created'), skipped: t.n(out.skipped, '{n} already in the register', '{n} already in the register (skipped)') }) : t.n(out.created, '{n} risk created', '{n} risks created');

/**
 * Identification workshop: for each category, the questions to ask and the library scenarios ranked for the
 * register (sector, methodology, assets), plus your own risks. Creates the chosen ones as draft risks.
 * @returns {Promise<boolean>} true when risks were created
 */
export async function identifyWizard(reg) {
  const method = reg.methodology;
  let domains = reg.config?.domains?.length ? [...reg.config.domains] : ['general'];
  const assetTypes = [...new Set((reg.assetRegister?.assets ?? []).map((a) => a.type))];
  const chosen = new Set();
  const custom = []; // { title, category }
  let current = 'suggested';
  let query = '';
  const ordered = () => {
    const focus = new Set(domains.flatMap((d) => domainById.get(d)?.focus ?? []));
    return [...CATEGORIES].sort((a, b) => Number(focus.has(b.id)) - Number(focus.has(a.id)));
  };
  const ranked = (cats) => rankScenarios({ domains, categories: cats, method, assetTypes, risks: reg.risks, query, t });
  const countIn = (cat) => [...chosen].filter((id) => SCENARIOS.find((s) => s.id === id)?.cat === cat).length + custom.filter((c) => c.category === cat).length;

  const leftHtml = () => {
    const focus = new Set(domains.flatMap((d) => domainById.get(d)?.focus ?? []));
    return html`<button type="button" class="cat-pill ${current === 'suggested' ? 'on' : ''}" data-cat="suggested">✦ ${t('Suggested for you')}</button>
      ${ordered().map((c) => {
        const n = countIn(c.id);
        const have = reg.risks.filter((r) => r.meta?.category === c.id).length;
        return html`<button type="button" class="cat-pill ${current === c.id ? 'on' : ''}" data-cat="${c.id}" title="${t(c.description)}">${c.icon} ${t(c.label)}${focus.has(c.id) ? html` <span class="star" title="${t('A key category in your sector')}">★</span>` : ''}<span class="counts">${have ? html`<span class="have" title="${t('Already in the register')}">${have}</span>` : ''}${n ? html`<span class="badge">${n}</span>` : ''}</span></button>`;
      })}`;
  };
  const rightHtml = () => {
    const cat = categoryById.get(current);
    const list = current === 'suggested' ? ranked([]).filter((x) => !x.existing).slice(0, 20) : ranked([current]);
    return html`${cat
        ? html`<p class="muted small" style="margin-top:0">${t(cat.description)}</p>
          <div class="prompts"><div class="field-label">${t('Questions to ask in the workshop')}</div><ul>${cat.prompts.map((p) => html`<li>${t(p)}</li>`)}</ul></div>`
        : html`<p class="muted small" style="margin-top:0">${t('The scenarios most relevant to your sector, methodology and assets, across all categories.')}</p>`}
      <div class="scn-pick">${list.length
        ? list.map(({ scenario: s, reasons, existing }) => html`<label class="scn-row ${existing ? 'have' : ''}">
            <input type="checkbox" value="${s.id}" ${chosen.has(s.id) ? 'checked' : ''} ${existing ? 'disabled' : ''}>
            <div style="flex:1"><div><b>${t(s.title)}</b> ${current === 'suggested' ? catTag(s.cat) : ''}${existing ? html`<span class="tag green">${t('In the register: {ref}', { ref: existing.ref })}</span>` : ''}</div>
              <div class="small muted">${t(s.description)}</div>
              ${reasons.length ? html`<div class="small why">${reasons.join(' · ')}</div>` : ''}</div>
            <button type="button" class="link small" data-more="${s.id}" title="${t('Details and proposed controls')}">${t('Details')}</button></label>`)
        : html`<p class="muted">${t('No library scenario matches.')}</p>`}</div>
      ${cat ? html`<div class="custom-add"><div class="field-label">${t('Your own risks in this category')}</div>
          ${custom.filter((c) => c.category === current).map((c) => html`<div class="tag blue">${c.title} <button type="button" class="link" data-unc="${custom.indexOf(c)}" aria-label="${t('Remove')}">✕</button></div>`)}
          <div style="display:flex;gap:6px"><input type="text" id="cust" placeholder="${t('Type a risk the questions brought up, then press Enter')}" style="flex:1"><button type="button" class="btn btn-sm" id="cust-add">${t('Add')}</button></div></div>` : ''}`;
  };
  const footNote = (root) => mount($('#wz-count', root), t.n(chosen.size + custom.length, '{n} risk selected', '{n} risks selected'));

  const res = await modal({
    title: t('Identify risks'),
    wide: true,
    body: html`<div class="wizard-identify">
      <div class="wz-top"><div class="field-label">${t('Your sector')}</div>${domainChecks(domains, { compact: true })}
        <input type="search" id="wz-q" aria-label="${t('Search the library…')}" placeholder="${t('Search the library…')}"></div>
      <div class="wz-cols"><nav class="wz-left"></nav><div class="wz-right"></div></div>
      <div class="wz-foot"><label class="check" style="margin:0"><input type="checkbox" id="wz-rate" checked> ${t('Use typical ratings as a starting point')}</label><span class="muted small" id="wz-count"></span></div>
    </div>`,
    actions: [
      { label: t('Cancel'), value: () => null },
      {
        label: t('Create the selected risks'),
        kind: 'primary',
        value: async (root) => {
          if (!chosen.size && !custom.length) {
            toast(t('Select scenarios, or add your own risks, first.'), 'error');
            return false;
          }
          try {
            return await api.post(`/api/registers/${reg.id}/from-library`, { scenario_ids: [...chosen], custom, ratings: $('#wz-rate', root).checked });
          } catch (e) {
            toast(e.message, 'error');
            return false;
          }
        },
      },
    ],
    onMount(root) {
      const draw = () => {
        mount($('.wz-left', root), leftHtml());
        mount($('.wz-right', root), rightHtml());
        footNote(root);
      };
      draw();
      on(root, 'click', '[data-cat]', (e, b) => {
        current = b.dataset.cat;
        draw();
        $('.wz-right', root).scrollTop = 0;
      });
      on(root, 'change', '.scn-row input[type=checkbox]', (e, cb) => {
        cb.checked ? chosen.add(cb.value) : chosen.delete(cb.value);
        mount($('.wz-left', root), leftHtml());
        footNote(root);
      });
      on(root, 'click', '[data-more]', (e, b) => {
        e.preventDefault();
        const s = SCENARIOS.find((x) => x.id === b.dataset.more);
        modal({ title: t(s.title), wide: true, body: scenarioDetail(s), actions: [{ label: t('Close'), value: () => null }] });
      });
      on(root, 'change', 'input[name=domains]', () => {
        domains = readDomains(root);
        if (!domains.length) domains = ['general'];
        draw();
      });
      $('#wz-q', root).addEventListener('input', (e) => {
        query = e.target.value.trim();
        mount($('.wz-right', root), rightHtml());
      });
      const addCustom = () => {
        const input = $('#cust', root);
        const v = input?.value.trim();
        if (!v) return;
        custom.push({ title: v, category: current });
        draw();
        $('#cust', root)?.focus();
      };
      on(root, 'click', '#cust-add', addCustom);
      on(root, 'keydown', '#cust', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addCustom();
        }
      });
      on(root, 'click', '[data-unc]', (e, b) => {
        custom.splice(Number(b.dataset.unc), 1);
        draw();
      });
    },
  });
  if (!res) return false;
  toast(createdMessage(res));
  // Remember the sector for next time when it changed and the person may edit the register.
  const before = reg.config?.domains ?? [];
  if (can(reg.myRole, 'editor') && domains.join() !== before.join()) api.put(`/api/registers/${reg.id}`, { domains }).catch(() => {});
  return true;
}
