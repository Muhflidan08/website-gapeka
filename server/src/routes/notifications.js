const express = require('express');
const { requireAuth } = require('../auth');
const { httpError } = require('../http');
const { int } = require('../util');
const { url } = require('../uploads');
const VIEWS = ['all', 'starred', 'archived'];
const shape = (n) => ({ id: n.id, type: n.type, post_id: n.post_id, comment_id: n.comment_id, message: n.message, link: n.link, read: !!n.is_read, archived: !!n.is_archived, starred: !!n.is_starred, created_at: n.created_at,
  actor: n.a_username ? { username: n.a_username, display_name: n.a_display, avatar: url(n.a_avatar) } : null });
module.exports = (appdb) => {
  const r = express.Router(); r.use(requireAuth);
  const unread = (uid) => appdb.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0 AND is_archived=0').get(uid).c;
  const SELECT = `SELECT n.id,n.type,n.post_id,n.comment_id,n.message,n.link,n.is_read,n.is_archived,n.is_starred,n.created_at, u.username a_username,u.display_name a_display,u.avatar a_avatar
    FROM notifications n LEFT JOIN users u ON u.id=n.actor_id`;
  // The bell badge counts only what is still in the inbox: archived items must not nag. `dm` is the
  // unread direct-message count, exposed separately so the "Pesan" nav item can show its own badge.
  r.get('/count', (req, res) => {
    const dm = require('../dm').unreadTotal(appdb, req.user.id);
    res.json({ unread: unread(req.user.id), dm });
  });
  // Cheap "anything new since id?" probe used by the client to surface a toast for fresh reminders.
  r.get('/since', (req, res) => {
    const after = int(req.query.after, 0, 0, 1e15);
    const items = appdb.prepare(SELECT + ' WHERE n.user_id=? AND n.id>? AND n.is_archived=0 ORDER BY n.id DESC LIMIT 20').all(req.user.id, after).map(shape);
    const maxId = appdb.prepare('SELECT COALESCE(MAX(id),0) m FROM notifications WHERE user_id=?').get(req.user.id).m;
    const dm = require('../dm').unreadTotal(appdb, req.user.id);
    res.json({ items, unread: unread(req.user.id), dm, maxId });
  });
  r.get('/', (req, res) => {
    const limit = int(req.query.limit, 20, 1, 50), page = int(req.query.page, 1, 1, 1e6);
    const view = VIEWS.includes(req.query.view) ? req.query.view : 'all';
    const W = view === 'archived' ? 'n.is_archived=1' : view === 'starred' ? 'n.is_archived=0 AND n.is_starred=1' : 'n.is_archived=0';
    const args = [req.user.id];
    const total = appdb.prepare('SELECT COUNT(*) c FROM notifications n WHERE n.user_id=? AND ' + W).get(req.user.id).c;
    const items = appdb.prepare(SELECT + ' WHERE n.user_id=? AND ' + W + ' ORDER BY n.is_starred DESC, n.id DESC LIMIT ? OFFSET ?').all(...args, limit, (page - 1) * limit).map(shape);
    res.json({ total, page, limit, pages: Math.ceil(total / limit), view, items });
  });
  r.patch('/:id', (req, res) => {
    const n = appdb.prepare('SELECT id FROM notifications WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
    if (!n) throw httpError(404, 'Notifikasi tidak ditemukan.');
    const sets = [], vals = [];
    if (req.body.starred !== undefined) { sets.push('is_starred=?'); vals.push(req.body.starred ? 1 : 0); }
    if (req.body.archived !== undefined) { sets.push('is_archived=?'); vals.push(req.body.archived ? 1 : 0); }
    if (!sets.length) throw httpError(400, 'Tidak ada perubahan.');
    appdb.prepare('UPDATE notifications SET ' + sets.join(',') + ' WHERE id=? AND user_id=?').run(...vals, n.id, req.user.id);
    res.json({ ok: true, unread: unread(req.user.id) });
  });
  r.delete('/:id', (req, res) => {
    const info = appdb.prepare('DELETE FROM notifications WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
    if (!info.changes) throw httpError(404, 'Notifikasi tidak ditemukan.');
    res.json({ ok: true, unread: unread(req.user.id) });
  });
  r.post('/read', (req, res) => {
    if (req.body.all === true) appdb.prepare('UPDATE notifications SET is_read=1 WHERE user_id=? AND is_archived=0').run(req.user.id);
    else if (Array.isArray(req.body.ids)) { const st = appdb.prepare('UPDATE notifications SET is_read=1 WHERE user_id=? AND id=?'); req.body.ids.slice(0, 100).forEach((i) => st.run(req.user.id, Number(i) || 0)); }
    res.json({ ok: true, unread: unread(req.user.id) });
  });
  return r;
};
