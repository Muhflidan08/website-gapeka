const assert = require('assert');

// Small pure function; the module is an ES module, so tests import it via a dynamic import().
async function main() {
  const m = await import('../../web/js/departures.js');
  const nextDepartures = m.nextDepartures, minutesUntil = m.minutesUntil, waitLabel = m.waitLabel;
  const row = (no, dep, day_dep = 0) => ({ no, dep, day_dep, kind: 'stop', train_id: 'T' + no });

  // 12:00 local time. Earlier trains are treated as tomorrow, so the list never goes empty.
  const noon = new Date(2026, 11, 9, 12, 0, 0);
  const rows = [row('A', '08:00'), row('B', '12:30'), row('C', '23:50'), row('D', '05:00')];
  const list = nextDepartures(rows, noon, 3);
  assert.deepEqual(list.map((x) => x.row.no), ['B', 'C', 'D'], 'later today first, then tomorrow morning');
  assert.equal(list[0].mins, 30);
  assert.equal(list[0].tomorrow, false);
  assert.equal(list[1].mins, 11 * 60 + 50);
  assert.equal(list[2].tomorrow, true);
  assert.equal(list[2].mins, 17 * 60, '05:00 tomorrow is 1020 minutes away');
  // The 08:00 train is tomorrow too, but comes after the 05:00 one — beyond the limit here.
  assert.equal(nextDepartures(rows, noon, 10).at(-1).row.no, 'A');

  // The clock at this station is what matters; a day flag from the train's own origin is ignored.
  const e = nextDepartures([row('E', '14:00', 1)], noon, 1)[0];
  assert.equal(e.row.no, 'E');
  assert.equal(e.mins, 120, '14:00 is two hours after noon regardless of day_dep');

  // Trains without a departure time (pure arrivals, passes) never appear.
  const mixed = nextDepartures([{ no: 'P', dep: null, kind: 'pass' }, row('F', '12:05')], noon, 2);
  assert.deepEqual(mixed.map((x) => x.row.no), ['F']);

  // limit 0 or negative yields nothing rather than a slice surprise.
  assert.equal(nextDepartures(rows, noon, 0).length, 0);
  assert.equal(nextDepartures(rows, noon, -3).length, 0);

  // A train that already left today is tomorrow, not filtered out.
  const late = new Date(2026, 11, 9, 23, 59, 0);
  const afterLast = nextDepartures([row('G', '23:58')], late, 1)[0];
  assert.equal(afterLast.tomorrow, true);
  assert.equal(afterLast.mins, 1439);

  // minutesUntil stays the "has not left yet" helper used by the 60-minute badges.
  assert.equal(minutesUntil('12:30', 0, noon), 30);
  assert.equal(minutesUntil('12:00', 0, noon), 0);
  assert.equal(minutesUntil('11:59', 0, noon), null, 'already left today');
  assert.equal(waitLabel(30), '30 mnt lagi');
  assert.equal(waitLabel(90), '1 jam 30 mnt lagi');

  console.log('DEPARTURES OK');
}

main().catch((e) => { console.error(e); process.exit(1); });
