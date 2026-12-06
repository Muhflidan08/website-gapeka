// Admin: station coordinate integration (upload source files -> dry-run report -> apply) and the human review queue.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { httpError } = require('../http');
const { audit } = require('../appdb');
const { likeEsc, int } = require('../util');
const C = require('../coords');
const D = require('../dataops');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 3, fields: 6 } })
  .fields([{ name: 'primary', maxCount: 1 }, { name: 'compare', maxCount: 2 }]);
const parseUpload = (req, res, next) => upload(req, res, (e) => (e ? next(e.name === 'MulterError' ? httpError(e.code === 'LIMIT_FILE_SIZE' ? 413 : 400, e.code === 'LIMIT_FILE_SIZE' ? 'Ukuran berkas maksimal 15 MB.' : 'Unggahan tidak valid.') : e) : next()));
const STATUSES = ['auto_verified', 'auto', 'review', 'invalid', 'not_found', 'confirmed', 'manual', 'rejected'];
const TTL = 30 * 60 * 1000;
const label = (v, d) => String(v || d).trim().slice(0, 80) || d;

module.exports = (db, appdb) => {
  const r = express.Router(); const staging = new Map();
  const A = (req, action, target, m) => audit(appdb, req.user.id, action, target, m);
  const actor = (req) => ({ id: req.user.id, username: req.user.username });
  const gc = () => { const n = Date.now(); for (const [k, v] of staging) if (n - v.at > TTL) staging.delete(k); };
  const short = (data, n) => ({ ...data, all: undefined, review: data.review.slice(0, n), invalid: data.invalid.slice(0, n), not_found: data.not_found.slice(0, n), source_only: data.source_only.slice(0, n), issues: data.issues.slice(0, n) });

  r.get('/summary', (_req, res) => {
    const c = (sql) => db.prepare(sql).get().c;
    const rows = db.prepare('SELECT COALESCE(coord_status, \'belum_diproses\') s, COUNT(*) n, SUM(in_schedules) sched FROM stations GROUP BY s').all();
    res.json({ stations: c('SELECT COUNT(*) c FROM stations'), in_schedules: c('SELECT COUNT(*) c FROM stations WHERE in_schedules=1'), with_coords: c('SELECT COUNT(*) c FROM stations WHERE lat IS NOT NULL'), with_coords_in_schedules: c('SELECT COUNT(*) c FROM stations WHERE lat IS NOT NULL AND in_schedules=1'),
      reviewed_in_schedules: c("SELECT COUNT(*) c FROM stations WHERE in_schedules=1 AND coord_status IN ('confirmed','manual')"), by_status: Object.fromEntries(rows.map((x) => [x.s, { n: x.n, in_schedules: x.sched || 0 }])),
      runs: db.prepare('SELECT id,at,actor_name,sources,counts,applied,backup FROM coord_runs ORDER BY id DESC LIMIT 5').all().map((x) => ({ ...x, sources: JSON.parse(x.sources), counts: JSON.parse(x.counts) })) });
  });

  // ---- dry run
  r.post('/preview', parseUpload, async (req, res) => {
    gc(); const f = req.files || {};
    if (!f.primary || !f.primary[0]) throw httpError(400, 'Pilih berkas sumber utama (HUBNET JSON/Excel).');
    const sources = [];
    const p0 = await C.parseSource(f.primary[0].buffer, f.primary[0].originalname, label(req.body.primary_label, 'HUBNET Kemenhub (dataset 424)')); p0.role = 'primary'; sources.push(p0);
    for (const [i, file] of (f.compare || []).entries()) { const s = await C.parseSource(file.buffer, file.originalname, label((req.body.compare_label || '').split('|')[i], 'Pembanding ' + (i + 1))); s.role = 'compare'; sources.push(s); }
    const plan = C.plan(db, sources), data = C.reportData(plan);
    const mine = [...staging.entries()].filter(([, v]) => v.admin === req.user.id); if (mine.length >= 3) staging.delete(mine[0][0]);
    const token = crypto.randomBytes(18).toString('base64url'); staging.set(token, { at: Date.now(), admin: req.user.id, sources, data });
    res.json({ token, ...short(data, 100), expires_in: TTL / 1000 });
  });
  r.get('/report.csv', (req, res) => {
    let data;
    if (req.query.token) { const st = staging.get(String(req.query.token)); if (!st || st.admin !== req.user.id) throw httpError(404, 'Pratinjau sudah kedaluwarsa.'); data = st.data; }
    else { const run = db.prepare('SELECT report FROM coord_runs WHERE id=?').get(req.query.run); if (!run) throw httpError(404, 'Run tidak ditemukan.'); data = JSON.parse(run.report); }
    const kind = String(req.query.kind || 'review'); const body = C.reportCsv(data, kind);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="koordinat-${kind}.csv"`, 'Cache-Control': 'no-store' }).send(body);
  });
  r.post('/commit', async (req, res) => {
    gc(); const st = staging.get(String(req.body.token || ''));
    if (!st || st.admin !== req.user.id) throw httpError(400, 'Sesi pratinjau tidak ditemukan atau kedaluwarsa. Unggah ulang berkas sumber.');
    const plan = C.plan(db, st.sources);          // recomputed against the current database
    const dir = path.join(path.dirname(db.name), 'backups'); fs.mkdirSync(dir, { recursive: true });
    const backup = 'gapeka-before-coords-' + new Date().toISOString().replace(/[:.]/g, '-') + '.db'; await db.backup(path.join(dir, backup));
    const out = C.apply(db, plan, actor(req), { sources: st.sources, backup }); staging.delete(req.body.token);
    A(req, 'coords_applied', 'run:' + out.runId, { applied: out.applied, counts: plan.summary.all }); res.json({ ok: true, run_id: out.runId, applied: out.applied, backup, summary: plan.summary });
  });

  // ---- review queue
  r.get('/', (req, res) => {
    const page = int(req.query.page, 1, 1, 1e6), limit = int(req.query.limit, 20, 1, 100), W = [], P = {};
    if (req.query.status === 'belum_diproses') W.push('s.coord_status IS NULL'); else if (STATUSES.includes(req.query.status)) { W.push('s.coord_status=@st'); P.st = req.query.status; }
    if (req.query.scope !== 'all') W.push('s.in_schedules=1');
    if (req.query.q) { W.push("(s.name LIKE @q ESCAPE '\\' OR s.code LIKE @q ESCAPE '\\')"); P.q = likeEsc(String(req.query.q).slice(0, 60)); }
    const where = W.length ? ' WHERE ' + W.join(' AND ') : '';
    const total = db.prepare('SELECT COUNT(*) c FROM stations s' + where).get(P).c;
    const items = db.prepare(`SELECT s.code,s.name,s.island,s.area,s.lat,s.lon,s.coord_status,s.coord_source,s.coord_method,s.coord_flags,s.coord_note,s.in_schedules,s.kab_kota FROM stations s${where} ORDER BY CASE s.coord_status WHEN 'review' THEN 0 WHEN 'invalid' THEN 1 WHEN 'not_found' THEN 2 ELSE 3 END, s.name COLLATE NOCASE LIMIT @lim OFFSET @off`).all({ ...P, lim: limit, off: (page - 1) * limit });
    const cq = db.prepare('SELECT id,source,role,src_code,src_name,lat,lon,method,flags,issue,chosen FROM coord_candidates WHERE station_code=? AND run_id=(SELECT MAX(run_id) FROM coord_candidates WHERE station_code=?) ORDER BY chosen DESC, id');
    res.json({ total, page, limit, pages: Math.ceil(total / limit), items: items.map((s) => ({ ...s, flags: s.coord_flags ? JSON.parse(s.coord_flags) : [], candidates: cq.all(s.code, s.code).map((c) => ({ ...c, flags: c.flags ? JSON.parse(c.flags) : [] })) })) });
  });
  const station = (code) => { const s = db.prepare('SELECT * FROM stations WHERE code=? COLLATE NOCASE').get(code); if (!s) throw httpError(404, 'Stasiun tidak ditemukan.'); return s; };
  const write = (req, s, fields, kind) => {
    const old = D.stationRow(db, s.code);
    db.transaction(() => { db.prepare(`UPDATE stations SET lat=@lat,lon=@lon,coord_status=@status,coord_source=@source,coord_ref=@ref,coord_method=@method,coord_note=@note,coord_updated_at=datetime('now') WHERE code=@code`).run({ ...fields, code: s.code });
      D.logChange(db, actor(req), { entity: 'station', entity_id: s.code, action: 'update', source: 'koordinat', old, new_: D.stationRow(db, s.code) }); })();
    A(req, 'coord_' + kind, 'station:' + s.code, { lat: fields.lat, lon: fields.lon, source: fields.source });
  };
  const note = (b) => { const n = String(b.note ?? '').trim(); if (n.length > 300) throw httpError(400, 'Catatan maksimal 300 karakter.'); return n || null; };
  r.post('/:code/accept', (req, res) => {
    const s = station(req.params.code), n = note(req.body); let lat, lon, source, ref = null, method = 'manual', status = 'manual';
    if (req.body.candidate_id) {
      const c = db.prepare('SELECT * FROM coord_candidates WHERE id=? AND station_code=?').get(req.body.candidate_id, s.code); if (!c) throw httpError(404, 'Kandidat tidak ditemukan.');
      lat = c.lat; lon = c.lon; source = c.source + ' (ditinjau admin)'; ref = c.src_ref; method = c.method; status = 'confirmed';
    } else { lat = Number(req.body.lat); lon = Number(req.body.lon); source = 'Input manual admin ' + req.user.username; }
    const k = C.classifyCoord(Number.isFinite(lat) ? lat : NaN, Number.isFinite(lon) ? lon : NaN);
    if (!k.ok) throw httpError(400, 'Koordinat tidak valid (' + (k.issue || 'periksa angka') + '). Lintang -11,5..6,5 dan bujur 94..141,5.', 'lat');
    if (C.outsideIsland(s.island, lat, lon) && req.body.force !== true) throw httpError(409, 'Koordinat berada di luar pulau ' + s.island + '. Kirim ulang dengan konfirmasi bila memang benar.', 'lat');
    write(req, s, { lat, lon, status, source, ref, method, note: n }, 'accepted'); res.json({ ok: true });
  });
  r.post('/:code/confirm', (req, res) => {    // a human looked at an automatic coordinate and agrees
    const s = station(req.params.code); if (s.lat === null) throw httpError(400, 'Stasiun belum punya koordinat.');
    if (!['auto', 'auto_verified', 'review'].includes(s.coord_status)) throw httpError(400, 'Status saat ini tidak perlu dikonfirmasi.');
    write(req, s, { lat: s.lat, lon: s.lon, status: 'confirmed', source: (s.coord_source || 'sumber') + ' (ditinjau admin)', ref: s.coord_ref, method: s.coord_method, note: note(req.body) }, 'confirmed'); res.json({ ok: true });
  });
  r.post('/confirm-bulk', (req, res) => {
    const codes = Array.isArray(req.body.codes) ? req.body.codes.slice(0, 200) : []; let n = 0;
    for (const c of codes) { const s = db.prepare("SELECT * FROM stations WHERE code=? AND lat IS NOT NULL AND coord_status IN ('auto','auto_verified')").get(String(c)); if (s) { write(req, s, { lat: s.lat, lon: s.lon, status: 'confirmed', source: (s.coord_source || 'sumber') + ' (ditinjau admin)', ref: s.coord_ref, method: s.coord_method, note: null }, 'confirmed'); n++; } }
    res.json({ ok: true, confirmed: n });
  });
  r.post('/:code/reject', (req, res) => { const s = station(req.params.code); write(req, s, { lat: null, lon: null, status: 'rejected', source: null, ref: null, method: null, note: note(req.body) || 'Ditandai admin: koordinat tidak tersedia/tidak dapat diverifikasi' }, 'rejected'); res.json({ ok: true }); });
  return r;
};
