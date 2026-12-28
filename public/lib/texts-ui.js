// The texts of a risk in another language: used by reports, exports and lists shown in that language.
import { api } from './api.js';
import { html, $, $$, modal, toast } from './dom.js';
import { t, getLang, LANGS } from './i18n.js';

/** Opens the dialog; gives the saved translations, or null. `ai`: whether to offer a first version by the AI assistant. */
export async function textsDialog(risk, method) {
  const codes = Object.keys(LANGS);
  let lang = codes.find((l) => l !== getLang()) ?? codes[0];
  const texts = structuredClone(risk.translations ?? {});
  const ai = await api.get('/api/settings/ai').then((r) => r.settings.provider !== 'none', () => false);
  const rows = [
    ['title', t('Risk title'), risk.title, false],
    ...method.components.fields.filter((f) => ['text', 'textarea'].includes(f.type) && !f.same && risk.data?.[f.id]).map((f) => [f.id, f.label, risk.data[f.id], f.type === 'textarea']),
    ...(risk.treatment?.plan ? [['#plan', t('Notes on the plan'), risk.treatment.plan, true]] : []),
  ];
  const value = (id) => (id === 'title' ? texts[lang]?.title : id === '#plan' ? texts[lang]?.plan : texts[lang]?.data?.[id]) ?? '';
  const draw = (root) => {
    $('#tx-rows', root).innerHTML = String(html`${rows.map(([id, label, original, long]) => html`<div class="tx-row"><div><div class="small muted">${label}</div><div class="tx-src">${original}</div></div><div><textarea data-tx="${id}" rows="${long ? 3 : 2}" lang="${lang}" aria-label="${label} (${LANGS[lang].label})">${value(id)}</textarea></div></div>`)}`);
  };
  const keep = (root) => {
    const x = { data: {} };
    for (const el of $$('[data-tx]', root)) {
      const v = el.value.trim();
      if (!v) continue;
      if (el.dataset.tx === 'title') x.title = v;
      else if (el.dataset.tx === '#plan') x.plan = v;
      else x.data[el.dataset.tx] = v;
    }
    texts[lang] = x;
  };
  return modal({
    title: t('Texts in another language'),
    wide: true,
    body: html`<p class="muted small">${t('Reports, exports and lists in that language use these texts. A text left empty stays as it was written.')}</p>
      <div class="inline" style="justify-content:flex-start;margin-bottom:10px"><label class="inline" style="margin:0">${t('Language')} <select id="tx-lang">${codes.map((l) => html`<option value="${l}" ${l === lang ? 'selected' : ''}>${LANGS[l].label}</option>`)}</select></label>
        ${ai ? html`<button type="button" class="btn btn-sm" id="tx-ai">${t('✦ Propose a translation with AI')}</button>` : ''}</div>
      <div id="tx-rows"></div>`,
    actions: [
      { label: t('Cancel'), value: () => null },
      { label: t('Save'), kind: 'primary', value: async (root) => {
        keep(root);
        return (await api.put(`/api/risks/${risk.id}/translations`, { translations: texts })).translations;
      } },
    ],
    onMount(root) {
      draw(root);
      $('#tx-lang', root).addEventListener('change', (e) => {
        keep(root);
        lang = e.target.value;
        draw(root);
      });
      $('#tx-ai', root)?.addEventListener('click', async (e) => {
        e.target.disabled = true;
        try {
          const { result } = await api.post('/api/ai/run', { purpose: 'translateRisk', registerId: risk.register_id, riskId: risk.id, to: lang });
          for (const el of $$('[data-tx]', root)) {
            const v = result?.[el.dataset.tx === '#plan' ? 'plan' : el.dataset.tx];
            if (!el.value.trim() && typeof v === 'string') el.value = v;
          }
          toast(t('Read the proposal before saving: an AI translation can be wrong.'), 'info');
        } catch (err) {
          toast(err.message, 'error');
        }
        e.target.disabled = false;
      });
    },
  });
}
