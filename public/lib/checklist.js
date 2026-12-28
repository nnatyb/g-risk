// Guided checklist: walks through the categories of a methodology (STRIDE threats, feared events on personal data,
// Basel loss event types, AI trustworthiness characteristics) with a question and sample risks for each, and
// creates the risks that apply, already classified.
import { api } from './api.js';
import { html, $, $$, on, modal, toast } from './dom.js';
import { t } from './i18n.js';
import { optionLabel } from '/core/methodology-i18n.js';
import { checklistField, checklistIdeas } from '/core/kb/index.js';

/** Sample risks shown for an option: not in the register yet, and relevant to its sectors. */
function ideasFor(reg, list) {
  const sectors = reg.config?.domains ?? [];
  const used = new Set(reg.risks.map((r) => r.meta?.scenario));
  return list
    .filter((s) => !used.has(s.id) && (!s.domains?.length || s.methods?.includes(reg.methodology.id) || s.domains.some((d) => sectors.includes(d))))
    .slice(0, 5);
}

/** Open the checklist of a register. Resolves to true when risks were added. */
export async function openChecklist(reg) {
  const field = checklistField(reg.methodology);
  const ideas = checklistIdeas(reg.methodology, field);
  const covered = (option) => reg.risks.filter((r) => r.data?.[field.id] === option).length;
  const read = (root) => ({
    scenario_ids: $$('input[name=idea]:checked', root).map((x) => x.value),
    custom: $$('textarea[data-i]', root).flatMap((x) =>
      x.value.split('\n').map((line) => line.trim()).filter(Boolean).map((title) => ({ title, data: { [field.id]: field.options[Number(x.dataset.i)] } })),
    ),
  });
  const total = (root) => {
    const v = read(root);
    return v.scenario_ids.length + v.custom.length;
  };
  const out = await modal({
    title: t('Guided checklist: {name}', { name: field.label }),
    wide: true,
    body: html`<form id="ck"><p class="muted">${t('Take the questions one by one, with the people who know the subject. Tick the samples that apply and write your own risks, one per line. Skip what does not concern you.')}</p>
      ${field.options.map((o, i) => {
        const n = covered(o);
        const list = ideasFor(reg, ideas.get(o));
        return html`<section class="ck-item"><div class="card-head"><h3>${i + 1}. ${optionLabel(field, o)}</h3>${n ? html`<span class="tag green">✓ ${t.n(n, '{n} risk in the register', '{n} risks in the register')}</span>` : html`<span class="tag">${t('Nothing yet')}</span>`}</div>
          <p>${field.prompts[i]}</p>
          ${list.map((s) => html`<label class="check" title="${t(s.description)}"><input type="checkbox" name="idea" value="${s.id}"><span>${t(s.title)}</span></label>`)}
          <label class="field"><span class="small">${t('Your own risks, one per line')}</span><textarea rows="2" data-i="${i}"></textarea></label></section>`;
      })}
      <p class="small" id="ck-n" aria-live="polite"></p></form>`,
    actions: [
      { label: t('Cancel'), value: () => null },
      {
        label: t('Add these risks'),
        kind: 'primary',
        value: async (root) => {
          if (!total(root)) {
            toast(t('Tick a sample or write a risk first.'), 'error');
            return false;
          }
          try {
            return await api.post(`/api/registers/${reg.id}/from-library`, read(root));
          } catch (e) {
            toast(e.message, 'error');
            return false;
          }
        },
      },
    ],
    onMount(root) {
      const count = () => {
        const n = total(root);
        $('#ck-n', root).textContent = n ? t.n(n, '{n} risk will be added', '{n} risks will be added') : '';
      };
      on($('#ck', root), 'input', 'input, textarea', count);
      $('#ck', root).addEventListener('submit', (e) => e.preventDefault());
    },
  });
  if (!out) return false;
  toast(`${t.n(out.created, '{n} risk added', '{n} risks added')}${out.skipped ? ` · ${t.n(out.skipped, '{n} already in the register', '{n} already in the register')}` : ''}`);
  return out.created > 0;
}
