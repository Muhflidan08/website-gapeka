# Catatan Data GAPEKA 2026 — hasil ekstraksi tahap 1

Dihasilkan otomatis oleh `tools/build.py`. Angka rinci ada di `data/_report.json`.

Status pemeriksaan (audit repo, 2026-12-06): catatan ini masih relevan dengan data/kode saat ini. Angka di bawah mengacu pada hasil ekstraksi di `data/_report.json`; jangan dianggap berubah kecuali ekstraksi/validasi ulang dijalankan.

## Yang sudah diverifikasi
- 3.165 perjalanan (nomor KA) terekstrak: Jawa 2.631, Sumbagut 158, Sumbar 58, Sumbagsel 318
  (nomor berpasangan seperti 42-43 dipecah menjadi KA terpisah).
- Semua 2.829 baris Lampiran IV (`Rekap_Semua_Jadwal`) cocok persis dengan jam berangkat dan tiba hasil ekstraksi.
- Urutan stasiun dipulihkan dari tata letak kolom dokumen; seluruh blok jadwal bersifat kronologis (maks. 1x lewat tengah malam).
- Penanda hari berikutnya "(+1)" di Sumbagsel cocok dengan perhitungan lewat-tengah-malam (0 selisih).
- Kode stasiun tidak bentrok nama (0 collision).

## Data yang belum lengkap (perlu diperiksa)
1. **DAOP/DIVRE stasiun** (diperbarui setelah daftar kedua `daftar_stasiun_kereta_api_aktif_di_indonesia.md`):
   dari 550 kode stasiun di jadwal, 458 sudah punya wilayah dan 92 belum (sebelumnya 330). Aturan pencocokan:
   kode sama dan nama sama dengan yang tertulis di jadwal (435); kode sama dengan ejaan nama sedikit berbeda,
   kemiripan >= 0,85 (13); nama sama tetapi kode berbeda dan unik (11, ditandai `area_match`).
   30 kode ditolak karena nama berbeda total (mis. CIT = Cibitung di jadwal tetapi Cikarang di daftar; TG = Tegal vs Tanggul);
   daftarnya ada di `_report.json` -> `code_conflicts`. Gundih (GD) dan Wlingi (WLG) wilayahnya bertentangan antar-daftar
   sehingga dikosongkan (`area_candidates_conflict`). 92 sisanya (mayoritas Sumatera bagian selatan) ada di `still_unmapped`.
2. **Divre III dan IV**: daftar pertama menggabungkannya (`DIVRE3/4`, 4 stasiun masih berstatus ini); daftar kedua memisahkan tetapi hanya mencantumkan 4 stasiun Divre III, jadi pembagian Divre III/IV belum bisa dianggap lengkap.
3. **Koordinat (lat/lon)** belum ada di database jadwal (0 dari 550 stasiun di jadwal). Peta rute geografis belum bisa dibuat.
   Tooling integrasi/validasi koordinat sudah ada (tahap 7, `npm run coords` / Admin > Data GAPEKA > Koordinat), tetapi koordinat
   hanya boleh diisi dari sumber resmi (mis. HUBNET Kemenhub/BIG) melalui proses dry-run + review; jangan diisi perkiraan.
   Tampilan daftar stasiun/diagram urutan rute tetap bisa tanpa koordinat.
4. **Hari operasi / periode fakultatif**: tidak tercantum di dokumen, hanya penanda Reguler/Fakultatif.
   `operating_days.json` belum dibuat.
5. **Stasiun tanpa jam**: 9.868 pemberhentian bertanda "berhenti tanpa jam" (commuter/lokal Sumbar, "Berh Sb"),
   disimpan sebagai `stop_unscheduled`, tanpa jam perkiraan. 2 baris `unknown` dan 34 flag `jam_tidak_tercantum`.
6. KA dinas lokomotif/rangkaian hanya punya stasiun awal dan akhir (sesuai sumber).
7. KA U122F (Sumbagut) hanya punya jam awal-akhir (sesuai catatan sumber).
8. Beberapa baris Jawa menyisipkan catatan persilangan di baris stasiun; nama stasiunnya dipulihkan dari kode,
   catatan asli disimpan di `note`.
9. 58 stasiun di daftar tidak muncul di jadwal (mis. MRT/LRT/Whoosh/Sulawesi) — tetap disimpan dengan `in_schedules:false`.
10. Jam dengan detik pada Sumbagut (mis. 15:41:30) dibulatkan ke menit; teks asli tersimpan di `raw`.

11. **KA yang hanya melintas di Jawa**: dokumen Jawa tidak mencantumkan stasiun yang dilewati langsung (Ls), hanya stasiun
   awal, pemberhentian, dan akhir. Karena itu detail stasiun di Jawa hanya bisa menampilkan KA yang berhenti atau berangkat/tiba
   di situ; waktu lintas hanya tersedia untuk Sumatera (5.085 baris `pass`). Contoh: KA 14 Argo Lawu di dokumen tidak mencantumkan
   Jatinegara, jadi contoh 20:43/20:45 di prompt tidak bisa dibuktikan dari sumber.

## Pemetaan kategori (keputusan saya, bisa diubah)
Kategori: `jarak_jauh`, `commuter`, `lokal` (Ekonomi Lokal/KRD/Perkotaan/Feeder), `bandara`, `barang`, `dinas`.
Fakultatif adalah penanda terpisah (`facultative`), bukan kategori. Teks kelas asli tetap ada di `kelas_raw`.
