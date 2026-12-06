import { api, send, upload } from '../api.js';
import { h, put, clear, setTitle, toast, skeleton, empty, pager } from '../ui.js';
import { state, refresh, logout } from '../session.js';
import { avatar, profileHref, ago, postHref } from '../social.js';
export default async function akun(main, _p, alive) {
  setTitle('Akun');
  if (!state.user) { location.hash = '#/masuk?next=%2Fakun'; return; }
  const box = h('div', { class: 'wrap' }); put(main, box); put(box, skeleton(3));
  let u; try { u = await api('/profile'); } catch (e) { clear(box); put(box, h('div', { class: 'error' }, e.message)); return; }
  if (!alive()) return;
  const field = (label, ctl, hint) => h('label', { class: 'f' }, label, ctl, hint ? h('span', { class: 'small muted', style: 'font-weight:400' }, hint) : null);
  const msgP = h('div', { class: 'ferr', role: 'alert' }), msgW = h('div', { class: 'ferr', role: 'alert' });
  const inp = (name, v, attrs = {}) => h('input', { type: 'text', name, value: v || '', ...attrs });
  const gender = h('select', { name: 'gender' }, [['', 'Tidak diisi'], ['laki-laki', 'Laki-laki'], ['perempuan', 'Perempuan'], ['tidak-disebutkan', 'Tidak ingin menyebutkan']].map(([v, l]) => h('option', { value: v, selected: u.gender === v }, l)));
  const bio = h('textarea', { class: 'ta', name: 'bio', maxlength: 300, 'aria-label': 'Bio', style: 'min-height:80px' }); bio.value = u.bio;
  const fp = h('form', { novalidate: true, style: 'display:grid;gap:.7rem', onsubmit: async (e) => {
    e.preventDefault(); const f = e.currentTarget; msgP.className = 'ferr'; msgP.textContent = '';
    try { u = await send('PATCH', '/profile', { display_name: f.display_name.value, username: f.username.value, bio: f.bio.value, gender: f.gender.value, birthplace: f.birthplace.value, birthdate: f.birthdate.value }); await refresh(); msgP.className = 'ferr fok'; msgP.textContent = 'Profil disimpan.'; toast('Profil diperbarui'); }
    catch (x) { msgP.textContent = x.message; if (x.field && f[x.field]) f[x.field].focus(); }
  } }, field('Nama lengkap / tampilan', inp('display_name', u.display_name, { maxlength: 50, required: true })), field('Username', inp('username', u.username, { maxlength: 24, required: true, autocomplete: 'username' }), '3–24 karakter: huruf, angka, garis bawah.'),
    field('Bio', bio, 'Maksimal 300 karakter. Tampil di profil publik.'), field('Jenis kelamin', gender, 'Tidak ditampilkan di profil publik.'), field('Tempat lahir', inp('birthplace', u.birthplace, { maxlength: 60 }), 'Tidak ditampilkan di profil publik.'),
    field('Tanggal lahir', h('input', { type: 'date', name: 'birthdate', value: u.birthdate || '', max: new Date().toISOString().slice(0, 10) }), 'Tidak ditampilkan di profil publik.'), msgP, h('div', {}, h('button', { class: 'btn', type: 'submit' }, 'Simpan profil')));
  const imgBox = (kind, label, hint) => {
    const prev = h('div', {}); const err = h('div', { class: 'ferr', role: 'alert' });
    const draw = () => { clear(prev); put(prev, kind === 'avatar' ? avatar(u, 'lg') : h('div', { class: 'pbanner', style: 'border-radius:10px;height:90px;' + (u.banner ? "background-image:url('" + u.banner + "')" : '') })); };
    const fin = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', 'aria-label': 'Pilih ' + label });
    fin.addEventListener('change', async () => { const f = fin.files[0]; fin.value = ''; if (!f) return; err.textContent = ''; if (f.size > 8 * 1024 * 1024) { err.textContent = 'Maksimal 8 MB.'; return; } const fd = new FormData(); fd.append('file', f); try { const r = await upload('POST', '/profile/' + kind, fd); u[kind] = r[kind]; draw(); await refresh(); toast(label + ' diperbarui'); } catch (x) { err.textContent = x.message; } });
    draw();
    return h('div', { style: 'display:grid;gap:.5rem' }, h('strong', {}, label), prev, h('div', { class: 'row' }, h('label', { class: 'btn ghost sm filebtn' }, 'Ganti', fin), h('button', { class: 'btn ghost sm danger', type: 'button', onclick: async () => { try { await send('DELETE', '/profile/' + kind); u[kind] = null; draw(); await refresh(); toast(label + ' dihapus'); } catch (x) { err.textContent = x.message; } } }, 'Hapus')), h('span', { class: 'small muted' }, hint), err);
  };
  const pw = h('form', { novalidate: true, style: 'display:grid;gap:.7rem', onsubmit: async (e) => { e.preventDefault(); const f = e.currentTarget; msgW.className = 'ferr'; msgW.textContent = ''; try { await send('POST', '/auth/password', { current_password: f.cp.value, new_password: f.np.value }); f.reset(); msgW.className = 'ferr fok'; msgW.textContent = 'Kata sandi diganti. Perangkat lain telah dikeluarkan.'; } catch (x) { msgW.textContent = x.message; } } },
    field('Kata sandi saat ini', h('input', { type: 'password', name: 'cp', required: true, autocomplete: 'current-password', maxlength: 128 })), field('Kata sandi baru', h('input', { type: 'password', name: 'np', required: true, autocomplete: 'new-password', minlength: 8, maxlength: 128 }), 'Minimal 8 karakter, huruf dan angka.'), msgW, h('div', {}, h('button', { class: 'btn', type: 'submit' }, 'Ganti kata sandi')));
  // my reports (history)
  const reports = h('div', {}); let rp = 1;
  async function loadReports() {
    clear(reports); put(reports, skeleton(2));
    try { const r = await api('/reports/mine', { page: rp, limit: 5 }); if (!alive()) return; clear(reports);
      if (!r.items.length) { put(reports, h('p', { class: 'small muted' }, 'Anda belum pernah mengirim laporan.')); return; }
      r.items.forEach((x) => put(reports, h('div', { style: 'padding:.5rem 0;border-bottom:1px solid var(--border)' }, h('div', { class: 'row between' }, h('span', { class: 'small' }, (x.target_type === 'post' ? 'Postingan' : 'Komentar') + ' · ' + x.category_name), h('span', { class: 'badge st-' + x.status }, { menunggu: 'Menunggu', diproses: 'Diproses', selesai: 'Selesai', ditolak: 'Ditolak' }[x.status])),
        h('div', { class: 'small muted' }, ago(x.created_at) + (x.target_exists && x.post_id ? ' · ' : ''), x.target_exists && x.post_id ? h('a', { href: postHref(x.post_id) }, 'lihat konten') : (x.target_exists ? '' : ' · konten sudah dihapus')), x.note ? h('div', { class: 'small' }, 'Catatan moderator: ' + x.note) : null)));
      put(reports, pager(r, (p) => { rp = p; loadReports(); }));
    } catch (x) { clear(reports); put(reports, h('p', { class: 'ferr' }, x.message)); }
  }
  clear(box); put(box, h('div', { class: 'page-h row between' }, h('h1', { style: 'font-size:1.5rem;margin:0' }, 'Akun saya'), h('a', { class: 'btn ghost sm', href: profileHref(u.username) }, 'Lihat profil publik')),
    h('div', { class: 'grid g3' },
      h('div', { class: 'card' }, h('h2', {}, 'Profil'), h('p', { class: 'small muted' }, u.email + (u.role === 'admin' ? ' · admin' : '')), fp),
      h('div', { class: 'card', style: 'display:grid;gap:1rem;align-content:start' }, h('h2', { style: 'margin:0' }, 'Foto'), imgBox('avatar', 'Foto profil', 'JPEG/PNG/WebP/GIF, maks. 8 MB. Metadata (termasuk lokasi) dihapus otomatis.'), imgBox('banner', 'Foto sampul', 'Rasio lebar; akan dipotong otomatis.')),
      h('div', { class: 'card', style: 'display:grid;gap:1rem;align-content:start' }, h('div', {}, h('h2', {}, 'Keamanan'), pw), h('div', {}, h('h2', {}, 'Sesi'), h('button', { class: 'btn ghost', onclick: async () => { await logout(); location.hash = '#/'; } }, 'Keluar'))),
      h('div', { class: 'card', style: 'grid-column:1/-1' }, h('h2', {}, 'Riwayat laporan saya'), reports)));
  loadReports();
}
