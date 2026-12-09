// Validation + write operations for GAPEKA master data (stations, trains, schedules, categories).
// Shared by the admin CRUD endpoints and by the importer so that both obey exactly the same rules.
const { AREAS, KIND_LABEL } = require('./constants');
const { httpError } = require('./http');
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const KINDS = Object.keys(KIND_LABEL);
const ISLANDS = ['Jawa', 'Sumatera', 'Sulawesi', 'Lainnya'];
const STOP_KINDS_HERE = ['start', 'end', 'stop', 'stop_unscheduled'];
const err = (field, message) => ({ field, message });
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const bool = (v) => (typeof v === 'boolean' ? v : /^(1|true|ya|y|yes|fakultatif)$/i.test(str(v)));
const hasKey = (o, k) => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined;

// ---------- stations
function cleanStation(inp, { partial = false } = {}) {
  const e = [], v = {};
  if (!partial || hasKey(inp, 'code')) { const c = str(inp.code).toUpperCase(); if (!/^[A-Z0-9]{1,8}$/.test(c)) e.push(err('code', 'Kode stasiun 1–8 karakter huruf/angka.')); v.code = c; }
  if (!partial || hasKey(inp, 'name')) { const n = str(inp.name); if (n.length < 1 || n.length > 80) e.push(err('name', 'Nama stasiun 1–80 karakter.')); v.name = n; }
  if (!partial || hasKey(inp, 'area')) { const a = str(inp.area); if (a && !AREAS[a]) e.push(err('area', 'Wilayah tidak dikenal: ' + a + '.')); v.area = a || null; }
  if (!partial || hasKey(inp, 'island')) { const i = str(inp.island); if (i && !ISLANDS.includes(i)) e.push(err('island', 'Pulau harus salah satu dari ' + ISLANDS.join(', ') + '.')); v.island = i || null; }
  if (v.area && !v.island && AREAS[v.area]) v.island = AREAS[v.area][1];
  for (const [k, max] of [['kab_kota', 80], ['provinsi', 60]]) if (!partial || hasKey(inp, k)) { const s = str(inp[k]); if (s.length > max) e.push(err(k, k + ' maksimal ' + max + ' karakter.')); v[k] = s || null; }
  if (!partial || hasKey(inp, 'lat') || hasKey(inp, 'lon')) {
    const la = str(inp.lat), lo = str(inp.lon);
    if (la === '' && lo === '') { v.lat = null; v.lon = null; }
    else {
      const a = Number(la), o = Number(lo);
      if (la === '' || lo === '' || !Number.isFinite(a) || !Number.isFinite(o)) e.push(err('lat', 'Isi lintang dan bujur sebagai angka (atau kosongkan keduanya).'));
      else if (a < -11.5 || a > 6.5 || o < 94 || o > 141.5) e.push(err('lat', 'Koordinat di luar wilayah Indonesia (lintang -11,5..6,5; bujur 94..141,5).'));
      else { v.lat = a; v.lon = o; }
    }
  }
  return { value: v, errors: e };
}
const STATION_FIELDS = ['name', 'area', 'island', 'kab_kota', 'provinsi', 'lat', 'lon'];

// ---------- trains
const TRAIN_FIELDS = ['no', 'name', 'relasi', 'region_doc', 'category', 'subcategory', 'class', 'facultative', 'operator', 'km', 'source', 'pair_group', 'jadwal_doc'];
function cleanTrain(inp, { partial = false, categories = [] } = {}) {
  const e = [], v = {};
  const need = (k, label, max, rx) => { if (!partial || hasKey(inp, k)) { const s = str(inp[k]); if (!s) e.push(err(k, label + ' wajib diisi.')); else if (s.length > max) e.push(err(k, label + ' maksimal ' + max + ' karakter.')); else if (rx && !rx.test(s)) e.push(err(k, label + ' mengandung karakter tidak valid.')); v[k] = s; } };
  need('no', 'Nomor KA', 24, /^[A-Za-z0-9\-]+$/); need('name', 'Nama KA', 80); need('relasi', 'Relasi', 120);
  if (!partial || hasKey(inp, 'region_doc')) { const r = str(inp.region_doc).toUpperCase(); if (!/^[A-Z0-9_]{2,20}$/.test(r)) e.push(err('region_doc', 'Wilayah dokumen: 2–20 karakter huruf besar/angka/_.')); v.region_doc = r; }
  if (!partial || hasKey(inp, 'category')) { const c = str(inp.category); if (!categories.includes(c)) e.push(err('category', 'Kategori tidak dikenal: ' + (c || '(kosong)') + '.')); v.category = c; }
  for (const [k, max] of [['subcategory', 60], ['class', 60], ['operator', 40], ['km', 12], ['source', 120], ['pair_group', 60], ['jadwal_doc', 80]]) if (!partial || hasKey(inp, k)) { const s = str(inp[k]); if (s.length > max) e.push(err(k, k + ' maksimal ' + max + ' karakter.')); v[k] = s || null; }
  if (v.km && !/^[\d.,]+$/.test(v.km)) e.push(err('km', 'Jarak (km) harus angka.'));
  if (!partial || hasKey(inp, 'facultative')) v.facultative = bool(inp.facultative) ? 1 : 0;
  return { value: v, errors: e };
}
function defaultTrainId(v) { return v.region_doc + ':' + v.no; }
const validTrainId = (id) => /^[A-Za-z0-9_]+:[A-Za-z0-9\-]+(#[^\s#]{1,60})?$/.test(id) && id.length <= 90;

// ---------- stops (schedule rows of one train)
// raw stop: { station|station_code|code, arr, dep, kind, note }
function unrollDays(times) { const out = []; let day = 0, prev = null; for (const t of times) { if (t === null) { out.push(null); continue; } const [h, m] = t.split(':'); const x = +h * 60 + +m; if (prev !== null && x < prev - 1) day++; out.push(day); prev = x; } return out; }
function cleanStops(raw, lookup /* code(upper) -> station id */) {
  const errors = [], warnings = [], stops = [];
  if (!Array.isArray(raw) || raw.length < 2) return { stops, errors: [err('stops', 'Jadwal minimal berisi stasiun awal dan stasiun akhir.')], warnings };
  if (raw.length > 250) return { stops, errors: [err('stops', 'Maksimal 250 baris stasiun per KA.')], warnings };
  raw.forEach((r, i) => {
    const n = r.__row || i + 1, E = (field, message) => errors.push({ row: n, field, message });
    const code = str(r.station_code ?? r.station ?? r.code ?? String(r.station_id || '').replace(/^STN-/, '')).toUpperCase();
    const kind = str(r.kind) || (i === 0 ? 'start' : i === raw.length - 1 ? 'end' : 'stop');
    let arr = str(r.arr) || null, dep = str(r.dep) || null;
    if (!code) E('station', 'Kode stasiun kosong.'); else if (!lookup.has(code)) E('station', 'Stasiun "' + code + '" tidak ditemukan di master stasiun.');
    if (!KINDS.includes(kind)) E('kind', 'Jenis tidak valid: ' + kind + '.');
    if (arr && !TIME.test(arr)) E('arr', 'Jam datang harus HH:MM (00:00–23:59).');
    if (dep && !TIME.test(dep)) E('dep', 'Jam berangkat harus HH:MM (00:00–23:59).');
    if (i === 0 && kind !== 'start') E('kind', 'Baris pertama harus berjenis "start" (stasiun awal).');
    if (i === raw.length - 1 && kind !== 'end') E('kind', 'Baris terakhir harus berjenis "end" (stasiun akhir).');
    if (i > 0 && i < raw.length - 1 && (kind === 'start' || kind === 'end')) E('kind', 'Jenis start/end hanya untuk baris pertama/terakhir.');
    if (kind === 'start') { if (!dep) E('dep', 'Stasiun awal wajib punya jam berangkat.'); arr = null; }
    else if (kind === 'end') { if (!arr) E('arr', 'Stasiun akhir wajib punya jam tiba.'); dep = null; }
    else if (kind === 'stop') { if (!arr || !dep) E('arr', 'Berhenti wajib punya jam datang dan berangkat.'); }
    else if (kind === 'pass') { const t = dep || arr; arr = t; dep = t; }
    else if (kind === 'single_time') { const t = dep || arr; if (!t) E('dep', 'Jam tunggal wajib diisi.'); arr = t; dep = t; }
    else { arr = null; dep = null; }   // stop_unscheduled / unknown never carry invented times
    const note = str(r.note); if (note.length > 300) E('note', 'Catatan maksimal 300 karakter.');
    const sid = lookup.get(code);
    if (i > 0 && sid && stops[i - 1] && stops[i - 1].station_id === sid) E('station', 'Stasiun sama berurutan dengan baris sebelumnya.');
    stops.push({ seq: i + 1, station_id: sid || null, code, arr, dep, kind, note: note || null });
  });
  if (!errors.length) {
    const times = []; stops.forEach((s) => { times.push(s.arr); times.push(s.dep); });
    const days = unrollDays(times); let prevAbs = null;
    stops.forEach((s, i) => { s.day_arr = days[i * 2]; s.day_dep = days[i * 2 + 1]; });
    stops.forEach((s, i) => { for (const [t, d] of [[s.arr, s.day_arr], [s.dep, s.day_dep]]) { if (t === null) continue; const [h, m] = t.split(':'); const abs = d * 1440 + +h * 60 + +m; if (prevAbs !== null && abs - prevAbs > 18 * 60) warnings.push('Baris ' + (stops[i].__row || i + 1) + ': selisih waktu ' + Math.round((abs - prevAbs) / 60) + ' jam dari titik sebelumnya, periksa kembali.'); prevAbs = abs; } });
    if (days.filter((d) => d !== null).pop() > 3) warnings.push('Perjalanan melewati lebih dari 3 hari, periksa jam yang diisi.');
  }
  return { stops, errors, warnings };
}

// ---------- DB helpers
const stationLookup = (db) => new Map(db.prepare('SELECT code,id FROM stations').all().map((s) => [s.code.toUpperCase(), s.id]));
const categoryIds = (db) => db.prepare('SELECT id FROM categories').all().map((c) => c.id);
function logChange(db, actor, { entity, entity_id, action, source = 'manual', import_id = null, old = null, new_ = null }) {
  db.prepare('INSERT INTO change_log (actor_id,actor_name,entity,entity_id,action,source,import_id,old_json,new_json) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(actor ? actor.id : null, actor ? actor.username : null, entity, String(entity_id), action, source, import_id, old ? JSON.stringify(old) : null, new_ ? JSON.stringify(new_) : null);
}
const stationRow = (db, code) => db.prepare('SELECT code,name,area,island,kab_kota,provinsi,lat,lon FROM stations WHERE code=? COLLATE NOCASE').get(code);
// `version` is optional: train ids are globally unique today, but scoping the lookup by version keeps
// callers honest once a version can own its own copy of a train (legacy_train_id links the copies).
const trainRow = (db, id, version = null) => {
  const t = version
    ? db.prepare(`SELECT id,${TRAIN_FIELDS.join(',')},version_id FROM trains WHERE id=? AND version_id=?`).get(id, version)
    : db.prepare(`SELECT id,${TRAIN_FIELDS.join(',')},version_id FROM trains WHERE id=?`).get(id);
  if (t) t.facultative = t.facultative ? 1 : 0;
  return t;
};
const stopsOf = (db, id, version = null) => (version
  ? db.prepare('SELECT s.seq, st.code, s.arr, s.dep, s.kind, s.note FROM stops s JOIN stations st ON st.id=s.station_id WHERE s.train_id=? AND s.version_id=? ORDER BY s.seq').all(id, version)
  : db.prepare('SELECT s.seq, st.code, s.arr, s.dep, s.kind, s.note FROM stops s JOIN stations st ON st.id=s.station_id WHERE s.train_id=? ORDER BY s.seq').all(id));

// Recompute everything that is derived from a train's schedule.
function recomputeTrain(db, id) {
  const st = db.prepare('SELECT s.station_id,s.arr,s.dep,x.area,x.code FROM stops s JOIN stations x ON x.id=s.station_id WHERE s.train_id=? ORDER BY s.seq').all(id);
  const dep = (st.find((s) => s.dep) || {}).dep || null, arr = ([...st].reverse().find((s) => s.arr) || {}).arr || null;
  db.prepare('UPDATE trains SET dep=?, arr=?, origin_station=?, dest_station=?, n_stops=?, unmapped_stations=? WHERE id=?')
    .run(dep, arr, st[0] ? st[0].station_id : null, st.length ? st[st.length - 1].station_id : null, st.length, JSON.stringify([...new Set(st.filter((s) => !s.area).map((s) => s.code))].sort()), id);
  const versionId = db.prepare('SELECT version_id FROM trains WHERE id=?').get(id)?.version_id || '2026';
  db.prepare('DELETE FROM train_areas WHERE train_id=?').run(id);
  [...new Set(st.map((s) => s.area).filter(Boolean))].forEach((a) => db.prepare('INSERT OR IGNORE INTO train_areas (train_id,area,version_id) VALUES (?,?,?)').run(id, a, versionId));
}
const refreshStationFlags = (db) => db.prepare('UPDATE stations SET in_schedules = EXISTS(SELECT 1 FROM stops WHERE stops.station_id=stations.id)').run();

function writeStops(db, trainId, stops) {
  const versionId = db.prepare('SELECT version_id FROM trains WHERE id=?').get(trainId)?.version_id || '2026';
  db.prepare('DELETE FROM stops WHERE train_id=?').run(trainId);
  const ins = db.prepare('INSERT INTO stops (train_id,seq,station_id,arr,day_arr,dep,day_dep,kind,note,raw,flags,version_id) VALUES (?,?,?,?,?,?,?,?,?,NULL,NULL,?)');
  stops.forEach((s) => ins.run(trainId, s.seq, s.station_id, s.arr, s.day_arr, s.dep, s.day_dep, s.kind, s.note, versionId));
}
function saveStation(db, actor, v, { source = 'manual', import_id = null } = {}) {
  const old = stationRow(db, v.code);
  if (!old) {
    db.prepare('INSERT INTO stations (id,code,name,area,island,kab_kota,provinsi,lat,lon,in_master_list,in_schedules,area_source,area_match) VALUES (?,?,?,?,?,?,?,?,?,1,0,?,NULL)')
      .run('STN-' + v.code, v.code, v.name, v.area, v.island, v.kab_kota, v.provinsi, v.lat ?? null, v.lon ?? null, v.area ? 'admin' : null);
    logChange(db, actor, { entity: 'station', entity_id: v.code, action: 'create', source, import_id, new_: stationRow(db, v.code) });
    return { action: 'create' };
  }
  const merged = { ...old, ...v, code: old.code };
  db.prepare("UPDATE stations SET name=?,area=?,island=?,kab_kota=?,provinsi=?,lat=?,lon=?,in_master_list=1,area_source=CASE WHEN ? IS NOT ? THEN 'admin' ELSE area_source END WHERE code=? COLLATE NOCASE")
    .run(merged.name, merged.area, merged.island, merged.kab_kota, merged.provinsi, merged.lat ?? null, merged.lon ?? null, merged.area, old.area, old.code);
  const now = stationRow(db, old.code);
  if (old.area !== now.area) db.prepare('SELECT DISTINCT train_id FROM stops WHERE station_id=?').all('STN-' + old.code).forEach((r) => recomputeTrain(db, r.train_id));
  logChange(db, actor, { entity: 'station', entity_id: old.code, action: 'update', source, import_id, old, new_: now });
  return { action: 'update' };
}
function saveTrain(db, actor, id, v, { source = 'manual', import_id = null, create = false, version = null } = {}) {
  const old = trainRow(db, id);
  if (create && old) throw httpError(409, 'KA dengan ID ' + id + ' sudah ada.');
  if (!old) {
    const cols = ['id', ...TRAIN_FIELDS, 'version_id', 'legacy_train_id'];
    db.prepare(`INSERT INTO trains (${cols.join(',')},n_stops,unmapped_stations,kelas_raw) VALUES (${cols.map(() => '?').join(',')},0,'[]',NULL)`).run(id, ...TRAIN_FIELDS.map((k) => v[k] ?? null), version || '2026', id);
    logChange(db, actor, { entity: 'train', entity_id: id, action: 'create', source, import_id, new_: trainRow(db, id) });
    return { action: 'create' };
  }
  const m = { ...old, ...v };
  db.prepare(`UPDATE trains SET ${TRAIN_FIELDS.map((k) => k + '=?').join(',')} WHERE id=?`).run(...TRAIN_FIELDS.map((k) => m[k] ?? null), id);
  db.prepare(`UPDATE trains SET legacy_train_id = COALESCE(NULLIF(legacy_train_id,''), id), version_id = COALESCE(NULLIF(version_id,''), '2026') WHERE id=?`).run(id);
  logChange(db, actor, { entity: 'train', entity_id: id, action: 'update', source, import_id, old, new_: trainRow(db, id) });
  return { action: 'update' };
}
function replaceStops(db, actor, trainId, stops, { source = 'manual', import_id = null } = {}) {
  const old = stopsOf(db, trainId);
  writeStops(db, trainId, stops); recomputeTrain(db, trainId); refreshStationFlags(db);
  logChange(db, actor, { entity: 'schedule', entity_id: trainId, action: 'replace_stops', source, import_id, old: { stops: old }, new_: { stops: stopsOf(db, trainId) } });
}
module.exports = { cleanStation, cleanTrain, cleanStops, defaultTrainId, validTrainId, stationLookup, categoryIds, logChange, stationRow, trainRow, stopsOf,
  recomputeTrain, refreshStationFlags, saveStation, saveTrain, replaceStops, STATION_FIELDS, TRAIN_FIELDS, KINDS, ISLANDS };
