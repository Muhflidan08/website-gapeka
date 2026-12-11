const express = require('express');
const { requireAuth } = require('../auth');
const { httpError } = require('../http');
module.exports = (appdb, limit) => {
  const r = express.Router();
  r.use(requireAuth, limit);
  const load = (id) => { const c = appdb.prepare("SELECT c.*, p.user_id post_owner FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.id=?").get(id); if (!c || c.status !== 'active') throw httpError(404, 'Komentar tidak ditemukan.'); return c; };
  r.patch('/:id', (req, res) => {
    const c = load(req.params.id);
    if (c.user_id !== req.user.id) throw httpError(403, 'Anda hanya dapat mengedit komentar milik sendiri.');
    const t = String(req.body.body ?? '').trim();
    if (!t) throw httpError(400, 'Komentar tidak boleh kosong.', 'body'); if (t.length > 500) throw httpError(400, 'Komentar maksimal 500 karakter.', 'body');
    appdb.prepare("UPDATE comments SET body=?, updated_at=datetime('now') WHERE id=?").run(t, c.id);
    res.json({ ok: true, body: t, edited: true });
  });
  const likeCount = (id) => appdb.prepare('SELECT COUNT(*) c FROM comment_likes WHERE comment_id=?').get(id).c;
  r.put('/:id/like', (req, res) => {
    const c = load(req.params.id);
    const ins = appdb.prepare('INSERT OR IGNORE INTO comment_likes (user_id,comment_id) VALUES (?,?)').run(req.user.id, c.id);
    if (ins.changes) require('../social').notify(appdb, { user_id: c.user_id, type: 'comment_like', actor_id: req.user.id, post_id: c.post_id, comment_id: c.id });
    res.json({ ok: true, liked: true, likes: likeCount(c.id) });
  });
  r.delete('/:id/like', (req, res) => {
    const c = load(req.params.id);
    appdb.prepare('DELETE FROM comment_likes WHERE user_id=? AND comment_id=?').run(req.user.id, c.id);
    res.json({ ok: true, liked: false, likes: likeCount(c.id) });
  });
  r.delete('/:id', (req, res) => {
    const c = load(req.params.id);
    const own = c.user_id === req.user.id, owner = c.post_owner === req.user.id;
    if (!own && !owner) throw httpError(403, 'Anda tidak berhak menghapus komentar ini.');
    const hasReplies = appdb.prepare("SELECT 1 FROM comments WHERE parent_id=? AND status='active'").get(c.id);
    if (hasReplies) appdb.prepare("UPDATE comments SET status='removed', removed_by=? WHERE id=?").run(own ? 'user' : 'pemilik postingan', c.id);   // keep thread intact
    else appdb.prepare('DELETE FROM comments WHERE id=?').run(c.id);
    appdb.prepare('DELETE FROM notifications WHERE comment_id=?').run(c.id);
    res.json({ ok: true });
  });
  return r;
};
