// Evidence files attached to an action, a control or an item of a framework: list, add, download, remove.
import { api } from './api.js';
import { html, mount, on, toast, confirmBox } from './dom.js';
import { t } from './i18n.js';

const MAX = 10 * 1024 * 1024;
export const size = (n) => (n >= 1048576 ? `${t.num(n / 1048576, { maximumFractionDigits: 1 })} ${t('MB')}` : `${t.num(Math.max(1, Math.round(n / 1024)))} ${t('KB')}`);

export const base64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error(t('This file could not be read')));
    r.readAsDataURL(file);
  });

/** files: those already known for this target, or none to load them. onChange(files) after an addition or removal. */
export async function evidenceBox(host, { registerId, kind, ref, editable, files = null, onChange = null }) {
  let list = files ?? (await api.get(`/api/registers/${registerId}/evidence`)).filter((e) => e.kind === kind && e.ref === ref);
  const box = document.createElement('div');
  host.replaceChildren(box);
  const draw = () =>
    mount(box, html`
      ${list.length
        ? html`<ul class="plain files">${list.map((e) => html`<li>📎 <a href="/api/evidence/${e.id}" download>${e.name}</a> <span class="small muted">${size(e.size)} · ${t.date(e.created_at)}${e.by_name ? ` · ${e.by_name}` : ''}</span>${editable ? html` <button type="button" class="link small" data-rm-file="${e.id}" aria-label="${t('Remove {name}', { name: e.name })}">✕</button>` : ''}</li>`)}</ul>`
        : html`<p class="small muted" style="margin:4px 0">${t('No evidence attached.')}</p>`}
      ${editable ? html`<label class="btn btn-sm file-btn">${t('+ Attach a file')}<input type="file" multiple></label> <span class="small muted">${t('Up to 10 MB each.')}</span>` : ''}`);
  draw();
  on(box, 'change', 'input[type=file]', async (e, input) => {
    e.stopPropagation();
    for (const f of [...input.files]) {
      if (f.size > MAX) {
        toast(t('{name} is larger than 10 MB', { name: f.name }), 'error');
        continue;
      }
      try {
        list = [...list, await api.post(`/api/registers/${registerId}/evidence`, { kind, ref, name: f.name, content: await base64(f) })];
      } catch (x) {
        toast(x.message, 'error');
      }
    }
    draw();
    onChange?.(list);
  });
  on(box, 'click', '[data-rm-file]', async (e, b) => {
    if (!(await confirmBox(t('Remove this file? It cannot be recovered.'), { okLabel: t('Remove'), danger: true }))) return;
    try {
      await api.del(`/api/evidence/${b.dataset.rmFile}`);
      list = list.filter((x) => x.id !== b.dataset.rmFile);
      draw();
      onChange?.(list);
    } catch (x) {
      toast(x.message, 'error');
    }
  });
}
