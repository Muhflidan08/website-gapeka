// Side-by-side comparison of up to four trains. Data comes from the normal GET /api/trains/:id
// endpoint (one call per train, run in parallel), so nothing new is needed on the server. The page
// is driven by ?ids=… in the URL, which makes a comparison shareable/bookmarkable.
import { api } from '../api.js';
import { h, clear, put, setTitle, skeleton, errorBox, crumbs, timeText, trainHref, stationHref, CAT, toast } from '../ui.js';
import { picks, removePick, clearPicks } from '../compare.js';
import { openShare } from '../share.js';

const MAX = 4;

export default async function compare(main, _p, alive) {
  setTitle('Bandingkan KA');
  const raw = new URLSearchParams(location.hash.split('?')[1] || '');
  const want = (raw.get('ids') || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, MAX);
  // No ?ids=: fall back to the local shortlist so opening the page from the bar always works.
  const picked = want.length ? want.map((id) => ({ id })) : picks();
  const ids = picked.map((x) => x.id);

  const box = h('div', { class: 'wrap min-h' }); main.append(box);
  const headSlot = h('div', {}), body = h('div', {});
  put(box, crumbs({ label: 'Beranda', href: '#/' }, { label: 'Jadwal', href: '#/jadwal' }, { label: 'Bandingkan KA' }), headSlot, body);

  if (!ids.length) {
    headSlot.append(h('div', { class: 'page-h' }, h('h1', {}, 'Bandingkan KA'),
      h('p', {}, 'Pilih hingga ' + MAX + ' perjalanan dari daftar jadwal, lalu bandingkan jam, rute, dan stasiun berhentinya di satu layar.')));
    body.append(h('div', { class: 'empty' }, h('p', { text: 'Belum ada KA yang dipilih.' }),
      h('a', { class: 'btn', href: '#/jadwal' }, 'Ke daftar jadwal')));
    return;
  }

  body.append(skeleton(4));
  let trains;
  try {
    trains = await Promise.all(ids.map((id) => api('/trains/' + encodeURIComponent(id))));
  } catch (e) {
    clear(body).append(errorBox(e, () => location.reload()));
    return;
  }
  if (!alive()) return;
  trains = trains.filter(Boolean);
  if (!trains.length) { clear(body).append(errorBox({ message: 'Data KA tidak dapat dimuat.' })); return; }
  clear(body);

  const dep = (t) => t.dep || '–';
  const arr = (t) => t.arr || '–';

  // ---- summary cards
  const card = (t, i) => h('div', { class: 'card cmp-card' },
    h('div', { class: 'cmp-card-h' },
      h('span', { class: 'cmp-card-no' }, t.no || 'KA'),
      h('a', { class: 'cmp-card-name', href: trainHref(t.id) }, t.name || ''),
      h('button', {
        class: 'cmp-card-x', type: 'button', 'aria-label': 'Hapus ' + (t.name || t.no) + ' dari perbandingan',
        title: 'Hapus dari perbandingan', onclick: () => { removePick(t.id); const rest = ids.filter((x) => x !== t.id); location.hash = rest.length ? '#/bandingkan?ids=' + encodeURIComponent(rest.join(',')) : '#/bandingkan'; },
      }, '×')),
    h('div', { class: 'chips', style: 'margin:.45rem 0 .7rem' },
      h('span', { class: 'badge cat' }, CAT[t.category] || t.category),
      t.class ? h('span', { class: 'badge' }, t.class) : null,
      t.facultative ? h('span', { class: 'badge fak' }, 'Fakultatif') : null),
    h('dl', { class: 'kv cmp-kv' },
      h('div', {}, h('dt', {}, 'Relasi'), h('dd', {}, (t.origin_name || '?') + ' → ' + (t.dest_name || '?'))),
      h('div', {}, h('dt', {}, 'Berangkat'), h('dd', { class: 'cmp-time' }, dep(t))),
      h('div', {}, h('dt', {}, 'Tiba'), h('dd', { class: 'cmp-time' }, arr(t))),
      h('div', {}, h('dt', {}, 'Durasi'), h('dd', {}, duration(t) || '–')),
      h('div', {}, h('dt', {}, 'Jarak'), h('dd', {}, t.km ? t.km + ' km' : '–')),
      h('div', {}, h('dt', {}, 'Stasiun berhenti'), h('dd', {}, String(t.stop_count))),
      h('div', {}, h('dt', {}, 'Penyelenggara'), h('dd', {}, t.operator || 'Tidak tercantum'))));

  const grid = h('div', { class: 'cmp-cards', style: '--cmp-n:' + trains.length }, trains.map(card));

  // ---- merged stop table
  // Stations are keyed by code; each train contributes either a stop (arr/dep) or a pass time.
  const rows = [];
  const index = new Map();
  trains.forEach((t, ci) => {
    t.stops.forEach((s) => {
      let r = index.get(s.code);
      if (!r) { r = { code: s.code, name: s.name || s.code, cells: new Array(trains.length).fill(null) }; index.set(s.code, r); rows.push(r); }
      r.cells[ci] = { arr: s.arr, day_arr: s.day_arr, dep: s.dep, day_dep: s.day_dep, kind: s.kind };
    });
  });
  // Order rows by the first train's own stop order, then append stations only the others use.
  const order = new Map(trains[0].stops.map((s, i) => [s.code, i]));
  rows.sort((a, b) => {
    const ai = order.has(a.code) ? order.get(a.code) : Infinity, bi = order.has(b.code) ? order.get(b.code) : Infinity;
    if (ai !== bi) return ai - bi;
    return 0;
  });

  const cellText = (c) => {
    if (!c) return null;
    if (c.kind === 'pass') return h('span', { class: 'cmp-pass' }, 'lintas ' + timeText(c.dep || c.arr, c.day_dep ?? c.day_arr));
    if (c.dep && c.arr) return h('span', {}, timeText(c.arr, c.day_arr) + '–', h('b', {}, timeText(c.dep, c.day_dep)));
    if (c.dep) return h('b', {}, timeText(c.dep, c.day_dep));
    if (c.arr) return h('b', {}, timeText(c.arr, c.day_arr));
    return null;
  };

  const table = h('div', { class: 'tw cmp-tw' }, h('table', { class: 'cmp-table' },
    h('thead', {}, h('tr', {},
      h('th', { scope: 'col' }, 'Stasiun'),
      trains.map((t) => h('th', { scope: 'col' }, h('span', { class: 'cmp-th-no' }, t.no || 'KA'), h('span', { class: 'cmp-th-name' }, t.name || ''))))),
    h('tbody', {}, rows.map((r) => {
      const used = r.cells.filter(Boolean).length;
      return h('tr', { class: used > 1 ? 'cmp-shared' : '' },
        h('td', {}, h('a', { href: stationHref(r.code) }, r.name), h('span', { class: 'muted small' }, ' ' + r.code)),
        r.cells.map((c) => h('td', { class: 'cmp-td' }, cellText(c) || h('span', { class: 'muted cmp-none' }, '—'))));
    }))));

  // Shared stations are the likely transfer/compare points: show the count above the table.
  const shared = rows.filter((r) => r.cells.filter(Boolean).length > 1).length;

  const toolbar = h('div', { class: 'row no-print', style: 'margin:0 0 1rem' },
    h('button', { class: 'btn', type: 'button', onclick: () => openShare({ title: 'Bandingkan KA — GAPEKA 2026', text: 'Perbandingan ' + trains.length + ' KA' }) }, '🔗 Bagikan perbandingan'),
    h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { clearPicks(); location.hash = '#/jadwal'; } }, 'Kosongkan pilihan'));

  headSlot.append(h('div', { class: 'page-h' },
    h('h1', {}, 'Bandingkan KA'),
    h('p', {}, trains.length + ' perjalanan dibandingkan berdampingan. ' + (shared ? shared + ' stasiun sama-sama dilewati.' : 'Tidak ada stasiun yang sama-sama dilewati.'))));

  body.append(toolbar, grid,
    h('h2', { class: 'cmp-sec-h' }, 'Jadwal per stasiun'),
    h('p', { class: 'small muted', style: 'margin:.2rem 0 .8rem' }, 'Baris berlatar disorot bila lebih dari satu KA melewati stasiun tersebut. “lintas” berarti KA hanya melintas tanpa berhenti (mayoritas hanya tercantum untuk Jawa).'),
    table,
    h('p', { class: 'small muted', style: 'margin-top:.8rem' }, 'Jam adalah pola harian GAPEKA. Tanggal dan hari operasi tidak tercantum di dokumen sumber.'));
}

// Whole-journey duration from the first departure to the last arrival, in minutes.
function duration(t) {
  const stops = t.stops || [];
  const first = stops.find((s) => s.dep), last = [...stops].reverse().find((s) => s.arr);
  if (!first || !last) return null;
  const m = (x) => { const [a, b] = x.split(':'); return +a * 60 + +b; };
  const total = m(last.arr) - m(first.dep) + 1440 * ((last.day_arr || 0) - (first.day_dep || 0));
  if (!(total >= 0)) return null;
  const hh = Math.floor(total / 60), mm = total % 60;
  return hh ? hh + ' j ' + mm + ' mnt' : mm + ' mnt';
}
