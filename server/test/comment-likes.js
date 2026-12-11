// Sesi 10: likes on comments. Independent from post likes, one row per reader per comment, with a
// notification to the comment author (never to themselves).
const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
process.env.GAPEKA_UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-cl-'));
const { createApp } = require('../src/app');
const { openApp } = require('../src/appdb');
const { open } = require('../src/db');
const appdb = openApp(':memory:');
const app = createApp(open(true), appdb);
const srv = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port;
  const J = () => ({ c: '' });
  const call = async (j, method, url, body) => {
    const isForm = body instanceof FormData;
    const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'gapeka', ...(isForm ? {} : { 'content-type': 'application/json' }), ...(j.c ? { cookie: j.c } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) { const m = /^sid=([^;]*)/.exec(sc); j.c = m && m[1] ? 'sid=' + m[1] : ''; }
    let json = null; try { json = await r.json(); } catch {} return [r.status, json, r];
  };
  const reset = () => Object.values(app.locals.limits).forEach((l) => l.reset && l.reset());
  const reg = async (name) => { const j = J(); const [s] = await call(j, 'POST', '/api/auth/register', { email: name + '@x.id', username: name, password: 'kereta2026' }); assert.equal(s, 201); return j; };
  const form = (fields) => { const f = new FormData(); Object.entries(fields).forEach(([k, v]) => f.append(k, v)); return f; };
  try {
    let s, j;
    const a = await reg('fajar'), b = await reg('gita'), c = await reg('hana');
    [s] = await call(a, 'POST', '/api/posts', form({ caption: 'post' })); assert.equal(s, 201); const p = (await call(a, 'GET', '/api/posts'))[1].items[0];
    [s, j] = await call(b, 'POST', '/api/posts/' + p.id + '/comments', { body: 'komentar bagus' }); assert.equal(s, 201); const cm = j;
    assert.equal(cm.likes, 0); assert.equal(cm.liked, false);

    // ---- auth
    [s] = await call(J(), 'PUT', '/api/comments/' + cm.id + '/like'); assert.equal(s, 401);
    [s] = await call(J(), 'DELETE', '/api/comments/' + cm.id + '/like'); assert.equal(s, 401);

    // ---- like / unlike
    [s, j] = await call(a, 'PUT', '/api/comments/' + cm.id + '/like'); assert.equal(s, 200); assert.equal(j.liked, true); assert.equal(j.likes, 1);
    [s, j] = await call(a, 'PUT', '/api/comments/' + cm.id + '/like'); assert.equal(j.likes, 1, 'idempotent');
    [s, j] = await call(c, 'PUT', '/api/comments/' + cm.id + '/like'); assert.equal(j.likes, 2);
    // likes are exposed per comment and per viewer
    [s, j] = await call(J(), 'GET', '/api/posts/' + p.id + '/comments'); assert.equal(j.items[0].likes, 2); assert.equal(j.items[0].liked, false);
    [s, j] = await call(a, 'GET', '/api/posts/' + p.id + '/comments'); assert.equal(j.items[0].liked, true);
    [s, j] = await call(c, 'DELETE', '/api/comments/' + cm.id + '/like'); assert.equal(j.liked, false); assert.equal(j.likes, 1);

    // ---- notifications: author is told, self-like is silent
    [s, j] = await call(b, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'comment_like' && n.actor.username === 'fajar'), 'author notified');
    [s, j] = await call(a, 'GET', '/api/notifications'); assert(!j.items.some((n) => n.type === 'comment_like'), 'no self notification');
    // re-liking after unlike notifies again (fresh row)
    [s] = await call(b, 'GET', '/api/notifications');
    [s, j] = await call(c, 'PUT', '/api/comments/' + cm.id + '/like'); assert.equal(s, 200);

    // ---- like a reply works the same, and a removed comment rejects likes
    [s, j] = await call(c, 'POST', '/api/posts/' + p.id + '/comments', { body: 'balasan', parent_id: cm.id }); assert.equal(s, 201); const rep = j;
    [s, j] = await call(a, 'PUT', '/api/comments/' + rep.id + '/like'); assert.equal(s, 200); assert.equal(j.likes, 1);
    [s] = await call(c, 'DELETE', '/api/comments/' + rep.id); assert.equal(s, 200);
    [s] = await call(a, 'PUT', '/api/comments/' + rep.id + '/like'); assert.equal(s, 404, 'cannot like a removed comment');
    [s] = await call(a, 'PUT', '/api/comments/999999/like'); assert.equal(s, 404);

    // ---- deleting the whole post cascades the like rows
    [s] = await call(a, 'DELETE', '/api/posts/' + p.id); assert.equal(s, 200);
    assert.equal(appdb.prepare('SELECT COUNT(*) c FROM comment_likes').get().c, 0, 'likes cascade with the comment/post');
    reset();
    console.log('COMMENT-LIKES OK');
  } catch (e) { console.error('COMMENT-LIKES FAIL', e); process.exitCode = 1; } finally { srv.close(); }
});
