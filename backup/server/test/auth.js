const assert = require('assert');
const { createApp } = require('../src/app');
const { openApp } = require('../src/appdb');
const { open } = require('../src/db');
const mailer = require('../src/mailer');
const appdb = openApp(':memory:');
const app = createApp(open(true), appdb);
const srv = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port;
  const jar = (init = {}) => ({ c: init.c || '' });
  const call = async (j, method, url, body, hdr = {}) => {
    const r = await fetch(base + url, { method, redirect: 'manual', headers: { 'content-type': 'application/json', 'x-requested-with': 'gapeka', ...(j.c ? { cookie: j.c } : {}), ...hdr }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) { const m = /^sid=([^;]*)/.exec(sc); j.c = m && m[1] ? 'sid=' + m[1] : ''; j.raw = sc; }
    let json = null; try { json = await r.json(); } catch {} return [r.status, json];
  };
  const reset = () => Object.values(app.locals.limits).forEach((l) => l.reset());
  try {
    const a = jar(); let s, j;
    [s, j] = await call(a, 'GET', '/api/favorites'); assert.equal(s, 401);
    [s, j] = await call(a, 'POST', '/api/auth/register', { email: 'bad', username: 'ab', password: 'x' }); assert.equal(s, 400);
    [s, j] = await call(a, 'POST', '/api/auth/register', { email: 'a@x.id', username: 'rina_01', display_name: 'Rina', password: 'abcdefg' }); assert.equal(s, 400, 'weak password');
    [s, j] = await call(a, 'POST', '/api/auth/register', { email: 'a@x.id', username: 'rina_01', display_name: '<b>Rina</b>', password: 'kereta2026' }); assert.equal(s, 201);
    assert(/HttpOnly/i.test(a.raw) && /SameSite=Lax/i.test(a.raw), 'cookie flags');
    assert.equal(j.user.display_name, '<b>Rina</b>');   // stored raw; frontend renders via textContent
    const row = appdb.prepare('SELECT password_hash FROM users WHERE username=?').get('rina_01'); assert(row.password_hash.startsWith('scrypt$') && !row.password_hash.includes('kereta2026'));
    [s, j] = await call(jar(), 'POST', '/api/auth/register', { email: 'A@X.ID', username: 'other', password: 'kereta2026' }); assert.equal(s, 409, 'email unique, case-insens');
    [s, j] = await call(a, 'GET', '/api/auth/me'); assert.equal(j.user.username, 'rina_01');
    // CSRF
    [s] = await call(a, 'POST', '/api/auth/logout', null, { 'x-requested-with': '' }); assert.equal(s, 403, 'missing CSRF header');
    [s] = await call(a, 'POST', '/api/auth/logout', null, { origin: 'http://evil.example' }); assert.equal(s, 403, 'foreign origin');
    // favorites
    [s] = await call(a, 'PUT', '/api/favorites/train/' + encodeURIComponent('JAWA:14')); assert.equal(s, 200);
    [s] = await call(a, 'PUT', '/api/favorites/train/' + encodeURIComponent('JAWA:14')); assert.equal(s, 200, 'idempotent');
    [s] = await call(a, 'PUT', '/api/favorites/station/JNG'); assert.equal(s, 200);
    [s] = await call(a, 'PUT', '/api/favorites/train/NOPE'); assert.equal(s, 404);
    [s] = await call(a, 'PUT', '/api/favorites/foo/x'); assert.equal(s, 400);
    [s, j] = await call(a, 'GET', '/api/favorites'); assert.equal(j.trains.length, 1); assert.equal(j.trains[0].name, 'ARGO LAWU'); assert.equal(j.stations[0].code, 'JNG');
    [s, j] = await call(a, 'GET', '/api/favorites/ids'); assert.deepEqual(j.train, ['JAWA:14']);
    // favorites are per-user
    const b = jar(); await call(b, 'POST', '/api/auth/register', { email: 'b@x.id', username: 'budi', password: 'kereta2026' });
    [s, j] = await call(b, 'GET', '/api/favorites'); assert.equal(j.trains.length, 0, 'isolated per user');
    [s] = await call(b, 'DELETE', '/api/favorites/train/' + encodeURIComponent('JAWA:14')); assert.equal(s, 200);
    [s, j] = await call(a, 'GET', '/api/favorites'); assert.equal(j.trains.length, 1, 'other user cannot delete my favourite');
    [s] = await call(a, 'DELETE', '/api/favorites/train/' + encodeURIComponent('JAWA:14')); [s, j] = await call(a, 'GET', '/api/favorites'); assert.equal(j.trains.length, 0);
    // login / logout
    [s] = await call(a, 'POST', '/api/auth/logout'); [s, j] = await call(a, 'GET', '/api/auth/me'); assert.equal(j.user, null);
    [s, j] = await call(a, 'POST', '/api/auth/login', { identifier: 'rina_01', password: 'salah12345' }); assert.equal(s, 401);
    [s, j] = await call(a, 'POST', '/api/auth/login', { identifier: 'nobody', password: 'salah12345' }); assert.equal(s, 401); assert.equal(j.error, 'Email/username atau kata sandi salah.');
    [s, j] = await call(a, 'POST', '/api/auth/login', { identifier: 'RINA_01', password: 'kereta2026' }); assert.equal(s, 200, 'username case-insensitive');
    // rate limit per identifier
    reset(); let last; for (let i = 0; i < 10; i++) [last] = await call(jar(), 'POST', '/api/auth/login', { identifier: 'victim', password: 'x' + i }); assert.equal(last, 429, 'login rate limited');
    reset();
    // change password
    [s] = await call(a, 'POST', '/api/auth/password', { current_password: 'wrong', new_password: 'baru12345' }); assert.equal(s, 403);
    const a2 = jar(); await call(a2, 'POST', '/api/auth/login', { identifier: 'rina_01', password: 'kereta2026' });
    [s] = await call(a, 'POST', '/api/auth/password', { current_password: 'kereta2026', new_password: 'baru12345' }); assert.equal(s, 200);
    [s, j] = await call(a2, 'GET', '/api/auth/me'); assert.equal(j.user, null, 'other sessions revoked');
    [s, j] = await call(a, 'GET', '/api/auth/me'); assert(j.user, 'current session kept');
    // forgot / reset
    let captured; mailer.onSend = (u, t) => { captured = t; };
    [s, j] = await call(jar(), 'POST', '/api/auth/forgot', { email: 'nobody@x.id' }); const m1 = j.message; assert.equal(s, 200); assert(!captured, 'no mail for unknown');
    [s, j] = await call(jar(), 'POST', '/api/auth/forgot', { email: 'a@x.id' }); assert.equal(j.message, m1, 'same response (no enumeration)'); assert(captured);
    [s] = await call(jar(), 'POST', '/api/auth/reset', { token: 'bogus', password: 'baru12345' }); assert.equal(s, 400);
    [s] = await call(jar(), 'POST', '/api/auth/reset', { token: captured, password: 'terbaru123' }); assert.equal(s, 200);
    [s] = await call(jar(), 'POST', '/api/auth/reset', { token: captured, password: 'terbaru456' }); assert.equal(s, 400, 'token single-use');
    [s, j] = await call(a, 'GET', '/api/auth/me'); assert.equal(j.user, null, 'reset revokes sessions');
    [s] = await call(a, 'POST', '/api/auth/login', { identifier: 'rina_01', password: 'terbaru123' }); assert.equal(s, 200);
    // ---- session info, expiry and logout-all
    [s, j] = await call(a, 'GET', '/api/auth/session'); assert.equal(s, 200); assert(j.expires_at > Date.now()); assert.equal(j.ttl_ms, 7 * 864e5, 'default 7 day ttl'); assert('user_agent' in j);
    // an expired session is rejected with a code and the cookie is cleared on the spot
    const expire = () => {
      const row = appdb.prepare('SELECT token_hash FROM sessions ORDER BY rowid DESC LIMIT 1').get();
      appdb.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').run(Date.now() - 1000, row.token_hash);
      return row.token_hash;
    };
    let tok = expire();
    [s, j] = await call(a, 'GET', '/api/favorites'); assert.equal(s, 401); assert.equal(j.code, 'session_expired'); assert(/Sesi Anda telah berakhir/.test(j.error));
    assert.equal(a.c, '', 'expired cookie cleared'); assert(/Expires=Thu, 01 Jan 1970/.test(a.raw));
    assert.equal(appdb.prepare('SELECT COUNT(*) c FROM sessions WHERE token_hash=?').get(tok).c, 1, 'expired row kept briefly for the message');
    // /auth/me carries the same signal (the SPA calls it on boot)
    [s] = await call(a, 'POST', '/api/auth/login', { identifier: 'rina_01', password: 'terbaru123' }); assert.equal(s, 200);
    tok = expire();
    [s, j] = await call(a, 'GET', '/api/auth/me'); assert.equal(s, 401); assert.equal(j.code, 'session_expired'); assert.equal(a.c, '');
    // fresh login, then logout-all revokes every session
    [s] = await call(a, 'POST', '/api/auth/login', { identifier: 'rina_01', password: 'terbaru123' }); assert.equal(s, 200);
    const other = jar(); [s] = await call(other, 'POST', '/api/auth/login', { identifier: 'rina_01', password: 'terbaru123' }); assert.equal(s, 200);
    [s, j] = await call(a, 'GET', '/api/auth/session'); assert.equal(j.other_sessions, 1);
    [s] = await call(a, 'POST', '/api/auth/logout-all'); assert.equal(s, 200);
    [s, j] = await call(other, 'GET', '/api/auth/me'); assert.equal(j.user, null, 'logout-all cleared other device');
    [s, j] = await call(a, 'GET', '/api/auth/me'); assert.equal(j.user, null, 'logout-all cleared self');
    [s] = await call(a, 'POST', '/api/auth/login', { identifier: 'rina_01', password: 'terbaru123' }); assert.equal(s, 200);
    // disabled account
    appdb.prepare("UPDATE users SET status='disabled' WHERE username='rina_01'").run();
    [s, j] = await call(a, 'GET', '/api/auth/me'); assert.equal(j.user, null, 'disabled user loses session');
    [s] = await call(jar(), 'POST', '/api/auth/login', { identifier: 'rina_01', password: 'terbaru123' }); assert.equal(s, 403);
    // robustness
    let r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'gapeka' }, body: '{bad' }); assert.equal(r.status, 400);
    [s] = await call(jar(), 'POST', '/api/auth/login'); assert.equal(s, 400, 'empty body ok');
    assert.equal(appdb.prepare("SELECT COUNT(*) c FROM audit_log WHERE action='login_failed'").get().c >= 3, true);
    console.log('AUTH OK');
  } catch (e) { console.error('AUTH FAIL', e); process.exitCode = 1; } finally { srv.close(); }
});
