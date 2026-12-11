// GET /api/resolve and the public dataset download (GET /api/stations/dataset).
// Both are read-only and depend only on the timetable, so they are exercised against a temporary
// server with the real database.
const assert = require('assert');
const { createApp } = require('../src/app');

async function main() {
  const app = createApp();
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = async (path) => {
    const res = await fetch(base + path);
    const ct = res.headers.get('content-type') || '';
    const body = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, headers: res.headers, body, ct };
  };
  try {
    // ---- /api/resolve: an exact station name is a station lookup
    let r = await get('/api/resolve?q=Gambir');
    assert.equal(r.status, 200);
    assert.equal(r.body.kind, 'station', 'Gambir should resolve as a station');
    assert.equal(r.body.station.code, 'GMR');
    assert.ok(r.body.station.trains > 0, 'GMR has trains');
    assert.equal(r.body.stations[0].name, 'Gambir');

    // exact code, case-insensitive
    r = await get('/api/resolve?q=gmr');
    assert.equal(r.body.kind, 'station');
    assert.equal(r.body.station.code, 'GMR');

    // a unique prefix is unambiguous enough to open the station page ("Jeruk" only matches Jeruklegi)
    r = await get('/api/resolve?q=Jeruk');
    assert.equal(r.body.kind, 'station');
    assert.equal(r.body.station.code, 'JRL');

    // a prefix shared by several stations is a list, not a guess
    r = await get('/api/resolve?q=Semarang');
    assert.equal(r.body.kind, 'stations');
    assert.equal(r.body.station, null);
    assert.ok(r.body.stations.length >= 2);

    // a train name stays a train search, even though "Argo" is also a prefix of the Argopuro station
    r = await get('/api/resolve?q=Argo');
    assert.equal(r.body.kind, 'mixed', 'Argo matches trains and prefixes Argopuro');
    assert.ok(r.body.trains > 0);
    assert.equal(r.body.station, null, 'no station is opened by guess');

    // ...and a query that also prefixes a station but matches no train still opens that station
    r = await get('/api/resolve?q=Jeruk');
    assert.equal(r.body.kind, 'station');
    assert.equal(r.body.station.code, 'JRL');

    // a query that names both stations and trains, without an exact station, is mixed: the user gets
    // a result list instead of being silently sent to one of the stations
    r = await get('/api/resolve?q=Band');
    assert.equal(r.body.kind, 'mixed', 'Band matches several stations and trains');
    assert.equal(r.body.station, null);
    assert.ok(r.body.trains > 0);

    // an exact station name wins even when trains share it ("Cirebon" vs CIREBON FAKULTATIF)
    r = await get('/api/resolve?q=Cirebon');
    assert.equal(r.body.kind, 'station');
    assert.equal(r.body.station.code, 'CN');
    assert.ok(r.body.trains > 0);

    // several stations, no exact match: the station list, filtered
    r = await get('/api/resolve?q=Surabaya');
    assert.equal(r.body.kind, 'stations');
    assert.equal(r.body.station, null);
    assert.ok(r.body.stations.length >= 2);

    // unknown query
    r = await get('/api/resolve?q=zzzzzz');
    assert.equal(r.body.kind, 'none');
    assert.equal(r.body.station, null);

    // empty query
    r = await get('/api/resolve');
    assert.equal(r.status, 200);
    assert.equal(r.body.kind, 'empty');

    // ---- dataset metadata
    r = await get('/api/stations/dataset/meta');
    assert.equal(r.status, 200);
    assert.equal(r.body.version, '2026');
    const byName = Object.fromEntries(r.body.entities.map((e) => [e.entity, e]));
    assert.ok(byName.stations.rows > 0);
    assert.ok(byName.trains.rows > 0);
    assert.ok(byName.schedules.rows > 0);
    assert.deepEqual(byName.stations.columns.slice(0, 3), ['code', 'name', 'area']);
    assert.deepEqual(r.body.formats, ['csv', 'json']);

    const total = byName.trains.rows;

    // ---- CSV download: header + one row per train, attachment filename
    r = await get('/api/stations/dataset?entity=trains&format=csv');
    assert.equal(r.status, 200);
    assert.match(r.ct, /text\/csv/);
    assert.match(r.headers.get('content-disposition') || '', /attachment; filename="gapeka-trains-2026-\d{8}\.csv"/);
    const lines = r.body.replace(/^\ufeff/, '').trim().split('\r\n');
    assert.equal(lines.length, total + 1, 'CSV has a header plus every train');
    assert.match(lines[0], /^id,no,name,relasi,category/);

    // ---- JSON download: rows array with the same count
    r = await get('/api/stations/dataset?entity=trains&format=json');
    assert.equal(r.status, 200);
    assert.match(r.ct, /application\/json/);
    assert.equal(r.body.entity, 'trains');
    assert.equal(r.body.version, '2026');
    assert.equal(r.body.rows.length, total);

    // ---- stations only contain scheduled ones
    r = await get('/api/stations/dataset/meta');
    const schedStations = byName.stations.rows;
    r = await get('/api/stations/dataset?entity=stations&format=json');
    assert.equal(r.body.rows.length, schedStations);

    // ---- schedules use station codes (not ids) so they can be joined to stations.csv
    r = await get('/api/stations/dataset?entity=schedules&format=json');
    assert.ok(r.body.rows.length > 0);
    assert.ok(r.body.rows.every((x) => typeof x.station_code === 'string' && x.station_code.length > 0));
    assert.ok(r.body.rows.every((x) => x.train_id && x.seq > 0));

    // ---- validation
    r = await get('/api/stations/dataset?entity=nope');
    assert.equal(r.status, 400);
    assert.equal(r.body.field, 'entity');
    r = await get('/api/stations/dataset?entity=trains&format=xml');
    assert.equal(r.status, 400);
    assert.equal(r.body.field, 'format');

    // ---- unknown version falls back to the active one instead of returning nothing
    r = await get('/api/stations/dataset?entity=trains&format=json&version=1999');
    assert.equal(r.status, 200);
    assert.equal(r.body.version, '2026');
    assert.ok(r.body.rows.length > 0);

    // ---- and the real station detail route is not shadowed by the dataset router
    r = await get('/api/stations/dataset'); // default entity = stations
    assert.equal(r.status, 200);
    r = await get('/api/stations/BD');
    assert.equal(r.status, 200);
    assert.equal(r.body.station.code, 'BD');

    console.log('SEARCH-DATASET OK');
  } finally {
    server.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
