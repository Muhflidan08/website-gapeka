// Shared "people" UI: user cards, follow button (optimistic), friendship button/group, people lists.
import { api, send } from './api.js';
import { h, put, clear, toast, skeleton, pager, empty, errorBox } from './ui.js';
import { state, needLogin } from './session.js';
import { avatar, profileHref, modal, confirmDialog } from './social.js';

// Optimistic follow toggle. Updates the row immediately, rolls back on failure.
export function followButton(u, { onChange } = {}) {
  const btn = h('button', { class: 'btn sm', type: 'button' });
  let busy = false;
  const paint = () => {
    const on = !!u.is_following;
    btn.className = 'btn ghost sm follow-btn' + (on ? ' on' : '');
    btn.textContent = on ? 'Mengikuti' : '+ Ikuti';
    btn.title = on ? 'Berhenti mengikuti' : 'Ikuti ' + u.display_name;
    btn.setAttribute('aria-pressed', String(on));
  };
  btn.addEventListener('mouseenter', () => { if (u.is_following) btn.textContent = 'Berhenti Mengikuti'; });
  btn.addEventListener('mouseleave', paint);
  btn.addEventListener('click', async () => {
    if (!state.user) return needLogin();
    if (u.is_me) return;
    if (busy) return; busy = true;
    const was = !!u.is_following, before = Number(u.followers) || 0;
    u.is_following = !was; u.followers = before + (was ? -1 : 1); paint();
    try {
      const r = await send(was ? 'DELETE' : 'PUT', '/users/' + encodeURIComponent(u.username) + '/follow');
      u.is_following = !!r.following; u.followers = r.followers; paint();
      onChange && onChange(u);
    } catch (e) {
      u.is_following = was; u.followers = before; paint(); toast(e.message);
    } finally { busy = false; }
  });
  paint();
  return btn;
}

// Status-aware friendship control. Returns a container that redraws itself.
// `u.friend_status`: none | outgoing | incoming | friends
export function friendButton(u, { onChange } = {}) {
  const box = h('span', { class: 'friend-box' });
  let busy = false;
  const call = async (fn, next) => {
    if (!state.user) return needLogin();
    if (busy) return; busy = true;
    const was = u.friend_status;
    u.friend_status = next; draw();                       // optimistic
    try { const r = await fn(); if (r && r.friend_status) u.friend_status = r.friend_status; if (r && r.friends != null) u.friends = r.friends; draw(); onChange && onChange(u); }
    catch (e) { u.friend_status = was; draw(); toast(e.message); }
    finally { busy = false; }
  };
  const add = () => call(() => send('POST', '/friends/requests', { username: u.username }), 'outgoing');

  function draw() {
    clear(box);
    if (u.is_me) return;
    const st = u.friend_status || 'none';
    if (st === 'none') {
      put(box, h('button', { class: 'btn sm', type: 'button', onclick: add, 'aria-label': 'Tambah teman ' + u.display_name }, '＋ Tambah Teman'));
    } else if (st === 'outgoing') {
      const b = h('button', { class: 'btn ghost sm', type: 'button', title: 'Batalkan permintaan', onclick: () => call(() => send('DELETE', '/friends/requests/' + encodeURIComponent(u.username)), 'none') }, 'Permintaan Terkirim');
      b.addEventListener('mouseenter', () => { b.textContent = 'Batalkan permintaan'; });
      b.addEventListener('mouseleave', () => { b.textContent = 'Permintaan Terkirim'; });
      put(box, b);
    } else if (st === 'incoming') {
      put(box, h('span', { class: 'friend-in' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => call(() => send('POST', '/friends/requests/' + encodeURIComponent(u.username) + '/accept'), 'friends') }, 'Terima'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => call(() => send('POST', '/friends/requests/' + encodeURIComponent(u.username) + '/reject'), 'none') }, 'Tolak')));
    } else {
      const menu = h('details', { class: 'more', style: 'margin-left:0' },
        h('summary', { class: 'friend-badge', 'aria-label': 'Opsi pertemanan dengan ' + u.display_name }, '✓ Berteman'),
        h('div', { class: 'user-menu' }, h('button', { type: 'button', onclick: async () => {
          const ok = await confirmDialog('Hapus pertemanan dengan ' + u.display_name + '?', { danger: true, confirmText: 'Hapus pertemanan', title: 'Hapus pertemanan' });
          if (!ok) return;
          u.friend_status = 'friends';
          call(() => send('DELETE', '/friends/' + encodeURIComponent(u.username)), 'none');
          menu.open = false;
        } }, 'Hapus Pertemanan')));
      put(box, menu);
      // Close the dropdown when the click lands outside it (menus are not native popovers).
      const outside = (e) => { if (!menu.isConnected) { document.removeEventListener('click', outside); return; } if (!menu.contains(e.target)) menu.open = false; };
      menu.addEventListener('toggle', () => { if (menu.open) setTimeout(() => document.addEventListener('click', outside), 0); else document.removeEventListener('click', outside); });
    }
  }
  draw();
  return box;
}

// A compact card used by user search and people lists.
export function userCard(u, { onChange, showStats = true } = {}) {
  const contacts = h('div', { class: 'person-meta small muted' },
    showStats ? [String(u.followers) + ' pengikut', String(u.friends) + ' teman'].join(' · ') : null);
  const acts = h('div', { class: 'person-acts' });
  if (!u.is_me) {
    put(acts, friendButton(u, { onChange }), followButton(u, { onChange }));
  }
  put(acts, h('a', { class: 'btn ghost sm', href: profileHref(u) }, 'Lihat Profil'));
  return h('article', { class: 'person-card' },
    h('a', { class: 'person-av', href: profileHref(u), 'aria-label': 'Profil ' + u.display_name }, avatar(u, 'lg')),
    h('div', { class: 'person-body' },
      h('div', { class: 'person-name' }, h('a', { href: profileHref(u) }, u.display_name), u.role === 'admin' ? h('span', { class: 'badge ok' }, 'Admin') : null),
      h('div', { class: 'small muted' }, '@' + u.username),
      u.bio ? h('p', { class: 'person-bio small' }, u.bio.length > 160 ? u.bio.slice(0, 157) + '…' : u.bio) : null,
      contacts, acts));
}

// Paginated drawer of followers / following / friends.
export function peopleDialog(title, kind, username) {
  const list = h('div', { class: 'people-list', 'aria-live': 'polite' });
  let page = 1;
  const load = async () => {
    clear(list); put(list, skeleton(3));
    try {
      const r = await api('/users/' + encodeURIComponent(username) + '/' + kind, { page, limit: 20 });
      clear(list);
      if (!r.items.length) { put(list, empty('Belum ada pengguna di sini.')); return; }
      // Quick actions inside the drawer must also refresh it: unfollowing drops the row from
      // "pengikut", accepting a request flips the chip to "Berteman", and so on.
      r.items.forEach((u) => put(list, userCard(u, { showStats: false, onChange: () => load() })));
      if (r.pages > 1) put(list, pager(r, (p) => { page = p; load(); list.scrollTop = 0; }));
    } catch (e) { clear(list); put(list, errorBox(e, load)); }
  };
  const d = modal(title, list, [h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Tutup')]);
  d.className = 'modal wide';
  load();
  return d;
}
