const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
process.env.GAPEKA_UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-notif-'));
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
  const reg = async (name) => { const j = J(); const [s] = await call(j, 'POST', '/api/auth/register', { email: name + '@x.id', username: name, password: 'kereta2026' }); assert.equal(s, 201); return j; };
  try {
    const a = await reg('rina'), b = await reg('budi');
    const uid = appdb.prepare("SELECT id FROM users WHERE username='rina'").get().id;
    const ins = appdb.prepare('INSERT INTO notifications (user_id,type,message) VALUES (?,?,?)');
    ins.run(uid, 'announcement', 'Satu'); ins.run(uid, 'moderation', 'Dua'); ins.run(uid, 'warning', 'Tiga');
    const [n1, n2, n3] = appdb.prepare('SELECT id FROM notifications ORDER BY id').all().map((x) => x.id);

    let s, j;
    [s, j] = await call(a, 'GET', '/api/notifications/count'); assert.equal(j.unread, 3);
    // Starred items surface first and can be filtered.
    [s, j] = await call(a, 'PATCH', '/api/notifications/' + n2, { starred: true }); assert.equal(s, 200); assert.equal(j.unread, 3);
    [s, j] = await call(a, 'GET', '/api/notifications'); assert.equal(j.items[0].id, n2, 'starred first'); assert.equal(j.items[0].starred, true);
    [s, j] = await call(a, 'GET', '/api/notifications?view=starred'); assert.equal(j.total, 1); assert.equal(j.items[0].id, n2);
    // Archive: disappears from the inbox AND from the unread badge.
    [s, j] = await call(a, 'PATCH', '/api/notifications/' + n1, { archived: true }); assert.equal(j.unread, 2);
    [s, j] = await call(a, 'GET', '/api/notifications'); assert.equal(j.total, 2); assert(!j.items.some((n) => n.id === n1));
    [s, j] = await call(a, 'GET', '/api/notifications?view=archived'); assert.equal(j.total, 1); assert.equal(j.items[0].id, n1);
    [s, j] = await call(a, 'GET', '/api/notifications/count'); assert.equal(j.unread, 2, 'archived does not nag');
    // Unarchive brings it back.
    [s, j] = await call(a, 'PATCH', '/api/notifications/' + n1, { archived: false }); assert.equal(j.unread, 3);
    // "Mark all read" ignores archived items on purpose.
    [s, j] = await call(a, 'PATCH', '/api/notifications/' + n3, { archived: true });
    [s, j] = await call(a, 'POST', '/api/notifications/read', { all: true }); assert.equal(j.unread, 0);
    // /since is the client polling probe: new ids only, archived excluded.
    [s, j] = await call(a, 'GET', '/api/notifications/since?after=0'); assert.equal(j.items.length, 2, 'archived n3 excluded');
    [s, j] = await call(a, 'GET', '/api/notifications/since?after=' + n2); assert.equal(j.items.length, 0, 'nothing newer than the latest');
    // Delete is permanent.
    [s, j] = await call(a, 'DELETE', '/api/notifications/' + n1); assert.equal(s, 200); assert.equal(j.unread, 0);
    [s, j] = await call(a, 'GET', '/api/notifications?view=archived'); assert.equal(j.total, 1);
    // Ownership: another user cannot touch, star, or delete Rina's notifications.
    [s, j] = await call(b, 'PATCH', '/api/notifications/' + n2, { starred: true }); assert.equal(s, 404);
    [s, j] = await call(b, 'DELETE', '/api/notifications/' + n2); assert.equal(s, 404);
    [s, j] = await call(b, 'GET', '/api/notifications'); assert.equal(j.total, 0);
    // Bad input.
    [s] = await call(a, 'PATCH', '/api/notifications/' + n2, {}); assert.equal(s, 400);
    [s] = await call(a, 'PATCH', '/api/notifications/99999', { starred: true }); assert.equal(s, 404);
    [s] = await call(a, 'GET', '/api/notifications?view=bogus'); assert.equal(s, 200, 'unknown view falls back to all');
    [s] = await call(J(), 'GET', '/api/notifications'); assert.equal(s, 401, 'login required');
    console.log('NOTIFICATIONS OK');
    srv.close();
  } catch (e) { console.error('NOTIFICATIONS FAIL', e); srv.close(); process.exit(1); }
});
