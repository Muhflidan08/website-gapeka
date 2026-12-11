// Shared community UI: relative time, avatars, caption rendering, modal dialogs, report dialog, post card, composer.
import { api, send, upload, cached } from './api.js';
import { h, put, clear, toast, debounce, stationHref } from './ui.js';
import { state, needLogin } from './session.js';

const parse = (iso) => new Date(String(iso).replace(' ', 'T') + 'Z');
export function ago(iso) {
  const s = Math.max(0, (Date.now() - parse(iso)) / 1000);
  if (s < 60) return 'baru saja'; if (s < 3600) return Math.floor(s / 60) + ' menit lalu'; if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
  if (s < 7 * 86400) return Math.floor(s / 86400) + ' hari lalu';
  return parse(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}
export const fullDate = (iso) => parse(iso).toLocaleString('id-ID');
const initials = (u) => (u.display_name || u.username || '?').trim().charAt(0).toUpperCase();
// A broken/unavailable upload degrades to the initial badge instead of an empty square. The span
// replaces the <img> in place, so layout and the avatar class survive.
export const avatar = (u, cls = '') => {
  if (!u.avatar) return h('span', { class: 'av ' + cls, 'aria-hidden': 'true' }, initials(u));
  const img = h('img', { class: 'av ' + cls, src: u.avatar, alt: '', loading: 'lazy' });
  img.addEventListener('error', () => { const s = h('span', { class: 'av ' + cls, 'aria-hidden': 'true' }, initials(u)); img.replaceWith(s); }, { once: true });
  return img;
};
export const profileHref = (u) => '#/u/' + encodeURIComponent(typeof u === 'string' ? u : u.username);
export const postHref = (id) => '#/post/' + id;
export function captionNodes(text) {
  const out = []; let last = 0;
  for (const m of text.matchAll(/(^|[^\p{L}\p{N}_#])#([\p{L}\p{N}_]{2,30})/gu)) {
    const start = m.index + m[1].length;
    if (start > last) out.push(text.slice(last, start));
    out.push(h('a', { href: '#/komunitas?tag=' + encodeURIComponent(m[2].toLowerCase()) }, '#' + m[2])); last = start + m[2].length + 1;
  }
  if (last < text.length) out.push(text.slice(last)); return out;
}

// ---- dialogs (native <dialog>; no window.confirm/alert)
export function modal(title, bodyNodes, actions) {
  const d = h('dialog', { class: 'modal', 'aria-label': title }, h('div', { class: 'modal-h' }, title), h('div', { class: 'modal-b' }, bodyNodes), h('div', { class: 'modal-f' }, actions));
  document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal(); return d;
}
export function confirmDialog(message, { confirmText = 'Ya, lanjutkan', danger = false, title = 'Konfirmasi' } = {}) {
  return new Promise((resolve) => {
    let res = false;
    const d = modal(title, h('p', { style: 'margin:0' }, message), [
      h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Batal'),
      h('button', { class: 'btn' + (danger ? ' danger' : ''), type: 'button', onclick: () => { res = true; d.close(); } }, confirmText)]);
    d.addEventListener('close', () => resolve(res));
  });
}
export function promptDialog({ title, label, placeholder = '', required = false, confirmText = 'Simpan', danger = false, max = 500, multiline = true }) {
  return new Promise((resolve) => {
    let val = null;
    const inp = multiline ? h('textarea', { class: 'ta', maxlength: max, placeholder, 'aria-label': label }) : h('input', { type: 'text', maxlength: max, placeholder, 'aria-label': label });
    const err = h('div', { class: 'ferr', role: 'alert' });
    const d = modal(title, [h('label', { class: 'f' }, label, inp), err], [
      h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Batal'),
      h('button', { class: 'btn' + (danger ? ' danger' : ''), type: 'button', onclick: () => { if (required && !inp.value.trim()) { err.textContent = 'Wajib diisi.'; inp.focus(); return; } val = inp.value.trim(); d.close(); } }, confirmText)]);
    d.addEventListener('close', () => resolve(val)); inp.focus();
  });
}
export function lightbox(url) { const d = h('dialog', { class: 'lb', 'aria-label': 'Foto', onclick: () => d.close() }, h('img', { src: url, alt: 'Foto postingan' })); document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal(); }

export async function reportDialog(type, id) {
  if (!state.user) { needLogin(); return; }
  const opts = await cached('/posts/meta/options');
  const sel = h('select', { 'aria-label': 'Alasan' }, h('option', { value: '' }, 'Pilih alasan…'), Object.entries(opts.report_categories).map(([k, v]) => h('option', { value: k }, v)));
  const det = h('textarea', { class: 'ta', maxlength: 500, placeholder: 'Keterangan tambahan (opsional)', 'aria-label': 'Keterangan' });
  const err = h('div', { class: 'ferr', role: 'alert' });
  const btn = h('button', { class: 'btn', type: 'button' }, 'Kirim laporan');
  const title = type === 'post' ? 'Laporkan postingan' : type === 'message' ? 'Laporkan pesan' : 'Laporkan komentar';
  const d = modal(title, [h('label', { class: 'f' }, 'Alasan', sel), h('label', { class: 'f' }, 'Keterangan', det), err],
    [h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Batal'), btn]);
  btn.addEventListener('click', async () => {
    err.textContent = ''; if (!sel.value) { err.textContent = 'Pilih alasan laporan.'; return; }
    btn.disabled = true;
    try { const r = await send('POST', '/reports', { type, id, category: sel.value, detail: det.value.trim() }); d.close(); toast(r.message); }
    catch (e) { err.textContent = e.message; btn.disabled = false; }
  });
}
export async function share(id) {
  const link = location.origin + location.pathname + postHref(id);
  if (navigator.share) { try { await navigator.share({ title: 'Postingan GAPEKA 2026', url: link }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(link); toast('Tautan disalin'); }
  catch { const i = h('input', { type: 'text', readonly: true, value: link, 'aria-label': 'Tautan postingan' }); const d = modal('Bagikan postingan', [h('p', { class: 'small muted', style: 'margin:0' }, 'Salin tautan berikut:'), i], [h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Tutup')]); i.select(); }
}

// ---- post card
export function postCard(p, { onDeleted, onChange, detail = false } = {}) {
  const root = h('article', { class: 'post' });
  const draw = () => {
    clear(root);
    const likeBtn = h('button', { class: 'pbtn', type: 'button', 'aria-pressed': String(p.liked), 'aria-label': (p.liked ? 'Batal suka' : 'Suka') + ' (' + p.likes + ')', onclick: async () => {
      if (!state.user) return needLogin();
      const was = p.liked; p.liked = !was; p.likes += was ? -1 : 1; draw();
      try { const r = await send(was ? 'DELETE' : 'PUT', '/posts/' + p.id + '/like'); p.likes = r.likes; draw(); } catch (e) { p.liked = was; p.likes += was ? 1 : -1; draw(); toast(e.message); }
    } }, p.liked ? '♥' : '♡', ' ', String(p.likes));
    const saveBtn = h('button', { class: 'pbtn sv', type: 'button', 'aria-pressed': String(p.saved), 'aria-label': p.saved ? 'Hapus dari tersimpan' : 'Simpan postingan', onclick: async () => {
      if (!state.user) return needLogin();
      const was = p.saved; p.saved = !was; draw();
      try { await send(was ? 'DELETE' : 'PUT', '/posts/' + p.id + '/save'); toast(was ? 'Dihapus dari tersimpan' : 'Postingan disimpan'); } catch (e) { p.saved = was; draw(); toast(e.message); }
    } }, p.saved ? '🔖 Tersimpan' : '🔖 Simpan');
    // Owners get edit/delete on their own post; everyone else can report it.
    const menu = p.mine
      ? [h('button', { type: 'button', onclick: () => editDialog() }, '✏️ Edit Postingan'),
         h('button', { type: 'button', class: 'danger-item', onclick: async () => {
           if (!await confirmDialog('Hapus postingan ini beserta foto dan komentarnya? Tindakan ini tidak dapat dibatalkan.', { danger: true, confirmText: 'Hapus Postingan', title: 'Hapus Postingan' })) return;
           try { await send('DELETE', '/posts/' + p.id); toast('Postingan dihapus'); onDeleted && onDeleted(p); } catch (e) { toast(e.message); }
         } }, '🗑️ Hapus Postingan')]
      : [h('button', { type: 'button', onclick: () => reportDialog('post', p.id) }, '🚩 Laporkan')];
    const menuEl = h('div', { class: 'user-menu' }, menu);
    const more = h('details', { class: 'more' }, h('summary', { 'aria-label': 'Menu lainnya', title: 'Menu lainnya' }, '⋯'), menuEl);
    // The card sits mid-list, so a menu opened on the last row would be cut by the viewport:
    // flip it above the trigger whenever there is not enough room below.
    more.addEventListener('toggle', () => {
      if (!more.open) return;
      menuEl.classList.remove('up');
      const btn = more.getBoundingClientRect(), mh = menuEl.offsetHeight || 0;
      if (btn.bottom + mh + 12 > window.innerHeight && btn.top - mh - 12 > 0) menuEl.classList.add('up');
    });
    // Choosing an item (edit opens a modal, delete opens a confirm) closes the menu behind it.
    menuEl.addEventListener('click', () => { more.open = false; });
    put(root,
      h('div', { class: 'post-h' }, h('a', { href: profileHref(p.author) }, avatar(p.author)),
        h('div', { class: 'who' }, h('a', { class: 'name', href: profileHref(p.author) }, p.author.display_name), h('div', { class: 'small muted' }, '@' + p.author.username + ' · ', h('time', { datetime: p.created_at, title: fullDate(p.created_at) }, ago(p.created_at)), p.edited ? ' · diedit' : '')),
        h('span', { class: 'chips' }, h('span', { class: 'badge cat' }, p.category_name), p.station ? h('a', { class: 'badge', href: stationHref(p.station.code), title: 'Stasiun ' + p.station.name }, '📍 ' + p.station.name) : null, p.train ? h('a', { class: 'badge', href: '#/kereta/' + encodeURIComponent(p.train.id), title: 'Diskusi KA ' + (p.train.no || '') }, '🚆 ' + (p.train.no ? 'KA ' + p.train.no : p.train.name)) : null)),
      p.caption ? h('div', { class: 'post-b' }, captionNodes(p.caption)) : null,
      p.images.length ? h('div', { class: 'imgs n' + p.images.length }, p.images.map((im, i) => h('button', { type: 'button', 'aria-label': 'Perbesar foto ' + (i + 1), onclick: () => lightbox(im.url) }, h('img', { src: im.url, width: im.width, height: im.height, alt: 'Foto ' + (i + 1) + ' dari postingan ' + p.author.display_name, loading: 'lazy' })))) : null,
      h('div', { class: 'post-f' }, likeBtn,
        detail ? h('span', { class: 'pbtn' }, '💬 ' + p.comments) : h('a', { class: 'pbtn', href: postHref(p.id), 'aria-label': p.comments + ' komentar' }, '💬 ' + p.comments),
        saveBtn, h('button', { class: 'pbtn', type: 'button', onclick: () => share(p.id) }, '↗ Bagikan'), more));
  };
  // Edit lives in a modal so the card keeps its layout while the form is open.
  async function editDialog() {
    const cap = h('textarea', { class: 'ta', maxlength: 1000, 'aria-label': 'Caption' }); cap.value = p.caption || '';
    const cat = h('select', { 'aria-label': 'Kategori' });
    const st = h('input', { type: 'text', value: p.station ? p.station.code : '', placeholder: 'Kode stasiun (opsional), mis. GMR', maxlength: 10, 'aria-label': 'Stasiun' });
    const err = h('div', { class: 'ferr', role: 'alert' });
    const save = h('button', { class: 'btn', type: 'button' }, 'Simpan');
    const d = modal('Edit Postingan', [
      h('label', { class: 'f' }, 'Caption', cap),
      h('div', { class: 'row' }, h('label', { class: 'f', style: 'flex:1' }, 'Kategori', cat), h('label', { class: 'f', style: 'flex:1' }, 'Tag stasiun', st)),
      h('p', { class: 'small muted', style: 'margin:0' }, p.station ? 'Stasiun saat ini: ' + p.station.name + ' (' + p.station.code + ').' : 'Belum ada tag stasiun.'),
      err], [h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Batal'), save]);
    try {
      const o = await cached('/posts/meta/options');
      Object.entries(o.categories).forEach(([k, v]) => cat.append(h('option', { value: k, selected: k === p.category }, v)));
    } catch { cat.append(h('option', { value: p.category }, p.category)); }
    save.addEventListener('click', async () => {
      save.disabled = true; err.textContent = '';
      try {
        const n = await send('PATCH', '/posts/' + p.id, { caption: cap.value, category: cat.value, station: st.value.trim() });
        Object.assign(p, n); d.close(); toast('Postingan diperbarui'); draw(); onChange && onChange(p);
      } catch (x) { err.textContent = x.message; save.disabled = false; }
    });
    cap.focus();
  }
  draw(); return root;
}

// ---- composer
export function composer(onCreated, { train = null, category = null, placeholder = 'Bagikan foto atau cerita perjalanan Anda… gunakan #hashtag' } = {}) {
  if (!state.user) return h('div', { class: 'card' }, h('p', { class: 'muted', style: 'margin:0' }, 'Ingin berbagi foto atau bertanya? ', h('a', { href: '#/masuk?next=%2Fkomunitas' }, 'Masuk'), ' atau ', h('a', { href: '#/daftar?next=%2Fkomunitas' }, 'daftar'), ' untuk bergabung dengan komunitas.'));
  const files = []; const MAX = 4, MAXB = 8 * 1024 * 1024;
  const cap = h('textarea', { placeholder, maxlength: 1000, 'aria-label': 'Caption postingan' });
  const count = h('span', { class: 'small muted' }, '0/1000'); cap.addEventListener('input', () => { count.textContent = cap.value.length + '/1000'; });
  const cat = h('select', { 'aria-label': 'Kategori diskusi' }); cached('/posts/meta/options').then((o) => Object.entries(o.categories).forEach(([k, v]) => cat.append(h('option', { value: k, selected: category ? k === category : false }, v))));
  const st = h('input', { type: 'text', placeholder: 'Tandai stasiun (kode, mis. GMR)', maxlength: 10, list: 'dl-comp', autocomplete: 'off', 'aria-label': 'Tandai stasiun' });
  const dl = h('datalist', { id: 'dl-comp' });
  st.addEventListener('input', debounce(async () => { const v = st.value.trim(); if (v.length < 2) return; try { const r = await api('/autocomplete', { q: v }); clear(dl); r.stations.forEach((s) => dl.append(h('option', { value: s.code }, s.name))); } catch { /* ignore */ } }, 250));
  const prev = h('div', { class: 'prev' }); const err = h('div', { class: 'ferr', role: 'alert' });
  const fin = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', multiple: true, 'aria-label': 'Pilih foto' });
  const drawPrev = () => { prev.querySelectorAll('img').forEach((i) => URL.revokeObjectURL(i.src)); clear(prev); files.forEach((f, i) => put(prev, h('div', { class: 'pv' }, h('img', { src: URL.createObjectURL(f), alt: 'Pratinjau ' + (i + 1) }), h('button', { type: 'button', 'aria-label': 'Hapus foto ' + (i + 1), onclick: () => { files.splice(i, 1); drawPrev(); } }, '×')))); };
  fin.addEventListener('change', () => { err.textContent = ''; for (const f of fin.files) { if (files.length >= MAX) { err.textContent = 'Maksimal ' + MAX + ' foto.'; break; } if (!/^image\/(jpeg|png|webp|gif)$/.test(f.type)) { err.textContent = f.name + ': format tidak didukung.'; continue; } if (f.size > MAXB) { err.textContent = f.name + ': lebih dari 8 MB.'; continue; } files.push(f); } fin.value = ''; drawPrev(); });
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Posting');
  const form = h('form', { class: 'composer card', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    if (!cap.value.trim() && !files.length) { err.textContent = 'Tulis caption atau pilih foto.'; return; }
    const fd = new FormData(); fd.append('caption', cap.value); fd.append('category', cat.value || 'foto'); fd.append('station', st.value.trim()); if (train) fd.append('train', train); files.forEach((f) => fd.append('images', f));
    btn.disabled = true; btn.textContent = 'Mengunggah…';
    try { const p = await upload('POST', '/posts', fd); cap.value = ''; count.textContent = '0/1000'; st.value = ''; files.length = 0; drawPrev(); toast('Postingan terbit'); onCreated(p); }
    catch (x) { err.textContent = x.message; } finally { btn.disabled = false; btn.textContent = 'Posting'; }
  } }, h('div', { class: 'row' }, avatar(state.user, 'sm'), h('strong', {}, state.user.display_name)), cap, prev,
    h('div', { class: 'row wrap-r' }, h('label', { class: 'btn ghost sm filebtn' }, '📷 Tambah foto', fin), cat, h('span', { class: 'grow' }, st, dl), count), err, h('div', { class: 'row' }, btn));
  return form;
}
