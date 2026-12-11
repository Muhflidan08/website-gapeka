// Admin > Versi: manage GAPEKA versions (draft / active / archived), activate and clone.
// Only one version can be active; the active version is the default the public site shows.
const express = require('express');
const { httpError } = require('../http');
const { audit } = require('../appdb');
const V = require('../versioning');

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const DATE = /^\d{4}-\d{2}-\d{2}$/;

module.exports = (db, appdb) => {
  const r = express.Router();
  const A = (req, action, target, m) => audit(appdb, req.user.id, action, target, m);

  const clean = (body, { partial = false, id = null } = {}) => {
    const errors = [], v = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(body, k) && body[k] !== undefined;
    if (!partial && id != null) {
      if (!V.validVersionId(id)) errors.push({ field: 'id', message: 'ID versi: 1–32 huruf/angka/underscore/strip, tanpa spasi.' });
      v.id = id;
    }
    if (!partial || has('name')) { const s = str(body.name); if (!s) errors.push({ field: 'name', message: 'Nama versi wajib diisi.' }); else if (s.length > 80) errors.push({ field: 'name', message: 'Nama versi maksimal 80 karakter.' }); v.name = s; }
    if (!partial || has('status')) { const s = str(body.status) || 'draft'; if (!V.STATUSES.includes(s)) errors.push({ field: 'status', message: 'Status harus draft, active, atau archived.' }); v.status = s; }
    for (const k of ['effective_from', 'effective_to']) {
      if (!partial || has(k)) { const s = str(body[k]); if (s && !DATE.test(s)) errors.push({ field: k, message: k + ' harus format YYYY-MM-DD.' }); v[k] = s || null; }
    }
    if (v.effective_from && v.effective_to && v.effective_from > v.effective_to) errors.push({ field: 'effective_to', message: 'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.' });
    for (const [k, max] of [['source', 120], ['notes', 500]]) if (!partial || has(k)) { const s = str(body[k]); if (s.length > max) errors.push({ field: k, message: k + ' maksimal ' + max + ' karakter.' }); v[k] = s || null; }
    return { value: v, errors };
  };
  const bad = (res, errors) => res.status(400).json({ error: errors[0].message, field: errors[0].field, errors });
  const one = (id) => db.prepare('SELECT id,name,status,effective_from,effective_to,source,notes,imported_at FROM gapeka_versions WHERE id=?').get(id);

  r.get('/', (_req, res) => res.json(V.listVersions(db)));

  r.post('/', (req, res) => {
    const id = str(req.body.id);
    const { value, errors } = clean(req.body, { id });
    if (errors.length) return bad(res, errors);
    if (one(id)) throw httpError(409, 'Versi ' + id + ' sudah ada.', 'id');
    db.transaction(() => {
      db.prepare('INSERT INTO gapeka_versions (id,name,status,effective_from,effective_to,source,notes) VALUES (?,?,?,?,?,?,?)')
        .run(value.id, value.name, value.status, value.effective_from, value.effective_to, value.source, value.notes);
      if (value.status === 'active') V.activateVersion(db, value.id);
    })();
    A(req, 'version_created', 'version:' + id, { name: value.name, status: value.status });
    res.status(201).json({ ok: true, version: one(id) });
  });

  r.patch('/:id', (req, res) => {
    const old = one(req.params.id); if (!old) throw httpError(404, 'Versi tidak ditemukan.');
    const { value, errors } = clean(req.body, { partial: true });
    if (errors.length) return bad(res, errors);
    const m = { ...old, ...value };
    if (m.effective_from && m.effective_to && m.effective_from > m.effective_to) return bad(res, [{ field: 'effective_to', message: 'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.' }]);
    db.transaction(() => {
      db.prepare('UPDATE gapeka_versions SET name=?,status=?,effective_from=?,effective_to=?,source=?,notes=? WHERE id=?')
        .run(m.name, value.status || old.status, m.effective_from, m.effective_to, m.source, m.notes, old.id);
      if (value.status === 'active') V.activateVersion(db, old.id);
    })();
    A(req, 'version_updated', 'version:' + old.id, { from: old.status, to: (value.status || old.status) });
    res.json({ ok: true, version: one(old.id) });
  });

  r.post('/:id/activate', (req, res) => {
    const old = one(req.params.id); if (!old) throw httpError(404, 'Versi tidak ditemukan.');
    V.activateVersion(db, old.id);
    A(req, 'version_activated', 'version:' + old.id);
    res.json({ ok: true, active: old.id, version: one(old.id) });
  });

  // Clone a version's whole timetable into another (empty) version.
  r.post('/:id/clone', (req, res) => {
    const from = one(req.params.id); if (!from) throw httpError(404, 'Versi sumber tidak ditemukan.');
    const toId = str(req.body.to);
    if (!V.validVersionId(toId)) return bad(res, [{ field: 'to', message: 'ID versi tujuan tidak valid.' }]);
    const to = one(toId); if (!to) throw httpError(404, 'Versi tujuan tidak ditemukan. Buat versi baru terlebih dahulu.', 'to');
    if (toId === from.id) throw httpError(400, 'Versi tujuan harus berbeda dari sumber.', 'to');
    const res0 = V.cloneVersion(db, from.id, toId, { actor: req.user });
    if (res0.error) throw httpError(400, res0.error, 'to');
    A(req, 'version_cloned', 'version:' + toId, { from: from.id, trains: res0.trains });
    res.json({ ok: true, from: from.id, to: toId, trains: res0.trains });
  });

  r.delete('/:id', (req, res) => {
    const old = one(req.params.id); if (!old) throw httpError(404, 'Versi tidak ditemukan.');
    if (old.status === 'active') throw httpError(409, 'Versi aktif tidak dapat dihapus. Aktifkan versi lain terlebih dahulu.');
    const n = db.prepare('SELECT COUNT(*) c FROM trains WHERE version_id=?').get(old.id).c;
    if (n) throw httpError(409, 'Versi masih memiliki ' + n + ' KA. Hapus perjalanannya atau arsipkan versi ini.');
    db.transaction(() => {
      db.prepare('DELETE FROM gapeka_versions WHERE id=?').run(old.id);
      A(req, 'version_deleted', 'version:' + old.id, { name: old.name });
    })();
    res.json({ ok: true });
  });

  return r;
};
