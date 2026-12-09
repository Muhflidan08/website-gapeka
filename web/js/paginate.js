// Pure helpers for the station schedule list. Kept dependency-free so they can be unit-tested
// without a DOM. Pages are 1-based; the requested page is clamped into range.
export const PER_PAGE = [10, 25, 50];

export function pageCount(total, size) {
  const n = Math.max(0, Math.floor(Number(total) || 0));
  const s = Math.max(1, Math.floor(Number(size) || 1));
  return Math.max(1, Math.ceil(n / s));
}

export function pageOf(total, size, page) {
  const pages = pageCount(total, size);
  const p = Math.floor(Number(page) || 1);
  return Math.min(Math.max(1, p), pages);
}

export function paginate(items, page, size) {
  const list = Array.isArray(items) ? items : [];
  const pages = pageCount(list.length, size);
  const p = pageOf(list.length, size, page);
  const s = Math.max(1, Math.floor(Number(size) || 1));
  const start = (p - 1) * s;
  return { items: list.slice(start, start + s), page: p, pages, total: list.length, per_page: s };
}
