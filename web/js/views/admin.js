import { api, send } from '../api.js';
import { h, put, clear, debounce, setTitle, skeleton, empty, errorBox, pager, toast, readQuery, writeQuery } from '../ui.js';
import { state, isAdmin } from '../session.js';
import { avatar, ago, fullDate, modal, confirmDialog, promptDialog, postHref, profileHref } from '../social.js';
const TABS = [['ringkasan', 'Ringkasan'], ['data', 'Data GAPEKA'], ['laporan', 'Laporan'], ['postingan', 'Postingan'], ['komentar', 'Komentar'], ['pengguna', 'Pengguna'], ['audit', 'Audit log']];
const STATUS_LABEL = { menunggu: 'Menunggu', diproses: 'Diproses', selesai: 'Selesai', ditolak: 'Ditolak', active: 'Aktif', removed: 'Dihapus', disabled: 'Nonaktif' };
const sb = (s) => h('span', { class: 'badge st-' + s }, STATUS_LABEL[s] || s);
const num = (n) => Number(n).toLocaleString('id-ID');
const metaTxt = (m) => { if (!m) return ''; try { const o = JSON.parse(m); return Object.entries(o).map(([k, v]) => k + ': ' + (typeof v === 'object' ? JSON.stringify(v) : v)).join(' · '); } catch { return m; } };

export default async function admin(main, _p, alive) {
  setTitle('Dashboard Admin');
  if (!state.user) { location.hash = '#/masuk?next=%2Fadmin'; return; }
  if (!isAdmin()) { put(main, h('div', { class: 'wrap section' }, h('div', { class: 'empty' }, h('h1', { text: '403' }), h('p', { text: 'Anda tidak memiliki akses ke halaman ini.' }), h('a', { class: 'btn', href: '#/' }, 'Ke Beranda')))); return; }
  const tab = TABS.some(([k]) => k === readQuery().tab) ? readQuery().tab : 'ringkasan';
  const body = h('div', { 'aria-live': 'polite' });
  put(main, h('div', { class: 'wrap' }, h('div', { class: 'page-h' }, h('h1', {}, 'Dashboard Admin')),
    h('nav', { class: 'adm-tabs', 'aria-label': 'Bagian admin' }, TABS.map(([k, l]) => h('a', { href: '#/admin?tab=' + k, 'aria-current': k === tab ? 'page' : null }, l))), body));
  const views = { ringkasan, laporan, postingan, komentar, pengguna, audit, data: (b, al) => import('./admin-data.js').then((m) => m.default(b, al)) };
  try { await views[tab](body, alive); } catch (e) { clear(body); put(body, errorBox(e, () => location.reload())); }
}

// generic paged/filtered list helper
function listView(body, alive, { path, filters, row, emptyMsg, limit = 20, wrapper = 'div' }) {
  const st = { page: 1, ...Object.fromEntries(filters.map((f) => [f.key, f.value || ''])) };
  const bar = h('div', { class: 'row wrap-r', style: 'margin-bottom:1rem' }), out = h(wrapper, wrapper === 'div' ? { class: 'list' } : {});
  filters.forEach((f) => {
    const el = f.type === 'select' ? h('select', { 'aria-label': f.label, onchange: (e) => { st[f.key] = e.target.value; st.page = 1; load(); } }, f.options.map(([v, l]) => h('option', { value: v }, l)))
      : h('input', { type: 'search', placeholder: f.label, 'aria-label': f.label, oninput: debounce((e) => { st[f.key] = e.target.value.trim(); st.page = 1; load(); }, 350) });
    bar.append(el);
  });
  clear(body); put(body, bar, out);
  async function load() {
    clear(out); put(out, skeleton(3));
    try {
      const r = await api(path, { ...st, limit }); if (!alive()) return; clear(out);
      if (!r.items.length) { put(out, empty(emptyMsg)); return; }
      r.items.forEach((x) => put(out, row(x, load)));
      put(out, pager(r, (p) => { st.page = p; load(); }));
    } catch (e) { clear(out); put(out, errorBox(e, load)); }
  }
  load(); return load;
}

async function ringkasan(body, alive) {
  put(body, skeleton(4)); const d = await api('/admin/dashboard'); if (!alive()) return; clear(body);
  const card = (n, l, sub) => h('div', { class: 'card' }, h('div', { class: 'stat' }, num(n)), h('div', { class: 'stat-l' }, l), sub ? h('div', { class: 'small muted' }, sub) : null);
  const chart = (title, arr) => { const mx = Math.max(1, ...arr); return h('div', { class: 'card' }, h('h3', { style: 'margin-bottom:.4rem' }, title), h('div', { class: 'bars', role: 'img', 'aria-label': title + ': ' + arr.join(', ') }, arr.map((v, i) => h('i', { style: 'height:' + Math.max(3, (v / mx) * 100) + '%', title: d.days[i] + ': ' + v }))), h('div', { class: 'small muted' }, 'Total 14 hari: ' + arr.reduce((a, b) => a + b, 0)));
  };
  const ann = h('form', { class: 'card', style: 'display:grid;gap:.5rem', novalidate: true, onsubmit: async (e) => { e.preventDefault(); const t = e.currentTarget.m.value.trim(); if (!t) return; if (!(await confirmDialog('Kirim pengumuman ini ke semua pengguna aktif?', { confirmText: 'Kirim' }))) return; try { const r = await send('POST', '/admin/announce', { message: t }); toast('Terkirim ke ' + r.recipients + ' pengguna'); e.currentTarget.reset(); } catch (x) { toast(x.message); } } },
    h('h3', { style: 'margin:0' }, 'Kirim pengumuman'), h('textarea', { class: 'ta', name: 'm', maxlength: 500, placeholder: 'Informasi penting untuk seluruh pengguna…', 'aria-label': 'Pesan pengumuman' }), h('div', {}, h('button', { class: 'btn', type: 'submit' }, 'Kirim')));
  put(body,
    h('h2', {}, 'Data GAPEKA'), h('div', { class: 'grid g4' }, card(d.data.trains, 'Nama kereta'), card(d.data.trips, 'Perjalanan (nomor KA)'), card(d.data.stations, 'Stasiun'), card(d.data.areas, 'DAOP/DIVRE')),
    h('h2', { style: 'margin-top:1.4rem' }, 'Komunitas'), h('div', { class: 'grid g4' }, card(d.users.total, 'Pengguna', d.users.active + ' aktif · ' + d.users.disabled + ' nonaktif · ' + d.users.admins + ' admin'), card(d.posts.active, 'Postingan', d.posts.removed + ' dihapus'), card(d.comments.active, 'Komentar', d.comments.removed + ' dihapus'),
      h('a', { class: 'card', href: '#/admin?tab=laporan', style: 'text-decoration:none;color:inherit' }, h('div', { class: 'stat', style: d.reports.menunggu ? 'color:var(--warn)' : '' }, num(d.reports.menunggu)), h('div', { class: 'stat-l' }, 'Laporan menunggu'), h('div', { class: 'small muted' }, d.reports.diproses + ' diproses · ' + d.reports.selesai + ' selesai · ' + d.reports.ditolak + ' ditolak'))),
    h('div', { class: 'grid g3', style: 'margin-top:1rem' }, chart('Pengguna baru', d.series.users), chart('Postingan baru', d.series.posts), chart('Komentar baru', d.series.comments)),
    h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(300px,1fr));margin-top:1rem' }, ann,
      h('div', { class: 'card' }, h('h3', {}, 'Aktivitas terbaru'), d.recent.length ? d.recent.map((a) => h('div', { class: 'small', style: 'padding:.25rem 0;border-bottom:1px solid var(--border)' }, h('strong', {}, a.action), ' oleh ', a.actor || 'sistem', h('span', { class: 'muted' }, ' · ' + ago(a.at)))) : h('p', { class: 'muted small' }, 'Belum ada aktivitas.'), h('a', { class: 'small', href: '#/admin?tab=audit' }, 'Lihat semua →'))));
}

function laporan(body, alive) {
  listView(body, alive, { path: '/admin/reports', emptyMsg: 'Tidak ada laporan.', limit: 10,
    filters: [{ key: 'status', type: 'select', label: 'Status', options: [['', 'Semua status'], ...['menunggu', 'diproses', 'selesai', 'ditolak'].map((s) => [s, STATUS_LABEL[s]])] }, { key: 'type', type: 'select', label: 'Jenis', options: [['', 'Semua jenis'], ['post', 'Postingan'], ['comment', 'Komentar'], ['message', 'Pesan langsung']] }],
    row: (x, reload) => {
      const LABEL = { post: 'Postingan', comment: 'Komentar', message: 'Pesan langsung' };
      const t = x.target; const status = h('select', { 'aria-label': 'Status laporan' }, ['menunggu', 'diproses', 'selesai', 'ditolak'].map((s) => h('option', { value: s, selected: s === x.status }, STATUS_LABEL[s])));
      const action = h('select', { 'aria-label': 'Tindakan' }, [['none', 'Tanpa tindakan pada konten'], ['remove_content', x.target_type === 'message' ? 'Hapus pesan' : 'Hapus konten'], ['warn_author', 'Beri peringatan ke penulis'], ['disable_author', 'Nonaktifkan akun penulis']].map(([v, l]) => h('option', { value: v }, l)));
      const note = h('input', { type: 'text', maxlength: 500, placeholder: 'Catatan moderator (dikirim ke pelapor/penulis)', value: x.note || '', 'aria-label': 'Catatan' }); const err = h('div', { class: 'ferr', role: 'alert' });
      const save = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        err.textContent = ''; if (action.value === 'disable_author' && !(await confirmDialog('Nonaktifkan akun penulis? Penulis akan dikeluarkan dan tidak dapat masuk.', { danger: true, confirmText: 'Nonaktifkan' }))) return;
        save.disabled = true; try { await send('POST', '/admin/reports/' + x.id, { status: status.value, action: action.value, note: note.value }); toast('Laporan diperbarui'); reload(); } catch (e) { err.textContent = e.message; save.disabled = false; }
      } }, 'Simpan');
      return h('div', { class: 'card rep-card' }, h('div', { class: 'row between wrap-r' }, h('div', {}, h('strong', {}, '#' + x.id + ' · ' + (LABEL[x.target_type] || x.target_type)), ' ', sb(x.status), x.same_target > 1 ? h('span', { class: 'badge fak', style: 'margin-left:.4rem' }, x.same_target + ' laporan untuk konten ini') : null), h('span', { class: 'small muted', title: fullDate(x.created_at) }, ago(x.created_at))),
        h('div', { class: 'small' }, 'Alasan: ', h('strong', {}, x.category_name), ' · pelapor ', h('a', { href: profileHref(x.reporter) }, '@' + x.reporter), x.detail ? h('div', { class: 'muted' }, '“' + x.detail + '”') : null),
        t.exists ? h('div', { class: 'quote' }, h('div', { class: 'small muted' }, 'Penulis: ', h('a', { href: profileHref(t.author) }, '@' + t.author), ' ', sb(t.status), t.author_status === 'disabled' ? sb('disabled') : null, t.kind === 'message' && t.recipient ? h('span', {}, ' · penerima @' + t.recipient) : null, x.target_type === 'post' && t.status === 'active' ? h('span', {}, ' · ', h('a', { href: postHref(t.post_id) }, 'buka')) : null), t.text || h('em', {}, '(tanpa teks)')) : h('div', { class: 'quote muted' }, 'Konten sudah tidak ada.'),
        x.handler ? h('div', { class: 'small muted' }, 'Ditangani oleh @' + x.handler + (x.handled_at ? ' · ' + ago(x.handled_at) : '')) : null,
        h('div', { class: 'row wrap-r' }, status, action, h('span', { class: 'grow' }, note), save), err);
    } });
}

function postingan(body, alive) {
  listView(body, alive, { path: '/admin/posts', emptyMsg: 'Tidak ada postingan.', limit: 10,
    filters: [{ key: 'q', type: 'text', label: 'Cari caption atau username' }, { key: 'status', type: 'select', label: 'Status', options: [['', 'Semua status'], ['active', 'Aktif'], ['removed', 'Dihapus']] }],
    row: (p, reload) => h('div', { class: 'card rep-card' }, h('div', { class: 'row between wrap-r' }, h('div', { class: 'row' }, avatar(p.author, 'sm'), h('div', {}, h('a', { href: profileHref(p.author) }, '@' + p.author.username), ' ', sb(p.status), p.author_status === 'disabled' ? sb('disabled') : null)), h('span', { class: 'small muted', title: fullDate(p.created_at) }, '#' + p.id + ' · ' + ago(p.created_at))),
      p.caption ? h('div', { class: 'quote' }, p.caption) : null, p.images.length ? h('div', { class: 'prev' }, p.images.map((i) => h('img', { src: i.url, alt: 'Foto postingan', loading: 'lazy' }))) : null,
      h('div', { class: 'small muted' }, '♥ ' + p.likes + ' · 💬 ' + p.comments + (p.open_reports ? ' · ' : ''), p.open_reports ? h('strong', { style: 'color:var(--warn)' }, p.open_reports + ' laporan terbuka') : null, p.removed_reason ? ' · alasan: ' + p.removed_reason : ''),
      h('div', { class: 'row' }, p.status === 'active' ? [h('a', { class: 'btn ghost sm', href: postHref(p.id) }, 'Buka'), h('button', { class: 'btn ghost sm danger', type: 'button', onclick: async () => { const why = await promptDialog({ title: 'Hapus postingan', label: 'Alasan (dikirim ke penulis)', required: true, confirmText: 'Hapus', danger: true }); if (why == null) return; try { await send('POST', '/admin/posts/' + p.id + '/remove', { reason: why }); toast('Postingan dihapus'); reload(); } catch (e) { toast(e.message); } } }, 'Hapus')]
        : h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await send('POST', '/admin/posts/' + p.id + '/restore'); toast('Postingan dipulihkan'); reload(); } catch (e) { toast(e.message); } } }, 'Pulihkan'))) });
}

function komentar(body, alive) {
  listView(body, alive, { path: '/admin/comments', emptyMsg: 'Tidak ada komentar.',
    filters: [{ key: 'q', type: 'text', label: 'Cari komentar atau username' }, { key: 'status', type: 'select', label: 'Status', options: [['', 'Semua status'], ['active', 'Aktif'], ['removed', 'Dihapus']] }],
    row: (c, reload) => h('div', { class: 'card rep-card' }, h('div', { class: 'row between wrap-r' }, h('div', {}, h('a', { href: profileHref(c.username) }, '@' + c.username), ' ', sb(c.status), c.open_reports ? h('span', { class: 'badge fak', style: 'margin-left:.4rem' }, c.open_reports + ' laporan') : null), h('span', { class: 'small muted', title: fullDate(c.created_at) }, '#' + c.id + ' · ' + ago(c.created_at))),
      h('div', { class: 'quote' }, c.body), c.removed_reason ? h('div', { class: 'small muted' }, 'Dihapus oleh ' + (c.removed_by || '-') + ' · alasan: ' + c.removed_reason) : null,
      h('div', { class: 'row' }, h('a', { class: 'btn ghost sm', href: postHref(c.post_id) }, 'Buka postingan'), c.status === 'active'
        ? h('button', { class: 'btn ghost sm danger', type: 'button', onclick: async () => { const why = await promptDialog({ title: 'Hapus komentar', label: 'Alasan (dikirim ke penulis)', required: true, confirmText: 'Hapus', danger: true }); if (why == null) return; try { await send('POST', '/admin/comments/' + c.id + '/remove', { reason: why }); toast('Komentar dihapus'); reload(); } catch (e) { toast(e.message); } } }, 'Hapus')
        : h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await send('POST', '/admin/comments/' + c.id + '/restore'); toast('Komentar dipulihkan'); reload(); } catch (e) { toast(e.message); } } }, 'Pulihkan'))) });
}

function pengguna(body, alive) {
  listView(body, alive, { path: '/admin/users', emptyMsg: 'Tidak ada pengguna.', limit: 15,
    filters: [{ key: 'q', type: 'text', label: 'Cari username, nama, atau email' }, { key: 'role', type: 'select', label: 'Role', options: [['', 'Semua role'], ['user', 'User'], ['admin', 'Admin']] }, { key: 'status', type: 'select', label: 'Status', options: [['', 'Semua status'], ['active', 'Aktif'], ['disabled', 'Nonaktif']] }],
    row: (u, reload) => {
      const self = state.user.id === u.id;
      const doStatus = async () => {
        if (u.status === 'active') { const why = await promptDialog({ title: 'Nonaktifkan @' + u.username, label: 'Alasan (disimpan di audit log)', required: true, confirmText: 'Nonaktifkan', danger: true }); if (why == null) return; try { await send('PATCH', '/admin/users/' + u.id, { status: 'disabled', reason: why }); toast('Akun dinonaktifkan'); reload(); } catch (e) { toast(e.message); } }
        else { try { await send('PATCH', '/admin/users/' + u.id, { status: 'active' }); toast('Akun diaktifkan'); reload(); } catch (e) { toast(e.message); } }
      };
      return h('div', { class: 'card' }, h('div', { class: 'row between wrap-r' }, h('div', { class: 'row' }, avatar(u, 'sm'), h('div', {}, h('a', { href: profileHref(u.username) }, u.display_name), ' ', u.role === 'admin' ? h('span', { class: 'badge ok' }, 'Admin') : null, ' ', sb(u.status), h('div', { class: 'small muted' }, '@' + u.username + ' · ' + u.email))),
        h('div', { class: 'small muted' }, u.posts + ' postingan · ' + u.reports_against + ' laporan terhadapnya · bergabung ' + ago(u.created_at))),
        self ? h('p', { class: 'small muted', style: 'margin:.5rem 0 0' }, 'Ini akun Anda.') : h('div', { class: 'row wrap-r', style: 'margin-top:.6rem' },
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => detail(u.id) }, 'Detail'),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { const m = await promptDialog({ title: 'Peringatan untuk @' + u.username, label: 'Pesan peringatan', required: true, confirmText: 'Kirim' }); if (m == null) return; try { await send('POST', '/admin/users/' + u.id + '/warn', { message: m }); toast('Peringatan terkirim'); } catch (e) { toast(e.message); } } }, 'Peringatan'),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { const to = u.role === 'admin' ? 'user' : 'admin'; if (!(await confirmDialog('Ubah role @' + u.username + ' menjadi ' + to + '?', { confirmText: 'Ubah', danger: to === 'admin' }))) return; try { await send('PATCH', '/admin/users/' + u.id, { role: to }); toast('Role diubah'); reload(); } catch (e) { toast(e.message); } } }, u.role === 'admin' ? 'Jadikan user' : 'Jadikan admin'),
          h('button', { class: 'btn ghost sm' + (u.status === 'active' ? ' danger' : ''), type: 'button', onclick: doStatus }, u.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'),
          h('button', { class: 'btn ghost sm danger', type: 'button', onclick: async () => { const t = await promptDialog({ title: 'Hapus akun @' + u.username, label: 'Ketik username untuk mengonfirmasi. Akun, postingan, komentar, dan foto akan dihapus permanen.', required: true, confirmText: 'Hapus permanen', danger: true, multiline: false, max: 30 }); if (t == null) return; try { await send('DELETE', '/admin/users/' + u.id, { confirm: t }); toast('Akun dihapus'); reload(); } catch (e) { toast(e.message); } } }, 'Hapus akun')));
    } });
}
async function detail(id) {
  try {
    const r = await api('/admin/users/' + id), u = r.user;
    modal('@' + u.username, [h('dl', { class: 'kv' }, [['Nama', u.display_name], ['Email', u.email], ['Role', u.role], ['Status', STATUS_LABEL[u.status] + (u.disabled_reason ? ' — ' + u.disabled_reason : '')], ['Bergabung', fullDate(u.created_at)], ['Login terakhir', u.last_login_at ? fullDate(u.last_login_at) : '-']].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
      h('div', {}, h('strong', {}, 'Peringatan (' + r.warnings.length + ')'), r.warnings.map((w) => h('div', { class: 'small' }, '• ' + w.message + ' — ' + ago(w.created_at)))),
      h('div', {}, h('strong', {}, 'Postingan terakhir'), r.posts.length ? r.posts.map((p) => h('div', { class: 'small' }, '• #' + p.id + ' ', sb(p.status), ' ' + (p.caption || '(foto)'))) : h('div', { class: 'small muted' }, 'Belum ada.')),
      h('div', {}, h('strong', {}, 'Riwayat tindakan admin'), r.audit.length ? r.audit.map((a) => h('div', { class: 'small' }, '• ' + a.action + ' oleh ' + (a.actor || 'sistem') + ' — ' + ago(a.at))) : h('div', { class: 'small muted' }, 'Belum ada.'))],
      [h('button', { class: 'btn', type: 'button', onclick: (e) => e.currentTarget.closest('dialog').close() }, 'Tutup')]);
  } catch (e) { toast(e.message); }
}

function audit(body, alive) {
  listView(body, alive, { path: '/admin/audit', emptyMsg: 'Belum ada catatan.', limit: 30, wrapper: 'div',
    filters: [{ key: 'action', type: 'text', label: 'Filter aksi (mis. post_removed)' }],
    row: (a) => h('div', { class: 'card', style: 'padding:.6rem 1rem' }, h('div', { class: 'row between wrap-r' }, h('div', {}, h('strong', {}, a.action), ' ', h('span', { class: 'small muted' }, (a.target || '') + ' · oleh ' + (a.actor || 'sistem'))), h('span', { class: 'small muted' }, fullDate(a.at))), a.meta ? h('div', { class: 'small muted', style: 'overflow-wrap:anywhere' }, metaTxt(a.meta)) : null) });
}
