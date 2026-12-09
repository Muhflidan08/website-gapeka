const assert = require('assert');

// Saved journeys live in localStorage. Node has no DOM, so the test provides the two globals the
// module touches and checks the behaviour the UI relies on: bad data never crashes, duplicates move
// to the front instead of piling up, and the list stays at the documented cap.
async function main() {
  const store = new Map();
  let events = 0;
  global.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  global.document = { dispatchEvent: () => { events++; } };
  global.CustomEvent = class { constructor(type) { this.type = type; } };

  const { trips, saveTrip, removeTrip, hasTrip } = await import('../../web/js/watchlist.js');

  // Empty and malformed storage both read as "nothing saved".
  assert.deepEqual(trips(), []);
  store.set('savedTrips', 'not json');
  assert.deepEqual(trips(), [], 'malformed JSON is ignored');
  store.set('savedTrips', JSON.stringify([{ from: '', to: 'GMR' }, { from: 'BD' }, null, { from: 'BD', to: 'SMT' }]));
  assert.deepEqual(trips().map((t) => t.from + t.to), ['BDSMT'], 'entries without both codes are dropped');

  store.delete('savedTrips');
  saveTrip({ from: 'BD', to: 'SMT', fromName: 'Bandung', toName: 'Semarang Tawang' });
  assert.equal(hasTrip('BD', 'SMT'), true);
  assert.equal(hasTrip('SMT', 'BD'), false, 'direction matters');
  assert.equal(events, 1, 'saving notifies listeners');

  // Saving the same pair again moves it to the front without duplicating it.
  saveTrip({ from: 'GMR', to: 'SLO' });
  saveTrip({ from: 'BD', to: 'SMT', fromName: 'Bandung', toName: 'Semarang Tawang' });
  assert.deepEqual(trips().map((t) => t.from), ['BD', 'GMR'], 're-saving reorders');

  // The cap is 8; the oldest extra entry is dropped.
  for (let i = 1; i <= 10; i++) saveTrip({ from: 'S' + i, to: 'T' + i });
  assert.equal(trips().length, 8);
  assert.equal(trips()[0].from, 'S10');
  assert.equal(trips().some((t) => t.from === 'BD'), false, 'oldest entries fall off');

  removeTrip('S10', 'T10');
  assert.equal(hasTrip('S10', 'T10'), false);
  assert.equal(trips().length, 7);

  // A missing pair is a no-op, not an error.
  removeTrip('nope', 'nope');
  assert.equal(trips().length, 7);

  console.log('WATCHLIST OK');
}

main().catch((e) => { console.error(e); process.exit(1); });
