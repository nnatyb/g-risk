// Reusable risk visuals: heat maps, level bars, task checklists, mind-map cards.
import { heatmapGrid } from '/core/engine.js';
import { heatmapCounts, bandsOf } from '/core/stats.js';
import { STATUS } from '/core/mindmap.js';
import { html, raw, textOn } from './dom.js';
import { mountMindMap } from './mindmap-view.js';
import { go } from './shell.js';
import { t } from './i18n.js';

export function heatmap(method, risks, which, title) {
  const g = heatmapGrid(method);
  if (!g) return '';
  const counts = heatmapCounts(method, risks, which);
  const rows = [...g.rows.keys()].reverse();
  return html`<div>
    <div class="field-label">${title}</div>
    <div class="heat" style="grid-template-columns: auto repeat(${g.cols.length}, 52px)">
      ${rows.map(
        (li) => html`<div class="ax" title="${g.rows[li].label}">${g.rows[li].label}</div>${g.cols.map((c, ii) => {
          const res = g.grid[li][ii];
          const refs = counts[li][ii];
          const color = res.band?.color ?? '#ccc';
          return html`<div class="cell ${refs.length ? '' : 'zero'}" style="background:${color};color:${textOn(color)}" title="${g.rows[li].label} × ${c.label}: ${res.band?.label ?? ''}${refs.length ? ` — ${refs.join(', ')}` : ''}">${refs.length || ''}</div>`;
        })}`,
      )}
      <div></div>${g.cols.map((c) => html`<div class="axb" title="${c.label}">${g.axes.impact.ranges ? c.label : c.value}</div>`)}
    </div>
    <div class="small muted" style="margin-top:4px">↑ ${g.axes.likelihood.label} · → ${g.axes.impact.label}</div>
    ${g.modified.length && risks.length ? html`<div class="small muted">${t('Placed before adjustment by: {names}. The level of each risk includes it.', { names: g.modified.join(', ') })}</div>` : ''}
  </div>`;
}

export function bandBars(method, counts, total) {
  const bands = bandsOf(method).slice().reverse();
  return html`<div class="bars">
    ${bands.map((b) => {
      const n = counts.byBand[b.id] ?? 0;
      return html`<div class="bar"><span class="lbl">${b.label}</span><span class="track"><span class="fill" style="display:block;width:${total ? (100 * n) / total : 0}%;background:${b.color}"></span></span><span class="n">${n}</span></div>`;
    })}
    <div class="bar"><span class="lbl muted">${t('Not assessed')}</span><span class="track"><span class="fill" style="display:block;width:${total ? (100 * counts.unassessed) / total : 0}%;background:#b8c0cc"></span></span><span class="n">${counts.unassessed}</span></div>
  </div>`;
}

export function taskList(tasks, { onClick } = {}) {
  const done = tasks.filter((task) => task.status === 'done').length;
  return html`
    <div class="small">${raw(t('<b>{done} of {total}</b> tasks done', { done, total: tasks.length }))}</div>
    <div class="progress"><div style="width:${tasks.length ? (100 * done) / tasks.length : 0}%"></div></div>
    <ul class="tasks">${tasks.map(
      (task) => html`<li ${onClick && task.target ? html`style="cursor:pointer" data-task="${task.target}"` : ''}><span class="st ${task.status}" title="${STATUS[task.status] ? t(STATUS[task.status].label) : ''}">${task.status === 'done' ? '✓' : task.status === 'todo' ? '' : '!'}</span><div>${task.label}${task.note ? html`<span class="note">${task.note}</span>` : ''}</div></li>`,
    )}</ul>`;
}

// A card holding an interactive mind map; returns the widget so callers can update it live.
export function mapInto(host, tree, opts = {}) {
  return mountMindMap(host, tree, { onNavigate: (href) => go(href), ...opts });
}
