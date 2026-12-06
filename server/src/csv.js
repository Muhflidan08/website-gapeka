// Minimal RFC 4180 CSV reader/writer. Cells that start with = + - @ are prefixed with ' on export so that
// spreadsheets do not execute them as formulas (CSV injection); the prefix is removed again on import.
const DANGEROUS = /^[=+\-@\t\r]/;
function parse(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const first = text.split(/\r?\n/, 1)[0] || '';
  const count = (c) => first.split(c).length - 1;
  const delim = count(';') > count(',') && count(';') >= count('\t') ? ';' : count('\t') > count(',') ? '\t' : ',';
  const rows = []; let row = [], cell = '', q = false, i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === '"' && cell === '') { q = true; i++; continue; }
    if (ch === delim) { row.push(cell); cell = ''; i++; continue; }
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
    cell += ch; i++;
    if (rows.length > 200000) throw new Error('Terlalu banyak baris.');
  }
  if (q) throw new Error('Tanda kutip tidak tertutup.');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
const unescapeCell = (s) => (/^'[=+\-@]/.test(s) ? s.slice(1) : s);
function toObjects(rows) {
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r, i) => { const o = { __row: i + 2 }; head.forEach((h, k) => { if (h) o[h] = unescapeCell((r[k] ?? '').trim()); }); return o; });
}
function cell(v) {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'boolean' ? (v ? '1' : '0') : String(v);
  if (typeof v === 'string' && DANGEROUS.test(s)) s = "'" + s;
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const stringify = (columns, rows) => '\ufeff' + [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
module.exports = { parse, toObjects, stringify };
