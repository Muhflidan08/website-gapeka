# GAPEKA 2026 Railway Information System

```
gapeka/
  data/        JSON hasil ekstraksi (trains, stations, schedules, routes, ...), _report.json
  tools/       parser dokumen sumber -> JSON (parse_*.py, build.py, crosscheck.py)
  server/      backend Node.js + Express + SQLite (better-sqlite3)
    src/db/schema.sql, import.js     skema dan importer
    src/routes/                      trains, stations, journeys, dataset, meta
    test/smoke.js                    uji API
  web/         frontend vanilla HTML/CSS/JS (SPA hash-router), dilayani oleh server yang sama
  DATA_GAPS.md catatan data yang belum lengkap
```

## Menjalankan

Prasyarat:
- **Node.js LTS** (disarankan Node 20 atau 22). Proyek memakai `better-sqlite3` (modul native); bila prebuilt binary tidak tersedia untuk kombinasi Node/OS Anda, instalasi butuh toolchain build.
- **Windows (jika build native diperlukan):** Python 3 + Visual Studio Build Tools dengan workload **Desktop development with C++** (VC++ toolset). Ini diperlukan saat `npm install` gagal membangun `better-sqlite3`.
- **Linux/macOS (jika build native diperlukan):** Python 3, `make`, dan compiler C/C++ (`gcc`/`g++` atau Xcode Command Line Tools).

```
cd server
npm install
npm run import     # membangun server/data/gapeka.db dari ../data/*.json
npm run import:crossings  # memuat data-persilangan/*.jsonl ke tabel crossing_events (aditif, aman diulang)
npm test           # menjalankan seluruh pengujian Node (smoke, auth, env, email, avatar, community, data, coords, coords-admin, admin-versions, routes, search-dataset, resolve, journeys, departures, pagination, watchlist, migrate, versioning-migration, fieldreports, discussions, comment-likes, offline, png, a11y, crossings)
node test/email-broadcast.js       # kirim email test greeting ke semua pengguna (dry-run dengan --dry-run)
node test/email-broadcast.js --verify # kirim email verify template ke semua pengguna
node test/email-broadcast.js --reset  # kirim email reset password template ke semua pengguna
npm start          # http://localhost:3000  (API di /api, situs di /)
```

> **Penting — restart setelah mengubah kode server.** `npm start` memuat file server sekali saat boot; perubahan pada
> `server/src/**` tidak berlaku sampai proses dihentikan dan dijalankan ulang. Gejala khas server yang masih lama:
> route baru (mis. daftar pengikut/mengikuti/teman) menjawab `404 "Endpoint tidak ditemukan"` padahal kodenya ada, dan
> berkas frontend di `web/` sudah versi baru. Sejak versi ini, baris pertama log menyertakan versi dan waktu mulai —
> bandingkan dengan waktu modifikasi file untuk memastikan Anda menjalankan kode terbaru.

Catatan:
- Jika `npm install` gagal pada `better-sqlite3`, pastikan Anda memakai Node LTS dan toolchain C++ di atas sudah terpasang, lalu jalankan `npm install` ulang.
- `npm test` membutuhkan dependensi sudah terpasang. Pengujian memakai database sementara (in-memory/file sementara sesuai masing-masing test), bukan database produksi.

## Pengujian
```
cd server
npm test
```
`npm test` menjalankan seluruh suite:
`node test/smoke.js && node test/auth.js && node test/env.js && node test/email.js && node test/avatar.js && node test/community.js && node test/notifications.js && node test/messages.js && node test/reminders.js && node test/data.js && node test/coords.js && node test/coords-admin.js && node test/admin-versions.js && node test/routes.js && node test/search-dataset.js && node test/resolve.js && node test/journeys.js && node test/filters.js && node test/departures.js && node test/pagination.js && node test/watchlist.js && node test/migrate.js && node test/versioning-migration.js && node test/fieldreports.js && node test/discussions.js && node test/comment-likes.js && node test/offline.js && node test/png.js && node test/a11y.js && node test/crossings.js`.

- `test/filters.js` — filter jadwal: `GET /api/operators`, rentang jam `dep_after`/`dep_before` (termasuk lintas tengah malam), kelas dengan awalan `*` dan nilai ganda, operator, kombinasi dengan pencarian Dari–Ke.
- `test/journeys.js` — `GET /api/journeys`: KA langsung, sambungan satu transit, urutan, arah terbalik, mode, stasiun tak dikenal, jam berangkat, batas waktu tunggu, lintas hari, tidak ada KA barang/dinas.
- `test/search-dataset.js` — `GET /api/resolve` dan unduhan `/api/stations/dataset` (CSV/JSON, validasi parameter, nama berkas).
- `test/resolve.js` — resolusi pencarian untuk kode/nama persis, huruf besar-kecil, dan awalan.
- `test/avatar.js` — login dan `/auth/me` mengembalikan URL `/uploads/...`, bukan nama berkas mentah.
- `test/departures.js` — perhitungan "KA berikutnya".
- `test/pagination.js` — pembagian halaman daftar jadwal stasiun (batas halaman, ukuran 10/25/50, daftar kosong).
- `test/watchlist.js` — penyimpanan rencana di perangkat: data rusak, duplikat, batas 8.
- `test/fieldreports.js` — laporan lapangan (Tahap 3 · Sesi 8): baca ringkasan anonim, penolakan tanpa akun, validasi jenis/opsi/catatan, agregasi dua pembaca, pergantian jawaban dalam satu grup (tanpa menggandakan), pembatalan per opsi/grup, kartu komunitas, dan isolasi laporan kemarin.
- `test/discussions.js` — diskusi per-KA (Tahap 3 · Sesi 9): validasi KA tak dikenal, pembuatan dengan `train`, isolasi feed antar-KA, metadata `train` ter-hidrasi di feed utama, filter gabungan dengan kategori, dan edit yang mempertahankan/mengganti/menolak asosiasi.
- `test/comment-likes.js` — like komentar (Tahap 3 · Sesi 10): like/unlike idempoten, hitungan per pembaca, penolakan tanpa sesi, komentar terhapus `404`, notifikasi `comment_like` (tanpa self), dan cascade saat postingan dihapus.
- `test/offline.js` — paket offline (Tahap 4 · Sesi 11): perencana URL rute murni (jawaban journeys + tiap KA/stasiun/transit, versi jadwal ikut), data paket tersimpan yang rusak diabaikan, dan batas 10 paket.
- `test/png.js` — ekspor PNG (Tahap 4 · Sesi 12): pembungkusan teks tidak melewati kotak dan memakai elipsis, lebar kolom adaptif tetap terbatas, daftar panjang dipangkas dengan baris ringkasan, serta data kartu KA dan Rencana (jam, transit, disclaimer) tersusun benar.
- `test/a11y.js` — aksesibilitas (Tahap 4 · Sesi 13): penanda hari lintas tengah malam dibacakan sebagai "hari berikutnya" (bukan "+1" mentah), waktu kosong disebut "jam tidak tercantum", dan pembantu fokus/pengumuman tidak melempar galat saat DOM belum siap.
- `test/crossings.js` — persilangan/penyusulan (Tahap 4 · Sesi 14): impor idempoten, bentuk API, filter, dan jaminan tabel timetabel tidak berubah.

Masing-masing juga bisa dijalankan sendiri dengan `node test/<nama>.js`.
Pengujian ini memakai database sementara sesuai implementasi test (bukan `gapeka.db`/`app.db` produksi). Pastikan dependensi sudah terpasang (`npm install`) dan Node.js LTS tersedia.
`test/routes.js` juga memeriksa aset PWA: manifest valid (nama, `display`, scope, ikon 512 + maskable, shortcut), `sw.js` benar-benar skrip service worker, dan `js/pwa.js` tersedia.

## Backup & restore
- **Backup (disarankan saat server berhenti):** salin `server/data/app.db`, `server/data/gapeka.db`, dan folder `server/uploads/` secara bersamaan. Folder `uploads/` berisi berkas gambar yang dirujuk oleh database aplikasi.
- **Alternatif backup SQLite (saat server berhenti):** `sqlite3 server/data/app.db ".backup app-backup.db"` dan `sqlite3 server/data/gapeka.db ".backup gapeka-backup.db"`.
- **Backup otomatis:** sebelum `npm run import -- --force` menimpa DB jadwal, database lama dicadangkan ke `server/data/backups/`. Sebelum impor data/koordinat diterapkan lewat admin, cadangan database juga dibuat di `server/data/backups/` (lihat riwayat impor/koordinat).
- **Restore:** hentikan server, ganti `server/data/gapeka.db` dan/atau `server/data/app.db` dengan berkas cadangan yang sesuai, pastikan folder `server/uploads/` dipulihkan bersama `app.db`, lalu jalankan server lagi.

## Ulang ekstraksi data (opsional)
Butuh Python 3 + python-docx dan dokumen sumber .docx/.md di /mnt/user-data/uploads (ubah path di skrip bila perlu):
`cd tools && python3 parse_jawa.py && python3 parse_sumut_sumbar.py && python3 parse_sumbagsel.py && python3 parse_list2.py && python3 build.py && python3 crosscheck.py`

## Endpoint (ringkasan, sesuai implementasi)

Publik/data:
- `GET /api` (indeks endpoint), `GET /api/health` (liveness `{ ok, version }`)
- `GET /api/stats`, `/api/categories`, `/api/classes`, `/api/areas`, `/api/autocomplete?q=`
- `GET /api/resolve?q=` — memutuskan tujuan pencarian bebas: `kind = station` (kode/nama persis, atau satu-satunya stasiun yang cocok dan tidak ada KA yang cocok) membawa `station {code,name,area,trains}`; `mixed`/`stations`/`trains`/`none` dipakai UI untuk mengarahkan ke daftar hasil yang tepat. Resolusi memakai pencocok yang sama dengan `origin`/`dest` jadwal.
- `GET /api/stations/dataset?entity=stations|trains|schedules&format=csv|json` — unduhan data terbuka (hanya jadwal; tanpa data pengguna/komunitas). `GET /api/stations/dataset/meta` memberi versi aktif, kolom, dan jumlah baris. Nama berkas: `gapeka-<entity>-<versi>-<tanggal>.<ext>`.
- `GET /api/trains?q&category&class&area&region&operator&origin&dest&dep_after&dep_before&station&mode=stop|pass&facultative=0|1&sort=name|no|dep|arr&order&page&limit`
  - `dep_after`/`dep_before` (HH:MM) membatasi jam berangkat pada rentang inklusif; bila `dep_after > dep_before` (mis. `20:00` → `03:59`) rentang dianggap melewati tengah malam dan kedua batas digabung dengan OR. Batas ini berlaku pada jam naik di stasiun asal bila `origin` diisi, jika tidak pada `t.dep`.
  - `class` menerima daftar dipisah koma; nilai berakhiran `*` dicocokkan sebagai awalan (mis. `Commuter*` mencakup `Commuter Line Daop 1 JAK`), nilai lain dicocokkan persis. Semua nilai digabung dengan OR.
  - `operator` menerima satu atau beberapa nama operator dari `GET /api/operators`.
- `GET /api/operators` — daftar operator (mis. `PT. KAI`) beserta jumlah KA, untuk filter operator pada halaman Jadwal.
  - `origin`/`dest` menerima **kode atau nama stasiun** (boleh daftar dipisah koma). Bila keduanya diisi, hasilnya hanya KA yang benar-benar **berhenti di asal lalu berhenti di tujuan sesuai urutan perjalanan**; tiap baris membawa `seg_dep`/`seg_arr`/`seg_from_code`/`seg_to_code` (jam di stasiun asal/tujuan, bukan jam awal/akhir seluruh rute).
  - `dep_after=HH:MM` menyaring keberangkatan di stasiun asal (bila hanya `dest` diisi, mengacu pada keberangkatan pertama KA). Nilai jam yang tidak valid diabaikan, bukan error. Respons menyertakan objek `segment` (`from`, `to`, `dep_after`, `resolved_from`, `resolved_to`, `ordered`, `asked_from`, `asked_to`) agar UI bisa menjelaskan kapan stasiun tidak ditemukan atau baru satu sisi yang diisi.
  - Stasiun yang hanya **melintas** (`kind = pass`) tidak dianggap titik naik/turun.
- `GET /api/trains/:id` (id mis. `JAWA:14`, URL-encode)
- `GET /api/crossings?train=<id|no>&station=<kode|nama>&jenis=persilangan|penyusulan&verify=&limit&page` — persilangan/penyusulan dari buku perjalanan KA (tabel `crossing_events`, terpisah dari jadwal; lihat sesi 14)
- `GET /api/stations?q&area&island&unmapped=1&train&page&limit`
- `GET /api/stations/:code` (KA dikelompokkan per kategori; berhenti vs melintas; `?dinas=1` untuk menyertakan KA dinas). Halaman detail juga menampilkan **KA berikutnya dari stasiun ini** (6 keberangkatan terdekat dalam 24 jam; jam yang sudah lewat dianggap besok) dengan tautan langsung ke Rencana.
- `GET /api/journeys?from&to&after=HH:MM&min_transfer&max_wait&limit&sort=arr|dep&mode=all|direct|transfer` (Rencana Perjalanan)
  - `from`/`to` wajib (kode atau nama stasiun); bila kosong dibalas `400` dengan field yang kurang. Stasiun dari/menuju yang tidak dikenali tidak memicu error tetapi respons `total: 0` plus `reason` (`origin_not_found` | `dest_not_found` | `same_station`).
  - Mengembalikan KA **langsung** dan perjalanan **satu kali transit** dalam satu respons. Transit hanya terjadi di **stasiun yang sama** (bukan asal/tujuan), KA leg 1 berbeda dari leg 2, dan leg 1 tidak boleh sudah melewati stasiun tujuan. Hanya KA penumpang (`barang`/`dinas` dikecualikan).
  - Default: `min_transfer=15` menit, `max_wait=360` menit (maks. 6 jam; rentang 0–1440), `limit=10` (maks. 50), `sort=arr` (tiba paling awal; `dep` = berangkat paling awal). Nilai tidak valid jatuh ke default, bukan error. `after` menyaring jam berangkat di stasiun asal.
  - Urutan hasil: jam tiba, lalu jumlah transit, lalu durasi, lalu jam berangkat. `duration_minutes` = total perjalanan **termasuk waktu tunggu**; `transfer.wait_minutes` = lama transit. `day_arr` menandai tiba pada hari berikutnya.
  - Meta: `asked_from`, `asked_to`, `resolved_from/to`, `from`, `to`, `after`, `min_transfer`, `max_wait`, `version`, `mode`.
  - Tidak ada sambungan antarterminal berbeda (mis. Surabaya Pasarturi ↔ Gubeng) dan hari operasi tidak diperhitungkan (jadwal dianggap pola harian).

Akun/favorit (butuh sesi; mutasi butuh header `X-Requested-With: gapeka`):
- `POST /api/auth/register|login|logout|forgot|reset|password`, `GET/PATCH /api/auth/me`
- `GET /api/favorites`, `GET /api/favorites/ids`, `PUT|DELETE /api/favorites/:kind/:ref` (`kind = train|station`)

Komunitas/moderasi:
- `GET/POST /api/posts`, `GET/PATCH/DELETE /api/posts/:id`, `PUT|DELETE /api/posts/:id/like|save`, `GET/POST /api/posts/:id/comments`
  - Feed menerima filter `station`, `category`, `tag`, `user`, dan `train` (diskusi per-KA); respons postingan menyertakan `train` bila terikat.
- `PATCH|DELETE /api/comments/:id`, `PUT|DELETE /api/comments/:id/like`, `POST /api/reports`, `GET /api/reports/mine`
- `GET /api/notifications` (+ `/count`), `POST /api/notifications/read`
- `GET /api/users/:username`, `PUT|DELETE /api/users/:username/follow`, `GET /api/users/active`
- `GET|PATCH /api/profile`, `POST|DELETE /api/profile/avatar|banner`
- Admin: `/api/admin/*` (dashboard, users, posts, comments, reports, announce, audit) dan `/api/admin/data/*` (CRUD data, impor/ekspor, riwayat, koordinat)

Catatan: rute di atas adalah ringkasan; detail perilaku/parameter mengikuti kode di `server/src/routes/*.js`.

### Fallback API & SPA
- Path `/api/...` yang ada tetapi **metodenya salah** dibalas `405` + header `Allow` (Express 5 tidak punya penanganan 405 bawaan). Sebelumnya semua kasus ini jatuh ke `404 "Endpoint tidak ditemukan"`. Catatan: pada grup yang router-nya memasang `requireAuth`/`requireRole` di level router (`/api/admin`, `/api/reports`, `/api/notifications`, `/api/comments`), permintaan tanpa sesi/izin yang memadai tetap dibalas `401/403` lebih dulu; `405` muncul setelah pemeriksaan akses lolos.
- Path `/api/...` yang memang tidak ada tetap `404 { error: "Endpoint tidak ditemukan" }`; di luar `NODE_ENV=production` responsnya ditambah `method`, `path`, dan `hints` (rute terdekat dalam grup yang sama) untuk mempermudah debug.
- `/favicon.ico` dibalas `204`, dan deep link non-API tanpa ekstensi (mis. `/komunitas`, `/u/<username>`) disajikan `index.html` (SPA). Aset yang hilang seperti `/js/nope.js` tetap `404` (halaman 404 bawaan Express, bukan JSON API).
- `GET /api` mengelompokkan endpoint per prefix; satu baris per path dengan daftar metode yang didukung.

## Frontend (tahap 3+)
Halaman: Beranda `#/`, Jadwal `#/jadwal` (filter/pencarian/sort/paginasi, tampilan List/Card/Table; filter disimpan di URL),
Rencana Perjalanan `#/rencana` (KA langsung + satu transit), Detail KA `#/kereta/<id>`, Daftar Stasiun `#/stasiun`, Detail Stasiun `#/stasiun/<kode>`,
Tentang `#/tentang`, Panduan `#/panduan`,
Komunitas `#/komunitas`, Favorit `#/favorit`, Masuk/Daftar/Lupa sandi/Reset `#/masuk`, `#/daftar`, `#/lupa`, `#/reset`,
Pengaturan akun `#/akun`, Notifikasi `#/notifikasi`, Profil publik `#/u/<username>`, Dashboard admin `#/admin`, dan 404.
Tema terang adalah default (gelap tersedia lewat tombol ☾/☀, disimpan di perangkat), responsif, skeleton loading, empty/error state,
autocomplete pencarian cepat (keyboard), riwayat pencarian, dan pemilih versi GAPEKA read-only di navbar.

**Bagikan & pintasan keyboard:** halaman Jadwal, Detail KA, Detail Stasiun, Rencana, dan Bandingkan KA punya tombol **🔗 Bagikan** yang membuka panel tujuan berisi **Kirim ke pesan langsung**, **Salin tautan**, dan (bila perangkat mendukung) **Menu berbagi perangkat**. Semua tautan yang dibagikan memuat filter dan tanggal yang sedang aktif. Pintasan global: `/` atau `Ctrl/⌘+K` fokus ke pencarian, `?` membuka daftar pintasan, dan `g` lalu huruf (`h` Beranda, `j` Jadwal, `r` Rencana, `s` Stasiun, `f` Favorit, `k` Komunitas) berpindah halaman; semua diabaikan saat sedang mengetik di kolom isian. Daftar pintasan juga dapat dibuka dari tautan "Pintasan keyboard" di footer.

**Bagikan ke pesan langsung:** item **Kirim ke pesan langsung** membuka pemilih teman (daftar dari `GET /api/messages/candidates`, dengan pencarian nama/@username), pratinjau badan pesan, lalu **Kirim** memakai `POST /api/messages/with/<username>` — hanya teman yang dapat dikirimi, dan API menolak pengguna yang diblokir. Setelah terkirim, jendela percakapan pembuka otomatis. Pengunjung tanpa akun diarahkan ke `#/masuk?next=…` alih-alih tombol mati. Kartu perjalanan di Rencana juga punya tombol **✉ Pesan** yang mengirim ringkasan perjalanan (`summaryText` dari `web/js/ics.js`) beserta tautan pencarian; badan pesan dipotong agar tidak melebihi batas 2000 karakter server. Tidak ada API baru — hanya endpoint DM yang sudah ada.

**Pencarian dari navbar dan Beranda:** query yang **persis** berupa kode/nama stasiun — atau satu-satunya stasiun yang cocok saat tidak ada KA yang juga cocok — langsung membuka halaman stasiun (`#/stasiun/<kode>`). Query campuran (mis. "Band", "Argo") tetap ke daftar hasil Jadwal agar jawabannya tidak disembunyikan. `GET /api/resolve` memakai pencocok stasiun yang sama dengan pencarian asal/tujuan, jadi tidak ada perbedaan tafsir.

**Rencana tersimpan:** tombol **☆ Simpan / ★ Tersimpan** di halaman Rencana menyimpan pasangan stasiun ke `localStorage` (tanpa akun, maksimal 8). Beranda dan halaman **Favorit** menampilkan bagian *Keberangkatan berikutnya* berisi kartu rute dengan tiga KA langsung terdekat — jam berangkat, nomor/nama KA, dan hitung mundur ("7 j 58 mnt", "sekarang", atau label **besok** untuk jadwal yang sudah lewat hari ini). Papan ini dihitung ulang tiap menit terhadap jam **WIB** (`Asia/Jakarta`, apa pun zona perangkat) dari pola jadwal GAPEKA, jadi bukan pelacakan langsung; kalimat *pola jadwal · HH:MM WIB* menegaskan hal itu. Data rute diambil sekali lewat `GET /api/trains?origin=&dest=` (tanpa API baru), disimpan di cache memori lima menit, dan bila tidak ada KA langsung kartu menawarkan *Cari dengan transit →*. Bagian disembunyikan bila belum ada rute tersimpan; pengunjung tanpa akun tetap melihat rute karena datanya lokal.

**Baru dilihat & kerapatan:** setiap kali halaman detail KA atau stasiun dibuka, item dicatat di `localStorage` (`recentViews`, maksimal 12, tanpa akun). Beranda menampilkan bagian *Baru dilihat* dengan tombol hapus per item; bagian disembunyikan bila kosong, dan seluruh daftar dapat dibersihkan dari Pengaturan situs. Pengaturan juga menambah **Kerapatan** (Lega/Padat) yang merapatkan baris daftar, kartu, dan tabel lewat atribut `data-density` di `<html>`; skrip pra-render `theme-init.js` menerapkannya sebelum paint sehingga tidak ada kedipan.

**Bandingkan KA:** sebuah tombol **⇄** di samping tombol favorit pada halaman Jadwal (List/Card/Table) dan Detail KA menandai KA untuk dibandingkan (maksimal 4, disimpan lokal di `compareTrains`). Selama ada pilihan, bilah mengambang muncul di bawah berisi chip KA terpilih dengan tombol **Bandingkan** dan **Kosongkan**; bilah disembunyikan di halaman perbandingan itu sendiri. Halaman `#/bandingkan` memuat kartu ringkasan berdampingan (relasi, berangkat/tiba, durasi, jarak, jumlah stasiun berhenti, penyelenggara) dan tabel **Jadwal per stasiun** gabungan: baris stasiun yang dilewati lebih dari satu KA disorot, sel kosong ditandai `—`, dan "lintas" menandai KA yang melintas tanpa berhenti. Halaman juga bisa dibuka langsung lewat `#/bandingkan?ids=<id1>,<id2>,…` (tanpa pilihan lokal), sehingga tautan perbandingan bisa dibagikan lewat **🔗 Bagikan perbandingan**. Data diambil dari endpoint `GET /api/trains/:id` yang sudah ada — tidak ada API baru. Di layar sempit tabel menggulir mendatar dengan kolom Stasiun tetap menempel di kiri.

**Rencana: ringkasan transit & kalender:** setiap perjalanan pada halaman Rencana kini menampilkan blok transit yang lengkap — stasiun pindah, jam **tiba** kereta pertama, jam **berangkat** kereta kedua, lama tunggu, dan sisa kelonggaran di atas waktu pindah minimum 15 menit (badge `+…`). Dua tombol per kartu: **⧉ Salin ringkasan** menyalin teks perjalanan (rute, jam, daftar KA per leg, catatan transit) ke papan klip, dan **📅 <tanggal>** mengunduh perjalanan itu sebagai file kalender. Tombol **📅 Kalender .ics** pada bilah alat mengunduh **semua** perjalanan yang tampil (maks. 50) sebagai satu file. Isian **Tanggal (untuk kalender)** di form memilih tanggal perjalanan; nilainya disimpan di URL (`date=YYYY-MM-DD`) hanya bila berbeda dari hari ini, dan tanggal memang **tidak** mengubah hasil pencarian karena GAPEKA adalah pola harian. Generator `.ics` (`web/js/ics.js`) bersandar pada RFC 5545: baris dilipat pada 75 oktet, teks di-escape, waktu ditulis sebagai waktu lokal mengambang (tanpa zona, karena dokumen sumber tidak mencantumkan hari operasi maupun zona waktu per wilayah), `DTEND` ikut bertambah bila tiba lewat tengah malam, setiap perjalanan mendapat `UID` stabil (re-impor memperbarui, bukan menduplikasi), dan berisi pengingat `VALARM` 3 jam sebelum berangkat. Tidak ada API baru.

**Unduh data terbuka:** panel di Daftar Stasiun menyediakan CSV/JSON untuk stasiun (550), perjalanan KA (3.165), dan jadwal perhentian (36.033) sesuai versi aktif.

**Navigasi:** navbar memuat Beranda, Jadwal, **Rencana**, Stasiun, dan Komunitas. `Tentang`, `Panduan`, dan `Favorit` pindah ke
dropdown menu di sisi kanan: pengguna masuk melihat *Profil saya · Pengaturan akun · Favorit · Panduan · Tentang · Keluar*
(tombol admin disisipkan sebelum pemisah untuk akun admin), sedangkan tamu mendapat tombol **Masuk** plus ikon menu berisi
*Tentang* dan *Panduan*.

**Tautan dokumen resmi:** halaman `#/tentang` memuat bagian *Dokumen resmi DJKA* dengan tautan PDF asli untuk KP-DJKA
116/2026 (Jawa), 117/2026 (Sumatera Bagian Utara), 118/2026 (Sumatera Bagian Barat), dan 119/2026 (Sumatera Bagian Selatan),
semuanya mengarah ke `https://djka.kemenhub.go.id/uploads/202611/...` dan dibuka di tab baru (`target="_blank" rel="noopener noreferrer"`).
Bagian *Fokus dan batasan situs ini* menegaskan cakupan (nomor KA, relasi, jam datang/berangkat, melintas langsung `Ls`) sekaligus
batasnya: situs ini murni referensi jadwal statis tanpa *live tracking*, *live map*, maupun info dinas lokomotif/rangkaian harian,
dan jadwal dapat berbeda dari kondisi aktual karena rekayasa pola operasi atau perjalanan luar biasa (PLB). Versi ringkasnya dipakai
di `<meta name="description">`; footer sengaja dibiarkan ringkas (judul + catatan bahwa situs ini bukan layanan resmi).

**Design system (redesign UI):** `web/css/style.css` memakai token CSS (`--bg`, `--surface`, `--primary` #0066cc, `--ink` navy, radius 12–16, shadow halus),
dua fonta self-host di `web/fonts/` (Inter untuk teks, Plus Jakarta Sans untuk judul), dan tetap berjalan di bawah CSP ketat (tanpa CDN/aset eksternal).
Gambar hero/section disimpan lokal di `web/img/` (versi web dioptimalkan dari foto sumber). Semua kelas komponen lama dipertahankan agar admin,
komunitas, autentikasi, dan favorit tidak berubah perilaku. Offset lompat-an dalam halaman diatur lewat token `--anchor-gap` (menyesuaikan tinggi
navbar sticky per breakpoint), sehingga judul bagian tidak tertutup navbar.

Menu Peta Rute belum ada karena data koordinat stasiun belum tersedia (lihat tahap 7); Journey Planner sudah tersedia di `#/rencana`.

**Rencana Perjalanan (`#/rencana`):**
- Panel pencarian berisi *Dari stasiun*, tombol **Tukar arah**, *Ke stasiun* (datalist dari `GET /api/autocomplete`), *Berangkat setelah*, *Waktu tunggu transit* (maks. 3/6/12 jam, default 6 jam), *Jenis perjalanan* (langsung & 1 transit / hanya langsung / hanya 1 transit), dan *Urutkan*. Nilai non-default disimpan di URL (`from`, `to`, `after`, `max_wait`, `mode`, `sort`) sehingga tautan bisa dibagikan; nilai default tidak ikut ditulis agar URL tetap pendek.
- Tiap hasil berupa kartu itinerary: jam **berangkat → tiba** (dengan penanda `+1` bila tiba esensial hari berikutnya), label *Langsung*/*1 transit*, **total durasi termasuk waktu tunggu**, lalu per leg: nama KA, kategori/kelas, KA nomor, jam dan stasiun naik/turun (tautan ke `#/kereta/<id>` dan `#/stasiun/<kode>`), serta penanda **Transit di <stasiun>** dengan lama menunggu.
- Kondisi kosong dijelaskan sesuai sebabnya: stasiun belum diisi, stasiun tidak ditemukan (nama yang diketik ikut disebut), asal = tujuan, atau tidak ada sambungan dalam batas tunggu; pesan berbeda untuk mode *hanya langsung*. Ada **⬇ Ekspor CSV** dan **🖨 Cetak** (memakai lembar cetak A4 lanskap yang sama dengan Jadwal).
- Di halaman Jadwal, bila sebuah pencarian dari → ke tidak menemukan KA yang cocok, muncul tautan **"Coba cari dengan 1 transit"** yang membuka Rencana Perjalanan dengan stasiun (dan jam berangkat) yang sama.
- **Batasan:** hanya sambungan di stasiun yang sama dan paling banyak satu transit (tidak ada transfer antarterminal, mis. Surabaya Pasarturi ↔ Gubeng); waktu pindah minimum tetap 15 menit; hari operasi tidak tercantum di dokumen sumber, jadi jadwal diperlakukan sebagai pola harian.

**Pencarian "dari → ke", ekspor, dan jadwal keberangkatan terdekat:**
- Halaman Jadwal punya panel **Cari perjalanan**: *Dari stasiun*, tombol tukar arah, *Ke stasiun* (datalist dari `GET /api/autocomplete`), dan *Berangkat setelah jam*. Kedua stasiun tersimpan di URL (`origin`, `dest`, `dep_after`) sehingga tautan bisa dibagikan. Bila salah satu stasiun tidak ditemukan, atau baru satu sisi yang diisi, panel menampilkan penjelasan (bukan tabel kosong).
- Saat rute dicari, baris menampilkan **jam di stasiun asal dan tujuan** (dari `seg_dep`/`seg_arr`), diurutkan menurut jam berangkat segmen bila tidak ada sort eksplisit.
- Tombol **⬇ Ekspor CSV** dan **🖨 Cetak** ada di Jadwal (seluruh hasil filter, bukan hanya halaman aktif), Detail KA (satu baris per stasiun), dan Detail Stasiun (satu baris per KA). CSV dibuat di sisi klien (`web/js/export.js`): UTF-8 dengan BOM, RFC 4180, dan sel berawalan `= + - @` diberi `'` — sama seperti `server/src/csv.js`. Pencetakan (`@media print`) menyembunyikan navigasi, filter, tombol, dan pager, serta membuka `.tw` agar tabel tidak terpotong. Di halaman Jadwal tombol Cetak memuat **seluruh hasil filter** (bukan hanya halaman aktif) ke lembar cetak khusus A4 lanskap (`printSchedule` di `web/js/export.js`) yang berisi judul, rute/filter, tanggal cetak, dan catatan sumber; lembar itu hanya tampil di media cetak dan dibuang setelah dialog cetak ditutup.
- Detail Stasiun menampilkan panel **"Berangkat dalam 60 menit"** berisi KA yang berangkat dari stasiun itu dalam satu jam ke depan (dihitung dari jam perangkat, `web/js/departures.js`). Ini **bukan** pelacakan langsung dan tidak memperhitungkan hari operasi; baris yang akan segera berangkat juga diberi tanda di daftar utama.
- Di **ponsel (≤767px)** navbar menjadi satu baris ramping (logo, ikon cari, mode gelap, menu). Ikon cari membuka kolom pencarian sebagai panel turun; versi GAPEKA, notifikasi, dan profil dipindah ke dalam menu (drawer). Tombol aksi Detail Stasiun (CSV, Cetak, Favorit, Kembali) disusun rapi dengan `flex-wrap`, dan daftar jadwal dipaginasi 10/25/50 per halaman (`web/js/paginate.js`) dengan tombol Sebelumnya/Berikutnya serta penanda "Halaman X dari Y". Filter tetap diterapkan ke **seluruh** data sebelum paginasi dan halaman kembali ke 1 saat filter berubah. Tablet/desktop tidak berubah.

**PWA / offline (tahap lanjutan):** `web/manifest.webmanifest` + `web/sw.js` mendaftarkan aplikasi sebagai PWA (ikon 192/512 + maskable, shortcut Jadwal/Stasiun/Favorit). Service worker memakai *network-first* untuk berkas shell kode (HTML, `js/*`, `css/*`, manifest) — agar deploy langsung terpakai dan modul lama tidak tercampur modul baru — dan *cache-first* hanya untuk font/ikon yang jarang berubah. Semua cache berawalan `gapeka-` dan diberi batas ukuran (API 120 entri, unggahan 120, shell di-trim saat berubah); naikkan `CACHE_VERSION` di `web/sw.js` bila shell berubah agar cache lama dibuang (`gapeka-v26` menandai rilis dengan **simpan rute offline** (paket jadwal untuk dibuka tanpa koneksi); `gapeka-v25` menandai rilis dengan **diskusi per-KA** dan **like pada komentar**; `gapeka-v24` menandai rilis dengan **laporan lapangan** + kartu statistik komunitas (laporan kondisi KA/stasiun per hari, anonim); rilis sebelumnya `gapeka-v23` menambahkan **bagikan ke pesan langsung** dan pesan ringkasan perjalanan di Rencana; `gapeka-v22` menandai rilis dengan **papan keberangkatan berikutnya** untuk rute tersimpan di Beranda dan Favorit (hitung mundur tiap menit menurut WIB, dihitung dari pola jadwal); rilis sebelumnya menambahkan ringkasan transit per perjalanan dan ekspor kalender `.ics` di halaman Rencana; sebelumnya lagi halaman **Bandingkan KA** (pilih hingga 4 KA lalu lihat berdampingan); sebelumnya lagi daftar "Baru dilihat" di Beranda dan pengaturan kerapatan (Lega/Padat); sebelum itu tombol Bagikan (Web Share API + salin tautan) dan pintasan keyboard; sebelumnya lagi filter jam berangkat (rentang + preset pagi/siang/sore/malam), kelas multi-pilih, dan filter operator pada halaman Jadwal; sebelum itu halaman Kontak, halaman Pengaturan situs, animasi antarmuka yang diperhalus, desain ulang ruang obrolan DM, perbaikan tata letak hero dan kartu foto "Tentang GAPEKA" di ponsel, serta toast/pemberitahuan melayang dengan kontras tinggi). Respons `GET /api/journeys` ikut di-cache sebagai data publik, sehingga pasangan stasiun yang sudah pernah dicari tetap bisa ditampilkan saat offline. Halaman yang **sudah pernah dibuka** tetap tampil saat server mati; rute yang belum pernah dibuka menampilkan pesan "Anda sedang offline…" yang jelas. Endpoint akun/komunitas/mutasi dan unggahan tidak pernah di-cache agar data pribadi tidak tersimpan di cache bersama. Registrasi hanya di konteks aman (HTTPS/localhost) dan tidak pernah mengganggu aplikasi bila gagal.

## Laporan lapangan & statistik komunitas (tahap 3 · sesi 8)
Pembaca bisa melaporkan kondisi **hari ini** pada sebuah KA atau stasiun, dan agregatnya tampil di halaman detail.
- **Endpoint:** `GET /api/field/summary?type=train|station&id=` (publik, anonim; bila masuk menyertakan jawaban sendiri), `GET /api/field/recent?limit=` (target paling ramai hari ini untuk bilah samping Komunitas), `POST /api/field` (butuh sesi + limiter, body `{ type, id, kind, note? }`), `DELETE /api/field/:kind?type=&id=` (batalkan jawaban; `:kind` boleh nama grup seperti `delay`/`busy`).
- **Opsi KA:** tepat waktu / terlambat < 15 mnt / terlambat > 15 mnt (satu grup `delay`, saling menggantikan), ramai/penuh, lega, AC tidak dingin. **Opsi stasiun:** ramai / normal / lengang (grup `busy`), antrean loket panjang, bersih, kotor. Catatan maksimal 140 karakter.
- **Integritas angka:** hanya laporan hari berjalan (WIB, `Asia/Jakarta`) yang dihitung. Satu pembaca satu jawaban per pertanyaan per hari — memilih ulang menggantikan jawaban lama, bukan menambah; klik pilihan aktif membatalkan. Ini dijaga indeks unik `(user_id,target_type,target_id,kind,reported_for)` plus penghapusan sibling saat menulis ke grup. Verdict keterlambatan KA ("umumnya tepat waktu" / "campuran" / "sering terlambat…") dihitung dari proporsi jawaban delay, bukan rata-rata menit palsu.
- **Tabel baru:** `field_reports` dibuat langsung di `SCHEMA` `server/src/appdb.js` (idempoten untuk DB lama; target merujuk ke DB jadwal, bukan FK). Tidak ada migrasi destruktif.
- **Frontend:** `web/js/fieldreport.js` menyediakan `fieldReportCard` (di bawah jadwal Detail KA & Detail Stasiun; tidak untuk KA dinas) dan `fieldPulseCard` (bilah samping Komunitas). Gaya `.fr-*` di `web/css/style.css` memakai token tema (cocok untuk terang/gelap) dan menyembunyikan kartu saat mencetak.
- **Pengujian:** `test/fieldreports.js`.

## Diskusi per-KA (tahap 3 · sesi 9)
Thread diskusi yang menempel pada satu KA, tanpa sistem posting kedua — memakai model komunitas yang sudah ada.
- **Model:** `posts` mendapat kolom `train_id TEXT` (additive lewat `POST_COLS` → `ALTER TABLE` di `migrate()`, plus indeks `idx_posts_train` dibuat setelah kolom ada). Postingan KA tetap muncul di feed Komunitas dengan badge **🚆 KA <nomor>**.
- **Endpoint:** `GET /api/posts?train=<id>` menyaring feed per KA; `POST /api/posts` dan `PATCH /api/posts/:id` menerima `train` (divalidasi ada di DB jadwal; nilai tak dikenal dibalas `400` field `train`). `GET /api/posts/:id` dan feed menghidrasi `train: { id, no, name }` (null bila tidak terikat).
- **Frontend:** `web/js/discussion.js` (`trainDiscussionCard`) menampilkan beberapa diskusi terbaru + composer ringkas (kategori default `diskusi`, KA terisi otomatis) di bawah laporan lapangan pada Detail KA; tautan ke `#/komunitas?train=<id>` menyaring feed Komunitas dengan chip filter KA yang bisa dilepas. Halaman Komunitas menerima filter `train` di URL.
- **Pengujian:** `test/discussions.js`.

## Like pada komentar (tahap 3 · sesi 10)
- **Tabel baru:** `comment_likes (user_id, comment_id, created_at)` dengan PK gabungan, `ON DELETE CASCADE` ke komentar/pengguna, plus indeks `comment_id`.
- **Endpoint:** `PUT /api/comments/:id/like` dan `DELETE /api/comments/:id/like` (butuh sesi + limiter aksi; komentar non-aktif dibalas `404`). Respons `{ liked, likes }`. Setiap komentar di `GET /api/posts/:id/comments` kini membawa `likes` dan `liked` (per pembaca).
- **Notifikasi:** memberi like memicu notifikasi `comment_like` ke penulis komentar, kecuali like diri sendiri — tipe ini ditambahkan ke `TEXT` di `web/js/views/notifications.js`.
- **Frontend:** tombol ♥/♡ + angka pada baris aksi tiap komentar di `web/js/views/post.js` dengan pembaruan optimistik (dibatalkan bila request gagal). Tanpa sesi, tombol mengarahkan ke `needLogin()`.
- **Pengujian:** `test/comment-likes.js`.

## Simpan rute offline (tahap 4 · sesi 11)
Rencana perjalanan bisa disiapkan agar tetap terbuka tanpa koneksi, memakai cache service worker yang sudah ada.
- **Frontend:** `web/js/offline.js` — perencana murni `planUrls()` menyusun URL yang dibutuhkan satu rute (jawaban `GET /api/journeys` dengan `after`/`max_wait`/`mode`/`sort` yang dipakai halaman, plus varian bawaan, ditambah tiap `GET /api/trains/:id` dan `GET /api/stations/:code` termasuk stasiun transit; semua ikut menyertakan `version`). Tombol **📥 Simpan offline** di toolbar Rencana menyimpan/menghapus paket rute (`saveRoute`/`removePack`); paket dicatat di `localStorage` (`offlinePacks`, maksimal 10) dan dikelola di **Pengaturan → Offline & data tersimpan**.
- **Service worker:** `web/sw.js` menambah cache `-pinned` yang **tidak pernah di-trim**. Pesan `precache` mengunduh setiap URL dan mengembalikan `{ ok, fail }`; `uncache`/`clearPinned` menghapusnya. Saat offline, `handleApi` mencoba cache data biasa, lalu cache pinned (cocok persis, lalu cocok per jalur untuk stasiun/KA; jawaban journeys tetap harus `from`/`to` yang sama).
- **Status offline:** bilah tetap di bawah layar hanya muncul saat `navigator.onLine` bernilai false, menampilkan jumlah rute tersimpan dan tautan **Kelola**; toast offline/online tetap muncul lewat `offline.js` (`mountOfflineIndicator`), terpisah dari registrasi service worker.
- **Pengujian:** `test/offline.js` (perencana URL + penyimpanan paket); perilaku cache diuji manual di browser.

## Ekspor jadwal sebagai gambar PNG (tahap 4 · sesi 12)
Jadwal bisa diunduh sebagai gambar PNG untuk dibagikan di pesan singkat atau media sosial, dibuat sepenuhnya di perangkat tanpa server dan tanpa dependensi tambahan.
- **Frontend:** `web/js/png.js` menggambar kartu 1080px (dirender 2× untuk teks tajam) langsung ke `<canvas>` dengan gaya navy/slate situs dan mengikuti tema terang/gelap. Dua bentuk kartu tersedia: `trainCardData` (jadwal Detail KA — jam, stasiun, keterangan, penanda rute start/stop/lintas) dan `journeyCardData` (satu perjalanan Rencana — leg, transit, waktu tunggu, durasi).
- **Tombol:** **🖼 PNG** di toolbar Detail KA dan **🖼 PNG** di aksi tiap kartu perjalanan Rencana. Tombol memakai `no-print` seperti ekspor lain, menonaktifkan diri saat menggambar, lalu menyimpan `ka-<no>-<nama>-<tanggal>.png` atau `rencana-<dari>-<ke>-<jam>-<tanggal>.png`.
- **Layout:** pembungkusan teks dicegah agar tidak melewati kotak (baris terakhir diberi elipsis), lebar kolom adaptif namun dibatasi 28%/32%, dan daftar yang terlalu panjang dipangkas dengan baris “n baris lainnya tidak ditampilkan” agar memori perangkat aman (tinggi kartu maksimal 4600px). Setiap kartu menyertakan footer “situs ini bukan layanan resmi PT KAI/Kemenhub”.
- **Pengujian:** `test/png.js` (matematika layout + penyusunan data kartu); hasil gambar diuji manual di browser (terang, gelap, ponsel 375px).

## Aksesibilitas dan penyempurnaan (tahap 4 · sesi 13)
Situs bisa dipakai sepenuhnya dengan keyboard dan pembaca layar tanpa mengubah tampilan untuk pengguna lain.
- **Fokus antarhalaman:** `web/js/a11y.js` memindahkan fokus ke judul halaman (`<h1>`) setelah navigasi di dalam aplikasi, sehingga pengguna keyboard tidak tertinggal di tautan halaman lama. Fokus memakai `preventScroll` agar posisi gulir tetap di atas.
- **Pengumuman:** hasil daftar Jadwal dan Stasiun diumumkan lewat wilayah `aria-live` ("3.165 perjalanan ditemukan, halaman 1 dari 127"), dan daftar diberi `aria-busy` selama memuat. Tautan navigasi aktif memakai `aria-current="page"`; pager diberi label "halaman aktif" dan panah hiasan disembunyikan dari pembaca layar.
- **Penanda hari:** waktu lintas tengah malam ("08:15+1") dibacakan "08:15 hari berikutnya"; waktu kosong "jam tidak tercantum"; rute di Rencana dibacakan "… menuju …".
- **Kontras:** token `--muted-2` (placeholder dan teks kecil) dinaikkan ke `#5a6d88` di tema terang (≥4,5:1 di semua permukaan) dan `#8698b6` di tema gelap. Cincin fokus memakai `--focus-ring` opasitas penuh (≥3:1 sesuai WCAG 1.4.11).
- **Mode kontras paksa:** blok `@media(forced-colors:active)` menyelaraskan border/lencana dengan palet sistem dan menjaga cincin fokus tetap terlihat di Windows high-contrast.
- **Target sentuh ponsel:** tombol kecil, chip, tab segmen, ikon, pager, dan item menu naik ke tinggi 44px pada `max-width:767px` saja; ukuran desktop/tablet tidak berubah.
- **Halaman Pengaturan:** bagian **Aksesibilitas** merangkum dukungan keyboard, pembaca layar, kontras, dan gerak (tanpa janji yang tidak dipenuhi), serta tombol "Lihat pintasan".
- **Pengujian:** `test/a11y.js` (bentuk ucapan waktu/durasi); perilaku fokus, pengumuman, kontras, dan target sentuh diuji manual di browser (desktop 1280px, tablet 768px, ponsel 375/320px).

## Persilangan & penyusulan KA (tahap 4 · sesi 14)
Catatan pertemuan KA (bersilang/saling menyusul) dari anotasi buku perjalanan KA ditampilkan sebagai informasi pelengkap, terpisah dari jadwal aplikasi.
- **Data:** dataset `data-persilangan/persilangan_ka_gapeka_jawa_2026.jsonl` (1.211 peristiwa: 602 persilangan, 609 penyusulan) disimpan di tabel **sendiri** `crossing_events` (skema aditif di `server/src/db/schema.sql`). Impor memakai `npm run import:crossings` (`src/db/import-crossings.js`), idempoten per `id`, dan **tidak pernah menyentuh** `stations`/`trains`/`stops` — karena dataset ini tidak diturunkan dari jadwal aplikasi.
- **Isi baris:** dua blok KA (nomor, nama, relasi, peran, jenis perhentian, jam datang/berangkat, acuan, hari ke, nomor urut stasiun, halaman, kualifikasi) plus `gap_minutes` apa adanya dari sumber (tidak dihitung ulang dari hari), `verify`, `ringkasan`, dan `sumber` (keterangan asli). Anomali sumber dipertahankan (mis. mitra tidak ditemukan, simbol dua arah berbeda).
- **API:** `GET /api/crossings?train=<id|no>&station=<kode|nama>&jenis=persilangan|penyusulan&verify=&limit&page` — mencocokkan KA berdasarkan **nomor** (di kedua sisi) dan stasiun berdasarkan **kode**; bila nomor KA tidak ada padanannya di timetabel (format dinas/lok berbeda), `train_id` sisi itu `null` tetapi peristiwa tetap dikembalikan.
- **Frontend:** `web/js/crossings.js` (`crossingCard`) tampil di **Detail KA** (semua peristiwa KA itu, sisi KA sendiri ditebalkan) dan **Detail stasiun** (peristiwa di stasiun tersebut). Kartu ini `no-print`, hanya-baca, dan jam ditampilkan HH:MM dari sumber `HH:MM:SS`.
- **Pengujian:** `test/crossings.js` (impor idempoten + bentuk API + filter + timetabel tidak berubah).

## Perapian UI/UX (tahap 4 · sesi 15)
Audit tampilan seluruh halaman dan perbaikan bertahap dengan CSS lebih dulu, lalu perubahan view JS yang minimal. Desktop dan tablet tetap seperti sebelumnya; perubahan tata letak hanya untuk ponsel (`max-width:767px`).
- **Baris aksi header satu baris di ponsel:** `web/js/actions.js` (`headerActions`) menyimpan dua aksi utama (Bagikan, Favorit) tetap terlihat dan memindahkan sisanya (Ekspor CSV, Cetak, PNG, Kembali) ke menu **⋯**. Tombol yang sama dipindahkan antarwadah, bukan dibuat ulang, sehingga pendengar kliknya tetap hidup. Di desktop/tablet menu disembunyikan dan seluruh tombol kembali ke baris header seperti semula; halaman Detail KA dan Detail Stasiun jadi satu baris 44px di lebar 375px, bukan 3–4 baris.
- **Lapisan mengambang tidak lagi bertumpuk:** toast, bilah perbandingan, dan bilah offline memakai satu variabel jarak bawah `--dock`. Saat bilah perbandingan muncul, `web/js/compare.js` mengukur tingginya dan menulis `--dock`, sehingga toast dan bilah offline naik ke atasnya (sebelumnya toast tertutup bilah).
- **Menu ⋯ di atas semua lapisan:** menu `details.more` yang terbuka memakai `z-index:950`, jadi tidak tertutup bilah perbandingan (z-index 900) saat dibuka di dekat bawah layar.
- **Status dan fokus:** aksi notifikasi tampil pada perangkat sentuh dan fokus keyboard (`@media(hover:none),(pointer:coarse)`), bukan hanya saat hover. Tab Jadwal/Rute memakai pola *roving tabindex* (satu Tab stop, panah kiri/kanan, Home/End) lewat `tabKeys` di `web/js/a11y.js`.
- **Token dan deduplikasi:** merah "suka" kini token `--like`/`--like-line` (tema gelap ikut menyesuaikan), `.toast.link` hanya didefinisikan sekali, dan `.dl-row .row` tidak lagi dipaksa `nowrap` sehingga baris daftar tidak meluber di ponsel.
- **Label kontrol:** tombol ikon di baris aksi ponsel berbentuk kotak 44×44 dan menu ⋯ diberi label "Aksi lainnya"; `--cmp-n` yang tidak terpakai di `web/js/views/compare.js` dihapus.
- **Footer ringkas (navy di kedua tema):** `.foot` di `web/css/style.css` kini blok penutup navy gelap di tema terang maupun gelap, dengan tiga kolom: identitas (logo, slogan, peringatan nonresmi bergaris aksen kuning tipis), **Navigasi**, dan **Informasi**. Baris bawah dipisah garis rambut tipis: hak cipta dan status data sebaris, catatan sumber data di baris tenang di bawahnya. Tinggi turun ke **±229px di desktop 1440px** (sebelumnya ±221–271px dan sempat ±338px pada versi awal) dan ±235px di 1024px; padding vertikal dipangkas (`1.35rem/.85rem`), huruf 0.84rem/0.82rem dengan judul kelompok 0.68rem, tanpa kartu atau bingkai per kelompok. Di ≤1024px identitas memakai satu baris penuh dan dua kelompok tautan berbagi baris berikutnya dengan tautan sejajar; di ≤560px satu kolom, tautan `min-height` 36px agar nyaman disentuh, dan hak cipta + status tetap sebaris. Warna lokal (`--foot-ink`, `--foot-text`, `--foot-muted`, `--foot-faint`, `--foot-accent`, `--foot-warn`) menjaga footer tetap navy meski tema terang memakai permukaan putih. Kontras teks footer 6.5:1–15.2:1 (AA/AAA).
- **Halaman Pesan (inbox) dirombak:** `web/js/views/messages.js` + blok `.dm-*` di `web/css/style.css`. Kepala halaman memakai `.dm-inbox-h` (judul, deskripsi, lalu tombol **Pesan baru** berbentuk pil biru dengan ikon `plus`); isi dipecah menjadi bilah cari (`.dm-search-box`/`.dm-search`, filter lokal pada nama, @username, dan cuplikan pesan, tanpa permintaan tambahan), label bagian **Terbaru** dengan jumlah percakapan (`.dm-total`, "2 percakapan" atau "1 dari 2 percakapan" saat difilter), daftar kartu `.dm-thread`, dan empty state bergambar ikon obrolan (`.dm-empty`). Setiap kartu: avatar lingkaran dengan cincin permukaan (`.dm-av`), nama tebal `--font-head`, cuplikan satu baris, waktu relatif di kanan bawah, dan lencana unread. Percakapan belum dibaca memakai rel aksen tipis 3px di kiri + gradasi biru lembut (`::before`), bukan blok biru penuh. Hover: border biru, permukaan naik satu tingkat, elevasi `--shadow-hover`, geser 1px; ada `:focus-visible`; transisi 0.16s dan ikut mati saat `prefers-reduced-motion`. `.dm-wrap` dipersempit ke 860px agar baris tidak melebar penuh di desktop. Di ≤767px judul + deskripsi, tombol **Pesan baru** selebar layar (46px), pencarian selebar penuh, dan kartu tetap tiga bagian tanpa luapan horizontal. Data, endpoint `/api/messages/*`, polling 20 detik, pager, dan kotak percakapan (`#/pesan/:username`) tidak berubah.
- **Cache PWA:** `sw.js` naik ke `gapeka-v34` karena lembar gaya dan modul berubah.
- **Hero beranda:** `.hero-in` memakai `1.1fr 1fr` dengan jarak `clamp()` sehingga foto tidak lagi menyisakan ruang kosong di kanan; `.hero-photo`/`<img>` memakai `width/height:100%`, `object-fit:cover`, `object-position:center`, dan `aspect-ratio:16/10` di desktop/tablet serta `16/9` di ponsel (foto tidak lagi terlalu kotak/tinggi).
- **Form pencarian rute di sidebar Jadwal:** di panel filter yang sempit `.rs-grid` kini satu kolom (input "Dari/Ke stasiun" selebar penuh, placeholder terbaca utuh), tombol tukar arah berada di antaranya dengan ikon `⇅` (rotasi 90°) dan label "Tukar arah" tampil; `.rs-window` di sidebar ditumpuk agar label "Berangkat dari jam"/"Sampai jam" sejajar dengan inputnya (halaman Rencana tetap dua kolom).
- **Pengujian:** `npm test` tetap hijau (termasuk `A11Y OK`, `CROSSINGS OK 1211`); tata letak diperiksa manual di browser pada 375, 768, dan 1440px (tanpa luapan horizontal di semua halaman utama, baris aksi satu baris, menu ⋯ dalam layar, toast di atas bilah perbandingan).

## Akun, sesi, dan favorit (tahap 4)
- Data akun ada di **server/data/app.db** (terpisah dari gapeka.db), jadi `npm run import` tidak menghapus pengguna/favorit.
- Sandi di-hash dengan scrypt (salt acak per pengguna). Sesi memakai cookie `sid` HttpOnly + SameSite=Lax (Secure saat `NODE_ENV=production`);
  hanya hash token yang disimpan di database. Masa berlaku sesi **7 hari** dan dapat diubah lewat `GAPEKA_SESSION_HOURS` (1–8760).
  Sesi yang kedaluwarsa langsung ditolak dengan `401 {code:"session_expired"}`, cookie-nya dibersihkan, dan frontend menampilkan
  *"Sesi Anda telah berakhir, silakan masuk kembali."* lalu mengarahkan ke halaman masuk. Detail sesi saat ini (waktu masuk, perangkat,
  hitung mundur) ada di `GET /api/auth/session`; `POST /api/auth/logout-all` mencabut semua sesi termasuk perangkat ini.
- CSRF: semua permintaan POST/PUT/PATCH/DELETE wajib header `X-Requested-With: gapeka` dan Origin harus sama dengan Host.
- Rate limit (in-memory, satu proses): login 8 percobaan/15 menit per akun dan 20 per IP, pendaftaran 10/jam per IP, lupa sandi 5/jam.
  Di belakang reverse proxy set `TRUST_PROXY=1` agar IP klien benar.
- Membuat admin (tidak ada admin otomatis dari pendaftaran):
  `GAPEKA_ADMIN_PASSWORD='SandiKuat123' npm run create-admin -- admin@contoh.id admin "Admin"` (jika akun sudah ada, hanya dipromosikan).
- Lupa/reset sandi: token sekali pakai, berlaku 1 jam, mencabut semua sesi. Tautan dikirim lewat modul `src/mailer.js`
  (lihat bagian **Email** di bawah). **Verifikasi email (lunak):** tautan dikirim saat mendaftar, akun tetap bisa dipakai sebelum
  diverifikasi; banner ingat di atas halaman dan status/tombol kirim ulang ada di **Akun → Keamanan**.
- Variabel lingkungan: `PORT`, `GAPEKA_DB`, `GAPEKA_APPDB`, `NODE_ENV`, `TRUST_PROXY`, `PUBLIC_URL`, `GAPEKA_UPLOADS`, `GAPEKA_SESSION_HOURS`.
- Endpoint: POST /api/auth/register|login|logout|forgot|reset|password|logout-all|verify|verify/resend, GET/PATCH /api/auth/me, GET /api/auth/session,
  GET /api/favorites, GET /api/favorites/ids, PUT|DELETE /api/favorites/:kind/:ref (kind = train|station).
- Frontend: `#/masuk`, `#/daftar`, `#/lupa`, `#/reset`, `#/verifikasi`, `#/favorit`, `#/akun`; tombol ♡ pada jadwal, detail KA, daftar dan detail stasiun.

## Email: pengiriman produksi dan verifikasi (tahap 7)
**Transport** dipilih lewat `MAIL_TRANSPORT`:
- `console` (default di dev/test): tidak mengirim apa pun; tautan dicetak ke log server (`[mailer:DEV] …`) dengan tombol + tautan alternatif.
- `smtp`: klien SMTP bawaan tanpa dependensi (`src/smtp.js`) — EHLO, STARTTLS otomatis, AUTH PLAIN/LOGIN, MAIL/RCPT/DATA.
  Variabel: `SMTP_HOST` (default `127.0.0.1`), `SMTP_PORT` (default `587`; `465` dengan `SMTP_SECURE=true`), `SMTP_USER`, `SMTP_PASS`,
  `SMTP_MAIL_FROM`, `SMTP_MAIL_FROM_NAME`, `SMTP_TIMEOUT_MS`, `SMTP_INSECURE=1` (lewati verifikasi sertifikat — hanya untuk uji lokal).
  **Peringatan:** `SMTP_MAIL_FROM` harus sama dengan `SMTP_USER` (atau alias terverifikasi) — Gmail menolak alamat From yang berbeda (error SMTP 550).
- **Tautan di email** (`verifikasi`, `reset password`): dibangun dari `APP_URL` (fallback `PUBLIC_URL`, lalu `http://localhost:3000`).
  Contoh: `APP_URL=https://gapeka.example`. Penerima email harus bisa membuka tautan ini — `localhost` hanya untuk pengembang lokal.
- Email berbentuk multipart (teks + HTML), subjek UTF-8 dikodekan encoded-word, header disanitasi (anti-injeksi CRLF), dan baris bertitik di-stuffing.
- **Konfigurasi lewat `server/.env`** (dimuat otomatis oleh `src/env.js` saat `npm start`; contoh lengkap di `server/.env.example`).
  Variabel environment asli selalu menang atas isi `.env`. File `.env` diabaikan Git. Untuk Gmail pakai *App Password* 16 karakter.
- Kegagalan kirim saat **pendaftaran** tidak menggagalkan akun (hanya dicatat); kegagalan saat **kirim ulang** dijawab `502` agar terlihat.
- **Server harus di-restart** setelah mengubah `.env` — `src/env.js` membaca file hanya saat startup.
- **Tes broadcast email:** `node test/email-broadcast.js` mengirim email tes (greeting) ke semua pengguna ber-email lewat SMTP (butuh `server/.env` valid dengan `MAIL_TRANSPORT=smtp`). Opsi: `--dry-run` (hanya daftar penerima), `--verify` (template verifikasi), `--reset` (template reset password).

**Verifikasi email (lunak):**
- `users.email_verified_at` + tabel `email_verifications` (hash token, email saat dikirim, kedaluwarsa 24 jam, sekali pakai).
- `POST /api/auth/verify` `{token}`: menandai terverifikasi bila email akun masih sama dengan email di tautan; token lama dicabut saat kirim ulang.
- `POST /api/auth/verify/resend` (login): jawab `202`; jeda **60 detik** per akun (`429 {retry_after}`), `409` bila sudah terverifikasi.
- `GET /api/auth/me` dan `GET /api/profile` menyertakan `email_verified`.
- **Mengubah email:** `PATCH /api/profile` `{email}` (hanya akun sendiri). Format divalidasi, harus unik (case-insensitive),
  dan perubahan **mereset** `email_verified_at` serta menonaktifkan tautan verifikasi/reset lama (keduanya terikat ke alamat lama).
  Perubahan tercatat di audit (`email_change`, dari → ke). Di UI: **Akun → Keamanan → kartu Email** (Simpan email + kirim tautan verifikasi).
- Frontend: halaman `#/verifikasi` (token dibersihkan dari URL), kartu **Email** di `Akun → Keamanan` (status + kirim ulang dengan hitung mundur),
  dan banner ingat yang dapat ditutup. Verifikasi tidak memblokir login atau fitur apa pun.
- **Pengujian:** `node test/email.js` memakai server SMTP palsu untuk membuktikan perintah SMTP, header, token sekali pakai,
  batas kirim ulang, perubahan email, dan CSRF. Pemuat `.env` diuji lewat `node test/env.js` (kutip, komentar, urutan prioritas).

## Komunitas, profil publik, moderasi, dan dashboard admin (tahap 5)
**Fitur:** postingan (teks dan hingga 4 foto, caption ≤ 1000 karakter, hashtag otomatis dari `#kata`, tandai stasiun, kategori diskusi),
edit/hapus postingan sendiri, like, simpan, bagikan (Web Share atau salin tautan), komentar berjenjang (balasan, edit, hapus),
laporan postingan/komentar dengan alasan dan riwayat laporan, follow/unfollow, profil publik (`#/u/<username>`), notifikasi (`#/notifikasi`, lonceng di navbar),
umpan Terbaru/Populer/Diikuti/Tersimpan, pencarian dan filter hashtag/kategori, pengguna aktif dan hashtag populer.
Profil yang bisa diubah di `#/akun`: nama, username, bio, jenis kelamin, tempat dan tanggal lahir, kata sandi, foto profil, foto sampul.
Kartu header `#/akun` dan `#/u/<username>` memakai bentuk yang sama: sampul melengkung di atas, avatar melingkar di kiri dengan
tombol **Ganti**/**Hapus** tersusun vertikal di bawah lingkaran, blok identitas (+ statistik yang bisa diklik), dan tombol aksi
(*Edit profil*, atau *Tambah Teman* + *Ikuti*) di sisi kanan.
**Privasi:** profil publik hanya menampilkan nama, username, bio, foto, tanggal bergabung, dan jumlah. Email, jenis kelamin, tempat dan tanggal lahir hanya terlihat oleh pemilik akun.

**Menu kartu postingan:** tombol `⋯` di kanan bawah kartu membuka dropdown berisi *Edit Postingan* dan *Hapus Postingan*
(pemilik) atau *Laporkan* (pengguna lain). Kartu memakai `overflow: visible` agar menu tidak terpotong — hanya wrapper
media (`.imgs`) yang memotong sudut gambarnya — dan menu otomatis terbuka ke atas bila ruang di bawah layar tidak cukup.
Edit membuka modal (caption, kategori, tag stasiun) yang memanggil `PATCH /api/posts/:id` lalu memperbarui kartu tanpa
reload; hapus meminta konfirmasi, memanggil `DELETE /api/posts/:id` (file gambar dan komentar ikut dibersihkan), lalu
menghapus kartu dan mengurangi penghitung postingan.

**Pertemanan & pencarian pengguna (tahap 8):** pertemanan dua arah lewat tabel `friendships` (satu baris per pasangan `user_a < user_b` dengan status
`pending`/`accepted`/`rejected`, sehingga permintaan berlawanan otomatis menjadi terima). Tombol di profil berubah dinamis
(`Tambah Teman` → `Permintaan Terkirim`/batalkan → `Terima`/`Tolak` → `Berteman` + hapus pertemanan), jumlah **teman** tampil sejajar
postingan/pengikut/mengikuti dan dapat diklik. `GET /api/users/search?q=` mencari nama atau `@username` (tanpa membedakan huruf besar/kecil,
potongan kata, wildcard di-escape), dipakai di tab **Pengguna** pada Komunitas dan grup **Pengguna** di pencarian cepat navbar. Notifikasi
`friend_request`/`friend_accept` muncul di lonceng. Daftar pengikut/mengikuti/teman: `GET /api/users/:username/{followers,following,friends}`;
ikuti/batalkan ikuti memakai optimistic UI. Endpoint pertemanan: `GET|POST /api/friends/requests`, `POST /api/friends/requests/:username/accept|reject`,
`DELETE /api/friends/requests/:username`, `DELETE /api/friends/:username`, `GET /api/friends/:username`.

**Akun saya (tahap 8):** halaman `#/akun` memakai banner penuh + avatar menumpuk (tombol Ganti/Hapus) dan tab **Profil** (bio dengan penghitung
`/300`, jenis kelamin, tempat/tanggal lahir), **Keamanan** (kata sandi minimal 8 karakter berisi huruf dan angka), **Sesi**, **Teman**, dan
**Riwayat Laporan**. Tab **Teman** menampilkan badge jumlah permintaan masuk. Halaman **Sesi** memperlihatkan waktu masuk, perangkat, hitung mundur
kedaluwarsa, serta tombol `Keluar` dan `Keluar dari semua perangkat`.

**Dashboard admin** (`#/admin`, hanya role admin): ringkasan (data GAPEKA, pengguna, postingan, komentar, laporan, grafik 14 hari, aktivitas terbaru, kirim pengumuman),
Laporan (status menunggu/diproses/selesai/ditolak + tindakan: hapus konten, beri peringatan, nonaktifkan akun penulis, catatan ke pelapor),
Postingan dan Komentar (hapus dengan alasan, pulihkan), Pengguna (cari, ubah role, nonaktifkan/aktifkan, peringatan, hapus akun dengan konfirmasi username), Audit log.
Semua tindakan admin tercatat di `audit_log`. Admin tidak dapat mengubah role/status atau menghapus akunnya sendiri.

**Keamanan unggahan:** berkas diterima di memori, divalidasi dengan benar-benar didekode (bukan dari nama/tipe kiriman klien), hanya JPEG/PNG/WebP/GIF (SVG ditolak),
maks. 8 MB per berkas dan 4 per postingan, dirotasi, diperkecil (maks. 1600 px), dikodekan ulang ke WebP sehingga metadata EXIF/GPS terbuang, dan disimpan dengan nama acak
di `server/uploads/` (di luar folder web). Content-Security-Policy ketat (`script-src 'self'`, tanpa skrip inline) mengurangi dampak XSS; seluruh teks pengguna dirender dengan `textContent`.
**Rate limit:** 10 postingan/jam, 30 komentar/10 menit, 20 laporan/hari, 20 unggahan profil/jam per pengguna.

**Variabel lingkungan tambahan:** `GAPEKA_UPLOADS` (default `server/uploads`).
**Backup:** salin `server/data/app.db` **dan** folder `server/uploads/` bersamaan (database merujuk nama berkas di folder itu).
**Endpoint:** GET/POST /api/posts, GET/PATCH/DELETE /api/posts/:id, PUT|DELETE /api/posts/:id/like|save, GET/POST /api/posts/:id/comments,
PATCH|DELETE /api/comments/:id, POST /api/reports, GET /api/reports/mine, GET /api/notifications(/count), POST /api/notifications/read,
GET /api/users/:username, PUT|DELETE /api/users/:username/follow, GET /api/users/active, GET|PATCH /api/profile, POST|DELETE /api/profile/avatar|banner,
dan /api/admin/* (dashboard, users, posts, comments, reports, announce, audit).
**Pengujian:** `npm test` (API, akun, komunitas + moderasi). Uji browser dijalankan dengan Playwright (skrip di luar paket).

**Belum ada (tahap berikutnya):** Peta Rute (menunggu data koordinat) serta like pada komentar (opsional di spesifikasi).

## Manajemen data GAPEKA di dashboard admin (tahap 6)
Dashboard Admin > **Data GAPEKA** (hanya admin):
- **Kereta & jadwal:** daftar dengan pencarian/filter, tambah, edit data, hapus (ketik nomor KA), dan **editor jadwal per stasiun** (tambah/hapus/urutkan baris, jenis berangkat/berhenti/lintas/berhenti tanpa jam/tidak tercantum).
  Validasi: stasiun harus ada, jam HH:MM, baris pertama = berangkat, terakhir = tiba, jam tidak pernah dikarang untuk jenis "tanpa jam"; lewat tengah malam dihitung otomatis; selisih waktu tidak wajar memunculkan peringatan.
  Kesalahan ditandai per baris. Jam berangkat/tiba, jumlah stasiun, dan DAOP/DIVRE yang dilalui **dihitung ulang otomatis** dari jadwal.
- **Stasiun:** tambah/edit/hapus (kode tidak dapat diubah; stasiun yang masih dilalui KA tidak dapat dihapus). Koordinat divalidasi (wilayah Indonesia). Mengubah wilayah stasiun memperbarui wilayah KA yang melewatinya.
- **Kategori:** tambah, ubah nama, hapus (ditolak bila masih dipakai).
- **Ekspor:** bundle JSON (semua data, dapat diimpor kembali), serta stasiun/kereta/jadwal dalam JSON atau CSV. Sel CSV berawalan `= + - @` diberi awalan `'` agar aman dibuka di Excel (dilepas otomatis saat impor).
- **Impor:** JSON, CSV (koma/titik koma), atau Excel `.xlsx`, jenis Stasiun / Kereta (boleh memuat `stops`) / Jadwal / Bundle. Alurnya **pratinjau dulu**: validasi tiap baris, deteksi duplikat (dalam berkas maupun terhadap database), ringkasan baru/diperbarui/tidak berubah/dilewati/gagal.
  Baru setelah "Terapkan" data ditulis, dalam satu transaksi (gagal = batal seluruhnya). Mode *upsert* atau *hanya tambah baru*. Baris tidak valid memblokir penerapan kecuali dicentang "lewati baris tidak valid". Laporan baris gagal dapat diunduh (CSV). Impor tidak dapat menghapus data.
- **Riwayat:** setiap impor (siapa, kapan, berkas, hasil, cadangan) dan setiap perubahan data (sebelum/sesudah, termasuk salinan KA yang dihapus) tersimpan di tabel `import_log` dan `change_log`.

**Penting (perubahan perilaku):** database jadwal `server/data/gapeka.db` kini bisa ditulis dan menjadi **sumber kebenaran** setelah admin mengedit.
- `npm run import` (benih dari `data/*.json`) **menolak berjalan** bila sudah ada riwayat perubahan, agar suntingan tidak hilang; gunakan `npm run import -- --force` hanya bila ingin mengulang dari awal. Database lama selalu dicadangkan dulu ke `server/data/backups/`.
- Sebelum setiap impor diterapkan, cadangan database otomatis dibuat di `server/data/backups/gapeka-<waktu>.db` (10 terakhir disimpan). **Restore:** hentikan server, salin berkas cadangan menjadi `server/data/gapeka.db`, jalankan lagi.
- Proses server harus punya izin tulis pada folder `server/data/`.
- Sesi pratinjau impor disimpan di memori (berlaku 30 menit, satu proses); jika server dimulai ulang, unggah ulang berkas.
- Stasiun yang baru dibuat baru tampil di daftar publik setelah dipakai pada jadwal sebuah KA.

**Endpoint admin (semua di bawah `/api/admin/data`):** `options`, `categories`, `stations`, `trains` (+ `PUT trains/:id/stops`), `export?entity=&format=`, `template?entity=`, `import/preview`, `import/commit`, `imports`, `imports/:id`, `imports/:id/errors.csv`, `changes`, `changes/:id`.
**Dependensi baru:** `exceljs` (membaca .xlsx). **Pengujian:** `npm test` kini mencakup `test/data.js` (CRUD, validasi, ekspor→impor tanpa perubahan, duplikat, backup, riwayat, skrip benih).

## Versioning GAPEKA (tahap 7 — UI kelola versi)
Data jadwal kini terikat ke **versi GAPEKA** (`gapeka_versions`, kolom `version_id` pada `trains`/`stops`/`train_areas`).
- **Pemilih versi** ada di setiap layar **Data GAPEKA** (hash menyimpan `&version=`), dan semua operasi CRUD/impor/ekspor dibatasi ke versi itu. Versi kosong/tidak dikenal diselesaikan ke versi **aktif**.
- Sub-tab **Versi GAPEKA** (`#/admin?tab=data&sub=versi`): daftar versi (status draf/aktif/arsip, masa berlaku, jumlah KA & jadwal), **buat**, **edit** (nama, status, `effective_from/to`, sumber, catatan), **aktifkan**, **salin** (clone seluruh jadwal ke versi kosong), dan **hapus** (hanya versi non-aktif yang masih kosong).
- **Hanya satu versi aktif**; mengaktifkan satu versi otomatis mengarsipkan yang lain. Versi aktif = data default di situs publik.
- ID KA unik global, jadi **salin versi** memberi sufiks `#V<versi>` pada ID yang bentrok dan menyimpan `legacy_train_id` untuk penelusuran.
- **Endpoint:** `GET /api/admin/versions`, `POST /api/admin/versions`, `PATCH /api/admin/versions/:id`, `POST /api/admin/versions/:id/activate`, `POST /api/admin/versions/:id/clone`, `DELETE /api/admin/versions/:id` (semua admin-only, tercatat di audit).
- **Pengujian:** `npm test` mencakup `test/admin-versions.js` (validasi, aktif/arsip tunggal, clone, batas hapus, isolasi data antar-versi, impor sadar-versi).

## Integrasi koordinat stasiun (tahap 7)
**Status data: belum ada koordinat nyata di database** (0 dari 550 stasiun di jadwal). Perangkat integrasinya sudah siap dan teruji, tetapi berkas sumber resmi (HUBNET Kemenhub / BIG) harus diunduh dari luar sandbox pengembangan; jangan mengisi koordinat dengan cara lain.

**Sumber:** HUBNET Kemenhub dataset 424 (utama; kolom `kodkod`, `namobj`, `lat`, `lon`, `daop_divre`, `kabkot`, `prov`, `stat_ops`, WGS84) dan BIG layer RBI 430 (pembanding; `KODKOD`, `NAMOBJ`, geometri titik; koordinat Web Mercator dikonversi otomatis).
Tombol JSON/EXCEL di HUBNET berupa JavaScript, jadi berkas diunduh lewat browser. Untuk BIG, alamat kueri standar ArcGIS REST (belum diuji dari sini):
`https://geoservices.big.go.id/rbi/rest/services/BASEMAP/Rupabumi_Indonesia/MapServer/430/query?where=1%3D1&outFields=*&outSR=4326&f=json` (maks. 1.000 data per permintaan; gunakan `resultOffset` bila lebih).
OpenStreetMap dapat dipakai sebagai pembanding lewat ekspor GeoJSON/CSV (mis. Overpass Turbo); pengambilan massal otomatis tidak dilakukan.
Format yang dibaca: JSON daftar, hasil kueri ArcGIS, GeoJSON, CSV (koma/titik koma, desimal koma), Excel.

**Cara kerja pencocokan (prinsip: tidak pernah mengarang koordinat):**
1. Utama: **kode stasiun**, lalu nama divalidasi (mis. kode CIT = "Cikarang" di sumber tetapi "Cibitung" di jadwal → *code_name_conflict*, tidak diterapkan).
2. Bila kode tidak ada: nama persis yang unik + validasi kab/kota atau provinsi; tanpa validasi → hanya kandidat.
3. Pemeriksaan silang tiap koordinat: valid & di Indonesia (lintang/bujur tertukar, nol, kosong, di luar negeri ditolak), di dalam kotak pulau, tidak jauh (>100 km) dari stasiun tetangga pada rute GAPEKA, selisih dengan sumber pembanding (>500 m = konflik), kode ganda di sumber, dan konflik dengan koordinat yang sudah ada.
4. Status: `auto_verified` (dua sumber cocok ≤300 m), `auto` (satu sumber, lolos cek), `review` (kandidat saja, **tidak** ditulis), `invalid`, `not_found`, lalu keputusan manusia `confirmed` / `manual` / `rejected`. Status otomatis **belum berarti benar**; peta nanti menandainya "belum diverifikasi".
5. Tidak membuat stasiun baru (data sumber yang tidak cocok hanya dilaporkan), tidak menghapus stasiun, tidak menyentuh jadwal/rute GAPEKA, dan tidak menimpa `confirmed`/`manual`/`rejected`.
6. Jejak audit: setiap kandidat dari setiap sumber tersimpan (`coord_candidates`), tiap proses tercatat (`coord_runs`: sumber, berkas, SHA-256, hasil, cadangan), tiap perubahan masuk `change_log`; kolom stasiun `coord_source/ref/method/flags/status/updated_at`.

**Menjalankan:**
- *Dashboard:* Admin > Data GAPEKA > **Koordinat**: unggah sumber utama (+ pembanding) → *Periksa* (dry-run, tidak mengubah data) → unduh laporan CSV → *Terapkan* (cadangan database otomatis) → tinjau antrean (terima kandidat, isi manual, tandai benar/tidak ada, tautan OSM untuk verifikasi visual).
- *CLI:* `npm run coords -- --primary hubnet.json --compare big.json` (dry-run + laporan di `server/data/coords-report-*`), tambahkan `--apply` untuk menulis.
- *Laporan:* `laporan.md` (ringkasan jumlah cocok / perlu pemeriksaan), `ringkasan.json`, `all|review|invalid|not_found|source_only|issues.csv`.
**Pengujian:** `test/coords.js` (aturan pencocokan, format sumber, perlindungan data) dan `test/coords-admin.js` (endpoint, hak akses, tinjauan). Seluruh koordinat di tes adalah data buatan khusus uji, tidak pernah tersimpan di proyek.
