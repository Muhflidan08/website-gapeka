const express = require('express');
const { requireRole } = require('../auth');
const { httpError } = require('../http');
const { audit } = require('../appdb');
const { removeFiles, url } = require('../uploads');
const S = require('../social');
const { likeEsc, int } = require('../util');
const STATUSES = ['menunggu', 'diproses', 'selesai', 'ditolak'];
const page = (req, d = 20) => ({ limit: int(req.query.limit, d, 1, 100), page: int(req.query.page, 1, 1, 1e6) });
const meta = (total, p) => ({ total, page: p.page, limit: p.limit, pages: Math.ceil(total / p.limit) });
const reason = (b, req) => { const t = String(b.reason ?? b.note ?? '').trim(); if (t.length > 500) throw httpError(400, 'Alasan maksimal 500 karakter.'); return t; };

module.exports = (db, appdb) => {
  const r = express.Router();
  r.use(requireRole('admin'));
  r.use('/data/coords', require('./admin-coords')(db, appdb));
  r.use('/data', require('./admin-data')(db, appdb));
  r.use('/versions', require('./admin-versions')(db, appdb));
  const A = (req, action, target, m) => audit(appdb, req.user.id, action, target, m);

  // ---- moderation primitives (shared by direct actions and report handling)
  const mod = {
    removePost(req, id, why) {
      const p = appdb.prepare('SELECT * FROM posts WHERE id=?').get(id); if (!p) throw httpError(404, 'Postingan tidak ditemukan.');
      if (p.status === 'removed') return p;
      appdb.prepare("UPDATE posts SET status='removed', removed_reason=?, removed_by=?, removed_at=datetime('now') WHERE id=?").run(why || null, req.user.id, id);
      S.notify(appdb, { user_id: p.user_id, type: 'moderation', post_id: null, message: 'Postingan Anda dihapus moderator karena melanggar ketentuan komunitas.' + (why ? ' Alasan: ' + why : '') });
      A(req, 'post_removed', 'post:' + id, { reason: why, author_id: p.user_id }); return p;
    },
    restorePost(req, id) {
      const p = appdb.prepare('SELECT * FROM posts WHERE id=?').get(id); if (!p) throw httpError(404, 'Postingan tidak ditemukan.');
      appdb.prepare("UPDATE posts SET status='active', removed_reason=NULL, removed_by=NULL, removed_at=NULL WHERE id=?").run(id);
      S.notify(appdb, { user_id: p.user_id, type: 'moderation', message: 'Postingan Anda dipulihkan oleh moderator.' });
      A(req, 'post_restored', 'post:' + id);
    },
    removeComment(req, id, why) {
      const c = appdb.prepare('SELECT * FROM comments WHERE id=?').get(id); if (!c) throw httpError(404, 'Komentar tidak ditemukan.');
      if (c.status === 'removed') return c;
      appdb.prepare("UPDATE comments SET status='removed', removed_by='moderator', removed_reason=? WHERE id=?").run(why || null, id);
      S.notify(appdb, { user_id: c.user_id, type: 'moderation', message: 'Komentar Anda dihapus moderator karena melanggar ketentuan komunitas.' + (why ? ' Alasan: ' + why : '') });
      A(req, 'comment_removed', 'comment:' + id, { reason: why, author_id: c.user_id }); return c;
    },
    removeMessage(req, id, why) {
      const m = appdb.prepare('SELECT * FROM messages WHERE id=?').get(id); if (!m) throw httpError(404, 'Pesan tidak ditemukan.');
      if (m.status === 'removed') return m;
      appdb.prepare("UPDATE messages SET status='removed', removed_by=?, removed_reason=? WHERE id=?").run(req.user.id, why || null, id);
      // The sender is told; the recipient simply stops seeing it in the thread.
      S.notify(appdb, { user_id: m.sender_id, type: 'moderation', message: 'Pesan langsung Anda dihapus moderator karena melanggar ketentuan komunitas.' + (why ? ' Alasan: ' + why : '') });
      A(req, 'message_removed', 'message:' + id, { reason: why, sender_id: m.sender_id }); return m;
    },
    restoreMessage(req, id) {
      const m = appdb.prepare('SELECT * FROM messages WHERE id=?').get(id); if (!m) throw httpError(404, 'Pesan tidak ditemukan.');
      appdb.prepare("UPDATE messages SET status='active', removed_by=NULL, removed_reason=NULL WHERE id=?").run(id);
      S.notify(appdb, { user_id: m.sender_id, type: 'moderation', message: 'Pesan langsung Anda dipulihkan oleh moderator.' });
      A(req, 'message_restored', 'message:' + id);
    },
    removeMessage(req, id, why) {
      const m = appdb.prepare('SELECT * FROM messages WHERE id=?').get(id); if (!m) throw httpError(404, 'Pesan tidak ditemukan.');
      if (m.status === 'removed') return m;
      appdb.prepare("UPDATE messages SET status='removed', removed_by=?, removed_reason=? WHERE id=?").run(req.user.id, why || null, id);
      // The sender is told; the recipient simply stops seeing it in the thread.
      S.notify(appdb, { user_id: m.sender_id, type: 'moderation', message: 'Pesan langsung Anda dihapus moderator karena melanggar ketentuan komunitas.' + (why ? ' Alasan: ' + why : '') });
      A(req, 'message_removed', 'message:' + id, { reason: why, sender_id: m.sender_id }); return m;
    },
    restoreComment(req, id) {
      const c = appdb.prepare('SELECT * FROM comments WHERE id=?').get(id); if (!c) throw httpError(404, 'Komentar tidak ditemukan.');
      appdb.prepare("UPDATE comments SET status='active', removed_by=NULL, removed_reason=NULL WHERE id=?").run(id);
      A(req, 'comment_restored', 'comment:' + id);
    },
    warn(req, userId, message) {
      const u = appdb.prepare('SELECT id,username FROM users WHERE id=?').get(userId); if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
      if (!message) throw httpError(400, 'Isi pesan peringatan.');
      S.notify(appdb, { user_id: u.id, type: 'warning', message }); A(req, 'user_warned', 'user:' + u.id, { message });
    },
    disable(req, userId, why) {
      const u = appdb.prepare('SELECT id,username,role FROM users WHERE id=?').get(userId); if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
      if (u.id === req.user.id) throw httpError(400, 'Anda tidak dapat menonaktifkan akun sendiri.');
      appdb.prepare("UPDATE users SET status='disabled', disabled_reason=? WHERE id=?").run(why || null, u.id);
      appdb.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
      A(req, 'user_disabled', 'user:' + u.id, { reason: why });
    },
  };

  // ---- dashboard
  r.get('/dashboard', (_req, res) => {
    const c = (sql, ...a) => appdb.prepare(sql).get(...a).c, d = (sql) => db.prepare(sql).get().c;
    const days = [...Array(14)].map((_, i) => { const x = new Date(Date.now() - (13 - i) * 864e5); return x.toISOString().slice(0, 10); });
    const series = (table) => { const m = Object.fromEntries(appdb.prepare(`SELECT date(created_at) d, COUNT(*) n FROM ${table} WHERE created_at>=date('now','-14 days') GROUP BY d`).all().map((x) => [x.d, x.n])); return days.map((k) => m[k] || 0); };
    res.json({
      data: { trains: d('SELECT COUNT(DISTINCT name) c FROM trains'), trips: d('SELECT COUNT(*) c FROM trains'), stations: d('SELECT COUNT(*) c FROM stations WHERE in_schedules=1'), areas: d('SELECT COUNT(DISTINCT area) c FROM train_areas') },
      users: { total: c('SELECT COUNT(*) c FROM users'), active: c("SELECT COUNT(*) c FROM users WHERE status='active'"), disabled: c("SELECT COUNT(*) c FROM users WHERE status='disabled'"), admins: c("SELECT COUNT(*) c FROM users WHERE role='admin'") },
      posts: { active: c("SELECT COUNT(*) c FROM posts WHERE status='active'"), removed: c("SELECT COUNT(*) c FROM posts WHERE status='removed'") },
      comments: { active: c("SELECT COUNT(*) c FROM comments WHERE status='active'"), removed: c("SELECT COUNT(*) c FROM comments WHERE status='removed'") },
      reports: Object.fromEntries(STATUSES.map((s) => [s, c('SELECT COUNT(*) c FROM reports WHERE status=?', s)])),
      days, series: { users: series('users'), posts: series('posts'), comments: series('comments') },
      recent: appdb.prepare('SELECT a.id,a.at,a.action,a.target,a.meta,u.username actor FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 10').all(),
    });
  });

  // ---- users
  r.get('/users', (req, res) => {
    const p = page(req), W = [], P = {};
    if (req.query.q) { W.push("(u.username LIKE @q ESCAPE '\\' OR u.display_name LIKE @q ESCAPE '\\' OR u.email LIKE @q ESCAPE '\\')"); P.q = likeEsc(String(req.query.q).slice(0, 100)); }
    if (['user', 'admin'].includes(req.query.role)) { W.push('u.role=@role'); P.role = req.query.role; }
    if (['active', 'disabled'].includes(req.query.status)) { W.push('u.status=@status'); P.status = req.query.status; }
    const where = W.length ? ' WHERE ' + W.join(' AND ') : '';
    const total = appdb.prepare('SELECT COUNT(*) c FROM users u' + where).get(P).c;
    const items = appdb.prepare(`SELECT u.id,u.username,u.display_name,u.email,u.role,u.status,u.created_at,u.last_login_at,u.avatar,
      (SELECT COUNT(*) FROM posts p WHERE p.user_id=u.id) posts,
      (SELECT COUNT(*) FROM reports r JOIN posts p ON r.target_type='post' AND r.target_id=p.id WHERE p.user_id=u.id) + (SELECT COUNT(*) FROM reports r JOIN comments c ON r.target_type='comment' AND r.target_id=c.id WHERE c.user_id=u.id) reports_against
      FROM users u${where} ORDER BY u.id DESC LIMIT @lim OFFSET @off`).all({ ...P, lim: p.limit, off: (p.page - 1) * p.limit }).map((x) => ({ ...x, avatar: url(x.avatar) }));
    res.json({ ...meta(total, p), items });
  });
  r.get('/users/:id', (req, res) => {
    const u = appdb.prepare('SELECT id,username,display_name,email,role,status,disabled_reason,bio,gender,birthplace,birthdate,avatar,created_at,last_login_at FROM users WHERE id=?').get(req.params.id);
    if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
    res.json({ user: { ...u, avatar: url(u.avatar) },
      posts: appdb.prepare("SELECT id,substr(caption,1,120) caption,status,created_at FROM posts WHERE user_id=? ORDER BY id DESC LIMIT 10").all(u.id),
      warnings: appdb.prepare("SELECT message,created_at FROM notifications WHERE user_id=? AND type='warning' ORDER BY id DESC LIMIT 10").all(u.id),
      audit: appdb.prepare("SELECT a.at,a.action,a.meta,x.username actor FROM audit_log a LEFT JOIN users x ON x.id=a.actor_id WHERE a.target=? ORDER BY a.id DESC LIMIT 15").all('user:' + u.id) });
  });
  r.patch('/users/:id', (req, res) => {
    const u = appdb.prepare('SELECT * FROM users WHERE id=?').get(req.params.id); if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
    if (u.id === req.user.id) throw httpError(400, 'Anda tidak dapat mengubah role atau status akun sendiri.');
    appdb.transaction(() => {
      if (req.body.role !== undefined && req.body.role !== u.role) {
        if (!['user', 'admin'].includes(req.body.role)) throw httpError(400, 'Role tidak valid.');
        appdb.prepare('UPDATE users SET role=? WHERE id=?').run(req.body.role, u.id);
        S.notify(appdb, { user_id: u.id, type: 'account', message: 'Peran akun Anda diubah menjadi ' + req.body.role + '.' });
        A(req, 'role_changed', 'user:' + u.id, { from: u.role, to: req.body.role });
      }
      if (req.body.status !== undefined && req.body.status !== u.status) {
        if (req.body.status === 'disabled') mod.disable(req, u.id, reason(req.body, req));
        else if (req.body.status === 'active') { appdb.prepare("UPDATE users SET status='active', disabled_reason=NULL WHERE id=?").run(u.id); A(req, 'user_enabled', 'user:' + u.id); S.notify(appdb, { user_id: u.id, type: 'account', message: 'Akun Anda telah diaktifkan kembali.' }); }
        else throw httpError(400, 'Status tidak valid.');
      }
    })();
    res.json({ ok: true });
  });
  r.post('/users/:id/warn', (req, res) => { mod.warn(req, Number(req.params.id), String(req.body.message ?? '').trim().slice(0, 500)); res.json({ ok: true }); });
  r.delete('/users/:id', (req, res) => {
    const u = appdb.prepare('SELECT * FROM users WHERE id=?').get(req.params.id); if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
    if (u.id === req.user.id) throw httpError(400, 'Anda tidak dapat menghapus akun sendiri.');
    if (req.body.confirm !== u.username) throw httpError(400, 'Ketik username untuk konfirmasi penghapusan.');
    const files = [u.avatar, u.banner, ...appdb.prepare('SELECT i.file FROM post_images i JOIN posts p ON p.id=i.post_id WHERE p.user_id=?').all(u.id).map((x) => x.file)];
    appdb.transaction(() => { appdb.prepare('DELETE FROM users WHERE id=?').run(u.id); A(req, 'user_deleted', 'user:' + u.id, { username: u.username, email: u.email }); })();
    removeFiles(files); res.json({ ok: true });
  });

  // ---- posts & comments
  r.get('/posts', (req, res) => {
    const p = page(req, 15), W = [], P = { me: 0 };
    const st = req.query.status || 'all'; if (['active', 'removed'].includes(st)) { W.push('p.status=@st'); P.st = st; }
    if (req.query.q) { W.push("(p.caption LIKE @q ESCAPE '\\' OR u.username LIKE @q ESCAPE '\\')"); P.q = likeEsc(String(req.query.q).slice(0, 100)); }
    const where = W.length ? ' WHERE ' + W.join(' AND ') : '';
    const total = appdb.prepare('SELECT COUNT(*) c FROM posts p JOIN users u ON u.id=p.user_id' + where).get(P).c;
    const rows = appdb.prepare(S.POST_SELECT + where + ' ORDER BY p.id DESC LIMIT @lim OFFSET @off').all({ ...P, lim: p.limit, off: (p.page - 1) * p.limit });
    const items = S.hydratePosts(appdb, db, rows, null).map((x, i) => ({ ...x, removed_reason: rows[i].removed_reason, author_status: rows[i].ustatus,
      open_reports: appdb.prepare("SELECT COUNT(*) c FROM reports WHERE target_type='post' AND target_id=? AND status IN ('menunggu','diproses')").get(x.id).c }));
    res.json({ ...meta(total, p), items });
  });
  r.post('/posts/:id/remove', (req, res) => { mod.removePost(req, Number(req.params.id), reason(req.body, req)); closeReports('post', Number(req.params.id), req, 'Konten dihapus moderator.'); res.json({ ok: true }); });
  r.post('/posts/:id/restore', (req, res) => { mod.restorePost(req, Number(req.params.id)); res.json({ ok: true }); });
  r.get('/comments', (req, res) => {
    const p = page(req, 20), W = [], P = {};
    const st = req.query.status || 'all'; if (['active', 'removed'].includes(st)) { W.push('c.status=@st'); P.st = st; }
    if (req.query.q) { W.push("(c.body LIKE @q ESCAPE '\\' OR u.username LIKE @q ESCAPE '\\')"); P.q = likeEsc(String(req.query.q).slice(0, 100)); }
    const where = W.length ? ' WHERE ' + W.join(' AND ') : '';
    const total = appdb.prepare('SELECT COUNT(*) c FROM comments c JOIN users u ON u.id=c.user_id' + where).get(P).c;
    const items = appdb.prepare(`SELECT c.id,c.post_id,c.body,c.status,c.removed_by,c.removed_reason,c.created_at,u.username,u.display_name,
      (SELECT COUNT(*) FROM reports r WHERE r.target_type='comment' AND r.target_id=c.id AND r.status IN ('menunggu','diproses')) open_reports
      FROM comments c JOIN users u ON u.id=c.user_id${where} ORDER BY c.id DESC LIMIT @lim OFFSET @off`).all({ ...P, lim: p.limit, off: (p.page - 1) * p.limit });
    res.json({ ...meta(total, p), items });
  });
  r.post('/comments/:id/remove', (req, res) => { mod.removeComment(req, Number(req.params.id), reason(req.body, req)); closeReports('comment', Number(req.params.id), req, 'Konten dihapus moderator.'); res.json({ ok: true }); });
  r.post('/comments/:id/restore', (req, res) => { mod.restoreComment(req, Number(req.params.id)); res.json({ ok: true }); });

  // ---- reports
  function closeReports(type, id, req, note) {
    const open = appdb.prepare("SELECT id,reporter_id FROM reports WHERE target_type=? AND target_id=? AND status IN ('menunggu','diproses')").all(type, id);
    open.forEach((x) => { appdb.prepare("UPDATE reports SET status='selesai', note=?, handled_by=?, handled_at=datetime('now') WHERE id=?").run(note, req.user.id, x.id); S.notify(appdb, { user_id: x.reporter_id, type: 'report_update', message: 'Laporan Anda telah selesai ditangani. ' + note }); });
  }
  const targetInfo = (t) => {
    if (t.target_type === 'post') { const p = appdb.prepare('SELECT p.id,p.caption,p.status,u.id uid,u.username,u.status ustatus FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=?').get(t.target_id); return p ? { exists: true, status: p.status, text: p.caption.slice(0, 200), author: p.username, author_id: p.uid, author_status: p.ustatus, post_id: p.id } : { exists: false }; }
    if (t.target_type === 'message') {
      const m = appdb.prepare('SELECT m.id,m.body,m.status,m.sender_id,m.recipient_id,u.username,u.status ustatus FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.id=?').get(t.target_id);
      if (!m) return { exists: false };
      const peer = appdb.prepare('SELECT username FROM users WHERE id=?').get(m.recipient_id);
      return { exists: true, status: m.status, text: m.body.slice(0, 200), author: m.username, author_id: m.sender_id, author_status: m.ustatus,
        recipient: peer ? peer.username : null, message_id: m.id, kind: 'message' };
    }
    const c = appdb.prepare('SELECT c.id,c.body,c.status,c.post_id,u.id uid,u.username,u.status ustatus FROM comments c JOIN users u ON u.id=c.user_id WHERE c.id=?').get(t.target_id);
    return c ? { exists: true, status: c.status, text: c.body.slice(0, 200), author: c.username, author_id: c.uid, author_status: c.ustatus, post_id: c.post_id } : { exists: false };
  };
  r.get('/reports', (req, res) => {
    const p = page(req), W = [], P = {};
    if (STATUSES.includes(req.query.status)) { W.push('r.status=@st'); P.st = req.query.status; }
    if (['post', 'comment', 'message'].includes(req.query.type)) { W.push('r.target_type=@tt'); P.tt = req.query.type; }
    const where = W.length ? ' WHERE ' + W.join(' AND ') : '';
    const total = appdb.prepare('SELECT COUNT(*) c FROM reports r' + where).get(P).c;
    const items = appdb.prepare(`SELECT r.*, u.username reporter, h.username handler FROM reports r JOIN users u ON u.id=r.reporter_id LEFT JOIN users h ON h.id=r.handled_by${where}
      ORDER BY CASE r.status WHEN 'menunggu' THEN 0 WHEN 'diproses' THEN 1 ELSE 2 END, r.id DESC LIMIT @lim OFFSET @off`).all({ ...P, lim: p.limit, off: (p.page - 1) * p.limit })
      .map((x) => ({ ...x, category_name: S.REPORT_CATEGORIES[x.category] || x.category, target: targetInfo(x),
        same_target: appdb.prepare('SELECT COUNT(*) c FROM reports WHERE target_type=? AND target_id=?').get(x.target_type, x.target_id).c }));
    res.json({ ...meta(total, p), items });
  });
  r.post('/reports/:id', (req, res) => {
    const rep = appdb.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id); if (!rep) throw httpError(404, 'Laporan tidak ditemukan.');
    const status = req.body.status, action = req.body.action || 'none', note = String(req.body.note ?? '').trim();
    if (!STATUSES.includes(status)) throw httpError(400, 'Status tidak valid.');
    if (note.length > 500) throw httpError(400, 'Catatan maksimal 500 karakter.');
    if (!['none', 'remove_content', 'warn_author', 'disable_author'].includes(action)) throw httpError(400, 'Tindakan tidak valid.');
    if (action !== 'none' && (status === 'menunggu' || status === 'ditolak')) throw httpError(400, 'Tindakan hanya untuk laporan yang diproses atau selesai.');
    const t = targetInfo(rep);
    appdb.transaction(() => {
      if (action !== 'none') {
        if (!t.exists) throw httpError(400, 'Konten sudah tidak ada.');
        if (action === 'remove_content') (rep.target_type === 'post' ? mod.removePost : rep.target_type === 'message' ? mod.removeMessage : mod.removeComment).call(mod, req, rep.target_id, note || S.REPORT_CATEGORIES[rep.category]);
        if (action === 'warn_author') mod.warn(req, t.author_id, note || 'Konten Anda dilaporkan melanggar ketentuan komunitas. Mohon patuhi aturan komunitas.');
        if (action === 'disable_author') mod.disable(req, t.author_id, note || 'Pelanggaran ketentuan komunitas');
      }
      appdb.prepare("UPDATE reports SET status=?, note=?, handled_by=?, handled_at=datetime('now') WHERE id=?").run(status, note || null, req.user.id, rep.id);
      A(req, 'report_' + status, 'report:' + rep.id, { action, target: rep.target_type + ':' + rep.target_id });
      if (status === 'selesai' || status === 'ditolak') S.notify(appdb, { user_id: rep.reporter_id, type: 'report_update', message: (status === 'selesai' ? 'Laporan Anda telah ditangani.' : 'Laporan Anda ditinjau dan tidak ditindaklanjuti.') + (note ? ' Catatan moderator: ' + note : '') });
      if (action === 'remove_content') closeReports(rep.target_type, rep.target_id, req, 'Konten dihapus moderator.');
    })();
    res.json({ ok: true });
  });

  // ---- announcements & audit
  r.post('/announce', (req, res) => {
    const m = String(req.body.message ?? '').trim(); if (!m || m.length > 500) throw httpError(400, 'Pesan 1–500 karakter.');
    const n = appdb.prepare("INSERT INTO notifications (user_id,type,message) SELECT id,'announcement',? FROM users WHERE status='active'").run(m).changes;
    A(req, 'announcement', null, { message: m, recipients: n }); res.json({ ok: true, recipients: n });
  });
  r.get('/audit', (req, res) => {
    const p = page(req, 30), W = [], P = {};
    if (req.query.action) { W.push("a.action LIKE @a ESCAPE '\\'"); P.a = likeEsc(String(req.query.action).slice(0, 40)); }
    const where = W.length ? ' WHERE ' + W.join(' AND ') : '';
    const total = appdb.prepare('SELECT COUNT(*) c FROM audit_log a' + where).get(P).c;
    const items = appdb.prepare(`SELECT a.id,a.at,a.action,a.target,a.meta,u.username actor FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id${where} ORDER BY a.id DESC LIMIT @lim OFFSET @off`).all({ ...P, lim: p.limit, off: (p.page - 1) * p.limit });
    res.json({ ...meta(total, p), items });
  });
  return r;
};
