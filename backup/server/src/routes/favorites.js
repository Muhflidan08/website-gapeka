const express = require('express');
const { requireAuth } = require('../auth');
module.exports = (db, appdb) => {
  const r = express.Router();
  r.use(requireAuth);
  const KINDS = ['train', 'station'];
  r.get('/ids', (req, res) => {
    const rows = appdb.prepare('SELECT kind,ref FROM favorites WHERE user_id=?').all(req.user.id);
    res.json({ train: rows.filter((x) => x.kind === 'train').map((x) => x.ref), station: rows.filter((x) => x.kind === 'station').map((x) => x.ref) });
  });
  r.get('/', (req, res) => {
    const rows = appdb.prepare('SELECT kind,ref FROM favorites WHERE user_id=? ORDER BY created_at DESC, rowid DESC').all(req.user.id);
    const tq = db.prepare(`SELECT t.id,t.no,t.name,t.relasi,t.category,t.class,t.facultative,t.dep,t.arr,so.name origin_name,so.code origin_code,sd.name dest_name,sd.code dest_code
      FROM trains t LEFT JOIN stations so ON so.id=t.origin_station LEFT JOIN stations sd ON sd.id=t.dest_station WHERE t.id=?`);
    const sq = db.prepare('SELECT code,name,area,kab_kota FROM stations WHERE code=?');
    const trains = rows.filter((x) => x.kind === 'train').map((x) => tq.get(x.ref)).filter(Boolean).map((t) => ({ ...t, facultative: !!t.facultative }));
    const stations = rows.filter((x) => x.kind === 'station').map((x) => sq.get(x.ref)).filter(Boolean);
    res.json({ trains, stations });
  });
  const check = (req, res) => {
    const { kind } = req.params, ref = req.params.ref;
    if (!KINDS.includes(kind)) { res.status(400).json({ error: 'Jenis favorit tidak valid.' }); return null; }
    const exists = kind === 'train' ? db.prepare('SELECT 1 FROM trains WHERE id=?').get(ref) : db.prepare('SELECT 1 FROM stations WHERE code=?').get(ref);
    if (!exists) { res.status(404).json({ error: kind === 'train' ? 'KA tidak ditemukan.' : 'Stasiun tidak ditemukan.' }); return null; }
    return { kind, ref };
  };
  r.put('/:kind/:ref', (req, res) => { const k = check(req, res); if (!k) return; appdb.prepare('INSERT OR IGNORE INTO favorites (user_id,kind,ref) VALUES (?,?,?)').run(req.user.id, k.kind, k.ref); res.json({ ok: true, favorite: true }); });
  r.delete('/:kind/:ref', (req, res) => { if (!KINDS.includes(req.params.kind)) return res.status(400).json({ error: 'Jenis favorit tidak valid.' }); appdb.prepare('DELETE FROM favorites WHERE user_id=? AND kind=? AND ref=?').run(req.user.id, req.params.kind, req.params.ref); res.json({ ok: true, favorite: false }); });
  return r;
};
