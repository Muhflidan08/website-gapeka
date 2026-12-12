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
        jump('p-bagikan', 'Bagikan & pintasan'),
        jump('p-riwayat', 'Baru dilihat & kerapatan'),
        jump('p-banding', 'Bandingkan KA'),
        jump('p-rencana-kal', 'Ringkasan & kalender'),
        jump('p-favorit-rute', 'Keberangkatan berikutnya'),
        jump('p-lapangan', 'Laporan lapangan'),
        jump('p-diskusi', 'Diskusi per-KA'),
        jump('p-komentar-suka', 'Menyukai komentar'),
        jump('p-offline', 'Simpan rute offline'),
        jump('p-png', 'Ekspor gambar PNG'),
        jump('p-aksesibilitas', 'Aksesibilitas'),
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

        h('h2', { id: 'p-bagikan' }, 'Bagikan & pintasan keyboard'),
        h('p', {}, 'Tombol ', h('b', {}, '🔗 Bagikan'), ' pada halaman jadwal, detail KA, detail stasiun, rencana perjalanan, dan halaman Bandingkan KA membuka panel berisi pilihan tujuan: ', h('b', {}, 'Kirim ke pesan langsung'), ', ', h('b', {}, 'Salin tautan'), ', dan (bila didukung perangkat) ', h('b', {}, 'Menu berbagi perangkat'), ' untuk WhatsApp, email, dan aplikasi lain. Tautan yang dibagikan selalu memuat filter dan tanggal yang sedang aktif.'),
        h('p', {}, 'Bagian ', h('b', {}, 'Kirim ke pesan langsung'), ' membuka pemilih teman: ketik untuk mencari nama atau @username, pilih satu penerima, periksa pratinjau pesan, lalu tekan ', h('b', {}, 'Kirim'), '. Pesan langsung terkirim dan jendela percakapan dengan penerima otomatis dibuka. Hanya teman yang dapat dikirimi pesan; bila belum masuk, tombol mengarahkan Anda ke halaman masuk. Untuk perjalanan tertentu, tombol ', h('b', {}, '✉ Pesan'), ' pada kartu Rencana mengirim ringkasan perjalanan (rute, jam, daftar KA per leg, catatan transit) beserta tautan pencariannya.'),
        h('p', {}, 'Untuk pengguna keyboard, tekan ', h('kbd', {}, '/'), ' atau ', h('kbd', {}, 'Ctrl/⌘ + K'), ' untuk langsung ke kolom pencarian, ', h('kbd', {}, '?'), ' untuk membuka daftar pintasan, atau ', h('kbd', {}, 'g'), ' lalu huruf tujuan (mis. ', h('kbd', {}, 'g j'), ' untuk Jadwal). Daftar lengkapnya juga ada di tautan “Pintasan keyboard” pada footer.'),
        h('p', { class: 'small muted' }, 'Pintasan panel berbagi tetap berjalan: tekan ', h('kbd', {}, 'Esc'), ' atau klik di luar panel untuk menutup. Selama panel terbuka, fokus keyboard terkurung di dalamnya.'),

        h('h2', { id: 'p-riwayat' }, 'Baru dilihat & kerapatan'),
        h('p', {}, 'Halaman KA dan stasiun yang Anda buka terakhir tampil di bagian ', h('b', {}, 'Baru dilihat'), ' pada Beranda. Daftar ini disimpan di perangkat, bisa dihapus per item atau seluruhnya dari halaman Pengaturan situs.'),
        h('p', {}, 'Di ', h('a', { href: '#/pengaturan' }, 'Pengaturan situs'), ' Anda dapat mengubah ', h('b', {}, 'Kerapatan'), ' menjadi ', h('b', {}, 'Padat'), ' agar baris daftar, kartu, dan tabel lebih rapat — berguna untuk membandingkan banyak jadwal sekaligus.'),

        h('h2', { id: 'p-banding' }, 'Bandingkan KA'),
        h('p', {}, 'Di halaman jadwal dan detail KA ada tombol ', h('b', {}, '⇄') , ' di samping ikon hati. Tekan untuk menandai KA (maksimal 4). Bilah di bawah layar menampilkan KA yang sudah dipilih; tekan ', h('b', {}, 'Bandingkan'), ' untuk membuka halaman perbandingan.'),
        h('p', {}, 'Halaman ', h('a', { href: '#/bandingkan' }, 'Bandingkan KA'), ' menampilkan kartu ringkasan berdampingan (jam berangkat/tiba, durasi, jarak, jumlah stasiun berhenti, penyelenggara) dan tabel gabungan stasiun yang dilewati. Baris yang dilewati lebih dari satu KA disorot, dan “lintas” berarti KA hanya melintas tanpa berhenti. Tautan halaman bisa dibagikan lewat tombol ', h('b', {}, '🔗 Bagikan perbandingan'), '.'),

        h('h2', { id: 'p-rencana-kal' }, 'Ringkasan transit & kalender'),
        h('p', {}, 'Setiap perjalanan di halaman ', h('a', { href: '#/rencana' }, 'Rencana'), ' menampilkan jam tiba KA pertama, jam berangkat KA kedua, lama tunggu, dan sisa kelonggaran di atas waktu pindah minimum 15 menit. Tombol ', h('b', {}, '⧉ Salin ringkasan'), ' menyalin seluruh perjalanan sebagai teks agar bisa ditempel di pesan atau catatan.'),
        h('p', {}, 'Tombol ', h('b', {}, '📅'), ' di kartu perjalanan mengunduh perjalanan itu sebagai file kalender (.ics); tombol ', h('b', {}, '📅 Kalender .ics'), ' di bilah alat mengunduh semua perjalanan yang tampil sekaligus. Isi ', h('b', {}, 'Tanggal (untuk kalender)'), ' untuk memilih hari perjalanan — tanggal ini hanya memengaruhi file kalender, bukan hasil pencarian, karena jadwal GAPEKA adalah pola harian. Periksa kembali hari operasi dan zona waktu sebelum bergantung pada pengingat kalender.'),

        h('h2', { id: 'p-favorit-rute' }, 'Keberangkatan berikutnya'),
        h('p', {}, 'Rute yang Anda simpan di halaman ', h('a', { href: '#/rencana' }, 'Rencana'), ' tampil di Beranda dan di ', h('a', { href: '#/favorit' }, 'Favorit'), ' sebagai papan keberangkatan: tiga KA langsung terdekat, jam berangkat, dan hitung mundur. Papan menghitung ulang tiap menit menurut jam WIB dan menandai ', h('b', {}, 'besok'), ' untuk jadwal hari ini yang sudah lewat.'),
        h('p', {}, 'Hitung mundur ini dihitung dari ', h('b', {}, 'pola jadwal'), ' GAPEKA, bukan pelacakan posisi KA secara langsung, jadi anggap sebagai perkiraan. Bila tidak ada KA langsung, kartu menawarkan ', h('b', {}, 'Cari dengan transit'), '. Hapus rute lewat tombol ✕ pada kartu; daftar rute disimpan di perangkat ini saja, sehingga tetap terlihat walau Anda belum masuk.'),

        h('h2', { id: 'p-lapangan' }, 'Laporan lapangan'),
        h('p', {}, 'Di bawah jadwal pada halaman detail KA dan detail stasiun terdapat kartu ', h('b', {}, 'Laporan lapangan'), '. Pilih kondisi yang Anda alami hari ini — untuk KA: tepat waktu atau terlambat (< 15 menit / > 15 menit), ramai atau lega, AC tidak dingin; untuk stasiun: ramai, normal, lengang, antrean loket panjang, bersih, atau kotor. Angka di samping tiap pilihan adalah jumlah pembaca yang memilih kondisi itu hari ini (WIB).'),
        h('p', {}, 'Setiap pembaca hanya dihitung sekali per pertanyaan per hari, jadi memilih ulang akan menggantikan jawaban sebelumnya, bukan menambah hitungan. Klik pilihan yang sedang aktif untuk membatalkan laporan Anda. Anda juga dapat menambahkan ', h('b', {}, 'catatan singkat'), ' (maksimal 140 karakter) pada jawaban yang dipilih. Untuk KA, kartu menampilkan ringkasan keterlambatan berupa bar proporsi: “umumnya tepat waktu”, “campuran”, atau “sering terlambat lebih dari 15 menit”.'),
        h('p', {}, 'Laporan memerlukan akun. Angka ini murni dari laporan pembaca, bukan pelacakan posisi KA, dan hanya berlaku untuk hari berjalan — laporan kemarin tidak ditampilkan. Ringkasan “yang paling banyak dilaporkan hari ini” juga muncul di bilah samping halaman ', h('a', { href: '#/komunitas' }, 'Komunitas'), '.'),

        h('h2', { id: 'p-diskusi' }, 'Diskusi per-KA'),
        h('p', {}, 'Setiap halaman detail KA punya kartu ', h('b', {}, 'Diskusi KA'), ' di bawah laporan lapangan. Isinya adalah postingan komunitas yang ditandai dengan KA tersebut, sehingga Anda bisa bertanya jadwal, membagikan pengalaman, atau membahas rangkaian KA tertentu. Kategori default adalah ', h('i', {}, 'Diskusi'), ' dan KA terisi otomatis; ketik teks (dan tambahkan foto bila perlu) lalu kirim.'),
        h('p', {}, 'Postingan KA tetap muncul di feed ', h('a', { href: '#/komunitas' }, 'Komunitas'), ' dengan badge ', h('b', {}, '🚆 KA <nomor>'), '. Tombol ', h('b', {}, 'Lihat semua diskusi KA ini'), ' membuka feed Komunitas yang sudah tersaring untuk KA tersebut; lepaskan chip filter KA di atas feed untuk kembali ke semua postingan. Balasan, like, simpan, laporkan, dan hapus memakai mekanisme komunitas yang sama. Berdiskusi memerlukan akun.'),

        h('h2', { id: 'p-komentar-suka' }, 'Menyukai komentar'),
        h('p', {}, 'Di halaman sebuah postingan, setiap komentar punya tombol ', h('b', {}, '♡'), ' dengan jumlah penyuka. Klik untuk menyukai (berubah menjadi ', h('b', {}, '♥'), '), klik lagi untuk membatalkan. Setiap pembaca dihitung sekali per komentar, dan penulis komentar menerima notifikasi bahwa komentarnya disukai. Menyukai komentar memerlukan akun.'),

        h('h2', { id: 'p-offline' }, 'Simpan rute offline'),
        h('p', {}, 'Bila Anda sering membuka rute yang sama, siapkan sekali saat masih terhubung. Cari perjalanan di halaman ', h('a', { href: '#/rencana' }, 'Rencana'), ' lalu tekan ', h('b', {}, '📥 Simpan offline'), '. Situs mengunduh jawaban pencarian beserta detail setiap KA dan stasiun (termasuk stasiun transit) yang muncul di rute itu, sehingga halaman tetap bisa dibuka tanpa koneksi. Tombol yang sama berubah menjadi ', h('b', {}, '📥 Tersimpan offline'), ' dan menekannya lagi menghapus paket rute tersebut.'),
        h('p', {}, 'Daftar rute tersimpan ada di ', h('a', { href: '#/pengaturan' }, 'Pengaturan situs'), ' bagian ', h('b', {}, 'Offline & data tersimpan'), ' — dari sana Anda bisa membuka kembali rute atau menghapusnya, satu per satu atau semuanya. Saat koneksi putus, bilah kecil muncul di bawah layar berisi jumlah rute yang siap; tekan ', h('b', {}, 'Kelola'), ' untuk membuka pengaturan. Halaman yang pernah Anda buka juga tetap tersedia. Batch ini menyimpan pola jadwal, bukan posisi KA langsung, jadi periksa kembali informasi terkini begitu kembali online.'),

        h('h2', { id: 'p-png' }, 'Ekspor gambar PNG'),
        h('p', {}, 'Jadwal bisa diunduh sebagai gambar untuk dibagikan di pesan singkat atau media sosial. Di ', h('a', { href: '#/jadwal' }, 'jadwal'), ' buka sebuah KA lalu tekan ', h('b', {}, '🖼 PNG'), ' di bilah alat detail: gambar berisi nomor/nama KA, relasi, ringkasan (kategori, kelas, jarak, jumlah stasiun), dan tabel jam–stasiun–keterangan. Di ', h('a', { href: '#/rencana' }, 'Rencana'), ' setiap kartu perjalanan punya tombol ', h('b', {}, '🖼 PNG'), ' yang mengunduh perjalanan itu saja — daftar KA per leg, transit, waktu tunggu, dan durasi total.'),
        h('p', { class: 'small muted' }, 'Gambar dibuat di perangkat Anda, tanpa mengunggah apa pun ke server. Warna mengikuti tema terang/gelap yang aktif. Bila perjalanan sangat panjang, sebagian baris diringkas menjadi satu keterangan agar gambar tetap ringkas; untuk daftar lengkap gunakan ekspor CSV atau cetak. Setiap gambar menyertakan catatan bahwa situs ini bukan layanan resmi PT KAI/Kemenhub.'),

        h('h2', { id: 'p-aksesibilitas' }, 'Aksesibilitas'),
        h('p', {}, 'Situs bisa digunakan tanpa tetikus maupun layar. Tekan ', h('b', {}, 'Tab'), ' untuk berjalan dari tautan “Lewati ke konten utama” ke menu, isi halaman, dan seterusnya; setelah berpindah halaman fokus otomatis pindah ke judul halaman, jadi Anda tidak perlu menekan Tab berkali-kali dari awal. Pintasan ', h('b', {}, '/'), ' atau ', h('b', {}, 'Ctrl+K'), ' langsung membuka pencarian, dan ', h('b', {}, '?'), ' menampilkan daftar pintasan lengkap.'),
        h('ul', {},
          h('li', {}, 'Pembaca layar mengumumkan judul halaman dan jumlah hasil setiap kali filter berubah atau halaman bergeser.'),
          h('li', {}, 'Waktu lintas tengah malam dibacakan “hari berikutnya”, bukan “+1”.'),
          h('li', {}, 'Cincin fokus berwarna tegas muncul saat menavigasi dengan keyboard (tidak muncul saat mengetuk dengan jari).'),
          h('li', {}, 'Kontras teks, tombol, dan lencana memenuhi WCAG AA pada tema terang maupun gelap, termasuk saat Windows memakai mode kontras tinggi.'),
          h('li', {}, 'Di ponsel, tombol kecil dan menu naik ke tinggi sentuh yang nyaman (44px).')),
        h('p', { class: 'small muted' }, 'Bila sistem meminta “kurangi gerak”, animasi dan transisi otomatis berhenti. Ringkasan ini juga ada di ', h('a', { href: '#/pengaturan' }, 'Pengaturan situs'), ' bagian Aksesibilitas.'),

        h('h2', { id: 'p-favorit' }, 'Favorit & akun'),
        h('p', {}, 'Ikon hati (♡) pada daftar jadwal, detail KA, dan daftar stasiun menyimpan item ke favorit. Fitur ini memerlukan akun: masuk atau daftar melalui halaman akun. Halaman Favorit merangkum semua KA dan stasiun yang Anda simpan.'),

        h('h2', { id: 'p-tema' }, 'Tema tampilan'),
        h('p', {}, 'Situs menggunakan mode terang secara default. Tombol ☾/☀ pada navbar mengubah tema terang/gelap; pilihan disimpan di perangkat Anda. Tampilan juga menyesuaikan ukuran layar, termasuk menu navigasi seluler dan tabel yang dapat digulir horizontal.'),

        h('h2', {}, 'Butuh bantuan lain?'),
        h('p', {}, 'Baca halaman ', h('a', { href: '#/tentang' }, 'Tentang'), ' untuk penjelasan sumber dan keterbatasan data, atau kunjungi ', h('a', { href: '#/komunitas' }, 'Komunitas'), ' untuk bertanya kepada pengguna lain.')),
    )));
}
