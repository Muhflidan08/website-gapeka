// Keyboard shortcuts. The global handler lives in app.js (it owns the search field); this module
// only holds the list, the typing guard, and the help dialog so both the footer and Panduan can
// open it without duplicating markup.
import { h } from './ui.js';
import { modal } from './social.js';

export const SHORTCUTS = [
  ['/', 'Fokus ke kolom pencarian'],
  ['Ctrl / ⌘ + K', 'Fokus ke kolom pencarian'],
  ['?', 'Buka daftar pintasan ini'],
  ['g lalu h', 'Beranda'],
  ['g lalu j', 'Jadwal'],
  ['g lalu r', 'Rencana perjalanan'],
  ['g lalu s', 'Daftar stasiun'],
  ['g lalu f', 'Favorit'],
  ['g lalu k', 'Komunitas'],
  ['Esc', 'Tutup dialog, menu, atau pencarian'],
];

// Shortcuts must never hijack a keystroke meant for a text field.
export function isTypingTarget(t) {
  if (!t) return false;
  const tag = (t.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable === true;
}

export function shortcutsHelp() {
  const d = modal('Pintasan keyboard', [
    h('p', { class: 'small muted', style: 'margin:0' }, 'Tekan tombol berikut saat tidak sedang mengetik di kolom isian.'),
    h('ul', { class: 'keys' }, SHORTCUTS.map(([k, label]) => h('li', {}, h('span', { class: 'keys-k' }, h('kbd', {}, k)), h('span', {}, label)))),
    h('p', { class: 'small muted', style: 'margin:0' }, 'Tombol Bagikan pada halaman jadwal, KA, stasiun, dan rencana memakai menu berbagi bawaan perangkat; bila tidak tersedia, tautan otomatis disalin.'),
  ], [h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Tutup')]);
  return d;
}
