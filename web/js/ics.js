// Calendar (.ics) export and the plain-text "journey summary" shared by the copy button and the
// calendar description. Everything is generated on-device from the journeys already on screen.
//
// Times are written as *floating* local times (no "Z", no TZID) on purpose: GAPEKA is a daily pattern
// with no operating dates and no timezone per region, so the calendar shows the same clock time the
// timetable prints. The date is whatever the reader picked on the planner.
import { toast } from './ui.js';

const pad = (n) => String(n).padStart(2, '0');
const DAYS_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

// "175.5" -> "2 j 55 mnt" (rounded, Indonesian units).
export function fmtDur(min) {
  if (min == null || !Number.isFinite(min)) return '–';
  const m = Math.max(0, Math.round(min));
  if (m < 60) return m + ' mnt';
  const hours = Math.floor(m / 60), rest = m % 60;
  return rest ? hours + ' j ' + rest + ' mnt' : hours + ' jam';
}

export const isValidDate = (iso) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

// Move a calendar date by n days, keeping the same wall-clock time.
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
}

// "2026-12-10" + "07:45" -> "20261210T074500" (floating local time).
function stamp(iso, clock) {
  const [y, m, d] = iso.split('-').map(Number);
  const [hh, mm] = String(clock || '00:00').split(':').map(Number);
  return `${y}${pad(m)}${pad(d)}T${pad(hh)}${pad(mm)}00`;
}

// DTSTAMP must be UTC: "20261210T074500Z".
function utcStamp(d = new Date()) {
  return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate())
    + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
}

// RFC 5545 text escaping: backslash, semicolon, comma and newlines are significant in .ics values.
const esc = (v) => String(v == null ? '' : v)
  .replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// RFC 5545 line folding at 75 octets. Continuation lines start with a single space.
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let chunk = '', size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    // Continuation lines carry a leading space, so later chunks get one octet less room.
    const limit = out.length ? 74 : 75;
    if (size + n > limit) { out.push(chunk); chunk = ''; size = 0; }
    chunk += ch; size += n;
  }
  if (chunk) out.push(chunk);
  return out.join('\r\n ');
}

const hhmm = (t) => String(t || '00:00');

// UID must stay stable but must not contain characters that some calendar parsers reject ("", ":").
const uidSafe = (v) => String(v).replace(/[^A-Za-z0-9._@-]+/g, '-');

// Plain-text summary of a journey. Used by "Salin ringkasan" and as the calendar description, so the
// two never drift apart. `from`/`to` are the resolved { code, name } station objects.
export function summaryText(it, { from, to, minTransfer = 15 }) {
  const lines = [];
  lines.push(from.name + ' (' + from.code + ') → ' + to.name + ' (' + to.code + ')');
  lines.push('Berangkat ' + hhmm(it.dep) + ' · Tiba ' + hhmm(it.arr) + (it.day_arr > 0 ? ' (+' + it.day_arr + ')' : '')
    + ' · total ' + fmtDur(it.duration_minutes) + ' · ' + (it.transfers ? it.transfers + ' transit' : 'langsung'));
  lines.push('');
  it.legs.forEach((leg, i) => {
    lines.push((i + 1) + '. KA ' + leg.no + ' ' + leg.name
      + (leg.class ? ' (' + leg.class + ')' : '') + ' — '
      + hhmm(leg.dep) + ' ' + leg.from.code + ' → ' + hhmm(leg.arr) + (leg.day_arr > 0 ? ' (+' + leg.day_arr + ')' : '')
      + ' ' + leg.to.code + ' (' + fmtDur(leg.duration_minutes) + ')');
  });
  if (it.transfer) {
    const slack = it.transfer.wait_minutes - minTransfer;
    lines.push('Transit di ' + it.transfer.name + ' (' + it.transfer.code + ') — tunggu ' + fmtDur(it.transfer.wait_minutes)
      + (slack > 0 ? ' (longgar ' + fmtDur(slack) + ' di atas minimum ' + minTransfer + ' mnt)' : ''));
  }
  lines.push('');
  lines.push('Jadwal pola harian GAPEKA 2026; hari operasi dan tanggal tidak tercantum di dokumen sumber.');
  return lines.join('\n');
}

// One VEVENT for one journey. `uid` must be stable across re-exports so calendars update instead of
// duplicating: the itinerary id already encodes the trains and the transfer station.
function eventLines(it, { dateISO, from, to, minTransfer = 15 }) {
  const trains = it.legs.map((l) => 'KA ' + l.no + ' ' + l.name).join(' + ');
  const summary = trains + ': ' + from.code + ' → ' + to.code;
  const endISO = addDays(dateISO, it.day_arr || 0);
  const [y, m, d] = dateISO.split('-').map(Number);
  const weekday = DAYS_ID[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const desc = weekday + ', ' + dateISO + '\n\n' + summaryText(it, { from, to, minTransfer });
  return [
    'BEGIN:VEVENT',
    'UID:' + esc(uidSafe(it.id) + '-' + dateISO + '@gapeka.local'),
    'DTSTAMP:' + utcStamp(),
    'DTSTART:' + stamp(dateISO, it.dep),
    'DTEND:' + stamp(endISO, it.arr),
    'SUMMARY:' + esc(summary),
    'LOCATION:' + esc(from.name + ' (' + from.code + ')'),
    'DESCRIPTION:' + esc(desc),
    'CATEGORIES:' + esc('Perjalanan KA'),
    // A gentle reminder: be at the station three hours before departure.
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT3H',
    'DESCRIPTION:' + esc('Berangkat ' + it.dep + ' dari ' + from.name + ' — ' + summary),
    'END:VALARM',
    'END:VEVENT',
  ];
}

// Build a single VCALENDAR holding one event per journey.
export function buildIcs(items, { dateISO, from, to, minTransfer = 15 }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GAPEKA 2026//Rencana Perjalanan//ID',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:' + esc('GAPEKA 2026 — ' + from.code + ' ke ' + to.code),
    'X-WR-CALDESC:' + esc('Rencana perjalanan dari GAPEKA 2026. Jadwal pola harian, bukan layanan resmi.'),
  ];
  for (const it of items) lines.push(...eventLines(it, { dateISO, from, to, minTransfer }));
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function downloadIcs(filename, text) {
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const n = (text.match(/BEGIN:VEVENT/g) || []).length;
  toast(n + ' perjalanan diunduh sebagai ' + filename);
}

// Copy the plain-text summary, falling back to a prompt-free toast when the clipboard is unavailable.
export async function copySummary(it, stations) {
  const text = summaryText(it, stations);
  try {
    await navigator.clipboard.writeText(text);
    toast('Ringkasan perjalanan disalin.');
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.append(ta); ta.select();
      document.execCommand('copy'); ta.remove();
      toast('Ringkasan perjalanan disalin.');
    } catch { toast('Ringkasan tidak dapat disalin di perangkat ini.', { kind: 'warn' }); }
  }
}
