const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path'), cp = require('child_process');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-data-'));
process.env.GAPEKA_UPLOADS = path.join(TMP, 'up');
const Database = require('better-sqlite3');
const { DB_PATH, open } = require('../src/db');
(async () => {
  const dbFile = path.join(TMP, 'gapeka.db');
  const src = new Database(DB_PATH, { readonly: true }); await src.backup(dbFile); src.close();    // never touch the real DB
  const { createApp } = require('../src/app'), { openApp } = require('../src/appdb');
  const db = open(false, dbFile), appdb = openApp(':memory:'), app = createApp(db, appdb);
  const srv = app.listen(0, async () => {
    const base = 'http://127.0.0.1:' + srv.address().port;
    const J = () => ({ c: '' });
    const call = async (j, method, url, body, hdr = {}) => {
      const isForm = body instanceof FormData;
      const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'gapeka', ...(isForm ? {} : { 'content-type': 'application/json' }), ...(j.c ? { cookie: j.c } : {}), ...hdr }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
      const sc = r.headers.get('set-cookie'); if (sc) { const m = /^sid=([^;]*)/.exec(sc); j.c = m && m[1] ? 'sid=' + m[1] : ''; }
      const ct = r.headers.get('content-type') || ''; let json = null, text = null; if (ct.includes('json')) json = await r.json(); else text = await r.text(); return [r.status, json, r, text];
    };
    const mkAdmin = async (name) => { const j = J(); await call(j, 'POST', '/api/auth/register', { email: name + '@x.id', username: name, password: 'kereta2026' }); appdb.prepare("UPDATE users SET role='admin' WHERE username=?").run(name); return j; };
    const D = '/api/admin/data';
    const file = (content, name, type = 'text/plain') => (fields) => { const f = new FormData(); Object.entries(fields).forEach(([k, v]) => f.append(k, v)); f.append('file', new Blob([content], { type }), name); return f; };
    const preview = (j, entity, mode, content, name) => call(j, 'POST', D + '/import/preview', file(content, name)({ entity, mode }));
    try {
      let s, j, t;
      const user = J(); await call(user, 'POST', '/api/auth/register', { email: 'u@x.id', username: 'biasa', password: 'kereta2026' });
      const adm = await mkAdmin('adm1'), adm2 = await mkAdmin('adm2');
      for (const u of ['/trains', '/stations', '/categories', '/export?entity=trains', '/imports', '/changes', '/options']) { [s] = await call(user, 'GET', D + u); assert.equal(s, 403, u + ' admin only'); [s] = await call(J(), 'GET', D + u); assert.equal(s, 401); }
      [s] = await call(adm, 'POST', D + '/categories', { id: 'x' }, { 'x-requested-with': '' }); assert.equal(s, 403, 'CSRF header required');

      // ---------- categories
      [s] = await call(adm, 'POST', D + '/categories', { id: 'Bad Id', name: 'x' }); assert.equal(s, 400);
      [s] = await call(adm, 'POST', D + '/categories', { id: 'uji_kat', name: 'Kategori Uji' }); assert.equal(s, 201);
      [s] = await call(adm, 'POST', D + '/categories', { id: 'uji_kat', name: 'Lagi' }); assert.equal(s, 409);
      [s] = await call(adm, 'PATCH', D + '/categories/uji_kat', { name: 'Kategori Uji 2' }); assert.equal(s, 200);
      [s, j] = await call(adm, 'DELETE', D + '/categories/jarak_jauh'); assert.equal(s, 409, 'in-use category protected'); assert(/dipakai/.test(j.error));
      [s] = await call(adm, 'DELETE', D + '/categories/uji_kat'); assert.equal(s, 200);

      // ---------- stations
      [s, j] = await call(adm, 'POST', D + '/stations', { code: 'tst1', name: 'Stasiun Uji', area: 'DAOP1', kab_kota: 'Jakarta Pusat', lat: -6.17, lon: 106.83 }); assert.equal(s, 201, JSON.stringify(j)); assert.equal(j.station.code, 'TST1'); assert.equal(j.station.island, 'Jawa', 'island derived from area');
      [s] = await call(adm, 'POST', D + '/stations', { code: 'TST1', name: 'Dup' }); assert.equal(s, 409);
      [s, j] = await call(adm, 'POST', D + '/stations', { code: 'TST2', name: 'X', lat: 51, lon: 106 }); assert.equal(s, 400); assert(/luar wilayah/.test(j.error));
      [s] = await call(adm, 'POST', D + '/stations', { code: 'TST2', name: 'X', lat: -6 }); assert.equal(s, 400, 'lat without lon');
      [s] = await call(adm, 'POST', D + '/stations', { code: '@@', name: 'X' }); assert.equal(s, 400);
      [s] = await call(adm, 'POST', D + '/stations', { code: 'TST2', name: 'X', area: 'DAOP99' }); assert.equal(s, 400);
      [s] = await call(adm, 'PATCH', D + '/stations/TST1', { name: 'Stasiun Uji Baru', code: 'HACK' }); assert.equal(s, 200);
      [s, j] = await call(J(), 'GET', '/api/stations/TST1'); assert.equal(s, 200); assert.equal(j.station.name, 'Stasiun Uji Baru'); assert.equal(j.station.code, 'TST1', 'code immutable');
      [s, j] = await call(adm, 'GET', D + '/stations?q=Stasiun%20Uji'); assert.equal(j.total, 1);

      // ---------- trains + schedule
      const stops = [{ station_code: 'GMR', kind: 'start', dep: '08:00' }, { station_code: 'tst1', kind: 'stop', arr: '08:30', dep: '08:32' }, { station_code: 'BD', kind: 'end', arr: '10:00' }];
      const meta = { no: 'T999', name: 'KA UJI COBA', relasi: 'GMR - BD', region_doc: 'jawa', category: 'jarak_jauh', class: 'Eksekutif', facultative: false, operator: 'PT. KAI', km: '150' };
      [s] = await call(adm, 'POST', D + '/trains', { ...meta, category: 'tidak_ada' }); assert.equal(s, 400);
      [s] = await call(adm, 'POST', D + '/trains', { ...meta, no: 'T 9!9' }); assert.equal(s, 400);
      [s, j] = await call(adm, 'POST', D + '/trains', { ...meta, stops }); assert.equal(s, 201, JSON.stringify(j)); assert.equal(j.id, 'JAWA:T999');
      [s] = await call(adm, 'POST', D + '/trains', { ...meta, stops }); assert.equal(s, 409, 'duplicate id');
      [s, j] = await call(J(), 'GET', '/api/trains/' + encodeURIComponent('JAWA:T999')); assert.equal(s, 200); assert.equal(j.dep, '08:00'); assert.equal(j.arr, '10:00'); assert.equal(j.stops.length, 3); assert.equal(j.stop_count, 3);
      assert(j.areas.some((a) => a.code === 'DAOP1'), 'areas derived from stations'); assert.equal(j.stops[1].code, 'TST1');
      [s, j] = await call(J(), 'GET', '/api/stations?q=Stasiun%20Uji'); assert.equal(j.total, 1, 'used station appears publicly');
      [s, j] = await call(J(), 'GET', '/api/stations/TST1'); assert(j.groups.some((g) => g.berhenti.some((x) => x.no === 'T999')), 'station detail lists new train');
      [s, j] = await call(J(), 'GET', '/api/trains?q=UJI%20COBA&area=DAOP1'); assert.equal(j.total, 1);
      const bads = [
        [[{ station_code: 'ZZZZ', kind: 'start', dep: '08:00' }, { station_code: 'BD', kind: 'end', arr: '09:00' }], /tidak ditemukan/],
        [[{ station_code: 'GMR', kind: 'stop', arr: '08:00', dep: '08:01' }, { station_code: 'BD', kind: 'end', arr: '09:00' }], /harus berjenis "start"/],
        [[{ station_code: 'GMR', kind: 'start', dep: '08:00' }, { station_code: 'CN', kind: 'stop', arr: '09:00' }, { station_code: 'BD', kind: 'end', arr: '10:00' }], /datang dan berangkat/],
        [[{ station_code: 'GMR', kind: 'start', dep: '25:00' }, { station_code: 'BD', kind: 'end', arr: '09:00' }], /HH:MM/],
        [[{ station_code: 'GMR', kind: 'start', dep: '08:00' }, { station_code: 'GMR', kind: 'end', arr: '09:00' }], /berurutan/],
        [[{ station_code: 'GMR', kind: 'start', dep: '08:00' }], /minimal/],
        [[{ station_code: 'GMR', kind: 'start', dep: '08:00' }, { station_code: 'BD', kind: 'bogus', arr: '09:00' }], /Jenis tidak valid/],
      ];
      for (const [b, rx] of bads) { [s, j] = await call(adm, 'PUT', D + '/trains/' + encodeURIComponent('JAWA:T999') + '/stops', { stops: b }); assert.equal(s, 400); assert(rx.test(j.errors.map((e) => e.message).join(' | ')), 'expected ' + rx + ' got ' + JSON.stringify(j.errors)); }
      [s, j] = await call(adm, 'GET', D + '/trains/' + encodeURIComponent('JAWA:T999')); assert.equal(j.stops.length, 3, 'failed edits leave schedule untouched');
      // midnight crossing + invented times never stored for unscheduled stops
      [s, j] = await call(adm, 'PUT', D + '/trains/' + encodeURIComponent('JAWA:T999') + '/stops', { stops: [{ station_code: 'GMR', kind: 'start', dep: '23:00' }, { station_code: 'CN', kind: 'stop_unscheduled', arr: '23:30', dep: '23:31' }, { station_code: 'TST1', kind: 'stop', arr: '23:50', dep: '00:05' }, { station_code: 'BD', kind: 'end', arr: '01:30' }] }); assert.equal(s, 200, JSON.stringify(j));
      [s, j] = await call(adm, 'GET', D + '/trains/' + encodeURIComponent('JAWA:T999')); assert.equal(j.stops[2].day_dep, 1); assert.equal(j.stops[3].day_arr, 1); assert.equal(j.stops[1].arr, null, 'no invented time for unscheduled stop'); assert.equal(j.dep, '23:00'); assert.equal(j.arr, '01:30');
      [s, j] = await call(adm, 'PUT', D + '/trains/' + encodeURIComponent('JAWA:T999') + '/stops', { stops: [{ station_code: 'GMR', kind: 'start', dep: '01:00' }, { station_code: 'BD', kind: 'end', arr: '23:30' }] }); assert.equal(s, 200); assert(j.warnings.length >= 1, 'implausible gap warns');
      [s] = await call(adm, 'PUT', D + '/trains/' + encodeURIComponent('JAWA:T999') + '/stops', { stops }); assert.equal(s, 200);
      [s] = await call(adm, 'PATCH', D + '/trains/' + encodeURIComponent('JAWA:T999'), { category: 'nope' }); assert.equal(s, 400);
      [s] = await call(adm, 'PATCH', D + '/trains/' + encodeURIComponent('JAWA:T999'), { name: 'KA UJI COBA 2', class: 'Bisnis', id: 'JAWA:HACK' }); assert.equal(s, 200);
      [s, j] = await call(adm, 'GET', D + '/trains/' + encodeURIComponent('JAWA:T999')); assert.equal(j.name, 'KA UJI COBA 2'); assert.equal(j.id, 'JAWA:T999');
      [s, j] = await call(adm, 'DELETE', D + '/stations/TST1', { confirm: 'TST1' }); assert.equal(s, 409, 'station in use cannot be deleted');
      // favourites cleaned on delete
      await call(user, 'PUT', '/api/favorites/train/' + encodeURIComponent('JAWA:T999')); assert.equal(appdb.prepare("SELECT COUNT(*) c FROM favorites WHERE ref='JAWA:T999'").get().c, 1);
      [s] = await call(adm, 'DELETE', D + '/trains/' + encodeURIComponent('JAWA:T999'), { confirm: 'wrong' }); assert.equal(s, 400);
      [s] = await call(adm, 'DELETE', D + '/trains/' + encodeURIComponent('JAWA:T999'), { confirm: 'T999' }); assert.equal(s, 200);
      assert.equal(appdb.prepare("SELECT COUNT(*) c FROM favorites WHERE ref='JAWA:T999'").get().c, 0, 'favourites removed with the train');
      [s] = await call(J(), 'GET', '/api/trains/' + encodeURIComponent('JAWA:T999')); assert.equal(s, 404);
      assert.equal(db.prepare("SELECT in_schedules FROM stations WHERE code='TST1'").get().in_schedules, 0, 'station flag recomputed');
      [s] = await call(adm, 'DELETE', D + '/stations/TST1', { confirm: 'TST1' }); assert.equal(s, 200);

      // ---------- export
      [s, j, t] = await call(adm, 'GET', D + '/export?entity=bundle&format=json'); assert.equal(s, 200); assert(/attachment; filename="gapeka-bundle-2026-\d{8}\.json"/.test(t.headers.get('content-disposition')));
      const bundle = j; assert.equal(bundle.trains.length, db.prepare('SELECT COUNT(*) c FROM trains').get().c); assert.equal(bundle.schedules.length, db.prepare('SELECT COUNT(*) c FROM stops').get().c); assert(bundle.categories.length >= 6);
      [s, , t, j] = await call(adm, 'GET', D + '/export?entity=schedules&format=csv'); assert.equal(s, 200); assert(j.replace(/^\ufeff/, '').startsWith('train_id,seq,station_code,arr,dep,kind,note')); assert(/(^|\n)[^\n]*,'= ka/.test(j) || /'=/.test(j), 'formula-like notes are neutralised');
      assert(!/(^|,)=\s?ka/.test(j.replace(/'=/g, '')), 'no raw formula cell remains');
      [s] = await call(adm, 'GET', D + '/export?entity=bundle&format=csv'); assert.equal(s, 400); [s] = await call(adm, 'GET', D + '/export?entity=users&format=json'); assert.equal(s, 400);
      [s, , t, j] = await call(adm, 'GET', D + '/template?entity=stations'); assert.equal(j.trim().replace('\ufeff', ''), 'code,name,area,island,kab_kota,provinsi,lat,lon');

      // ---------- import: roundtrip of the full export changes nothing
      const before = db.prepare('SELECT COUNT(*) c FROM change_log').get().c;
      [s, j] = await preview(adm, 'bundle', 'upsert', JSON.stringify(bundle), 'bundle.json'); assert.equal(s, 200, JSON.stringify(j).slice(0, 300));
      assert.equal(j.counts.error, 0, JSON.stringify(j.rows.filter((r) => r.action === 'error').slice(0, 3))); assert.equal(j.counts.create, 0); assert.equal(j.counts.update, 0, 'export -> import is lossless: ' + JSON.stringify(j.rows.filter((r) => r.action === 'update').slice(0, 3)));
      const tok0 = j.token; [s, j] = await call(adm, 'POST', D + '/import/commit', { token: tok0 }); assert.equal(s, 200); assert(/Tidak ada perubahan/.test(j.message)); assert.equal(db.prepare('SELECT COUNT(*) c FROM change_log').get().c, before, 'no-op import writes no change log');
      assert(!fs.existsSync(path.join(TMP, 'backups')) || fs.readdirSync(path.join(TMP, 'backups')).length === 0, 'no backup for no-op');

      // ---------- import stations CSV: create / update / unchanged / duplicate / invalid
      const gmr = db.prepare('SELECT * FROM stations WHERE code=?').get('GMR');
      const csvS = ['code,name,area,island,kab_kota,provinsi,lat,lon', 'IM1,Stasiun Impor Satu,DAOP2,,Bandung,Jawa Barat,-6.9,107.6', 'IM1,Duplikat Dalam Berkas,,,,,,', '@@,Kode Buruk,,,,,,', "IM2,'=Berbahaya,,,,,,", 'IM3,Koordinat Salah,,,,,99,99', `GMR,Gambir Edit,${gmr.area || ''},${gmr.island || ''},${gmr.kab_kota || ''},${gmr.provinsi || ''},${gmr.lat ?? ''},${gmr.lon ?? ''}`].join('\n');
      [s, j] = await preview(adm, 'stations', 'upsert', csvS, 'st.csv'); assert.equal(s, 200); assert.equal(j.format, 'csv');
      assert.deepEqual(j.counts, { create: 2, update: 1, unchanged: 0, skip_duplicate: 0, error: 3 }, JSON.stringify(j.counts));
      const errRows = j.rows.filter((r) => r.action === 'error'); assert(errRows.some((r) => /Duplikat dalam berkas/.test(r.errors[0]))); assert(errRows.some((r) => r.key === '@@')); assert(errRows.some((r) => /luar wilayah/.test(r.errors[0])));
      const tokS = j.token;
      [s, j] = await call(adm2, 'POST', D + '/import/commit', { token: tokS }); assert.equal(s, 400, "another admin cannot commit someone else's preview");
      [s, j] = await call(adm, 'POST', D + '/import/commit', { token: tokS }); assert.equal(s, 400, 'invalid rows block commit by default'); assert.equal(j.counts.error, 3); assert.equal(db.prepare("SELECT COUNT(*) c FROM stations WHERE code='IM1'").get().c, 0, 'nothing written');
      [s, j] = await call(adm, 'POST', D + '/import/commit', { token: tokS, skip_invalid: true }); assert.equal(s, 200, JSON.stringify(j)); const impId = j.import_id; assert(j.backup);
      assert(fs.existsSync(path.join(TMP, 'backups', j.backup)), 'automatic backup before import'); assert.equal(new Database(path.join(TMP, 'backups', j.backup), { readonly: true }).prepare("SELECT COUNT(*) c FROM stations WHERE code='IM1'").get().c, 0, 'backup is the pre-import state');
      assert.equal(db.prepare("SELECT name FROM stations WHERE code='IM1'").get().name, 'Stasiun Impor Satu'); assert.equal(db.prepare("SELECT name FROM stations WHERE code='GMR'").get().name, 'Gambir Edit');
      assert.equal(db.prepare("SELECT name FROM stations WHERE code='IM2'").get().name, '=Berbahaya', "leading apostrophe escape removed on import");
      assert.equal(db.prepare("SELECT COUNT(*) c FROM stations WHERE code IN ('IM3','@@')").get().c, 0, 'rows with errors skipped');
      [s, j] = await call(adm, 'GET', D + '/imports'); assert.equal(j.items[0].id, impId); assert.equal(j.items[0].created, 2); assert.equal(j.items[0].updated, 1); assert.equal(j.items[0].failed, 3); assert.equal(j.items[0].status, 'sebagian'); assert.equal(j.items[0].actor_name, 'adm1');
      [s, j] = await call(adm, 'GET', D + '/imports/' + impId); assert.equal(j.errors.length, 3);
      [s, , t, j] = await call(adm, 'GET', D + '/imports/' + impId + '/errors.csv'); assert.equal(s, 200); assert(/baris,jenis,kunci,pesan/.test(j) && /Duplikat dalam berkas/.test(j));
      [s, j] = await call(adm, 'GET', D + '/changes?import_id=' + impId); assert.equal(j.total, 3); [s, j] = await call(adm, 'GET', D + '/changes/' + j.items.find((x) => x.entity_id === 'GMR').id); assert.equal(j.action, 'update'); assert.equal(j.old.name, gmr.name); assert.equal(j.new.name, 'Gambir Edit');
      // add_only never overwrites existing records
      [s, j] = await preview(adm, 'stations', 'add_only', csvS, 'st.csv'); assert.equal(j.counts.skip_duplicate, 3, 'IM1, IM2, GMR skipped'); assert.equal(j.counts.create, 0);
      [s, j] = await call(adm, 'POST', D + '/import/commit', { token: j.token, skip_invalid: true }); assert.equal(s, 200); assert(/Tidak ada perubahan/.test(j.message)); assert.equal(db.prepare("SELECT name FROM stations WHERE code='GMR'").get().name, 'Gambir Edit');

      // ---------- import trains + schedules (CSV), incl. unknown train / unknown station
      const csvT = ['no,name,relasi,region_doc,category,class,facultative,operator,km', 'I77,KA IMPOR,GMR - BD,JAWA,lokal,Ekonomi,ya,PT. KAI,100', 'I78,KA SALAH,GMR - BD,JAWA,kategori_ngawur,Ekonomi,0,,'].join('\n');
      [s, j] = await preview(adm, 'trains', 'upsert', csvT, 't.csv'); assert.equal(j.counts.create, 1); assert.equal(j.counts.error, 1);
      [s, j] = await call(adm, 'POST', D + '/import/commit', { token: j.token, skip_invalid: true }); assert.equal(s, 200);
      assert.equal(db.prepare("SELECT facultative f, category c FROM trains WHERE id='JAWA:I77'").get().f, 1);
      const csvSch = ['train_id,seq,station_code,arr,dep,kind,note', 'JAWA:I77,1,GMR,,07:00,start,', 'JAWA:I77,2,IM1,07:20,07:22,stop,uji', 'JAWA:I77,3,BD,08:00,,end,', 'JAWA:NOPE,1,GMR,,07:00,start,', 'JAWA:I77,9,GMR,,07:00,start,'].join('\n');
      [s, j] = await preview(adm, 'schedules', 'upsert', csvSch, 's.csv'); assert.equal(s, 200); assert(j.counts.error >= 1 && j.rows.some((r) => /tidak ada di database/.test((r.errors || [])[0] || '')), JSON.stringify(j.counts));
      const csvSch2 = csvSch.split('\n').slice(0, 4).join('\n');
      [s, j] = await preview(adm, 'schedules', 'upsert', csvSch2, 's.csv'); assert.deepEqual([j.counts.create, j.counts.error], [1, 0]); [s, j] = await call(adm, 'POST', D + '/import/commit', { token: j.token }); assert.equal(s, 200);
      [s, j] = await call(J(), 'GET', '/api/trains/' + encodeURIComponent('JAWA:I77')); assert.equal(j.dep, '07:00'); assert.equal(j.arr, '08:00'); assert.equal(j.stops.length, 3); assert.equal(j.stops[1].name, 'Stasiun Impor Satu');
      [s, j] = await preview(adm, 'schedules', 'upsert', csvSch2, 's.csv'); assert.equal(j.counts.unchanged, 1, 're-import identical schedule = unchanged');

      // ---------- JSON import with embedded stops; xlsx import
      [s, j] = await preview(adm, 'trains', 'upsert', JSON.stringify({ trains: [{ no: 'J1', name: 'KA JSON', relasi: 'GMR - BD', region_doc: 'JAWA', category: 'lokal', stops: [{ station_code: 'GMR', kind: 'start', dep: '05:00' }, { station_code: 'BD', kind: 'end', arr: '07:00' }] }] }), 'x.json'); assert.equal(j.counts.create, 2, 'train + embedded schedule'); [s, j] = await call(adm, 'POST', D + '/import/commit', { token: j.token }); assert.equal(s, 200); assert.equal(db.prepare("SELECT n_stops FROM trains WHERE id='JAWA:J1'").get().n_stops, 2);
      const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('stasiun'); ws.addRow(['code', 'name', 'area', 'lat', 'lon']); ws.addRow(['XL1', 'Stasiun Excel', 'DAOP3', -6.7, 108.5]); ws.addRow(['XL2', 'Stasiun Excel Dua', '', '', '']);
      const xbuf = Buffer.from(await wb.xlsx.writeBuffer()); [s, j] = await preview(adm, 'stations', 'upsert', xbuf, 'st.xlsx'); assert.equal(s, 200, JSON.stringify(j)); assert.equal(j.format, 'xlsx'); assert.equal(j.counts.create, 2); [s, j] = await call(adm, 'POST', D + '/import/commit', { token: j.token }); assert.equal(db.prepare("SELECT lat FROM stations WHERE code='XL1'").get().lat, -6.7);

      // ---------- malformed input
      [s] = await preview(adm, 'stations', 'upsert', '{bad json', 'x.json'); assert.equal(s, 400);
      [s] = await preview(adm, 'stations', 'upsert', 'code,name\n"unterminated,x', 'x.csv'); assert.equal(s, 400);
      [s] = await preview(adm, 'stations', 'upsert', 'code,name\n', 'x.csv'); assert.equal(s, 400, 'empty file');
      [s] = await preview(adm, 'stations', 'upsert', Buffer.from('PK\u0003\u0004garbage'), 'x.xlsx'); assert.equal(s, 400);
      [s] = await preview(adm, 'users', 'upsert', '[]', 'x.json'); assert.equal(s, 400);
      [s] = await preview(adm, 'stations', 'upsert', '{"a":1}', 'x.json'); assert.equal(s, 400);
      [s] = await call(adm, 'POST', D + '/import/commit', { token: 'nope' }); assert.equal(s, 400);
      [s] = await preview(adm, 'stations', 'upsert', '[1,2]', 'x.json'); assert.equal(s, 400, 'non-object rows');
      const fd0 = new FormData(); fd0.append('entity', 'stations'); [s] = await call(adm, 'POST', D + '/import/preview', fd0); assert.equal(s, 400, 'no file');

      // ---------- change history
      [s, j] = await call(adm, 'GET', D + '/changes?entity=schedule'); assert(j.total >= 3); assert(j.items.every((x) => x.entity === 'schedule'));
      [s, j] = await call(adm, 'GET', D + '/changes?entity=train&action=delete'); assert.equal(j.total, 1); [s, j] = await call(adm, 'GET', D + '/changes/' + j.items[0].id); assert.equal(j.old.no, 'T999'); assert.equal(j.old.stops.length, 3, 'deleted train fully recoverable from history');
      [s, j] = await call(adm, 'GET', D + '/changes?source=manual&q=adm1'); assert(j.total > 5);
      [s, j] = await call(adm, 'GET', '/api/admin/audit?action=data_'); assert(j.items.some((x) => x.action === 'data_import') && j.items.some((x) => x.action === 'data_export'), 'admin audit has data actions');

      // ---------- seed script must not wipe admin edits
      const dbCopy = path.join(TMP, 'seedtest.db'); db.pragma('wal_checkpoint(TRUNCATE)'); await new Promise((resolve) => srv.close(resolve)); db.close(); fs.copyFileSync(dbFile, dbCopy); for (const suf of ['-wal','-shm']) { const f=dbFile+suf; if (fs.existsSync(f)) fs.copyFileSync(f, dbCopy+suf); }
      const run = (args) => cp.spawnSync(process.execPath, ['src/db/import.js', ...args], { cwd: path.join(__dirname, '..'), env: { ...process.env, GAPEKA_DB: dbCopy }, encoding: 'utf8' });
      let r = run([]); assert.equal(r.status, 1, 'refuses to overwrite edited DB'); assert(/DIBATALKAN/.test(r.stderr)); { const ro = new Database(dbCopy, { readonly: true }); assert.equal(ro.prepare("SELECT COUNT(*) c FROM stations WHERE code='IM1'").get().c, 1, 'edits intact'); ro.close(); }
      r = run(['--force']); assert.equal(r.status, 0, r.stderr); assert(fs.readdirSync(path.join(TMP, 'backups')).some((f) => f.startsWith('gapeka-before-import-')), 'forced re-seed makes a backup first');
      assert.equal(new Database(dbCopy, { readonly: true }).prepare("SELECT COUNT(*) c FROM stations WHERE code='IM1'").get().c, 0, 'forced re-seed restores pristine data');
      console.log('DATA OK');
    } catch (e) { console.error('DATA FAIL', e); process.exitCode = 1; } finally { srv.close(); }
  });
})();



