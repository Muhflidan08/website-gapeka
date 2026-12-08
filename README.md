# GAPEKA 2026 Railway Information System

```
gapeka/
  data/        JSON hasil ekstraksi (trains, stations, schedules, routes, ...), _report.json
  tools/       parser dokumen sumber -> JSON (parse_*.py, build.py, crosscheck.py)
  server/      backend Node.js + Express + SQLite (better-sqlite3)
    src/db/schema.sql, import.js     skema dan importer
    src/routes/                      trains, stations, meta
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
npm test           # menjalankan seluruh pengujian Node (smoke, auth, community, data, coords, coords-admin, routes)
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
`npm test` menjalankan: `node test/smoke.js && node test/auth.js && node test/community.js && node test/data.js && node test/coords.js && node test/coords-admin.js && node test/routes.js && node test/migrate.js && node test/versioning-migration.js`.
Pengujian ini memakai database sementara sesuai implementasi test (bukan `gapeka.db`/`app.db` produksi). Pastikan dependensi sudah terpasang (`npm install`) dan Node.js LTS tersedia.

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
- `GET /api/trains?q&category&class&area&region&origin&dest&station&mode=stop|pass&facultative=0|1&sort=name|no|dep|arr&order&page&limit`
- `GET /api/trains/:id` (id mis. `JAWA:14`, URL-encode)
- `GET /api/stations?q&area&island&unmapped=1&train&page&limit`
- `GET /api/stations/:code` (KA dikelompokkan per kategori; berhenti vs melintas; `?dinas=1` untuk menyertakan KA dinas)

Akun/favorit (butuh sesi; mutasi butuh header `X-Requested-With: gapeka`):
- `POST /api/auth/register|login|logout|forgot|reset|password`, `GET/PATCH /api/auth/me`
- `GET /api/favorites`, `GET /api/favorites/ids`, `PUT|DELETE /api/favorites/:kind/:ref` (`kind = train|station`)

Komunitas/moderasi:
- `GET/POST /api/posts`, `GET/PATCH/DELETE /api/posts/:id`, `PUT|DELETE /api/posts/:id/like|save`, `GET/POST /api/posts/:id/comments`
- `PATCH|DELETE /api/comments/:id`, `POST /api/reports`, `GET /api/reports/mine`
- `GET /api/notifications` (+ `/count`), `POST /api/notifications/read`
- `GET /api/users/:username`, `PUT|DELETE /api/users/:username/follow`, `GET /api/users/active`
- `GET|PATCH /api/profile`, `POST|DELETE /api/profile/avatar|banner`
- Admin: `/api/admin/*` (dashboard, users, posts, comments, reports, announce, audit) dan `/api/admin/data/*` (CRUD data, impor/ekspor, riwayat, koordinat)

Catatan: rute di atas adalah ringkasan; detail perilaku/parameter mengikuti kode di `server/src/routes/*.js`.

### Fallback API & SPA
- Path `/api/...` yang ada tetapi **metodenya salah** dibalas `405` + header `Allow` (Express 5 tidak punya penanganan 405 bawaan). Sebelumnya semua kasus ini jatuh ke `404 "Endpoint tidak ditemukan"`. Catatan: pada grup yang router-nya memasang `requireAuth`/`requireRole` di level router (`/api/admin`, `/api/reports`, `/api/notifications`, `/api/comments`), permintaan tanpa sesi/izin yang memadai tetap dibalas `401/403` lebih dulu; `405` muncul setelah pemeriksaan akses lolos.
- Path `/api/...` yang memang tidak ada tetap `404 { error: "Endpoint tidak ditemukan" }`; di luar `NODE_ENV=production` responsnya ditambah `method`, `path`, dan `hints` (rute terdekat dalam grup yang sama) untuk mempermudah debug.
- `/favicon.ico` dibalas `204`, dan deep link non-API tanpa ekstensi (mis. `/komunitas`, `/u/<username>`) disajikan `index.html` (SPA). Aset yang hilang seperti `/js/nope.js` tetap `404`.
- `GET /api` mengelompokkan endpoint per prefix; satu baris per path dengan daftar metode yang didukung.

## Frontend (tahap 3+)
Halaman: Beranda `#/`, Jadwal `#/jadwal` (filter/pencarian/sort/paginasi, tampilan List/Card/Table; filter disimpan di URL),
Detail KA `#/kereta/<id>`, Daftar Stasiun `#/stasiun`, Detail Stasiun `#/stasiun/<kode>`, Tentang `#/tentang`, Panduan `#/panduan`,
Komunitas `#/komunitas`, Favorit `#/favorit`, Masuk/Daftar/Lupa sandi/Reset `#/masuk`, `#/daftar`, `#/lupa`, `#/reset`,
Pengaturan akun `#/akun`, Notifikasi `#/notifikasi`, Profil publik `#/u/<username>`, Dashboard admin `#/admin`, dan 404.
Tema terang adalah default (gelap tersedia lewat tombol ☾/☀, disimpan di perangkat), responsif, skeleton loading, empty/error state,
autocomplete pencarian cepat (keyboard), riwayat pencarian, dan pemilih versi GAPEKA read-only di navbar.

**Navigasi:** navbar hanya memuat Beranda, Jadwal, Stasiun, dan Komunitas. `Tentang`, `Panduan`, dan `Favorit` pindah ke
dropdown menu di sisi kanan: pengguna masuk melihat *Profil saya · Pengaturan akun · Favorit · Panduan · Tentang · Keluar*
(tombol admin disisipkan sebelum pemisah untuk akun admin), sedangkan tamu mendapat tombol **Masuk** plus ikon menu berisi
*Tentang* dan *Panduan*.

**Design system (redesign UI):** `web/css/style.css` memakai token CSS (`--bg`, `--surface`, `--primary` #0066cc, `--ink` navy, radius 12–16, shadow halus),
dua fonta self-host di `web/fonts/` (Inter untuk teks, Plus Jakarta Sans untuk judul), dan tetap berjalan di bawah CSP ketat (tanpa CDN/aset eksternal).
Gambar hero/section disimpan lokal di `web/img/` (versi web dioptimalkan dari foto sumber). Semua kelas komponen lama dipertahankan agar admin,
komunitas, autentikasi, dan favorit tidak berubah perilaku. Offset lompat-an dalam halaman diatur lewat token `--anchor-gap` (menyesuaikan tinggi
navbar sticky per breakpoint), sehingga judul bagian tidak tertutup navbar.

Menu Peta Rute dan Journey Planner belum ada karena fiturnya belum dibangun.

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
- Lupa/reset sandi: token sekali pakai, berlaku 1 jam, mencabut semua sesi. **Belum ada pengiriman email**: tautan reset dicetak di log server
  (`src/mailer.js`). Ganti dengan SMTP/penyedia email sebelum produksi. Verifikasi email belum diterapkan.
- Variabel lingkungan: `PORT`, `GAPEKA_DB`, `GAPEKA_APPDB`, `NODE_ENV`, `TRUST_PROXY`, `PUBLIC_URL`, `GAPEKA_UPLOADS`, `GAPEKA_SESSION_HOURS`.
- Endpoint: POST /api/auth/register|login|logout|forgot|reset|password|logout-all, GET/PATCH /api/auth/me, GET /api/auth/session,
  GET /api/favorites, GET /api/favorites/ids, PUT|DELETE /api/favorites/:kind/:ref (kind = train|station).
- Frontend: `#/masuk`, `#/daftar`, `#/lupa`, `#/reset`, `#/favorit`, `#/akun`; tombol ♡ pada jadwal, detail KA, daftar dan detail stasiun.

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

**Belum ada (tahap berikutnya):** Peta Rute, Journey Planner, verifikasi email dan pengiriman email sungguhan, like pada komentar (opsional di spesifikasi), serta versioning GAPEKA lintas tahun.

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
