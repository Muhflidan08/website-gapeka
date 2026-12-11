const express = require('express');
const { requireAuth } = require('../auth');
const { limiter } = require('../ratelimit');
const { httpError } = require('../http');
const DM = require('../dm');
const { int } = require('../util');

module.exports = (appdb) => {
  const r = express.Router();
  r.use(requireAuth);
  // Sending is rate limited per user; reading is not (the poll must stay cheap).
  const sendLimit = limiter({ windowMs: 60e3, max: 30, key: (req) => 'u' + req.user.id, message: 'Terlalu banyak pesan. Coba lagi sebentar lagi.' });
  r.limits = { sendLimit };

  // Conversation list: last message, unread count, peer card, blocks.
  r.get('/threads', (req, res) => {
    const limit = int(req.query.limit, 20, 1, 50), page = int(req.query.page, 1, 1, 1e6);
    const out = DM.threadRows(appdb, req.user.id, { limit, offset: (page - 1) * limit });
    res.json({ ...out, page, limit, pages: Math.ceil(out.total / limit) });
  });

  // Total unread DMs, cheap enough to poll.
  r.get('/unread', (req, res) => res.json({ unread: DM.unreadTotal(appdb, req.user.id) }));

  // Friends I can start a new conversation with (nobody blocked, no self).
  r.get('/candidates', (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    const rows = appdb.prepare(`SELECT u.id,u.username,u.display_name,u.avatar FROM friendships f
      JOIN users u ON u.id = CASE WHEN f.user_a=@me THEN f.user_b ELSE f.user_a END
      WHERE f.status='accepted' AND (f.user_a=@me OR f.user_b=@me) AND u.status='active'
        AND NOT EXISTS (SELECT 1 FROM message_blocks b WHERE (b.blocker_id=@me AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=@me))
        AND (@q='' OR u.username LIKE @like ESCAPE '\\' OR u.display_name LIKE @like ESCAPE '\\')
      ORDER BY u.display_name LIMIT 20`).all({ me: req.user.id, q, like: '%' + q.replace(/[\\%_]/g, (m) => '\\' + m) + '%' });
    res.json({ items: rows.map((u) => ({ ...DM.brief(u), active: true })) });
  });

  // One conversation with `username`, oldest-to-newest, with a "before" cursor for paging up.
  r.get('/with/:username', (req, res) => {
    const u = DM.target(appdb, req.params.username);
    if (u.id === req.user.id) throw httpError(400, 'Tidak dapat membuka percakapan dengan diri sendiri.');
    const limit = int(req.query.limit, 30, 1, 100), before = int(req.query.before, 0, 0, 1e15);
    const where = before ? ' AND m.id < @before' : '';
    const rows = appdb.prepare(`SELECT m.id,m.sender_id,m.recipient_id,m.body,m.read_at,m.status,m.edited_at,m.created_at,
        CASE WHEN m.sender_id=@me THEN m.deleted_by_sender ELSE m.deleted_by_recipient END hidden
      FROM messages m
      WHERE ((m.sender_id=@me AND m.recipient_id=@other) OR (m.sender_id=@other AND m.recipient_id=@me))${where}
      ORDER BY m.id DESC LIMIT @lim`).all({ me: req.user.id, other: u.id, before, lim: limit });
    const items = rows.filter((m) => !m.hidden && m.status === 'active').reverse()
      .map((m) => {
        const mine = m.sender_id === req.user.id;
        return { id: m.id, body: m.body, mine, read: !!m.read_at, created_at: m.created_at, edited_at: m.edited_at, edited: !!m.edited_at,
          can_edit: mine, can_delete_all: mine };
      });
    const more = rows.length === limit;
    const chk = DM.canMessage(appdb, req.user.id, u.id);
    res.json({ user: DM.brief(u), items, more, can_message: chk.ok, state: chk.state, friends: chk.friends, blocked: chk.blocked, blocked_by_them: chk.blocked_by_them,
      oldest_id: items.length ? items[0].id : null, newest_id: items.length ? items[items.length - 1].id : null });
  });

  r.post('/with/:username', sendLimit, (req, res) => {
    const u = DM.target(appdb, req.params.username);
    const m = DM.sendMessage(appdb, req.user.id, u.id, req.body.body);
    res.status(201).json({ ok: true, ...m });
  });

  // Mark the whole conversation as read (the recipient side only). The matching bell notification is
  // cleared too, so reading the chat also clears the badge.
  r.post('/with/:username/read', (req, res) => {
    const u = DM.target(appdb, req.params.username);
    appdb.prepare("UPDATE messages SET read_at=datetime('now') WHERE sender_id=? AND recipient_id=? AND read_at IS NULL AND status='active'").run(u.id, req.user.id);
    appdb.prepare("UPDATE notifications SET is_read=1 WHERE user_id=? AND type='message' AND actor_id=? AND is_read=0").run(req.user.id, u.id);
    res.json({ ok: true, unread: DM.unreadTotal(appdb, req.user.id) });
  });

  r.patch('/:id', (req, res) => {
    const m = DM.editMessage(appdb, req.user.id, req.params.id, req.body.body);
    res.json({ ok: true, ...m });
  });

  // Delete a message. `?scope=all` (sender only) removes it for both sides; otherwise it is hidden
  // from my view only and the peer keeps their copy.
  r.delete('/:id', (req, res) => {
    if (req.query.scope === 'all') { DM.deleteForEveryone(appdb, req.user.id, req.params.id); return res.json({ ok: true, scope: 'all' }); }
    const m = appdb.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
    if (!m) throw httpError(404, 'Pesan tidak ditemukan.');
    if (m.sender_id !== req.user.id && m.recipient_id !== req.user.id) throw httpError(404, 'Pesan tidak ditemukan.');
    const col = m.sender_id === req.user.id ? 'deleted_by_sender' : 'deleted_by_recipient';
    appdb.prepare('UPDATE messages SET ' + col + '=1 WHERE id=?').run(m.id);
    res.json({ ok: true });
  });

  // Delete the whole conversation from my side (both incoming and outgoing messages).
  r.delete('/with/:username', (req, res) => {
    const u = DM.target(appdb, req.params.username);
    DM.clearThread(appdb, req.user.id, u.id);
    res.json({ ok: true, unread: DM.unreadTotal(appdb, req.user.id) });
  });

  // ---- block / unblock
  r.post('/blocks/:username', (req, res) => {
    const u = DM.target(appdb, req.params.username);
    if (u.id === req.user.id) throw httpError(400, 'Anda tidak dapat memblokir diri sendiri.');
    appdb.prepare('INSERT OR IGNORE INTO message_blocks (blocker_id,blocked_id) VALUES (?,?)').run(req.user.id, u.id);
    // A blocked conversation must not show up as unread, even if it was.
    appdb.prepare("UPDATE messages SET read_at=datetime('now') WHERE sender_id=? AND recipient_id=? AND read_at IS NULL").run(u.id, req.user.id);
    appdb.prepare("UPDATE notifications SET is_read=1 WHERE user_id=? AND type='message' AND actor_id=? AND is_read=0").run(req.user.id, u.id);
    res.json({ ok: true, blocked: true });
  });
  r.delete('/blocks/:username', (req, res) => {
    const u = DM.target(appdb, req.params.username);
    appdb.prepare('DELETE FROM message_blocks WHERE blocker_id=? AND blocked_id=?').run(req.user.id, u.id);
    res.json({ ok: true, blocked: false });
  });
  r.get('/blocks', (req, res) => {
    const rows = appdb.prepare(`SELECT u.id,u.username,u.display_name,u.avatar,b.created_at FROM message_blocks b JOIN users u ON u.id=b.blocked_id
      WHERE b.blocker_id=? AND u.status='active' ORDER BY b.created_at DESC`).all(req.user.id);
    res.json({ items: rows.map((u) => ({ ...DM.brief(u), created_at: u.created_at })) });
  });

  return r;
};
