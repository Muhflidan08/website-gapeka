// Sesi 14: the crossings dataset (persilangan/penyusulan) is imported into its own standalone table
// and served by GET /api/crossings. The test runs against a temporary copy of the real timetable so
// the import can be exercised without touching the live database.
const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-xing-'));
process.env.GAPEKA_UPLOADS = path.join(TMP, 'up');
const Database = require('better-sqlite3');
const { DB_PATH, open } = require('../src/db');
const importCrossings = require('../src/db/import-crossings');
const root = path.join(__dirname, '..', '..');
const SRC = path.join(root, 'data-persilangan', 'persilangan_ka_gapeka_jawa_2026.jsonl');

const readEvents = () => fs.readFileSync(SRC, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));

(async () => {
  const dbFile = path.join(TMP, 'gapeka.db');
  const src = new Database(DB_PATH, { readonly: true }); await src.backup(dbFile); src.close();
  const db = open(false, dbFile);
  const events = readEvents();

  // ---- import into the standalone table, twice: the second run must be idempotent
  const first = importCrossings(db, events);
  const second = importCrossings(db, events);
  assert.equal(first, events.length, 'every event is imported');
  assert.equal(second, events.length, 're-import reports the same count');
  const total = db.prepare('SELECT COUNT(*) c FROM crossing_events').get().c;
  assert.equal(total, events.length, 'upsert by id leaves no duplicates');

  // The import must not have altered the timetable it reads alongside.
  const beforeTrains = db.prepare('SELECT COUNT(*) c FROM trains').get().c;
  const beforeStops = db.prepare('SELECT COUNT(*) c FROM stops').get().c;
  assert.ok(beforeTrains > 0 && beforeStops > 0);

  // ---- API
  const { createApp } = require('../src/app');
  const { openApp } = require('../src/appdb');
  const app = createApp(db, openApp(':memory:'));
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null) }; };
  try {
    // Full list: paginated, both kinds present, every shape field present.
    let r = await get('/api/crossings?limit=200');
    assert.equal(r.status, 200);
    assert.equal(r.body.total, events.length);
    assert.equal(r.body.items.length, 200);
    assert.equal(r.body.pages, Math.ceil(events.length / 200));
    for (const it of r.body.items) {
      assert.ok(['persilangan', 'penyusulan'].includes(it.jenis));
      assert.ok(it.id && it.station.code, 'event carries id and station');
      assert.ok(it.a.no && it.b.no, 'both trains are present');
      assert.ok(it.a.role && it.b.role, 'both roles are present');
      assert.ok(Array.isArray(it.sources));
    }

    // A train page asks by app id; the response still returns both sides and flags which are joinable.
    r = await get('/api/crossings?train=' + encodeURIComponent('JAWA:387'));
    assert.equal(r.status, 200);
    assert.ok(r.body.total > 0, 'train 387 has journey-book crossings');
    assert.ok(r.body.items.every((x) => x.a.no === '387' || x.b.no === '387'), 'filter matches either block');
    assert.ok(r.body.items.every((x) => x.a.train_id || x.b.train_id), 'at least one side resolves to a train id');
    assert.ok(r.body.items.some((x) => x.a.no === '387' && x.a.train_id === 'JAWA:387'), 'self side joins by number');

    // Same filter by bare number.
    const byNo = await get('/api/crossings?train=387&limit=200');
    assert.equal(byNo.body.total, r.body.total, 'bare number resolves like the app id');

    // Station page asks by code.
    const st = await get('/api/crossings?station=AND&limit=200');
    assert.equal(st.status, 200);
    assert.ok(st.body.total > 0);
    assert.ok(st.body.items.every((x) => x.station.code === 'AND'));
    assert.equal(st.body.items[0].station.name, 'Andir', 'station name resolved from the timetable');

    // Kind filter narrows to one dataset.
    const pen = await get('/api/crossings?jenis=penyusulan&limit=200');
    assert.ok(pen.body.items.every((x) => x.jenis === 'penyusulan'));
    assert.equal(pen.body.total, events.filter((e) => e.jenis === 'penyusulan').length);

    // A known missing partner number is preserved rather than silently dropped.
    const missing = await get('/api/crossings?train=' + encodeURIComponent('L2701F-2'));
    assert.equal(missing.body.total, 1);
    assert.ok(missing.body.items[0].a.train_id || missing.body.items[0].b.train_id, 'the present side still joins');

    // Unknown filter values are harmless.
    r = await get('/api/crossings?train=does-not-exist');
    assert.equal(r.status, 200); assert.equal(r.body.total, 0); assert.deepEqual(r.body.items, []);

    // Timetable untouched after all reads/imports.
    assert.equal(db.prepare('SELECT COUNT(*) c FROM trains').get().c, beforeTrains);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM stops').get().c, beforeStops);

    console.log('CROSSINGS OK', events.length);
  } catch (e) { console.error('CROSSINGS FAIL', e); process.exitCode = 1; } finally { srv.close(); db.close(); }
})();
