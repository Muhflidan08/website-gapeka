const assert = require('assert');
const os = require('os');
const path = require('path');
// Keep the test image out of the real uploads folder.
process.env.GAPEKA_UPLOADS = process.env.GAPEKA_UPLOADS || path.join(os.tmpdir(), 'gapeka-test-uploads-' + process.pid);
const { createApp } = require('../src/app');
const { openApp } = require('../src/appdb');
const { open } = require('../src/db');
const { processImage, url } = require('../src/uploads');
const sharp = require('sharp');

// The bug this guards: GET /api/auth/me and POST /api/auth/login used to return the bare filename
// ("abc.webp") instead of "/uploads/abc.webp", so the composer and navbar requested /abc.webp and the
// avatar silently disappeared for every logged-in user. Community lists already used url(), which
// is why the photo showed there but not in the composer.
async function main() {
  const appdb = openApp(':memory:');
  const app = createApp(open(true), appdb);
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const call = async (jar, method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'gapeka', ...(jar.c ? { cookie: jar.c } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) { const m = /^sid=([^;]*)/.exec(sc); jar.c = m && m[1] ? 'sid=' + m[1] : ''; }
    let json = null; try { json = await r.json(); } catch {}
    return [r.status, json];
  };
  const avatarFile = 'feedfacefeedfacefeedfacefeedface.webp';
  try {
    const jar = { c: '' };
    let s, j;
    [s, j] = await call(jar, 'POST', '/api/auth/register', { email: 'ava@x.id', username: 'ava_01', display_name: 'Ava', password: 'kereta2026' });
    assert.equal(s, 201);

    // Give the account a real avatar through the upload helper, exactly as the route stores it.
    const img = await processImage(await sharp({ create: { width: 64, height: 64, channels: 3, background: '#0066cc' } }).png().toBuffer(), { width: 512, height: 512 });
    appdb.prepare('UPDATE users SET avatar=? WHERE username=?').run(img.file, 'ava_01');
    assert.ok(img.file && !img.file.includes('/'), 'the database stores a bare filename');

    // Login answers with the resolved URL, not the bare filename.
    const fresh = { c: '' };
    const loginPassword = process.env.AV_PW || 'kereta2026';
    [s, j] = await call(fresh, 'POST', '/api/auth/login', { identifier: 'ava_01', password: loginPassword });
    assert.equal(s, 200, 'login status ' + s + ' body ' + JSON.stringify(j));
    assert.equal(j.user.avatar, '/uploads/' + img.file, 'login resolves the avatar URL');

    // /me (the boot call that fills the composer) must agree.
    [s, j] = await call(jar, 'GET', '/api/auth/me');
    assert.equal(s, 200);
    assert.equal(j.user.avatar, '/uploads/' + img.file, '/me resolves the avatar URL');
    assert.equal(j.user.avatar, url(img.file));

    // The URL actually serves the image.
    const res = await fetch(base + j.user.avatar);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /image\/webp/);
    // ...while the bare filename (the old buggy request) does not.
    assert.equal((await fetch(base + '/' + img.file)).status, 404, 'bare filename is not a route');

    // A user without an avatar still gets null, not "null" or "/uploads/null".
    [s, j] = await call({ c: '' }, 'POST', '/api/auth/register', { email: 'nol@x.id', username: 'nol_01', display_name: 'Nol', password: 'kereta2026' });
    assert.equal(s, 201);
    assert.equal(j.user.avatar == null || j.user.avatar === '', true, 'no avatar is null/empty');
    [s, j] = await call(jar, 'GET', '/api/auth/me');
    assert.ok(String(j.user.avatar).startsWith('/uploads/'));

    console.log('AVATAR OK');
  } finally {
    appdb.prepare('DELETE FROM users').run();
    srv.close();
    // Remove the temp upload folder once the server has closed its handle.
    try { require('fs').rmSync(process.env.GAPEKA_UPLOADS, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
