const express = require('express');
const { requireAuth } = require('../auth');
const { limiter } = require('../ratelimit');
const { httpError } = require('../http');
const { singleFile, processImage, removeFiles, url } = require('../uploads');
const { audit } = require('../appdb');
const S = require('../social');
const F = require('../friends');
const DM = require('../dm');
const P = require('../people');
const { int } = require('../util');
const GENDERS = ['laki-laki', 'perempuan', 'tidak-disebutkan'];
const USERNAME = /^[A-Za-z0-9_]{3,24}$/;
// Same rule as registration (routes/auth.js): no spaces, a dot-separated domain.
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
module.exports = (appdb) => {
  const r = express.Router();
  const act = limiter({ windowMs: 60e3, max: 60, key: (req) => 'u' + (req.user ? req.user.id : req.ip) });
  const upl = limiter({ windowMs: 3600e3, max: 20, key: (req) => 'u' + (req.user ? req.user.id : req.ip), message: 'Terlalu banyak unggahan. Coba lagi nanti.' });
  r.limits = { act, upl };
  const counts = (id) => P.counts(appdb, id);
  const publicView = (u, viewer) => ({ id: u.id, username: u.username, display_name: u.display_name, bio: u.bio || '', avatar: url(u.avatar), banner: url(u.banner),
    role: u.role === 'admin' ? 'admin' : 'user', joined_at: u.created_at, ...counts(u.id), is_me: !!viewer && viewer.id === u.id,
    is_following: !!viewer && !!appdb.prepare('SELECT 1 FROM follows WHERE follower_id=? AND followee_id=?').get(viewer.id, u.id),
    friend_status: F.statusFor(appdb, viewer && viewer.id, u.id),
    can_message: !!viewer && u.id !== viewer.id && DM.canMessage(appdb, viewer.id, u.id).ok,
    message_state: !viewer || u.id === viewer.id ? 'none' : DM.canMessage(appdb, viewer.id, u.id).state });
  const privateView = (u) => ({ ...publicView(u, { id: u.id }), email: u.email, email_verified: !!u.email_verified_at, gender: u.gender || '', birthplace: u.birthplace || '', birthdate: u.birthdate || '', friend_requests_incoming: F.pendingIn(appdb, u.id) });

  r.get('/users/active', (req, res) => {
    const rows = appdb.prepare(`SELECT u.username,u.display_name,u.avatar,
      (SELECT COUNT(*) FROM posts p WHERE p.user_id=u.id AND p.status='active' AND p.created_at>=datetime('now','-30 days')) np,
      (SELECT COUNT(*) FROM comments c WHERE c.user_id=u.id AND c.status='active' AND c.created_at>=datetime('now','-30 days')) nc
      FROM users u WHERE u.status='active' ORDER BY (np*3+nc) DESC, u.id LIMIT ?`).all(int(req.query.limit, 6, 1, 20)).filter((x) => x.np + x.nc > 0);
    res.json(rows.map((x) => ({ username: x.username, display_name: x.display_name, avatar: url(x.avatar), posts: x.np, comments: x.nc })));
  });
  // Must be declared before /users/:username so "search" is not read as a username.
  r.get('/users/suggestions', (req, res) => {
    const limit = int(req.query.limit, 4, 1, 12);
    res.json({ items: P.suggestions(appdb, req.user ? req.user.id : 0, { limit }) });
  });
  r.get('/users/search', (req, res) => {
    const q = String(req.query.q || '').trim(), limit = int(req.query.limit, 12, 1, 30), page = int(req.query.page, 1, 1, 1e6);
    const out = P.search(appdb, q, req.user ? req.user.id : 0, { limit, offset: (page - 1) * limit });
    res.json({ ...out, page, limit, pages: Math.ceil(out.total / limit), q });
  });
  const listRoute = (kind) => r.get('/users/:username/' + kind, (req, res) => {
    const u = appdb.prepare("SELECT id FROM users WHERE username=? COLLATE NOCASE AND status='active'").get(req.params.username);
    if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
    const limit = int(req.query.limit, 20, 1, 50), page = int(req.query.page, 1, 1, 1e6);
    const out = P.list(appdb, u.id, kind, req.user ? req.user.id : 0, { limit, offset: (page - 1) * limit });
    res.json({ ...out, page, limit, pages: Math.ceil(out.total / limit) });
  });
  listRoute('friends'); listRoute('followers'); listRoute('following');
  r.get('/users/:username', (req, res) => {
    const u = appdb.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE AND status='active'").get(req.params.username);
    if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
    res.json(publicView(u, req.user));
  });
  r.put('/users/:username/follow', requireAuth, act, (req, res) => {
    const u = appdb.prepare("SELECT id FROM users WHERE username=? COLLATE NOCASE AND status='active'").get(req.params.username);
    if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
    if (u.id === req.user.id) throw httpError(400, 'Anda tidak dapat mengikuti diri sendiri.');
    const ins = appdb.prepare('INSERT OR IGNORE INTO follows (follower_id,followee_id) VALUES (?,?)').run(req.user.id, u.id);
    if (ins.changes) S.notify(appdb, { user_id: u.id, type: 'follow', actor_id: req.user.id });
    res.json({ ok: true, following: true, followers: counts(u.id).followers });
  });
  r.delete('/users/:username/follow', requireAuth, act, (req, res) => {
    const u = appdb.prepare('SELECT id FROM users WHERE username=? COLLATE NOCASE').get(req.params.username);
    if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
    appdb.prepare('DELETE FROM follows WHERE follower_id=? AND followee_id=?').run(req.user.id, u.id);
    res.json({ ok: true, following: false, followers: counts(u.id).followers });
  });

  // ---- own profile (private fields only visible here)
  const me = (req) => appdb.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  r.get('/profile', requireAuth, (req, res) => res.json(privateView(me(req))));
  r.patch('/profile', requireAuth, act, (req, res) => {
    const b = req.body, cur = me(req), set = {};
    if (b.display_name !== undefined) { const v = String(b.display_name).trim(); if (v.length < 1 || v.length > 50) throw httpError(400, 'Nama tampilan 1–50 karakter.', 'display_name'); set.display_name = v; }
    if (b.username !== undefined && String(b.username).trim() !== cur.username) {
      const v = String(b.username).trim();
      if (!USERNAME.test(v)) throw httpError(400, 'Username 3–24 karakter: huruf, angka, atau garis bawah.', 'username');
      if (appdb.prepare('SELECT 1 FROM users WHERE username=? COLLATE NOCASE AND id!=?').get(v, cur.id)) throw httpError(409, 'Username sudah dipakai.', 'username');
      set.username = v;
    }
    if (b.bio !== undefined) { const v = String(b.bio).trim(); if (v.length > 300) throw httpError(400, 'Bio maksimal 300 karakter.', 'bio'); set.bio = v || null; }    if (b.gender !== undefined) { const v = String(b.gender); if (v && !GENDERS.includes(v)) throw httpError(400, 'Jenis kelamin tidak valid.', 'gender'); set.gender = v || null; }
    if (b.birthplace !== undefined) { const v = String(b.birthplace).trim(); if (v.length > 60) throw httpError(400, 'Tempat lahir maksimal 60 karakter.', 'birthplace'); set.birthplace = v || null; }
    if (b.birthdate !== undefined) {
      const v = String(b.birthdate).trim();
      if (v) { const d = new Date(v + 'T00:00:00Z'); if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(d) || d.toISOString().slice(0, 10) !== v || d > new Date() || d.getUTCFullYear() < 1900) throw httpError(400, 'Tanggal lahir tidak valid.', 'birthdate'); }
      set.birthdate = v || null;
    }
    // Changing the address invalidates the old verification and reset links: both were sent to an
    // address the account no longer owns. Verification is reset so the new address must be proven.
    let newEmail = null;
    if (b.email !== undefined) {
      const v = String(b.email).trim();
      if (!EMAIL.test(v)) throw httpError(400, 'Format email tidak valid.', 'email');
      if (v.toLowerCase() !== String(cur.email).toLowerCase()) {
        if (appdb.prepare('SELECT 1 FROM users WHERE email=? COLLATE NOCASE AND id!=?').get(v, cur.id)) throw httpError(409, 'Email sudah dipakai akun lain.', 'email');
        newEmail = v;
        set.email = v;
      }
    }
    const keys = Object.keys(set);
    if (keys.length) {
      appdb.transaction(() => {
        appdb.prepare(`UPDATE users SET ${keys.map((k) => k + '=@' + k).join(',')} WHERE id=@id`).run({ ...set, id: cur.id });
        if (newEmail) {
          appdb.prepare('UPDATE users SET email_verified_at=NULL WHERE id=?').run(cur.id);
          appdb.prepare('UPDATE email_verifications SET used=1 WHERE user_id=? AND used=0').run(cur.id);
          appdb.prepare('UPDATE password_resets SET used=1 WHERE user_id=? AND used=0').run(cur.id);
          audit(appdb, cur.id, 'email_change', 'user:' + cur.id, { from: cur.email, to: newEmail });
        }
      })();
      if (set.username) audit(appdb, cur.id, 'username_change', cur.username + ' -> ' + set.username);
    }
    res.json(privateView(me(req)));
  });
  const imageRoute = (field, opts) => {
    r.post('/profile/' + field, requireAuth, upl, singleFile, async (req, res) => {
      if (!req.file) throw httpError(400, 'Pilih berkas gambar.');
      const img = await processImage(req.file.buffer, opts);
      const old = me(req)[field];
      appdb.prepare(`UPDATE users SET ${field}=? WHERE id=?`).run(img.file, req.user.id); removeFiles(old);
      res.json({ ok: true, [field]: url(img.file) });
    });
    r.delete('/profile/' + field, requireAuth, act, (req, res) => {
      const old = me(req)[field]; appdb.prepare(`UPDATE users SET ${field}=NULL WHERE id=?`).run(req.user.id); removeFiles(old); res.json({ ok: true });
    });
  };
  imageRoute('avatar', { width: 512, height: 512, fit: 'cover' });
  imageRoute('banner', { width: 1600, height: 500, fit: 'cover' });
  return r;
};
