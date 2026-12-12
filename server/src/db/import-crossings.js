// Import the crossing/penyusulan dataset (data-persilangan/*.jsonl) into the standalone
// crossing_events table.  Usage: npm run import:crossings
//
// The dataset is authoritative and independent from the scheduled stops, so this importer only ever
// writes to crossing_events (upsert by event id). It never touches stations, trains or stops, which
// makes it safe to run against a live database and to re-run at any time.
const fs = require('fs');
const path = require('path');
const { open, DB_PATH } = require('./index');
const DATA = process.env.GAPEKA_CROSSINGS || path.join(__dirname, '..', '..', '..', 'data-persilangan');
const FILE = 'persilangan_ka_gapeka_jawa_2026.jsonl';
const VERSION = process.env.GAPEKA_VERSION || '2026';

const readEvents = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  return text.split(/\r?\n/).filter((l) => l.trim()).map((l, i) => {
    try { return JSON.parse(l); } catch (e) { throw new Error(`Baris ${i + 1} bukan JSON yang sah: ${e.message}`); }
  });
};
// The source uses HH:MM:SS (a few end in :30). Keep it verbatim; only trim.
const tm = (v) => (v == null || v === '' ? null : String(v));
const int = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));

function importCrossings(db, events, { version = VERSION } = {}) {
  const up = db.prepare(`INSERT INTO crossing_events
    (id,jenis,station_code,station_name,
     a_no,a_name,a_relasi,a_role,a_status,a_arr,a_dep,a_ref,a_day,a_seq,a_page,a_qual,a_found,
     b_no,b_name,b_relasi,b_role,b_status,b_arr,b_dep,b_ref,b_day,b_seq,b_page,b_qual,b_found,
     gap_minutes,verify,summary,sources,version_id,dataset)
    VALUES (@id,@jenis,@station_code,@station_name,
     @a_no,@a_name,@a_relasi,@a_role,@a_status,@a_arr,@a_dep,@a_ref,@a_day,@a_seq,@a_page,@a_qual,@a_found,
     @b_no,@b_name,@b_relasi,@b_role,@b_status,@b_arr,@b_dep,@b_ref,@b_day,@b_seq,@b_page,@b_qual,@b_found,
     @gap_minutes,@verify,@summary,@sources,@version_id,@dataset)
    ON CONFLICT(id) DO UPDATE SET
      jenis=excluded.jenis, station_code=excluded.station_code, station_name=excluded.station_name,
      a_no=excluded.a_no, a_name=excluded.a_name, a_relasi=excluded.a_relasi, a_role=excluded.a_role, a_status=excluded.a_status,
      a_arr=excluded.a_arr, a_dep=excluded.a_dep, a_ref=excluded.a_ref, a_day=excluded.a_day, a_seq=excluded.a_seq,
      a_page=excluded.a_page, a_qual=excluded.a_qual, a_found=excluded.a_found,
      b_no=excluded.b_no, b_name=excluded.b_name, b_relasi=excluded.b_relasi, b_role=excluded.b_role, b_status=excluded.b_status,
      b_arr=excluded.b_arr, b_dep=excluded.b_dep, b_ref=excluded.b_ref, b_day=excluded.b_day, b_seq=excluded.b_seq,
      b_page=excluded.b_page, b_qual=excluded.b_qual, b_found=excluded.b_found,
      gap_minutes=excluded.gap_minutes, verify=excluded.verify, summary=excluded.summary, sources=excluded.sources,
      version_id=excluded.version_id, dataset=excluded.dataset, imported_at=datetime('now')`);
  let n = 0;
  db.transaction(() => {
    for (const e of events) {
      if (!e || !e.id || !e.jenis || !e.stasiun || !Array.isArray(e.ka) || e.ka.length !== 2) {
        throw new Error('Peristiwa tanpa id/jenis/stasiun/dua blok KA: ' + JSON.stringify(e && e.id));
      }
      const [a, b] = e.ka;
      for (const blk of [a, b]) if (!blk || !blk.no_ka) throw new Error(`Peristiwa ${e.id} tidak memiliki no_ka pada salah satu blok.`);
      up.run({
        id: e.id, jenis: e.jenis, station_code: e.stasiun.kode, station_name: e.stasiun.nama ?? null,
        a_no: a.no_ka, a_name: a.nama_ka ?? null, a_relasi: a.relasi ?? null, a_role: a.peran ?? null, a_status: a.status_perhentian ?? null,
        a_arr: tm(a.datang), a_dep: tm(a.berangkat), a_ref: tm(a.waktu_acuan), a_day: int(a.hari_ke),
        a_seq: int(a.no_urut_stasiun), a_page: int(a.halaman), a_qual: a.kualifikasi_asli ?? null,
        a_found: 'ditemukan_di_buku' in a ? (a.ditemukan_di_buku ? 1 : 0) : null,
        b_no: b.no_ka, b_name: b.nama_ka ?? null, b_relasi: b.relasi ?? null, b_role: b.peran ?? null, b_status: b.status_perhentian ?? null,
        b_arr: tm(b.datang), b_dep: tm(b.berangkat), b_ref: tm(b.waktu_acuan), b_day: int(b.hari_ke),
        b_seq: int(b.no_urut_stasiun), b_page: int(b.halaman), b_qual: b.kualifikasi_asli ?? null,
        b_found: 'ditemukan_di_buku' in b ? (b.ditemukan_di_buku ? 1 : 0) : null,
        gap_minutes: int(e.jarak_waktu_menit), verify: e.verifikasi || 'satu_arah', summary: e.ringkasan ?? null,
        sources: Array.isArray(e.sumber) ? JSON.stringify(e.sumber) : null,
        version_id: version, dataset: 'persilangan_ka_gapeka_jawa_2026',
      });
      n++;
    }
  })();
  return n;
}

module.exports = importCrossings;

if (require.main === module) {
  const file = path.join(DATA, FILE);
  if (!fs.existsSync(file)) { console.error('Berkas tidak ditemukan: ' + file); process.exit(1); }
  const events = readEvents(file);
  const db = open();          // writable open: schema.sql creates crossing_events if missing
  const n = importCrossings(db, events);
  const total = db.prepare('SELECT COUNT(*) c FROM crossing_events').get().c;
  const byJenis = db.prepare('SELECT jenis, COUNT(*) c FROM crossing_events GROUP BY jenis').all();
  const verified = db.prepare("SELECT COUNT(*) c FROM crossing_events WHERE verify='dua_arah_konsisten'").get().c;
  console.log(`DIIMPOR: ${n} peristiwa dari ${FILE}`);
  console.log({ total, byJenis, dua_arah_konsisten: verified });
  console.log('Database:', DB_PATH);
  db.close();
}
