const express = require('express');
const { likeEsc, int, list, hhmm } = require('../util');
const { AREAS, KIND_LABEL } = require('../constants');
const { resolveVersionId, hasVersioning } = require('../versioning');
const { matchStations } = require('../station-match');
const marks = (n) => Array.from({ length: n }, () => '?').join(',');

module.exports = (db) => {
  const r = express.Router();
  const SORTS = { name: 't.name', no: 't.no', dep: 't.dep', arr: 't.arr', km: 't.id' };
  r.get('/', (req, res) => {
    const q = req.query, where = [], p = [];
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, q.version);
    const limit = int(q.limit, 25, 1, 100), page = int(q.page, 1, 1, 1e6);
    if (versioned) { where.push('t.version_id = ?'); p.push(version); }

    // "Dari -> ke": origin is where the passenger boards, dest where they alight, in that order.
    // dep_after/dep_before keep journeys whose boarding departure falls inside a 24h clock window
    // (HH:MM). When the window wraps past midnight (e.g. 20:00 -> 04:00) the two bounds are combined
    // with OR instead of AND, so "malam" still includes early-morning departures.
    const fromList = q.origin ? matchStations(db, q.origin) : [];
    const toList = q.dest ? matchStations(db, q.dest) : [];
    const fromIds = fromList.map((x) => x.id), toIds = toList.map((x) => x.id);
    const depAfter = hhmm(q.dep_after);
    const depBefore = hhmm(q.dep_before);
    // A departure window on the given time column. Handles the wrap-around case (20:00 → 04:00).
    const windowSql = (col) => {
      if (depAfter && depBefore) {
        if (depAfter <= depBefore) return { sql: `${col} >= ? AND ${col} <= ?`, params: [depAfter, depBefore] };
        return { sql: `(${col} >= ? OR ${col} <= ?)`, params: [depAfter, depBefore] };
      }
      if (depAfter) return { sql: `${col} >= ?`, params: [depAfter] };
      if (depBefore) return { sql: `${col} <= ?`, params: [depBefore] };
      return null;
    };
    const addWindow = (col) => { const w = windowSql(col); if (w) { where.push(w.sql); p.push(...w.params); } };
    const segmentMeta = (q.origin || q.dest || depAfter || depBefore) ? {
      from: fromList[0] ? { code: fromList[0].code, name: fromList[0].name } : null,
      to: toList[0] ? { code: toList[0].code, name: toList[0].name } : null,
      asked_from: !!q.origin, asked_to: !!q.dest,
      dep_after: depAfter, dep_before: depBefore,
      resolved_from: fromIds.length, resolved_to: toIds.length,
      ordered: fromIds.length > 0 && toIds.length > 0,
    } : null;
    // A station that matches nothing can never produce a journey; answer without scanning stops.
    if ((q.origin && !fromIds.length) || (q.dest && !toIds.length)) {
      return res.json({ total: 0, page, limit, pages: 0, items: [], version, segment: segmentMeta });
    }

    // Segment stops are joined by train, filtered to the resolved station ids, and reduced to the
    // first relevant visit with a correlated MIN(seq). That keeps one row per train and lets SQLite
    // drive the query from the stops(station_id) index rather than scanning the whole schedule.
    const joinVersion = versioned ? ' AND %%T%%.version_id=?' : '';
    const J = (alias) => joinVersion.replace(/%%T%%/g, alias);
    let joins = '', jp = [];
    // Only real stops can be boarded or alighted; a train that just runs through (kind 'pass')
    // has times in the source but is not a valid boarding/alighting point.
    const BOARD = "('start','stop','stop_unscheduled')";
    const ALIGHT = "('end','stop','stop_unscheduled')";
    if (fromIds.length && toIds.length) {
      joins = `JOIN stops x ON x.train_id=t.id${J('x')} AND x.dep IS NOT NULL AND x.kind IN ${BOARD} AND x.station_id IN (${marks(fromIds.length)})
          AND x.seq=(SELECT MIN(xs.seq) FROM stops xs WHERE xs.train_id=t.id${J('xs')} AND xs.station_id IN (${marks(fromIds.length)}) AND xs.dep IS NOT NULL AND xs.kind IN ${BOARD})
        JOIN stops y ON y.train_id=t.id${J('y')} AND y.arr IS NOT NULL AND y.kind IN ${ALIGHT} AND y.station_id IN (${marks(toIds.length)}) AND y.seq>x.seq
          AND y.seq=(SELECT MIN(ys.seq) FROM stops ys WHERE ys.train_id=t.id${J('ys')} AND ys.station_id IN (${marks(toIds.length)}) AND ys.arr IS NOT NULL AND ys.kind IN ${ALIGHT} AND ys.seq>x.seq)
        JOIN stations sf ON sf.id=x.station_id JOIN stations st2 ON st2.id=y.station_id`;
      if (versioned) jp = [version, ...fromIds, version, ...fromIds, version, ...toIds, version, ...toIds];
      else jp = [...fromIds, ...fromIds, ...toIds, ...toIds];
      addWindow('x.dep');
    } else if (fromIds.length) {
      joins = `JOIN stops x ON x.train_id=t.id${J('x')} AND x.dep IS NOT NULL AND x.kind IN ${BOARD} AND x.station_id IN (${marks(fromIds.length)})
          AND x.seq=(SELECT MIN(xs.seq) FROM stops xs WHERE xs.train_id=t.id${J('xs')} AND xs.station_id IN (${marks(fromIds.length)}) AND xs.dep IS NOT NULL AND xs.kind IN ${BOARD})
        JOIN stations sf ON sf.id=x.station_id`;
      if (versioned) jp = [version, ...fromIds, version, ...fromIds];
      else jp = [...fromIds, ...fromIds];
      addWindow('x.dep');
    } else if (toIds.length) {
      joins = `JOIN stops y ON y.train_id=t.id${J('y')} AND y.arr IS NOT NULL AND y.kind IN ${ALIGHT} AND y.station_id IN (${marks(toIds.length)})
          AND y.seq=(SELECT MIN(ys.seq) FROM stops ys WHERE ys.train_id=t.id${J('ys')} AND ys.station_id IN (${marks(toIds.length)}) AND ys.arr IS NOT NULL AND ys.kind IN ${ALIGHT})
        JOIN stations st2 ON st2.id=y.station_id`;
      if (versioned) jp = [version, ...toIds, version, ...toIds];
      else jp = [...toIds, ...toIds];
      // No boarding station was given, so the window refers to the train's first departure.
      addWindow('t.dep');
    } else { addWindow('t.dep'); }

    if (q.q) {
      where.push(`(t.name LIKE ? ESCAPE '\\' OR t.no LIKE ? ESCAPE '\\' OR t.relasi LIKE ? ESCAPE '\\' OR so.name LIKE ? ESCAPE '\\' OR sd.name LIKE ? ESCAPE '\\')`);
      const l = likeEsc(q.q); p.push(l, l, l, l, l);
    }
    const cats = list(q.category); if (cats.length) { where.push(`t.category IN (${marks(cats.length)})`); p.push(...cats); }
    const cls = list(q.class);
    if (cls.length) {
      // A value ending in "*" matches every raw class with that prefix (e.g. "Commuter*" covers
      // "Commuter Line Daop 1 JAK"); exact values stay an equality match. Mixed inputs are OR-ed.
      const parts = cls.map((c) => (c.endsWith('*') ? { sql: 't.class LIKE ?', v: c.slice(0, -1) + '%' } : { sql: 't.class = ?', v: c }));
      where.push('(' + parts.map((x) => x.sql).join(' OR ') + ')');
      p.push(...parts.map((x) => x.v));
    }
    const areas = list(q.area); if (areas.length) { where.push(`EXISTS (SELECT 1 FROM train_areas a WHERE a.train_id=t.id AND a.area IN (${marks(areas.length)}))`); p.push(...areas); }
    if (q.region) { where.push('t.region_doc = ?'); p.push(q.region); }
    const ops = list(q.operator); if (ops.length) { where.push(`t.operator IN (${marks(ops.length)})`); p.push(...ops); }
    if (q.facultative === '1' || q.facultative === '0') { where.push('t.facultative = ?'); p.push(+q.facultative); }
    if (q.station) {
      // station = any station on the route; mode=stop (berhenti) | pass (hanya melintas)
      const kinds = q.mode === 'pass' ? ["'pass'"] : q.mode === 'stop' ? ["'start'", "'end'", "'stop'", "'stop_unscheduled'"] : null;
      where.push(`EXISTS (SELECT 1 FROM stops s JOIN stations st ON st.id=s.station_id WHERE s.train_id=t.id AND (st.code = ? COLLATE NOCASE OR st.name LIKE ? ESCAPE '\\')${kinds ? ` AND s.kind IN (${kinds.join(',')})` : ''})`);
      p.push(q.station, likeEsc(q.station));
    }
    const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const FROM = `FROM trains t LEFT JOIN stations so ON so.id=t.origin_station LEFT JOIN stations sd ON sd.id=t.dest_station ${joins} ${W}`;
    const total = db.prepare(`SELECT COUNT(*) c ${FROM}`).get(...jp, ...p).c;

    // Explicit sorts still win; dep/arr map to the segment times so "jam berangkat" means the
    // departure at the boarding station, not the start of the whole route.
    const boardDep = fromIds.length ? 'x.dep' : 't.dep';
    const segArr = toIds.length ? 'y.arr' : 't.arr';
    const asked = SORTS[q.sort];
    const defaultSort = fromIds.length ? boardDep : 't.name';
    const map = { 't.dep': boardDep, 't.arr': segArr };
    const sort = asked ? (map[asked] || asked) : defaultSort;
    const order = q.order === 'desc' ? 'DESC' : 'ASC';
    let segCols = '';
    if (fromIds.length && toIds.length) segCols = `, x.dep seg_dep, x.day_dep seg_day_dep, y.arr seg_arr, y.day_arr seg_day_arr,
        sf.code seg_from_code, sf.name seg_from_name, st2.code seg_to_code, st2.name seg_to_name`;
    else if (fromIds.length) segCols = ', x.dep seg_dep, x.day_dep seg_day_dep, sf.code seg_from_code, sf.name seg_from_name';
    else if (toIds.length) segCols = ', y.arr seg_arr, y.day_arr seg_day_arr, st2.code seg_to_code, st2.name seg_to_name';

    const rows = db.prepare(`SELECT t.id,t.no,t.name,t.relasi,t.category,t.subcategory,t.class,t.facultative,t.operator,t.dep,t.arr,t.n_stops,t.region_doc,
        so.code origin_code, so.name origin_name, sd.code dest_code, sd.name dest_name${segCols}
        ${FROM} ORDER BY ${sort} COLLATE NOCASE ${order}, t.dep ASC, t.id ASC LIMIT ? OFFSET ?`).all(...jp, ...p, limit, (page - 1) * limit);
    const ar = versioned
      ? db.prepare('SELECT area FROM train_areas WHERE train_id=? AND version_id=? ORDER BY area')
      : db.prepare('SELECT area FROM train_areas WHERE train_id=? ORDER BY area');
    rows.forEach((t) => { t.areas = (versioned ? ar.all(t.id, version) : ar.all(t.id)).map((x) => x.area); t.facultative = !!t.facultative; });
    res.json({ total, page, limit, pages: Math.ceil(total / limit), items: rows, version, segment: segmentMeta });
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
