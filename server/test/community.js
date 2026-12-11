const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
process.env.GAPEKA_UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-up-'));
const sharp = require('sharp');
const { createApp } = require('../src/app');
const { openApp } = require('../src/appdb');
const { open } = require('../src/db');
const appdb = openApp(':memory:');
const app = createApp(open(true), appdb);
const UP = process.env.GAPEKA_UPLOADS;
const srv = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port;
  const J = () => ({ c: '' });
  const call = async (j, method, url, body, hdr = {}) => {
    const isForm = body instanceof FormData;
    const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'gapeka', ...(isForm ? {} : { 'content-type': 'application/json' }), ...(j.c ? { cookie: j.c } : {}), ...hdr }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) { const m = /^sid=([^;]*)/.exec(sc); j.c = m && m[1] ? 'sid=' + m[1] : ''; }
    let json = null; try { json = await r.json(); } catch {} return [r.status, json, r];
  };
  const reset = () => Object.values(app.locals.limits).forEach((l) => l.reset && l.reset());
  const reg = async (name) => { const j = J(); const [s] = await call(j, 'POST', '/api/auth/register', { email: name + '@x.id', username: name, password: 'kereta2026' }); assert.equal(s, 201); return j; };
  const png = (w = 60, h = 40, c = '#1f6feb') => sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer();
  const jpegExif = () => sharp({ create: { width: 800, height: 600, channels: 3, background: '#aa3300' } }).withExif({ IFD0: { Copyright: 'SECRET-OWNER', ImageDescription: 'gps-home' } }).jpeg().toBuffer();
  const form = (fields, files = []) => { const f = new FormData(); Object.entries(fields).forEach(([k, v]) => f.append(k, v)); files.forEach(([buf, name, type]) => f.append('images', new Blob([buf], { type: type || 'image/png' }), name)); return f; };
  const E = encodeURIComponent;
  try {
    let s, j;
    const a = await reg('rina'), b = await reg('budi'), c = await reg('citra');
    // admin
    appdb.prepare("INSERT INTO users (email,username,display_name,password_hash,role) SELECT 'adm@x.id','admin','Admin',password_hash,'admin' FROM users WHERE username='rina'").run();
    const adm = J(); [s] = await call(adm, 'POST', '/api/auth/login', { identifier: 'admin', password: 'kereta2026' }); assert.equal(s, 200);

    // ---- posting
    [s] = await call(J(), 'POST', '/api/posts', form({ caption: 'x' })); assert.equal(s, 401);
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: 'Argo Lawu di #Gambir pagi ini #foto #KAI #foto', category: 'foto', station: 'GMR' }, [[await png(), 'a.png'], [await jpegExif(), 'b.jpg', 'image/jpeg']]));
    assert.equal(s, 201, JSON.stringify(j)); const p1 = j;
    assert.deepEqual(p1.tags, ['foto', 'gambir', 'kai'], 'hashtags unique, lowercase'); assert.equal(p1.images.length, 2); assert.equal(p1.station.code, 'GMR'); assert(p1.station.name);
    assert.equal(p1.author.username, 'rina'); assert(p1.images[0].url.startsWith('/uploads/') && p1.images[0].url.endsWith('.webp'));
    const files = fs.readdirSync(UP); assert.equal(files.length, 2, 'two files stored');
    const meta = await sharp(fs.readFileSync(path.join(UP, files.find((f) => '/uploads/' + f === p1.images[1].url)))).metadata();
    assert(!meta.exif, 'EXIF/GPS metadata stripped'); assert.equal(meta.format, 'webp');
    let r = await fetch(base + p1.images[0].url); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/webp'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert(/default-src 'self'/.test((await fetch(base + '/')).headers.get('content-security-policy')), 'CSP set');
    // validation
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: 'palsu' }, [[Buffer.from('<?php echo 1; ?> not an image'), 'evil.jpg', 'image/jpeg']])); assert.equal(s, 400); assert(/bukan gambar/.test(j.error));
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: 'svg' }, [[Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'x.svg', 'image/svg+xml']])); assert.equal(s, 400, 'SVG rejected');
    assert.equal(fs.readdirSync(UP).length, 2, 'rejected uploads leave no files');
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: 'banyak' }, Array(5).fill([await png(), 'x.png']))); assert.equal(s, 400, 'max 4 images');
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: '' })); assert.equal(s, 400);
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: 'x'.repeat(1001) })); assert.equal(s, 400);
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: 'a', station: 'NOPE99' })); assert.equal(s, 400);
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: 'a', category: 'zzz' })); assert.equal(s, 400);
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: Array.from({ length: 11 }, (_, i) => '#tag' + i).join(' ') })); assert.equal(s, 400, 'max 10 hashtags');
    [s, j] = await call(b, 'POST', '/api/posts', form({ caption: 'Tanya: jam berapa KA Gajayana? #tanya', category: 'tanya' })); assert.equal(s, 201); const p2 = j; assert.equal(p2.images.length, 0, 'text-only post ok');
    const big = Buffer.alloc(9 * 1024 * 1024, 1); [s] = await call(b, 'POST', '/api/posts', form({ caption: 'big' }, [[big, 'big.png']])); assert.equal(s, 413, 'oversize');

    // ---- feed
    [s, j] = await call(J(), 'GET', '/api/posts'); assert.equal(j.total, 2); assert.equal(j.items[0].id, p2.id, 'newest first'); assert.equal(j.items[0].liked, false);
    [s, j] = await call(J(), 'GET', '/api/posts?tag=gambir'); assert.equal(j.total, 1);
    [s, j] = await call(J(), 'GET', '/api/posts?q=%23kai'); assert.equal(j.total, 1);
    [s, j] = await call(J(), 'GET', '/api/posts?q=Gajayana'); assert.equal(j.total, 1);
    [s, j] = await call(J(), 'GET', '/api/posts?q=%25'); assert.equal(j.total, 0, 'wildcards escaped');
    [s, j] = await call(J(), 'GET', '/api/posts?category=tanya'); assert.equal(j.total, 1);
    [s, j] = await call(J(), 'GET', '/api/posts?station=gmr'); assert.equal(j.total, 1);
    [s, j] = await call(J(), 'GET', '/api/posts?user=budi'); assert.equal(j.total, 1);
    [s] = await call(J(), 'GET', '/api/posts?feed=following'); assert.equal(s, 401);
    [s, j] = await call(J(), 'GET', '/api/posts/tags/trending'); assert(j.some((t) => t.tag === 'foto'));

    // ---- like / save / notifications
    [s, j] = await call(b, 'PUT', `/api/posts/${p1.id}/like`); assert.equal(s, 200); assert.equal(j.likes, 1);
    [s, j] = await call(b, 'PUT', `/api/posts/${p1.id}/like`); assert.equal(j.likes, 1, 'like idempotent');
    [s, j] = await call(a, 'PUT', `/api/posts/${p1.id}/like`); assert.equal(j.likes, 2);
    [s, j] = await call(a, 'GET', '/api/notifications/count'); assert.equal(j.unread, 1, 'self-like does not notify, other like does');
    [s, j] = await call(b, 'PUT', `/api/posts/${p1.id}/save`); [s, j] = await call(b, 'GET', '/api/posts?feed=saved'); assert.equal(j.total, 1); assert.equal(j.items[0].saved, true); assert.equal(j.items[0].liked, true);
    [s, j] = await call(c, 'PUT', `/api/posts/${p1.id}/like`); [s, j] = await call(J(), 'GET', '/api/posts?feed=popular'); assert.equal(j.items[0].id, p1.id, 'popular = most engaged');
    [s, j] = await call(c, 'DELETE', `/api/posts/${p1.id}/like`); assert.equal(j.likes, 2);
    // follow + following feed
    [s] = await call(c, 'PUT', '/api/users/citra/follow'); assert.equal(s, 400, 'cannot follow self');
    [s, j] = await call(c, 'PUT', '/api/users/rina/follow'); assert.equal(j.followers, 1); [s, j] = await call(c, 'GET', '/api/posts?feed=following'); assert.equal(j.total, 1); assert.equal(j.items[0].author.username, 'rina');
    [s, j] = await call(a, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'follow' && n.actor.username === 'citra'));
    [s, j] = await call(a, 'GET', '/api/notifications'); const ids = j.items.map((n) => n.id); [s, j] = await call(a, 'POST', '/api/notifications/read', { ids: [ids[0]] }); assert.equal(j.unread, ids.length - 1);
    [s, j] = await call(b, 'POST', '/api/notifications/read', { ids }); [s, j] = await call(a, 'GET', '/api/notifications/count'); assert.equal(j.unread, ids.length - 1, "cannot mark other user's notifications");
    [s, j] = await call(a, 'POST', '/api/notifications/read', { all: true }); assert.equal(j.unread, 0);

    // ---- friendships (two-way, pending/accepted/rejected)
    [s, j] = await call(c, 'GET', '/api/users/budi'); assert.equal(j.friend_status, 'none'); assert.equal(j.friends, 0);
    [s] = await call(c, 'POST', '/api/friends/requests', { username: 'citra' }); assert.equal(s, 400, 'cannot friend self');
    [s, j] = await call(c, 'POST', '/api/friends/requests', { username: 'budi' }); assert.equal(s, 200); assert.equal(j.friend_status, 'outgoing');
    [s] = await call(c, 'POST', '/api/friends/requests', { username: 'budi' }); assert.equal(s, 409, 'duplicate request');
    [s, j] = await call(b, 'GET', '/api/friends/requests?type=incoming'); assert.equal(j.total, 1); assert.equal(j.items[0].username, 'citra');
    [s, j] = await call(c, 'GET', '/api/friends/requests?type=outgoing'); assert.equal(j.total, 1);
    [s, j] = await call(c, 'GET', '/api/users/budi'); assert.equal(j.friend_status, 'outgoing');
    [s, j] = await call(b, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'friend_request' && n.actor.username === 'citra'));
    // only the addressee can accept
    [s] = await call(c, 'POST', '/api/friends/requests/budi/accept'); assert.equal(s, 403);
    [s, j] = await call(b, 'POST', '/api/friends/requests/citra/accept'); assert.equal(s, 200); assert.equal(j.friend_status, 'friends'); assert.equal(j.friends, 1);
    [s, j] = await call(c, 'GET', '/api/users/budi'); assert.equal(j.friend_status, 'friends'); assert.equal(j.friends, 1);
    [s, j] = await call(c, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'friend_accept' && n.actor.username === 'budi'));
    [s, j] = await call(b, 'GET', '/api/users/budi/friends'); assert.equal(j.total, 1); assert.equal(j.items[0].username, 'citra');
    [s, j] = await call(J(), 'GET', '/api/users/citra/friends'); assert.equal(j.items[0].friend_status, 'none', 'anonymous viewer has no relation');
    [s] = await call(c, 'DELETE', '/api/friends/budi'); assert.equal(s, 200, 'unfriend either side');
    [s, j] = await call(b, 'GET', '/api/users/budi/friends'); assert.equal(j.total, 0);
    // rejected requests can be sent again later; cancel works from the sender
    [s, j] = await call(c, 'POST', '/api/friends/requests', { username: 'budi' }); assert.equal(j.friend_status, 'outgoing');
    [s, j] = await call(b, 'POST', '/api/friends/requests/citra/reject'); assert.equal(s, 200); assert.equal(j.friend_status, 'none');
    [s, j] = await call(c, 'GET', '/api/users/budi'); assert.equal(j.friend_status, 'none');
    [s, j] = await call(c, 'POST', '/api/friends/requests', { username: 'budi' }); assert.equal(j.friend_status, 'outgoing', 're-request after rejection');
    [s] = await call(c, 'DELETE', '/api/friends/requests/budi'); assert.equal(s, 200, 'cancel outgoing');
    [s, j] = await call(c, 'GET', '/api/users/budi'); assert.equal(j.friend_status, 'none');
    // a reverse request while pending is an implicit accept
    [s, j] = await call(c, 'POST', '/api/friends/requests', { username: 'budi' }); assert.equal(j.friend_status, 'outgoing');
    [s, j] = await call(b, 'POST', '/api/friends/requests', { username: 'citra' }); assert.equal(s, 200); assert.equal(j.friend_status, 'friends');
    [s, j] = await call(c, 'GET', '/api/users/budi'); assert.equal(j.friend_status, 'friends');
    [s] = await call(c, 'DELETE', '/api/friends/budi');

    // ---- user search & follow lists
    [s, j] = await call(J(), 'GET', '/api/users/search?q=ri'); assert(j.items.some((u) => u.username === 'rina')); assert(!('email' in j.items[0]));
    [s, j] = await call(J(), 'GET', '/api/users/search?q=%40bud'); assert.equal(j.items[0].username, 'budi', '@ prefix and case-insensitive');
    [s, j] = await call(J(), 'GET', '/api/users/search?q=b'); assert.equal(j.total, 0, 'min length');
    [s, j] = await call(J(), 'GET', '/api/users/search?q=%25'); assert.equal(j.total, 0, 'wildcards escaped');
    [s, j] = await call(J(), 'GET', '/api/users/suggestions'); assert(j.items.length >= 1); assert(j.items.every((u) => !u.is_me)); assert(!('email' in j.items[0]));
    [s, j] = await call(c, 'GET', '/api/users/suggestions'); assert(j.items.every((u) => u.username !== 'citra'), 'self excluded from suggestions');
    [s, j] = await call(J(), 'GET', '/api/users/rina/followers'); assert.equal(j.total, 1); assert.equal(j.items[0].username, 'citra');
    [s, j] = await call(J(), 'GET', '/api/users/citra/following'); assert.equal(j.items[0].username, 'rina');
    [s, j] = await call(c, 'GET', '/api/users/citra/following'); assert.equal(j.items[0].is_following, true, 'viewer relation exposed');
    // Both friend-list routes must exist and agree: the profile alias and the canonical users path.
    const [, alias] = await call(J(), 'GET', '/api/friends/citra');
    const [, canon] = await call(J(), 'GET', '/api/users/citra/friends');
    assert.equal(alias.total, canon.total, '/api/friends/:username mirrors /api/users/:username/friends');
    assert.equal((await call(J(), 'GET', '/api/friends/citra'))[0], 200, '/api/friends/:username alias works');
    assert.equal((await call(J(), 'GET', '/api/users/citra/friends'))[0], 200);
    [s, j] = await call(J(), 'GET', '/api/users/citra/followers'); assert.equal(s, 200); assert.equal(j.total, 0, 'empty list is a 200, not a 404');
    [s, j] = await call(J(), 'GET', '/api/users/citra/friends?page=2&limit=1'); assert.equal(s, 200); assert.equal(j.items.length, 0); assert.equal(j.page, 2);
    [s] = await call(J(), 'GET', '/api/users/ghost/friends'); assert.equal(s, 404, 'unknown user still 404s');
    [s] = await call(J(), 'GET', '/api/friends/requests'); assert.equal(s, 401, 'request inbox requires a session');

    // ---- comments
    [s, j] = await call(b, 'POST', `/api/posts/${p1.id}/comments`, { body: 'Mantap fotonya!' }); assert.equal(s, 201); const c1 = j;
    [s, j] = await call(a, 'POST', `/api/posts/${p1.id}/comments`, { body: 'Terima kasih', parent_id: c1.id }); assert.equal(s, 201); const r1 = j; assert.equal(r1.parent_id, c1.id);
    [s, j] = await call(c, 'POST', `/api/posts/${p1.id}/comments`, { body: 'balas ke balasan', parent_id: r1.id }); assert.equal(j.parent_id, c1.id, 'threads flatten to 2 levels'); const r2 = j;
    [s] = await call(c, 'POST', `/api/posts/${p1.id}/comments`, { body: '' }); assert.equal(s, 400);
    [s] = await call(c, 'POST', `/api/posts/${p1.id}/comments`, { body: 'z'.repeat(501) }); assert.equal(s, 400);
    [s] = await call(c, 'POST', `/api/posts/${p2.id}/comments`, { body: 'x', parent_id: c1.id }); assert.equal(s, 404, 'parent must belong to same post');
    [s, j] = await call(J(), 'GET', `/api/posts/${p1.id}/comments`); assert.equal(j.total, 3); assert.equal(j.items.length, 1); assert.equal(j.items[0].replies.length, 2);
    [s, j] = await call(a, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'comment'), 'post owner notified of comment');
    [s, j] = await call(b, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'reply'), 'comment author notified of reply');
    [s] = await call(c, 'PATCH', `/api/comments/${c1.id}`, { body: 'hack' }); assert.equal(s, 403, 'cannot edit others');
    [s, j] = await call(b, 'PATCH', `/api/comments/${c1.id}`, { body: 'Mantap sekali' }); assert.equal(s, 200);
    [s] = await call(c, 'DELETE', `/api/comments/${c1.id}`); assert.equal(s, 403, 'stranger cannot delete');
    [s] = await call(b, 'DELETE', `/api/comments/${c1.id}`); assert.equal(s, 200);
    [s, j] = await call(J(), 'GET', `/api/posts/${p1.id}/comments`); assert.equal(j.items[0].removed, true, 'removed parent kept as placeholder'); assert.equal(j.items[0].body, null); assert.equal(j.items[0].replies.length, 2);
    [s] = await call(a, 'DELETE', `/api/comments/${r2.id}`); assert.equal(s, 200, 'post owner may delete comments on own post');
    // ---- edit / delete post
    [s] = await call(b, 'PATCH', `/api/posts/${p1.id}`, { caption: 'curi' }); assert.equal(s, 403);
    [s] = await call(b, 'DELETE', `/api/posts/${p1.id}`); assert.equal(s, 403);
    [s, j] = await call(a, 'PATCH', `/api/posts/${p1.id}`, { caption: 'Edit #baru', category: 'info' }); assert.equal(s, 200); assert.deepEqual(j.tags, ['baru']); assert.equal(j.edited, true); assert.equal(j.images.length, 2, 'images kept');
    // The edit must be visible from every list the UI renders (feed + profile).
    [s, j] = await call(J(), 'GET', '/api/posts?user=rina'); assert.equal(j.items[0].caption, 'Edit #baru'); assert.equal(j.items[0].category, 'info');
    [s] = await call(a, 'PATCH', `/api/posts/${p1.id}`, { station: 'ZZZ' }); assert.equal(s, 400, 'unknown station rejected');
    [s] = await call(a, 'PATCH', '/api/posts/999999', { caption: 'x' }); assert.equal(s, 404);
    [s, j] = await call(b, 'GET', `/api/posts/${p1.id}`); assert.equal(s, 200); assert.equal(j.mine, false, 'edit does not hand ownership to the viewer');

    // ---- profile (public vs private)
    [s, j] = await call(a, 'PATCH', '/api/profile', { bio: 'Railfans Jakarta', gender: 'perempuan', birthplace: 'Bandung', birthdate: '1998-05-17', display_name: 'Rina K' }); assert.equal(s, 200); assert.equal(j.birthdate, '1998-05-17');
    [s, j] = await call(J(), 'GET', '/api/users/rina'); assert.equal(s, 200); assert.equal(j.bio, 'Railfans Jakarta'); assert.equal(j.posts, 1); assert.equal(j.followers, 1);
    for (const k of ['email', 'birthdate', 'gender', 'birthplace']) assert(!(k in j), 'public profile hides ' + k);
    [s, j] = await call(b, 'GET', '/api/users/rina'); assert(!('email' in j)); [s, j] = await call(a, 'GET', '/api/profile'); assert.equal(j.email, 'rina@x.id');
    [s] = await call(a, 'PATCH', '/api/profile', { birthdate: '2999-01-01' }); assert.equal(s, 400); [s] = await call(a, 'PATCH', '/api/profile', { birthdate: '1998-02-31' }); assert.equal(s, 400);
    [s] = await call(a, 'PATCH', '/api/profile', { gender: 'x' }); assert.equal(s, 400); [s] = await call(a, 'PATCH', '/api/profile', { username: 'budi' }); assert.equal(s, 409); [s] = await call(a, 'PATCH', '/api/profile', { username: 'a b' }); assert.equal(s, 400);
    const fa = new FormData(); fa.append('file', new Blob([await png(900, 300)], { type: 'image/png' }), 'av.png'); [s, j] = await call(a, 'POST', '/api/profile/avatar', fa); assert.equal(s, 200); const av1 = j.avatar;
    const fa2 = new FormData(); fa2.append('file', new Blob([await png(100, 100, '#00ff00')], { type: 'image/png' }), 'av.png'); [s, j] = await call(a, 'POST', '/api/profile/avatar', fa2); assert(!fs.existsSync(path.join(UP, av1.split('/').pop())), 'old avatar file removed');
    assert.equal((await sharp(fs.readFileSync(path.join(UP, j.avatar.split('/').pop()))).metadata()).width, 100, 'avatar cover-resized (no enlargement)');
    const bad = new FormData(); bad.append('file', new Blob([Buffer.from('nope')]), 'x.png'); [s] = await call(a, 'POST', '/api/profile/banner', bad); assert.equal(s, 400);
    [s, j] = await call(J(), 'GET', '/api/users/active'); assert(j.length >= 1); assert(!('email' in j[0]));

    // ---- reports
    [s, j] = await call(c, 'POST', '/api/reports', { type: 'post', id: p2.id, category: 'spam', detail: 'iklan' }); assert.equal(s, 201); assert.equal(typeof j.id, 'number', 'report id returned'); const firstReportId = j.id;
    [s, j] = await call(c, 'POST', '/api/reports', { type: 'post', id: p2.id, category: 'spam' }); assert.equal(s, 409, 'duplicate open report');
    // The moderation team is alerted immediately, without opening the dashboard.
    [s, j] = await call(adm, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'report_new' && n.post_id === p2.id && n.message.includes('#' + firstReportId)), 'admin notified of new report');
    [s, j] = await call(c, 'GET', '/api/notifications'); assert(!j.items.some((n) => n.type === 'report_new'), 'non-admin reporter not notified');
    [s] = await call(b, 'POST', '/api/reports', { type: 'post', id: p2.id, category: 'spam' }); assert.equal(s, 400, 'cannot report own');
    [s] = await call(c, 'POST', '/api/reports', { type: 'post', id: p2.id, category: 'bogus' }); assert.equal(s, 400);
    [s] = await call(c, 'POST', '/api/reports', { type: 'user', id: 1, category: 'spam' }); assert.equal(s, 400);
    [s] = await call(c, 'POST', '/api/reports', { type: 'post', id: 9999, category: 'spam' }); assert.equal(s, 404);
    [s, j] = await call(a, 'POST', '/api/reports', { type: 'post', id: p2.id, category: 'hoaks' }); assert.equal(s, 201);
    [s, j] = await call(a, 'POST', '/api/reports', { type: 'comment', id: r1.id, category: 'lainnya' }); assert.equal(s, 400, 'own comment'); 
    [s, j] = await call(c, 'GET', '/api/reports/mine'); assert.equal(j.items.length, 1); assert.equal(j.items[0].status, 'menunggu');

    // ---- admin access control
    for (const u of ['/api/admin/dashboard', '/api/admin/users', '/api/admin/reports', '/api/admin/posts', '/api/admin/audit']) { [s] = await call(a, 'GET', u); assert.equal(s, 403, u + ' forbids user'); [s] = await call(J(), 'GET', u); assert.equal(s, 401); }
    [s, j] = await call(adm, 'GET', '/api/admin/dashboard'); assert.equal(s, 200); assert.equal(j.data.trips, 3165); assert.equal(j.users.total, 4); assert.equal(j.reports.menunggu, 2); assert.equal(j.series.posts.length, 14);
    [s, j] = await call(adm, 'GET', '/api/admin/reports?status=menunggu'); assert.equal(j.total, 2); const rep = j.items.find((x) => x.reporter === 'citra'); assert.equal(rep.target.author, 'budi'); assert.equal(rep.same_target, 2);
    [s] = await call(adm, 'POST', `/api/admin/reports/${rep.id}`, { status: 'diproses' }); assert.equal(s, 200);
    [s] = await call(adm, 'POST', `/api/admin/reports/${rep.id}`, { status: 'ditolak', action: 'remove_content' }); assert.equal(s, 400, 'no action on rejected');
    [s] = await call(adm, 'POST', `/api/admin/reports/${rep.id}`, { status: 'selesai', action: 'remove_content', note: 'Spam' }); assert.equal(s, 200);
    [s, j] = await call(J(), 'GET', `/api/posts/${p2.id}`); assert.equal(s, 404, 'removed post hidden');
    [s, j] = await call(J(), 'GET', '/api/posts'); assert.equal(j.total, 1);
    [s, j] = await call(b, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'moderation' && /Spam/.test(n.message)), 'author told why');
    [s, j] = await call(c, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'report_update'), 'reporter told');
    [s, j] = await call(a, 'GET', '/api/reports/mine'); assert.equal(j.items[0].status, 'selesai', 'other open reports on same target auto-closed');
    [s, j] = await call(c, 'GET', '/api/reports/mine'); assert.equal(j.items[0].status, 'selesai'); assert.equal(j.items[0].target_exists, false);
    [s, j] = await call(adm, 'GET', '/api/admin/posts?status=removed'); assert.equal(j.total, 1); assert.equal(j.items[0].removed_reason, 'Spam');
    [s] = await call(adm, 'POST', `/api/admin/posts/${p2.id}/restore`); [s] = await call(J(), 'GET', `/api/posts/${p2.id}`); assert.equal(s, 200, 'restored');
    // comment moderation
    [s, j] = await call(c, 'POST', `/api/posts/${p1.id}/comments`, { body: 'komentar buruk' }); const bc = j;
    [s] = await call(b, 'POST', '/api/reports', { type: 'comment', id: bc.id, category: 'pelecehan' }); assert.equal(s, 201);
    [s] = await call(adm, 'POST', `/api/admin/comments/${bc.id}/remove`, { reason: 'kasar' }); assert.equal(s, 200);
    [s, j] = await call(J(), 'GET', `/api/posts/${p1.id}/comments`); assert(!j.items.some((x) => x.id === bc.id), 'removed leaf comment hidden');
    // warn, disable, enable
    [s] = await call(adm, 'POST', `/api/admin/users/${(await idOf('citra'))}/warn`, { message: 'Jaga etika' }); assert.equal(s, 200);
    [s, j] = await call(c, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'warning' && n.message === 'Jaga etika'));
    const cid = await idOf('citra');
    [s] = await call(adm, 'PATCH', `/api/admin/users/${cid}`, { status: 'disabled', reason: 'spam berulang' }); assert.equal(s, 200);
    [s, j] = await call(c, 'GET', '/api/auth/me'); assert.equal(j.user, null, 'disabled user session dead');
    [s] = await call(J(), 'POST', '/api/auth/login', { identifier: 'citra', password: 'kereta2026' }); assert.equal(s, 403);
    [s] = await call(J(), 'GET', '/api/users/citra'); assert.equal(s, 404, 'disabled profile hidden');
    [s] = await call(adm, 'PATCH', `/api/admin/users/${cid}`, { status: 'active' }); assert.equal(s, 200); [s] = await call(c, 'POST', '/api/auth/login', { identifier: 'citra', password: 'kereta2026' }); assert.equal(s, 200);
    // role & self-protection
    const admId = await idOf('admin');
    [s] = await call(adm, 'PATCH', `/api/admin/users/${admId}`, { role: 'user' }); assert.equal(s, 400, 'cannot demote self'); [s] = await call(adm, 'PATCH', `/api/admin/users/${admId}`, { status: 'disabled' }); assert.equal(s, 400);
    [s] = await call(adm, 'DELETE', `/api/admin/users/${admId}`, { confirm: 'admin' }); assert.equal(s, 400);
    [s] = await call(adm, 'PATCH', `/api/admin/users/${await idOf('budi')}`, { role: 'superuser' }); assert.equal(s, 400);
    [s] = await call(adm, 'PATCH', `/api/admin/users/${await idOf('budi')}`, { role: 'admin' }); assert.equal(s, 200); [s] = await call(b, 'GET', '/api/admin/dashboard'); assert.equal(s, 200, 'promoted user gets access');
    [s] = await call(adm, 'PATCH', `/api/admin/users/${await idOf('budi')}`, { role: 'user' });
    [s, j] = await call(adm, 'GET', '/api/admin/users?q=rin'); assert.equal(j.total, 1); assert(!('password_hash' in j.items[0]));
    [s, j] = await call(adm, 'GET', `/api/admin/users/${cid}`); assert(j.warnings.length >= 1 && j.audit.length >= 2);
    // announcement
    [s, j] = await call(adm, 'POST', '/api/admin/announce', { message: 'Jadwal GAPEKA 2026 berlaku 1 Desember' }); assert.equal(s, 200); assert(j.recipients >= 4);
    [s, j] = await call(a, 'GET', '/api/notifications'); assert(j.items.some((n) => n.type === 'announcement'));
    // delete account removes files + data
    const before = fs.readdirSync(UP).length;
    [s] = await call(adm, 'DELETE', `/api/admin/users/${await idOf('rina')}`, { confirm: 'wrong' }); assert.equal(s, 400);
    [s] = await call(adm, 'DELETE', `/api/admin/users/${await idOf('rina')}`, { confirm: 'rina' }); assert.equal(s, 200);
    assert(fs.readdirSync(UP).length <= before - 3, 'post images and avatar files removed'); [s] = await call(J(), 'GET', `/api/posts/${p1.id}`); assert.equal(s, 404);
    // audit trail
    [s, j] = await call(adm, 'GET', '/api/admin/audit'); const acts = new Set(j.items.map((x) => x.action)); for (const k of ['post_removed', 'user_disabled', 'user_enabled', 'role_changed', 'user_warned', 'announcement', 'user_deleted']) assert(acts.has(k), 'audit has ' + k);
    // user deleting own post removes files
    reset(); const p3 = (await call(b, 'POST', '/api/posts', form({ caption: 'hapus' }, [[await png(), 'z.png']])))[1]; const n3 = fs.readdirSync(UP).length;
    [s] = await call(b, 'DELETE', `/api/posts/${p3.id}`); assert.equal(s, 200); assert.equal(fs.readdirSync(UP).length, n3 - 1, 'own delete removes file');
    // rate limit on posting
    reset(); let last; for (let i = 0; i < 12; i++) [last] = await call(b, 'POST', '/api/posts', form({ caption: 'spam ' + i })); assert.equal(last, 429, 'post rate limit');
    // CSRF on multipart
    reset(); [s] = await call(b, 'POST', '/api/posts', form({ caption: 'x' }), { 'x-requested-with': '' }); assert.equal(s, 403);
    console.log('COMMUNITY OK');
  } catch (e) { console.error('COMMUNITY FAIL', e); process.exitCode = 1; } finally { srv.close(); }
  async function idOf(u) { return appdb.prepare('SELECT id FROM users WHERE username=?').get(u).id; }
});

