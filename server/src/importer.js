// Import pipeline:  parseFile -> normalize -> buildPlan (pure validation, no writes) -> applyPlan (one transaction).
// buildPlan runs again at commit time, so the plan that is applied always reflects the current database.
const csv = require('./csv');
const D = require('./dataops');
const { httpError } = require('./http');
const ENTITIES = ['stations', 'trains', 'schedules', 'bundle'];
const MAX_ROWS = 60000;

async function parseFile(buf, filename) {
  const name = String(filename || '').toLowerCase();
  const head = buf.slice(0, 4).toString('latin1');
  if (name.endsWith('.xlsx') || (head.startsWith('PK') && !name.endsWith('.json') && !name.endsWith('.csv'))) {
    if (!head.startsWith('PK')) throw httpError(400, 'Berkas .xlsx tidak valid.');
    const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf); } catch { throw httpError(400, 'Berkas Excel tidak dapat dibaca.'); }
    const ws = wb.worksheets[0]; if (!ws) throw httpError(400, 'Berkas Excel kosong.');
    const val = (c) => { let v = c.value; if (v && typeof v === 'object' && !(v instanceof Date)) v = v.result ?? v.text ?? (v.richText ? v.richText.map((r) => r.text).join('') : ''); if (v instanceof Date) return String(v.getUTCHours()).padStart(2, '0') + ':' + String(v.getUTCMinutes()).padStart(2, '0'); if (typeof v === 'number' && c.numFmt && /[hm]:mm/.test(c.numFmt) && v >= 0 && v < 1) { const m = Math.round(v * 1440); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); } return v == null ? '' : String(v); };
    const rows = []; ws.eachRow({ includeEmpty: false }, (row) => { const r = []; row.eachCell({ includeEmpty: true }, (c, i) => { r[i - 1] = val(c); }); rows.push(r.map((x) => x ?? '')); });
    if (rows.length > MAX_ROWS) throw httpError(400, 'Terlalu banyak baris.');
    return { format: 'xlsx', data: csv.toObjects(rows) };
  }
  const text = buf.toString('utf8');
  if (name.endsWith('.json') || /^\s*[\[{]/.test(text)) {
    try { return { format: 'json', data: JSON.parse(text.replace(/^\ufeff/, '')) }; } catch (e) { throw httpError(400, 'JSON tidak valid: ' + e.message); }
  }
  try { return { format: 'csv', data: csv.toObjects(csv.parse(text)) }; } catch (e) { throw httpError(400, 'CSV tidak valid: ' + e.message); }
}
function normalize(entity, data) {
  const arr = (x) => (Array.isArray(x) ? x : null);
  let out = { stations: [], trains: [], schedules: [] };
  const plain = (r) => r !== null && typeof r === 'object' && !Array.isArray(r);
  const num = (a) => { if (!a.every(plain)) throw httpError(400, 'Setiap baris harus berupa objek (pasangan kolom-nilai), bukan angka, teks, atau daftar.'); return a.map((r, i) => ({ ...r, __row: r.__row || i + 1 })); };
  if (entity === 'bundle') {
    if (!data || Array.isArray(data) || typeof data !== 'object') throw httpError(400, 'Format bundle harus berupa objek {stations, trains, schedules}.');
    out = { stations: num(arr(data.stations) || []), trains: num(arr(data.trains) || []), schedules: num(arr(data.schedules) || []) };
  } else {
    const list = arr(data) || (data && typeof data === 'object' ? arr(data[entity]) : null);
    if (!list) throw httpError(400, 'Berkas harus berisi daftar ' + entity + ' (array JSON atau CSV/Excel dengan baris header).');
    out[entity] = num(list);
  }
  if (out.stations.length + out.trains.length + out.schedules.length === 0) throw httpError(400, 'Berkas tidak berisi data.');
  if (out.stations.length + out.trains.length + out.schedules.length > MAX_ROWS) throw httpError(400, 'Maksimal ' + MAX_ROWS + ' baris per impor.');
  return out;
}
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const diff = (old, now, fields) => fields.filter((f) => !same(old[f] ?? null, now[f] ?? null));

function buildPlan(db, norm, mode, version = null) {
  const rows = [], ops = { stations: [], trains: [], schedules: [] };
  const counts = { create: 0, update: 0, unchanged: 0, skip_duplicate: 0, error: 0 };
  const add = (r) => { rows.push(r); counts[r.action]++; };
  const cats = D.categoryIds(db);
  // ---- stations
  const seenS = new Map();
  for (const raw of norm.stations) {
    const { value, errors } = D.cleanStation(raw);
    const key = value.code || '(kosong)', n = raw.__row, errs = errors.map((e) => e.message);
    if (!errors.length && seenS.has(value.code)) errs.push('Duplikat dalam berkas: kode ' + value.code + ' sudah muncul di baris ' + seenS.get(value.code) + '.');
    if (errs.length) { add({ n, entity: 'station', key, action: 'error', errors: errs }); continue; }
    seenS.set(value.code, n);
    const old = D.stationRow(db, value.code);
    if (!old) { ops.stations.push(value); add({ n, entity: 'station', key, action: 'create', errors: [], changes: [] }); }
    else if (mode === 'add_only') add({ n, entity: 'station', key, action: 'skip_duplicate', errors: [], changes: [] });
    else { const ch = diff(old, value, D.STATION_FIELDS); if (!ch.length) add({ n, entity: 'station', key, action: 'unchanged', errors: [], changes: [] }); else { ops.stations.push(value); add({ n, entity: 'station', key, action: 'update', errors: [], changes: ch }); } }
  }
  const lookup = D.stationLookup(db);
  ops.stations.forEach((s) => lookup.set(s.code, 'STN-' + s.code));
  // ---- trains
  const seenT = new Map(), planTrains = new Set(); const embedded = [];
  for (const raw of norm.trains) {
    const { value, errors } = D.cleanTrain(raw, { categories: cats });
    const n = raw.__row; const errs = errors.map((e) => e.message);
    let id = String(raw.id || '').trim();
    if (!errors.length) { if (!id) id = D.defaultTrainId(value); if (!D.validTrainId(id)) errs.push('ID KA tidak valid: ' + id + '.'); else if (seenT.has(id)) errs.push('Duplikat dalam berkas: ID ' + id + ' sudah muncul di baris ' + seenT.get(id) + '.'); }
    const key = id || (value.no || '(kosong)');
    if (errs.length) { add({ n, entity: 'train', key, action: 'error', errors: errs }); continue; }
    seenT.set(id, n);
    const old = D.trainRow(db, id, version); if (!old || !version) planTrains.add(id);
    // Train ids are globally unique (primary key). A copy for another version would collide, so
    // that has to be spelled out instead of failing at INSERT time.
    if (version && !old && D.trainRow(db, id)) { add({ n, entity: 'train', key, action: 'error', errors: ['ID ' + id + ' sudah dipakai versi lain. Gunakan ID baru (mis. ' + id + '#V' + version + ').'] }); continue; }
    let action, changes = [];
    if (!old) action = 'create'; else if (mode === 'add_only') action = 'skip_duplicate'; else { changes = diff(old, value, D.TRAIN_FIELDS); action = changes.length ? 'update' : 'unchanged'; }
    if (action === 'create' || action === 'update') ops.trains.push({ id, value, create: action === 'create' });
    add({ n, entity: 'train', key, action, errors: [], changes });
    if (Array.isArray(raw.stops) && (action !== 'skip_duplicate')) embedded.push(...raw.stops.map((s, i) => ({ ...s, train_id: id, __row: n + '.' + (i + 1) })));
  }
  // ---- schedules (separate rows + embedded stops)
  const groups = new Map();
  for (const r of [...norm.schedules, ...embedded]) { const id = String(r.train_id || '').trim(); if (!groups.has(id)) groups.set(id, []); groups.get(id).push(r); }
  for (const [id, list] of groups) {
    const n = list[0].__row, existing = D.trainRow(db, id, version);
    const miss = (m) => add({ n, entity: 'schedule', key: id || '(kosong)', action: 'error', errors: [m] });
    if (!id) { miss('train_id kosong.'); continue; }
    if (!existing && !planTrains.has(id)) { miss('KA ' + id + ' tidak ada di database maupun di berkas ini.'); continue; }
    if (existing && mode === 'add_only' && D.stopsOf(db, id, version).length) { add({ n, entity: 'schedule', key: id, action: 'skip_duplicate', errors: [], changes: [] }); continue; }
    list.sort((a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0) || 0);
    const seqs = list.map((r) => Number(r.seq)).filter((x) => Number.isFinite(x)); if (seqs.length === list.length && new Set(seqs).size !== seqs.length) { miss('Nomor urut (seq) ganda pada jadwal ' + id + '.'); continue; }
    const { stops, errors, warnings } = D.cleanStops(list, lookup);
    if (errors.length) { add({ n, entity: 'schedule', key: id, action: 'error', errors: errors.slice(0, 10).map((e) => (e.row ? 'Baris ' + e.row + ': ' : '') + e.message) }); continue; }
    const cur = existing ? D.stopsOf(db, id, version) : [];
    const norm2 = (x) => x.map((s) => [s.code, s.arr || null, s.dep || null, s.kind, s.note || null]);
    if (existing && same(norm2(cur), norm2(stops))) { add({ n, entity: 'schedule', key: id, action: 'unchanged', errors: [], changes: [] }); continue; }
    ops.schedules.push({ train_id: id, stops });
    add({ n, entity: 'schedule', key: id, action: existing && cur.length ? 'update' : 'create', errors: [], changes: [stops.length + ' stasiun'], warnings });
  }
  return { rows, counts, ops, total: rows.length };
}

function applyPlan(db, plan, actor, importId, version = null) {
  const affected = new Set();
  for (const s of plan.ops.stations) D.saveStation(db, actor, s, { source: 'import', import_id: importId });
  for (const t of plan.ops.trains) D.saveTrain(db, actor, t.id, t.value, { source: 'import', import_id: importId, version });
  for (const s of plan.ops.schedules) { D.replaceStops(db, actor, s.train_id, s.stops, { source: 'import', import_id: importId }); affected.add(s.train_id); }
  D.refreshStationFlags(db);
}
module.exports = { parseFile, normalize, buildPlan, applyPlan, ENTITIES };
