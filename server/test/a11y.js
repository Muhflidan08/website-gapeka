const assert = require('assert');

// Accessibility helpers (Sesi 13). The spoken forms are pure strings, so Node can check the exact
// wording without a DOM: a crossing-midnight time must never be announced as a bare "+1", and a
// missing time must say so instead of reading as a dash.
async function main() {
  const { spokenTime, dayWord, focusMain, announce } = await import('../../web/js/a11y.js');

  // Day markers: the written "+1" becomes a spoken phrase.
  assert.equal(spokenTime('08:15', 0), '08:15');
  assert.equal(spokenTime('08:15', 1), '08:15 hari berikutnya');
  assert.equal(spokenTime('23:59', 2), '23:59 hari berikutnya');
  assert.equal(spokenTime('08:15', undefined), '08:15', 'missing day is same-day');
  assert.equal(spokenTime('08:15', '1'), '08:15 hari berikutnya', 'string day is honoured');
  assert.equal(spokenTime(null, 1), 'jam tidak tercantum', 'no time is stated plainly');
  assert.equal(spokenTime('', 0), 'jam tidak tercantum');
  assert.ok(!spokenTime('08:15', 1).includes('+'), 'no raw plus sign reaches the reader');

  // The suffix-only variant used by markup that already prints the clock.
  assert.equal(dayWord(0), '');
  assert.equal(dayWord(undefined), '');
  assert.equal(dayWord(1), ' hari berikutnya');
  assert.equal(dayWord('2'), ' hari berikutnya');

  // DOM half must be a no-op, not a throw, when nothing is mounted (SSR-ish / early boot).
  assert.doesNotThrow(() => focusMain(null));
  assert.doesNotThrow(() => announce('halo'));
  assert.doesNotThrow(() => focusMain({ querySelector: () => null, hasAttribute: () => false, setAttribute() {}, focus() {} }));

  console.log('A11Y OK');
}

main().catch((e) => { console.error(e); process.exit(1); });
