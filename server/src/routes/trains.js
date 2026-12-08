const express = require('express');
const { likeEsc, int, list } = require('../util');
const { AREAS, KIND_LABEL } = require('../constants');
const { resolveVersionId, hasVersioning } = require('../versioning');
module.exports = (db) => {
  const r = express.Router();
  const SORTS = { name: 't.name', no: 't.no', dep: 't.dep', arr: 't.arr', km: 't.id' };
  r.get('/', (req, res) => {
    const q = req.query, where = [], p = [];
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, q.version);
    if (versioned) { where.push('t.version_id = ?'); p.push(version); }
    if (q.q) {
      where.push(`(t.name LIKE ? ESCAPE '\\' OR t.no LIKE ? ESCAPE '\\' OR t.relasi LIKE ? ESCAPE '\\' OR so.name LIKE ? ESCAPE '\\' OR sd.name LIKE ? ESCAPE '\\')`);
      const l = likeEsc(q.q); p.push(l, l, l, l, l);
    }
    const cats = list(q.category); if (cats.length) { where.push(`t.category IN (${cats.map(() => '?').join(',')})`); p.push(...cats); }
    const cls = list(q.class); if (cls.length) { where.push(`t.class IN (${cls.map(() => '?').join(',')})`); p.push(...cls); }
    const areas = list(q.area); if (areas.length) { where.push(`EXISTS (SELECT 1 FROM train_areas a WHERE a.train_id=t.id AND a.area IN (${areas.map(() => '?').join(',')}))`); p.push(...areas); }
    if (q.region) { where.push('t.region_doc = ?'); p.push(q.region); }
    if (q.operator) { where.push('t.operator = ?'); p.push(q.operator); }
    if (q.origin) { where.push(`(so.code = ? COLLATE NOCASE OR so.name LIKE ? ESCAPE '\\')`); p.push(q.origin, likeEsc(q.origin)); }
    if (q.dest) { where.push(`(sd.code = ? COLLATE NOCASE OR sd.name LIKE ? ESCAPE '\\')`); p.push(q.dest, likeEsc(q.dest)); }
    if (q.facultative === '1' || q.facultative === '0') { where.push('t.facultative = ?'); p.push(+q.facultative); }
    if (q.station) {
      // station = any station on the route; mode=stop (berhenti) | pass (hanya melintas)
      const kinds = q.mode === 'pass' ? ["'pass'"] : q.mode === 'stop' ? ["'start'", "'end'", "'stop'", "'stop_unscheduled'"] : null;
      where.push(`EXISTS (SELECT 1 FROM stops s JOIN stations st ON st.id=s.station_id WHERE s.train_id=t.id AND (st.code = ? COLLATE NOCASE OR st.name LIKE ? ESCAPE '\\')${kinds ? ` AND s.kind IN (${kinds.join(',')})` : ''})`);
      p.push(q.station, likeEsc(q.station));
    }
    const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const FROM = `FROM trains t LEFT JOIN stations so ON so.id=t.origin_station LEFT JOIN stations sd ON sd.id=t.dest_station ${W}`;
    const total = db.prepare(`SELECT COUNT(*) c ${FROM}`).get(...p).c;
    const limit = int(q.limit, 25, 1, 100), page = int(q.page, 1, 1, 1e6);
    const sort = SORTS[q.sort] || 't.name'; const order = q.order === 'desc' ? 'DESC' : 'ASC';
    const rows = db.prepare(`SELECT t.id,t.no,t.name,t.relasi,t.category,t.subcategory,t.class,t.facultative,t.operator,t.dep,t.arr,t.n_stops,t.region_doc,
        so.code origin_code, so.name origin_name, sd.code dest_code, sd.name dest_name
        ${FROM} ORDER BY ${sort} COLLATE NOCASE ${order}, t.dep ASC, t.id ASC LIMIT ? OFFSET ?`).all(...p, limit, (page - 1) * limit);
    const ar = versioned
      ? db.prepare('SELECT area FROM train_areas WHERE train_id=? AND version_id=? ORDER BY area')
      : db.prepare('SELECT area FROM train_areas WHERE train_id=? ORDER BY area');
    rows.forEach((t) => { t.areas = (versioned ? ar.all(t.id, version) : ar.all(t.id)).map((x) => x.area); t.facultative = !!t.facultative; });
    res.json({ total, page, limit, pages: Math.ceil(total / limit), items: rows, version });
  });
  r.get('/:id', (req, res) => {
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, req.query.version);
    const t = versioned
      ? db.prepare(`SELECT t.*, so.code origin_code, so.name origin_name, sd.code dest_code, sd.name dest_name FROM trains t
      LEFT JOIN stations so ON so.id=t.origin_station LEFT JOIN stations sd ON sd.id=t.dest_station WHERE t.id=? AND t.version_id=?`).get(req.params.id, version)
        || db.prepare(`SELECT t.*, so.code origin_code, so.name origin_name, sd.code dest_code, sd.name dest_name FROM trains t
      LEFT JOIN stations so ON so.id=t.origin_station LEFT JOIN stations sd ON sd.id=t.dest_station WHERE t.id=?`).get(req.params.id)
      : db.prepare(`SELECT t.*, so.code origin_code, so.name origin_name, sd.code dest_code, sd.name dest_name FROM trains t
      LEFT JOIN stations so ON so.id=t.origin_station LEFT JOIN stations sd ON sd.id=t.dest_station WHERE t.id=?`).get(req.params.id);
    if (!t) return res.status(404).json({ error: 'KA tidak ditemukan' });
    t.facultative = !!t.facultative; t.unmapped_stations = t.unmapped_stations ? JSON.parse(t.unmapped_stations) : [];
    const v = t.version_id || version;
    t.areas = (versioned
      ? db.prepare('SELECT area FROM train_areas WHERE train_id=? AND version_id=? ORDER BY area').all(t.id, v)
      : db.prepare('SELECT area FROM train_areas WHERE train_id=? ORDER BY area').all(t.id)
    ).map((x) => ({ code: x.area, name: (AREAS[x.area] || [x.area])[0] }));
    t.stops = (versioned
      ? db.prepare(`SELECT s.seq, st.code, st.name, st.area, s.arr, s.day_arr, s.dep, s.day_dep, s.kind, s.note, s.flags
      FROM stops s JOIN stations st ON st.id=s.station_id WHERE s.train_id=? AND s.version_id=? ORDER BY s.seq`).all(t.id, v)
      : db.prepare(`SELECT s.seq, st.code, st.name, st.area, s.arr, s.day_arr, s.dep, s.day_dep, s.kind, s.note, s.flags
      FROM stops s JOIN stations st ON st.id=s.station_id WHERE s.train_id=? ORDER BY s.seq`).all(t.id)
    ).map((s) => ({ ...s, label: KIND_LABEL[s.kind], flags: s.flags ? JSON.parse(s.flags) : [], stops_here: ['start', 'end', 'stop', 'stop_unscheduled'].includes(s.kind) }));
    t.stop_count = t.stops.filter((s) => s.stops_here).length;
    t.version = v;
    res.json(t);
  });
  return r;
};
