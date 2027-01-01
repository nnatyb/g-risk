// Interactive mind-map widget: pan, zoom, collapse/expand, click to navigate, export SVG/PNG.
import { renderMindMapSvg, defaultCollapsed, collectIds, statusSummary, STATUS } from '/core/mindmap.js';
import { html, mount, esc } from './dom.js';
import { t } from './i18n.js';

export function mountMindMap(host, tree, { title = t('Mind map'), key = 'map', height = 520, onNavigate, tasks = true } = {}) {
  const storeKey = `cypher-risk:mm:${key}`;
  let collapsed;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storeKey) ?? 'null');
    collapsed = saved ? new Set(saved) : defaultCollapsed(tree);
  } catch {
    collapsed = defaultCollapsed(tree);
  }
  let view = { s: 1, x: 0, y: 0 };
  let fitted = false;
  let lastFit = null;

  mount(host, html`
    <div class="mm" style="--mm-h:${height}px">
      <div class="mm-bar">
        <div class="mm-legend"></div>
        <div class="mm-tools">
          <button class="icon-btn" data-mm="in" title="${t('Zoom in')}" aria-label="${t('Zoom in')}">＋</button>
          <button class="icon-btn" data-mm="out" title="${t('Zoom out')}" aria-label="${t('Zoom out')}">－</button>
          <button class="btn btn-sm" data-mm="fit">${t('Fit')}</button>
          <button class="btn btn-sm" data-mm="expand">${t('Expand all')}</button>
          <button class="btn btn-sm" data-mm="collapse">${t('Collapse')}</button>
          <button class="btn btn-sm" data-mm="svg" title="${t('Export as SVG')}">SVG</button>
          <button class="btn btn-sm" data-mm="png" title="${t('Export as PNG')}">PNG</button>
          <button class="btn btn-sm" data-mm="full" title="${t('Full screen')}" aria-label="${t('Full screen')}">⛶</button>
        </div>
      </div>
      <div class="mm-viewport" tabindex="0" aria-label="${title}"><div class="mm-canvas"></div></div>
      <div class="mm-hint">${t('Drag to pan · scroll to zoom · click ⊕/− to expand · click a linked item to open it')}</div>
    </div>`);
  const root = host.querySelector('.mm');
  const vp = host.querySelector('.mm-viewport');
  const canvas = host.querySelector('.mm-canvas');
  const legend = host.querySelector('.mm-legend');

  function apply() {
    canvas.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
  }

  function fit() {
    const svg = canvas.querySelector('svg');
    if (!svg) return;
    const w = Number(svg.getAttribute('width'));
    const h = Number(svg.getAttribute('height'));
    const W = vp.clientWidth || 800;
    const H = vp.clientHeight || height;
    view.s = Math.min(1.15, Math.max(0.2, Math.min(W / w, H / h) * 0.96));
    view.x = (W - w * view.s) / 2;
    view.y = (H - h * view.s) / 2;
    apply();
    lastFit = { ...view };
  }
  // The menu or the assistant opened, or the window changed: fit again, unless the person moved the map.
  new ResizeObserver(() => lastFit && ['s', 'x', 'y'].every((k) => view[k] === lastFit[k]) && fit()).observe(vp);

  function render() {
    canvas.innerHTML = renderMindMapSvg(tree, { collapsed, interactive: true, title, t });
    const sum = statusSummary(tree);
    const total = sum.done + sum.todo + sum.warn + sum.alert;
    legend.innerHTML = tasks && total
      ? `<span class="mm-progress">${t('<b>{done} of {total}</b> tasks done', { done: sum.done, total })}</span>` +
        ['done', 'todo', 'warn', 'alert']
          .filter((k) => sum[k])
          .map((k) => `<span class="mm-key"><i style="background:${STATUS[k].color}"></i>${esc(t(STATUS[k].label))} ${sum[k]}</span>`)
          .join('')
      : `<span class="mm-progress">${esc(title)}</span>`;
    sessionStorage.setItem(storeKey, JSON.stringify([...collapsed]));
    if (!fitted) {
      requestAnimationFrame(() => {
        fit();
        fitted = true;
      });
    }
  }

  // Zoom keeping the point under the cursor fixed.
  function zoom(factor, cx = vp.clientWidth / 2, cy = vp.clientHeight / 2) {
    const s = Math.min(3, Math.max(0.15, view.s * factor));
    view.x = cx - ((cx - view.x) * s) / view.s;
    view.y = cy - ((cy - view.y) * s) / view.s;
    view.s = s;
    apply();
  }

  vp.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = vp.getBoundingClientRect();
    zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  let drag = null;
  vp.addEventListener('pointerdown', (e) => {
    if (e.target.closest('[data-toggle],[data-href]')) return;
    drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
    vp.setPointerCapture(e.pointerId);
    vp.classList.add('dragging');
  });
  vp.addEventListener('pointermove', (e) => {
    if (!drag) return;
    view.x = drag.vx + e.clientX - drag.x;
    view.y = drag.vy + e.clientY - drag.y;
    apply();
  });
  const end = () => {
    drag = null;
    vp.classList.remove('dragging');
  };
  vp.addEventListener('pointerup', end);
  vp.addEventListener('pointercancel', end);

  function activate(target) {
    const tg = target.closest('[data-toggle]');
    if (tg) {
      const id = tg.dataset.toggle;
      collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id);
      render();
      return true;
    }
    const n = target.closest('[data-href]');
    if (n) {
      if (onNavigate) onNavigate(n.dataset.href);
      else location.hash = n.dataset.href.replace(/^#/, '');
      return true;
    }
    return false;
  }
  canvas.addEventListener('click', (e) => activate(e.target));
  canvas.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const g = e.target.closest('.mm-node');
    if (!g) return;
    e.preventDefault();
    const tg = g.querySelector('[data-toggle]');
    activate(g.dataset.href || !tg ? g : tg);
  });

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mm]');
    if (!b) return;
    const a = b.dataset.mm;
    if (a === 'in') zoom(1.2);
    if (a === 'out') zoom(1 / 1.2);
    if (a === 'fit') fit();
    if (a === 'expand') {
      collapsed = new Set();
      render();
      requestAnimationFrame(fit);
    }
    if (a === 'collapse') {
      collapsed = collectIds(tree, (n) => n !== tree && n.children?.length && !tree.children.includes(n));
      render();
      requestAnimationFrame(fit);
    }
    if (a === 'svg') exportSvg();
    if (a === 'png') exportPng();
    if (a === 'full') {
      root.classList.toggle('mm-full');
      requestAnimationFrame(fit);
    }
  });

  function fileName(ext) {
    return `${title.replace(/[^\w-]+/g, '_').slice(0, 60)}.${ext}`;
  }
  function staticSvg() {
    return renderMindMapSvg(tree, { collapsed, interactive: false, title, t });
  }
  function save(href, name) {
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
  }
  function exportSvg() {
    save(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(staticSvg())}`, fileName('svg'));
  }
  function exportPng() {
    const svg = staticSvg();
    const w = Number(svg.match(/width="(\d+)"/)[1]);
    const h = Number(svg.match(/height="(\d+)"/)[1]);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const c = document.createElement('canvas');
      c.width = w * scale;
      c.height = h * scale;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, w, h);
      save(c.toDataURL('image/png'), fileName('png'));
    };
    img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
  }

  render();
  return {
    update(next) {
      tree = next;
      render();
    },
    fit,
  };
}
