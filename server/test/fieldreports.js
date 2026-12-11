// Field reports (Tahap 3 · Sesi 8): a reader reports a train delay or a station's condition, and the
// aggregate is served for today only (WIB), one answer per reader per kind.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.GAPEKA_UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-field-'));

const { open } = require('../src/db');
const { openApp } = require('../src/appdb');
const { createApp } = require('../src/app');

// Minimal cookie jar: Node's fetch does not persist one, and every call here is authenticated.
const jar = () => {
  let cookie = '';
  return async (method, url, body) => {
    const r = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json', 'x-requested-with': 'gapeka', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')];
    const sid = set.filter(Boolean).map((c) => String(c).split(';')[0]).find((c) => c.startsWith('sid='));
    if (sid) cookie = sid;
    const json = await r.json().catch(() => null);
    return { status: r.status, body: json };
  };
};

async function main() {
  const appdb = openApp(':memory:');
  const db = open(true);   // the real timetable, read only
  const app = createApp(db, appdb);
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const anon = jar(), a = jar(), b = jar();
  try {
    // Two readers and the train/station they are reporting on (from the real local timetable).
    let r = await a('POST', base + '/api/auth/register', { email: 'a@x.id', username: 'pelapor_a', password: 'kereta2026' });
    assert.equal(r.status, 201, 'reader A registered');
    r = await b('POST', base + '/api/auth/register', { email: 'b@x.id', username: 'pelapor_b', password: 'kereta2026' });
    assert.equal(r.status, 201, 'reader B registered');
    const train = db.prepare("SELECT id,no,name FROM trains WHERE category!='dinas' ORDER BY id LIMIT 1").get();
    const station = db.prepare('SELECT code,name FROM stations WHERE in_schedules=1 ORDER BY code LIMIT 1').get();
    assert(train && station, 'local timetable has a train and a station');

    // ---- public read, signed out
    r = await anon('GET', base + '/api/field/summary?type=train&id=' + encodeURIComponent(train.id));
    assert.equal(r.status, 200);
    assert.equal(r.body.total, 0, 'no reports yet');
    assert.equal(r.body.can_report, false, 'signed-out readers cannot report');
    assert.deepEqual(r.body.mine, []);
    assert(r.body.kinds_spec.some((k) => k.kind === 'delay_big'), 'the train form offers delay buckets');
    assert.equal(r.body.label, 'KA ' + train.no + ' ' + train.name);

    // ---- signed-out write is refused
    r = await anon('POST', base + '/api/field', { type: 'train', id: train.id, kind: 'on_time' });
    assert.equal(r.status, 401);

    // ---- validation
    r = await a('POST', base + '/api/field', { type: 'bus', id: train.id, kind: 'on_time' });
    assert.equal(r.status, 400, 'unknown target type');
    r = await a('POST', base + '/api/field', { type: 'train', id: train.id, kind: 'exploded' });
    assert.equal(r.status, 400, 'unknown kind');
    r = await a('POST', base + '/api/field', { type: 'train', id: 'nope:nope', kind: 'on_time' });
    assert.equal(r.status, 404, 'unknown train');
    r = await a('POST', base + '/api/field', { type: 'train', id: train.id, kind: 'on_time', note: 'x'.repeat(141) });
    assert.equal(r.status, 400, 'note capped at 140 characters');
    r = await a('GET', base + '/api/field/summary?type=station&id=NOPE');
    assert.equal(r.status, 404, 'unknown station');

    // ---- two readers report a delay on the same train
    r = await a('POST', base + '/api/field', { type: 'train', id: train.id, kind: 'delay_big' });
    assert.equal(r.status, 201);
    assert.equal(r.body.total, 1);
    assert.deepEqual(r.body.mine.map((m) => m.kind), ['delay_big']);
    assert(r.body.kinds_spec.find((k) => k.kind === 'delay_big').picked, 'the picked bucket is marked');
    assert.equal(r.body.delay.verdict, 'sering terlambat lebih dari 15 menit');
    r = await b('POST', base + '/api/field', { type: 'train', id: train.id, kind: 'on_time' });
    assert.equal(r.body.total, 2, 'two readers aggregate');
    assert.equal(r.body.delay.total, 2);
    assert.deepEqual(r.body.mine.map((m) => m.kind), ['on_time']);

    // ---- the same reader changing their mind: a different delay bucket replaces the first one
    r = await a('POST', base + '/api/field', { type: 'train', id: train.id, kind: 'on_time' });
    assert.equal(r.status, 201);
    assert.equal(r.body.total, 2, 'switching buckets does not add an answer');
    assert.equal(r.body.delay.total, 2, 'the delay verdict counts each reader once');
    assert.equal(r.body.delay.on_time, 2);
    assert.equal(r.body.delay.delay_big, 0);
    assert.equal(r.body.delay.verdict, 'umumnya tepat waktu');
    assert.deepEqual(r.body.mine.map((m) => m.kind), ['on_time']);
    assert(r.body.kinds_spec.filter((k) => k.group === 'delay').filter((k) => k.picked).map((k) => k.kind).join() === 'on_time', 'only the current answer is picked');
    // Sending the same option twice updates the row instead of inserting.
    r = await a('POST', base + '/api/field', { type: 'train', id: train.id, kind: 'on_time', note: 'gerbong 3' });
    assert.equal(r.body.total, 2, 'no duplicate row on repeat');
    assert.equal(r.body.mine.find((m) => m.kind === 'on_time').note, 'gerbong 3');
    // A non-delay kind (crowding) is a separate answer, counted in the total but not the verdict.
    r = await a('POST', base + '/api/field', { type: 'train', id: train.id, kind: 'crowded' });
    assert.equal(r.body.total, 3, 'a different kind is an extra answer');
    assert.equal(r.body.delay.total, 2, 'the verdict still counts one delay answer per reader');

    // ---- withdraw one answer
    r = await a('DELETE', base + '/api/field/crowded?type=train&id=' + encodeURIComponent(train.id));
    assert.equal(r.status, 200);
    r = await a('GET', base + '/api/field/summary?type=train&id=' + encodeURIComponent(train.id));
    assert.equal(r.body.total, 2);
    assert(!r.body.kinds_spec.find((k) => k.kind === 'crowded').picked);
    // The whole delay group can be withdrawn with its group name too.
    r = await a('DELETE', base + '/api/field/delay?type=train&id=' + encodeURIComponent(train.id));
    assert.equal(r.status, 200);
    r = await a('GET', base + '/api/field/summary?type=train&id=' + encodeURIComponent(train.id));
    assert.equal(r.body.mine.length, 0, 'reader A has no answers left');
    assert.equal(r.body.total, 1, 'reader B still counted');

    // ---- station reports carry the same guarantees
    r = await b('POST', base + '/api/field', { type: 'station', id: station.code, kind: 'crowded' });
    assert.equal(r.status, 201);
    assert.equal(r.body.type, 'station');
    assert.equal(r.body.total, 1);
    assert.equal(r.body.label, 'Stasiun ' + station.name);
    assert(r.body.kinds_spec.some((k) => k.kind === 'quiet'), 'the station form offers the busy scale');

    // ---- the community pulse lists the reported targets
    r = await anon('GET', base + '/api/field/recent?limit=8');
    assert.equal(r.status, 200);
    assert(r.body.items.length >= 2, 'both targets appear');
    assert(r.body.items.every((i) => i.total > 0 && i.href), 'each entry links somewhere');
    assert.equal(r.body.totals.reports, 2, 'two active answers today');
    assert.equal(r.body.totals.people, 1, 'both from the same reader');

    // ---- yesterday's reports never leak into today's aggregate
    appdb.prepare("UPDATE field_reports SET reported_for=date('now','-1 day')").run();
    r = await anon('GET', base + '/api/field/summary?type=station&id=' + encodeURIComponent(station.code));
    assert.equal(r.body.total, 0, 'yesterday is not today');
    r = await anon('GET', base + '/api/field/recent');
    assert.equal(r.body.totals.reports, 0);

    console.log('FIELD-REPORTS OK', { train: train.no, station: station.code });
  } catch (e) {
    console.error('FAIL', e);
    process.exitCode = 1;
  } finally {
    srv.close();
    db.close();
  }
}
main();
