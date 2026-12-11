const express = require('express');
const { requireAuth } = require('../auth');
const { limiter } = require('../ratelimit');
const { httpError } = require('../http');
const { url } = require('../uploads');
const F = require('../friends');
const P = require('../people');
const { int } = require('../util');

module.exports = (appdb) => {
  const r = express.Router();
  const act = limiter({ windowMs: 60e3, max: 90, key: (req) => 'u' + (req.user ? req.user.id : req.ip) });
  r.limits = { act };

  const target = (username) => {
    const u = appdb.prepare("SELECT id,username,display_name,avatar FROM users WHERE username=? COLLATE NOCASE AND status='active'").get(username);
    if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
    return u;
  };
  const brief = (u) => ({ id: u.id, username: u.username, display_name: u.display_name, avatar: url(u.avatar) });

  // Requests where the recipient is the viewer (incoming) or the sender is the viewer (outgoing).
  r.get('/requests', requireAuth, (req, res) => {
    const type = req.query.type === 'outgoing' ? 'outgoing' : 'incoming';
    const limit = int(req.query.limit, 20, 1, 50), page = int(req.query.page, 1, 1, 1e6);
    const sql = type === 'outgoing'
      ? `FROM friendships f JOIN users u ON u.id=f.addressee_id
         WHERE f.status='pending' AND f.requester_id=@me AND u.status='active'`
      : `FROM friendships f JOIN users u ON u.id=f.requester_id
         WHERE f.status='pending' AND f.addressee_id=@me AND u.status='active'`;
    const total = appdb.prepare('SELECT COUNT(*) c ' + sql).get({ me: req.user.id }).c;
    const rows = appdb.prepare(`SELECT u.id,u.username,u.display_name,u.avatar,f.created_at ${sql} ORDER BY f.created_at DESC, f.id DESC LIMIT @lim OFFSET @off`)
      .all({ me: req.user.id, lim: limit, off: (page - 1) * limit });
    res.json({ total, page, limit, pages: Math.ceil(total / limit), items: rows.map((u) => ({ ...brief(u), created_at: u.created_at, direction: type })) });
  });

  r.post('/requests', requireAuth, act, (req, res) => {
    const u = target(String(req.body.username || ''));
    res.json({ ok: true, ...F.request(appdb, req.user.id, u.id), friend_status: F.statusFor(appdb, req.user.id, u.id), friends: F.count(appdb, u.id) });
  });

  r.post('/requests/:username/accept', requireAuth, act, (req, res) => {
    const u = target(req.params.username);
    const row = F.get(appdb, req.user.id, u.id);
    if (!row || row.status !== 'pending') throw httpError(404, 'Permintaan pertemanan tidak ditemukan.');
    res.json({ ok: true, ...F.accept(appdb, row, req.user.id), friend_status: F.statusFor(appdb, req.user.id, u.id), friends: F.count(appdb, u.id) });
  });

  r.post('/requests/:username/reject', requireAuth, act, (req, res) => {
    const u = target(req.params.username);
    const row = F.get(appdb, req.user.id, u.id);
    if (!row || row.status !== 'pending') throw httpError(404, 'Permintaan pertemanan tidak ditemukan.');
    res.json({ ok: true, ...F.reject(appdb, row, req.user.id), friend_status: 'none' });
  });

  // Cancel an outgoing request.
  r.delete('/requests/:username', requireAuth, act, (req, res) => {
    const u = target(req.params.username);
    const row = F.get(appdb, req.user.id, u.id);
    if (!row || row.status !== 'pending' || row.requester_id !== req.user.id) throw httpError(404, 'Permintaan pertemanan tidak ditemukan.');
    res.json({ ok: true, ...F.remove(appdb, req.user.id, u.id), friend_status: 'none' });
  });

  // Remove an accepted friendship (either side).
  r.delete('/:username', requireAuth, act, (req, res) => {
    const u = target(req.params.username);
    const row = F.get(appdb, req.user.id, u.id);
    if (!row || row.status !== 'accepted') throw httpError(404, 'Pertemanan tidak ditemukan.');
    res.json({ ok: true, ...F.remove(appdb, req.user.id, u.id), friend_status: 'none', friends: F.count(appdb, u.id) });
  });

  // Friend list of any user (public profiles are visible to everyone).
  r.get('/:username', (req, res) => {
    const u = target(req.params.username);
    const limit = int(req.query.limit, 20, 1, 50), page = int(req.query.page, 1, 1, 1e6);
    const out = P.list(appdb, u.id, 'friends', req.user ? req.user.id : 0, { limit, offset: (page - 1) * limit });
    res.json({ ...out, page, limit, pages: Math.ceil(out.total / limit) });
  });

  return r;
};
