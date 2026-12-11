import { api, send } from '../api.js';
import { h, put, clear, setTitle, skeleton, empty, errorBox, pager, toast, readQuery, writeQuery } from '../ui.js';
import { icon } from '../icons.js';
import { state, refreshUnread } from '../session.js';
import { avatar, ago, fullDate, profileHref, postHref, confirmDialog } from '../social.js';
const TEXT = { like: 'menyukai postingan Anda', comment: 'mengomentari postingan Anda', reply: 'membalas komentar Anda', comment_like: 'menyukai komentar Anda', follow: 'mulai mengikuti Anda', friend_request: 'mengirim permintaan pertemanan', friend_accept: 'menerima permintaan pertemanan Anda' };
const SYS = { report_update: ['📋', 'Laporan'], report_new: ['🚩', 'Laporan baru'], moderation: ['🛡️', 'Moderasi'], warning: ['⚠️', 'Peringatan dari admin'], announcement: ['📢', 'Pengumuman'], account: ['👤', 'Info akun'], departure: ['🚆', 'Pengingat keberangkatan'], message: ['💬', 'Pesan langsung'] };
const VIEWS = [['all', 'Semua'], ['starred', 'Penting'], ['archived', 'Diarsipkan']];[['all', 'Semua'], ['starred', 'Penting'], ['archived', 'Diarsipkan']];
// Where a notification leads. `link` is explicit for scheduler reminders; the rest is derived.
function hrefOf(n) {
  if (n.link) return n.link;
  if (n.type === 'report_new') return '#/admin?tab=laporan';
  if (n.post_id && n.type !== 'moderation') return postHref(n.post_id);
  if ((n.type === 'follow' || n.type === 'friend_request' || n.type === 'friend_accept') && n.actor) return profileHref(n.actor);
  return null;
}
export default async function notifications(main, _p, alive) {
  setTitle('Notifikasi');
  if (!state.user) { location.hash = '#/masuk?next=%2Fnotifikasi'; return; }
  const st = { ...readQuery() }; st.view = VIEWS.some(([v]) => v === st.view) ? st.view : 'all'; st.page = +st.page || 1;
  const list = h('div', { class: 'list', 'aria-live': 'polite' });
  const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Tampilan notifikasi' });
  const sync = () => writeQuery('/notifikasi', { view: st.view === 'all' ? '' : st.view, page: st.page > 1 ? st.page : '' });
  VIEWS.forEach(([v, label]) => tabs.append(h('button', { type: 'button', role: 'tab', 'aria-selected': String(v === st.view), onclick: () => { if (st.view === v) return; st.view = v; st.page = 1; sync(); renderTabs(); load(); } }, label)));
  const markAll = h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { await send('POST', '/notifications/read', { all: true }); await refreshUnread(); load(); } }, 'Tandai semua dibaca');
  sync();
  put(main, h('div', { class: 'wrap', style: 'max-width:760px' }, h('div', { class: 'page-h row between' }, h('h1', { style: 'margin:0' }, 'Notifikasi'), markAll), tabs, list));

  function renderTabs() { [...tabs.children].forEach((b, i) => b.setAttribute('aria-selected', String(VIEWS[i][0] === st.view))); }

  // Optimistic drawer action: one notification is archived/starred/deleted without reloading the list,
  // so the reader keeps their scroll position. Counts come back from the server.
  async function act(n, patch, done) {
    try {
      await send('PATCH', '/notifications/' + n.id, patch);
      if (patch.archived !== undefined) n.archived = !!patch.archived;
      if (patch.starred !== undefined) n.starred = !!patch.starred;
      await refreshUnread();
      done && done();
    } catch (e) { toast(e.message); }
  }
  async function remove(n, el) {
    if (!await confirmDialog('Hapus notifikasi ini secara permanen?', { danger: true, confirmText: 'Hapus', title: 'Hapus Notifikasi' })) return;
    try { await send('DELETE', '/notifications/' + n.id); el.remove(); await refreshUnread(); toast('Notifikasi dihapus'); } catch (e) { toast(e.message); }
  }

  async function load() {
    clear(list); put(list, skeleton(4));
    try {
      const r = await api('/notifications', { page: st.page, limit: 20, view: st.view }); if (!alive()) return; clear(list);
      if (!r.items.length) { put(list, empty(st.view === 'archived' ? 'Tidak ada notifikasi diarsipkan.' : st.view === 'starred' ? 'Belum ada notifikasi penting.' : 'Belum ada notifikasi.')); return; }
      r.items.forEach((n) => {
        const sys = SYS[n.type]; const href = hrefOf(n);
        const left = n.actor ? avatar(n.actor, 'sm') : h('span', { class: 'av sm', 'aria-hidden': 'true' }, sys ? sys[0] : '🔔');
        const text = n.actor && TEXT[n.type] ? [h('strong', {}, n.actor.display_name), ' ' + TEXT[n.type]] : sys ? [h('strong', {}, sys[1] + ': '), n.message || ''] : [n.message || ''];
        const star = h('button', { type: 'button', class: 'icon-btn notif-act' + (n.starred ? ' on' : ''), title: n.starred ? 'Hapus tanda penting' : 'Tandai penting', 'aria-label': n.starred ? 'Hapus tanda penting' : 'Tandai penting', 'aria-pressed': String(!!n.starred) },
          icon('star', { size: 16 }));
        const arch = h('button', { type: 'button', class: 'icon-btn notif-act', title: n.archived ? 'Keluarkan dari arsip' : 'Arsipkan', 'aria-label': n.archived ? 'Keluarkan dari arsip' : 'Arsipkan' }, icon(n.archived ? 'inbox' : 'archive', { size: 16 }));
        const del = h('button', { type: 'button', class: 'icon-btn notif-act danger', title: 'Hapus', 'aria-label': 'Hapus notifikasi' }, icon('trash', { size: 16 }));
        const acts = h('div', { class: 'notif-acts' }, star, arch, del);
        const el = h('div', { class: 'notif' + (n.read ? '' : ' unread') }, left, h('div', { class: 'notif-body' },
          href ? h('a', { class: 'notif-link', href }, text) : h('div', {}, text),
          h('div', { class: 'small muted', title: fullDate(n.created_at) }, ago(n.created_at))), acts);
        star.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); act(n, { starred: !n.starred }, () => { star.classList.toggle('on', n.starred); star.setAttribute('aria-pressed', String(n.starred)); star.title = n.starred ? 'Hapus tanda penting' : 'Tandai penting'; if (st.view === 'starred' && !n.starred) el.remove(); }); });
        arch.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); act(n, { archived: !n.archived }, () => { el.remove(); toast(n.archived ? 'Notifikasi diarsipkan' : 'Notifikasi dikembalikan'); }); });
        del.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); remove(n, el); });
        // Opening marks it read, exactly like before, without losing the row action buttons.
        const markRead = () => { if (n.read) return; n.read = true; el.classList.remove('unread'); send('POST', '/notifications/read', { ids: [n.id] }).then(() => refreshUnread()).catch(() => { /* ignore */ }); };
        el.addEventListener('click', (e) => {
          if (e.target.closest('.notif-acts') || e.target.closest('button')) return;
          markRead();
          if (!href) return;
          if (!e.target.closest('a')) location.hash = href;
        });
        list.append(el);
      });
      list.append(pager(r, (p) => { st.page = p; sync(); load(); window.scrollTo(0, 0); }));
    } catch (e) { clear(list); put(list, errorBox(e, load)); }
  }
  load();
}
