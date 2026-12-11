const assert = require('assert');

// Pure helpers for the station schedule list; ES module, so dynamic import().
async function main() {
  const { paginate, pageCount, pageOf, PER_PAGE } = await import('../../web/js/paginate.js');

  assert.deepEqual(PER_PAGE, [10, 25, 50], 'page sizes offered in the UI');

  // pageCount: empty list still reports one page so the UI never shows "Halaman 1 dari 0".
  assert.equal(pageCount(0, 10), 1);
  assert.equal(pageCount(1, 10), 1);
  assert.equal(pageCount(10, 10), 1);
  assert.equal(pageCount(11, 10), 2);
  assert.equal(pageCount(100, 25), 4);
  assert.equal(pageCount(101, 25), 5);

  const items = Array.from({ length: 37 }, (_, i) => i + 1);

  // First page: 10 rows, page 1 of 4, total preserved.
  const p1 = paginate(items, 1, 10);
  assert.deepEqual(p1.items, items.slice(0, 10));
  assert.equal(p1.page, 1);
  assert.equal(p1.pages, 4);
  assert.equal(p1.total, 37);
  assert.equal(p1.per_page, 10);

  // Last page holds the remainder (7 rows).
  const p4 = paginate(items, 4, 10);
  assert.deepEqual(p4.items, items.slice(30, 40));
  assert.equal(p4.items.length, 7);

  // Out-of-range pages are clamped instead of returning an empty slice.
  assert.equal(paginate(items, 0, 10).page, 1);
  assert.equal(paginate(items, 99, 10).page, 4);
  assert.deepEqual(paginate(items, 99, 10).items, items.slice(30, 40));
  assert.equal(paginate(items, -5, 10).page, 1);
  assert.equal(paginate(items, NaN, 10).page, 1);

  // Alternate page sizes.
  assert.equal(paginate(items, 2, 25).items.length, 12);
  assert.equal(paginate(items, 1, 50).items.length, 37);
  assert.equal(paginate(items, 1, 50).pages, 1);

  // Size 0 / negative / junk is coerced to 1 rather than dividing by zero.
  assert.equal(paginate(items, 1, 0).per_page, 1);
  assert.equal(paginate(items, 1, 0).items.length, 1);
  assert.equal(paginate(items, 1, -3).per_page, 1);

  // Empty list: a single empty page, no crash.
  const empty = paginate([], 1, 10);
  assert.deepEqual(empty.items, []);
  assert.equal(empty.pages, 1);
  assert.equal(empty.total, 0);

  // Non-array input is treated as an empty list.
  assert.deepEqual(paginate(null, 1, 10).items, []);

  // pageOf is the clamp helper on its own.
  assert.equal(pageOf(37, 10, 3), 3);
  assert.equal(pageOf(37, 10, 9), 4);

  console.log('PAGINATION OK');
}

main().catch((e) => { console.error(e); process.exit(1); });
