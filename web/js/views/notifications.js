import { api, send } from '../api.js';
import { h, put, clear, setTitle, skeleton, empty, errorBox, pager } from '../ui.js';
import { state, refreshUnread } from '../session.js';
import { avatar, ago, fullDate, profileHref, postHref } from '../social.js';
const TEXT = { like: 'menyukai postingan Anda', comment: 'mengomentari postingan Anda', reply: 'membalas komentar Anda', follow: 'mulai mengikuti Anda', friend_request: 'mengirim permintaan pertemanan', friend_accept: 'menerima permintaan pertemanan Anda' };
const SYS = { report_update: ['📋', 'Laporan'], moderation: ['🛡️', 'Moderasi'], warning: ['⚠️', 'Peringatan dari admin'], announcement: ['📢', 'Pengumuman'], account: ['👤', 'Info akun'] };
export default async function notifications(main, _p, alive) {
  setTitle('Notifikasi');
  if (!state.user) { location.hash = '#/masuk?next=%2Fnotifikasi'; return; }
  const list = h('div', { class: 'list', 'aria-live': 'polite' }); let page = 1;
  const all = h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { await send('POST', '/notifications/read', { all: true }); await refreshUnread(); load(); } }, 'Tandai semua dibaca');
  put(main, h('div', { class: 'wrap', style: 'max-width:760px' }, h('div', { class: 'page-h row between' }, h('h1', { style: 'margin:0' }, 'Notifikasi'), all), list));
  async function load() {
    clear(list); put(list, skeleton(4));
    try {
      const r = await api('/notifications', { page, limit: 20 }); if (!alive()) return; clear(list);
      if (!r.items.length) { put(list, empty('Belum ada notifikasi.')); return; }
      r.items.forEach((n) => {
        const sys = SYS[n.type]; const href = n.post_id && n.type !== 'moderation' ? postHref(n.post_id) : ((n.type === 'follow' || n.type === 'friend_request' || n.type === 'friend_accept') && n.actor ? profileHref(n.actor) : null);
        const left = n.actor ? avatar(n.actor, 'sm') : h('span', { class: 'av sm', 'aria-hidden': 'true' }, sys ? sys[0] : '🔔');
        const text = n.actor && TEXT[n.type] ? [h('strong', {}, n.actor.display_name), ' ' + TEXT[n.type]] : sys ? [h('strong', {}, sys[1] + ': '), n.message || ''] : [n.message || ''];
        const el = h(href ? 'a' : 'div', { class: 'notif' + (n.read ? '' : ' unread'), href }, left, h('div', {}, text, h('div', { class: 'small muted', title: fullDate(n.created_at) }, ago(n.created_at))), n.read ? null : h('span', { class: 'badge cat' }, 'baru'));
        el.addEventListener('click', async () => { if (!n.read) { try { await send('POST', '/notifications/read', { ids: [n.id] }); n.read = true; refreshUnread(); } catch { /* ignore */ } } });
        list.append(el);
      });
      list.append(pager(r, (p) => { page = p; load(); window.scrollTo(0, 0); }));
    } catch (e) { clear(list); put(list, errorBox(e, load)); }
  }
  load();
}
