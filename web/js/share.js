// Sharing a page keeps the current filters in the link (the hash carries all state).
//
// Every call to the native OS sheet would bypass the app's own network (and its current tab), so the
// share button opens a small sheet of destinations first: the native sheet, copy link, and — for
// signed-in readers — "Kirim ke pesan langsung" (a DM in this app). The sheet is a real <dialog>, so
// Esc, the backdrop, and focus trapping come for free with the modal styles the app already has.
import { h, toast, shareUrl } from './ui.js';
import { modal } from './social.js';
import { api, send } from './api.js';
import { state } from './session.js';
import { icon } from './icons.js';

export { shareUrl };

// First letter as a stand-in avatar: the DM picker should not pull an extra API just for pictures.
const initial = (u) => String(u.display_name || u.username || '?').trim().charAt(0).toUpperCase() || '?';

// A minimal two-step DM picker: choose a friend, see the message, send. The body is fixed by the
// caller (e.g. the pre-built journey summary) or defaults to the title plus the link.
export function shareToDm({ title = '', url, body: presetBody = '' } = {}) {
  const link = url || shareUrl();
  // The server rejects bodies over 2000 characters, so trim the *text* while keeping the link intact.
  const raw = presetBody || [title, link].filter(Boolean).join('\n');
  const trim = (s, max) => (s.length > max ? s.slice(0, max - 1).replace(/\s+$/, '') + '…' : s);
  let body = raw;
  if (raw.length > 1980) {
    const keepLink = raw.includes(link) ? raw.slice(0, raw.lastIndexOf(link)).replace(/\s+$/, '') : raw;
    body = trim(keepLink, 1980 - link.length - 2) + (raw.includes(link) ? '\n\n' + link : '');
  }
  const list = h('div', { class: 'dm-cands sh-dm-cands' }, h('span', { class: 'small muted' }, 'Memuat teman…'));
  const search = h('input', { type: 'search', class: 'sh-dm-search', placeholder: 'Cari nama atau @username…', 'aria-label': 'Cari teman' });
  const preview = h('div', { class: 'sh-dm-preview', title: body },
    body.split('\n').map((line) => h('div', { class: 'sh-dm-line' }, line || '\u00a0')));
  const err = h('div', { class: 'ferr', role: 'alert' });
  let picked = null;
  let items = null;

  const sendBtn = h('button', { class: 'btn', type: 'submit' }, icon('send', { size: 15 }), h('span', {}, ' Kirim'));
  sendBtn.disabled = true;
  const note = h('p', { class: 'small muted sh-dm-note', style: 'margin:0' }, 'Memuat daftar teman…');
  const form = h('form', { class: 'sh-dm-form', onsubmit: (e) => { e.preventDefault(); if (picked) submit(); } },
    search, list, err, preview, h('div', { class: 'row sh-dm-foot' },
      h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Batal'), sendBtn));
  const d = modal('Kirim ke pesan langsung', [form, note], []);
  search.focus();

  render();
  api('/messages/candidates').then((r) => {
    if (!d.isConnected) return;
    items = r.items || [];
    note.textContent = items.length
      ? 'Penerima harus teman Anda. Jendela pesan dibuka setelah pesan terkirim.'
      : 'Belum ada teman. Tambahkan teman dari halaman profil pengguna.';
    render();
  }).catch((e) => {
    if (!d.isConnected) return;
    note.textContent = 'Daftar teman tidak dapat dimuat. Coba muat ulang halaman.';
    list.replaceChildren(h('span', { class: 'small muted' }, e.message || 'Daftar teman tidak dapat dimuat.'));
  });
  search.addEventListener('input', render);

  function render() {
    if (!Array.isArray(items)) return;
    const q = search.value.trim().toLowerCase();
    const shown = q ? items.filter((u) => (u.display_name || '').toLowerCase().includes(q) || (u.username || '').toLowerCase().includes(q)) : items;
    list.replaceChildren();
    if (!items.length) return;   // the note under the dialog already explains the empty state
    if (!shown.length) { list.append(h('span', { class: 'small muted' }, 'Tidak ada teman yang cocok.')); return; }
    shown.forEach((u) => {
      const b = h('button', { type: 'button', class: 'sh-dm-pick', 'aria-pressed': String(!!picked && picked.username === u.username), title: '@' + u.username },
        h('span', { class: 'sh-dm-av', 'aria-hidden': 'true' }, initial(u)),
        h('span', { class: 'sh-dm-pick-txt' }, h('strong', {}, u.display_name || u.username), h('span', { class: 'small muted' }, '@' + u.username)));
      b.addEventListener('click', () => {
        picked = u; sendBtn.disabled = false;
        list.querySelectorAll('.sh-dm-pick').forEach((n) => n.setAttribute('aria-pressed', 'false'));
        b.setAttribute('aria-pressed', 'true');
      });
      list.append(b);
    });
  }

  async function submit() {
    if (!picked) return;
    err.textContent = ''; sendBtn.disabled = true;
    try {
      await send('POST', '/messages/with/' + encodeURIComponent(picked.username), { body });
      d.close();
      toast('Pesan terkirim ke ' + (picked.display_name || '@' + picked.username));
      location.hash = '#/pesan/' + encodeURIComponent(picked.username);
    } catch (e) {
      err.textContent = e.message || 'Pesan gagal dikirim.';
      sendBtn.disabled = false;
    }
  }
  return d;
}

// The sheet behind the toolbar's share button. Signed-out readers get a clear sign-in path instead
// of a disabled item, since DMs need an account (but reading the links never does).
export function openShare({ title, text = '', url, body } = {}) {
  const link = url || shareUrl();
  const native = 'share' in navigator;
  let d;
  const dmBtn = state.user
    ? h('button', { type: 'button', class: 'sh-item', onclick: () => { d.close(); shareToDm({ title, url: link, body }); } },
      icon('chat', { size: 17 }), h('span', {}, h('strong', {}, 'Kirim ke pesan langsung'), h('span', { class: 'small muted' }, 'Bagikan ke teman di GAPEKA')))
    : h('button', { type: 'button', class: 'sh-item', onclick: () => { d.close(); location.hash = '#/masuk?next=' + encodeURIComponent(location.hash.slice(1) || '/'); toast('Masuk untuk mengirim ke pesan langsung'); } },
      icon('chat', { size: 17 }), h('span', {}, h('strong', {}, 'Kirim ke pesan langsung'), h('span', { class: 'small muted' }, 'Masuk lalu bagikan ke teman')));

  const copy = h('button', { type: 'button', class: 'sh-item', onclick: async () => {
    try { await navigator.clipboard.writeText(link); d.close(); toast('Tautan disalin'); }
    catch { d.close(); fallback(link); }
  } }, icon('link', { size: 17 }), h('span', {}, h('strong', {}, 'Salin tautan'), h('span', { class: 'small muted sh-item-sub' }, link.replace(/^https?:\/\/[^/]+/, '') || link)));

  const sheet = h('div', { class: 'sh-sheet' }, dmBtn, copy,
    native ? h('button', { type: 'button', class: 'sh-item', onclick: async () => { d.close(); await shareLink({ title, text, url: link }); } },
      icon('external', { size: 17 }), h('span', {}, h('strong', {}, 'Menu berbagi perangkat'), h('span', { class: 'small muted' }, 'WhatsApp, email, dan aplikasi lain'))) : null);
  d = modal('Bagikan', [sheet], [h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Tutup')]);
  return d;
}

// The OS sheet alone. Reached from the "Menu berbagi perangkat" item; falls back to the clipboard.
export async function shareLink({ title, text = '', url } = {}) {
  const link = url || shareUrl();
  const payload = { title: title || document.title, text, url: link };
  if (navigator.share) {
    try { await navigator.share(payload); return 'shared'; }
    catch (e) { if (e && (e.name === 'AbortError' || e.name === 'NotAllowedError')) return 'cancelled'; }
  }
  try { await navigator.clipboard.writeText(link); toast('Tautan disalin'); return 'copied'; }
  catch { /* clipboard blocked: offer the link manually */ }
  fallback(link);
  return 'manual';
}

function fallback(link) {
  const input = h('input', { type: 'text', readonly: true, value: link, 'aria-label': 'Tautan halaman' });
  const d = modal('Bagikan tautan', [h('p', { class: 'small muted', style: 'margin:0' }, 'Salin tautan berikut:'), input],
    [h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Tutup')]);
  input.select();
}

// A compact toolbar button; the label matches the other export/print controls.
export function shareButton(opts, label = '🔗 Bagikan') {
  return h('button', { class: 'btn ghost sm no-print', type: 'button', title: 'Bagikan tautan halaman ini', onclick: () => openShare(opts) }, label);
}
