// Public read-only download of the timetable, for reuse outside the browser UI.
// Admin has a richer export (incl. bundle + templates) under /api/admin/data/export; this one is
// deliberately narrow (no users, no community data) and version-aware.
//
// Routes are kept under /api/stations/... because that prefix is already marked versioned in
// web/js/api.js and is the thing being downloaded.
const express = require('express');
const csv = require('../csv');
const { resolveVersionId, hasVersioning } = require('../versioning');

const ENTITIES = {
  stations: ['code', 'name', 'area', 'island', 'kab_kota', 'provinsi', 'lat', 'lon'],
  trains: ['id', 'no', 'name', 'relasi', 'category', 'subcategory', 'class', 'facultative', 'operator', 'region_doc', 'dep', 'arr', 'n_stops'],
  schedules: ['train_id', 'seq', 'station_code', 'arr', 'dep', 'kind', 'note'],
};
const today = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');

module.exports = (db) => {
  const r = express.Router();
  r.get('/dataset', (req, res) => {
    const entity = String(req.query.entity || 'stations');
    const format = String(req.query.format || 'csv');
    if (!Object.keys(ENTITIES).includes(entity)) return res.status(400).json({ error: 'Parameter entity harus stations, trains, atau schedules.', field: 'entity' });
    if (!['csv', 'json'].includes(format)) return res.status(400).json({ error: 'Parameter format harus csv atau json.', field: 'format' });
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, req.query.version);
    const V = versioned ? ' WHERE version_id=?' : '';
    const p = versioned ? [version] : [];
    let rows;
    if (entity === 'stations') {
      // Only stations that actually appear in the timetable; the master list would add hundreds of
      // rows with no journey in them.
      rows = db.prepare(`SELECT ${ENTITIES.stations.join(',')} FROM stations WHERE in_schedules=1 ORDER BY code`).all();
    } else if (entity === 'trains') {
      rows = db.prepare(`SELECT ${ENTITIES.trains.join(',')} FROM trains${V} ORDER BY id`).all(...p)
        .map((t) => ({ ...t, facultative: t.facultative ? 1 : 0 }));
    } else {
      rows = db.prepare(`SELECT s.train_id, s.seq, st.code station_code, s.arr, s.dep, s.kind, s.note
        FROM stops s JOIN stations st ON st.id=s.station_id${versioned ? ' JOIN trains t ON t.id=s.train_id WHERE t.version_id=?' : ''}
        ORDER BY s.train_id, s.seq`).all(...p);
    }
    const body = format === 'json' ? JSON.stringify({ version, entity, exported_at: new Date().toISOString(), rows }) : csv.stringify(ENTITIES[entity], rows);
    res.set({
      'Content-Type': format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="gapeka-${entity}-${version}-${today()}.${format}"`,
      // Timetable data only changes with a new import, so a short public cache is safe and keeps
      // repeated downloads off the database.
      'Cache-Control': 'public, max-age=600',
    }).send(body);
  });
  r.get('/dataset/meta', (req, res) => {
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, req.query.version);
    const total = (sql) => db.prepare(sql).get(...(versioned ? [version] : [])).c;
    const rows = {
      stations: db.prepare('SELECT COUNT(*) c FROM stations WHERE in_schedules=1').get().c,
      trains: total(`SELECT COUNT(*) c FROM trains${versioned ? ' WHERE version_id=?' : ''}`),
      schedules: total(`SELECT COUNT(*) c FROM stops s${versioned ? ' JOIN trains t ON t.id=s.train_id WHERE t.version_id=?' : ''}`),
    };
    res.json({
      version,
      entities: Object.entries(ENTITIES).map(([entity, columns]) => ({ entity, columns, rows: rows[entity] })),
      formats: ['csv', 'json'],
    });
  });
  return r;
};
