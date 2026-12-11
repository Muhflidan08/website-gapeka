// Direct messages (1:1 chat) between accepted friends.
//
// Rules, kept in one place so routes, moderation and tests all agree:
//  - A conversation can only start between accepted friends (no cold DMs).
//  - Once a friendship ends, the existing history stays readable but new messages are rejected.
//  - Either side can hide a message from their own inbox (soft delete); the other side keeps it.
//  - A block is one-way: the blocker stops receiving messages and hides the thread.
//  - Sending a message notifies the recipient with a compact preview (deduped by unread thread).

const { httpError } = require('./http');
const F = require('./friends');
const S = require('./social');
const { url } = require('./uploads');

const MAX_BODY = 2000;

function isFriends(appdb, x, y) {
  const row = F.get(appdb, x, y);
  return !!row && row.status === 'accepted';
}
function blocked(appdb, blockerId, blockedId) {
  return !!appdb.prepare('SELECT 1 FROM message_blocks WHERE blocker_id=? AND blocked_id=?').get(blockerId, blockedId);
}
function blockState(appdb, me, other) {
  return { blocked: blocked(appdb, me, other), blocked_by_them: blocked(appdb, other, me) };
}
function target(appdb, username) {
  const u = appdb.prepare("SELECT id,username,display_name,avatar,bio,status FROM users WHERE username=? COLLATE NOCASE AND status='active'").get(username);
  if (!u) throw httpError(404, 'Pengguna tidak ditemukan.');
  return u;
}
const brief = (u) => ({ id: u.id, username: u.username, display_name: u.display_name, avatar: url(u.avatar) });

// Can `me` message `other` right now? Returns { ok, reason } and the relationship state the UI needs.
function canMessage(appdb, me, other) {
  if (me === other) return { ok: false, friends: false, state: 'self' };
  const b = blockState(appdb, me, other);
  const friends = isFriends(appdb, me, other);
  if (b.blocked_by_them) return { ok: false, friends, ...b, state: 'blocked_by_them' };
  if (b.blocked) return { ok: false, friends, ...b, state: 'blocked' };
  if (!friends) return { ok: false, friends: false, ...b, state: 'not_friends' };
  return { ok: true, friends: true, ...b, state: 'ok' };
}

// Remove both sides from the thread list: they asked to delete the conversation.
function clearThread(appdb, me, other) {
  appdb.prepare('UPDATE messages SET deleted_by_sender=1 WHERE sender_id=? AND recipient_id=?').run(me, other);
  appdb.prepare('UPDATE messages SET deleted_by_recipient=1 WHERE recipient_id=? AND sender_id=?').run(me, other);
}

// Visible predicate for a viewer: messages the viewer did not hide and that were not removed.

// A row of the thread list: last visible message + unread count + the peer card.
function threadRows(appdb, me, { limit = 20, offset = 0 } = {}) {
  // Any message I can see defines a thread, grouped by the other participant.
  const base = `FROM (SELECT m.*, CASE WHEN m.sender_id=@me THEN m.recipient_id ELSE m.sender_id END peer
      FROM messages m WHERE m.status='active' AND (
        (m.sender_id=@me AND m.deleted_by_sender=0) OR (m.recipient_id=@me AND m.deleted_by_recipient=0))) m`;
  const total = appdb.prepare(`SELECT COUNT(DISTINCT peer) c ${base}`).get({ me }).c;
  const rows = appdb.prepare(`SELECT peer, MAX(m.id) last_id ${base} GROUP BY peer ORDER BY last_id DESC LIMIT @lim OFFSET @off`).all({ me, lim: limit, off: offset });
  const items = rows.map((r) => {
    const m = appdb.prepare('SELECT * FROM messages WHERE id=?').get(r.last_id);
    const peerId = r.peer;
    const u = appdb.prepare("SELECT id,username,display_name,avatar,bio,status FROM users WHERE id=?").get(peerId);
    const unread = appdb.prepare("SELECT COUNT(*) c FROM messages WHERE sender_id=? AND recipient_id=? AND read_at IS NULL AND status='active' AND deleted_by_recipient=0").get(peerId, me).c;
    const b = blockState(appdb, me, peerId);
    return {
      user: u ? brief(u) : { id: peerId, username: '(dihapus)', display_name: '(dihapus)', avatar: null },
      user_removed: !u || u.status !== 'active',
      last: { id: m.id, body: truncate(m.body, 120), mine: m.sender_id === me, created_at: m.created_at, read: !!m.read_at, edited: !!m.edited_at },
      unread, ...b,
    };
  });
  return { total, items };
}

function truncate(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

// Total unread direct messages (used by the badge and /since).
const unreadTotal = (appdb, me) => appdb.prepare("SELECT COUNT(*) c FROM messages WHERE recipient_id=? AND read_at IS NULL AND status='active' AND deleted_by_recipient=0").get(me).c;

// Send a message and notify the recipient. The notification is throttled: while the recipient already
// has an unread notification for this sender, only the message preview updates, so a rapid exchange
// does not flood the bell.
function sendMessage(appdb, me, otherId, body) {
  const text = String(body ?? '').trim();
  if (!text) throw httpError(400, 'Pesan tidak boleh kosong.', 'body');
  if (text.length > MAX_BODY) throw httpError(400, 'Pesan maksimal ' + MAX_BODY + ' karakter.', 'body');
  const chk = canMessage(appdb, me, otherId);
  if (!chk.ok) {
    if (chk.state === 'blocked_by_them') throw httpError(403, 'Anda tidak dapat mengirim pesan ke pengguna ini.');
    if (chk.state === 'blocked') throw httpError(403, 'Buka blokir pengguna ini terlebih dahulu.');
    throw httpError(403, 'Anda hanya dapat mengirim pesan kepada teman.');
  }
  const info = appdb.prepare('INSERT INTO messages (sender_id,recipient_id,body) VALUES (?,?,?)').run(me, otherId, text);
  const id = Number(info.lastInsertRowid);
  const sender = appdb.prepare('SELECT id,username,display_name,avatar FROM users WHERE id=?').get(me);
  const link = '#/pesan/' + encodeURIComponent(sender.username);
  const existing = appdb.prepare("SELECT id FROM notifications WHERE user_id=? AND type='message' AND actor_id=? AND is_read=0 AND is_archived=0 ORDER BY id DESC LIMIT 1").get(otherId, me);
  if (existing) appdb.prepare('UPDATE notifications SET message=?, link=?, created_at=datetime(\'now\') WHERE id=?').run(truncate(text, 120), link, existing.id);
  else S.notify(appdb, { user_id: otherId, type: 'message', actor_id: me, message: truncate(text, 120), link });
  return { id, created_at: appdb.prepare('SELECT created_at FROM messages WHERE id=?').get(id).created_at };
}

// Sender-only edit: rewrites the body and stamps edited_at. The unread bell preview is refreshed too,
// so a recipient has not yet opened the thread keeps seeing the current text.
function editMessage(appdb, me, id, body) {
  const text = String(body ?? '').trim();
  if (!text) throw httpError(400, 'Pesan tidak boleh kosong.', 'body');
  if (text.length > MAX_BODY) throw httpError(400, 'Pesan maksimal ' + MAX_BODY + ' karakter.', 'body');
  const m = appdb.prepare('SELECT * FROM messages WHERE id=?').get(id);
  if (!m || m.sender_id !== me || m.deleted_by_sender || m.status !== 'active') throw httpError(404, 'Pesan tidak ditemukan.');
  appdb.prepare("UPDATE messages SET body=?, edited_at=datetime('now') WHERE id=?").run(text, id);
  const edited = appdb.prepare('SELECT edited_at FROM messages WHERE id=?').get(id).edited_at;
  // Only a still-unread preview of this exact text may be rewritten.
  const n = appdb.prepare("SELECT id,message FROM notifications WHERE user_id=? AND type='message' AND actor_id=? AND is_read=0 AND is_archived=0 ORDER BY id DESC LIMIT 1").get(m.recipient_id, me);
  if (n && n.message === truncate(m.body, 120)) appdb.prepare('UPDATE notifications SET message=? WHERE id=?').run(truncate(text, 120), n.id);
  return { id, body: text, edited_at: edited };
}

// Sender-only delete for everyone: the message disappears for both sides. Deleting for myself is the
// separate soft-delete (deleted_by_*) so the other side keeps its copy.
function deleteForEveryone(appdb, me, id) {
  const m = appdb.prepare('SELECT * FROM messages WHERE id=?').get(id);
  if (!m || m.sender_id !== me) throw httpError(404, 'Pesan tidak ditemukan.');
  if (m.status === 'removed') return { ok: true };
  appdb.prepare("UPDATE messages SET status='removed', removed_by=?, removed_reason='Dihapus oleh pengirim' WHERE id=?").run(me, id);
  // Drop a stale unread preview that pointed at this message.
  const n = appdb.prepare("SELECT id,message FROM notifications WHERE user_id=? AND type='message' AND actor_id=? AND is_read=0 AND is_archived=0 ORDER BY id DESC LIMIT 1").get(m.recipient_id, me);
  if (n && n.message === truncate(m.body, 120)) appdb.prepare('DELETE FROM notifications WHERE id=?').run(n.id);
  return { ok: true };
}

module.exports = { MAX_BODY, isFriends, blocked, blockState, target, brief, canMessage, clearThread, threadRows, unreadTotal, sendMessage, editMessage, deleteForEveryone, truncate };
