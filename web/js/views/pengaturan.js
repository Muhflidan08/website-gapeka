import { h, put, clear, setTitle, toast, history_ } from '../ui.js';
import { get, set, apply, resetAll, clearHistory, clearDismissed } from '../prefs.js';
import { recents, clearRecents } from '../recent.js';
import { packs, removePack, clearPacks, OFFLINE_EVENT } from '../offline.js';
import { shortcutsHelp } from '../shortcuts.js';

// Pilihan yang tersedia di halaman ini. Urutan dan label sengaja dibuat sama dengan nilai yang
// disimpan di prefs.js, jadi tidak ada pemetaan tambahan di antara keduanya.
const THEMES = [['light', 'Terang'], ['dark', 'Gelap'], ['system', 'Ikuti sistem']];
const TEXT = [['normal', 'Normal'], ['large', 'Besar']];
const MOTION = [['system', 'Ikuti sistem'], ['reduce', 'Kurangi animasi']];
const VIEWS = [['list', 'List'], ['card', 'Card'], ['table', 'Table']];
const PER_PAGE = [[10, '10'], [25, '25'], [50, '50']];
const DENSITY = [['comfortable', 'Lega'], ['compact', 'Padat']];

// Satu baris pengaturan: judul + keterangan di kiri, kontrol segmen di kanan.
function row(title, desc, control) {
  return h('div', { class: 'set-row' },
    h('div', { class: 'set-lbl' }, h('b', {}, title), h('span', {}, desc)),
    control);
}

// Kontrol segmen dengan status aria-pressed yang selalu sinkron dengan nilai tersimpan.
function seg(key, label, opts, after) {
  const box = h('div', { class: 'seg set-seg', role: 'group', 'aria-label': label },
    opts.map(([v, t]) => h('button', {
      type: 'button', 'data-v': String(v), 'aria-pressed': String(get(key) === v),
      onclick: () => {
        if (!set(key, v)) return;
        apply();
        syncSeg(box, key);
        if (after) after();
      },
    }, t)));
  syncSeg(box, key);
  return box;
}
function syncSeg(box, key) {
  box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(get(key)))));
}

// The settings page may be visited many times; keep a single document listener that targets the
// most recently drawn page so listeners do not pile up across route changes.
let active = null;
document.addEventListener('prefschange', () => {
  if (!active || !active.themeNote.isConnected) return;
  Object.keys(active.boxes).forEach((k) => syncSeg(active.boxes[k], k));
  active.syncThemeNote();
});

export default function pengaturan(main) {
  setTitle('Pengaturan situs');

  const themeNote = h('p', { class: 'small muted set-foot' }, '');
  function syncThemeNote() {
    themeNote.textContent = get('theme') === 'system'
      ? 'Tema mengikuti pengaturan terang/gelap perangkat Anda.'
      : 'Tema diterapkan di perangkat ini dan tidak memengaruhi akun.';
  }

  const boxes = {
    theme: seg('theme', 'Tema', THEMES, syncThemeNote),
    text: seg('text', 'Ukuran teks', TEXT),
    motion: seg('motion', 'Animasi', MOTION),
    density: seg('density', 'Kerapatan', DENSITY),
    view: seg('view', 'Tampilan daftar', VIEWS),
    perPage: seg('perPage', 'Baris per halaman', PER_PAGE),
  };

  // ---- Tampilan
  syncThemeNote();
  // Remember this page so a change made elsewhere (e.g. the navbar's quick theme button) keeps
  // these segments in step. The module-level listener only acts while the page is still mounted.
  active = { boxes, themeNote, syncThemeNote };

  const appearance = h('section', { class: 'acct-card' },
    h('h2', {}, 'Tampilan'),
    h('p', { class: 'sub' }, 'Sesuaikan tema, ukuran teks, dan animasi antarmuka. Pilihan disimpan di perangkat ini.'),
    row('Tema', 'Terang, gelap, atau mengikuti sistem.', boxes.theme),
    row('Ukuran teks', 'Membesarkan teks dan jarak antar-baris untuk kenyamanan membaca.', boxes.text),
    row('Kerapatan', 'Padat merapatkan baris daftar agar lebih banyak jadwal terlihat sekaligus.', boxes.density),
    row('Animasi', 'Matikan transisi dan animasi halus bila terasa mengganggu. Gerak juga otomatis berhenti bila perangkat meminta "kurangi gerak".', boxes.motion),
    themeNote);

  // ---- Aksesibilitas (Sesi 13)
  // Everything here is a plain statement of what the site already does for keyboard, screen-reader
  // and low-vision users, plus the two knobs that matter most (text size, reduced motion). It is a
  // reference, not a new set of switches, so it never promises more than the app delivers.
  const a11y = h('section', { class: 'acct-card' },
    h('h2', {}, 'Aksesibilitas'),
    h('p', { class: 'sub' }, 'Ringkasan dukungan keyboard, pembaca layar, dan kontras warna. Tidak ada pengaturan tambahan yang perlu diaktifkan.'),
    row('Pintasan keyboard', 'Tekan ? untuk melihat semua pintasan, / atau Ctrl+K untuk langsung ke pencarian.', h('button', { class: 'btn ghost sm', type: 'button', id: 'set-shortcuts' }, 'Lihat pintasan')),
    row('Pembaca layar', 'Setiap halaman mengumumkan judulnya saat dibuka, jumlah hasil ikut diumumkan saat filter berubah, dan jam lintas hari dibacakan "hari berikutnya".', h('span', { class: 'badge ok' }, 'Aktif')),
    row('Kontras warna', 'Teks, tombol, dan lencana memenuhi kontras WCAG AA pada tema terang maupun gelap.', h('span', { class: 'badge ok' }, 'AA')),
    row('Gerak', 'Animasi dan transisi otomatis berhenti bila sistem meminta "kurangi gerak", atau pilih Kurangi animasi di atas.', h('span', { class: 'small muted' }, 'Mengikuti preferensi')));

  // ---- Jadwal
  const schedule = h('section', { class: 'acct-card' },
    h('h2', {}, 'Jadwal'),
    h('p', { class: 'sub' }, 'Atur cara daftar jadwal ditampilkan. Pilihan ini dipakai di halaman Jadwal dan paginasi stasiun di ponsel.'),
    row('Tampilan daftar', 'Bentuk hasil pencarian jadwal saat halaman dibuka.', boxes.view),
    row('Baris per halaman', 'Jumlah hasil per halaman pada daftar jadwal dan stasiun.', boxes.perPage));

  // ---- Data & privasi
  const historyInfo = h('span', {}, '');
  const syncHistory = () => { historyInfo.textContent = String(history_.get().length) + ' pencarian tersimpan'; };
  syncHistory();
  const recentInfo = h('span', {}, '');
  const syncRecent = () => { recentInfo.textContent = String(recents().length) + ' item tersimpan'; };
  syncRecent();
  const clearSearch = h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { clearHistory(); syncHistory(); toast('Riwayat pencarian dihapus.'); } }, 'Hapus riwayat pencarian');
  const clearRecent = h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { clearRecents(); syncRecent(); toast('Daftar baru dilihat dihapus.'); } }, 'Hapus daftar baru dilihat');
  const clearNotices = h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { clearDismissed(); toast('Pemberitahuan yang pernah Anda tutup akan muncul lagi.'); } }, 'Munculkan lagi pemberitahuan');
  const reset = h('button', {
    class: 'btn ghost sm danger', type: 'button',
    onclick: () => {
      if (!confirm('Kembalikan tema, ukuran teks, kerapatan, animasi, tampilan jadwal, riwayat pencarian, dan daftar baru dilihat ke awal?')) return;
      resetAll();
      Object.keys(boxes).forEach((k) => syncSeg(boxes[k], k));
      syncThemeNote();
      syncHistory();
      syncRecent();
      toast('Pengaturan dikembalikan ke awal.');
    },
  }, 'Reset semua pengaturan');

  const privacy = h('section', { class: 'acct-card' },
    h('h2', {}, 'Data & privasi'),
    h('p', { class: 'sub' }, 'Preferensi, riwayat pencarian, dan daftar baru dilihat hanya tersimpan di perangkat ini. Menghapusnya tidak menyentuh data akun di server.'),
    row('Riwayat pencarian', 'Daftar kata kunci terakhir yang Anda cari di kotak pencarian.', h('span', { class: 'small muted' }, historyInfo)),
    row('Baru dilihat', 'KA dan stasiun yang terakhir Anda buka, tampil di Beranda.', h('span', { class: 'small muted' }, recentInfo)),
    h('div', { class: 'set-danger' }, clearSearch, clearRecent, clearNotices, reset),
    h('p', { class: 'small muted set-foot' }, 'Default: tema terang, teks normal, animasi mengikuti sistem, kerapatan lega, tampilan List, 25 baris per halaman. Daftar stasiun di ponsel tetap 10 baris sampai Anda memilih jumlah lain.'));

  // ---- Offline (Sesi 11)
  const offList = h('div', { class: 'off-list' });
  const offInfo = h('span', { class: 'small muted' });
  const drawOff = () => {
    const list = packs();
    offInfo.textContent = list.length ? list.length + ' rute siap offline' : 'Belum ada rute tersimpan';
    clear(offList);
    if (!list.length) {
      put(offList, h('p', { class: 'small muted', style: 'margin:0' }, 'Buka Rencana, cari perjalanan, lalu tekan 📥 Simpan offline. Halaman dan jadwal KA/stasiun di rute itu akan tetap terbuka tanpa koneksi.'));
      return;
    }
    list.forEach((p) => {
      // Reconstruct the same search the reader saved, so the offline copy is the one that is shown.
      const q = { from: p.from, to: p.to, ...(p.query || {}) };
      const href = '#/rencana?' + Object.entries(q)
        .filter(([, v]) => v != null && v !== '')
        .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
      put(offList, h('div', { class: 'off-item' },
        h('div', { class: 'off-main' }, h('b', {}, p.label || (p.from + ' → ' + p.to)), h('div', { class: 'small muted' }, p.urls.length + ' berkas · disimpan ' + new Date(p.savedAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }))),
        h('div', { class: 'row', style: 'gap:.3rem' },
          h('a', { class: 'btn ghost sm', href }, 'Buka'),
          h('button', { class: 'btn ghost sm danger', type: 'button', onclick: () => { removePack(p.id); toast('Paket offline dihapus.'); drawOff(); } }, 'Hapus'))));
    });
  };
  drawOff();
  const offClear = h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { if (!packs().length) return; clearPacks(); toast('Semua paket offline dihapus.'); drawOff(); } }, 'Hapus semua paket offline');
  // Another tab may change the saved routes; keep this list in step while the page is mounted.
  const onOff = () => { if (!offList.isConnected) { document.removeEventListener(OFFLINE_EVENT, onOff); return; } drawOff(); };
  document.addEventListener(OFFLINE_EVENT, onOff);
  const offline = h('section', { class: 'acct-card' },
    h('h2', {}, 'Offline & data tersimpan'),
    h('p', { class: 'sub' }, 'Simpan rencana perjalanan untuk dibuka tanpa koneksi. Halaman yang pernah dibuka juga tetap tersedia; bilah offline muncul di bawah layar saat koneksi putus.'),
    row('Rute offline', 'Paket jadwal yang Anda simpan dari halaman Rencana.', h('span', { class: 'small muted' }, offInfo)),
    offList,
    h('div', { class: 'set-danger' }, offClear),
    h('p', { class: 'small muted set-foot' }, 'Cache offline dikelola service worker. Menghapus paket di sini tidak menghapus halaman yang sudah pernah dibuka; gunakan pengaturan browser untuk membersihkan cache situs sepenuhnya.'));

  main.append(h('div', { class: 'wrap min-h set-page' },
    h('div', { class: 'page-h' },
      h('h1', {}, 'Pengaturan situs'),
      h('p', { class: 'small muted' }, 'Preferensi tampilan dan kenyamanan untuk perangkat ini. Tidak perlu akun, dan tidak ada data yang dikirim ke server.')),
    h('div', { class: 'set-grid' }, appearance, a11y, schedule, offline, privacy)));
  // The shortcut dialog is shared with the footer and the "?" key; open the same one here.
  const sc = main.querySelector('#set-shortcuts');
  if (sc) sc.addEventListener('click', () => shortcutsHelp());
}
