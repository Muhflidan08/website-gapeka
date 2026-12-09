// Journey planner tests: direct + one-transfer itineraries derived from the timetable.
// Read-only: the app is created against the real database (like smoke.js), nothing is written.
const assert = require('assert');
const { createApp } = require('../src/app');

const app = createApp();
const srv = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port;
  const get = async (u) => { const r = await fetch(base + u); return [r.status, await r.json()]; };
  const plan = async (u) => { const [s, j] = await get('/api/journeys?' + u); assert.equal(s, 200, u + ' answers 200'); return j; };
  // Every leg must be a passenger train: the timetable also holds freight and depot runs.
  const passenger = (it) => it.legs.every((l) => l.category && !['barang', 'dinas'].includes(l.category));
  const at = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const arrivalOf = (it) => it.day_arr * 1440 + at(it.arr);
  const durationOk = (it) => it.duration_minutes === it.legs.reduce((sum, l) => sum + l.duration_minutes, 0)
    + (it.transfer ? it.transfer.wait_minutes : 0);

  try {
    // ---------- 1. A route with direct trains reports both kinds and stays consistent
    let j = await plan('from=GMR&to=SLO&limit=50');
    assert(j.total > 0, 'GMR -> SLO has journeys');
    assert(j.items.some((it) => it.transfers === 0), 'direct trains are included');
    assert(j.items.some((it) => it.transfers === 1), 'one-transfer options are included too');
    assert.equal(j.from.code, 'GMR');
    assert.equal(j.to.code, 'SLO');
    assert.equal(j.min_transfer, 15, 'documented default minimum change time');
    assert.equal(j.max_wait, 360, 'documented default maximum wait');
    for (const it of j.items) {
      assert(passenger(it), 'only passenger trains are used');
      assert(durationOk(it), it.id + ' duration matches its legs');
      assert.deepEqual([it.legs[0].from.code, it.legs.at(-1).to.code], ['GMR', 'SLO'], 'legs start and end at the asked stations');
      if (it.transfers === 1) {
        const [a, b] = it.legs;
        assert.equal(it.transfer.code, a.to.code, 'the transfer station is where leg 1 ends');
        assert.equal(it.transfer.code, b.from.code, 'and where leg 2 begins');
        assert.notEqual(a.train_id, b.train_id, 'a train is never its own connection');
        assert(it.transfer.wait_minutes >= 15, 'change time respects the minimum');
        assert(it.transfer.wait_minutes <= 360, 'wait respects the maximum');
        assert.equal(it.transfer.wait_minutes, at(b.dep) - at(a.arr) + (b.dep < a.arr ? 1440 : 0), 'wait matches the two clocks');
      } else {
        assert.equal(it.transfer, null, 'a direct journey has no transfer block');
      }
    }

    // ---------- 2. Ordering by arrival at the destination
    const arrs = j.items.map(arrivalOf);
    assert.deepEqual(arrs, [...arrs].sort((x, y) => x - y), 'results are ordered by arrival');
    j = await plan('from=GMR&to=ML&limit=50&sort=dep');
    const deps = j.items.map((it) => it.dep);
    assert.deepEqual(deps, [...deps].sort(), 'sort=dep orders by departure clock');

    // ---------- 3. The reverse direction is its own search
    const rev = await plan('from=SLO&to=GMR&limit=50');
    assert.equal(rev.from.code, 'SLO');
    assert(rev.items.every((it) => it.legs[0].from.code === 'SLO' && it.legs.at(-1).to.code === 'GMR'), 'reverse legs are reversed');

    // ---------- 4. mode narrows the answer without inventing journeys
    const direct = await plan('from=GMR&to=SLO&mode=direct&limit=50');
    assert(direct.items.length > 0 && direct.items.every((it) => it.transfers === 0), 'mode=direct keeps only direct trains');
    assert.equal(direct.items.length, direct.total, 'the direct filter is applied before the limit');
    const transfer = await plan('from=BD&to=SMT&mode=transfer&limit=50');
    assert(transfer.items.length > 0 && transfer.items.every((it) => it.transfers === 1), 'mode=transfer keeps only connections');
    assert((await plan('from=BD&to=SMT&mode=direct')).total === 0, 'BD -> SMT has no direct train in this timetable');

    // ---------- 5. Stations resolve by code and by name; junk resolves to nothing
    assert.equal((await plan('from=Gambir&to=Solobalapan')).from.code, 'GMR', 'names resolve like codes');
    let unknown = await plan('from=ZZZZ&to=SLO');
    assert.equal(unknown.total, 0);
    assert.equal(unknown.reason, 'origin_not_found');
    assert.equal(unknown.resolved_from, 0);
    unknown = await plan('from=GMR&to=ZZZZ');
    assert.equal(unknown.reason, 'dest_not_found');
    const same = await plan('from=MRI&to=MRI');
    assert.equal(same.total, 0, 'a station is not a journey to itself');
    assert.equal(same.reason, 'same_station');

    // ---------- 6. Missing input is a clear 400, malformed tuning is ignored
    let [s, j2] = await get('/api/journeys?to=SLO');
    assert.equal(s, 400);
    assert.equal(j2.field, 'from');
    [s, j2] = await get('/api/journeys?from=GMR');
    assert.equal(s, 400);
    assert.equal(j2.field, 'to');
    [s, j2] = await get('/api/journeys?from=GMR&to=SLO&after=nonsense&min_transfer=nonsense&max_wait=nonsense&limit=nonsense');
    assert.equal(s, 200, 'bad numeric values fall back instead of failing');
    assert.equal(j2.after, null);
    assert.equal(j2.min_transfer, 15);
    assert.equal(j2.max_wait, 360);
    assert.equal(j2.items.length, 10, 'limit falls back to its default');

    // ---------- 7. after filters boardings at the origin; limit caps items but not the total
    const all = await plan('from=GMR&to=SLO&limit=50');
    const late = await plan('from=GMR&to=SLO&after=12:00&limit=50');
    assert(late.total < all.total, 'after narrows the result');
    assert(late.items.every((it) => it.dep >= '12:00'), 'no journey departs before the asked time');
    assert.equal(late.after, '12:00');
    const capped = await plan('from=GMR&to=SLO&limit=3');
    assert.equal(capped.items.length, 3);
    assert(capped.total > 3, 'total counts every journey, not just the page');

    // ---------- 8. One itinerary per train pair: no duplicate connections, no overshooting legs
    j = await plan('from=BKS&to=SLO&limit=50');
    const pairs = j.items.filter((it) => it.transfers === 1).map((it) => it.legs[0].train_id + '|' + it.legs[1].train_id);
    assert.equal(new Set(pairs).size, pairs.length, 'the same two trains are not listed twice');
    const ids = j.items.map((it) => it.id);
    assert.equal(new Set(ids).size, ids.length, 'every itinerary has a unique id');

    // ---------- 9. An overnight connection is found (a leg 2 that leaves after midnight)
    j = await plan('from=THB&to=ML&limit=50&max_wait=720');    const overnight = j.items.filter((it) => it.transfers === 1 && it.day_arr === 1);
    assert(overnight.length > 0, 'journeys that finish after midnight are found');
    for (const it of overnight) assert(it.duration_minutes > 0, 'an overnight journey still has a positive duration');

    // ---------- 10. max_wait is enforced, not just echoed back
    // A tight cap must actually drop connections: with 60 minutes no transfer may wait longer, and a
    // cap below every real connection has to return nothing at all.
    for (const cap of [60, 120, 360]) {
      const r = await plan('from=GMR&to=ML&limit=50&max_wait=' + cap);
      const waits = r.items.filter((it) => it.transfers === 1).map((it) => it.transfer.wait_minutes);
      assert(waits.every((w) => w <= cap), 'max_wait=' + cap + ' is honoured (saw ' + Math.max(0, ...waits) + ')');
      assert(r.items.every((it) => it.transfers === 0 || it.transfer.wait_minutes >= 15), 'min_transfer still holds');
    }
    const tight = await plan('from=BD&to=SMT&limit=50&max_wait=16');
    assert.equal(tight.items.length, 0, 'a cap shorter than every connection yields no journey');
    const wide = await plan('from=BD&to=SMT&limit=50&max_wait=60');
    assert(wide.items.length > 0 && wide.items.every((it) => it.transfer.wait_minutes <= 60), 'a slightly wider cap finds the short connections');

    // ---------- 11. The index documents the new endpoint
    [s, j] = await get('/api');
    assert.equal(s, 200);
    const all2 = j.groups.flatMap((g) => g.routes);
    assert(all2.some((x) => x.path === '/api/journeys' && x.methods.includes('GET')), 'the endpoint is listed');

    console.log('JOURNEYS OK');
  } catch (e) {
    console.error('FAIL', e);
    process.exitCode = 1;
  } finally {
    srv.close();
  }
});
