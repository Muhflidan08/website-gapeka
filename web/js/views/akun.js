import { api, send, upload } from '../api.js';
import { h, put, clear, setTitle, toast, skeleton, pager } from '../ui.js';
import { state, refresh, logout } from '../session.js';
import { avatar, profileHref, ago, postHref } from '../social.js';
import { userCard } from '../people.js';

const TABS = [['profil', 'Profil'], ['keamanan', 'Keamanan'], ['sesi', 'Sesi'], ['teman', 'Teman'], ['laporan', 'Riwayat Laporan']];
// `Teman` gets a live badge for incoming requests.
function tabButton(k, l, pending, onPick) {
  return h('button', { type: 'button', role: 'tab', 'data-k': k, 'aria-selected': 'false', onclick: onPick },
    l, k === 'teman' && pending ? h('span', { class: 'nb', 'aria-label': pending + ' permintaan masuk' }, String(pending)) : null);
}

function fmtDate(ms) {
  if (!ms) return '—';
  const d = new Date(Number(ms));
  return d.toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
// SQLite datetime strings are UTC without a timezone marker.
function fmtSql(s) {
  if (!s) return '—';
  const d = new Date(String(s).replace(' ', 'T') + 'Z');
  return isNaN(d) ? '—' : d.toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function fmtCountdown(ms) {
  if (ms == null) return '—';
  if (ms <= 0) return 'berakhir';
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), hrs = Math.floor((s % 86400) / 3600), mi = Math.floor((s % 3600) / 60), se = s % 60;
  return (d > 0 ? d + ' hari ' : '') + String(hrs).padStart(2, '0') + ':' + String(mi).padStart(2, '0') + ':' + String(se).padStart(2, '0');
}

// Friendly device label from a user-agent string (no backend dependency).
function deviceLabel(ua) {
  const s = String(ua || '');
  if (!s) return 'Perangkat tidak dikenal';
  const browser = /Edg\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : /curl\//.test(s) ? 'curl' : 'Browser';
  const os = /Windows NT 10/.test(s) ? 'Windows' : /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad|iOS/.test(s) ? 'iOS' : /Mac OS X/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : '';
  return browser + (os ? ' di ' + os : '');
}

export default async function akun(main, _p, alive) {
  setTitle('Akun');
  if (!state.user) { location.hash = '#/masuk?next=%2Fakun'; return; }
  const box = h('div', { class: 'wrap' }); put(main, box); put(box, skeleton(3));
  let u, sess;
  try { [u, sess] = await Promise.all([api('/profile'), api('/auth/session')]); }
  catch (e) {
    clear(box);
    // Expired session: the global handler already redirects and shows the message.
    if (e.code === 'session_expired') return;
    put(box, h('div', { class: 'error' }, e.message)); return;
  }
  if (!alive()) return;

  const field = (label, ctl, hint) => h('label', { class: 'f' }, label, ctl, hint ? h('span', { class: 'small muted', style: 'font-weight:400' }, hint) : null);
  const inp = (name, v, attrs = {}) => h('input', { type: 'text', name, value: v || '', ...attrs });

  // ---- hero: cover + avatar with Ganti/Hapus
  const coverEl = h('div', { class: 'acct-cover' });
  const avWrap = h('div', { class: 'acct-avatar' });
  const drawHero = () => {
    coverEl.style.background = u.banner
      ? 'linear-gradient(rgba(11,20,36,.16),rgba(11,20,36,.16)), url("' + u.banner + '") center/cover no-repeat'
      : '';
    const covFile = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', 'aria-label': 'Pilih foto sampul' });
    const avFile = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', 'aria-label': 'Pilih foto profil' });
    const up = (kind, file) => async () => {
      const f = file.files[0]; file.value = ''; if (!f) return;
      if (f.size > 8 * 1024 * 1024) return toast('Maksimal 8 MB.');
      const fd = new FormData(); fd.append('file', f);
      try { const r = await upload('POST', '/profile/' + kind, fd); u[kind] = r[kind]; await refresh(); if (!alive()) return; drawHero(); toast(kind === 'avatar' ? 'Foto profil diperbarui' : 'Foto sampul diperbarui'); }
      catch (x) { toast(x.message); }
    };
    const del = (kind) => async () => {
      try { await send('DELETE', '/profile/' + kind); u[kind] = null; await refresh(); if (!alive()) return; drawHero(); toast(kind === 'avatar' ? 'Foto profil dihapus' : 'Foto sampul dihapus'); }
      catch (x) { toast(x.message); }
    };
    covFile.addEventListener('change', up('banner', covFile));
    avFile.addEventListener('change', up('avatar', avFile));
    clear(coverEl); put(coverEl, h('div', { class: 'cover-acts' },
      h('label', { class: 'btn ghost sm filebtn' }, '🖼 Ganti sampul', covFile),
      u.banner ? h('button', { class: 'btn ghost sm danger', type: 'button', onclick: del('banner') }, 'Hapus') : null));
    clear(avWrap); put(avWrap, avatar(u, ''));
    put(avWrap, h('div', { class: 'av-acts' },
      h('label', { class: 'btn ghost sm filebtn', title: 'Ganti foto profil' }, 'Ganti', avFile),
      u.avatar ? h('button', { class: 'btn ghost sm danger', type: 'button', title: 'Hapus foto profil', onclick: del('avatar') }, 'Hapus') : null));
  };

  // ---- Profil tab
  const msgP = h('div', { class: 'ferr', role: 'alert' });
  const headName = h('h1', {}, u.display_name);
  const headSub = h('div', { class: 'small muted' });
  const syncHead = () => {
    headName.textContent = u.display_name;
    clear(headSub); put(headSub, '@' + u.username + ' · ' + (u.friends || 0) + ' teman · ' + (u.followers || 0) + ' pengikut');
  };
  const bio = h('textarea', { class: 'ta', name: 'bio', maxlength: 300, 'aria-label': 'Bio', style: 'min-height:96px' }); bio.value = u.bio || '';
  const bioCount = h('span', { class: 'bio-count' }, (u.bio || '').length + '/300');
  bio.addEventListener('input', () => { bioCount.textContent = bio.value.length + '/300'; bioCount.classList.toggle('over', bio.value.length > 300); });
  const gender = h('select', { name: 'gender' }, [['', 'Tidak diisi'], ['laki-laki', 'Laki-laki'], ['perempuan', 'Perempuan'], ['tidak-disebutkan', 'Tidak ingin menyebutkan']].map(([v, l]) => h('option', { value: v, selected: u.gender === v }, l)));
  const fp = h('form', { class: 'acct-form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); const f = e.currentTarget; msgP.className = 'ferr'; msgP.textContent = '';
    if (bio.value.length > 300) { msgP.textContent = 'Bio maksimal 300 karakter.'; bio.focus(); return; }
    try {
      u = await send('PATCH', '/profile', { display_name: f.display_name.value, username: f.username.value, bio: f.bio.value, gender: f.gender.value, birthplace: f.birthplace.value, birthdate: f.birthdate.value });
      await refresh(); if (!alive()) return;
      syncHead(); msgP.className = 'ferr fok'; msgP.textContent = 'Profil disimpan.'; toast('Profil diperbarui');
    } catch (x) { msgP.textContent = x.message; if (x.field && f[x.field]) f[x.field].focus(); }
  } },
    field('Nama lengkap / tampilan', inp('display_name', u.display_name, { maxlength: 50, required: true })), field('Username', inp('username', u.username, { maxlength: 24, required: true, autocomplete: 'username' }), '3–24 karakter: huruf, angka, garis bawah.'),
    h('div', { class: 'full bio-wrap' }, field('Bio', bio, 'Maksimal 300 karakter. Tampil di profil publik.'), bioCount),
    field('Jenis kelamin', gender, 'Tidak ditampilkan di profil publik.'), field('Tempat lahir', inp('birthplace', u.birthplace, { maxlength: 60 }), 'Tidak ditampilkan di profil publik.'),
    field('Tanggal lahir', h('input', { type: 'date', name: 'birthdate', value: u.birthdate || '', max: new Date().toISOString().slice(0, 10) }), 'Tidak ditampilkan di profil publik.'),
    msgP, h('div', { class: 'full' }, h('button', { class: 'btn', type: 'submit' }, 'Simpan profil')));

  // ---- Email status + change (shown first on the Keamanan tab)
  const emailBody = h('div', {});
  const drawEmail = () => {
    clear(emailBody);
    // -- change form (always available; a saved address resets verification)
    const msgE = h('div', { class: 'ferr', role: 'alert' });
    const current = h('input', { type: 'email', name: 'email', value: u.email || '', required: true, autocomplete: 'email', maxlength: 320, 'aria-label': 'Alamat email' });
    const saveE = h('button', { class: 'btn', type: 'submit' }, 'Simpan email');
    const ef = h('form', { class: 'acct-form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); msgE.className = 'ferr'; msgE.textContent = ''; current.removeAttribute('aria-invalid');
      const v = current.value.trim();
      if (!v) { msgE.textContent = 'Isi alamat email.'; current.focus(); return; }
      if (v.toLowerCase() === String(u.email).toLowerCase()) { msgE.className = 'ferr fok'; msgE.textContent = 'Email tidak berubah.'; return; }
      saveE.disabled = true;
      try {
        u = await send('PATCH', '/profile', { email: v });
        await refresh(); if (!alive()) return;
        toast('Email diperbarui');
        drawEmail();
        // Verification was reset for the new address: offer the link right away.
        const resend = h('button', { class: 'btn sm', type: 'button' }, 'Kirim tautan verifikasi');
        resend.addEventListener('click', async () => {
          resend.disabled = true;
          try { const r = await send('POST', '/auth/verify/resend', {}); toast(r.message || 'Tautan verifikasi dikirim.'); }
          catch (x) { toast(x.message); resend.disabled = false; }
        });
        put(emailBody, h('div', { class: 'ferr fok', role: 'status' }, 'Email disimpan. Verifikasi alamat baru dengan mengirim tautan verifikasi.'),
          h('div', { class: 'row' }, resend));
      } catch (x) {
        msgE.textContent = x.message;
        if (x.field === 'email') { current.setAttribute('aria-invalid', 'true'); current.focus(); }
        saveE.disabled = false;
      }
    } },
      field('Alamat email', current, 'Ganti email akan membatalkan verifikasi dan tautan lama; alamat harus unik.'),
      msgE, h('div', { class: 'full' }, saveE));

    if (u.email_verified) {
      put(emailBody, h('p', { class: 'small' }, h('span', { class: 'badge ok' }, 'Terverifikasi'), ' ', u.email),
        h('p', { class: 'small muted' }, 'Alamat email Anda sudah terverifikasi.'), ef);
      return;
    }
    const btn = h('button', { class: 'btn sm', type: 'button' }, 'Kirim tautan verifikasi');
    const msg = h('div', { class: 'ferr', role: 'status' });
    let timer = null;
    const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
    const base = 'Kirim tautan verifikasi';
    const startCooldown = (wait) => {
      let n = Math.ceil(Number(wait) || 0);
      btn.disabled = true; btn.textContent = 'Coba lagi (' + n + 's)';
      stop();
      timer = setInterval(() => {
        if (!alive()) { stop(); return; }
        n -= 1;
        if (n <= 0) { stop(); btn.textContent = base; btn.disabled = false; } else btn.textContent = 'Coba lagi (' + n + 's)';
      }, 1000);
    };
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true; msg.className = 'ferr'; msg.textContent = '';
      try {
        const r = await send('POST', '/auth/verify/resend', {});
        msg.className = 'ferr fok'; msg.textContent = r.message || 'Tautan verifikasi telah dikirim.';
        btn.disabled = false;
      } catch (x) {
        if (x.status === 409) { u.email_verified = true; await refresh(); if (alive()) drawEmail(); toast('Email sudah terverifikasi'); return; }
        msg.className = 'ferr'; msg.textContent = x.message;
        // The limiter also answers 429 with only Retry-After; the cooldown endpoint sends retry_after.
        const wait = Number(x.data && x.data.retry_after) || Number(x.retryAfter) || 0;
        if (wait > 0) startCooldown(wait); else btn.disabled = false;
      }
    });
    put(emailBody, h('p', { class: 'small' }, h('span', { class: 'badge' }, 'Belum terverifikasi'), ' ', u.email),
      h('p', { class: 'small muted' }, 'Verifikasi membantu memastikan Anda dapat menerima email (termasuk tautan atur ulang kata sandi). Anda tetap dapat memakai semua fitur tanpa verifikasi.'),
      h('div', { class: 'row' }, btn), msg, ef);
  };
  drawEmail();

  // ---- Keamanan tab
  const msgW = h('div', { class: 'ferr', role: 'alert' });
  const pw = h('form', { class: 'acct-form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); const f = e.currentTarget; msgW.className = 'ferr'; msgW.textContent = '';
    const nw = f.np.value;
    if (nw.length < 8 || !/[A-Za-z]/.test(nw) || !/\d/.test(nw)) { msgW.textContent = 'Kata sandi baru minimal 8 karakter dan mengandung huruf dan angka.'; f.np.focus(); return; }
    try { await send('POST', '/auth/password', { current_password: f.cp.value, new_password: nw }); f.reset(); msgW.className = 'ferr fok'; msgW.textContent = 'Kata sandi diganti. Perangkat lain telah dikeluarkan.'; sess = await api('/auth/session'); drawSession(); }
    catch (x) { msgW.textContent = x.message; if (x.field && f[x.field === 'current_password' ? 'cp' : 'np']) (f[x.field === 'current_password' ? 'cp' : 'np']).focus(); }
  } },
    field('Kata sandi saat ini', h('input', { type: 'password', name: 'cp', required: true, autocomplete: 'current-password', maxlength: 128 })),
    field('Kata sandi baru', h('input', { type: 'password', name: 'np', required: true, autocomplete: 'new-password', minlength: 8, maxlength: 128 }), 'Minimal 8 karakter, huruf dan angka.'),
    msgW, h('div', { class: 'full' }, h('button', { class: 'btn', type: 'submit' }, 'Ganti kata sandi')));

  // ---- Sesi tab
  const sessBody = h('div', {});
  let timer = null;
  const drawSession = () => {
    clear(sessBody);
    const exp = sess && sess.expires_at ? Number(sess.expires_at) : null;
    const cd = h('span', { class: 'sess-countdown' }, fmtCountdown(exp ? exp - Date.now() : null));
    if (timer) { clearInterval(timer); timer = null; }
    if (exp) timer = setInterval(() => { if (!alive()) { clearInterval(timer); timer = null; return; } cd.textContent = fmtCountdown(exp - Date.now()); }, 1000);
    put(sessBody,
      h('dl', { class: 'sess-kv' },
        h('div', {}, h('dt', {}, 'Waktu masuk'), h('dd', {}, fmtSql(sess && sess.created_at))),
        h('div', {}, h('dt', {}, 'Perangkat / browser'), h('dd', {}, deviceLabel(sess && sess.user_agent))),
        h('div', {}, h('dt', {}, 'Kedaluwarsa'), h('dd', {}, fmtDate(exp))),
        h('div', {}, h('dt', {}, 'Sisa masa aktif'), h('dd', {}, cd)),
        h('div', {}, h('dt', {}, 'Sesi lain'), h('dd', {}, String(sess && sess.other_sessions || 0) + ' perangkat'))),
      h('div', { class: 'row' },
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => { await logout(); location.hash = '#/'; } }, 'Keluar'),
        h('button', { class: 'btn ghost danger', type: 'button', onclick: async () => {
          if (!confirm('Keluar dari semua perangkat? Anda akan diarahkan ke halaman masuk.')) return;
          try { await send('POST', '/auth/logout-all'); toast('Semua sesi telah diakhiri'); } finally { await refresh(); location.hash = '#/masuk'; }
        } }, 'Keluar dari semua perangkat')));
  };

  // ---- Teman tab
  const friendsBox = h('div', {});
  const requestsBox = h('div', {});
  const drawFriends = async () => {
    clear(friendsBox); put(friendsBox, skeleton(2));
    try {
      const r = await api('/friends/' + encodeURIComponent(u.username), { limit: 12 });
      clear(friendsBox);
      if (!r.items.length) { put(friendsBox, h('p', { class: 'small muted' }, 'Belum ada teman. Cari pengguna di halaman Komunitas untuk mulai berteman.')); }
      else r.items.forEach((x) => put(friendsBox, userCard(x, { onChange: drawFriends })));
    } catch (e) { clear(friendsBox); put(friendsBox, h('p', { class: 'ferr' }, e.message)); }
  };
  const drawRequests = async () => {
    clear(requestsBox); put(requestsBox, skeleton(1));
    try {
      const r = await api('/friends/requests', { type: 'incoming', limit: 20 });
      clear(requestsBox);
      if (!r.items.length) { put(requestsBox, h('p', { class: 'small muted' }, 'Tidak ada permintaan pertemanan masuk.')); return; }
      const wrap = h('div', {});
      r.items.forEach((x) => {
        const row = h('div', { class: 'friend-req row between' }, h('a', { class: 'row', href: profileHref(x), style: 'gap:.6rem;text-decoration:none;color:inherit' }, avatar(x, 'sm'), h('div', {}, h('div', { style: 'font-weight:600' }, x.display_name), h('div', { class: 'small muted' }, '@' + x.username))));
        const st = h('span', { class: 'friend-in' });
        const act = async (path, ok) => {
          try {
            await send('POST', '/friends/requests/' + encodeURIComponent(x.username) + '/' + path);
            toast(ok); row.remove(); setPending(Math.max(0, (u.friend_requests_incoming || 1) - 1)); drawFriends();
          } catch (e) { toast(e.message); }
        };
        put(st, h('button', { class: 'btn sm', type: 'button', onclick: () => act('accept', 'Pertemanan diterima') }, 'Terima'), h('button', { class: 'btn ghost sm', type: 'button', onclick: () => act('reject', 'Permintaan ditolak') }, 'Tolak'));
        put(row, st); put(wrap, row);
      });
      put(requestsBox, wrap);
    } catch (e) { clear(requestsBox); put(requestsBox, h('p', { class: 'ferr' }, e.message)); }
  };

  // ---- Riwayat laporan tab
  const reports = h('div', {}); let rp = 1;
  async function loadReports() {
    clear(reports); put(reports, skeleton(2));
    try { const r = await api('/reports/mine', { page: rp, limit: 5 }); if (!alive()) return; clear(reports);
      if (!r.items.length) { put(reports, h('p', { class: 'small muted' }, 'Anda belum pernah mengirim laporan.')); return; }
      r.items.forEach((x) => put(reports, h('div', { style: 'padding:.55rem 0;border-bottom:1px solid var(--border)' },
        h('div', { class: 'row between' }, h('span', { class: 'small' }, (x.target_type === 'post' ? 'Postingan' : 'Komentar') + ' · ' + x.category_name), h('span', { class: 'badge st-' + x.status }, { menunggu: 'Menunggu', diproses: 'Diproses', selesai: 'Selesai', ditolak: 'Ditolak' }[x.status])),
        h('div', { class: 'small muted' }, ago(x.created_at) + (x.target_exists && x.post_id ? ' · ' : ''), x.target_exists && x.post_id ? h('a', { href: postHref(x.post_id) }, 'lihat konten') : (x.target_exists ? '' : ' · konten sudah dihapus')),
        x.note ? h('div', { class: 'small' }, 'Catatan moderator: ' + x.note) : null)));
      put(reports, pager(r, (p) => { rp = p; loadReports(); }));
    } catch (x) { clear(reports); put(reports, h('p', { class: 'ferr' }, x.message)); }
  }

  // ---- layout + tabs
  // `location.hash` stays identical after a profile save, so it only re-renders if the username changed.
  const panels = {
    profil: h('div', { class: 'acct-body' },
      h('section', { class: 'acct-card' }, h('h2', {}, 'Informasi profil'), h('p', { class: 'sub' }, 'Nama, bio, dan detail pribadi. Detail seperti jenis kelamin dan tanggal lahir tidak tampil di profil publik.'), fp),
      h('section', { class: 'acct-card' }, h('h2', {}, 'Foto'), h('p', { class: 'sub' }, 'Gunakan tombol Ganti dan Hapus pada sampul atau foto profil di atas. JPEG/PNG/WebP/GIF, maks 8 MB; metadata lokasi dihapus otomatis.')),
    ),
    keamanan: h('div', { class: 'acct-body' },
      h('section', { class: 'acct-card' }, h('h2', {}, 'Email'), h('p', { class: 'sub' }, 'Alamat email akun dan status verifikasinya. Mengubah email membatalkan verifikasi dan tautan lama.'), emailBody),
      h('section', { class: 'acct-card' }, h('h2', {}, 'Ubah kata sandi'), h('p', { class: 'sub' }, 'Setelah diganti, semua perangkat lain otomatis dikeluarkan.'), pw)),
    sesi: h('div', { class: 'acct-body' }, h('section', { class: 'acct-card' }, h('h2', {}, 'Sesi aktif'), h('p', { class: 'sub' }, 'Detail sesi perangkat ini dan kontrol keluar.'), sessBody)),
    teman: h('div', { class: 'acct-body' },
      h('section', { class: 'acct-card' }, h('h2', {}, 'Permintaan pertemanan masuk'), h('p', { class: 'sub' }, 'Permintaan yang menunggu konfirmasi Anda.'), requestsBox),
      h('section', { class: 'acct-card' }, h('h2', {}, 'Teman'), h('p', { class: 'sub' }, 'Orang yang saling berteman dengan Anda.'), friendsBox)),
    laporan: h('div', { class: 'acct-body' }, h('section', { class: 'acct-card' }, h('h2', {}, 'Riwayat laporan saya'), h('p', { class: 'sub' }, 'Laporan yang pernah Anda kirim beserta statusnya.'), reports)),
  };
  const panelSlot = h('div', {});
  const showTab = (k) => {
    tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.k === k)));
    clear(panelSlot); put(panelSlot, panels[k]);
    if (k !== 'sesi' && timer) { clearInterval(timer); timer = null; }
    if (k === 'laporan' && !reports.childElementCount) loadReports();
    if (k === 'teman') { drawRequests(); drawFriends(); }
    if (k === 'sesi') drawSession();
  };
  const tabs = h('div', { class: 'acct-tabs', role: 'tablist' }, TABS.map(([k, l]) => tabButton(k, l, u.friend_requests_incoming || 0, () => showTab(k))));
  const setPending = (n) => {
    const b = tabs.querySelector('button[data-k="teman"]');
    const old = b.querySelector('.nb'); if (old) old.remove();
    if (n > 0) b.append(h('span', { class: 'nb', 'aria-label': n + ' permintaan masuk' }, String(n)));
    u.friend_requests_incoming = n;
  };

  drawHero(); syncHead();
  clear(box);
  put(box, h('div', { class: 'acct' },
    h('div', { class: 'page-h row between', style: 'padding-top:1rem' },
      h('div', {}, h('h1', { style: 'margin:0' }, 'Akun saya'), h('p', { class: 'small muted', style: 'margin:.2rem 0 0' }, u.email + (u.role === 'admin' ? ' · admin' : ''))),
      h('a', { class: 'btn ghost sm', href: profileHref(u.username) }, 'Lihat profil publik')),
    h('div', { class: 'acct-hero' }, coverEl, h('div', { class: 'acct-hero-b' }, avWrap,
      h('div', { class: 'acct-id' }, headName, headSub))),
    tabs, panelSlot));
  showTab('profil');
}
