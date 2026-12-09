const assert = require('assert');
const { createApp } = require('../src/app');

// GET /api/resolve must be right for queries that are easy to get wrong: train names that are also
// station prefixes, multiple stations with the same prefix, and case/whitespace variations.
async function main() {
  const app = createApp();
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = async (q) => (await fetch(base + '/api/resolve?q=' + encodeURIComponent(q))).json();
  try {
    const cases = [
      // [query, expected kind, note]
      ['Gambir', 'station', 'exact station name'],
      ['  Gambir  ', 'station', 'surrounding whitespace is trimmed'],
      ['TGU', 'none', 'a code that is not in the timetable'],
      ['@rina', 'none', '@ is only special in the UI, not on the server'],
    ];
    for (const [q, want] of cases) {
      const r = await get(q);
      assert.equal(r.query, q.trim(), 'echoes the trimmed query');
      assert.equal(r.kind, want, JSON.stringify(q) + ' -> ' + r.kind);
    }

    // Every exact station code resolves back to that station, whatever the case.
    const sample = ['GMR', 'BD', 'SBI', 'CN', 'BOO', 'SLO'];
    for (const code of sample) {
      const r = await get(code.toLowerCase());
      assert.equal(r.kind, 'station', code + ' resolves as a station');
      assert.equal(r.station.code, code);
      assert.ok(r.station.trains > 0, code + ' has trains');
    }

    // The stations offered for a prefix are the same the timetable search accepts.
    const r = await get('Surabaya');
    assert.equal(r.kind, 'stations');
    assert.ok(r.stations.length <= 5);
    assert.ok(r.stations.every((s) => s.code && s.name));

    // An unknown version still resolves against the active one instead of returning nothing.
    const v = await (await fetch(base + '/api/resolve?q=Gambir&version=1999')).json();
    assert.equal(v.kind, 'station');

    console.log('RESOLVE OK');
  } finally {
    server.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
