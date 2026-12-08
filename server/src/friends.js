// Shared helpers for the two-way friendship feature.
// One row per user pair (user_a < user_b) so opposite requests cannot coexist.
const S = require('./social');
const { httpError } = require('./http');

const pair = (x, y) => (x < y ? [x, y] : [y, x]);
const get = (appdb, x, y) => {
  const [a, b] = pair(x, y);
  return appdb.prepare('SELECT * FROM friendships WHERE user_a=? AND user_b=?').get(a, b) || null;
};
// What the viewer sees on someone else's profile.
function statusFor(appdb, viewerId, targetId) {
  if (!viewerId || !targetId || viewerId === targetId) return 'none';
  const row = get(appdb, viewerId, targetId);
  if (!row || row.status === 'rejected') return 'none';
  if (row.status === 'accepted') return 'friends';
  return row.requester_id === viewerId ? 'outgoing' : 'incoming';
}
const count = (appdb, id) => appdb.prepare("SELECT COUNT(*) c FROM friendships WHERE status='accepted' AND (user_a=? OR user_b=?)").get(id, id).c;
const pendingIn = (appdb, id) => appdb.prepare("SELECT COUNT(*) c FROM friendships WHERE status='pending' AND addressee_id=?").get(id).c;

// Send (or re-send) a request. Returns { status, created }.
function request(appdb, fromId, toId) {
  if (fromId === toId) throw httpError(400, 'Anda tidak dapat menambahkan diri sendiri sebagai teman.');
  const row = get(appdb, fromId, toId);
  if (row && row.status === 'accepted') throw httpError(409, 'Anda sudah berteman.');
  if (row && row.status === 'pending') {
    if (row.requester_id === fromId) throw httpError(409, 'Permintaan pertemanan sudah terkirim.');
    return accept(appdb, row, fromId);        // they asked first: a reply request means mutual accept
  }
  const [a, b] = pair(fromId, toId);
  if (row) appdb.prepare("UPDATE friendships SET requester_id=?, addressee_id=?, status='pending', created_at=datetime('now'), responded_at=NULL WHERE id=?").run(fromId, toId, row.id);
  else appdb.prepare('INSERT INTO friendships (user_a,user_b,requester_id,addressee_id) VALUES (?,?,?,?)').run(a, b, fromId, toId);
  S.notify(appdb, { user_id: toId, type: 'friend_request', actor_id: fromId });
  return { status: 'outgoing', created: true };
}

function accept(appdb, row, byId) {
  if (row.addressee_id !== byId) throw httpError(403, 'Permintaan ini bukan untuk Anda.');
  appdb.prepare("UPDATE friendships SET status='accepted', responded_at=datetime('now') WHERE id=?").run(row.id);
  const other = row.requester_id === byId ? row.addressee_id : row.requester_id;
  S.notify(appdb, { user_id: other, type: 'friend_accept', actor_id: byId });
  return { status: 'friends', created: false };
}

function reject(appdb, row, byId) {
  if (row.addressee_id !== byId) throw httpError(403, 'Permintaan ini bukan untuk Anda.');
  appdb.prepare("UPDATE friendships SET status='rejected', responded_at=datetime('now') WHERE id=?").run(row.id);
  return { status: 'none' };
}

function remove(appdb, x, y) {
  const row = get(appdb, x, y);
  if (row) appdb.prepare('DELETE FROM friendships WHERE id=?').run(row.id);
  return { ok: true, removed: !!row };
}

module.exports = { pair, get, statusFor, count, pendingIn, request, accept, reject, remove };
