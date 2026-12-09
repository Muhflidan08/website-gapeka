// Admin > Versi GAPEKA: list / create / edit / activate / clone / delete, plus version-aware
// data screens (train list, export and import scoped to one version).
const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-ver-'));
process.env.GAPEKA_UPLOADS = path.join(TMP, 'up');
const Database = require('better-sqlite3');
const { DB_PATH, open } = require('../src/db');
(async () => {
  const dbFile = path.join(TMP, 'gapeka.db');
  const src = new Database(DB_PATH, { readonly: true }); await src.backup(dbFile); src.close();
  const { createApp } = require('../src/app'), { openApp } = require('../src/appdb');
  const db = open(false, dbFile), appdb = openApp(':memory:'), app = createApp(db, appdb);
  const srv = app.listen(0, async () => {
    const base = 'http://127.0.0.1:' + srv.address().port;
    const J = () => ({ c: '' });
    const call = async (j, method, url, body, hdr = {}) => {
      const isForm = body instanceof FormData;
      const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'gapeka', ...(isForm ? {} : { 'content-type': 'application/json' }), ...(j.c ? { cookie: j.c } : {}), ...hdr }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
      const sc = r.headers.get('set-cookie'); if (sc) { const m = /^sid=([^;]*)/.exec(sc); j.c = m && m[1] ? 'sid=' + m[1] : ''; }
      const ct = r.headers.get('content-type') || ''; return [r.status, ct.includes('json') ? await r.json() : null, r];
    };
    const mkAdmin = async (name) => { const j = J(); await call(j, 'POST', '/api/auth/register', { email: name + '@x.id', username: name, password: 'kereta2026' }); appdb.prepare("UPDATE users SET role='admin' WHERE username=?").run(name); return j; };
    const V = '/api/admin/versions', D = '/api/admin/data';
    const file = (content, name) => (fields) => { const f = new FormData(); Object.entries(fields).forEach(([k, v]) => f.append(k, v)); f.append('file', new Blob([content]), name); return f; };
    try {
      let s, j;
      const user = J(); await call(user, 'POST', '/api/auth/register', { email: 'u@x.id', username: 'biasa', password: 'kereta2026' });
      const adm = await mkAdmin('adm1'), adm2 = await mkAdmin('adm2');
      // admin-only + CSRF
      for (const u of [V]) { [s] = await call(user, 'GET', u); assert.equal(s, 403, u + ' admin only'); [s] = await call(J(), 'GET', u); assert.equal(s, 401); }
      [s] = await call(adm, 'POST', V, { id: 'x' }, { 'x-requested-with': '' }); assert.equal(s, 403, 'CSRF header required');

      // ---- list starts with the seeded active 2026 version
      [s, j] = await call(adm, 'GET', V); assert.equal(s, 200);
      assert.equal(j.active, '2026'); assert(j.items.some((v) => v.id === '2026' && v.status === 'active'));
      const n2026 = db.prepare("SELECT COUNT(*) c FROM trains WHERE version_id='2026'").get().c;
      assert.equal(j.items.find((v) => v.id === '2026').trains, n2026);

      // ---- create: validation
      [s] = await call(adm, 'POST', V, { id: 'bad id', name: 'X' }); assert.equal(s, 400);
      [s] = await call(adm, 'POST', V, { id: '2027', name: '' }); assert.equal(s, 400);
      [s] = await call(adm, 'POST', V, { id: '2027', name: 'GAPEKA 2027', status: 'paused' }); assert.equal(s, 400);
      [s] = await call(adm, 'POST', V, { id: '2027', name: 'GAPEKA 2027', effective_from: '2027-05-01', effective_to: '2027-04-01' }); assert.equal(s, 400, 'date order');
      [s] = await call(adm, 'POST', V, { id: '2027', name: 'GAPEKA 2027', effective_from: '05-01-2027' }); assert.equal(s, 400, 'date format');
      // create draft
      [s, j] = await call(adm, 'POST', V, { id: '2027', name: 'GAPEKA 2027', status: 'draft', effective_from: '2027-05-01', effective_to: '2027-12-31', source: 'KP-DJKA 2027' }); assert.equal(s, 201, JSON.stringify(j));
      assert.equal(j.version.id, '2027'); assert.equal(j.version.status, 'draft'); assert.equal(db.prepare("SELECT COUNT(*) c FROM trains WHERE version_id='2027'").get().c, 0);
      [s] = await call(adm, 'POST', V, { id: '2027', name: 'Dup' }); assert.equal(s, 409);

      // ---- options + data screens are version-aware
      [s, j] = await call(adm, 'GET', D + '/options'); assert.equal(j.version, '2026'); assert(j.versions.some((v) => v.id === '2027'));
      [s, j] = await call(adm, 'GET', D + '/options?version=2027'); assert.equal(j.version, '2027');
      [s, j] = await call(adm, 'GET', D + '/trains?version=2027'); assert.equal(j.total, 0, 'draft version has no trains'); assert.equal(j.version, '2027');
      [s, j] = await call(adm, 'GET', D + '/trains'); assert.equal(j.total, n2026); assert.equal(j.version, '2026');
      [s, j] = await call(adm, 'GET', D + '/export?entity=trains&format=json&version=2027'); assert.equal(s, 200); assert.equal(j.length, 0, 'export honours version');
      [s, j] = await call(adm, 'GET', D + '/export?entity=trains&format=json&version=2026'); assert.equal(j.length, n2026);

      // ---- clone 2026 -> 2027 copies trains/stops/areas
      [s, j] = await call(adm, 'POST', V + '/2026/clone', { to: '2027' }); assert.equal(s, 200, JSON.stringify(j)); assert.equal(j.trains, n2026);
      assert.equal(db.prepare("SELECT COUNT(*) c FROM trains WHERE version_id='2027'").get().c, n2026);
      assert(db.prepare("SELECT COUNT(*) c FROM stops WHERE version_id='2027'").get().c > 0);
      assert.equal(db.prepare("SELECT COUNT(*) c FROM trains WHERE version_id='2027' AND legacy_train_id IS NOT NULL").get().c, n2026, 'clone keeps legacy ids');
      [s, j] = await call(adm, 'GET', D + '/trains?version=2027'); assert.equal(j.total, n2026);
      // cloning into a non-empty version is refused
      [s, j] = await call(adm, 'POST', V + '/2026/clone', { to: '2027' }); assert.equal(s, 400); assert(/masih memiliki/.test(j.error));
      [s] = await call(adm, 'POST', V + '/2026/clone', { to: 'nope' }); assert.equal(s, 404);
      [s] = await call(adm, 'POST', V + '/2026/clone', { to: '2026' }); assert.equal(s, 400);
      [s] = await call(adm, 'POST', V + '/nope/clone', { to: '2027' }); assert.equal(s, 404);

      // ---- edit effective dates + notes
      [s, j] = await call(adm, 'PATCH', V + '/2027', { effective_from: '2027-06-01', notes: 'uji' }); assert.equal(s, 200); assert.equal(j.version.effective_from, '2027-06-01'); assert.equal(j.version.notes, 'uji');
      [s] = await call(adm, 'PATCH', V + '/2027', { effective_to: '2027-03-01' }); assert.equal(s, 400, 'from > to');
      [s] = await call(adm, 'PATCH', V + '/nope', { name: 'x' }); assert.equal(s, 404);

      // ---- single active version: activating 2027 archives 2026
      [s, j] = await call(adm, 'POST', V + '/2027/activate', {}); assert.equal(s, 200); assert.equal(j.active, '2027');
      assert.equal(db.prepare("SELECT status FROM gapeka_versions WHERE id='2026'").get().status, 'archived');
      assert.equal(db.prepare("SELECT status FROM gapeka_versions WHERE id='2027'").get().status, 'active');
      [s, j] = await call(adm, 'GET', D + '/options'); assert.equal(j.version, '2027', 'default now resolves to the active version');
      [s] = await call(adm, 'POST', V + '/nope/activate', {}); assert.equal(s, 404);

      // ---- delete rules: active cannot be deleted, non-empty cannot be deleted
      [s, j] = await call(adm, 'DELETE', V + '/2027'); assert.equal(s, 409, 'active protected');
      [s, j] = await call(adm, 'DELETE', V + '/2026'); assert.equal(s, 409); assert(/masih memiliki/.test(j.error));
      // ---- create an empty version and delete it
      [s] = await call(adm, 'POST', V, { id: '2028', name: 'Kosong', status: 'draft' }); assert.equal(s, 201);
      [s] = await call(adm, 'DELETE', V + '/2028'); assert.equal(s, 200); assert.equal(db.prepare("SELECT 1 FROM gapeka_versions WHERE id='2028'").get(), undefined);

      // ---- version-scoped create: a train in a draft version does not appear in the active one
      [s] = await call(adm, 'POST', V, { id: '2029', name: 'Draf 2029', status: 'draft' }); assert.equal(s, 201);
      const meta = { no: 'X9', name: 'KA DRAF', relasi: 'GMR - BD', region_doc: 'JAWA', category: 'lokal' };
      [s, j] = await call(adm, 'POST', D + '/trains', { ...meta, version: '2029' }); assert.equal(s, 201, JSON.stringify(j)); assert.equal(j.version, '2029');
      [s, j] = await call(adm, 'GET', D + '/trains?version=2029'); assert.equal(j.total, 1);
      [s, j] = await call(adm, 'GET', D + '/trains?version=2027'); assert(j.items.every((t) => t.id !== 'JAWA:X9'), 'not visible in the active version');
      // the same train id used across versions collides (global primary key)
      [s, j] = await call(adm, 'POST', D + '/trains', { ...meta, version: '2027' }); assert.equal(s, 409, 'global id collision across versions');

      // ---- version-scoped import: importing stations still works, trains land in the chosen version
      [s, j] = await call(adm, 'POST', D + '/import/preview', file(['no,name,relasi,region_doc,category,class,facultative,operator,km', 'Z1,KA IMPOR VERSI,GMR - BD,JAWA,lokal,Ekonomi,ya,PT. KAI,100'].join('\n'), 't.csv')({ entity: 'trains', mode: 'upsert', version: '2029' }));
      assert.equal(s, 200, JSON.stringify(j || {})); assert.equal(j.version, '2029'); assert.equal(j.counts.create, 1);
      [s, j] = await call(adm, 'POST', D + '/import/commit', { token: j.token }); assert.equal(s, 200, JSON.stringify(j));
      assert.equal(db.prepare("SELECT version_id FROM trains WHERE id='JAWA:Z1'").get().version_id, '2029');

      // ---- audit trail for version actions
      [s, j] = await call(adm, 'GET', '/api/admin/audit?action=version'); assert(j.items.some((x) => x.action === 'version_created') && j.items.some((x) => x.action === 'version_activated'), 'version actions audited');

      console.log('ADMIN-VERSIONS OK');
    } catch (e) { console.error('ADMIN-VERSIONS FAIL', e); process.exitCode = 1; } finally { srv.close(); }
  });
})();
