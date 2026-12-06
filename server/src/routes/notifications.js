const express = require('express');
const { requireAuth } = require('../auth');
const { int } = require('../util');
const { url } = require('../uploads');
module.exports = (appdb) => {
  const r = express.Router(); r.use(requireAuth);
  r.get('/count', (req, res) => res.json({ unread: appdb.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0').get(req.user.id).c }));
  r.get('/', (req, res) => {
    const limit = int(req.query.limit, 20, 1, 50), page = int(req.query.page, 1, 1, 1e6);
    const total = appdb.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=?').get(req.user.id).c;
    const items = appdb.prepare(`SELECT n.id,n.type,n.post_id,n.comment_id,n.message,n.is_read,n.created_at, u.username a_username,u.display_name a_display,u.avatar a_avatar
      FROM notifications n LEFT JOIN users u ON u.id=n.actor_id WHERE n.user_id=? ORDER BY n.id DESC LIMIT ? OFFSET ?`).all(req.user.id, limit, (page - 1) * limit)
      .map((n) => ({ id: n.id, type: n.type, post_id: n.post_id, comment_id: n.comment_id, message: n.message, read: !!n.is_read, created_at: n.created_at,
        actor: n.a_username ? { username: n.a_username, display_name: n.a_display, avatar: url(n.a_avatar) } : null }));
    res.json({ total, page, limit, pages: Math.ceil(total / limit), items });
  });
  r.post('/read', (req, res) => {
    if (req.body.all === true) appdb.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id);
    else if (Array.isArray(req.body.ids)) { const st = appdb.prepare('UPDATE notifications SET is_read=1 WHERE user_id=? AND id=?'); req.body.ids.slice(0, 100).forEach((i) => st.run(req.user.id, Number(i) || 0)); }
    res.json({ ok: true, unread: appdb.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0').get(req.user.id).c });
  });
  return r;
};
