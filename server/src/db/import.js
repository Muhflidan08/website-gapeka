// Import GAPEKA JSON (../data/*.json at project root) into SQLite.  Usage: npm run import
const fs = require('fs');
const path = require('path');
const { open, DB_PATH } = require('./index');
const DATA = process.env.GAPEKA_DATA || path.join(__dirname, '..', '..', '..', 'data');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
// Safety: once admins have edited data (or imported files), this seed script must not silently wipe their work.
const FORCE = process.argv.includes('--force');
if (fs.existsSync(DB_PATH)) {
  const Database = require('better-sqlite3');
  const cur = new Database(DB_PATH);
  let edits = 0;
  try { edits = cur.prepare('SELECT COUNT(*) c FROM change_log').get().c; } catch { /* old DB without history tables */ }
  cur.pragma('wal_checkpoint(TRUNCATE)'); cur.close();
  if (edits > 0 && !FORCE) {
    console.error(`DIBATALKAN: database berisi ${edits} catatan perubahan dari admin. Mengimpor ulang dari JSON akan menghapus seluruh suntingan tersebut.\n` +
      'Ekspor dulu dari dashboard admin (Data GAPEKA > Impor/Ekspor), atau jalankan dengan --force bila memang ingin mengulang dari awal.');
    process.exit(1);
  }
  const bdir = path.join(path.dirname(DB_PATH), 'backups'); fs.mkdirSync(bdir, { recursive: true });
  const bname = 'gapeka-before-import-' + new Date().toISOString().replace(/[:.]/g, '-') + '.db'; fs.copyFileSync(DB_PATH, path.join(bdir, bname));
  console.log('Cadangan database lama:', path.join(bdir, bname));
  fs.rmSync(DB_PATH, { force: true, maxRetries: 5, retryDelay: 100 });
}
for (const s of ['-wal', '-shm']) if (fs.existsSync(DB_PATH + s)) fs.rmSync(DB_PATH + s, { force: true, maxRetries: 5, retryDelay: 100 });
const db = open();
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
const cats = rd('train_categories.json'), stations = rd('stations.json'), trains = rd('trains.json'), sched = rd('schedules.json');
const J = (v) => (v == null ? null : JSON.stringify(v));
db.transaction(() => {
  const ic = db.prepare('INSERT INTO categories VALUES (?,?)');
  cats.forEach((c) => ic.run(c.id, c.name));
  const is = db.prepare(`INSERT INTO stations (id,code,name,area,island,kab_kota,provinsi,lat,lon,area_source,area_match,master_code,in_master_list,in_schedules,note_layanan,data_flags)
    VALUES (@id,@code,@name,@area,@island,@kab_kota,@provinsi,@lat,@lon,@area_source,@area_match,@master_code,@in_master_list,@in_schedules,@layanan_note,@data_flags)`);
  for (const s of stations) is.run({ ...s, provinsi: s.provinsi ?? null, area_source: s.area_source ?? null, area_match: s.area_match ?? null,
    master_code: s.master_code ?? null, layanan_note: s.layanan_note ?? null,
    in_master_list: s.in_master_list ? 1 : 0, in_schedules: s.in_schedules ? 1 : 0,
    data_flags: J({ code_conflict_with: s.code_conflict_with || undefined, area_candidates_conflict: s.area_candidates_conflict || undefined }) === '{}' ? null : J({ code_conflict_with: s.code_conflict_with || undefined, area_candidates_conflict: s.area_candidates_conflict || undefined }) });
  const stId = new Map(stations.map((s) => [s.id, 1]));
  const it = db.prepare(`INSERT INTO trains
    (id,no,name,relasi,source,region_doc,category,subcategory,class,facultative,operator,km,dep,arr,origin_station,dest_station,n_stops,pair_group,kelas_raw,jadwal_doc,unmapped_stations,version_id,legacy_train_id)
    VALUES (@id,@no,@name,@relasi,@source,@region_doc,@category,@subcategory,@class,@facultative,@operator,@km,@dep,@arr,@origin,@dest,@n_stops,@pair_group,@kelas_raw,@jadwal_doc,@unmapped,@version_id,@legacy_train_id)`);
  const ita = db.prepare('INSERT OR IGNORE INTO train_areas (train_id,area,version_id) VALUES (?,?,?)');
  const stationId = (code) => 'STN-' + code;
  for (const t of trains) {
    it.run({ id: t.id, no: t.no, name: t.name, relasi: t.relasi, source: t.source, region_doc: t.region_doc, category: t.category,
      subcategory: t.subcategory, class: t.class, facultative: t.facultative ? 1 : 0, operator: t.operator, km: t.km, dep: t.dep, arr: t.arr,
      origin: t.origin_code ? stationId(t.origin_code) : null, dest: t.dest_code ? stationId(t.dest_code) : null, n_stops: t.n_stops,
      pair_group: t.pair_group, kelas_raw: t.kelas_raw, jadwal_doc: t.jadwal_doc || t.jadwal_doc_pair || null, unmapped: J(t.areas_unmapped_stations),
      version_id: '2026', legacy_train_id: t.id });
    for (const a of t.areas) ita.run(t.id, a, '2026');
  }
  const ist = db.prepare('INSERT INTO stops (train_id,seq,station_id,arr,day_arr,dep,day_dep,kind,note,raw,flags,version_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  for (const s of sched) {
    if (!stId.has(s.station_id)) throw new Error('unknown station ' + s.station_id);
    ist.run(s.train_id, s.seq, s.station_id, s.arr, s.day_arr, s.dep, s.day_dep, s.kind, s.note, s.raw, s.flags && s.flags.length ? J(s.flags) : null, '2026');
  }
  db.prepare("INSERT OR IGNORE INTO gapeka_versions (id,name,status,source) VALUES ('2026','GAPEKA 2026','active','KP-DJKA 2026')").run();
  db.prepare('INSERT INTO meta VALUES (?,?)').run('imported_at', new Date().toISOString());
  db.prepare('INSERT INTO meta VALUES (?,?)').run('source', 'GAPEKA 2026 - KP-DJKA 116/117/118/119 Tahun 2026, berlaku 1 Desember 2026');
})();
const n = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
console.log({ stations: n('stations'), trains: n('trains'), stops: n('stops'), train_areas: n('train_areas') });
db.close();
