// The two side panels of the window: the menu on the left and the assistant on the right. Each one is made wider or
// narrower by dragging its edge (or with the arrow keys), and keeps its size in this browser.
import { t } from './i18n.js';

const read = (key, def) => {
  try {
    return localStorage.getItem(`cypher-risk:${key}`) ?? def;
  } catch {
    return def;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(`cypher-risk:${key}`, String(value));
  } catch {
    /* not remembered in a private window */
  }
};

/**
 * @param o { grip, name, side: 'left'|'right', min, max, size, closed, label, onChange }
 *   Dragged well under `min`, the panel folds; dragged out again, it opens.
 * @returns {{ open, toggle(force), label() }}
 */
export function sidePanel({ grip, name, side, min, max, size, closed = false, label, onChange = () => {} }) {
  const root = document.documentElement;
  const limit = () => Math.max(min, Math.min(max, Math.round(window.innerWidth * 0.45)));
  const clamp = (n) => Math.max(min, Math.min(limit(), Math.round(n)));
  let width = Number(read(`${name}-width`, size)) || size;
  let open = read(`${name}-open`, closed ? '0' : '1') === '1';

  function apply({ save = true } = {}) {
    const w = clamp(width);
    root.style.setProperty(`--${name}`, `${w}px`);
    root.dataset[name] = open ? 'open' : 'closed';
    grip.setAttribute('aria-valuenow', String(open ? w : 0));
    grip.setAttribute('aria-valuemax', String(limit()));
    if (save) {
      write(`${name}-width`, width);
      write(`${name}-open`, open ? 1 : 0);
    }
    onChange(open);
  }
  const toggle = (force = !open) => {
    open = force;
    apply();
  };
  const names = () => {
    grip.setAttribute('aria-label', label());
    grip.title = t('Drag to resize. Double-click for the usual size.');
  };

  grip.setAttribute('role', 'separator');
  grip.setAttribute('aria-orientation', 'vertical');
  grip.setAttribute('aria-valuemin', '0');
  grip.tabIndex = 0;
  grip.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    root.classList.add('resizing');
    const at = (x) => (side === 'left' ? x : window.innerWidth - x);
    const start = at(e.clientX);
    let moved = false;
    const move = (ev) => {
      const w = at(ev.clientX);
      if (!moved && Math.abs(w - start) < 4) return;
      moved = true;
      open = w > min * 0.65;
      if (open) width = clamp(w);
      apply({ save: false });
    };
    const end = () => {
      grip.removeEventListener('pointermove', move);
      root.classList.remove('resizing');
      if (moved) apply();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', end, { once: true });
  });
  grip.addEventListener('dblclick', () => {
    width = size;
    toggle(true);
  });
  grip.addEventListener('keydown', (e) => {
    const wider = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
    const narrower = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
    if (e.key === 'Enter' || e.key === ' ') toggle();
    else if (e.key === wider || e.key === narrower) {
      if (e.key === narrower && open && clamp(width) <= min) open = false;
      else if (!open) open = e.key === wider;
      else width = clamp(clamp(width) + (e.key === wider ? 16 : -16));
      apply();
    } else if (e.key === 'Home') {
      width = min;
      toggle(true);
    } else if (e.key === 'End') {
      width = limit();
      toggle(true);
    } else return;
    e.preventDefault();
  });
  window.addEventListener('resize', () => apply({ save: false }));
  names();
  apply({ save: false });
  return {
    get open() {
      return open;
    },
    toggle,
    names,
  };
}
