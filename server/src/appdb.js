// Application database (users, sessions, favorites, audit). Separate from gapeka.db so that
// re-importing GAPEKA data never touches user data.
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const APP_DB_PATH = process.env.GAPEKA_APPDB || path.join(__dirname, '..', 'data', 'app.db');
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
-- Email verification links (soft verification: the account works before and after confirming).
CREATE TABLE IF NOT EXISTS email_verifications (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_verify_user ON email_verifications(user_id, email);
CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('train','station')),
  ref TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, kind, ref)
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  caption TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'foto',
  station_code TEXT,
  train_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  removed_reason TEXT, removed_by INTEGER, removed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status, id DESC);
CREATE TABLE IF NOT EXISTS post_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  file TEXT NOT NULL, width INTEGER, height INTEGER, position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pimg_post ON post_images(post_id);
CREATE TABLE IF NOT EXISTS post_tags (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  tag TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY (post_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_tags_tag ON post_tags(tag);
CREATE TABLE IF NOT EXISTS likes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_likes_post ON likes(post_id);
CREATE TABLE IF NOT EXISTS saves (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, post_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  removed_by TEXT, removed_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, id);
-- Likes on a comment are independent from post likes. One row per reader per comment; the comment
-- itself can be removed but the row cascades on hard delete.
CREATE TABLE IF NOT EXISTS comment_likes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, comment_id)
);
CREATE INDEX IF NOT EXISTS idx_comment_likes ON comment_likes(comment_id);
CREATE TABLE IF NOT EXISTS follows (
  follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (follower_id, followee_id), CHECK (follower_id != followee_id)
);
CREATE INDEX IF NOT EXISTS idx_follows_followee ON follows(followee_id);
-- Two-way friendship. A single row per pair (user_a < user_b) holds the state, so two
-- opposite pending requests can never exist at once. requester_id identifies who asked.
CREATE TABLE IF NOT EXISTS friendships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  responded_at TEXT,
  CHECK (user_a < user_b),
  CHECK (requester_id IN (user_a, user_b)),
  CHECK (addressee_id IN (user_a, user_b))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_friend_pair ON friendships(user_a, user_b);
CREATE INDEX IF NOT EXISTS idx_friend_b ON friendships(user_b, status);
CREATE INDEX IF NOT EXISTS idx_friend_a ON friendships(user_a, status);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('post','comment','message')),
  target_id INTEGER NOT NULL,
  category TEXT NOT NULL, detail TEXT,
  status TEXT NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','diproses','selesai','ditolak')),
  note TEXT, handled_by INTEGER, handled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_report_open ON reports(reporter_id, target_type, target_id) WHERE status IN ('menunggu','diproses');
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, id DESC);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL, actor_id INTEGER, post_id INTEGER, comment_id INTEGER, message TEXT,
  is_read INTEGER NOT NULL DEFAULT 0, is_archived INTEGER NOT NULL DEFAULT 0, is_starred INTEGER NOT NULL DEFAULT 0,
  dedupe_key TEXT, link TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read, id DESC);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  actor_id INTEGER, action TEXT NOT NULL, target TEXT, meta TEXT
);
-- Direct messages (1:1 chat). Only accepted friends can start a conversation; history stays
-- readable after a friendship ends, but no new messages can be sent. status='removed' is set by
-- moderation after a report, and each side can hide a message from their own view.
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  read_at TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  removed_by INTEGER, removed_reason TEXT,
  deleted_by_sender INTEGER NOT NULL DEFAULT 0,
  deleted_by_recipient INTEGER NOT NULL DEFAULT 0,
  edited_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (sender_id != recipient_id)
);
CREATE INDEX IF NOT EXISTS idx_msg_pair ON messages(sender_id, recipient_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_msg_recipient ON messages(recipient_id, sender_id, id DESC);
-- One-way block: the blocker stops receiving messages and hides the thread from their list.
CREATE TABLE IF NOT EXISTS message_blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_id, blocked_id)
);
-- Field reports: reader-submitted observations about a train or a station (delay, crowding, air
-- conditioning, …). One kind of report per reader/target/type per day (re-sending replaces it), so a
-- single reader can never skew an aggregate. The target lives in the timetable database, not here.
CREATE TABLE IF NOT EXISTS field_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('train','station')),
  target_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  note TEXT,
  reported_for TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_field_report ON field_reports(user_id, target_type, target_id, kind, reported_for);
CREATE INDEX IF NOT EXISTS idx_field_target ON field_reports(target_type, target_id, reported_for);
`;
// columns added after the first release (CREATE TABLE IF NOT EXISTS does not alter existing tables)
const USER_COLS = { bio: 'TEXT', gender: 'TEXT', birthplace: 'TEXT', birthdate: 'TEXT', avatar: 'TEXT', banner: 'TEXT', disabled_reason: 'TEXT', email_verified_at: 'TEXT' };
// Notification inbox extras: archiving, starring, and a dedupe key so a scheduler can never insert
// the same reminder twice (e.g. one departure per train per day).
const NOTIF_COLS = { is_archived: 'INTEGER NOT NULL DEFAULT 0', is_starred: 'INTEGER NOT NULL DEFAULT 0', dedupe_key: 'TEXT', link: 'TEXT' };
// Messages gained an edit timestamp so the UI can show "diedit" without changing created_at.
const MESSAGE_COLS = { edited_at: 'TEXT' };
// Posts gained a train association (Sesi 9: discussions attached to a train) after the first release.
const POST_COLS = { train_id: 'TEXT' };
function migrate(db) {
  for (const [table, cols] of [['users', USER_COLS], ['notifications', NOTIF_COLS], ['messages', MESSAGE_COLS], ['posts', POST_COLS]]) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [c, t] of Object.entries(cols)) if (!have.has(c)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${c} ${t}`);
  }
  // Unique only where a key exists, so ordinary notifications (dedupe_key NULL) are unaffected.
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_notif_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL');
  // Runs after POST_COLS above so it works whether posts is fresh or pre-existing.
  db.exec('CREATE INDEX IF NOT EXISTS idx_posts_train ON posts(train_id, id DESC)');
  migrateReports(db);
}

// SQLite cannot alter a CHECK constraint in place, so reports gained a 'message' target by rebuilding
// the table once. Only runs when the old definition is still present; the data is copied verbatim.
function migrateReports(db) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='reports'").get();
  if (!row || /'message'/.test(row.sql)) return;
  db.transaction(() => {
    db.exec(`CREATE TABLE reports_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('post','comment','message')),
      target_id INTEGER NOT NULL,
      category TEXT NOT NULL, detail TEXT,
      status TEXT NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','diproses','selesai','ditolak')),
      note TEXT, handled_by INTEGER, handled_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    db.exec('INSERT INTO reports_new (id,reporter_id,target_type,target_id,category,detail,status,note,handled_by,handled_at,created_at) SELECT id,reporter_id,target_type,target_id,category,detail,status,note,handled_by,handled_at,created_at FROM reports');
    db.exec('DROP TABLE reports');
    db.exec('ALTER TABLE reports_new RENAME TO reports');
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS uq_report_open ON reports(reporter_id, target_type, target_id) WHERE status IN ('menunggu','diproses')");
    db.exec('CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, id DESC)');
  })();
}
function openApp(file = APP_DB_PATH) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL'); db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}
const audit = (db, actor, action, target, meta) => db.prepare('INSERT INTO audit_log (actor_id,action,target,meta) VALUES (?,?,?,?)').run(actor ?? null, action, target ?? null, meta ? JSON.stringify(meta) : null);
module.exports = { openApp, audit, APP_DB_PATH };
