const assert = require('assert');

// Offline route packages (Sesi 11) are described by a pure URL planner. The service-worker part needs
// a browser, but the important promise — "everything this route shows on screen is in the package" —
// is decided here, so Node can check it without a DOM.
async function main() {
  const store = new Map();
  global.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  // offline.js reads/writes packages through localStorage and dispatches a change event; the planner
  // test never saves, but the module still touches these globals at import time in some browsers.
  global.document = { dispatchEvent: () => {} };
  global.CustomEvent = class { constructor(type) { this.type = type; } };

  const { planUrls, packs, removePack, hasPack, MAX_PACKS } = await import('../../web/js/offline.js');

  // Nothing to plan without a resolved origin and destination.
  assert.deepEqual(planUrls(null), []);
  assert.deepEqual(planUrls({ items: [] }), []);
  assert.deepEqual(planUrls({ from: { code: 'GMR' }, items: [] }), []);

  // Store a schedule version so the URL planner stamps the same version the reader will ask for.
  store.set('gapeka-version', '2026');

  const journeys = {
    from: { code: 'GMR', name: 'Gambir' },
    to: { code: 'SLO', name: 'Solo Balapan' },
    items: [
      {
        transfers: 0,
        legs: [{ from: { code: 'GMR', name: 'Gambir' }, to: { code: 'SLO', name: 'Solo Balapan' }, train_id: 'JAWA:1' }],
        transfer: null,
      },
      {
        transfers: 1,
        legs: [
          { from: { code: 'GMR', name: 'Gambir' }, to: { code: 'BD', name: 'Bandung' }, train_id: 'JAWA:2' },
          { from: { code: 'BD', name: 'Bandung' }, to: { code: 'SLO', name: 'Solo Balapan' }, train_id: 'JAWA:3' },
        ],
        transfer: { code: 'BD', name: 'Bandung', wait_minutes: 20 },
      },
    ],
  };

  const urls = planUrls(journeys);
  assert.ok(Array.isArray(urls), 'a plan is a plain array');
  assert.equal(new Set(urls).size, urls.length, 'no duplicate URLs');

  // The exact search the page ran (after/max_wait/mode/sort) is cached first, plus the defaults-only
  // variant so the "Buka" shortcut in Pengaturan still finds something.
  const urlsQ = planUrls(journeys, { after: '09:00', max_wait: '360', mode: 'all', sort: 'arr' });
  const exact = urlsQ.find((u) => u.includes('after=09%3A00'));
  assert.ok(exact, 'the exact query is cached');
  assert.ok(exact.includes('limit=50'), 'the answer query keeps its limit');
  assert.ok(urlsQ.includes('/api/journeys?from=GMR&to=SLO&limit=50&version=2026') || urlsQ.some((u) => u === '/api/journeys?from=GMR&to=SLO&limit=50&version=2026'), 'defaults variant also cached');

  // Endpoints are versioned exactly like the reader's own requests.
  assert.ok(urls.every((u) => u.includes('version=2026')), 'every URL carries the schedule version');
  assert.ok(urlsQ.every((u) => u.includes('version=2026')), 'query URLs carry the version too');

  // Every train and every station on screen is part of the package, transfer station included.
  for (const tid of ['JAWA:1', 'JAWA:2', 'JAWA:3']) {
    assert.ok(urls.includes('/api/trains/' + encodeURIComponent(tid) + '?version=2026'), 'train ' + tid + ' cached');
  }
  for (const code of ['GMR', 'SLO', 'BD']) {
    assert.ok(urls.includes('/api/stations/' + encodeURIComponent(code) + '?version=2026'), 'station ' + code + ' cached');
  }

  // The saved package list is local, capped and removable — mirrors watchlist/prefs conventions.
  assert.deepEqual(packs(), []);
  store.set('offlinePacks', 'not json');
  assert.deepEqual(packs(), [], 'malformed storage reads as empty');
  store.set('offlinePacks', JSON.stringify([{ id: 'A~B', urls: ['/x'] }, { id: 'bad' }, null]));
  assert.deepEqual(packs().map((p) => p.id), ['A~B'], 'entries without urls are dropped');
  assert.equal(hasPack('A~B'), true);
  assert.equal(hasPack('bad'), false);
  removePack('A~B');
  assert.deepEqual(packs(), []);
  assert.equal(MAX_PACKS, 10, 'documented cap');

  console.log('OFFLINE OK', urls.length);
}

main().catch((e) => { console.error(e); process.exit(1); });
