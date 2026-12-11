// Schedule filter upgrades (Tahap 1 · Sesi 1): departure window (dep_after + dep_before), multi-select
// class prefixes and operator, plus the new GET /api/operators list. All read-only.
const assert = require('assert');
const { createApp } = require('../src/app');

async function main() {
  const app = createApp();
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const get = async (p) => {
    const r = await fetch(base + p);
    const body = await r.json().catch(() => null);
    return { status: r.status, body };
  };
  try {
    // ---- operators list
    let r = await get('/api/operators');
    assert.equal(r.status, 200);
    assert(Array.isArray(r.body) && r.body.length >= 2, 'operators are listed');
    assert(r.body.every((o) => o.operator && o.operator !== ''), 'no empty operator names');
    assert(r.body.every((o) => Number.isInteger(o.trains) && o.trains > 0), 'each operator carries a count');
    const kai = r.body.find((o) => o.operator === 'PT. KAI');
    assert(kai && kai.trains > 0, 'PT. KAI is present');

    // ---- departure window
    const all = (await get('/api/trains?limit=1')).body.total;
    const pagi = (await get('/api/trains?limit=1&dep_after=04:00&dep_before=09:59')).body.total;
    const siang = (await get('/api/trains?limit=1&dep_after=10:00&dep_before=19:59')).body.total;
    const malam = (await get('/api/trains?limit=1&dep_after=20:00&dep_before=03:59')).body.total;
    const before = (await get('/api/trains?limit=1&dep_before=05:00')).body.total;
    assert(pagi > 0 && pagi < all, 'a same-day window narrows the result');
    assert(before > 0 && before < all, 'dep_before alone works');
    assert(malam > 0, 'a wrapping window (20:00 -> 03:59) still returns trains');
    assert.equal(pagi + siang + malam, all, 'three disjoint windows cover every departure once');

    // The window respects actual departure clock values, not just counts.
    const win = (await get('/api/trains?limit=100&dep_after=04:00&dep_before=10:00')).body.items;
    assert(win.every((t) => t.dep >= '04:00' && t.dep <= '10:00'), 'rows fall inside the window');

    // ---- class filters: prefix and multiple values
    const commuter = (await get('/api/trains?limit=1&class=Commuter*')).body.total;
    const exact = (await get('/api/trains?limit=1&class=Eksekutif')).body.total;
    const multi = (await get('/api/trains?limit=1&class=Eksekutif*,Ekonomi*')).body.total;
    assert(commuter > 0, 'Commuter* prefix matches');
    assert.equal(exact, 48, 'an exact class value still matches one raw class');
    assert(multi > exact && multi < all, 'multiple prefixes combine with OR');
    const ek = (await get('/api/trains?limit=100&class=Eksekutif*')).body.items;
    assert(ek.every((t) => String(t.class || '').startsWith('Eksekutif')), 'prefix rows all share the prefix');

    // ---- operator filter
    const byOp = (await get('/api/trains?limit=1&operator=PT.%20KAI')).body.total;
    assert.equal(byOp, kai.trains, 'operator filter count matches the operators list');

    // ---- segment search combines with the window
    const seg = (await get('/api/trains?origin=GMR&dest=SLO&dep_after=06:00&dep_before=12:00&limit=50')).body;
    assert.equal(seg.segment.dep_before, '12:00', 'segment meta carries dep_before');
    assert(seg.items.every((t) => t.seg_dep >= '06:00' && t.seg_dep <= '12:00'), 'segment deps respect the window');

    // ---- malformed bounds are ignored, not fatal
    r = await get('/api/trains?limit=1&dep_before=nonsense');
    assert.equal(r.status, 200);
    assert.equal(r.body.total, all, 'an invalid bound is dropped');

    console.log('FILTERS OK', { all, pagi, malam, commuter, exact, multi, byOp, seg: seg.total });
  } catch (e) {
    console.error('FAIL', e);
    process.exitCode = 1;
  } finally {
    srv.close();
  }
}
main();
