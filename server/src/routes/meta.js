const express = require('express');
const { likeEsc } = require('../util');
const { AREAS } = require('../constants');
const { resolveVersionId, hasVersioning } = require('../versioning');
const { matchStations } = require('../station-match');
const STOP_KINDS = "('start','end','stop','stop_unscheduled')";
module.exports = (db) => {
  const r = express.Router();
  r.get('/stats', (req, res) => {
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, req.query.version);
    const c = (sql, params = []) => db.prepare(sql).get(...params).c;
    const whereV = versioned ? ' WHERE version_id=?' : '';
    const andV = versioned ? ' AND version_id=?' : '';
    const p = versioned ? [version] : [];
    res.json({ trains: c(`SELECT COUNT(*) c FROM trains${whereV}`, p), facultative: c(`SELECT COUNT(*) c FROM trains${whereV}${versioned ? ' AND facultative=1' : ' WHERE facultative=1'}`, p),
      stations_in_schedules: c('SELECT COUNT(*) c FROM stations WHERE in_schedules=1'), stations_total: c('SELECT COUNT(*) c FROM stations'),
      stations_without_area: c('SELECT COUNT(*) c FROM stations WHERE in_schedules=1 AND area IS NULL'),
      areas: c(`SELECT COUNT(DISTINCT area) c FROM train_areas${whereV}`, p), stops: c(`SELECT COUNT(*) c FROM stops${whereV}`, p),
      imported_at: db.prepare("SELECT value FROM meta WHERE key='imported_at'").get()?.value,
      source: db.prepare("SELECT value FROM meta WHERE key='source'").get()?.value,
      version });
  });
  r.get('/categories', (req, res) => {
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, req.query.version);
    const rows = versioned
      ? db.prepare(`SELECT c.id,c.name,COUNT(t.id) trains,SUM(t.facultative) facultative FROM categories c LEFT JOIN trains t ON t.category=c.id AND t.version_id=? GROUP BY c.id`).all(version)
      : db.prepare(`SELECT c.id,c.name,COUNT(t.id) trains,SUM(t.facultative) facultative FROM categories c LEFT JOIN trains t ON t.category=c.id GROUP BY c.id`).all();
    res.json(rows);
  });
  r.get('/classes', (req, res) => {
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, req.query.version);
    const rows = versioned
      ? db.prepare('SELECT class,category,COUNT(*) trains FROM trains WHERE version_id=? GROUP BY class,category ORDER BY category,class').all(version)
      : db.prepare('SELECT class,category,COUNT(*) trains FROM trains GROUP BY class,category ORDER BY category,class').all();
    res.json(rows);
  });
  // Distinct operators with a train count, for the schedule's operator filter. Only operators that
  // actually own trains in the active version are listed; the NULL bucket is skipped.
  r.get('/operators', (req, res) => {
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, req.query.version);
    const rows = versioned
      ? db.prepare("SELECT operator, COUNT(*) trains FROM trains WHERE operator IS NOT NULL AND operator != '' AND version_id=? GROUP BY operator ORDER BY trains DESC, operator").all(version)
      : db.prepare("SELECT operator, COUNT(*) trains FROM trains WHERE operator IS NOT NULL AND operator != '' GROUP BY operator ORDER BY trains DESC, operator").all();
    res.json(rows);
  });
  r.get('/versions', (_req, res) => {
    if (!hasVersioning(db)) return res.json({ active: '2026', items: [{ id: '2026', name: 'GAPEKA 2026', status: 'active' }] });
    const items = db.prepare("SELECT id,name,status,effective_from,effective_to,source,imported_at FROM gapeka_versions ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, id DESC").all();
    const active = items.find((x) => x.status === 'active') || items[0] || { id: '2026' };
    res.json({ active: active.id, items });
  });
  r.get('/areas', (_req, res) => {
    const tr = Object.fromEntries(db.prepare('SELECT area,COUNT(*) c FROM train_areas GROUP BY area').all().map((x) => [x.area, x.c]));
    const st = Object.fromEntries(db.prepare('SELECT area,COUNT(*) c FROM stations WHERE in_schedules=1 AND area IS NOT NULL GROUP BY area').all().map((x) => [x.area, x.c]));
    res.json(Object.entries(AREAS).filter(([k]) => tr[k] || st[k]).map(([code, [name, island]]) => ({ code, name, island, trains: tr[code] || 0, stations: st[code] || 0 })));
  });
  // "Where should this search go?" The quick search box and the home-page search ask this before
  // leaving for the schedule: a query that unambiguously names a station is a station lookup, not a
  // train search. Resolution uses the same matcher as the timetable, so what this says is a station
  // is exactly what `origin`/`dest` accept later.
  r.get('/resolve', (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ query: q, kind: 'empty', station: null });
    const versioned = hasVersioning(db);
    const version = resolveVersionId(db, req.query.version);
    const stations = matchStations(db, q).filter((s) => {
      const row = db.prepare('SELECT in_schedules FROM stations WHERE id=?').get(s.id);
      return row && row.in_schedules === 1;
    });
    const like = likeEsc(q);
    const trains = db.prepare(versioned
      ? `SELECT COUNT(*) c FROM trains WHERE (name LIKE ? ESCAPE '\\' OR no LIKE ? ESCAPE '\\') AND category!='dinas' AND version_id=?`
      : `SELECT COUNT(*) c FROM trains WHERE (name LIKE ? ESCAPE '\\' OR no LIKE ? ESCAPE '\\') AND category!='dinas'`)
      .get(like, like, ...(versioned ? [version] : [])).c;
    let station = stations.find((s) => s.code.toLowerCase() === q.toLowerCase());
    if (!station) station = stations.find((s) => s.name.toLowerCase() === q.toLowerCase());
    // No exact match: a sole prefix match is unambiguous enough to be a station lookup ("Jeruk" ->
    // Jeruklegi) — but only when no train also matches. "Argo" prefixes Argopuro yet also names 54
    // trains, and guessing the station there would hide the actual answer.
    if (!station && !trains && stations.length === 1) station = stations[0];
    // An exact station always wins; otherwise station + train matches are one mixed result list.
    const kind = station ? 'station' : (trains && stations.length ? 'mixed' : stations.length ? 'stations' : trains ? 'trains' : 'none');
    const count = (id) => db.prepare(versioned
      ? `SELECT COUNT(DISTINCT t.id) c FROM stops s JOIN trains t ON t.id=s.train_id WHERE s.station_id=? AND t.version_id=? AND s.version_id=? AND t.category!='dinas' AND s.kind IN ${STOP_KINDS}`
      : `SELECT COUNT(DISTINCT t.id) c FROM stops s JOIN trains t ON t.id=s.train_id WHERE s.station_id=? AND t.category!='dinas' AND s.kind IN ${STOP_KINDS}`)
      .get(...(versioned ? [id, version, version] : [id])).c;
    res.json({
      query: q, kind,
      station: station ? { code: station.code, name: station.name, area: station.area || null, trains: count(station.id) } : null,
      stations: stations.slice(0, 5).map((s) => ({ code: s.code, name: s.name, area: s.area || null })),
      trains,
    });
  });
  r.get('/autocomplete', (req, res) => {
    const q = String(req.query.q || '').trim(); if (q.length < 2) return res.json({ trains: [], stations: [] });
    const l = likeEsc(q);
    res.json({
      trains: db.prepare(`SELECT id,no,name,relasi FROM trains WHERE (name LIKE ? ESCAPE '\\' OR no LIKE ? ESCAPE '\\') AND category!='dinas' ORDER BY name LIMIT 8`).all(l, l),
      stations: db.prepare(`SELECT code,name,area FROM stations WHERE in_schedules=1 AND (name LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\') ORDER BY name LIMIT 8`).all(l, l),
    });
  });
  return r;
};
