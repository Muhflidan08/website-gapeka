// Fallback behaviour for the API: real 405 for a known path with the wrong verb, a helpful 404
// otherwise, the /api index + health probe, and the SPA fallback for non-API deep links.
const assert = require('assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

process.env.GAPEKA_UPLOADS = process.env.GAPEKA_UPLOADS || fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-routes-'));
const { createApp } = require('../src/app');

const app = createApp();
const srv = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port;
  const req = async (method, url) => {
    const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'gapeka' } });
    const raw = await r.text();
    let json = null; try { json = JSON.parse(raw); } catch { /* html */ }
    return { status: r.status, type: (r.headers.get('content-type') || '').split(';')[0], allow: r.headers.get('allow'), raw, json };
  };
  try {
    // 1. Known path, wrong verb -> 405 with an Allow header (Express has no built-in 405).
    const wrong = [
      ['GET', '/api/auth/logout', ['POST']],
      ['POST', '/api/auth/me', ['GET', 'PATCH']],
      ['GET', '/api/posts/1/like', ['PUT', 'DELETE']],
      ['GET', '/api/users/someone/follow', ['PUT', 'DELETE']],
      ['GET', '/api/profile/avatar', ['POST', 'DELETE']],
      ['DELETE', '/api/stats', ['GET']],
      ['PATCH', '/api/friends/requests', ['GET', 'POST']],
      ['POST', '/api/users/search', ['GET']],
    ];
    for (const [method, url, allows] of wrong) {
      const r = await req(method, url);
      assert.equal(r.status, 405, method + ' ' + url + ' should be 405');
      assert.equal(r.type, 'application/json');
      assert(/tidak didukung/.test(r.json.error), 'message names the unsupported method');
      assert.equal(r.allow.replace(/ /g, ''), r.json.allow.join(','), 'Allow header mirrors the body');
      for (const m of allows) assert(r.json.allow.includes(m), url + ' Allow should include ' + m);
      assert(r.allow.includes('OPTIONS'), 'Allow header lists OPTIONS');
    }
    // HEAD is implied by GET, so it must not be reported as a wrong verb.
    assert.equal((await req('HEAD', '/api/stats')).status, 200, 'HEAD mirrors GET');
    // Verbs are case-insensitive in Express, same as paths.
    assert.equal((await req('POST', '/api/Users/Search')).status, 405, 'path casing is ignored');
    assert.equal((await req('POST', '/api/users/search/')).status, 405, 'trailing slash is ignored');

    // Auth is checked before routing inside guarded routers (requireAuth/requireRole at router
    // level), so an anonymous caller sees 401 rather than 405 for a wrong verb there.
    assert.equal((await req('POST', '/api/admin/dashboard')).status, 401, 'router-level auth runs first');
    assert.equal((await req('GET', '/api/reports')).status, 401, 'requireAuth hides the route');
    assert.equal((await req('POST', '/api/notifications')).status, 401, 'requireAuth hides the route');

    // 2. Unknown path -> 404 with the historic message.
    let r = await req('GET', '/api/userz/search?q=ab');
    assert.equal(r.status, 404);
    assert.equal(r.json.error, 'Endpoint tidak ditemukan');
    assert.deepEqual(r.json.hints.map((x) => x.path), ['/api/users/search'], 'near miss is suggested outside production');

    r = await req('GET', '/api/nope');
    assert.equal(r.status, 404);
    assert(!r.json.hints, 'nothing to suggest for a completely different path');

    // 3. Production keeps the 404 terse (no method/path/hints).
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    r = await req('GET', '/api/userz/search?q=ab');
    assert.equal(r.status, 404);
    assert.deepEqual(Object.keys(r.json), ['error'], 'production 404 carries no debug fields');
    process.env.NODE_ENV = prev;

    // 4. Health probe and /api index.
    r = await req('GET', '/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(typeof r.json.version, 'string');

    r = await req('GET', '/api');
    assert.equal(r.status, 200);
    assert(r.json.endpoints > 80, 'index lists the mounted endpoints');
    const all = r.json.groups.flatMap((g) => g.routes);
    assert(all.every((x) => x.path.startsWith('/api')), 'index only lists API paths');
    assert(all.some((x) => x.path === '/api/users/search' && x.methods.includes('GET')));
    assert(all.some((x) => x.path === '/api/posts' && x.methods.includes('POST') && x.methods.includes('GET')), 'one row per path with merged verbs');
    assert(!all.some((x) => x.path.includes('\\') || x.path.startsWith('/^')), 'regexp routes are not listed');

    // 5. SPA fallback: deep links render the app, missing assets stay 404.
    r = await req('GET', '/komunitas');
    assert.equal(r.status, 200);
    assert.equal(r.type, 'text/html');
    assert(/<html lang="id">/.test(r.raw), 'SPA shell is served');

    for (const deep of ['/u/someone', '/akun', '/a/b/c']) {
      const d = await req('GET', deep);
      assert.equal(d.status, 200, deep + ' serves the SPA');
      assert.equal(d.type, 'text/html');
    }
    assert.equal((await req('GET', '/js/nope.js')).status, 404, 'missing asset is still a 404');
    assert.equal((await req('GET', '/css/nope.css')).status, 404, 'missing stylesheet is still a 404');
    assert.equal((await req('GET', '/favicon.ico')).status, 204, 'favicon probe is answered quietly');
    r = await req('GET', '/css/style.css');
    assert.equal(r.status, 200);
    assert.equal(r.type, 'text/css', 'static assets are untouched by the fallback');

    // 6. PWA assets: the manifest is real JSON, the worker is served as JS, icons resolve.
    r = await req('GET', '/manifest.webmanifest');
    assert.equal(r.status, 200);
    assert.equal(r.type, 'application/manifest+json', 'manifest ships its own content type');
    const manifest = JSON.parse(r.raw);
    assert.equal(manifest.short_name, 'GAPEKA 2026');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.scope, '/');
    assert(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any'), 'a 512px icon exists');
    assert(manifest.icons.some((i) => i.purpose === 'maskable'), 'a maskable icon exists');
    assert(manifest.shortcuts.some((s) => s.url === '/#/jadwal'), 'jadwal shortcut exists');
    for (const icon of manifest.icons) {
      const g = await req('GET', '/' + icon.src);
      assert.equal(g.status, 200, icon.src + ' resolves');
      assert(g.type === icon.type || g.type.startsWith(icon.type.split('/')[0]), icon.src + ' has the declared type');
    }

    r = await req('GET', '/sw.js');
    assert.equal(r.status, 200);
    assert.equal(r.type, 'text/javascript');
    assert(/CACHE_VERSION/.test(r.raw) && /addEventListener\('fetch'/.test(r.raw), 'service worker is the real script, not the SPA shell');

    r = await req('GET', '/js/pwa.js');
    assert.equal(r.status, 200);
    assert.equal(r.type, 'text/javascript');
    assert(/registerServiceWorker/.test(r.raw), 'registration module is served');

    // The shell fallback must not swallow PWA paths (they exist as real files).
    assert.equal((await req('GET', '/manifest.json')).status, 404, 'only the indexed manifest name exists');
    assert.equal((await req('GET', '/sw2.js')).status, 404, 'a missing worker is a real 404');

    console.log('ROUTES OK');
  } catch (e) {
    console.error('FAIL', e);
    process.exitCode = 1;
  } finally {
    srv.close();
  }
});
