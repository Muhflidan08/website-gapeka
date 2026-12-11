// User-card shapes shared by profile search, follow lists and friend lists.
// Kept separate from social.js so it can be used without a circular require.
const { url } = require('./uploads');
const F = require('./friends');
const { likeEsc } = require('./util');
const { httpError } = require('./http');

const counts = (appdb, id) => ({
  posts: appdb.prepare("SELECT COUNT(*) c FROM posts WHERE user_id=? AND status='active'").get(id).c,
  followers: appdb.prepare("SELECT COUNT(*) c FROM follows f JOIN users u ON u.id=f.follower_id WHERE f.followee_id=? AND u.status='active'").get(id).c,
  following: appdb.prepare("SELECT COUNT(*) c FROM follows f JOIN users u ON u.id=f.followee_id WHERE f.follower_id=? AND u.status='active'").get(id).c,
  friends: F.count(appdb, id),
});

// Compact card used in search results and list rows.
function card(appdb, u, viewerId) {
  return {
    id: u.id, username: u.username, display_name: u.display_name,
    avatar: url(u.avatar), bio: u.bio || '',
    role: u.role === 'admin' ? 'admin' : 'user',
    ...counts(appdb, u.id),
    is_me: !!viewerId && viewerId === u.id,
    is_following: !!viewerId && !!appdb.prepare('SELECT 1 FROM follows WHERE follower_id=? AND followee_id=?').get(viewerId, u.id),
    friend_status: F.statusFor(appdb, viewerId, u.id),
  };
}

// Search by @username or display name (case-insensitive, partial).
function search(appdb, q, viewerId, { limit = 12, offset = 0 } = {}) {
  const raw = String(q || '').trim().replace(/^@/, '').slice(0, 60);
  if (raw.length < 2) return { total: 0, items: [] };
  const l = likeEsc(raw), esc = raw.replace(/[\\%_]/g, (m) => '\\' + m);
  const W = "u.status='active' AND (u.username LIKE @q ESCAPE '\\' OR u.display_name LIKE @q ESCAPE '\\')";
  const total = appdb.prepare('SELECT COUNT(*) c FROM users u WHERE ' + W).get({ q: l }).c;
  const rows = appdb.prepare(`SELECT u.id,u.username,u.display_name,u.avatar,u.bio FROM users u WHERE ${W}
    ORDER BY CASE WHEN u.username = @exact COLLATE NOCASE THEN 0 WHEN u.username LIKE @pre ESCAPE '\\' THEN 1 ELSE 2 END,
      (SELECT COUNT(*) FROM follows f WHERE f.followee_id=u.id) DESC, u.username
    LIMIT @lim OFFSET @off`).all({ q: l, exact: raw, pre: esc + '%', lim: limit, off: offset });
  return { total, items: rows.map((u) => card(appdb, u, viewerId)) };
}

// Popular active users, used for "who to follow" suggestions.
function suggestions(appdb, viewerId, { limit = 4 } = {}) {
  const rows = appdb.prepare(`SELECT u.id,u.username,u.display_name,u.avatar,u.bio FROM users u
    WHERE u.status='active' AND (@me IS NULL OR u.id != @me)
    ORDER BY (SELECT COUNT(*) FROM follows f WHERE f.followee_id=u.id) DESC,
             (SELECT COUNT(*) FROM posts p WHERE p.user_id=u.id AND p.status='active') DESC, u.id DESC
    LIMIT @lim`).all({ me: viewerId || null, lim: limit });
  return rows.map((u) => card(appdb, u, viewerId));
}

// Paginated people lists: 'followers' | 'following' | 'friends'.
function list(appdb, id, kind, viewerId, { limit = 20, offset = 0 } = {}) {
  const cols = 'u.id,u.username,u.display_name,u.avatar,u.bio';
  const base = {
    followers: {
      sql: `FROM follows f JOIN users u ON u.id=f.follower_id WHERE f.followee_id=@id AND u.status='active'`,
      order: 'f.created_at DESC, u.id DESC',
    },
    following: {
      sql: `FROM follows f JOIN users u ON u.id=f.followee_id WHERE f.follower_id=@id AND u.status='active'`,
      order: 'f.created_at DESC, u.id DESC',
    },
    friends: {
      sql: `FROM friendships fr JOIN users u ON u.id=CASE WHEN fr.user_a=@id THEN fr.user_b ELSE fr.user_a END
            WHERE fr.status='accepted' AND (fr.user_a=@id OR fr.user_b=@id) AND u.status='active'`,
      order: 'fr.responded_at DESC, u.id DESC',
    },
  }[kind];
  if (!base) throw httpError(400, 'Jenis daftar tidak valid.');
  const total = appdb.prepare(`SELECT COUNT(*) c ${base.sql}`).get({ id }).c;
  const rows = appdb.prepare(`SELECT ${cols} ${base.sql} ORDER BY ${base.order} LIMIT @lim OFFSET @off`).all({ id, lim: limit, off: offset });
  return { total, items: rows.map((u) => card(appdb, u, viewerId)) };
}

module.exports = { counts, card, search, suggestions, list };
