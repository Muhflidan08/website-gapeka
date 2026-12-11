const express = require('express');
const { requireAuth } = require('../auth');
const { limiter } = require('../ratelimit');
const { httpError } = require('../http');
const { postImages, processImage, removeFiles, MAX_IMAGES } = require('../uploads');
const S = require('../social');
const { likeEsc, int } = require('../util');
const ukey = (req) => 'u' + (req.user ? req.user.id : req.ip);

module.exports = (db, appdb) => {
  const r = express.Router();
  const postLimit = limiter({ windowMs: 3600e3, max: 10, key: ukey, message: 'Terlalu banyak postingan. Coba lagi dalam beberapa menit.' });
  const commentLimit = limiter({ windowMs: 600e3, max: 30, key: ukey, message: 'Terlalu banyak komentar. Tunggu sebentar.' });
  const actLimit = limiter({ windowMs: 60e3, max: 120, key: ukey });
  r.limits = { postLimit, commentLimit, actLimit };

  const getPost = (id, { allowRemoved = false } = {}) => {
    const p = appdb.prepare('SELECT p.*, u.status ustatus FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=?').get(id);
    if (!p || (!allowRemoved && (p.status !== 'active' || p.ustatus !== 'active'))) throw httpError(404, 'Postingan tidak ditemukan.');
    return p;
  };
  const one = (id, req) => S.hydratePosts(appdb, db, [appdb.prepare(S.POST_SELECT + ' WHERE p.id=@id').get({ me: S.me(req), id })], req.user)[0];
  const stationOk = (code) => { if (!code) return null; const s = db.prepare('SELECT code FROM stations WHERE code=? COLLATE NOCASE').get(code); if (!s) throw httpError(400, 'Stasiun tidak ditemukan.', 'station'); return s.code; };
  const trainOk = (id) => { if (!id) return null; const t = db.prepare('SELECT id FROM trains WHERE id=?').get(id); if (!t) throw httpError(400, 'KA tidak ditemukan.', 'train'); return t.id; };
  const fields = (b, partial) => {
    const out = {};
    if (!partial || b.caption !== undefined) { const c = String(b.caption ?? '').trim(); if (c.length > 1000) throw httpError(400, 'Caption maksimal 1000 karakter.', 'caption'); out.caption = c; }
    if (!partial || b.category !== undefined) { const c = String(b.category || 'foto'); if (!S.CATEGORIES[c]) throw httpError(400, 'Kategori tidak valid.', 'category'); out.category = c; }
    if (!partial || b.station !== undefined) out.station = stationOk(String(b.station || '').trim());
    if (!partial || b.train !== undefined) out.train = trainOk(String(b.train || '').trim());
    if (out.caption !== undefined) { out.tags = S.extractTags(out.caption); if (out.tags.length > 10) throw httpError(400, 'Maksimal 10 hashtag per postingan.', 'caption'); }
    return out;
  };

  // ---- feed
  r.get('/', (req, res) => {
    const q = req.query, P = { me: S.me(req) }, W = ["p.status='active'", "u.status='active'"];
    const feed = q.feed || 'latest';
    if ((feed === 'following' || feed === 'saved') && !req.user) throw httpError(401, 'Anda harus masuk terlebih dahulu.');
    if (q.q) { const s = String(q.q).trim().slice(0, 100); if (s.startsWith('#')) { W.push('EXISTS(SELECT 1 FROM post_tags t WHERE t.post_id=p.id AND t.tag=@tagq)'); P.tagq = s.slice(1).toLowerCase(); } else if (s) { W.push("(p.caption LIKE @q ESCAPE '\\' OR u.username LIKE @q ESCAPE '\\' OR u.display_name LIKE @q ESCAPE '\\')"); P.q = likeEsc(s); } }
    if (q.tag) { W.push('EXISTS(SELECT 1 FROM post_tags t WHERE t.post_id=p.id AND t.tag=@tag)'); P.tag = String(q.tag).toLowerCase().replace(/^#/, ''); }
    if (q.station) { W.push('p.station_code = @st COLLATE NOCASE'); P.st = String(q.station); }
    if (q.train) { W.push('p.train_id = @tr'); P.tr = String(q.train); }
    if (q.category && S.CATEGORIES[q.category]) { W.push('p.category=@cat'); P.cat = q.category; }
    if (q.user) { W.push('u.username = @user COLLATE NOCASE'); P.user = String(q.user); }
    if (feed === 'following') W.push('(p.user_id=@me OR p.user_id IN (SELECT followee_id FROM follows WHERE follower_id=@me))');
    if (feed === 'saved') W.push('p.id IN (SELECT post_id FROM saves WHERE user_id=@me)');
    let order = 'p.id DESC';
    if (feed === 'popular') { W.push("p.created_at >= datetime('now','-90 days')"); order = '(likes + 2*comments) DESC, p.id DESC'; }
    const where = ' WHERE ' + W.join(' AND ');
    const total = appdb.prepare('SELECT COUNT(*) c FROM posts p JOIN users u ON u.id=p.user_id' + where).get(P).c;
    const limit = int(q.limit, 10, 1, 30), page = int(q.page, 1, 1, 1e6);
    const rows = appdb.prepare(S.POST_SELECT + where + ' ORDER BY ' + order + ' LIMIT @lim OFFSET @off').all({ ...P, lim: limit, off: (page - 1) * limit });
    res.json({ total, page, limit, pages: Math.ceil(total / limit), items: S.hydratePosts(appdb, db, rows, req.user) });
  });
  r.get('/tags/trending', (_req, res) => res.json(appdb.prepare(`SELECT t.tag, COUNT(*) n FROM post_tags t JOIN posts p ON p.id=t.post_id JOIN users u ON u.id=p.user_id
    WHERE p.status='active' AND u.status='active' AND p.created_at >= datetime('now','-30 days') GROUP BY t.tag ORDER BY n DESC, t.tag LIMIT 10`).all()));
  r.get('/meta/options', (_req, res) => res.json({ categories: S.CATEGORIES, report_categories: S.REPORT_CATEGORIES, max_images: MAX_IMAGES }));
  r.get('/:id', (req, res) => { const p = getPost(req.params.id); res.json(one(p.id, req)); });

  // ---- create / edit / delete
  r.post('/', requireAuth, postLimit, postImages, async (req, res) => {
    const f = fields(req.body, false); const files = req.files || [];
    if (!f.caption && !files.length) throw httpError(400, 'Tulis caption atau unggah minimal satu foto.', 'caption');
    const saved = [];
    try { for (const file of files) saved.push(await processImage(file.buffer)); } catch (e) { removeFiles(saved.map((s) => s.file)); throw e; }
    const id = appdb.transaction(() => {
      const pid = appdb.prepare('INSERT INTO posts (user_id,caption,category,station_code,train_id) VALUES (?,?,?,?,?)').run(req.user.id, f.caption, f.category, f.station, f.train).lastInsertRowid;
      saved.forEach((s, i) => appdb.prepare('INSERT INTO post_images (post_id,file,width,height,position) VALUES (?,?,?,?,?)').run(pid, s.file, s.width, s.height, i));
      f.tags.forEach((t) => appdb.prepare('INSERT OR IGNORE INTO post_tags VALUES (?,?)').run(pid, t));
      return Number(pid);
    })();
    res.status(201).json(one(id, req));
  });
  r.patch('/:id', requireAuth, actLimit, (req, res) => {
    const p = getPost(req.params.id);
    if (p.user_id !== req.user.id) throw httpError(403, 'Anda hanya dapat mengedit postingan milik sendiri.');
    const f = fields(req.body, true);
    const hasImg = appdb.prepare('SELECT 1 FROM post_images WHERE post_id=?').get(p.id);
    const cap = f.caption !== undefined ? f.caption : p.caption;
    if (!cap && !hasImg) throw httpError(400, 'Caption tidak boleh kosong untuk postingan tanpa foto.', 'caption');
    appdb.transaction(() => {
      appdb.prepare("UPDATE posts SET caption=?, category=?, station_code=?, train_id=?, updated_at=datetime('now') WHERE id=?").run(cap, f.category ?? p.category, f.station !== undefined ? f.station : p.station_code, f.train !== undefined ? f.train : p.train_id, p.id);
      if (f.tags) { appdb.prepare('DELETE FROM post_tags WHERE post_id=?').run(p.id); f.tags.forEach((t) => appdb.prepare('INSERT OR IGNORE INTO post_tags VALUES (?,?)').run(p.id, t)); }
    })();
    res.json(one(p.id, req));
  });
  r.delete('/:id', requireAuth, actLimit, (req, res) => {
    const p = getPost(req.params.id, { allowRemoved: true });
    if (p.user_id !== req.user.id) throw httpError(403, 'Anda hanya dapat menghapus postingan milik sendiri.');
    const files = appdb.prepare('SELECT file FROM post_images WHERE post_id=?').all(p.id).map((x) => x.file);
    appdb.prepare('DELETE FROM posts WHERE id=?').run(p.id);
    appdb.prepare("DELETE FROM notifications WHERE post_id=? AND type IN ('like','comment','reply')").run(p.id);
    removeFiles(files);
    res.json({ ok: true });
  });

  // ---- like / save
  r.put('/:id/like', requireAuth, actLimit, (req, res) => {
    const p = getPost(req.params.id);
    const ins = appdb.prepare('INSERT OR IGNORE INTO likes (user_id,post_id) VALUES (?,?)').run(req.user.id, p.id);
    if (ins.changes) S.notify(appdb, { user_id: p.user_id, type: 'like', actor_id: req.user.id, post_id: p.id });
    res.json({ ok: true, liked: true, likes: appdb.prepare('SELECT COUNT(*) c FROM likes WHERE post_id=?').get(p.id).c });
  });
  r.delete('/:id/like', requireAuth, actLimit, (req, res) => {
    const p = getPost(req.params.id);
    appdb.prepare('DELETE FROM likes WHERE user_id=? AND post_id=?').run(req.user.id, p.id);
    res.json({ ok: true, liked: false, likes: appdb.prepare('SELECT COUNT(*) c FROM likes WHERE post_id=?').get(p.id).c });
  });
  r.put('/:id/save', requireAuth, actLimit, (req, res) => { const p = getPost(req.params.id); appdb.prepare('INSERT OR IGNORE INTO saves (user_id,post_id) VALUES (?,?)').run(req.user.id, p.id); res.json({ ok: true, saved: true }); });
  r.delete('/:id/save', requireAuth, actLimit, (req, res) => { const p = getPost(req.params.id); appdb.prepare('DELETE FROM saves WHERE user_id=? AND post_id=?').run(req.user.id, p.id); res.json({ ok: true, saved: false }); });

  // ---- comments
  const shape = (c, req, post) => ({ id: c.id, parent_id: c.parent_id, post_id: c.post_id, body: c.status === 'active' ? c.body : null, removed: c.status !== 'active',
    removed_by: c.status !== 'active' ? c.removed_by : null, created_at: c.created_at, edited: !!c.updated_at,
    likes: c.likes || 0, liked: !!c.liked,
    author: { username: c.username, display_name: c.display_name, avatar: require('../uploads').url(c.avatar) },
    mine: !!req.user && req.user.id === c.user_id, can_delete: c.status === 'active' && !!req.user && (req.user.id === c.user_id || req.user.id === post.user_id) });
  const C_SELECT = `SELECT c.*, u.username, u.display_name, u.avatar,
    (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id=c.id) likes,
    EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id=c.id AND cl.user_id=@me) liked
    FROM comments c JOIN users u ON u.id=c.user_id`;
  r.get('/:id/comments', (req, res) => {
    const post = getPost(req.params.id);
    const rows = appdb.prepare(C_SELECT + ' WHERE c.post_id=@post AND u.status=\'active\' ORDER BY c.id').all({ post: post.id, me: S.me(req) });
    const replies = new Map(); rows.filter((c) => c.parent_id && c.status === 'active').forEach((c) => { if (!replies.has(c.parent_id)) replies.set(c.parent_id, []); replies.get(c.parent_id).push(shape(c, req, post)); });
    const items = rows.filter((c) => !c.parent_id && (c.status === 'active' || replies.has(c.id))).map((c) => ({ ...shape(c, req, post), replies: replies.get(c.id) || [] }));
    res.json({ total: rows.filter((c) => c.status === 'active').length, items });
  });
  const body = (b) => { const t = String(b.body ?? '').trim(); if (!t) throw httpError(400, 'Komentar tidak boleh kosong.', 'body'); if (t.length > 500) throw httpError(400, 'Komentar maksimal 500 karakter.', 'body'); return t; };
  r.post('/:id/comments', requireAuth, commentLimit, (req, res) => {
    const post = getPost(req.params.id); const text = body(req.body);
    let parent = null;
    if (req.body.parent_id != null && req.body.parent_id !== '') {
      parent = appdb.prepare("SELECT c.*, u.status ustatus FROM comments c JOIN users u ON u.id=c.user_id WHERE c.id=? AND c.post_id=? AND c.status='active'").get(req.body.parent_id, post.id);
      if (!parent) throw httpError(404, 'Komentar yang dibalas tidak ditemukan.');
    }
    const root = parent ? (parent.parent_id || parent.id) : null;   // threads are two levels deep
    const id = Number(appdb.prepare('INSERT INTO comments (post_id,user_id,parent_id,body) VALUES (?,?,?,?)').run(post.id, req.user.id, root, text).lastInsertRowid);
    if (parent) S.notify(appdb, { user_id: parent.user_id, type: 'reply', actor_id: req.user.id, post_id: post.id, comment_id: id });
    if (!parent || parent.user_id !== post.user_id) S.notify(appdb, { user_id: post.user_id, type: 'comment', actor_id: req.user.id, post_id: post.id, comment_id: id });
    const c = appdb.prepare(C_SELECT + ' WHERE c.id=@id').get({ id, me: S.me(req) });
    res.status(201).json({ ...shape(c, req, post), replies: [] });
  });
  return r;
};
