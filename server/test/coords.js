// Coordinate integration tests. ALL coordinates below are synthetic test fixtures (never stored in the project data).
const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
const C = require('../src/coords');
const mk = (code, name, lat, lon, extra = {}) => ({ code, name, island: 'Jawa', kab_kota: 'Kota Uji', provinsi: 'Provinsi Uji', area: 'DAOP1', in_schedules: 1, lat: lat ?? null, lon: lon ?? null, coord_status: null, ...extra });
const rec = (code, name, lat, lon, extra = {}) => ({ i: extra.i || 1, ref: extra.ref || '', code, name, lat, lon, ...(() => { const c = C.classifyCoord(lat, lon); return { ok: c.ok, issue: c.issue || null }; })(), daop: '', kabkot: extra.kabkot || '', prov: extra.prov || '', status: '' });
const src = (label, role, records) => ({ label, role, filename: label + '.json', format: 'json', sha256: 'x', records: records.map((r, i) => ({ ...r, i: i + 1 })) });
const run = (stations, prim, comp, neighbors) => C.buildCoordPlan({ stations, sources: [src('HUBNET', 'primary', prim), ...(comp ? [src('BIG', 'compare', comp)] : [])], neighbors: neighbors || new Map() });
const get = (p, code) => p.results.find((r) => r.code === code);
(async () => {
  // ---------- geo + parsing primitives
  assert(Math.abs(C.haversine({ lat: -6.2, lon: 106.8 }, { lat: -6.2, lon: 106.81 }) - 1105.6) < 3, 'haversine: 0.01deg lon at 6.2S = ~1105.6 m');
  const R = 6378137, fwd = (lat, lon) => ({ x: R * (lon * Math.PI / 180), y: R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) });
  const m = fwd(-7.25, 112.75), back = C.mercatorToWgs84(m.x, m.y); assert(Math.abs(back.lat + 7.25) < 1e-9 && Math.abs(back.lon - 112.75) < 1e-9, 'web mercator -> wgs84 roundtrip');
  assert.equal(C.classifyCoord(-6.2, 106.8).ok, true); assert.equal(C.classifyCoord(106.8, -6.2).issue, 'tertukar_lat_lon'); assert.equal(C.classifyCoord(48.8, 2.3).issue, 'luar_indonesia'); assert.equal(C.classifyCoord(0, 0).issue, 'nol'); assert.equal(C.classifyCoord(null, null).issue, 'kosong'); assert.equal(C.classifyCoord(NaN, 1).issue, 'bukan_angka');
  assert(C.nameCompat('Stasiun Gambir', 'GAMBIR').ok && C.nameCompat('Semarang Tawang', 'Semarang Tawang Bank Jateng').ok && !C.nameCompat('Cikarang', 'Cibitung').ok && !C.nameCompat('Tanggung', 'Tanjung').ok, 'name compatibility');
  // formats
  const hub = JSON.stringify([{ objectid: 7, kodkod: ' gmr ', namobj: 'Gambir', lat: '-6,1767', lon: '106.8306', daop_divre: 'DAOP 1 JAKARTA', kabkot: 'Kota Jakarta Pusat' }, { objectid: 8, kodkod: 'XX', namobj: 'Tanpa Koordinat', lat: null, lon: '' }]);
  let s = await C.parseSource(Buffer.from(hub), 'h.json', 'HUBNET'); assert.equal(s.format, 'json'); assert.equal(s.records[0].code, 'GMR'); assert.equal(s.records[0].lat, -6.1767, 'comma decimal accepted'); assert.equal(s.records[1].issue, 'kosong'); assert.equal(s.sha256.length, 64);
  s = await C.parseSource(Buffer.from(JSON.stringify({ data: [{ KODKOD: 'BD', NAMOBJ: 'Bandung', LAT: -6.91, LON: 107.6 }] })), 'h.json', 'HUBNET'); assert.equal(s.records[0].code, 'BD', 'wrapped + upper-case keys');
  const arc = { spatialReference: { wkid: 102100, latestWkid: 3857 }, features: [{ attributes: { OBJECTID: 1, NAMOBJ: 'Surabaya Gubeng', KODKOD: 'SGU' }, geometry: { x: m.x, y: m.y } }] };
  s = await C.parseSource(Buffer.from(JSON.stringify(arc)), 'big.json', 'BIG'); assert(Math.abs(s.records[0].lat + 7.25) < 1e-6 && s.records[0].ok, 'ArcGIS JSON in web mercator converted');
  const arc4326 = { spatialReference: { wkid: 4326 }, features: [{ attributes: { NAMOBJ: 'A', KODKOD: 'A1' }, geometry: { x: 106.8, y: -6.2 } }] }; s = await C.parseSource(Buffer.from(JSON.stringify(arc4326)), 'big.json', 'BIG'); assert.equal(s.records[0].lat, -6.2);
  const gj = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [106.8, -6.2, 0] }, properties: { namobj: 'Geo', kodkod: 'G1' } }] }; s = await C.parseSource(Buffer.from(JSON.stringify(gj)), 'g.geojson', 'BIG'); assert.equal(s.records[0].lon, 106.8, 'GeoJSON [lon,lat]');
  s = await C.parseSource(Buffer.from('kodkod;namobj;lat;lon\nGMR;Gambir;-6,1767;106,8306\n'), 'h.csv', 'HUBNET'); assert.equal(s.records[0].lon, 106.8306, 'CSV with ; and comma decimals');
  const ExcelJS = require('exceljs'), wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('x'); ws.addRow(['kodkod', 'namobj', 'lat', 'lon']); ws.addRow(['GMR', 'Gambir', -6.1767, 106.8306]); s = await C.parseSource(Buffer.from(await wb.xlsx.writeBuffer()), 'h.xlsx', 'HUBNET'); assert.equal(s.records[0].lat, -6.1767, 'xlsx');
  for (const bad of ['{"a":1}', '[1,2]', '[]', '[{"foo":"bar"}]', '{bad']) await assert.rejects(() => C.parseSource(Buffer.from(bad), 'x.json', 'H'), /./, 'rejects ' + bad);

  // ---------- matching scenarios
  const GMR = [-6.176, 106.83], BKS = [-6.236, 106.999], CN = [-6.705, 108.55];
  const st = [mk('GMR', 'Gambir', null, null), mk('BKS', 'Bekasi', null, null), mk('CN', 'Cirebon', null, null), mk('CIT', 'Cibitung', null, null), mk('NM1', 'Stasiun Tanpa Kode', null, null, { kab_kota: 'Kabupaten Contoh' }), mk('NM2', 'Stasiun Tanpa Validasi', null, null, { kab_kota: 'Kab Lain', provinsi: 'Prov Lain' }), mk('NF', 'Tidak Ada Di Sumber', null, null), mk('INV', 'Koordinat Kosong', null, null), mk('ZER', 'Koordinat Nol', null, null), mk('SWP', 'Tertukar', null, null), mk('OUT', 'Luar Negeri', null, null), mk('ISL', 'Salah Pulau', null, null), mk('FAR', 'Jauh Dari Tetangga', null, null), mk('N1', 'Tetangga Satu', null, null), mk('AMB', 'Kode Ganda Beda', null, null), mk('DUP', 'Kode Ganda Sama', null, null), mk('CON', 'Konflik Sumber', null, null), mk('AGR', 'Sumber Setuju', null, null), mk('SO', 'Hanya Pembanding', null, null)];
  const prim = [rec('GMR', 'GAMBIR', ...GMR), rec('BKS', 'Bekasi', ...BKS), rec('CN', 'Cirebon', ...CN), rec('CIT', 'Cikarang', -6.26, 107.15), rec('', 'Stasiun Tanpa Kode', -7.0, 110.0, { kabkot: 'Kabupaten Contoh' }), rec('', 'Stasiun Tanpa Validasi', -7.1, 110.1, { kabkot: 'Kota Beda', prov: 'Prov Beda' }), rec('SRC', 'Hanya Di Sumber', -7.2, 110.2),
    rec('INV', 'Koordinat Kosong', null, null), rec('ZER', 'Koordinat Nol', 0, 0), rec('SWP', 'Tertukar', 106.8, -6.2), rec('OUT', 'Luar Negeri', 48.85, 2.35), rec('ISL', 'Salah Pulau', -2.5, 104.0), rec('FAR', 'Jauh Dari Tetangga', -7.5, 114.5), rec('N1', 'Tetangga Satu', -7.5, 106.5),
    rec('AMB', 'Kode Ganda Beda', -6.5, 106.0), rec('AMB', 'Kode Ganda Beda', -7.9, 112.0), rec('DUP', 'Kode Ganda Sama', -7.0, 109.0), rec('DUP', 'Kode Ganda Sama', -7.0004, 109.0003), rec('CON', 'Konflik Sumber', -7.3, 108.0), rec('AGR', 'Sumber Setuju', -7.4, 108.4)];
  const comp = [rec('CON', 'Konflik Sumber', -7.35, 108.0), rec('AGR', 'Sumber Setuju', -7.4005, 108.4003), rec('SO', 'Hanya Pembanding', -7.6, 109.9), rec('GMR', 'Gambir', -6.1761, 106.8302)];
  const nb = new Map([['FAR', new Set(['N1'])], ['N1', new Set(['FAR'])]]);
  let p = run(st, prim, comp, nb), g = (c) => get(p, c);
  assert.equal(g('GMR').status, 'auto_verified', 'code+name ok and second source agrees within 300 m'); assert(g('GMR').apply && g('GMR').chosen.source === 'HUBNET' && g('GMR').method === 'code');
  assert.equal(g('BKS').status, 'auto', 'single source, all checks pass -> automatic but NOT "verified"'); assert(g('BKS').apply);
  assert.equal(g('CIT').status, 'review', 'same code, different name (Cikarang vs Cibitung)'); assert(g('CIT').flags.includes('code_name_conflict')); assert(!g('CIT').apply && !g('CIT').chosen, 'conflicting record is never applied');
  assert.equal(g('NM1').status, 'auto'); assert.equal(g('NM1').method, 'name', 'no code -> name match with kab/kota validation');
  assert.equal(g('NM2').status, 'review'); assert(g('NM2').flags.includes('nama_tanpa_validasi_wilayah'), 'name-only match without admin validation needs review'); assert(!g('NM2').apply);
  assert.equal(g('NF').status, 'not_found'); assert(!g('NF').apply);
  for (const [c, f] of [['INV', 'koordinat_kosong'], ['ZER', 'koordinat_nol'], ['SWP', 'koordinat_tertukar_lat_lon'], ['OUT', 'koordinat_luar_indonesia']]) { assert.equal(g(c).status, 'invalid', c); assert(g(c).flags.includes(f), c + ' flag'); assert(!g(c).apply, c + ' not applied'); }
  assert.equal(g('ISL').status, 'review'); assert(g('ISL').flags.some((f) => f.startsWith('di_luar_pulau_Jawa')), 'Java station placed in Sumatra');
  assert.equal(g('FAR').status, 'review'); assert(g('FAR').flags.includes('jauh_dari_stasiun_tetangga_rute'), 'route-neighbour consistency'); assert.equal(g('N1').status, 'review', 'neighbour pair: both far apart -> both flagged');
  assert.equal(g('AMB').status, 'review'); assert(g('AMB').flags.includes('kandidat_ganda_berbeda'), 'duplicate source rows disagree');
  assert.equal(g('DUP').status, 'auto', 'duplicate source rows at the same place are fine'); assert(g('DUP').apply);
  assert.equal(g('CON').status, 'review'); assert(g('CON').flags.some((f) => /^selisih_sumber_\d+m$/.test(f)), 'sources disagree by >500 m'); assert(!g('CON').apply);
  assert.equal(g('AGR').status, 'auto_verified');
  assert.equal(g('SO').status, 'review'); assert(g('SO').flags.includes('hanya_sumber_pembanding') && !g('SO').apply, 'compare-only coordinate is a candidate, not applied');
  assert(p.source_only.some((x) => x.code === 'SRC') && !p.results.some((r) => r.code === 'SRC'), 'source-only records are reported, never turned into stations');
  assert(p.source_issues.some((x) => x.type === 'kode_ganda_di_sumber' && x.code === 'AMB' && !x.same_place) && p.source_issues.some((x) => x.type === 'kode_ganda_di_sumber' && x.code === 'DUP' && x.same_place));
  assert.equal(p.summary.stations_total, st.length); assert.equal(p.summary.all.auto_verified + p.summary.all.auto + p.summary.all.review + p.summary.all.invalid + p.summary.all.not_found, st.length, 'every station gets exactly one status');
  // existing human coordinates are protected
  const st2 = [mk('GMR', 'Gambir', -6.17, 106.83, { coord_status: 'manual' }), mk('BKS', 'Bekasi', -6.236, 106.999, { coord_status: 'confirmed' }), mk('CN', 'Cirebon', -6.0, 108.0, { coord_status: 'auto' })];
  p = run(st2, [rec('GMR', 'Gambir', -6.176, 106.83), rec('BKS', 'Bekasi', -6.2361, 106.9991), rec('CN', 'Cirebon', -6.705, 108.55)], null);
  assert.equal(get(p, 'GMR').status, 'review'); assert(get(p, 'GMR').flags.some((f) => f.startsWith('beda_dengan_koordinat_yang_ada')) && !get(p, 'GMR').apply, 'manual coordinate differing >200 m is kept, conflict reported');
  assert(!get(p, 'BKS').apply && get(p, 'BKS').keep_existing, 'confirmed coordinate never overwritten even when source agrees'); assert(get(p, 'CN').apply, 'earlier AUTOMATIC value may be refreshed');

  // ---------- apply() on a temp copy of the real DB: provenance, no duplicates, schedules untouched
  const Database = require('better-sqlite3'), { DB_PATH, open } = require('../src/db');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-coord-')), file = path.join(tmp, 'g.db'); const sdb = new Database(DB_PATH, { readonly: true }); await sdb.backup(file); sdb.close();
  const db = open(false, file);
  const snap = () => ({ st: db.prepare('SELECT COUNT(*) c FROM stations').get().c, stops: db.prepare("SELECT COUNT(*) c, SUM(seq*7+LENGTH(station_id)+COALESCE(LENGTH(arr),0)+COALESCE(LENGTH(dep),0)) h FROM stops").get(), trains: db.prepare('SELECT COUNT(*) c FROM trains').get().c });
  const before = snap(); assert.equal(db.prepare('SELECT COUNT(*) c FROM stations WHERE lat IS NOT NULL').get().c, 0, 'DB starts without coordinates');
  // synthetic source built from real codes/names but fake coordinates; purely a test fixture
  const real = C.loadStations(db).filter((x) => x.in_schedules).slice(0, 60); const ISL = { Jawa: [-7.2, 110.0], Sumatera: [-2.0, 102.0], Sulawesi: [-4.0, 119.5] };
  const fx = real.map((x, i) => rec(x.code, x.name, (ISL[x.island] || ISL.Jawa)[0] + (i % 8) * 0.05, (ISL[x.island] || ISL.Jawa)[1] + Math.floor(i / 8) * 0.05, { ref: String(i + 1) }));
  fx.push(rec('ZZNEW', 'Stasiun Hanya Di Sumber', -7.0, 110.0));
  const sources = [src('HUBNET-UJI', 'primary', fx)], pl = C.plan(db, sources);
  assert(pl.source_only.some((x) => x.code === 'ZZNEW')); const res = C.apply(db, pl, { id: 1, username: 'tester' }, { sources, backup: 'none' });
  const after = snap(); assert.deepEqual(after, before, 'no station created/deleted and GAPEKA schedules byte-for-byte unchanged');
  const withCoord = db.prepare("SELECT code,coord_status,coord_source,coord_ref,coord_method FROM stations WHERE lat IS NOT NULL").all();
  assert.equal(withCoord.length, res.applied); assert(withCoord.length > 0 && withCoord.every((x) => ['auto', 'auto_verified'].includes(x.coord_status) && x.coord_source === 'HUBNET-UJI' && x.coord_ref), 'provenance stored for every written coordinate');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM stations WHERE lat IS NOT NULL AND coord_status IN ('review','invalid','not_found')").get().c, 0, 'doubtful rows never receive a coordinate');
  assert(db.prepare("SELECT COUNT(*) c FROM coord_candidates WHERE run_id=?").get(res.runId).c >= fx.length - 1, 'all candidates stored for audit');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM change_log WHERE source='koordinat'").get().c, res.applied, 'each change in change_log');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM stations WHERE coord_status='not_found'").get().c > 0, true, 'unmatched stations marked not_found, not deleted');
  // human decision survives a second automatic run
  const c0 = withCoord[0].code; db.prepare("UPDATE stations SET lat=-1.5, lon=103.5, coord_status='confirmed' WHERE code=?").run(c0);
  const pl2 = C.plan(db, sources); C.apply(db, pl2, { id: 1, username: 'tester' }, { sources }); const k = db.prepare('SELECT lat,lon,coord_status FROM stations WHERE code=?').get(c0); assert.deepEqual([k.lat, k.lon, k.coord_status], [-1.5, 103.5, 'confirmed'], 'confirmed coordinate untouched by re-run');
  assert.deepEqual(snap(), before, 'schedules still untouched after second run');
  console.log('COORDS OK');
})().catch((e) => { console.error('COORDS FAIL', e); process.exitCode = 1; });
