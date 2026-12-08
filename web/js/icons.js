// Monochrome vector icons (Lucide-style geometry, stroke = currentColor).
// Built with createElementNS so they work under the strict CSP (no innerHTML with markup).
const NS = 'http://www.w3.org/2000/svg';

const ICONS = {
  train: [
    { t: 'rect', x: '5', y: '3', w: '14', h: '14', rx: '3' },
    { t: 'path', d: 'M5 10h14M12 3v7' },
    { t: 'path', d: 'M9 17l-2 4M15 17l2 4' },
  ],
  bell: [
    { t: 'path', d: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9' },
    { t: 'path', d: 'M13.7 21a2 2 0 0 1-3.4 0' },
  ],
  user: [
    { t: 'path', d: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2' },
    { t: 'circle', cx: '12', cy: '7', r: '4' },
  ],
  moon: [{ t: 'path', d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z' }],
  sun: [
    { t: 'circle', cx: '12', cy: '12', r: '4' },
    { t: 'path', d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' },
  ],
  menu: [{ t: 'path', d: 'M4 6h16M4 12h16M4 18h16' }],
  close: [{ t: 'path', d: 'M18 6 6 18M6 6l12 12' }],
  search: [
    { t: 'circle', cx: '11', cy: '11', r: '7' },
    { t: 'path', d: 'm20 20-3.5-3.5' },
  ],
};

function el(tag, attrs) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

export function icon(name, { size = 18, cls = '', stroke = 1.8 } = {}) {
  const svg = el('svg', {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    'stroke-width': stroke, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': 'true', focusable: 'false',
  });
  if (cls) svg.setAttribute('class', cls);
  for (const node of ICONS[name] || ICONS.train) {
    if (node.t === 'path') svg.append(el('path', { d: node.d }));
    else if (node.t === 'circle') svg.append(el('circle', { cx: node.cx, cy: node.cy, r: node.r }));
    else svg.append(el('rect', { x: node.x, y: node.y, width: node.w, height: node.h, rx: node.rx }));
  }
  return svg;
}

// Replace the contents of a placeholder with a vector icon.
export function setIcon(node, name, opts) {
  if (!node) return;
  while (node.firstChild) node.removeChild(node.firstChild);
  node.append(icon(name, opts));
}

// Turn every <span data-icon="name"> marker in the static HTML into an SVG.
export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((n) => {
    setIcon(n, n.dataset.icon, { size: Number(n.dataset.size) || 18 });
  });
}
