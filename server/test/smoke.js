const assert = require('assert');
const { createApp } = require('../src/app');
const app = createApp();
const srv = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port;
  const get = async (u) => { const r = await fetch(base + u); return [r.status, await r.json()]; };
  try {
    let [s, j] = await get('/api/stats'); assert.equal(s, 200); assert.equal(j.trains, 3165); assert.equal(j.stops, 36033);
    [s, j] = await get('/api/trains?q=argo%20lawu'); assert(j.total >= 2); console.log('argo lawu:', j.total);
    [s, j] = await get('/api/trains?category=jarak_jauh&area=DAOP2&limit=5'); assert(j.total > 0); console.log('jj daop2:', j.total);
    [s, j] = await get('/api/trains?station=JNG&mode=stop&category=jarak_jauh'); console.log('jarak jauh berhenti JNG:', j.total);
    [s, j] = await get('/api/trains?station=PD&mode=pass'); console.log('melintas PD:', j.total);
    [s, j] = await get('/api/trains/' + encodeURIComponent('JAWA:14')); assert.equal(s, 200); assert.equal(j.stops[0].code, 'GMR'); console.log('KA14 stops', j.stops.length, 'areas', j.areas.map((a) => a.code).join());
    [s, j] = await get('/api/trains/NOPE'); assert.equal(s, 404);
    [s, j] = await get('/api/stations/jng'); assert.equal(s, 200); console.log('JNG groups:', j.groups.map((g) => g.category + ':' + g.berhenti.length + '/' + g.melintas.length).join(' '), j.station.area);
    [s, j] = await get('/api/stations?q=gambir'); assert(j.total >= 1);
    [s, j] = await get("/api/trains?q=%27%20OR%201%3D1--"); assert.equal(s, 200); assert.equal(j.total, 0);
    [s, j] = await get('/api/trains?q=%25'); assert.equal(j.total, 0, 'wildcard must be escaped');
    [s, j] = await get('/api/areas'); console.log('areas', j.length);
    [s, j] = await get('/api/autocomplete?q=ang'); console.log('ac', j.trains.length, j.stations.length);
    console.log('SMOKE OK');
  } catch (e) { console.error('FAIL', e); process.exitCode = 1; } finally { srv.close(); }
});
