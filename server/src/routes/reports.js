const express = require('express');
const { requireAuth } = require('../auth');
const { limiter } = require('../ratelimit');
const { httpError } = require('../http');
const { REPORT_CATEGORIES, notifyAdmins } = require('../social');
const { int } = require('../util');
module.exports = (appdb) => {
  const r = express.Router(); r.use(requireAuth);
  const lim = limiter({ windowMs: 24 * 3600e3, max: 20, key: (req) => 'u' + req.user.id, message: 'Batas laporan harian tercapai.' });
  r.limits = { lim };
  r.post('/', lim, (req, res) => {
    const { type, id, category } = req.body; const detail = String(req.body.detail ?? '').trim();
    if (!['post', 'comment', 'message'].includes(type)) throw httpError(400, 'Jenis laporan tidak valid.');
    if (!REPORT_CATEGORIES[category]) throw httpError(400, 'Pilih alasan laporan.', 'category');
    if (detail.length > 500) throw httpError(400, 'Keterangan maksimal 500 karakter.', 'detail');
    const q = { post: "SELECT user_id FROM posts WHERE id=? AND status='active'", comment: "SELECT user_id FROM comments WHERE id=? AND status='active'", message: "SELECT sender_id user_id,recipient_id FROM messages WHERE id=? AND status='active'" }[type];
    const t = appdb.prepare(q).get(id);
    if (!t) throw httpError(404, 'Konten tidak ditemukan.');
    if (t.user_id === req.user.id) throw httpError(400, 'Anda tidak dapat melaporkan konten sendiri.');
    // A message is private: only its recipient may report it.
    if (type === 'message' && t.recipient_id !== req.user.id) throw httpError(404, 'Konten tidak ditemukan.');
    let reportId;
    try { reportId = appdb.prepare('INSERT INTO reports (reporter_id,target_type,target_id,category,detail) VALUES (?,?,?,?,?)').run(req.user.id, type, Number(id), category, detail || null).lastInsertRowid; }
    catch (e) { if (/UNIQUE/.test(e.message)) throw httpError(409, 'Anda sudah melaporkan konten ini dan laporan masih diproses.'); throw e; }
    // Alert the moderation team right away instead of waiting for them to open the dashboard.
    notifyAdmins(appdb, {
      type: 'report_new', actor_id: req.user.id, post_id: type === 'post' ? Number(id) : null, comment_id: type === 'comment' ? Number(id) : null,
      message: 'Laporan baru #' + reportId + ' (' + REPORT_CATEGORIES[category] + ') pada ' + ({ post: 'postingan', comment: 'komentar', message: 'pesan langsung' })[type] + '.',
    });
    res.status(201).json({ ok: true, id: reportId, message: 'Laporan diterima. Terima kasih, tim moderator akan meninjaunya.' });
  });
  r.get('/mine', (req, res) => {
    const limit = int(req.query.limit, 20, 1, 50), page = int(req.query.page, 1, 1, 1e6);
    const total = appdb.prepare('SELECT COUNT(*) c FROM reports WHERE reporter_id=?').get(req.user.id).c;
    const items = appdb.prepare('SELECT id,target_type,target_id,category,detail,status,note,created_at,handled_at FROM reports WHERE reporter_id=? ORDER BY id DESC LIMIT ? OFFSET ?').all(req.user.id, limit, (page - 1) * limit)
      .map((x) => ({ ...x, category_name: REPORT_CATEGORIES[x.category] || x.category,
        target_exists: !!(x.target_type === 'post' ? appdb.prepare("SELECT 1 FROM posts WHERE id=? AND status='active'").get(x.target_id) : x.target_type === 'message' ? appdb.prepare("SELECT 1 FROM messages WHERE id=? AND status='active'").get(x.target_id) : appdb.prepare("SELECT 1 FROM comments WHERE id=? AND status='active'").get(x.target_id)),
        post_id: x.target_type === 'post' ? x.target_id : x.target_type === 'comment' ? (appdb.prepare('SELECT post_id FROM comments WHERE id=?').get(x.target_id) || {}).post_id || null : null }));
    res.json({ total, page, limit, pages: Math.ceil(total / limit), items });
  });
  return r;
};
