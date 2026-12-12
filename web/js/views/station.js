import { api } from '../api.js';
import { favButton } from '../session.js';
import { h, clear, put, setTitle, skeleton, errorBox, crumbs, trainHref, time, debounce } from '../ui.js';
import { downloadCsv, printPage, slug, stamp } from '../export.js';
import { shareButton } from '../share.js';
import { fieldReportCard } from '../fieldreport.js';
import { crossingCard } from '../crossings.js';
import { upcoming, nextDepartures, waitLabel, WINDOW_MIN } from '../departures.js';
import { paginate, PER_PAGE } from '../paginate.js';
import { get as getPref, set as setPref, has as hasPref } from '../prefs.js';
import { addRecent } from '../recent.js';
import { headerActions } from '../actions.js';

// The paginated schedule list only applies to phones; tablet/desktop keep one continuous list.
const MOBILE = () => matchMedia('(max-width:767px)').matches;
const DEFAULT_PER_PAGE = 10;
// One resize listener at a time: a new station visit replaces the previous one.
let stationResize = null;

export default async function station(main, code, alive) {
  const box = h('div', { class: 'wrap min-h' }); main.append(box); box.append(skeleton(4));
  let withDinas = false, filter = '', data;
  // Mobile-only pagination state. `perPage` is remembered across visits in this session.
  let page = 1;
  // The station list keeps its own 10-row default on phones until the user makes an explicit
  // choice in Pengaturan (or here); that choice is shared through prefs.
  let perPage = hasPref('perPage') ? Number(getPref('perPage')) : DEFAULT_PER_PAGE;
  if (!PER_PAGE.includes(perPage)) perPage = DEFAULT_PER_PAGE;
  const body = h('div', {});
  const pagerSlot = h('div', { class: 'no-print' });
  async function load() {
    clear(body).append(skeleton(5));
    try { data = await api('/stations/' + encodeURIComponent(code), { dinas: withDinas ? 1 : '' }); } catch (e) { clear(body).append(e.status === 404 ? h('div', { class: 'empty' }, h('h2', { text: 'Stasiun tidak ditemukan' })) : errorBox(e, load)); return; }
    if (!alive()) return; page = 1; draw();
  }
  // All boarding rows across category groups, used by the "next departures" panel.
  const boardingRows = () => (data ? data.groups.flatMap((g) => g.berhenti) : []);
  function entry(x, pass, mins) {
    const timeCell = pass ? h('div', { class: 'times' }, 'lintas ', time(x.waktu_lintas)) : x.kind === 'start' ? h('div', { class: 'times' }, 'Berangkat ', time(x.dep, x.day_dep)) : x.kind === 'end' ? h('div', { class: 'times' }, 'Tiba ', time(x.arr, x.day_arr)) : x.arr || x.dep ? h('div', { class: 'times' }, time(x.arr, x.day_arr), ' / ', time(x.dep, x.day_dep)) : h('div', { class: 'times muted small' }, 'jam tidak dicantumkan');
    return h('a', { class: 'item' + (mins != null ? ' soon' : ''), href: trainHref(x.train_id) }, h('span', { class: 'no' }, x.no), h('div', {}, h('strong', {}, x.name), x.facultative ? h('span', { class: 'badge fak', style: 'margin-left:.4rem' }, 'Fakultatif') : null, h('div', { class: 'small muted' }, (x.relasi || '') + ' · ' + x.label), mins != null ? h('div', { class: 'soon-tag' }, '⏱ Berangkat ' + waitLabel(mins)) : null), timeCell);
  }
  // Flattened rows for the CSV: one row per train, with its own boarding/alighting times here.
  const csvRows = () => {
    if (!data) return [];
    const out = [];
    data.groups.forEach((g) => {
      [['berhenti', g.berhenti], ['melintas', g.melintas]].forEach(([mode, arr]) => arr.forEach((x) => out.push({
        stasiun_kode: data.station.code, stasiun_nama: data.station.name || '',
        kategori: g.name, no_ka: x.no, nama_ka: x.name, relasi: x.relasi || '', kelas: x.class || '',
        fakultatif: x.facultative ? 'ya' : 'tidak',
        jenis: mode, keterangan: x.label || '',
        datang: x.arr || '', hari_datang: x.day_arr ?? '', berangkat: x.dep || '', hari_berangkat: x.day_dep ?? '',
        melintas: x.waktu_lintas || '', catatan: x.note || '',
      })));
    });
    return out;
  };
  const exportBtn = () => h('button', {
    class: 'btn ghost sm', type: 'button',
    onclick: () => downloadCsv('stasiun-' + slug(data.station.code) + '-' + stamp() + '.csv', [
      { key: 'stasiun_kode', label: 'stasiun_kode' }, { key: 'stasiun_nama', label: 'stasiun_nama' },
      { key: 'kategori', label: 'kategori' }, { key: 'no_ka', label: 'no_ka' }, { key: 'nama_ka', label: 'nama_ka' },
      { key: 'relasi', label: 'relasi' }, { key: 'kelas', label: 'kelas' }, { key: 'fakultatif', label: 'fakultatif' },
      { key: 'jenis', label: 'jenis' }, { key: 'keterangan', label: 'keterangan' },
      { key: 'datang', label: 'datang' }, { key: 'hari_datang', label: 'hari_datang' },
      { key: 'berangkat', label: 'berangkat' }, { key: 'hari_berangkat', label: 'hari_berangkat' },
      { key: 'melintas', label: 'melintas' }, { key: 'catatan', label: 'catatan' },
    ], csvRows()),
  }, '⬇ Ekspor CSV');
  function draw() {
    const s = data.station; setTitle('Stasiun ' + s.name);
    const match = (x) => !filter || (x.name + ' ' + x.no + ' ' + (x.relasi || '')).toLowerCase().includes(filter);
    // Recomputed on every draw so the countdown stays honest when the user filters or reloads.
    const soon = new Map(upcoming(boardingRows()).map((x) => [x.row.train_id + '|' + x.row.no + '|' + x.row.dep, x.mins]));
    const minsOf = (x) => soon.get(x.train_id + '|' + x.no + '|' + x.dep);
    // Filter the whole dataset first, then paginate — so search/filter spans every train even
    // when only a page is visible.
    const flat = [];
    const counts = new Map();
    data.groups.forEach((g) => {
      const b = g.berhenti.filter(match), p = g.melintas.filter(match);
      if (!b.length && !p.length) return;
      counts.set(g, b.length + p.length);
      b.forEach((x) => flat.push({ g, x, pass: false }));
      p.forEach((x) => flat.push({ g, x, pass: true }));
    });
    clear(body);
    if (!flat.length) {
      put(body, h('div', { class: 'empty' }, h('p', { text: 'Tidak ada KA yang cocok.' })));
      clear(pagerSlot);
      return;
    }
    const mobile = MOBILE();
    const pd = mobile ? paginate(flat, page, perPage) : { items: flat, page: 1, pages: 1, total: flat.length };
    page = pd.page;
    // Group the current page's rows back into their sections, preserving order.
    const pageGroups = [];
    pd.items.forEach(({ g, x, pass }) => {
      let last = pageGroups[pageGroups.length - 1];
      if (!last || last.g !== g) { last = { g, berhenti: [], melintas: [] }; pageGroups.push(last); }
      (pass ? last.melintas : last.berhenti).push(x);
    });
    pageGroups.forEach(({ g, berhenti: b, melintas: p }) => {
      body.append(h('section', { class: 'group' }, h('h2', {}, g.name, h('span', { class: 'badge' }, String(counts.get(g)))),
        b.length ? h('div', { class: 'list' }, b.map((x) => entry(x, false, minsOf(x)))) : null,
        p.length ? h('div', {}, h('h3', { style: 'margin:1.2rem 0 .6rem' }, 'Hanya melintas'), h('div', { class: 'list' }, p.map((x) => entry(x, true)))) : null));
    });
    clear(pagerSlot);
    if (mobile) { body.append(pagerSlot); drawPager(pd); } else { pagerSlot.remove(); }
  }
  // Touch-friendly pager shown below the list on phones only.
  function drawPager(pd) {
    // The page-size selector stays visible on phones even for short lists; the prev/next
    // controls only appear when there is more than one page.
    if (!pd) return;
    const prev = h('button', { class: 'btn ghost sm', type: 'button', disabled: pd.page <= 1, 'aria-label': 'Halaman sebelumnya' }, '‹ Sebelumnya');
    const next = h('button', { class: 'btn ghost sm', type: 'button', disabled: pd.page >= pd.pages, 'aria-label': 'Halaman berikutnya' }, 'Berikutnya ›');
    prev.onclick = () => { if (pd.page > 1) { page = pd.page - 1; draw(); scrollToList(); } };
    next.onclick = () => { if (pd.page < pd.pages) { page = pd.page + 1; draw(); scrollToList(); } };
    const sel = h('select', { class: 'per-page-size', 'aria-label': 'Jumlah jadwal per halaman' },
      PER_PAGE.map((n) => h('option', { value: n, selected: n === pd.per_page }, n + ' / halaman')));
    sel.onchange = () => {
      perPage = Number(sel.value) || DEFAULT_PER_PAGE;
      setPref('perPage', perPage);
      page = 1; draw(); scrollToList();
    };
    // The page controls are only useful when there is more than one page, but the page-size
    // selector stays visible on phones so the user can widen the list at any time.
    const nav = pd.pages > 1
      ? [prev, h('span', { class: 'pg-info' }, 'Halaman ' + pd.page + ' dari ' + pd.pages), next]
      : [];
    put(pagerSlot, h('div', { class: 'pager', role: 'navigation', 'aria-label': 'Navigasi halaman jadwal' },
      ...nav, h('label', { class: 'per-page' }, sel),
      h('span', { class: 'pg-info' }, pd.total + ' jadwal')));
  }
  // Keep the list heading in view after a page change so the user does not lose context.
  const scrollToList = () => {
    try { const el = body.querySelector('.group'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch { /* ignore */ }
  };
  // Redraw when the viewport crosses the phone breakpoint so the list switches between
  // paginated (mobile) and continuous (desktop) without leaving a stale pager behind.
  let wasMobile = MOBILE();
  const onResize = debounce(() => {
    if (!alive() || !data) return;
    const m = MOBILE();
    if (m === wasMobile) return;
    wasMobile = m;
    if (m) page = 1;
    draw();
  }, 150);
  if (stationResize) removeEventListener('resize', stationResize);
  stationResize = onResize;
  addEventListener('resize', onResize);
  // Compact "next departures" card above the list. The 60-minute window is the highlight, but the
  // panel keeps listing later trains for the next 24 hours so it never looks empty after the last one.
  const nextPanel = () => {
    const list = nextDepartures(boardingRows(), new Date(), 6);
    const head = h('div', { class: 'nd-head' }, h('span', { class: 'nd-ic', 'aria-hidden': 'true' }, '🕒'),
      h('div', {}, h('b', {}, 'KA berikutnya dari ' + (data.station.name || data.station.code)),
        h('div', { class: 'small muted' }, 'Perkiraan dari jam perangkat Anda, bukan pelacakan langsung.')));
    if (!list.length) {
      return h('div', { class: 'next-dep empty-next' }, head,
        h('div', { class: 'small muted' }, 'Jadwal berikutnya tidak ditemukan dalam 24 jam ke depan.'));
    }
    return h('div', { class: 'next-dep' }, head,
      h('div', { class: 'nd-list' }, list.map(({ row, mins, tomorrow }) => h('a', { class: 'nd-item', href: trainHref(row.train_id) },
        h('span', { class: 'nd-time' }, row.dep),
        h('span', { class: 'nd-name' }, h('b', {}, row.no), ' ' + row.name,
          tomorrow ? h('span', { class: 'badge', style: 'margin-left:.4rem' }, 'besok') : null),
        h('span', { class: mins <= WINDOW_MIN ? 'badge ok' : 'badge' }, waitLabel(mins))))),
      h('div', { class: 'row no-print', style: 'margin-top:.2rem' },
        h('a', { class: 'btn ghost sm', href: '#/rencana?from=' + encodeURIComponent(data.station.code) }, '🧭 Rencana perjalanan dari sini')));
  };
  const render = () => {
    const s = data.station;
    addRecent({ type: 'station', code: s.code, name: s.name || s.code, area: s.area_name || '' });
    put(clear(box), crumbs({ label: 'Beranda', href: '#/' }, { label: 'Stasiun', href: '#/stasiun' }, { label: s.name || s.code }),
      h('div', { class: 'page-h row between station-h' },
        h('div', { style: 'min-width:0' },
          h('h1', { style: 'margin:0' }, 'Stasiun ' + (s.name || s.code), ' ', h('span', { class: 'badge cat', style: 'font-size:.85rem;vertical-align:middle' }, s.code)),
          h('p', {}, [s.area_name || 'Belum tercantum di sumber', s.kab_kota, s.provinsi].filter(Boolean).join(' · '))),
        headerActions([
          shareButton({ title: 'Stasiun ' + (s.name || s.code) + ' — GAPEKA 2026', text: 'Jadwal kereta di Stasiun ' + (s.name || s.code) }),
          favButton('station', s.code, { inline: true, name: s.name }),
        ], [
          exportBtn(), h('button', { class: 'btn ghost sm', type: 'button', onclick: printPage }, '🖨 Cetak'),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => history.length > 1 ? history.back() : (location.hash = '#/stasiun') }, '← Kembali'),
        ])),
      h('div', { class: 'grid g4', style: 'margin-top:.4rem' },
        h('div', { class: 'card stat-card' }, h('div', { class: 'small muted' }, 'Total perjalanan KA'), h('div', { class: 'stat' }, String(data.total_trains))),
        h('div', { class: 'card stat-card' }, h('div', { class: 'small muted' }, 'DAOP / DIVRE'), h('div', { style: 'font-weight:600;margin-top:.5rem' }, s.area_name || 'Belum tercantum')),
        h('div', { class: 'card stat-card' }, h('div', { class: 'small muted' }, 'Kabupaten/Kota'), h('div', { style: 'font-weight:600;margin-top:.5rem' }, s.kab_kota || 'Belum tercantum')),
        h('div', { class: 'card stat-card' }, h('div', { class: 'small muted' }, 'Koordinat'), h('div', { style: 'font-weight:600;margin-top:.5rem' }, s.lat != null ? s.lat + ', ' + s.lon : 'Belum tersedia'))),
      s.data_flags && s.data_flags.area_candidates_conflict ? h('p', { class: 'small muted' }, 'Wilayah belum pasti: daftar sumber saling bertentangan (' + Object.values(s.data_flags.area_candidates_conflict).join(' vs ') + ').') : null,
      data.notes.map((n) => h('div', { class: 'note' }, n)),
      nextPanel(),
      h('div', { class: 'row between no-print', style: 'margin:1.4rem 0 1rem' },
        h('input', { type: 'search', style: 'max-width:340px', placeholder: 'Filter nama atau nomor KA…', 'aria-label': 'Filter KA', oninput: debounce((e) => { filter = e.target.value.trim().toLowerCase(); page = 1; draw(); }, 200) }),
        h('label', { class: 'small row', style: 'gap:.4rem' }, h('input', { type: 'checkbox', onchange: async (e) => { withDinas = e.target.checked; await load(); } }), ' Sertakan KA dinas (hanya stasiun awal/akhir)')),
      body);
    // Field reports below the schedule: the timetable stays the main content; the card invites
    // readers at the station to say how crowded it is right now.
    fieldReportCard({ type: 'station', id: s.code, label: 'Stasiun ' + (s.name || s.code) })
      .then((c) => { if (alive() && box.isConnected) c && box.append(c); });
    // Journey-book crossings at this station, below the field reports. Informational only.
    crossingCard({ mode: 'station', code: s.code })
      .then((c) => { if (alive() && box.isConnected) c && box.append(c); });
  };
  await load(); if (!alive()) return; if (!data) { clear(box).append(body); return; } render(); draw();
}
