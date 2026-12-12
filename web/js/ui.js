// Small DOM helpers. Text is always inserted via textContent (no innerHTML with data) to avoid XSS.
import { icon } from './icons.js';
import { dayWord } from './a11y.js';

export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return e;
}
// append that skips null/false and flattens arrays (DOM append(null) would print "null")
export const put = (parent, ...kids) => { for (const k of kids.flat(Infinity)) if (k != null && k !== false) parent.append(k.nodeType ? k : document.createTextNode(String(k))); return parent; };
export const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); return n; };
export const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export function time(t, day) {
  if (!t) return '–';
  const d = Number(day) || 0;
  // The visible "+1" is shorthand for "next day". It is hidden from assistive tech and followed by a
  // visually hidden phrase, so the spoken form is "08:15 hari berikutnya" instead of "plus one".
  return h('span', {}, t, d > 0 ? h('span', { class: 'plus', title: 'hari berikutnya', 'aria-hidden': 'true' }, '+' + d) : null,
    d > 0 ? h('span', { class: 'sr-only' }, dayWord(d)) : null);
}
export function timeText(t, day) { return t ? t + (day > 0 ? ' (+' + day + ')' : '') : '–'; }
export function dwell(s) {
  if (!s.arr || !s.dep || s.kind !== 'stop') return null;
  const m = (x) => { const [a, b] = x.split(':'); return +a * 60 + +b; };
  const d = m(s.dep) - m(s.arr) + 1440 * ((s.day_dep || 0) - (s.day_arr || 0));
  return d >= 0 ? d : null;
}
export const skeleton = (n = 6) => h('div', { class: 'list', 'aria-busy': 'true', 'aria-label': 'Memuat…' }, Array.from({ length: n }, () => h('div', { class: 'sk' })));
export const empty = (msg, extra) => h('div', { class: 'empty' }, h('p', { text: msg }), extra || null);
export const errorBox = (e, retry) => h('div', { class: 'error', role: 'alert' }, h('p', { text: e.message || 'Terjadi kesalahan.' }), retry ? h('button', { class: 'btn ghost sm', onclick: retry }, 'Coba lagi') : null);
// Non-blocking notification. A plain string stays as before; an options object can turn the whole
// toast into a link (e.g. a departure reminder that opens the train) or add a small action label.
// Every toast gets a small status icon, a left accent bar and a clean × close button; it fades and
// slides out before it is removed so nothing snaps away mid-read.
export function toast(msg, opts = {}) {
  const { href = null, actionLabel = null, timeout = 3500, kind = 'info', iconName = null, dismissible = true } = opts || {};
  const host = document.getElementById('toasts');
  if (!host) return null;
  const body = h('span', { class: 'toast-body' }, msg);
  const t = h(href ? 'a' : 'div', {
    class: 'toast' + (href ? ' link' : '') + (kind === 'notice' ? ' notice' : ''),
    href, role: kind === 'notice' ? 'status' : 'status',
  }, h('span', { class: 'toast-ic' }, icon(iconName || (kind === 'notice' ? 'mail' : kind === 'warn' ? 'alert' : 'info'), { size: 16 })), body,
    actionLabel ? h('span', { class: 'toast-act' }, actionLabel) : null);
  let timer = null;
  const remove = () => {
    if (!t.isConnected) return;
    t.classList.add('out');
    const done = () => t.remove();
    t.addEventListener('animationend', done, { once: true });
    setTimeout(done, 400); // fallback when animations are off (reduced motion)
  };
  if (dismissible) {
    t.append(h('button', { class: 'toast-close', type: 'button', 'aria-label': 'Tutup pemberitahuan', onclick: (e) => { e.preventDefault(); e.stopPropagation(); remove(); } }, icon('close', { size: 15 })));
  }
  host.append(t);
  if (timeout > 0) timer = setTimeout(remove, timeout);
  // Pause the auto-dismiss clock while the pointer/keyboard rests on the toast.
  t.addEventListener('pointerenter', () => { if (timer) { clearTimeout(timer); timer = null; } });
  t.addEventListener('pointerleave', () => { if (!timer && timeout > 0) timer = setTimeout(remove, 1600); });
  return t;
}
export function setTitle(t) { document.title = (t ? t + ' — ' : '') + 'GAPEKA 2026'; }
export const trainHref = (id) => '#/kereta/' + encodeURIComponent(id);
export const stationHref = (code) => '#/stasiun/' + encodeURIComponent(code);
export function crumbs(...parts) {
  const out = [];
  parts.forEach((p, i) => { if (i) out.push(h('span', { 'aria-hidden': 'true' }, '›')); out.push(p.href ? h('a', { href: p.href }, p.label) : h('span', { 'aria-current': 'page' }, p.label)); });
  return h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, out);
}
export function pager(state, onPage) {
  const { page, pages, total } = state;
  if (pages <= 1) return h('div', { class: 'pager muted small' }, total + ' hasil');
  const b = (label, p, dis, cur) => h('button', {
    class: 'btn ghost sm', disabled: dis, 'aria-current': cur ? 'page' : null,
    'aria-label': typeof label === 'string' ? label.replace(/^[‹›]\s*/, '').replace(/\s*[‹›]$/, '') + (cur ? ' (halaman aktif)' : '') : null,
    onclick: () => onPage(p),
  }, label);
  const nums = new Set([1, pages, page - 1, page, page + 1].filter((x) => x >= 1 && x <= pages));
  const seq = [...nums].sort((a, b) => a - b), out = [];
  seq.forEach((p, i) => { if (i && p - seq[i - 1] > 1) out.push(h('span', { class: 'muted', 'aria-hidden': 'true' }, '…')); out.push(b(String(p), p, false, p === page)); });
  return h('nav', { class: 'pager', 'aria-label': 'Navigasi halaman' }, b('‹ Sebelumnya', page - 1, page <= 1), out, b('Berikutnya ›', page + 1, page >= pages), h('span', { class: 'muted small' }, ' ' + total.toLocaleString('id-ID') + ' hasil'));
}
export const CAT = { jarak_jauh: 'Jarak Jauh', commuter: 'Commuter Line', lokal: 'Lokal / Perkotaan', bandara: 'Bandara', barang: 'Barang', dinas: 'Dinas' };
export const REGION = { JAWA: 'Jawa', SUMBAGUT: 'Sumatera Bagian Utara', SUMBAR: 'Sumatera Bagian Barat', SUMBAGSEL: 'Sumatera Bagian Selatan' };
export function trainChips(t) {
  return h('span', { class: 'chips' }, h('span', { class: 'badge cat' }, CAT[t.category] || t.category), t.class ? h('span', { class: 'badge' }, t.class) : null, t.facultative ? h('span', { class: 'badge fak' }, 'Fakultatif') : null);
}
// URL query kept in the hash without triggering a re-render
export function readQuery() { const i = location.hash.indexOf('?'); return Object.fromEntries(new URLSearchParams(i < 0 ? '' : location.hash.slice(i + 1))); }
export function writeQuery(path, q) { const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== '' && v != null)); history.replaceState(null, '', '#' + path + (qs.toString() ? '?' + qs : '')); }
// Absolute URL for the page currently shown, filters included. Used by the share buttons so a
// link opens on exactly the same view for the recipient.
export const shareUrl = () => location.origin + location.pathname + location.hash;
export const history_ = { get() { try { return JSON.parse(localStorage.getItem('searches') || '[]'); } catch { return []; } }, add(q) { q = q.trim(); if (!q) return; try { const l = [q, ...this.get().filter((x) => x !== q)].slice(0, 8); localStorage.setItem('searches', JSON.stringify(l)); } catch { /* storage unavailable */ } } };
// Dismissible notice shown once per key (persisted in localStorage). Returns the element, or null
// when the user has already dismissed this key. Styled as a floating compact toast so it never
// pushes the page content down; the close button persists the dismissal and fades the card out.
export function dismissable(key, text, href) {
  try { if (localStorage.getItem('notice:' + key) === '1') return null; } catch { /* storage unavailable: always show */ }
  const host = document.getElementById('toasts');
  if (!host) return null;
  const n = h('div', { class: 'toast notice', role: 'status' },
    h('span', { class: 'toast-ic' }, icon('mail', { size: 16 })),
    h('span', { class: 'toast-body' }, text, href ? ' ' : null, href ? h('a', { class: 'toast-link', href }, 'Atur di Akun →') : null),
    h('button', { class: 'toast-close', type: 'button', 'aria-label': 'Tutup pemberitahuan', onclick: () => {
      try { localStorage.setItem('notice:' + key, '1'); } catch { /* ignore */ }
      n.classList.add('out');
      const done = () => n.remove();
      n.addEventListener('animationend', done, { once: true });
      setTimeout(done, 400);
    } }, icon('close', { size: 15 })));
  host.append(n);
  return n;
}
