// PNG export (Sesi 12): renders a shareable schedule card straight on a <canvas>, so it works with no
// extra dependency and no server round-trip. The layout maths (text wrapping, row trimming) are pure
// functions so they can be tested in Node; only the drawing half needs a browser.
//
// Two cards are produced today: a train's timetable (Detail KA) and one planned journey (Rencana).
// Both go through `drawCard`, which keeps the navy/slate look of the site and adds a clear
// "bukan layanan resmi" footer so an exported image is never mistaken for an official notice.
import { toast } from './ui.js';
import { slug, stamp } from './export.js';

const CARD_W = 1080;          // logical width; the canvas is rendered at 2x for crisp text
const PAD = 64;
const MAX_H = 4600;           // stop growing past this; extra rows are summarised instead
const ACCENT = 12;            // top band height

const PALETTE = {
  light: { bg: '#ffffff', ink: '#0b2545', text: '#16324f', muted: '#5b6f8c', line: '#e4eaf3', primary: '#0066cc', navy: '#0b2545' },
  dark: { bg: '#111d31', ink: '#eaf2ff', text: '#eaf2ff', muted: '#9db0cb', line: '#22304a', primary: '#4d9dff', navy: '#0a1a30' },
};

// ---- pure layout helpers -------------------------------------------------

// Greedy word wrap using a caller-supplied `measure(text)` (canvas measureText in the browser, a
// character-count stub in tests). Returns at most `maxLines` lines; the last line gets an ellipsis
// when the text still overflows.
export function wrapText(measure, text, maxWidth, maxLines = 2) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return [''];
  const words = s.split(' ');
  const lines = [];
  let i = 0;
  while (i < words.length && lines.length < maxLines) {
    let line = '';
    // A single word wider than the box still has to make progress, so it is taken unconditionally
    // when the line is empty.
    while (i < words.length) {
      const test = line ? line + ' ' + words[i] : words[i];
      if (line && measure(test) > maxWidth) break;
      line = test;
      i++;
      if (!line) break;
    }
    lines.push(line);
  }
  // Text left over: trim the final line until an ellipsis fits.
  if (i < words.length) {
    let last = lines[lines.length - 1] || '';
    const room = maxWidth - measure('…');
    while (last.length > 1 && measure(last) > room) last = last.slice(0, -1).replace(/\s+\S*$/, '');
    lines[lines.length - 1] = last + '…';
  }
  return lines.slice(0, maxLines);
}

// Column widths adapt to the widest left/right cell so a long station name never pushes the times
// off the card. Returns the three usable widths plus the row padding.
export function columns(measure, rows, width, { left = 190, right = 170, gap = 28, pad = 22 } = {}) {
  let lw = 0, rw = 0;
  for (const r of rows) {
    lw = Math.max(lw, measure(String(r.left || '')));
    rw = Math.max(rw, measure(String(r.right || '')));
  }
  const L = Math.min(Math.max(left, Math.ceil(lw) + 2), Math.round(width * 0.28));
  const R = Math.min(Math.max(right, Math.ceil(rw) + 2), Math.round(width * 0.32));
  const mid = Math.max(80, width - L - R - gap * 2 - pad);
  return { left: L, right: R, mid, gap, pad };
}

// Drop rows that would overflow the card, keeping the first/last visible and inserting a summary row.
export function trimRows(rows, maxRows) {
  if (rows.length <= maxRows) return { rows, kept: rows.length, dropped: 0 };
  const head = Math.ceil((maxRows - 1) / 2);
  const tail = maxRows - 1 - head;
  const dropped = rows.length - head - tail;
  const kept = [...rows.slice(0, head), { kind: 'more', left: '', mid: '… ' + dropped + ' baris lainnya tidak ditampilkan', right: '' }, ...rows.slice(rows.length - tail)];
  return { rows: kept, kept: kept.length - 1, dropped };
}

// Pretty day offset used when a time lands after midnight: "08:25 (+1)".
const daySuffix = (day) => (day > 0 ? ' (+' + day + ')' : '');
const fmtKm = (km) => (km == null ? null : (Number(km).toLocaleString('id-ID') + ' km'));

// ---- data builders (pure, tested) ---------------------------------------

// A train timetable card. `rows` is one entry per stop; `pass` stops keep their "lintas" note.
export function trainCardData(t) {
  const rows = (t.stops || []).map((s) => {
    const time = s.kind === 'pass'
      ? 'lintas ' + ((s.dep || s.arr || '') + daySuffix(s.day_dep ?? s.day_arr))
      : s.arr && s.dep && s.arr !== s.dep
        ? s.arr + daySuffix(s.day_arr) + '–' + s.dep + daySuffix(s.day_dep)
        : (s.dep || s.arr || '') + daySuffix(s.day_dep ?? s.day_arr);
    return {
      left: time.trim() || '—',
      mid: (s.name || s.code || '') + (s.code ? ' (' + s.code + ')' : ''),
      right: s.label || (s.kind === 'pass' ? 'Lintas' : ''),
      muted: s.kind === 'pass',
    };
  });
  const meta = [
    t.subcategory || t.category || null,
    t.class || null,
    t.relasi || null,
    t.km ? fmtKm(t.km) : null,
    t.stop_count != null ? t.stop_count + ' stasiun berhenti' : null,
    t.facultative ? 'Fakultatif' : 'Reguler',
  ].filter(Boolean);
  return {
    title: 'KA ' + t.no + ' ' + (t.name || ''),
    subtitle: (t.origin_name || '?') + ' → ' + (t.dest_name || '?'),
    meta,
    rows,
    footer: 'Jadwal pola harian GAPEKA 2026 · situs ini bukan layanan resmi PT KAI/Kemenhub · periksa kanal resmi sebelum bepergian.',
  };
}

// One planned journey (direct or with a single transfer) as a compact itinerary card.
export function journeyCardData(it, ctx) {
  const rows = [];
  const legs = it.legs || [];
  legs.forEach((leg, i) => {
    rows.push({
      left: leg.dep || '—',
      mid: (leg.from && leg.from.name ? leg.from.name : '') + (leg.from && leg.from.code ? ' (' + leg.from.code + ')' : ''),
      right: 'KA ' + (leg.no || '') + ' ' + (leg.name || ''),
      section: 'Naik',
    });
    if (i < legs.length - 1) {
      const tr = it.transfer;
      rows.push({
        left: leg.arr + daySuffix(leg.day_arr),
        mid: 'Transit di ' + (tr && tr.name ? tr.name : '') + (tr && tr.code ? ' (' + tr.code + ')' : ''),
        right: tr ? 'tunggu ' + tr.wait_minutes + ' mnt' : 'transit',
        kind: 'transfer',
      });
    } else {
      rows.push({
        left: leg.arr + daySuffix(leg.day_arr),
        mid: 'Tiba di ' + (leg.to && leg.to.name ? leg.to.name : '') + (leg.to && leg.to.code ? ' (' + leg.to.code + ')' : ''),
        right: '',
        kind: 'arrive',
      });
    }
  });
  const meta = [
    it.transfers === 0 ? 'Langsung' : '1 transit',
    it.duration_minutes != null ? fmtDur(it.duration_minutes) : null,
    ctx && ctx.minTransfer != null ? 'transit ≥ ' + ctx.minTransfer + ' mnt' : null,
    ctx && ctx.date ? new Date(ctx.date + 'T00:00:00').toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' }) : null,
  ].filter(Boolean);
  return {
    title: (ctx && ctx.from ? ctx.from.code : '') + ' → ' + (ctx && ctx.to ? ctx.to.code : ''),
    subtitle: (ctx && ctx.from ? ctx.from.name : '') + ' → ' + (ctx && ctx.to ? ctx.to.name : ''),
    meta,
    rows,
    footer: 'Pola jadwal GAPEKA 2026 · tanggal & hari operasi tidak tercantum di dokumen sumber · situs ini bukan layanan resmi PT KAI/Kemenhub.',
  };
}

const fmtDur = (min) => {
  const n = Math.max(0, Math.round(Number(min) || 0));
  const h = Math.floor(n / 60), m = n % 60;
  return h ? h + ' j ' + (m ? m + ' mnt' : '') : m + ' mnt';
};

// ---- drawing -------------------------------------------------------------

function font(size, weight = 400, family = 'body') {
  const head = '"Plus Jakarta Sans", "Inter", system-ui, sans-serif';
  const body = '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif';
  return weight + ' ' + size + 'px ' + (family === 'head' ? head : body);
}

// Lay out the card and draw it. Returns { canvas, width, height, rowsDropped }.
export async function drawCard(data) {
  const dark = document.documentElement.dataset.theme === 'dark';
  const c = dark ? PALETTE.dark : PALETTE.light;
  const dpr = 2;
  // The measuring canvas is separate so the final canvas can be sized from the measured layout.
  const probe = document.createElement('canvas').getContext('2d');

  const inner = CARD_W - PAD * 2;
  const titleLines = (() => { probe.font = font(46, 700, 'head'); return wrapText((s) => probe.measureText(s).width, data.title, inner, 2); })();
  const subLines = (() => { probe.font = font(30, 500); return wrapText((s) => probe.measureText(s).width, data.subtitle, inner, 2); })();
  const metaLines = (() => { probe.font = font(23, 500); return wrapText((s) => probe.measureText(s).width, (data.meta || []).join(' · '), inner, 2); })();
  // Reserve the route marker and its gutters up front, then let the column fitter divide everything
  // that is actually left over for text — otherwise the three text columns would total more than
  // the card is wide and the keterangan column would be pushed past the right edge.
  const MARK_GUTTER = 22;
  const cols = columns((s) => { probe.font = font(25, 500); return probe.measureText(s).width; },
    data.rows, inner - 2, { left: 190, right: 170, gap: 28 + MARK_GUTTER });
  cols.mid = Math.max(80, cols.mid - MARK_GUTTER);

  // Height budget: header + each row (wrapped mid text) + footer.
  const rowFont = font(25, 500);
  const rowHeights = data.rows.map((r) => {
    probe.font = rowFont;
    const midLines = wrapText((s) => probe.measureText(s).width, r.mid || '', cols.mid, 3);
    return Math.max(58, midLines.length * 30 + 26);
  });
  const head = ACCENT + PAD + titleLines.length * 54 + subLines.length * 38 + (metaLines.length ? 12 + metaLines.length * 30 : 0) + 34;
  const footerFont = font(21, 500);
  const footerLines = (() => { probe.font = footerFont; return wrapText((s) => probe.measureText(s).width, data.footer || '', inner, 3); })();
  const footerH = 26 + footerLines.length * 28;

  // Trim rows if the card would get unreasonably tall (phones with low memory).
  let rows = data.rows;
  let heights = rowHeights;
  let dropped = 0;
  const budget = MAX_H - head - footerH - 30;
  if (heights.reduce((a, b) => a + b, 0) > budget) {
    const avg = heights.reduce((a, b) => a + b, 0) / Math.max(1, heights.length);
    const maxRows = Math.max(4, Math.floor(budget / avg));
    const trimmed = trimRows(data.rows, maxRows);
    rows = trimmed.rows;
    dropped = trimmed.dropped;
    heights = rows.map((r) => (r.kind === 'more' ? 52 : Math.max(58, (() => { probe.font = rowFont; return wrapText((s) => probe.measureText(s).width, r.mid || '', cols.mid, 3).length; })() * 30 + 26)));
  }

  const height = Math.min(MAX_H, head + heights.reduce((a, b) => a + b, 0) + footerH);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.textBaseline = 'top';

  // Background + top accent band.
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, CARD_W, height);
  ctx.fillStyle = c.navy;
  ctx.fillRect(0, 0, CARD_W, ACCENT);

  let y = ACCENT + PAD;

  // Title (branded small eyebrow + big name).
  ctx.fillStyle = c.primary;
  ctx.font = font(22, 700, 'head');
  ctx.fillText('GAPEKA 2026', PAD, y);
  y += 30;
  ctx.fillStyle = c.ink;
  ctx.font = font(46, 700, 'head');
  for (const line of titleLines) { ctx.fillText(line, PAD, y); y += 54; }

  if (subLines[0]) {
    y += 2;
    ctx.fillStyle = c.text;
    ctx.font = font(30, 500);
    for (const line of subLines) { ctx.fillText(line, PAD, y); y += 38; }
  }
  if (metaLines[0]) {
    y += 12;
    ctx.fillStyle = c.muted;
    ctx.font = font(23, 500);
    for (const line of metaLines) { ctx.fillText(line, PAD, y); y += 30; }
  }
  y += 34;

  // Rows: a thin accent rule under a plain header, then per-row separators. Row markers draw the
  // route (start dot, stop dot, hollow dot for "lintas") so the card reads like a line diagram.
  ctx.fillStyle = c.muted;
  ctx.font = font(20, 700, 'head');
  ctx.fillText('JAM', PAD, y + 2);
  ctx.fillText('STASIUN / PERJALANAN', PAD + cols.left + 22, y + 2);
  ctx.textAlign = 'right';
  ctx.fillText('KETERANGAN', CARD_W - PAD, y + 2);
  ctx.textAlign = 'left';
  y += 40;
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, y - 0.5);
  ctx.lineTo(CARD_W - PAD, y - 0.5);
  ctx.stroke();
  y += 14;

  // The marker column sits between the clock and the station name: just right of the clock, with the
  // name starting a little further on.
  const markX = PAD + cols.left + 11;
  const midX = PAD + cols.left + MARK_GUTTER + 8;
  rows.forEach((r, i) => {
    if (r.kind === 'more') {
      ctx.fillStyle = c.muted;
      ctx.font = font(22, 500);
      ctx.fillText(r.mid, PAD, y + 8);
      y += 52;
      return;
    }
    const h = heights[i] || 58;
    const cy = y + 28;
    // Route marker: filled for the endpoints, ring for intermediate stops, hollow for pass-through.
    const first = i === 0, last = i === rows.length - 1 && !rows.some((x) => x.kind === 'more');
    ctx.beginPath();
    ctx.arc(markX, cy, first || last ? 5.5 : r.muted ? 4.5 : 5, 0, Math.PI * 2);
    if (first || last) { ctx.fillStyle = c.primary; ctx.fill(); }
    else if (r.muted) { ctx.strokeStyle = c.muted; ctx.lineWidth = 1.6; ctx.stroke(); }
    else { ctx.fillStyle = c.primary; ctx.fill(); }
    // A faint link to the next row makes the column read as one line.
    if (i < rows.length - 1) {
      ctx.strokeStyle = c.line;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(markX, cy + 7);
      ctx.lineTo(markX, y + h + 14);
      ctx.stroke();
    }
    ctx.font = rowFont;
    ctx.fillStyle = r.muted ? c.muted : c.primary;
    ctx.fillText(String(r.left || ''), PAD, y + 16);
    ctx.font = font(25, 600);
    ctx.fillStyle = r.muted ? c.muted : c.ink;
    const midLines = wrapText((s) => ctx.measureText(s).width, r.mid || '', cols.mid, 3);
    midLines.forEach((line, k) => ctx.fillText(line, midX, y + 14 + k * 30));
    if (r.right) {
      ctx.font = font(21, 500);
      ctx.fillStyle = c.muted;
      ctx.textAlign = 'right';
      ctx.fillText(String(r.right), CARD_W - PAD, y + 17);
      ctx.textAlign = 'left';
    }
    // Separator.
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, y + h - 0.5);
    ctx.lineTo(CARD_W - PAD, y + h - 0.5);
    ctx.stroke();
    y += h;
  });

  // Footer: source note + generated timestamp.
  y += 22;
  ctx.strokeStyle = c.line;
  ctx.beginPath();
  ctx.moveTo(PAD, y - 0.5);
  ctx.lineTo(CARD_W - PAD, y - 0.5);
  ctx.stroke();
  y += 12;
  ctx.fillStyle = c.muted;
  ctx.font = footerFont;
  footerLines.forEach((line, k) => ctx.fillText(line, PAD, y + k * 28));
  ctx.textAlign = 'right';
  ctx.fillStyle = c.muted;
  ctx.font = font(19, 500);
  ctx.fillText('Dibuat ' + new Date().toLocaleString('id-ID'), CARD_W - PAD, y);
  ctx.textAlign = 'left';

  return { canvas, width: CARD_W, height, rowsDropped: dropped };
}

// Canvas → Blob → download. A plain download keeps the flow identical on every browser (the site's
// CSP allows blob: images, which is all a download needs).
function toBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// Turn a data object into a PNG. Returns the filename or null on failure.
export async function exportPng(data, filename) {
  if (!document.createElement('canvas').getContext) { toast('Perangkat ini tidak mendukung ekspor gambar.', { kind: 'warn' }); return null; }
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch { /* fonts are optional */ }
  try {
    const { canvas, rowsDropped } = await drawCard(data);
    const blob = await toBlob(canvas);
    if (!blob) { toast('Gambar gagal dibuat. Coba lagi.', { kind: 'warn' }); return null; }
    const name = (filename || 'gapeka-' + stamp()).replace(/[^A-Za-z0-9._-]+/g, '-');
    saveBlob(blob, name);
    toast('Gambar disimpan sebagai ' + name + (rowsDropped ? ' (sebagian baris diringkas)' : ''));
    return name;
  } catch (e) {
    toast('Gambar gagal dibuat: ' + (e.message || 'kesalahan tidak dikenal'), { kind: 'warn' });
    return null;
  }
}

// A toolbar button matching the other export controls. The data is built per click so the card always
// reflects the moment it is made; the button is disabled meanwhile to prevent double downloads.
export function pngButton(makeData, filename, label = '🖼 PNG') {
  const btn = document.createElement('button');
  btn.className = 'btn ghost sm no-print';
  btn.type = 'button';
  btn.title = 'Unduh jadwal ini sebagai gambar PNG untuk dibagikan';
  btn.textContent = label;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    const was = btn.textContent;
    btn.textContent = 'Membuat gambar…';
    try { await exportPng(makeData(), typeof filename === 'function' ? filename() : filename); }
    finally { btn.disabled = false; btn.textContent = was; }
  });
  return btn;
}
