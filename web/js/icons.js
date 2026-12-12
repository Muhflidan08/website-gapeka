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
  info: [
    { t: 'circle', cx: '12', cy: '12', r: '9' },
    { t: 'path', d: 'M12 11v5' },
    { t: 'dot', cx: '12', cy: '8', r: '1.1' },
  ],
  alert: [
    { t: 'path', d: 'M12 3 2 21h20L12 3z' },
    { t: 'path', d: 'M12 9v5' },
    { t: 'dot', cx: '12', cy: '17.5', r: '1.1' },
  ],
  mail: [
    { t: 'rect', x: '2', y: '5', w: '20', h: '14', rx: '3' },
    { t: 'path', d: 'm3 7 9 6 9-6' },
  ],
  search: [
    { t: 'circle', cx: '11', cy: '11', r: '7' },
    { t: 'path', d: 'm20 20-3.5-3.5' },
  ],
  star: [{ t: 'path', d: 'M12 2.6l2.9 5.9 6.5.95-4.7 4.58 1.1 6.47L12 17.45 6.2 20.5l1.1-6.47L2.6 9.45l6.5-.95z' }],
  archive: [
    { t: 'rect', x: '2', y: '4', w: '20', h: '5', rx: '1' },
    { t: 'path', d: 'M4 9v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9' },
    { t: 'path', d: 'M10 13h4' },
  ],
  inbox: [
    { t: 'path', d: 'M22 12h-6l-2 3h-4l-2-3H2' },
    { t: 'path', d: 'M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z' },
  ],
  trash: [
    { t: 'path', d: 'M3 6h18' },
    { t: 'path', d: 'M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2' },
    { t: 'path', d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' },
    { t: 'path', d: 'M10 11v6M14 11v6' },
  ],
  chat: [{ t: 'path', d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }],
  plus: [{ t: 'path', d: 'M12 5v14M5 12h14' }],
  back: [{ t: 'path', d: 'M19 12H5' }, { t: 'path', d: 'm12 19-7-7 7-7' }],
  send: [{ t: 'path', d: 'M22 2 11 13' }, { t: 'path', d: 'M22 2 15 22l-4-9-9-4z' }],
  block: [
    { t: 'circle', cx: '12', cy: '12', r: '9' },
    { t: 'path', d: 'M5.6 5.6l12.8 12.8' },
  ],
  external: [
    { t: 'path', d: 'M7 17 17 7' },
    { t: 'path', d: 'M8 7h9v9' },
  ],
  instagram: [
    { t: 'rect', x: '3', y: '3', w: '18', h: '18', rx: '5' },
    { t: 'circle', cx: '12', cy: '12', r: '4' },
    { t: 'circle', cx: '17.3', cy: '6.7', r: '0.8' },
  ],
  tiktok: [
    { t: 'path', d: 'M9 12.5a4 4 0 1 0 4 4V4a5 5 0 0 0 5 4.5' },
  ],
  youtube: [
    { t: 'rect', x: '2', y: '5', w: '20', h: '14', rx: '4' },
    { t: 'path', d: 'm10 9 5 3-5 3z' },
  ],
  facebook: [
    { t: 'path', d: 'M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z' },
  ],
  whatsapp: [
    { t: 'path', d: 'M21 11.5a8.4 8.4 0 0 1-8.5 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 8.5-8.5A8.4 8.4 0 0 1 21 11.5z' },
    { t: 'path', d: 'M9.2 8.6c.2-.4.5-.4.8-.4h.5c.2 0 .3.1.4.3l.7 1.6c.1.2 0 .4-.1.5l-.5.6c-.1.1-.1.3 0 .5.4.7.9 1.2 1.6 1.5.2.1.4.1.5 0l.6-.7c.1-.1.3-.2.5-.1l1.6.7c.2.1.3.2.3.4v.4c0 .3-.1.6-.3.8-.4.5-1.1.7-1.7.6-2.9-.5-5.3-2.9-5.8-5.8-.1-.8.2-1.3.7-1.9z' },
  ],
  link: [
    { t: 'path', d: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7' },
    { t: 'path', d: 'M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7' },
  ],
  pencil: [
    { t: 'path', d: 'M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z' },
    { t: 'path', d: 'm13.5 6.5 3 3' },
  ],
  flag: [
    { t: 'path', d: 'M5 21V4' },
    { t: 'path', d: 'M5 4h11l-1.5 4L16 12H5' },
  ],
  more: [
    { t: 'dot', cx: '5', cy: '12', r: '1.6' },
    { t: 'dot', cx: '12', cy: '12', r: '1.6' },
    { t: 'dot', cx: '19', cy: '12', r: '1.6' },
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
    else if (node.t === 'dot') svg.append(el('circle', { cx: node.cx, cy: node.cy, r: node.r, fill: 'currentColor', stroke: 'none' }));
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
