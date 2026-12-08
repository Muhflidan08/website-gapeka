#!/usr/bin/env node
/**
 * Isi data wilayah (DAOP/DIVRE + Kabupaten/Kota) untuk 92 stasiun GAPEKA 2026
 * yang sebelumnya kosong, berdasarkan daftar hasil verifikasi manual.
 *
 * Sumber nilai ada di tabel DATA di bawah (audit trail di git).
 *
 * Pemakaian:
 *   node tools/stations_area_fill.js            # dry-run: cetak rencana, tidak menulis
 *   node tools/stations_area_fill.js --apply    # tulis ke data/stations.json + server/data/gapeka.db
 *   node tools/stations_area_fill.js --apply --json-only
 *
 * Sifat: idempoten (dijalankan dua kali tidak mengubah apa-apa lagi).
 *
 * Yang diubah per stasiun: area, island (diturunkan dari constants.AREAS), kab_kota,
 * area_source='admin' (verifikasi manual).
 * provinsi, name, code, lat, lon, in_schedules, in_master_list, master_code TIDAK disentuh.
 * Khusus GD (Gundih): area_source='daftar_1', area_match='kode' dipertahankan, dan flag
 * area_candidates_conflict dibersihkan karena konflik DAOP4 vs DAOP6 sudah diputuskan (DAOP4).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.GAPEKA_DATA || path.join(ROOT, 'data');
const JSON_PATH = path.join(DATA_DIR, 'stations.json');
const DB_PATH = process.env.GAPEKA_DB || path.join(ROOT, 'server', 'data', 'gapeka.db');
const { AREAS } = require(path.join(ROOT, 'server', 'src', 'constants'));

// code|area|kabupaten/kota   (nama stasiun diverifikasi terhadap JSON & DB, tidak ditulis)
const DATA = `
BOP|DAOP1|Kota Bogor
CGB|DAOP1|Kabupaten Bogor
CS|DAOP1|Kabupaten Bogor
CSA|DAOP1|Kabupaten Sukabumi
JIS|DAOP1|Kota Administrasi Jakarta Utara
JTK|DAOP1|Kabupaten Tangerang
KE|DAOP1|Kabupaten Sukabumi
KRI|DAOP1|Kota Bekasi
MSG|DAOP1|Kabupaten Bogor
MTR|DAOP1|Kota Administrasi Jakarta Timur
PDRG|DAOP1|Kabupaten Bogor
SUDB|DAOP1|Kota Administrasi Jakarta Pusat
UI|DAOP1|Kota Depok
UP|DAOP1|Kota Administrasi Jakarta Selatan
PSJ|DAOP2|Kabupaten Garut
WNR|DAOP2|Kabupaten Garut
DPL|DAOP4|Kabupaten Blora
WDU|DAOP4|Kabupaten Blora
YIA|DAOP6|Kabupaten Kulon Progo
IDO|DAOP8|Kabupaten Gresik
BDW|DAOP3|Kabupaten Cirebon
CKM|DAOP3|Kabupaten Subang
CLH|DAOP3|Kabupaten Indramayu
CRA|DAOP3|Kabupaten Subang
CO|DAOP4|Kabupaten Pemalang
GM|DAOP5|Kabupaten Cilacap
GD|DAOP4|Kabupaten Grobogan
KRL|DAOP5|Kabupaten Cilacap
KMR|DAOP6|Kabupaten Karanganyar
KTM|DAOP3|Kabupaten Indramayu
KSB|DAOP8|Kabupaten Blitar
PTA|DAOP4|Kabupaten Pemalang
SKP|DAOP5|Kabupaten Cilacap
SD|DAOP4|Kabupaten Tegal
TIS|DAOP3|Kabupaten Indramayu
BSG|DIVRE1|Kabupaten Langkat
BUU|DIVRE1|Kabupaten Asahan
DMR|DIVRE1|Kabupaten Simalungun
GBA|DIVRE1|Kabupaten Langkat
LBU|DIVRE1|Kota Medan
PBD|DIVRE1|Kabupaten Langkat
PUB|DIVRE1|Kota Medan
RAPB|DIVRE1|Kabupaten Labuhanbatu
SBT|DIVRE1|Kabupaten Langkat
TPU|DIVRE1|Kabupaten Langkat
TAS|DIVRE1|Kabupaten Langkat
TPP|DIVRE1|Kota Medan
CPH|DIVRE2|Kota Pariaman
KAJ|DIVRE2|Kota Padang
PRU|DIVRE2|Kabupaten Padang Pariaman
IMA|DIVRE2|Kota Padang
BIB|DIVRE3|Kabupaten Muara Enim
BTI|DIVRE4|Kabupaten Lampung Selatan
BGM|DIVRE3|Kabupaten Lahat
CMS|DIVRE4|Kabupaten Lampung Utara
CEP|DIVRE4|Kabupaten Lampung Utara
GR|DIVRE4|Kota Bandar Lampung
GDR|DIVRE4|Kabupaten Lampung Selatan
GLB|DIVRE3|Kabupaten Muara Enim
GNM|DIVRE3|Kabupaten Muara Enim
HJP|DIVRE4|Kabupaten Lampung Tengah
KAG|DIVRE4|Kabupaten Lampung Utara
KED|DIVRE3|Kabupaten Muara Enim
KOP|DIVRE3|Kabupaten Rejang Lebong
KAS|DIVRE3|Kota Palembang
LAR|DIVRE4|Kota Bandar Lampung
LEB|DIVRE3|Kabupaten Muara Enim
MRP|DIVRE3|Kabupaten Lahat
MRL|DIVRE3|Kabupaten Muara Enim
MSL|DIVRE3|Kabupaten Empat Lawang
MLI|DIVRE3|Kabupaten Lahat
NRU|DIVRE3|Kabupaten Muara Enim
PYK|DIVRE3|Kabupaten Ogan Ilir
PNG|DIVRE3|Kabupaten Muara Enim
PNM|DIVRE3|Kota Prabumulih
POSIDR|DIVRE3|Kabupaten Ogan Ilir
PBRX5|DIVRE3|Kota Prabumulih
PBRX6|DIVRE3|Kota Prabumulih
RJS|DIVRE4|Kabupaten Lampung Selatan
RGS|DIVRE4|Kabupaten Lampung Tengah
SNA|DIVRE3|Kabupaten Lahat
SDN|DIVRE3|Kabupaten Muara Enim
SIG|DIVRE3|Kabupaten Ogan Ilir
SCT|DIVRE3|Kabupaten Lahat
SKN|DIVRE4|Kota Bandar Lampung
SUA|DIVRE3|Kabupaten Lahat
SLS|DIVRE4|Kabupaten Lampung Tengah
TMB|DIVRE3|Kabupaten Muara Enim
TI|DIVRE3|Kabupaten Empat Lawang
UJM|DIVRE3|Kabupaten Muara Enim
AKN|DIVRE1|Kabupaten Labuhanbatu
DNB|DIVRE1|Kabupaten Labuhanbatu
`.trim().split('\n').map((l) => {
  const [code, area, kab] = l.split('|');
  return { code: code.trim(), area: area.trim(), kab_kota: kab.trim() };
});

const APPLY = process.argv.includes('--apply');
const JSON_ONLY = process.argv.includes('--json-only');

// ---- 1. target nilai per stasiun
// Sumber provenance: 91 stasiun tidak tercantum di daftar master -> 'admin' (verifikasi manual).
// GD (Gundih) sudah tercantum di master via kode; konflik daftar_1 (DAOP4) vs daftar_2 (DAOP6)
// diputuskan DAOP4, jadi provenance-nya 'daftar_1' dan area_match='kode' dipertahankan.
const PROVENANCE = { GD: { area_source: 'daftar_1', area_match: 'kode' } };
const plan = DATA.map((r) => {
  const isl = AREAS[r.area];
  if (!isl) throw new Error('Area tidak dikenal: ' + r.area + ' (' + r.code + ')');
  const pv = PROVENANCE[r.code] || { area_source: 'admin', area_match: null };
  return { ...r, ...pv, island: isl[1] };
});

// ---- 2. baca JSON, hitung diff
const json = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
const byCode = new Map(json.map((s) => [s.code, s]));
const missing = plan.filter((p) => !byCode.has(p.code));
if (missing.length) throw new Error('Kode tidak ada di stations.json: ' + missing.map((m) => m.code).join(','));

const FIELDS = ['area', 'island', 'kab_kota', 'area_source', 'area_match'];
const changes = [];
for (const p of plan) {
  const s = byCode.get(p.code);
  const before = {}; const after = {};
  for (const f of FIELDS) { before[f] = s[f] ?? null; after[f] = s[f] ?? null; }
  after.area = p.area; after.island = p.island; after.kab_kota = p.kab_kota;
  after.area_source = p.area_source; after.area_match = p.area_match;
  const diff = FIELDS.filter((f) => (before[f] ?? null) !== (after[f] ?? null));
  const flagsChanged = p.code === 'GD' && s.area_candidates_conflict;
  if (diff.length || flagsChanged) changes.push({ code: p.code, name: s.name, before, after, diff, flagsChanged });
}

console.log('MODE:', APPLY ? 'APPLY' : 'DRY-RUN');
console.log('Entri sumber:', plan.length, '| baris berubah:', changes.length, '| dilewati (sudah sesuai):', plan.length - changes.length);
console.log('\n--- RENCANA PER STASIUN ---');
for (const c of changes) {
  console.log(c.code.padEnd(7), String(c.name).slice(0, 34).padEnd(35),
    'area=' + (c.before.area || '(kosong)') + '->' + c.after.area,
    '| kab=' + (c.before.kab_kota || '(kosong)') + '->' + c.after.kab_kota,
    c.flagsChanged ? '| flag konflik dibersihkan' : '');
}

// ---- 3. validasi terhadap DB (nama, area, jumlah KA) sebelum menulis
const Database = require(path.join(ROOT, 'server', 'node_modules', 'better-sqlite3'));
const db = new Database(DB_PATH, { readonly: !APPLY });
const problems = [];
for (const p of plan) {
  const s = db.prepare('SELECT id,name FROM stations WHERE code=?').get(p.code);
  if (!s) { problems.push(p.code + ': tidak ada di DB'); continue; }
  const row = json.find((x) => x.code === p.code);
  if (row.name !== s.name) problems.push(p.code + ': nama JSON/DB beda (' + row.name + ' / ' + s.name + ')');
}
if (problems.length) { console.error('\nMASALAH:', problems); process.exit(1); }

if (!APPLY) {
  console.log('\nDRY-RUN selesai. Tidak ada file yang ditulis. Jalankan dengan --apply untuk menerapkan.');
  db.close();
  process.exit(0);
}

// Serialisasi meniru Python json.dumps(..., ensure_ascii=False) yang dipakai tools/build.py,
// agar skrip ini tidak mengubah format/whitespace file data.
function pyJSON(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(pyJSON).join(', ') + ']';
  return '{' + Object.keys(v).filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ': ' + pyJSON(v[k])).join(', ') + '}';
}

// ---- 4. tulis JSON (hanya area/island/kab_kota/area_source; in_master_list tidak disentuh)
for (const p of plan) {
  const s = byCode.get(p.code);
  s.area = p.area; s.island = p.island; s.kab_kota = p.kab_kota;
  s.area_source = p.area_source;
  if (p.area_match) s.area_match = p.area_match;
  if (p.code === 'GD') s.area_candidates_conflict = null;
}
fs.writeFileSync(JSON_PATH, pyJSON(json), 'utf8');
console.log('\nstations.json ditulis:', JSON_PATH);

if (JSON_ONLY) { db.close(); process.exit(0); }
db.close();

// ---- 5. tulis DB lewat dataops.saveStation (validasi + recompute + change_log)
const { open } = require(path.join(ROOT, 'server', 'src', 'db'));
const D = require(path.join(ROOT, 'server', 'src', 'dataops'));
const dbw = open();
const results = { updated: 0, unchanged: 0 };
dbw.transaction(() => {
  for (const p of plan) {
    const cur = D.stationRow(dbw, p.code);
    if (cur.area === p.area && cur.island === p.island && cur.kab_kota === p.kab_kota) { results.unchanged++; continue; }
    D.saveStation(dbw, { id: null, username: 'station-area-fill' }, {
      code: p.code, name: cur.name, area: p.area, island: p.island,
      kab_kota: p.kab_kota, provinsi: cur.provinsi, lat: cur.lat, lon: cur.lon,
    }, { source: 'import' });
    results.updated++;
  }
  // flag konflik GD
  const gd = dbw.prepare('SELECT data_flags FROM stations WHERE code=?').get('GD');
  if (gd && gd.data_flags) {
    const f = JSON.parse(gd.data_flags);
    if (f.area_candidates_conflict) { delete f.area_candidates_conflict; dbw.prepare('UPDATE stations SET data_flags=? WHERE code=?').run(Object.keys(f).length ? JSON.stringify(f) : null, 'GD'); }
  }
  // segarkan turunan semua KA yang menyentuh 92 stasiun
  const ids = new Set();
  const q = dbw.prepare('SELECT DISTINCT train_id FROM stops WHERE station_id=?');
  for (const p of plan) for (const r of q.all('STN-' + p.code)) ids.add(r.train_id);
  for (const id of ids) D.recomputeTrain(dbw, id);
  // pulihkan provenance: saveStation selalu menyetel in_master_list=1 & area_source dari
  // perbandingan area. Nilai sebenarnya diambil dari stations.json (sumber kebenaran).
  const upProv = dbw.prepare('UPDATE stations SET in_master_list=?, area_source=?, area_match=?, master_code=? WHERE code=?');
  for (const p of plan) {
    const s = byCode.get(p.code);
    upProv.run(s.in_master_list ? 1 : 0, p.area_source, p.area_match, s.master_code ?? null, p.code);
  }
  dbw.prepare("UPDATE meta SET value=? WHERE key='imported_at'").run(new Date().toISOString());
})();
const left = dbw.prepare('SELECT COUNT(*) c FROM stations WHERE in_schedules=1 AND area IS NULL').get().c;
console.log('DB: diperbarui', results.updated, '| sudah sesuai', results.unchanged, '| sisa area kosong (dalam jadwal):', left);
dbw.close();
