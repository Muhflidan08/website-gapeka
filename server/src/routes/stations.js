const express = require('express');
const { likeEsc, int, list } = require('../util');
const { AREAS, KIND_LABEL } = require('../constants');
const { resolveVersionId, hasVersioning } = require('../versioning');
module.exports = (db) => {
  const r = express.Router();
  r.get('/', (req, res) => {
    const q = req.query, where = [], p = [];
    if (q.q) { where.push(`(s.name LIKE ? ESCAPE '\\' OR s.code LIKE ? ESCAPE '\\' OR s.kab_kota LIKE ? ESCAPE '\\')`); const l = likeEsc(q.q); p.push(l, l, l); }
    const areas = list(q.area); if (areas.length) { where.push(`s.area IN (${areas.map(() => '?').join(',')})`); p.push(...areas); }
    if (q.island) { where.push('s.island = ?'); p.push(q.island); }
    if (q.unmapped === '1') where.push('s.area IS NULL');
    if (q.scheduled !== '0') where.push('s.in_schedules = 1');   // default: only stations that appear in GAPEKA
    if (q.train) { where.push('EXISTS (SELECT 1 FROM stops x WHERE x.station_id=s.id AND x.train_id=?)'); p.push(q.train); }
    const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) c FROM stations s ${W}`).get(...p).c;
    const limit = int(q.limit, 50, 1, 200), page = int(q.page, 1, 1, 1e6);
    const sort = q.sort === 'code' ? 's.code' : 's.name';
    const items = db.prepare(`SELECT s.code,s.name,s.area,s.island,s.kab_kota,s.provinsi,s.lat,s.lon,s.coord_status,s.area_match FROM stations s ${W}
      ORDER BY ${sort} COLLATE NOCASE ${q.order === 'desc' ? 'DESC' : 'ASC'} LIMIT ? OFFSET ?`).all(...p, limit, (page - 1) * limit);
    items.forEach((s) => { s.area_name = s.area ? (AREAS[s.area] || [s.area])[0] : null; });
    res.json({ total, page, limit, pages: Math.ceil(total / limit), items });
  });
  r.get('/top/busiest', (req, res) => {
    const n = int(req.query.limit, 8, 1, 30);
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, req.query.version);
    const rows = versioned
      ? db.prepare(`SELECT st.code, st.name, st.area, COUNT(DISTINCT t.id) trains FROM stops s
      JOIN trains t ON t.id=s.train_id JOIN stations st ON st.id=s.station_id
      WHERE t.category NOT IN ('dinas') AND s.kind IN ('start','end','stop','stop_unscheduled') AND t.version_id=? AND s.version_id=?
      GROUP BY st.id ORDER BY trains DESC LIMIT ?`).all(version, version, n)
      : db.prepare(`SELECT st.code, st.name, st.area, COUNT(DISTINCT t.id) trains FROM stops s
      JOIN trains t ON t.id=s.train_id JOIN stations st ON st.id=s.station_id
      WHERE t.category NOT IN ('dinas') AND s.kind IN ('start','end','stop','stop_unscheduled')
      GROUP BY st.id ORDER BY trains DESC LIMIT ?`).all(n);
    rows.forEach((x) => { x.area_name = x.area ? (AREAS[x.area] || [x.area])[0] : null; });
    res.json(rows);
  });
  r.get('/:code', (req, res) => {
    const s = db.prepare('SELECT * FROM stations WHERE code = ? COLLATE NOCASE').get(req.params.code);
    if (!s) return res.status(404).json({ error: 'Stasiun tidak ditemukan' });
    s.area_name = s.area ? (AREAS[s.area] || [s.area])[0] : null;
    s.data_flags = s.data_flags ? JSON.parse(s.data_flags) : null;
    const withDinas = req.query.dinas === '1';
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, req.query.version);
    // Dinas (lokomotif/rangkaian) hanya punya stasiun awal-akhir -> disembunyikan kecuali diminta
    const rows = versioned
      ? db.prepare(`SELECT t.id,t.no,t.name,t.relasi,t.category,t.class,t.facultative,t.origin_station,t.dest_station,
        s2.arr,s2.day_arr,s2.dep,s2.day_dep,s2.kind,s2.note
      FROM stops s2 JOIN trains t ON t.id=s2.train_id WHERE s2.station_id=? AND t.version_id=? AND s2.version_id=? ${withDinas ? '' : "AND t.category!='dinas'"}
      ORDER BY t.category, COALESCE(s2.dep,s2.arr), t.no`).all(s.id, version, version)
      : db.prepare(`SELECT t.id,t.no,t.name,t.relasi,t.category,t.class,t.facultative,t.origin_station,t.dest_station,
        s2.arr,s2.day_arr,s2.dep,s2.day_dep,s2.kind,s2.note
      FROM stops s2 JOIN trains t ON t.id=s2.train_id WHERE s2.station_id=? ${withDinas ? '' : "AND t.category!='dinas'"}
      ORDER BY t.category, COALESCE(s2.dep,s2.arr), t.no`).all(s.id);
    const groups = {};
    for (const x of rows) {
      const stops = ['start', 'end', 'stop', 'stop_unscheduled'].includes(x.kind);
      const g = (groups[x.category] ||= { berhenti: [], melintas: [] });
      const item = { train_id: x.id, no: x.no, name: x.name, relasi: x.relasi, class: x.class, facultative: !!x.facultative,
        kind: x.kind, label: KIND_LABEL[x.kind], arr: x.arr, dep: x.dep, day_arr: x.day_arr, day_dep: x.day_dep, note: x.note };
      if (x.kind === 'pass') { item.waktu_lintas = x.dep || x.arr; g.melintas.push(item); } else g.berhenti.push(item);
    }
    const cats = db.prepare('SELECT id,name FROM categories').all();
    res.json({ station: s, total_trains: rows.length, groups: cats.filter((c) => groups[c.id]).map((c) => ({ category: c.id, name: c.name, ...groups[c.id] })),
      notes: ['Dokumen GAPEKA Jawa tidak mencantumkan stasiun yang dilewati langsung, sehingga di Jawa hanya KA yang berhenti/berangkat/tiba yang tampil.'],
      version });
  });
  return r;
};
