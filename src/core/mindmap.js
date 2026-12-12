// Mind-map layout and SVG rendering. Isomorphic: the browser adds interaction on top of the same
// SVG, and the report generator embeds it as a static picture.
//
// Node shape: { id, label, note?, status?: 'done'|'todo'|'warn'|'alert'|'info', href?, color?,
//               children?: Node[], collapsed?: boolean }

import { makeT, N_ } from './i18n.js';

const EN = makeT('en');

// Labels are English; translate where shown with t(STATUS[x].label).
export const STATUS = {
  done: { color: '#2e7d32', label: N_('Done'), glyph: '✓' },
  todo: { color: '#8a94a3', label: N_('To do'), glyph: '○' },
  warn: { color: '#b26a00', label: N_('Needs attention'), glyph: '!' },
  alert: { color: '#b42318', label: N_('Urgent'), glyph: '!' },
  info: { color: '#2f6fdb', label: N_('Information'), glyph: 'i' },
};

const PALETTE = ['#2f6fdb', '#0e8a7a', '#8e44ad', '#c2410c', '#b8860b', '#1d7fa8', '#b0306a', '#4c7a2e', '#5b5fc7', '#8a5a2b'];

const H_GAP = 44;
const V_GAP = 10;
const MAX_CHARS = 42;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clip = (s, n = MAX_CHARS) => {
  const str = String(s ?? '');
  return str.length > n ? `${str.slice(0, n - 1)}…` : str;
};

function measure(node, depth) {
  const text = clip(node.label, depth === 0 ? 34 : MAX_CHARS);
  const charW = depth === 0 ? 9.2 : depth === 1 ? 7.6 : 6.9;
  const statusPad = node.status ? 18 : 0;
  node._text = text;
  node._w = Math.round(Math.max(depth === 0 ? 140 : 60, text.length * charW + 28 + statusPad));
  node._h = depth === 0 ? 48 : depth === 1 ? 34 : 28;
}

function visibleChildren(node, collapsed) {
  if (!node.children?.length) return [];
  const isCollapsed = collapsed ? collapsed.has(node.id) : node.collapsed;
  return isCollapsed ? [] : node.children;
}

function subtreeHeight(node, depth, collapsed) {
  measure(node, depth);
  const kids = visibleChildren(node, collapsed);
  if (!kids.length) return (node._sh = node._h);
  const sum = kids.reduce((s, k) => s + subtreeHeight(k, depth + 1, collapsed), 0) + V_GAP * (kids.length - 1);
  return (node._sh = Math.max(node._h, sum));
}

function place(node, x, yTop, side, depth, collapsed, color, out) {
  node._x = x;
  node._y = yTop + node._sh / 2;
  node._side = side;
  node._depth = depth;
  node._color = node.color ?? color;
  out.push(node);
  const kids = visibleChildren(node, collapsed);
  let y = yTop + (node._sh - (kids.reduce((s, k) => s + k._sh, 0) + V_GAP * (kids.length - 1))) / 2;
  for (const k of kids) {
    const kx = x + side * (node._w / 2 + H_GAP + k._w / 2);
    place(k, kx, y, side, depth + 1, collapsed, node._color, out);
    y += k._sh + V_GAP;
  }
}

/**
 * Lay out a mind map. Returns { nodes, edges, bounds }.
 * `collapsed` (optional Set of ids) overrides the nodes' own `collapsed` flags.
 */
export function layoutMindMap(root, collapsed) {
  measure(root, 0);
  const first = visibleChildren(root, collapsed);
  first.forEach((c, i) => {
    subtreeHeight(c, 1, collapsed);
    c._branch = c.color ?? PALETTE[i % PALETTE.length];
  });
  // Split first-level branches into right and left halves of similar height, keeping their order.
  const total = first.reduce((s, c) => s + c._sh, 0);
  const right = [];
  const left = [];
  let acc = 0;
  for (const c of first) {
    if (acc < total / 2 || first.length < 3) right.push(c);
    else left.push(c);
    acc += c._sh;
  }
  if (first.length >= 2 && !left.length) left.push(right.pop());

  root._x = 0;
  root._y = 0;
  root._depth = 0;
  root._side = 0;
  root._color = root.color ?? '#1f3a5f';
  const nodes = [root];
  for (const [list, side] of [[right, 1], [left, -1]]) {
    const h = list.reduce((s, c) => s + c._sh, 0) + V_GAP * 2 * Math.max(0, list.length - 1);
    let y = -h / 2;
    for (const c of list) {
      const x = side * (root._w / 2 + H_GAP * 1.4 + c._w / 2);
      place(c, x, y, side, 1, collapsed, c._branch, nodes);
      y += c._sh + V_GAP * 2;
    }
  }
  const edges = [];
  const walk = (n) => {
    for (const k of visibleChildren(n, collapsed)) {
      edges.push([n, k]);
      walk(k);
    }
  };
  walk(root);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n._x - n._w / 2 - 22);
    maxX = Math.max(maxX, n._x + n._w / 2 + 22);
    minY = Math.min(minY, n._y - n._h / 2);
    maxY = Math.max(maxY, n._y + n._h / 2);
  }
  const pad = 24;
  return { nodes, edges, bounds: { x: minX - pad, y: minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad } };
}

function edgePath(p, c) {
  const side = c._side;
  const x1 = p._x + (p._depth === 0 ? side * (p._w / 2 - 6) : side * (p._w / 2));
  const y1 = p._y;
  const x2 = c._x - side * (c._w / 2);
  const y2 = c._y;
  const mx = (x1 + x2) / 2;
  return `M${x1.toFixed(1)},${y1.toFixed(1)} C${mx.toFixed(1)},${y1.toFixed(1)} ${mx.toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
}

function countDescendants(n) {
  return (n.children ?? []).reduce((s, k) => s + 1 + countDescendants(k), 0);
}

/**
 * Render to an SVG string.
 * opts: { collapsed?: Set, interactive?: boolean, title?: string, fontFamily?: string, t?: translator }
 */
export function renderMindMapSvg(root, opts = {}) {
  const t = opts.t ?? EN;
  const { nodes, edges, bounds } = layoutMindMap(root, opts.collapsed);
  const font = opts.fontFamily ?? "'Segoe UI', system-ui, -apple-system, Helvetica, Arial, sans-serif";
  const isCollapsed = (n) => (opts.collapsed ? opts.collapsed.has(n.id) : n.collapsed);
  let out = `<svg xmlns="http://www.w3.org/2000/svg" class="mindmap-svg" viewBox="${bounds.x.toFixed(0)} ${bounds.y.toFixed(0)} ${bounds.w.toFixed(0)} ${bounds.h.toFixed(0)}" width="${bounds.w.toFixed(0)}" height="${bounds.h.toFixed(0)}" font-family="${esc(font)}" role="img" aria-label="${esc(opts.title ?? root.label)}">`;
  out += `<title>${esc(opts.title ?? root.label)}</title>`;
  out += '<g class="mm-edges" fill="none">';
  for (const [p, c] of edges) {
    out += `<path d="${edgePath(p, c)}" stroke="${esc(c._color)}" stroke-opacity="${c._depth === 1 ? 0.9 : 0.55}" stroke-width="${c._depth === 1 ? 3 : 1.6}"/>`;
  }
  out += '</g><g class="mm-nodes">';
  for (const n of nodes) {
    const x = n._x - n._w / 2;
    const y = n._y - n._h / 2;
    const d = n._depth;
    const fill = d === 0 ? n._color : d === 1 ? n._color : '#ffffff';
    const stroke = d >= 2 ? n._color : 'none';
    const txt = d <= 1 ? '#ffffff' : '#1d232b';
    const r = d === 0 ? 12 : d === 1 ? 9 : 7;
    const attrs = opts.interactive ? ` data-id="${esc(n.id)}"${n.href ? ` data-href="${esc(n.href)}"` : ''} tabindex="0"` : '';
    out += `<g class="mm-node${n.href ? ' mm-link' : ''}${d === 0 ? ' mm-root' : ''}"${attrs}>`;
    const tip = [n.label, n.note, n.status && STATUS[n.status] ? t(STATUS[n.status].label) : null].filter(Boolean).join(' — ');
    out += `<title>${esc(tip)}</title>`;
    out += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${n._w}" height="${n._h}" rx="${r}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="1.4"/>`;
    let tx = n._x;
    if (n.status && STATUS[n.status]) {
      const s = STATUS[n.status];
      const cx = x + 14;
      out += `<circle cx="${cx.toFixed(1)}" cy="${n._y.toFixed(1)}" r="6.5" fill="${d <= 1 ? '#ffffff' : s.color}"/>`;
      out += `<text x="${cx.toFixed(1)}" y="${(n._y + 3.4).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="700" fill="${d <= 1 ? s.color : '#ffffff'}">${s.glyph}</text>`;
      tx += 9;
    }
    out += `<text x="${tx.toFixed(1)}" y="${(n._y + (d === 0 ? 5.5 : 4.3)).toFixed(1)}" text-anchor="middle" font-size="${d === 0 ? 15 : d === 1 ? 12.5 : 11.5}" font-weight="${d <= 1 ? 600 : 400}" fill="${txt}">${esc(n._text)}</text>`;
    if (n.children?.length && d > 0) {
      const cx = n._x + n._side * (n._w / 2 + 11);
      const closed = isCollapsed(n);
      out += `<g class="mm-toggle"${opts.interactive ? ` data-toggle="${esc(n.id)}"` : ''}><circle cx="${cx.toFixed(1)}" cy="${n._y.toFixed(1)}" r="${closed ? 10 : 7}" fill="#ffffff" stroke="${esc(n._color)}" stroke-width="1.4"/>`;
      out += `<text x="${cx.toFixed(1)}" y="${(n._y + 3.6).toFixed(1)}" text-anchor="middle" font-size="${closed ? 9 : 11}" font-weight="700" fill="${esc(n._color)}">${closed ? `+${countDescendants(n)}` : '−'}</text></g>`;
    }
    out += '</g>';
  }
  out += '</g></svg>';
  return out;
}

export function collectIds(root, pred = () => true, out = new Set()) {
  if (pred(root)) out.add(root.id);
  for (const k of root.children ?? []) collectIds(k, pred, out);
  return out;
}

// Ids collapsed by default (nodes flagged `collapsed` by the builders).
export function defaultCollapsed(root) {
  return collectIds(root, (n) => Boolean(n.collapsed && n.children?.length));
}

// Count tasks by status across a map: used for the "x of y done" summaries.
export function statusSummary(root) {
  const counts = { done: 0, todo: 0, warn: 0, alert: 0 };
  const walk = (n) => {
    if (counts[n.status] !== undefined && n.count !== false) counts[n.status]++;
    (n.children ?? []).forEach(walk);
  };
  walk(root);
  return counts;
}
