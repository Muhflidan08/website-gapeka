import { h, setTitle } from '../ui.js';

export default function panduan(main) {
  setTitle('Panduan Penggunaan');
  // In-page anchors: the app is a hash-router, so a bare '#id' href would navigate instead of scrolling.
  const jump = (id, label) => h('a', { href: '#' + id, onclick: (e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, label);
  const step = (t, s) => h('li', {}, h('b', {}, t), h('span', {}, s));
  main.append(
    h('section', { class: 'page-hero' }, h('div', { class: 'wrap' },
      h('span', { class: 'eyebrow' }, 'Panduan'),
      h('h1', {}, 'Panduan penggunaan'),
      h('p', {}, 'Pelajari cara mencari jadwal, membaca detail perjalanan, dan menemukan stasiun dengan cepat.'))),

    h('section', { class: 'section' }, h('div', { class: 'wrap doc-layout' },
      h('nav', { class: 'card toc', 'aria-label': 'Isi halaman' },
        h('b', {}, 'Isi halaman'),
        jump('p-cari', 'Mencari jadwal'),
        jump('p-filter', 'Filter & tampilan'),
        jump('p-ka', 'Detail kereta'),
        jump('p-stasiun', 'Detail stasiun'),
        jump('p-favorit', 'Favorit & akun'),
        jump('p-tema', 'Tema tampilan')),
      h('div', { class: 'prose' },
        h('h2', { id: 'p-cari' }, 'Mencari jadwal'),
        h('ol', { class: 'steps' },
          step('Ketik kata kunci', 'Gunakan kolom pencarian di beranda atau bilah pencarian cepat pada navbar. Anda bisa mengetik nama KA (mis. Argo Lawu), nomor KA (mis. 14), atau kode/nama stasiun (mis. GMR).'),
          step('Tekan Cari Jadwal', 'Pencarian membuka halaman jadwal dan mengisi filter kata kunci secara otomatis. Riwayat pencarian terakhir tampil di beranda untuk akses cepat.'),
          step('Pilih perjalanan', 'Klik salah satu hasil untuk membuka halaman detail KA dengan tabel dan visualisasi rute.')),

        h('h2', { id: 'p-filter' }, 'Filter & tampilan hasil'),
        h('p', {}, 'Halaman jadwal menyediakan filter kategori, kelas layanan, wilayah (DAOP/DIVRE), stasiun asal, stasiun tujuan, stasiun yang dilewati, jenis operasi (reguler/fakultatif), serta pengurutan. Filter disimpan pada URL sehingga tautan dapat dibagikan.'),
        h('ul', {},
          h('li', {}, h('strong', {}, 'List'), ' menampilkan ringkasan per perjalanan.'),
          h('li', {}, h('strong', {}, 'Card'), ' menampilkan grid kartu yang lebih besar.'),
          h('li', {}, h('strong', {}, 'Table'), ' menampilkan tabel padat untuk membandingkan banyak perjalanan sekaligus.')),
        h('p', { class: 'small muted' }, 'Hasil dibagi per halaman; gunakan tombol paginasi di bagian bawah daftar.'),

        h('h2', { id: 'p-ka' }, 'Detail kereta'),
        h('p', {}, 'Halaman detail KA memuat nomor dan nama KA, relasi, kategori, kelas, penyelenggara, jam berangkat/tiba, jarak, jumlah stasiun berhenti, dan wilayah yang dilalui. Di bawahnya tersedia dua tab:'),
        h('ul', {},
          h('li', {}, h('strong', {}, 'Tabel jadwal'), ' — datang, berangkat, dan keterangan (lama berhenti, status lintas) per stasiun.'),
          h('li', {}, h('strong', {}, 'Visualisasi rute'), ' — urutan stasiun sebagai jalur grafik yang mudah dipindai.')),

        h('h2', { id: 'p-stasiun' }, 'Detail stasiun'),
        h('p', {}, 'Halaman detail stasiun menampilkan kode, wilayah, kabupaten/kota, provinsi, koordinat (jika tersedia), dan total perjalanan. Daftar KA dikelompokkan berdasarkan kategori dan dipisahkan antara yang berhenti dan yang hanya melintas. Gunakan kolom filter untuk mencari KA tertentu, atau centang opsi KA dinas untuk menyertakannya.'),

        h('h2', { id: 'p-favorit' }, 'Favorit & akun'),
        h('p', {}, 'Ikon hati (♡) pada daftar jadwal, detail KA, dan daftar stasiun menyimpan item ke favorit. Fitur ini memerlukan akun: masuk atau daftar melalui halaman akun. Halaman Favorit merangkum semua KA dan stasiun yang Anda simpan.'),

        h('h2', { id: 'p-tema' }, 'Tema tampilan'),
        h('p', {}, 'Situs menggunakan mode terang secara default. Tombol ☾/☀ pada navbar mengubah tema terang/gelap; pilihan disimpan di perangkat Anda. Tampilan juga menyesuaikan ukuran layar, termasuk menu navigasi seluler dan tabel yang dapat digulir horizontal.'),

        h('h2', {}, 'Butuh bantuan lain?'),
        h('p', {}, 'Baca halaman ', h('a', { href: '#/tentang' }, 'Tentang'), ' untuk penjelasan sumber dan keterbatasan data, atau kunjungi ', h('a', { href: '#/komunitas' }, 'Komunitas'), ' untuk bertanya kepada pengguna lain.')),
    )));
}
