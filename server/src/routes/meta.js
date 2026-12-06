const express = require('express');
const { likeEsc } = require('../util');
const { AREAS } = require('../constants');
module.exports = (db) => {
  const r = express.Router();
  r.get('/stats', (_req, res) => {
    const c = (sql) => db.prepare(sql).get().c;
    res.json({ trains: c('SELECT COUNT(*) c FROM trains'), facultative: c('SELECT COUNT(*) c FROM trains WHERE facultative=1'),
      stations_in_schedules: c('SELECT COUNT(*) c FROM stations WHERE in_schedules=1'), stations_total: c('SELECT COUNT(*) c FROM stations'),
      stations_without_area: c('SELECT COUNT(*) c FROM stations WHERE in_schedules=1 AND area IS NULL'),
      areas: c('SELECT COUNT(DISTINCT area) c FROM train_areas'), stops: c('SELECT COUNT(*) c FROM stops'),
      imported_at: db.prepare("SELECT value FROM meta WHERE key='imported_at'").get()?.value,
      source: db.prepare("SELECT value FROM meta WHERE key='source'").get()?.value });
  });
  r.get('/categories', (_req, res) => res.json(db.prepare(`SELECT c.id,c.name,COUNT(t.id) trains,SUM(t.facultative) facultative FROM categories c LEFT JOIN trains t ON t.category=c.id GROUP BY c.id`).all()));
  r.get('/classes', (_req, res) => res.json(db.prepare('SELECT class,category,COUNT(*) trains FROM trains GROUP BY class,category ORDER BY category,class').all()));
  r.get('/areas', (_req, res) => {
    const tr = Object.fromEntries(db.prepare('SELECT area,COUNT(*) c FROM train_areas GROUP BY area').all().map((x) => [x.area, x.c]));
    const st = Object.fromEntries(db.prepare('SELECT area,COUNT(*) c FROM stations WHERE in_schedules=1 AND area IS NOT NULL GROUP BY area').all().map((x) => [x.area, x.c]));
    res.json(Object.entries(AREAS).filter(([k]) => tr[k] || st[k]).map(([code, [name, island]]) => ({ code, name, island, trains: tr[code] || 0, stations: st[code] || 0 })));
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
