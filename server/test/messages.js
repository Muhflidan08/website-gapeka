const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
process.env.GAPEKA_UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-dm-'));
const { createApp } = require('../src/app');
const { openApp } = require('../src/appdb');
const { open } = require('../src/db');
const appdb = openApp(':memory:');
const app = createApp(open(true), appdb);
const srv = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port;
  const J = () => ({ c: '' });
  const call = async (j, method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'gapeka', 'content-type': 'application/json', ...(j.c ? { cookie: j.c } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) { const m = /^sid=([^;]*)/.exec(sc); j.c = m && m[1] ? 'sid=' + m[1] : ''; }
    let json = null; try { json = await r.json(); } catch {}
    return [r.status, json];
  };
  const reset = () => Object.values(app.locals.limits).forEach((l) => l.reset && l.reset());
  const reg = async (name) => { const j = J(); const [s] = await call(j, 'POST', '/api/auth/register', { email: name + '@x.id', username: name, password: 'kereta2026' }); assert.equal(s, 201); return j; };
  const befriend = async (a, b) => {
    reset(); await call(a, 'POST', '/api/friends/requests', { username: 'budi' });
    await call(b, 'POST', '/api/friends/requests/rina/accept');
  };
  try {
    let s, j;
    const a = await reg('rina'), b = await reg('budi'), c = await reg('citra');
    const id = (name) => appdb.prepare('SELECT id FROM users WHERE username=?').get(name).id;

    // Only friends can message: a stranger is rejected with a clear reason.
    [s, j] = await call(a, 'GET', '/api/users/budi'); assert.equal(j.can_message, false); assert.equal(j.message_state, 'not_friends');
    [s, j] = await call(a, 'POST', '/api/messages/with/budi', { body: 'Halo' }); assert.equal(s, 403); assert(/teman/.test(j.error));
    [s, j] = await call(a, 'GET', '/api/messages/candidates'); assert.equal(j.items.length, 0);

    await befriend(a, b);
    [s, j] = await call(a, 'GET', '/api/users/budi'); assert.equal(j.can_message, true); assert.equal(j.message_state, 'ok');
    [s, j] = await call(a, 'GET', '/api/messages/candidates'); assert.equal(j.items.length, 1); assert.equal(j.items[0].username, 'budi');

    // Send: recipient gets the message, a notification, and an unread count; sender does not.
    [s, j] = await call(a, 'POST', '/api/messages/with/budi', { body: 'Halo Budi' }); assert.equal(s, 201); assert(j.id);
    [s, j] = await call(a, 'GET', '/api/messages/unread'); assert.equal(j.unread, 0, 'sender has nothing unread');
    [s, j] = await call(b, 'GET', '/api/messages/unread'); assert.equal(j.unread, 1);
    [s, j] = await call(b, 'GET', '/api/notifications/count'); assert.equal(j.dm, 1, 'bell exposes the dm count');
    [s, j] = await call(b, 'GET', '/api/notifications/since'); assert.equal(j.dm, 1);
    [s, j] = await call(b, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'message' && n.actor.username === 'rina'), 'message notification');

    // Thread list: one row, preview, unread.
    [s, j] = await call(b, 'GET', '/api/messages/threads'); assert.equal(j.total, 1); assert.equal(j.items[0].user.username, 'rina'); assert.equal(j.items[0].unread, 1); assert.equal(j.items[0].last.body, 'Halo Budi');
    // Conversation history, oldest to newest.
    [s, j] = await call(b, 'GET', '/api/messages/with/rina'); assert.equal(j.items.length, 1); assert.equal(j.items[0].mine, false); assert.equal(j.can_message, true);
    // Reading clears unread and the notification preview stops being a nag.
    [s, j] = await call(b, 'POST', '/api/messages/with/rina/read'); assert.equal(j.unread, 0);
    [s, j] = await call(b, 'GET', '/api/messages/unread'); assert.equal(j.unread, 0);

    // Rapid replies do not flood the bell: they update the one unread notification instead.
    reset();
    await call(b, 'POST', '/api/messages/with/rina', { body: 'Pesan 1' });
    await call(b, 'POST', '/api/messages/with/rina', { body: 'Pesan 2' });
    await call(b, 'POST', '/api/messages/with/rina', { body: 'Pesan 3' });
    let notes = appdb.prepare("SELECT id,message FROM notifications WHERE user_id=? AND type='message' AND is_read=0").all(id('rina'));
    assert.equal(notes.length, 1, 'one throttled notification per unread thread');
    assert(/Pesan 3/.test(notes[0].message), 'preview tracks the newest message');
    [s, j] = await call(a, 'GET', '/api/messages/unread'); assert.equal(j.unread, 3);

    // Empty / long bodies are rejected.
    [s] = await call(a, 'POST', '/api/messages/with/budi', { body: '   ' }); assert.equal(s, 400);
    [s] = await call(a, 'POST', '/api/messages/with/budi', { body: 'x'.repeat(2001) }); assert.equal(s, 400);
    // Self conversation is impossible.
    [s] = await call(a, 'GET', '/api/messages/with/rina'); assert.equal(s, 400);

    // Hiding one message: gone for me, still there for the other side.
    let mid;
    [s, j] = await call(a, 'POST', '/api/messages/with/budi', { body: 'rahasia' }); mid = j.id;
    [s] = await call(a, 'DELETE', '/api/messages/' + mid); assert.equal(s, 200);
    [s, j] = await call(a, 'GET', '/api/messages/with/budi'); assert(!j.items.some((m) => m.id === mid), 'hidden for sender');
    [s, j] = await call(b, 'GET', '/api/messages/with/rina'); assert(j.items.some((m) => m.id === mid), 'still visible for recipient');
    // Strangers cannot hide someone else's message.
    [s] = await call(c, 'DELETE', '/api/messages/' + mid); assert.equal(s, 404);

    // Edit: sender-only, stamps edited_at, and refreshes an unread preview.
    reset();
    let eid;
    [s, j] = await call(a, 'POST', '/api/messages/with/budi', { body: 'versi awal' }); eid = j.id;
    [s, j] = await call(a, 'PATCH', '/api/messages/' + eid, { body: 'versi baru' }); assert.equal(s, 200); assert.equal(j.body, 'versi baru'); assert(j.edited_at);
    [s, j] = await call(b, 'GET', '/api/messages/with/rina'); const seen = j.items.find((m) => m.id === eid); assert.equal(seen.body, 'versi baru'); assert.equal(seen.edited, true); assert.equal(seen.can_edit, false);
    [s, j] = await call(b, 'GET', '/api/notifications'); const prev = j.items.find((n) => n.type === 'message' && !n.read); assert(/versi baru/.test(prev.message), 'unread preview follows the edit');
    // Only the sender can edit; empty body is rejected.
    [s] = await call(b, 'PATCH', '/api/messages/' + eid, { body: 'dibajak' }); assert.equal(s, 404);
    [s] = await call(a, 'PATCH', '/api/messages/' + eid, { body: '   ' }); assert.equal(s, 400);

    // Delete for everyone removes it from both sides; delete-for-me keeps it for the peer.
    reset();
    let did;
    [s, j] = await call(a, 'POST', '/api/messages/with/budi', { body: 'hapus semua' }); did = j.id;
    [s] = await call(b, 'DELETE', '/api/messages/' + did + '?scope=all'); assert.equal(s, 404, 'recipient cannot delete for all');
    [s, j] = await call(a, 'DELETE', '/api/messages/' + did + '?scope=all'); assert.equal(s, 200); assert.equal(j.scope, 'all');
    [s, j] = await call(a, 'GET', '/api/messages/with/budi'); assert(!j.items.some((m) => m.id === did));
    [s, j] = await call(b, 'GET', '/api/messages/with/rina'); assert(!j.items.some((m) => m.id === did), 'gone for the recipient too');
    [s] = await call(a, 'PATCH', '/api/messages/' + did, { body: 'x' }); assert.equal(s, 404, 'removed message cannot be edited');

    // Blocking stops future messages and hides the thread from the blocker.
    [s, j] = await call(b, 'POST', '/api/messages/blocks/rina'); assert.equal(s, 200); assert.equal(j.blocked, true);
    [s, j] = await call(a, 'POST', '/api/messages/with/budi', { body: 'masih?' }); assert.equal(s, 403);
    [s, j] = await call(b, 'GET', '/api/messages/blocks'); assert.equal(j.items.length, 1);
    [s, j] = await call(a, 'GET', '/api/users/budi'); assert.equal(j.can_message, false); assert.equal(j.message_state, 'blocked_by_them');
    [s, j] = await call(b, 'DELETE', '/api/messages/blocks/rina'); assert.equal(j.blocked, false);
    [s] = await call(a, 'POST', '/api/messages/with/budi', { body: 'kembali' }); assert.equal(s, 201);

    // Reporting a message is recipient-only and lands in the moderation queue.
    [s, j] = await call(b, 'GET', '/api/messages/with/rina'); const last = j.items[j.items.length - 1].id;
    [s, j] = await call(a, 'POST', '/api/reports', { type: 'message', id: last, category: 'spam' }); assert.equal(s, 400, 'sender cannot report own message');
    [s, j] = await call(b, 'POST', '/api/reports', { type: 'message', id: last, category: 'spam' }); assert.equal(s, 201); assert(j.id);
    assert(appdb.prepare("SELECT COUNT(*) c FROM reports WHERE target_type='message'").get().c === 1);

    // Losing the friendship keeps history but blocks new messages.
    [s] = await call(b, 'DELETE', '/api/friends/rina'); assert.equal(s, 200);
    [s, j] = await call(b, 'GET', '/api/messages/with/rina'); assert.equal(j.state, 'not_friends'); assert(j.items.length > 0, 'history stays readable');
    [s] = await call(a, 'POST', '/api/messages/with/budi', { body: 'lagi' }); assert.equal(s, 403);

    // Login required.
    [s] = await call(J(), 'GET', '/api/messages/threads'); assert.equal(s, 401);
    console.log('MESSAGES OK');
    srv.close();
  } catch (e) { console.error('MESSAGES FAIL', e); srv.close(); process.exit(1); }
});
