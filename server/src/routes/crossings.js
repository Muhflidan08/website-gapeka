// Crossings (persilangan/penyusulan) API: GET /api/crossings?train=|station=&jenis=&verify=&limit=&page=
//
// Reads the standalone `crossing_events` table imported from data-persilangan (see
// src/db/import-crossings.js). It is deliberately independent from the scheduled stops: an event can
// exist for a train/station pair that the timetable does not list as a scheduled stop, so the two
// sides are joined by train number and station code only.
const express = require('express');
const { int, list } = require('../util');
const { resolveVersionId, hasVersioning } = require('../versioning');

const JENIS = ['persilangan', 'penyusulan'];

// Normalise one event row into the API shape: the two trains plus their resolved app train id and a
// short human label. `train_id` is null when the source number has no exact match in the timetable
// (dinas/lok numbers are formatted differently in the book); the event is still returned.
function shape(row, trainIdByNo, stationNameByCode) {
  const block = (p) => ({
    no: row[p + '_no'], name: row[p + '_name'], relasi: row[p + '_relasi'], role: row[p + '_role'],
    status: row[p + '_status'], arr: row[p + '_arr'], dep: row[p + '_dep'], ref: row[p + '_ref'],
    day: row[p + '_day'], seq: row[p + '_seq'], page: row[p + '_page'], qual: row[p + '_qual'],
    found: row[p + '_found'] == null ? null : !!row[p + '_found'],
    train_id: trainIdByNo.get(String(row[p + '_no']).toLowerCase()) || null,
  });
  return {
    id: row.id,
    jenis: row.jenis,
    station: { code: row.station_code, name: row.station_name || stationNameByCode.get(row.station_code) || row.station_code },
    a: block('a'),
    b: block('b'),
    gap_minutes: row.gap_minutes,
    verify: row.verify,
    summary: row.summary,
    sources: row.sources ? JSON.parse(row.sources) : [],
  };
}

module.exports = (db) => {
  const r = express.Router();
  r.get('/', (req, res) => {
    const q = req.query;
    const where = [], p = [];
    const limit = int(q.limit, 50, 1, 200), page = int(q.page, 1, 1, 1e6);
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, q.version);
    if (versioned) { where.push('x.version_id = ?'); p.push(version); }

    // `train` accepts an app train id (JAWA:387) or a bare number (387). Resolve it to the number the
    // dataset stores, so both callers on a train page and manual queries keep working.
    const train = String(q.train || '').trim();
    if (train) {
      const t = db.prepare('SELECT id, no FROM trains WHERE id=? OR no=?').get(train, train);
      const no = t ? t.no : train;
      where.push('(x.a_no = ? COLLATE NOCASE OR x.b_no = ? COLLATE NOCASE)'); p.push(no, no);
    }
    const station = String(q.station || '').trim();
    if (station) {
      // A station is normally a code (case-insensitive). Only fall back to a name match when no code
      // matches, so "AND" never also pulls in "Bandung" through a substring LIKE.
      const byCode = db.prepare('SELECT code FROM stations WHERE code = ? COLLATE NOCASE').get(station);
      if (byCode) { where.push('x.station_code = ? COLLATE NOCASE'); p.push(byCode.code); }
      else {
        where.push(`x.station_code IN (SELECT code FROM stations WHERE name LIKE ? ESCAPE '\\')`);
        p.push('%' + station.replace(/[\\%_]/g, (m) => '\\' + m) + '%');
      }
    }
    const jenis = list(q.jenis).filter((x) => JENIS.includes(x));
    if (jenis.length) { where.push(`x.jenis IN (${jenis.map(() => '?').join(',')})`); p.push(...jenis); }
    const verify = list(q.verify);
    if (verify.length) { where.push(`x.verify IN (${verify.map(() => '?').join(',')})`); p.push(...verify); }

    const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) c FROM crossing_events x ${W}`).get(...p).c;
    const rows = db.prepare(`SELECT x.* FROM crossing_events x ${W}
      ORDER BY x.station_code COLLATE NOCASE, COALESCE(x.a_ref, x.a_dep, x.a_arr, '99:99:99'), x.id
      LIMIT ? OFFSET ?`).all(...p, limit, (page - 1) * limit);

    // Resolve train ids for every number in this page in one query, and fill station names from the
    // stations table so a stale dataset name never wins over the app's own.
    const trainIdByNo = new Map();
    const nos = [...new Set(rows.flatMap((x) => [x.a_no, x.b_no]))];
    if (nos.length) {
      const found = db.prepare(`SELECT no, id FROM trains WHERE no COLLATE NOCASE IN (${nos.map(() => '?').join(',')})`).all(...nos);
      found.forEach((t) => trainIdByNo.set(String(t.no).toLowerCase(), t.id));
    }
    const stationNameByCode = new Map();
    const codes = [...new Set(rows.map((x) => x.station_code))];
    if (codes.length) {
      db.prepare(`SELECT code, name FROM stations WHERE code IN (${codes.map(() => '?').join(',')})`).all(...codes)
        .forEach((s) => stationNameByCode.set(s.code, s.name));
    }
    res.json({ total, page, limit, pages: Math.ceil(total / limit), version, items: rows.map((x) => shape(x, trainIdByNo, stationNameByCode)) });
  });
  return r;
};
