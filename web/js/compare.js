// Train comparison. A reader ticks up to four trains in the schedule (or a single train page), then
// opens #/bandingkan to see them side by side: key facts plus a merged stop list. The selection is
// local-only (localStorage) but the page itself is fully expressible as a URL (?ids=…), so it can be
// shared and bookmarked.
import { h, clear, toast } from './ui.js';
import { icon } from './icons.js';

const KEY = 'compareTrains';
const MAX = 4;

const clean = (x) => x && typeof x.id === 'string' && x.id;

export function picks() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter(clean).slice(0, MAX) : [];
  } catch { return []; }
}

const ids = () => picks().map((x) => x.id);

function write(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* storage unavailable */ }
  try { document.dispatchEvent(new CustomEvent('compare')); } catch { /* ignore */ }
}

export const hasPick = (id) => ids().includes(id);

// Add/remove one train. Returns the new state (true = selected). A fifth pick is refused with a
// short explanation so the bar never silently drops something.
export function togglePick(train) {
  if (!train || !train.id) return false;
  const cur = picks();
  if (cur.some((x) => x.id === train.id)) {
    write(cur.filter((x) => x.id !== train.id));
    return false;
  }
  if (cur.length >= MAX) { toast('Maksimal ' + MAX + ' KA untuk dibandingkan.', { kind: 'warn' }); return false; }
  write([...cur, { id: train.id, no: train.no || '', name: train.name || '', relasi: train.relasi || '' }]);
  return true;
}

export function removePick(id) { write(picks().filter((x) => x.id !== id)); return picks(); }
export function clearPicks() { write([]); }

// A small "⇄" button that mirrors the selection state. Placed next to the favorite heart.
export function compareButton(train, { inline = false } = {}) {
  const b = h('button', {
    type: 'button', class: 'cmp-btn' + (inline ? ' inline' : ''), 'aria-pressed': 'false',
    title: 'Bandingkan KA ini', 'aria-label': 'Bandingkan KA ' + (train.name || train.no || ''),
    onclick: (e) => {
      e.preventDefault(); e.stopPropagation();
      togglePick(train);
    },
  }, icon('train', { size: 15 }));
  const sync = () => {
    if (!b.isConnected && b.dataset.mounted) { document.removeEventListener('compare', sync); return; }
    const on = hasPick(train.id);
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'Hapus dari perbandingan' : 'Tambah ke perbandingan';
    b.setAttribute('aria-label', (on ? 'Hapus KA ' : 'Tambah KA ') + (train.name || train.no || '') + (on ? ' dari perbandingan' : ' ke perbandingan'));
  };
  sync();
  document.addEventListener('compare', sync);
  queueMicrotask(() => { b.dataset.mounted = '1'; });
  return b;
}

// Bottom bar (mounted once by app.js) that appears while at least one train is picked.
export function mountCompareBar() {
  const host = document.getElementById('toasts');
  if (!host) return null;
  const bar = h('div', { class: 'cmp-bar', hidden: true, role: 'region', 'aria-label': 'Perbandingan KA' });
  const draw = () => {
    const list = picks();
    bar.hidden = !list.length || active;
    clear(bar);
    if (!list.length) return;
    bar.append(
      h('div', { class: 'cmp-bar-head' },
        h('span', { class: 'cmp-bar-ic' }, icon('train', { size: 16 })),
        h('b', {}, list.length + ' KA dipilih')),
      h('div', { class: 'cmp-bar-chips' }, list.map((t) => h('span', { class: 'cmp-chip' },
        h('span', { class: 'cmp-chip-no' }, t.no || 'KA'), ' ', t.name,
        h('button', { type: 'button', class: 'cmp-chip-x', 'aria-label': 'Hapus ' + (t.name || t.no) + ' dari perbandingan', onclick: () => removePick(t.id) }, '×')))),
      h('div', { class: 'cmp-bar-acts' },
        h('a', { class: 'btn sm', href: '#/bandingkan' }, 'Bandingkan'),
        h('button', { type: 'button', class: 'btn ghost sm', onclick: () => clearPicks() }, 'Kosongkan')));
    // Chip count changes the bar height; re-publish the dock offset so toasts keep clearing it.
    dock();
  };
  // The page keeps its own "Bandingkan" toolbar; the floating bar is only for browsing.
  let active = false;
  // Keep the floating layers (toasts, offline bar) above the bar instead of underneath it. The bar
  // height depends on how many chips wrap, so it is measured after every draw and published as the
  // `--dock` offset the toast/offline/compare layers add to their bottom position.
  const dock = () => {
    const shown = !bar.hidden;
    document.body.classList.toggle('has-cmp-bar', shown);
    if (shown) {
      const h = bar.getBoundingClientRect().height;
      document.body.style.setProperty('--dock', Math.round(h) + 'px');
    } else {
      document.body.style.removeProperty('--dock');
    }
  };
  const setActive = (isActive) => { active = isActive; draw(); };
  addEventListener('hashchange', () => setActive(/^#\/bandingkan/.test(location.hash)));
  setActive(/^#\/bandingkan/.test(location.hash));
  document.addEventListener('compare', draw);
  document.body.append(bar);
  new MutationObserver(dock).observe(bar, { attributes: true, attributeFilter: ['hidden'] });
  dock();
  return bar;
}

export function compareUrl(list) {
  return location.origin + location.pathname + '#/bandingkan?ids=' + encodeURIComponent(list.map((x) => x.id).join(','));
}
