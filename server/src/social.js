// Shared helpers for community features.
const { url } = require('./uploads');
const CATEGORIES = { foto: 'Foto', diskusi: 'Diskusi', info: 'Info perjalanan', tanya: 'Tanya jawab', lainnya: 'Lainnya' };
const REPORT_CATEGORIES = { spam: 'Spam atau promosi', pelecehan: 'Pelecehan atau ujaran kebencian', tidak_pantas: 'Konten tidak pantas', hoaks: 'Informasi menyesatkan', privasi: 'Pelanggaran privasi', lainnya: 'Lainnya' };
const brief = (r, p = '') => ({ id: r[p + 'uid'] ?? r[p + 'id'], username: r[p + 'username'], display_name: r[p + 'display_name'], avatar: url(r[p + 'avatar']) });
function notify(appdb, { user_id, type, actor_id = null, post_id = null, comment_id = null, message = null, dedupe_key = null, link = null }) {
  if (actor_id && actor_id === user_id) return;
  try {
    appdb.prepare('INSERT INTO notifications (user_id,type,actor_id,post_id,comment_id,message,dedupe_key,link) VALUES (?,?,?,?,?,?,?,?)').run(user_id, type, actor_id, post_id, comment_id, message ? String(message).slice(0, 500) : null, dedupe_key || null, link || null);
  } catch (e) {
    // A duplicate dedupe_key means the same reminder was already delivered; that is not an error.
    if (!/UNIQUE/.test(e.message)) throw e;
  }
}
// Fan-out a notification to every active admin. Used when a report is filed, so the moderation
// queue is noticed without polling the admin dashboard. The reporter (if they are an admin) does
// not receive their own report notification.
function notifyAdmins(appdb, { type, actor_id = null, post_id = null, comment_id = null, message = null }) {
  const admins = appdb.prepare("SELECT id FROM users WHERE role='admin' AND status='active'").all();
  admins.forEach((a) => notify(appdb, { user_id: a.id, type, actor_id, post_id, comment_id, message }));
}
const TAG_RE = /(^|[^\p{L}\p{N}_#])#([\p{L}\p{N}_]{2,30})/gu;
function extractTags(text) { const set = new Set(); for (const m of String(text).matchAll(TAG_RE)) set.add(m[2].toLowerCase()); return [...set]; }
const POST_SELECT = `SELECT p.*, u.username, u.display_name, u.avatar, u.status ustatus,
  (SELECT COUNT(*) FROM likes l WHERE l.post_id=p.id) likes,
  (SELECT COUNT(*) FROM comments c WHERE c.post_id=p.id AND c.status='active') comments,
  EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=@me) liked,
  EXISTS(SELECT 1 FROM saves s WHERE s.post_id=p.id AND s.user_id=@me) saved
  FROM posts p JOIN users u ON u.id=p.user_id`;
function hydratePosts(appdb, db, rows, viewer) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id), ph = ids.map(() => '?').join(',');
  const imgs = appdb.prepare(`SELECT post_id,file,width,height FROM post_images WHERE post_id IN (${ph}) ORDER BY position,id`).all(...ids);
  const tags = appdb.prepare(`SELECT post_id,tag FROM post_tags WHERE post_id IN (${ph}) ORDER BY tag`).all(...ids);
  const codes = [...new Set(rows.map((r) => r.station_code).filter(Boolean))];
  const st = new Map(); if (codes.length) db.prepare(`SELECT code,name FROM stations WHERE code IN (${codes.map(() => '?').join(',')})`).all(...codes).forEach((s) => st.set(s.code, s.name));
  const trainIds = [...new Set(rows.map((r) => r.train_id).filter(Boolean))];
  const tr = new Map(); if (trainIds.length) db.prepare(`SELECT id,no,name FROM trains WHERE id IN (${trainIds.map(() => '?').join(',')})`).all(...trainIds).forEach((t) => tr.set(t.id, t));
  return rows.map((r) => ({
    id: r.id, caption: r.caption, category: r.category, category_name: CATEGORIES[r.category] || r.category,
    station: r.station_code ? { code: r.station_code, name: st.get(r.station_code) || r.station_code } : null,
    train: r.train_id ? { id: r.train_id, no: (tr.get(r.train_id) || {}).no || null, name: (tr.get(r.train_id) || {}).name || r.train_id } : null,
    created_at: r.created_at, edited: !!r.updated_at, status: r.status,
    author: { username: r.username, display_name: r.display_name, avatar: url(r.avatar), id: r.user_id },
    images: imgs.filter((i) => i.post_id === r.id).map((i) => ({ url: url(i.file), width: i.width, height: i.height })),
    tags: tags.filter((t) => t.post_id === r.id).map((t) => t.tag),
    likes: r.likes, comments: r.comments, liked: !!r.liked, saved: !!r.saved,
    mine: !!viewer && viewer.id === r.user_id,
  }));
}
const me = (req) => (req.user ? req.user.id : 0);
module.exports = { CATEGORIES, REPORT_CATEGORIES, brief, notify, notifyAdmins, extractTags, hydratePosts, POST_SELECT, me };
