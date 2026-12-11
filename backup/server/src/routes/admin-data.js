const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { httpError } = require('../http');
const { audit } = require('../appdb');
const { AREAS, KIND_LABEL } = require('../constants');
const { likeEsc, int } = require('../util');
const csv = require('../csv');
const D = require('../dataops');
const I = require('../importer');
const V = require('../versioning');
const STAGE_TTL = 30 * 60 * 1000, KEEP_BACKUPS = 10;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 8 } });
const fileUpload = (req, res, next) => upload.single('file')(req, res, (e) => (e ? next(e.name === 'MulterError' ? httpError(e.code === 'LIMIT_FILE_SIZE' ? 413 : 400, e.code === 'LIMIT_FILE_SIZE' ? 'Ukuran berkas maksimal 10 MB.' : 'Unggahan tidak valid.') : e) : next()));
const meta = (total, p) => ({ total, page: p.page, limit: p.limit, pages: Math.ceil(total / p.limit) });
const paging = (req, d = 20) => ({ limit: int(req.query.limit, d, 1, 200), page: int(req.query.page, 1, 1, 1e6) });
const bad = (res, errors) => res.status(400).json({ error: errors[0].message, field: errors[0].field, errors });
const today = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');

module.exports = (db, appdb) => {
  const r = express.Router();
  const actor = (req) => ({ id: req.user.id, username: req.user.username });
  const A = (req, action, target, m) => audit(appdb, req.user.id, action, target, m);
  const staging = new Map();
  const gc = () => { const now = Date.now(); for (const [k, v] of staging) if (now - v.at > STAGE_TTL) staging.delete(k); };
  const stationIn = (code) => D.stationRow(db, code);
  // Every data screen is scoped to one GAPEKA version. Missing/unknown version -> active version.
  const versionOf = (v) => V.resolveVersionId(db, v);

  r.get('/options', (req, res) => res.json({
    categories: db.prepare('SELECT id,name FROM categories ORDER BY name').all(),
    areas: Object.entries(AREAS).map(([code, [name, island]]) => ({ code, name, island })), islands: D.ISLANDS,
    kinds: Object.entries(KIND_LABEL).map(([k, l]) => ({ kind: k, label: l })),
    regions: db.prepare('SELECT DISTINCT region_doc FROM trains ORDER BY region_doc').all().map((x) => x.region_doc),
    versions: V.listVersions(db).items, version: versionOf(req.query.version),
  }));

  // ================= categories
  r.get('/categories', (req, res) => {
    const version = versionOf(req.query.version);
    res.json(db.prepare('SELECT c.id,c.name,(SELECT COUNT(*) FROM trains t WHERE t.category=c.id AND t.version_id=?) trains FROM categories c ORDER BY c.name').all(version));
  });
  r.post('/categories', (req, res) => {
    const id = String(req.body.id || '').trim(), name = String(req.body.name || '').trim();
    if (!/^[a-z][a-z0-9_]{1,30}$/.test(id)) return bad(res, [{ field: 'id', message: 'ID kategori: huruf kecil/angka/_, diawali huruf, 2–31 karakter.' }]);
    if (!name || name.length > 60) return bad(res, [{ field: 'name', message: 'Nama kategori 1–60 karakter.' }]);
    if (db.prepare('SELECT 1 FROM categories WHERE id=?').get(id)) throw httpError(409, 'ID kategori sudah ada.', 'id');
    db.transaction(() => { db.prepare('INSERT INTO categories VALUES (?,?)').run(id, name); D.logChange(db, actor(req), { entity: 'category', entity_id: id, action: 'create', new_: { id, name } }); })();
    A(req, 'category_created', 'category:' + id); res.status(201).json({ ok: true });
  });
  r.patch('/categories/:id', (req, res) => {
    const c = db.prepare('SELECT * FROM categories WHERE id=?').get(req.params.id); if (!c) throw httpError(404, 'Kategori tidak ditemukan.');
    const name = String(req.body.name || '').trim(); if (!name || name.length > 60) return bad(res, [{ field: 'name', message: 'Nama kategori 1–60 karakter.' }]);
    db.transaction(() => { db.prepare('UPDATE categories SET name=? WHERE id=?').run(name, c.id); D.logChange(db, actor(req), { entity: 'category', entity_id: c.id, action: 'update', old: c, new_: { id: c.id, name } }); })();
    A(req, 'category_updated', 'category:' + c.id); res.json({ ok: true });
  });
  r.delete('/categories/:id', (req, res) => {
    const c = db.prepare('SELECT * FROM categories WHERE id=?').get(req.params.id); if (!c) throw httpError(404, 'Kategori tidak ditemukan.');
    const n = db.prepare('SELECT COUNT(*) c FROM trains WHERE category=?').get(c.id).c;
    if (n) throw httpError(409, 'Kategori masih dipakai ' + n + ' perjalanan. Pindahkan perjalanannya terlebih dahulu.');
    db.transaction(() => { db.prepare('DELETE FROM categories WHERE id=?').run(c.id); D.logChange(db, actor(req), { entity: 'category', entity_id: c.id, action: 'delete', old: c }); })();
    A(req, 'category_deleted', 'category:' + c.id); res.json({ ok: true });
  });

  // ================= stations
  r.get('/stations', (req, res) => {
    const p = paging(req), W = [], P = {}; const version = versionOf(req.query.version);
    if (req.query.q) { W.push("(s.name LIKE @q ESCAPE '\\' OR s.code LIKE @q ESCAPE '\\' OR s.kab_kota LIKE @q ESCAPE '\\')"); P.q = likeEsc(String(req.query.q).slice(0, 80)); }
    if (req.query.area === '_none') W.push('s.area IS NULL'); else if (req.query.area) { W.push('s.area=@area'); P.area = String(req.query.area); }
    const VER = 'EXISTS(SELECT 1 FROM stops x WHERE x.station_id=s.id AND x.version_id=@ver)';
    if (req.query.used === '1') W.push(VER); else if (req.query.used === '0') W.push('NOT ' + VER);
    P.ver = version;
    const where = W.length ? ' WHERE ' + W.join(' AND ') : '';
    const total = db.prepare('SELECT COUNT(*) c FROM stations s' + where).get(P).c;
    const items = db.prepare(`SELECT s.code,s.name,s.area,s.island,s.kab_kota,s.provinsi,s.lat,s.lon,(${VER}) in_schedules,(SELECT COUNT(DISTINCT train_id) FROM stops x WHERE x.station_id=s.id AND x.version_id=@ver) trains
      FROM stations s${where} ORDER BY s.name COLLATE NOCASE LIMIT @lim OFFSET @off`).all({ ...P, lim: p.limit, off: (p.page - 1) * p.limit });
    res.json({ ...meta(total, p), version, items });
  });
  r.post('/stations', (req, res) => {
    const { value, errors } = D.cleanStation(req.body); if (errors.length) return bad(res, errors);
    if (D.stationRow(db, value.code)) throw httpError(409, 'Kode stasiun ' + value.code + ' sudah ada.', 'code');
    db.transaction(() => D.saveStation(db, actor(req), value))();
    A(req, 'station_created', 'station:' + value.code); res.status(201).json({ ok: true, station: D.stationRow(db, value.code) });
  });
  r.patch('/stations/:code', (req, res) => {
    const old = stationIn(req.params.code); if (!old) throw httpError(404, 'Stasiun tidak ditemukan.');
    const body = { ...req.body }; delete body.code;    // code (and therefore id STN-<code>) is immutable
    const { value, errors } = D.cleanStation(body, { partial: true }); if (errors.length) return bad(res, errors);
    db.transaction(() => D.saveStation(db, actor(req), { ...value, code: old.code }))();
    A(req, 'station_updated', 'station:' + old.code); res.json({ ok: true, station: D.stationRow(db, old.code) });
  });
  r.delete('/stations/:code', (req, res) => {
    const s = stationIn(req.params.code); if (!s) throw httpError(404, 'Stasiun tidak ditemukan.');
    if (req.body.confirm !== s.code) throw httpError(400, 'Ketik kode stasiun untuk konfirmasi.');
    const n = db.prepare('SELECT COUNT(DISTINCT train_id) c FROM stops WHERE station_id=?').get('STN-' + s.code).c;
    if (n) throw httpError(409, 'Stasiun masih dilalui ' + n + ' perjalanan. Ubah jadwal perjalanan tersebut terlebih dahulu.');
    db.transaction(() => { db.prepare('DELETE FROM stations WHERE code=? COLLATE NOCASE').run(s.code); D.logChange(db, actor(req), { entity: 'station', entity_id: s.code, action: 'delete', old: s }); })();
    appdb.prepare("DELETE FROM favorites WHERE kind='station' AND ref=?").run(s.code);
    A(req, 'station_deleted', 'station:' + s.code, { name: s.name }); res.json({ ok: true });
  });

  // ================= trains + schedule
  r.get('/trains', (req, res) => {
    const p = paging(req), W = [], P = {}; const version = versionOf(req.query.version);
    W.push('t.version_id=@ver'); P.ver = version;
    if (req.query.q) { W.push("(t.name LIKE @q ESCAPE '\\' OR t.no LIKE @q ESCAPE '\\' OR t.relasi LIKE @q ESCAPE '\\')"); P.q = likeEsc(String(req.query.q).slice(0, 80)); }
    if (req.query.category) { W.push('t.category=@cat'); P.cat = String(req.query.category); }
    if (req.query.region) { W.push('t.region_doc=@reg'); P.reg = String(req.query.region); }
    const where = ' WHERE ' + W.join(' AND ');
    const total = db.prepare('SELECT COUNT(*) c FROM trains t' + where).get(P).c;
    const items = db.prepare(`SELECT t.id,t.no,t.name,t.relasi,t.region_doc,t.category,t.class,t.facultative,t.dep,t.arr,t.n_stops FROM trains t${where} ORDER BY t.name COLLATE NOCASE, t.no LIMIT @lim OFFSET @off`).all({ ...P, lim: p.limit, off: (p.page - 1) * p.limit }).map((x) => ({ ...x, facultative: !!x.facultative }));
    res.json({ ...meta(total, p), version, items });
  });
  const detail = (id) => {
    const t = D.trainRow(db, id); if (!t) throw httpError(404, 'KA tidak ditemukan.');
    const d = db.prepare('SELECT dep,arr,n_stops FROM trains WHERE id=?').get(id);
    const stops = db.prepare('SELECT s.seq, st.code, st.name, s.arr, s.day_arr, s.dep, s.day_dep, s.kind, s.note FROM stops s JOIN stations st ON st.id=s.station_id WHERE s.train_id=? AND s.version_id=? ORDER BY s.seq').all(id, t.version_id);
    return { ...t, facultative: !!t.facultative, ...d, stops };
  };
  r.get('/trains/:id', (req, res) => res.json(detail(req.params.id)));
  r.post('/trains', (req, res) => {
    const version = versionOf(req.body.version);
    const { value, errors } = D.cleanTrain(req.body, { categories: D.categoryIds(db) });
    let id = String(req.body.id || '').trim(); if (!errors.length) { id = id || D.defaultTrainId(value); if (!D.validTrainId(id)) errors.push({ field: 'id', message: 'ID KA tidak valid.' }); }
    let stops = null, warnings = [];
    if (!errors.length && Array.isArray(req.body.stops)) { const c = D.cleanStops(req.body.stops, D.stationLookup(db)); if (c.errors.length) errors.push(...c.errors.map((e) => ({ field: 'stops', message: (e.row ? 'Baris ' + e.row + ': ' : '') + e.message }))); stops = c.stops; warnings = c.warnings; }
    if (errors.length) return bad(res, errors);
    if (D.trainRow(db, id)) throw httpError(409, 'KA dengan ID ' + id + ' sudah ada. Ubah nomor/wilayah, atau isi ID khusus (mis. ' + id + '#RELASI).', 'no');
    db.transaction(() => { D.saveTrain(db, actor(req), id, value, { create: true, version }); if (stops) D.replaceStops(db, actor(req), id, stops); })();
    A(req, 'train_created', 'train:' + id, { version }); res.status(201).json({ ok: true, id, version, warnings });
  });
  r.patch('/trains/:id', (req, res) => {
    const old = D.trainRow(db, req.params.id); if (!old) throw httpError(404, 'KA tidak ditemukan.');
    const body = { ...req.body }; delete body.id;
    const { value, errors } = D.cleanTrain(body, { partial: true, categories: D.categoryIds(db) }); if (errors.length) return bad(res, errors);
    db.transaction(() => D.saveTrain(db, actor(req), old.id, value))();
    A(req, 'train_updated', 'train:' + old.id); res.json({ ok: true });
  });
  r.put('/trains/:id/stops', (req, res) => {
    const t = D.trainRow(db, req.params.id); if (!t) throw httpError(404, 'KA tidak ditemukan.');
    const c = D.cleanStops(req.body.stops, D.stationLookup(db));
    if (c.errors.length) return bad(res, c.errors.map((e) => ({ row: e.row, field: e.field, message: (e.row ? 'Baris ' + e.row + ': ' : '') + e.message })));
    db.transaction(() => D.replaceStops(db, actor(req), t.id, c.stops))();
    A(req, 'schedule_replaced', 'train:' + t.id, { stops: c.stops.length }); res.json({ ok: true, warnings: c.warnings, train: db.prepare('SELECT dep,arr,n_stops FROM trains WHERE id=?').get(t.id) });
  });
  r.delete('/trains/:id', (req, res) => {
    const t = D.trainRow(db, req.params.id); if (!t) throw httpError(404, 'KA tidak ditemukan.');
    if (req.body.confirm !== t.no) throw httpError(400, 'Ketik nomor KA untuk konfirmasi penghapusan.');
    db.transaction(() => { const old = { ...t, stops: D.stopsOf(db, t.id) }; db.prepare('DELETE FROM trains WHERE id=?').run(t.id); D.refreshStationFlags(db); D.logChange(db, actor(req), { entity: 'train', entity_id: t.id, action: 'delete', old }); })();
    appdb.prepare("DELETE FROM favorites WHERE kind='train' AND ref=?").run(t.id);
    A(req, 'train_deleted', 'train:' + t.id, { name: t.name, no: t.no }); res.json({ ok: true });
  });

  // ================= export
  const COLS = { stations: ['code', 'name', 'area', 'island', 'kab_kota', 'provinsi', 'lat', 'lon'], trains: ['id', ...D.TRAIN_FIELDS], schedules: ['train_id', 'seq', 'station_code', 'arr', 'dep', 'kind', 'note'] };
  const dataset = (entity, version) => ({
    stations: () => db.prepare(`SELECT ${COLS.stations.join(',')} FROM stations WHERE in_schedules=1 OR in_master_list=1 ORDER BY code`).all(),
    trains: () => db.prepare(`SELECT ${COLS.trains.join(',')} FROM trains WHERE version_id=? ORDER BY id`).all(version).map((t) => ({ ...t, facultative: !!t.facultative })),
    schedules: () => db.prepare('SELECT s.train_id,s.seq,st.code station_code,s.arr,s.dep,s.kind,s.note FROM stops s JOIN stations st ON st.id=s.station_id WHERE s.version_id=? ORDER BY s.train_id,s.seq').all(version),
  }[entity]());
  r.get('/export', (req, res) => {
    const entity = String(req.query.entity || 'bundle'), format = String(req.query.format || 'json');
    if (![...Object.keys(COLS), 'bundle'].includes(entity) || !['json', 'csv'].includes(format)) throw httpError(400, 'Parameter entity/format tidak valid.');
    if (entity === 'bundle' && format === 'csv') throw httpError(400, 'Bundle hanya tersedia dalam JSON; unduh CSV per entitas.');
    const version = versionOf(req.query.version);
    let body, rows;
    if (entity === 'bundle') { const b = { format: 'gapeka-bundle-v1', version, exported_at: new Date().toISOString(), categories: db.prepare('SELECT id,name FROM categories').all(), stations: dataset('stations', version), trains: dataset('trains', version), schedules: dataset('schedules', version) }; rows = b.stations.length + b.trains.length + b.schedules.length; body = JSON.stringify(b); }
    else { const d = dataset(entity, version); rows = d.length; body = format === 'json' ? JSON.stringify(d) : csv.stringify(COLS[entity], d); }
    A(req, 'data_export', entity, { format, rows, version });
    res.set({ 'Content-Type': format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="gapeka-${entity}-${version}-${today()}.${format}"`, 'Cache-Control': 'no-store' }).send(body);
  });
  r.get('/template', (req, res) => {
    const entity = String(req.query.entity || ''); if (!COLS[entity]) throw httpError(400, 'Entitas tidak valid.');
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="templat-${entity}.csv"` }).send(csv.stringify(COLS[entity], []));
  });

  // ================= import (preview -> commit)
  const summarize = (plan, limit) => { const err = plan.rows.filter((x) => x.action === 'error'), ok = plan.rows.filter((x) => x.action !== 'error'); const shown = [...err.slice(0, 200), ...ok.slice(0, limit)]; return { total: plan.total, counts: plan.counts, rows: shown, truncated: shown.length < plan.rows.length }; };
  r.post('/import/preview', fileUpload, async (req, res) => {
    gc();
    if (!req.file) throw httpError(400, 'Pilih berkas JSON, CSV, atau Excel (.xlsx).');
    const entity = String(req.body.entity || ''), mode = req.body.mode === 'add_only' ? 'add_only' : 'upsert';
    if (!I.ENTITIES.includes(entity)) throw httpError(400, 'Jenis data tidak valid.');
    const version = versionOf(req.body.version);
    const parsed = await I.parseFile(req.file.buffer, req.file.originalname);
    const norm = I.normalize(entity, parsed.data), plan = I.buildPlan(db, norm, mode, version);
    const mine = [...staging.entries()].filter(([, v]) => v.admin === req.user.id); if (mine.length >= 5) staging.delete(mine[0][0]);
    const token = crypto.randomBytes(18).toString('base64url');
    staging.set(token, { at: Date.now(), admin: req.user.id, norm, entity, mode, version, filename: String(req.file.originalname || 'unggahan').slice(0, 120), format: parsed.format });
    res.json({ token, filename: req.file.originalname, format: parsed.format, entity, mode, version, expires_in: STAGE_TTL / 1000, ...summarize(plan, 100), warnings: plan.rows.flatMap((x) => (x.warnings || []).map((w) => x.key + ': ' + w)).slice(0, 30) });
  });
  async function backup() {
    const dir = path.join(path.dirname(db.name), 'backups'); fs.mkdirSync(dir, { recursive: true });
    const name = 'gapeka-' + new Date().toISOString().replace(/[:.]/g, '-') + '.db'; await db.backup(path.join(dir, name));
    fs.readdirSync(dir).filter((f) => /^gapeka-.*\.db$/.test(f)).sort().slice(0, -KEEP_BACKUPS).forEach((f) => { try { fs.unlinkSync(path.join(dir, f)); } catch { /* ignore */ } });
    return name;
  }
  r.post('/import/commit', async (req, res) => {
    gc();
    const st = staging.get(String(req.body.token || ''));
    if (!st || st.admin !== req.user.id) throw httpError(400, 'Sesi pratinjau tidak ditemukan atau sudah kedaluwarsa. Unggah ulang berkas.');
    let plan = I.buildPlan(db, st.norm, st.mode, st.version);
    if (plan.counts.error && req.body.skip_invalid !== true) return res.status(400).json({ error: plan.counts.error + ' baris tidak valid. Perbaiki berkas, atau centang "lewati baris tidak valid".', ...summarize(plan, 0) });
    const changes = plan.counts.create + plan.counts.update;
    const errors = plan.rows.filter((x) => x.action === 'error').slice(0, 1000);
    const base = { actor: req.user, filename: st.filename, format: st.format, entity: st.entity, mode: st.mode };
    const logRow = (status, backupName, importId) => {
      const v = [req.user.id, req.user.username, st.filename, st.format, st.entity, st.mode, plan.total, plan.counts.create, plan.counts.update, plan.counts.unchanged, plan.counts.skip_duplicate, plan.counts.error, status, backupName, JSON.stringify(errors)];
      if (importId) { db.prepare('UPDATE import_log SET actor_id=?,actor_name=?,filename=?,format=?,entity=?,mode=?,total=?,created=?,updated=?,unchanged=?,skipped=?,failed=?,status=?,backup=?,errors=? WHERE id=?').run(...v, importId); return importId; }
      return Number(db.prepare('INSERT INTO import_log (actor_id,actor_name,filename,format,entity,mode,total,created,updated,unchanged,skipped,failed,status,backup,errors) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...v).lastInsertRowid);
    };
    if (!changes) { const id = logRow('tidak ada perubahan', null); staging.delete(req.body.token); return res.json({ ok: true, import_id: id, counts: plan.counts, message: 'Tidak ada perubahan yang perlu diterapkan.' }); }
    const backupName = await backup();
    let importId;
    try {
      db.transaction(() => { importId = logRow('berjalan', backupName); I.applyPlan(db, plan, { id: req.user.id, username: req.user.username }, importId, st.version); logRow(plan.counts.error ? 'sebagian' : 'selesai', backupName, importId); })();
    } catch (e) { console.error('import failed', e); const id = logRow('gagal', backupName); throw httpError(500, 'Impor gagal dan dibatalkan seluruhnya (data tidak berubah). Rincian ada di riwayat impor #' + id + '.'); }
    staging.delete(req.body.token);
    A(req, 'data_import', st.entity + ':' + st.filename, { import_id: importId, counts: plan.counts });
    res.json({ ok: true, import_id: importId, counts: plan.counts, backup: backupName });
  });
  r.get('/imports', (req, res) => {
    const p = paging(req, 15), total = db.prepare('SELECT COUNT(*) c FROM import_log').get().c;
    res.json({ ...meta(total, p), items: db.prepare('SELECT id,at,actor_name,filename,format,entity,mode,total,created,updated,unchanged,skipped,failed,status,backup FROM import_log ORDER BY id DESC LIMIT ? OFFSET ?').all(p.limit, (p.page - 1) * p.limit) });
  });
  r.get('/imports/:id', (req, res) => { const x = db.prepare('SELECT * FROM import_log WHERE id=?').get(req.params.id); if (!x) throw httpError(404, 'Riwayat impor tidak ditemukan.'); res.json({ ...x, errors: JSON.parse(x.errors || '[]') }); });
  r.get('/imports/:id/errors.csv', (req, res) => {
    const x = db.prepare('SELECT errors FROM import_log WHERE id=?').get(req.params.id); if (!x) throw httpError(404, 'Riwayat impor tidak ditemukan.');
    const rows = JSON.parse(x.errors || '[]').flatMap((e) => e.errors.map((m) => ({ baris: e.n, jenis: e.entity, kunci: e.key, pesan: m })));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="impor-${req.params.id}-gagal.csv"` }).send(csv.stringify(['baris', 'jenis', 'kunci', 'pesan'], rows));
  });

  // ================= change history
  r.get('/changes', (req, res) => {
    const p = paging(req, 25), W = [], P = {};
    if (['station', 'train', 'schedule', 'category'].includes(req.query.entity)) { W.push('entity=@e'); P.e = req.query.entity; }
    if (['create', 'update', 'delete', 'replace_stops'].includes(req.query.action)) { W.push('action=@a'); P.a = req.query.action; }
    if (req.query.source === 'import' || req.query.source === 'manual') { W.push('source=@s'); P.s = req.query.source; }
    if (req.query.import_id) { W.push('import_id=@i'); P.i = Number(req.query.import_id) || 0; }
    if (req.query.q) { W.push("(entity_id LIKE @q ESCAPE '\\' OR actor_name LIKE @q ESCAPE '\\')"); P.q = likeEsc(String(req.query.q).slice(0, 60)); }
    const where = W.length ? ' WHERE ' + W.join(' AND ') : '';
    const total = db.prepare('SELECT COUNT(*) c FROM change_log' + where).get(P).c;
    res.json({ ...meta(total, p), items: db.prepare('SELECT id,at,actor_name,entity,entity_id,action,source,import_id FROM change_log' + where + ' ORDER BY id DESC LIMIT @lim OFFSET @off').all({ ...P, lim: p.limit, off: (p.page - 1) * p.limit }) });
  });
  r.get('/changes/:id', (req, res) => { const x = db.prepare('SELECT * FROM change_log WHERE id=?').get(req.params.id); if (!x) throw httpError(404, 'Catatan tidak ditemukan.'); res.json({ ...x, old: x.old_json ? JSON.parse(x.old_json) : null, new: x.new_json ? JSON.parse(x.new_json) : null }); });
  return r;
};
