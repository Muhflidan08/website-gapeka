// Client-side CSV export + print helpers for schedule tables.
// Everything is generated from data already on screen, so exporting never hits the API again.
import { toast } from './ui.js';

// Prefix a formula-looking cell with an apostrophe, exactly like the server CSV writer, so that
// opening the file in a spreadsheet cannot execute a station name or note as a formula.
const RISKY = /^[=+\-@\t\r]/;

function cell(v) {
  if (v == null) return '';
  let s = String(v);
  if (RISKY.test(s)) s = "'" + s;
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// columns: [{ key, label }] — the label is the CSV header, the key reads the row object.
export function toCsv(columns, rows) {
  const lines = [columns.map((c) => cell(c.label)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => cell(typeof c.value === 'function' ? c.value(row) : row[c.key])).join(','));
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

export function downloadCsv(filename, columns, rows) {
  if (!rows.length) { toast('Tidak ada baris untuk diunduh.'); return; }
  const blob = new Blob([toCsv(columns, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(rows.length + ' baris diunduh sebagai ' + filename);
}

// A filename-safe slug: keep letters/digits, collapse everything else into single dashes.
export const slug = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'gapeka';

export const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate());
};

// Print the current document. Print CSS hides navigation, filters and action buttons.
export function printPage() { window.print(); }

// Printable schedule sheet: a hidden monochrome table that holds the full result set, so printing
// from the Jadwal page covers every page of results instead of just the visible one, in landscape.
// `title` lets other pages (e.g. the trip planner) reuse the same sheet with their own heading.
export async function printSchedule({ items, total, segment, rows, cols, title, meta }) {
  let all = items;
  if (total > items.length && typeof rows === 'function') { try { all = await rows(); } catch { /* print what we have */ } }
  const old = document.getElementById('print-sheet');
  if (old) old.remove();
  const route = segment && segment.from && segment.to ? segment.from.name + ' (' + segment.from.code + ') → ' + segment.to.name + ' (' + segment.to.code + ')' : '';
  const info = meta || [route, segment && segment.dep_after ? 'Berangkat ≥ ' + segment.dep_after : '', all.length + ' perjalanan'].filter(Boolean).join(' · ');
  const table = document.createElement('table');
  table.className = 'print-table';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  for (const label of cols.map((c) => c.label)) { const th = document.createElement('th'); th.textContent = label; hr.append(th); }
  thead.append(hr); table.append(thead);
  const tbody = document.createElement('tbody');
  for (const r of all) {
    const tr = document.createElement('tr');
    for (const c of cols) {
      const td = document.createElement('td');
      const v = typeof c.value === 'function' ? c.value(r) : r[c.key];
      td.textContent = v == null ? '' : String(v);
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  const sheet = document.createElement('section');
  sheet.id = 'print-sheet';
  const h1 = document.createElement('h1'); h1.textContent = title || 'Jadwal Kereta Api — GAPEKA 2026';
  const p = document.createElement('p'); p.className = 'print-meta'; p.textContent = info + ' · dicetak ' + new Date().toLocaleString('id-ID');
  const note = document.createElement('p'); note.className = 'print-meta print-note';
  note.textContent = 'Sumber: GAPEKA 2026 (KP-DJKA 116–119/2026) · situs ini bukan layanan resmi PT KAI/Kemenhub · jadwal statis, bukan pelacakan langsung.';
  sheet.append(h1, p, table, note);
  document.body.append(sheet);
  // Landscape fits the schedule columns on paper; the style element is removed with the sheet.
  const style = document.createElement('style');
  style.textContent = "@page{size:A4 landscape;margin:10mm}";
  sheet.append(style);
  const cleanup = () => { sheet.remove(); window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  printPage();
  setTimeout(cleanup, 60000); // fallback for browsers that never fire afterprint
}
