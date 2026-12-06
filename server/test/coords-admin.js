// Admin coordinate endpoints. Source files here are SYNTHETIC fixtures (fake coordinates built from real station codes).
const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-ca-')); process.env.GAPEKA_UPLOADS = path.join(TMP, 'up');
const Database = require('better-sqlite3'); const { DB_PATH, open } = require('../src/db');
(async () => {
  const file = path.join(TMP, 'g.db'); const s0 = new Database(DB_PATH, { readonly: true }); await s0.backup(file); s0.close();
  const { createApp } = require('../src/app'), { openApp } = require('../src/appdb'), C = require('../src/coords');
  const db = open(false, file), appdb = openApp(':memory:'), app = createApp(db, appdb);
  const srv = app.listen(0, async () => {
    const base = 'http://127.0.0.1:' + srv.address().port, J = () => ({ c: '' });
    const call = async (j, method, url, body) => { const isForm = body instanceof FormData; const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'gapeka', ...(isForm ? {} : { 'content-type': 'application/json' }), ...(j.c ? { cookie: j.c } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) { const m = /^sid=([^;]*)/.exec(sc); j.c = m && m[1] ? 'sid=' + m[1] : ''; } const ct = r.headers.get('content-type') || ''; return [r.status, ct.includes('json') ? await r.json() : null, r, ct.includes('json') ? null : await r.text()]; };
    const mk = async (n, role) => { const j = J(); await call(j, 'POST', '/api/auth/register', { email: n + '@x.id', username: n, password: 'kereta2026' }); if (role) appdb.prepare('UPDATE users SET role=? WHERE username=?').run(role, n); return j; };
    const B = '/api/admin/data/coords', up = (files, fields = {}) => { const f = new FormData(); Object.entries(fields).forEach(([k, v]) => f.append(k, v)); files.forEach(([k, buf, name]) => f.append(k, new Blob([buf]), name)); return f; };
    try {
      let s, j, t; const adm = await mk('adm', 'admin'), adm2 = await mk('adm2', 'admin'), usr = await mk('biasa');
      for (const u of ['/summary', '/', '/report.csv?run=1']) { [s] = await call(usr, 'GET', B + u); assert.equal(s, 403, u); [s] = await call(J(), 'GET', B + u); assert.equal(s, 401); }
      [s, j] = await call(adm, 'GET', B + '/summary'); assert.equal(s, 200); assert.equal(j.with_coords, 0); assert.equal(j.in_schedules, 550);
      // ---- synthetic sources: primary covers 40 real stations; BIG agrees for 10, disagrees for 3
      const real = C.loadStations(db).filter((x) => x.in_schedules && x.island === 'Jawa').slice(0, 40);
      const fx = real.map((x, i) => ({ objectid: i + 1, kodkod: x.code, namobj: x.name, lat: -7.2 + (i % 8) * 0.05, lon: 110 + Math.floor(i / 8) * 0.05 })); fx[3].lat = null; fx[3].lon = null; fx[5].namobj = 'Nama Yang Sama Sekali Beda'; fx.push({ objectid: 999, kodkod: 'ZZNEW', namobj: 'Hanya di sumber', lat: -7, lon: 110 });
      const big = { spatialReference: { wkid: 4326 }, features: real.slice(0, 13).map((x, i) => ({ attributes: { OBJECTID: i, KODKOD: x.code, NAMOBJ: x.name }, geometry: { x: 110 + Math.floor(i / 8) * 0.05 + (i < 10 ? 0.0004 : 0.05), y: -7.2 + (i % 8) * 0.05 } })) };
      const prim = Buffer.from(JSON.stringify(fx)), cmp = Buffer.from(JSON.stringify(big));
      [s] = await call(usr, 'POST', B + '/preview', up([['primary', prim, 'h.json']])); assert.equal(s, 403);
      [s] = await call(adm, 'POST', B + '/preview', up([], {})); assert.equal(s, 400, 'primary required');
      [s] = await call(adm, 'POST', B + '/preview', up([['primary', Buffer.from('{"x":1}'), 'bad.json']])); assert.equal(s, 400, 'unrecognised format');
      [s, j] = await call(adm, 'POST', B + '/preview', up([['primary', prim, 'hubnet.json'], ['compare', cmp, 'big.json']], { primary_label: 'HUBNET UJI', compare_label: 'BIG UJI' })); assert.equal(s, 200, JSON.stringify(j).slice(0, 300));
      const sm = j.summary; assert.deepEqual(sm.sources.map((x) => [x.label, x.role]), [['HUBNET UJI', 'primary'], ['BIG UJI', 'compare']]); assert.equal(sm.source_only, 1); assert.equal(sm.in_schedules.invalid, 1, 'empty coordinate in source -> invalid');
      assert(sm.all.review >= 1, 'name conflict and source disagreement need review'); assert(sm.all.auto_verified >= 8, 'sources agree'); assert(sm.all.not_found > 100, 'other stations not in source'); assert.equal(db.prepare('SELECT COUNT(*) c FROM stations WHERE lat IS NOT NULL').get().c, 0, 'dry run changes nothing');
      assert.equal(sm.stations_total, 693); const tot = Object.values(sm.all).reduce((a, b) => a + b, 0); assert.equal(tot, 693, 'every station accounted for');
      const tok = j.token; [s, , t, j] = await call(adm, 'GET', B + '/report.csv?kind=review&token=' + tok); assert.equal(s, 200); assert(/code,name,in_schedules,status,catatan,kandidat/.test(j.replace(/^\ufeff/, '')) && /code_name_conflict|selisih_sumber/.test(j));
      [s] = await call(adm2, 'GET', B + '/report.csv?kind=review&token=' + tok); assert.equal(s, 404, 'preview belongs to its admin'); [s] = await call(adm2, 'POST', B + '/commit', { token: tok }); assert.equal(s, 400);
      const snap = () => db.prepare("SELECT COUNT(*) c, SUM(seq*7+LENGTH(station_id)) h FROM stops").get(); const sch0 = snap(), nst = db.prepare('SELECT COUNT(*) c FROM stations').get().c;
      [s, j] = await call(adm, 'POST', B + '/commit', { token: tok }); assert.equal(s, 200, JSON.stringify(j)); assert(j.applied > 0 && j.backup && fs.existsSync(path.join(TMP, 'backups', j.backup)), 'backup before apply'); const run = j.run_id;
      assert.equal(db.prepare('SELECT COUNT(*) c FROM stations').get().c, nst, 'no stations created'); assert.deepEqual(snap(), sch0, 'GAPEKA schedules untouched'); assert.equal(db.prepare("SELECT COUNT(*) c FROM stations WHERE lat IS NOT NULL").get().c, j.applied);
      assert.equal(db.prepare("SELECT COUNT(*) c FROM stations WHERE coord_source IS NOT NULL AND coord_source!='HUBNET UJI'").get().c, 0, 'provenance = primary source label');
      [s, , t, j] = await call(adm, 'GET', B + '/report.csv?kind=not_found&run=' + run); assert.equal(s, 200); assert(j.split('\n').length > 100); [s, , t, j] = await call(adm, 'GET', B + '/report.csv?kind=all&run=' + run); assert(/auto_verified/.test(j)); [s] = await call(adm, 'GET', B + '/report.csv?kind=zzz&run=' + run); assert.equal(s, 400);
      // ---- review queue
      [s, j] = await call(adm, 'GET', B + '/?status=review'); assert(j.total >= 1 && j.items.every((x) => x.coord_status === 'review')); const rv = j.items[0]; assert(rv.candidates.length >= 1 && rv.lat === null, 'doubtful station has candidates but no coordinate');
      [s, j] = await call(adm, 'GET', B + '/?status=invalid'); const inv = j.items[0]; assert(inv && inv.flags.includes('koordinat_kosong'));
      [s, j] = await call(adm, 'GET', B + '/?status=auto_verified'); assert(j.total >= 8); const av = j.items.map((x) => x.code);
      [s] = await call(adm, 'POST', B + '/' + rv.code + '/accept', { lat: 48, lon: 2 }); assert.equal(s, 400, 'outside Indonesia rejected'); [s] = await call(adm, 'POST', B + '/' + rv.code + '/accept', { lat: 'abc', lon: 1 }); assert.equal(s, 400); [s] = await call(adm, 'POST', B + '/' + rv.code + '/accept', { lat: 106.8, lon: -6.2 }); assert.equal(s, 400, 'swapped rejected');
      [s, j] = await call(adm, 'POST', B + '/' + rv.code + '/accept', { lat: -2.5, lon: 104 }); assert.equal(s, 409, 'wrong island needs explicit force'); [s] = await call(adm, 'POST', B + '/' + rv.code + '/accept', { lat: -2.5, lon: 104, force: true, note: 'sudah dicek peta' }); assert.equal(s, 200);
      assert.deepEqual(db.prepare('SELECT lat,lon,coord_status,coord_note FROM stations WHERE code=?').get(rv.code), { lat: -2.5, lon: 104, coord_status: 'manual', coord_note: 'sudah dicek peta' });
      const cand = (await call(adm, 'GET', B + '/?status=review')); const rv2 = cand[1].items.find((x) => x.candidates.some((c) => Number.isFinite(c.lat)));
      if (rv2) { const c = rv2.candidates.find((x) => Number.isFinite(x.lat)); [s] = await call(adm, 'POST', B + '/' + rv2.code + '/accept', { candidate_id: c.id }); assert.equal(s, 200); const row = db.prepare('SELECT lat,coord_status,coord_source FROM stations WHERE code=?').get(rv2.code); assert.equal(row.lat, c.lat); assert.equal(row.coord_status, 'confirmed'); assert(/ditinjau admin/.test(row.coord_source)); [s] = await call(adm, 'POST', B + '/' + rv.code + '/accept', { candidate_id: c.id }); assert.equal(s, 404, 'candidate of another station refused'); }
      [s] = await call(adm, 'POST', B + '/' + av[0] + '/confirm', {}); assert.equal(s, 200); assert.equal(db.prepare('SELECT coord_status FROM stations WHERE code=?').get(av[0]).coord_status, 'confirmed'); [s] = await call(adm, 'POST', B + '/' + av[0] + '/confirm', {}); assert.equal(s, 400, 'already confirmed');
      [s] = await call(adm, 'POST', B + '/' + inv.code + '/confirm', {}); assert.equal(s, 400, 'no coordinate to confirm');
      [s, j] = await call(adm, 'POST', B + '/confirm-bulk', { codes: av.slice(1, 5).concat(['NOPE', inv.code]) }); assert.equal(j.confirmed, 4, 'bulk confirm only touches stations that have an automatic coordinate');
      [s] = await call(adm, 'POST', B + '/' + inv.code + '/reject', { note: 'tidak ada di sumber resmi' }); assert.equal(s, 200); assert.deepEqual(db.prepare('SELECT lat,coord_status FROM stations WHERE code=?').get(inv.code), { lat: null, coord_status: 'rejected' });
      [s] = await call(adm, 'POST', B + '/ZZZZ/reject', {}); assert.equal(s, 404);
      // ---- human decisions survive a second automatic run
      const keep = db.prepare("SELECT code,lat,lon,coord_status FROM stations WHERE coord_status IN ('confirmed','manual','rejected') ORDER BY code").all();
      [s, j] = await call(adm, 'POST', B + '/preview', up([['primary', prim, 'hubnet.json'], ['compare', cmp, 'big.json']], { primary_label: 'HUBNET UJI v2' })); [s, j] = await call(adm, 'POST', B + '/commit', { token: j.token }); assert.equal(s, 200);
      assert.deepEqual(db.prepare("SELECT code,lat,lon,coord_status FROM stations WHERE coord_status IN ('confirmed','manual','rejected') ORDER BY code").all(), keep, 'confirmed/manual/rejected untouched by re-run'); assert.deepEqual(snap(), sch0);
      // ---- summary + history + public API exposure
      [s, j] = await call(adm, 'GET', B + '/summary'); assert(j.with_coords > 0 && j.reviewed_in_schedules >= 5 && j.runs.length === 2 && j.runs[0].sources[0].label === 'HUBNET UJI v2');
      const one = db.prepare("SELECT code FROM stations WHERE coord_status='confirmed' LIMIT 1").get().code; [s, j] = await call(J(), 'GET', '/api/stations/' + one); assert.equal(s, 200); assert(Number.isFinite(j.station.lat) && j.station.coord_status === 'confirmed', 'coordinates + status visible on public station API');
      [s, j] = await call(adm, 'GET', '/api/admin/data/changes?source=koordinat'); assert(j.total >= 6, 'every coordinate change is in the change history'); [s, j] = await call(adm, 'GET', '/api/admin/audit?action=coord'); assert(j.items.some((x) => x.action === 'coords_applied') && j.items.some((x) => x.action === 'coord_confirmed'));
      console.log('COORDS-ADMIN OK');
    } catch (e) { console.error('COORDS-ADMIN FAIL', e); process.exitCode = 1; } finally { srv.close(); }
  });
})();
