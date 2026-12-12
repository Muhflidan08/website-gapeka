const assert = require('assert');

// PNG export (Sesi 12) has a drawing half that needs a browser, but the layout maths and the data
// shaping decide whether the picture is readable. Those are pure, so Node can check them: text never
// runs past its box, very long lists are trimmed with a summary row, and both cards carry the source
// disclaimer.
async function main() {
  global.document = { documentElement: { dataset: {} } };
  global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  global.CustomEvent = class { constructor(type) { this.type = type; } };

  const { wrapText, columns, trimRows, trainCardData, journeyCardData } = await import('../../web/js/png.js');

  // A deterministic measurer: one character = 10px, so widths are easy to reason about.
  const measure = (s) => String(s).length * 10;

  // Wrapping respects the width and the line cap.
  const two = wrapText(measure, 'Gambir Cirebon Semarang Tawang Surabaya Pasarturi', 120, 2);
  assert.equal(two.length, 2);
  assert.ok(two.every((l) => measure(l) <= 120), 'each line fits the box');
  assert.ok(two[1].endsWith('…'), 'overflow is ellipsised');

  // Short text stays on one line and empty text never returns a blank array.
  assert.deepEqual(wrapText(measure, 'Gambir', 400, 2), ['Gambir']);
  assert.deepEqual(wrapText(measure, '   ', 400, 2), ['']);

  // Column widths grow to fit the widest cell but stay bounded.
  const cols = columns(measure, [{ left: '08:15', right: 'Tepat waktu' }, { left: '00:05', right: 'Lintas' }], 700);
  assert.ok(cols.left >= 50, 'left column fits the clock');
  assert.ok(cols.right >= 50, 'right column fits the note');
  assert.ok(cols.left <= 700 * 0.28 && cols.right <= 700 * 0.32, 'columns are bounded');
  assert.ok(cols.mid > 0);
  const huge = columns(measure, [{ left: 'X'.repeat(80), right: 'Y'.repeat(80) }], 700);
  assert.equal(huge.left, Math.round(700 * 0.28), 'a giant name cannot eat the whole card');

  // Row trimming keeps the ends and inserts exactly one summary row.
  const many = Array.from({ length: 30 }, (_, i) => ({ left: String(i), mid: 'S' + i, right: '' }));
  const trimmed = trimRows(many, 10);
  assert.equal(trimmed.rows.length, 10);
  assert.equal(trimmed.dropped, 21);
  assert.equal(trimmed.kept, 9, 'nine real rows plus one summary row');
  assert.equal(trimmed.rows.filter((r) => r.kind === 'more').length, 1);
  assert.equal(trimmed.rows[0].mid, 'S0', 'first rows kept');
  assert.equal(trimmed.rows[trimmed.rows.length - 1].mid, 'S29', 'last rows kept');
  assert.deepEqual(trimRows(many, 99).dropped, 0, 'no trimming when it fits');

  // A train card carries the schedule, the day offset and the disclaimer.
  const train = trainCardData({
    id: 'JAWA:1', no: '1', name: 'Argo Bromo', subcategory: 'Eksekutif', class: 'Eksekutif',
    relasi: 'SBI–GMR', km: 725, stop_count: 3, facultative: false, origin_name: 'Surabaya Pasarturi',
    dest_name: 'Gambir', stops: [
      { seq: 1, code: 'SBI', name: 'Surabaya Pasarturi', kind: 'start', dep: '08:15', day_dep: 0 },
      { seq: 2, code: 'SMT', name: 'Semarang Tawang', kind: 'stop', arr: '11:09', dep: '11:14', day_arr: 0, day_dep: 0 },
      { seq: 3, code: 'GMR', name: 'Gambir', kind: 'end', arr: '16:12', day_arr: 1 },
      { seq: 4, code: 'LW', name: 'Lw', kind: 'pass', dep: '17:00', day_dep: 0 },
    ],
  });
  assert.equal(train.title, 'KA 1 Argo Bromo');
  assert.equal(train.subtitle, 'Surabaya Pasarturi → Gambir');
  assert.equal(train.rows.length, 4);
  assert.equal(train.rows[0].left, '08:15', 'departure time');
  assert.equal(train.rows[1].left, '11:09–11:14', 'arrival/departure pair');
  assert.equal(train.rows[2].left, '16:12 (+1)', 'crosses midnight');
  assert.ok(train.rows[3].muted, 'pass stop is muted');
  assert.ok(train.rows[3].mid.includes('(LW)'));
  assert.ok(train.meta.some((m) => m.includes('725 km')));
  assert.ok(/bukan layanan resmi/.test(train.footer));

  // A journey card builds a stop-by-stop itinerary with the transfer row in the middle.
  const journey = journeyCardData({
    transfers: 1, duration_minutes: 290, dep: '08:00', arr: '12:50', day_arr: 0,
    legs: [
      { no: '2', name: 'Argo', from: { code: 'GMR', name: 'Gambir' }, to: { code: 'CN', name: 'Cirebon' }, dep: '08:00', arr: '11:00', day_arr: 0, duration_minutes: 180 },
      { no: '4', name: 'Ciremai', from: { code: 'CN', name: 'Cirebon' }, to: { code: 'SMT', name: 'Semarang Tawang' }, dep: '11:20', arr: '12:50', day_arr: 0, duration_minutes: 90 },
    ],
    transfer: { code: 'CN', name: 'Cirebon', wait_minutes: 20 },
  }, { from: { code: 'GMR', name: 'Gambir' }, to: { code: 'SMT', name: 'Semarang Tawang' }, minTransfer: 15, date: '2026-12-12' });

  assert.equal(journey.title, 'GMR → SMT');
  assert.equal(journey.rows.length, 4);
  assert.equal(journey.rows[0].right, 'KA 2 Argo');
  assert.ok(/Transit di Cirebon/.test(journey.rows[1].mid));
  assert.equal(journey.rows[1].right, 'tunggu 20 mnt');
  assert.equal(journey.rows[3].right, '', 'last leg ends at the destination');
  assert.ok(/Tiba di Semarang Tawang/.test(journey.rows[3].mid));
  assert.ok(journey.meta.includes('1 transit'));
  assert.ok(journey.meta.includes('4 j 50 mnt'));
  assert.ok(journey.meta.some((m) => /Desember/.test(m)), 'the date is rendered');
  assert.ok(/bukan layanan resmi/.test(journey.footer));

  console.log('PNG OK');
}

main().catch((e) => { console.error(e); process.exit(1); });
