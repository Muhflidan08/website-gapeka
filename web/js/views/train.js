import { api } from '../api.js';
import { favButton } from '../session.js';
import { h, clear, put, setTitle, skeleton, errorBox, crumbs, time, timeText, dwell, stationHref, REGION, CAT } from '../ui.js';
import { downloadCsv, printPage, slug, stamp } from '../export.js';
import { pngButton, trainCardData } from '../png.js';
import { shareButton } from '../share.js';
import { fieldReportCard } from '../fieldreport.js';
import { trainDiscussionCard } from '../discussion.js';
import { crossingCard } from '../crossings.js';
import { addRecent } from '../recent.js';
import { compareButton } from '../compare.js';
import { headerActions } from '../actions.js';
import { tabKeys } from '../a11y.js';

export default async function train(main, id, alive) {
  const box = h('div', { class: 'wrap min-h' }); main.append(box); box.append(skeleton(4));
  let t; try { t = await api('/trains/' + encodeURIComponent(id)); } catch (e) { clear(box).append(h('div', { class: 'section' }, e.status === 404 ? h('div', { class: 'empty' }, h('h1', { text: 'KA tidak ditemukan' }), h('a', { class: 'btn', href: '#/jadwal' }, 'Ke daftar jadwal')) : errorBox(e))); return; }
  if (!alive()) return;
  setTitle('KA ' + t.no + ' ' + t.name);
  addRecent({ type: 'train', id: t.id, no: t.no, name: t.name, relasi: t.relasi || '', category: t.category });
  const fm = (m) => (m == null ? null : m + ' mnt');
  const hasTimes = t.stops.some((s) => s.arr || s.dep);
  const keterangan = (s) => {
    const parts = [s.label];
    const d = dwell(s); if (d != null) parts.push(fm(d));
    return parts.join(' · ');
  };
  const info = h('dl', { class: 'kv' }, [
    ['Nomor KA', t.no], ['Relasi', t.relasi], ['Kategori', t.subcategory], ['Kelas', t.class || '–'], ['Penyelenggara', t.operator || 'Tidak tercantum'],
    ['Berangkat', t.dep ? t.origin_name + ' · ' + t.dep : '–'], ['Tiba', t.arr ? t.dest_name + ' · ' + t.arr : '–'],
    ['Jarak', t.km ? t.km + ' km' : 'Tidak tercantum'], ['Status', t.facultative ? 'Fakultatif' : 'Reguler'], ['Stasiun berhenti', t.stop_count + ' dari ' + t.stops.length + ' tercantum'],
    ['Sumber', t.source + ' (' + (REGION[t.region_doc] || t.region_doc) + ')'],
  ].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));
  const table = h('div', { class: 'tw' }, h('table', {}, h('caption', { class: 'sr' }, 'Jadwal stasiun KA ' + t.no),
    h('thead', {}, h('tr', {}, ['No', 'Stasiun', 'Datang', 'Berangkat', 'Keterangan'].map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', {}, t.stops.map((s) => {
      const cells = s.kind === 'pass' ? [h('td', { class: 't', colspan: 2 }, 'Lintas ', s.dep || s.arr ? time(s.dep || s.arr, s.day_dep ?? s.day_arr) : 'jam tidak tercantum')]
        : [h('td', { class: 't' }, time(s.arr, s.day_arr)), h('td', { class: 't' }, time(s.dep, s.day_dep))];
      return h('tr', { class: s.kind === 'pass' ? 'pass' : '' }, h('td', { class: 'muted small' }, String(s.seq)), h('td', {}, h('a', { href: stationHref(s.code) }, s.name || s.code), h('span', { class: 'muted small' }, ' ' + s.code), s.area ? h('span', { class: 'badge area', style: 'margin-left:.4rem' }, s.area) : null), cells, h('td', {}, keterangan(s), s.note ? h('div', { class: 'small muted' }, s.note) : null));
    }))));
  const route = h('ol', { class: 'route' }, t.stops.map((s) => h('li', { class: s.kind === 'pass' ? 'pass' : s.kind === 'stop_unscheduled' ? 'u' : s.kind },
    h('span', { class: 'tm' }, s.kind === 'pass' ? 'lintas ' + timeText(s.dep || s.arr, s.day_dep ?? s.day_arr) : s.arr && s.dep && s.arr !== s.dep ? s.arr + '–' + s.dep : timeText(s.dep || s.arr, s.day_dep ?? s.day_arr)),
    h('a', { href: stationHref(s.code) }, s.name || s.code), h('span', { class: 'muted small' }, s.label))));
  const panes = { tabel: table, rute: route };
  const pane = h('div', {}); const tabs = h('div', { class: 'tabs no-print', role: 'tablist' });
  const show = (k) => { clear(pane).append(panes[k]); tabs.querySelectorAll('button').forEach((b) => { const on = b.dataset.k === k; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }); };
  [['tabel', 'Tabel jadwal'], ['rute', 'Visualisasi rute']].forEach(([k, l]) => tabs.append(h('button', { type: 'button', role: 'tab', 'data-k': k, tabindex: '-1', onclick: () => show(k) }, l)));
  tabKeys(tabs, show);
  const csvCols = [
    { key: 'no_ka', label: 'no_ka' }, { key: 'nama_ka', label: 'nama_ka' }, { key: 'relasi', label: 'relasi' },
    { key: 'seq', label: 'seq' }, { key: 'kode_stasiun', label: 'kode_stasiun' }, { key: 'nama_stasiun', label: 'nama_stasiun' },
    { key: 'wilayah', label: 'wilayah' }, { key: 'jenis', label: 'jenis' }, { key: 'datang', label: 'datang' },
    { key: 'hari_datang', label: 'hari_datang' }, { key: 'berangkat', label: 'berangkat' }, { key: 'hari_berangkat', label: 'hari_berangkat' },
    { key: 'catatan', label: 'catatan' },
  ];
  const csvRows = () => t.stops.map((s) => ({
    no_ka: t.no, nama_ka: t.name, relasi: t.relasi || '', seq: s.seq,
    kode_stasiun: s.code, nama_stasiun: s.name || '', wilayah: s.area || '',
    jenis: s.label || s.kind, datang: s.arr || '', hari_datang: s.day_arr ?? '',
    berangkat: s.dep || '', hari_berangkat: s.day_dep ?? '', catatan: s.note || '',
  }));
  const head = h('div', { class: 'card', style: 'margin-top:1rem' },
    h('div', { class: 'row between' },
      h('div', { style: 'min-width:0' },
        h('div', { class: 'chips', style: 'margin-bottom:.4rem' }, h('span', { class: 'badge cat' }, CAT[t.category] || t.category), t.class ? h('span', { class: 'badge' }, t.class) : null, t.facultative ? h('span', { class: 'badge fak' }, 'Fakultatif') : null),
        h('h1', { style: 'margin:0;font-size:1.7rem' }, t.name, ' ', h('span', { class: 'muted', style: 'font-size:1.1rem' }, '(' + t.no + ')')),
        h('p', { class: 'muted small', style: 'margin:.35rem 0 0' }, t.origin_name + ' → ' + t.dest_name)),
      headerActions([
        shareButton({ title: 'KA ' + t.no + ' ' + t.name, text: 'Jadwal KA ' + t.no + ' ' + t.name + ' (' + (t.relasi || '') + ')' }),
        compareButton({ id: t.id, no: t.no, name: t.name, relasi: t.relasi || '' }),
        favButton('train', t.id, { inline: true, name: t.name }),
      ], [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => downloadCsv('ka-' + slug(t.no + '-' + t.name) + '-' + stamp() + '.csv', csvCols, csvRows()) }, '⬇ Ekspor CSV'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: printPage }, '🖨 Cetak'),
        pngButton(() => trainCardData(t), 'ka-' + slug(t.no + '-' + t.name) + '-' + stamp() + '.png'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => history.length > 1 ? history.back() : (location.hash = '#/jadwal') }, '← Kembali'),
      ])),
    h('div', { class: 'row', style: 'gap:1.6rem;margin-top:1.1rem;padding-top:1.1rem;border-top:1px solid var(--border)' },
      h('div', {}, h('div', { class: 'small muted' }, 'Berangkat'), h('div', { class: 'stat-mini' }, t.dep || '–')),
      h('div', {}, h('div', { class: 'small muted' }, 'Tiba'), h('div', { class: 'stat-mini' }, t.arr || '–')),
      h('div', {}, h('div', { class: 'small muted' }, 'Jarak'), h('div', { class: 'stat-mini' }, t.km ? t.km + ' km' : '–')),
      h('div', {}, h('div', { class: 'small muted' }, 'Stasiun berhenti'), h('div', { class: 'stat-mini' }, String(t.stop_count)))),
    h('div', { style: 'margin-top:1.2rem;padding-top:1.1rem;border-top:1px solid var(--border)' }, info,
      t.areas.length ? h('div', { style: 'margin-top:1rem' }, h('span', { class: 'small muted' }, 'Wilayah dilalui: '), h('span', { class: 'chips', style: 'display:inline-flex' }, t.areas.map((a) => h('span', { class: 'badge area', title: a.name }, a.name)))) : null));
  put(clear(box),
    crumbs({ label: 'Beranda', href: '#/' }, { label: 'Jadwal', href: '#/jadwal' }, { label: 'KA ' + t.no + ' ' + t.name }),
    head,
    t.unmapped_stations.length ? h('p', { class: 'small muted' }, t.unmapped_stations.length + ' stasiun pada rute ini belum memiliki informasi wilayah, sehingga daftar wilayah di atas bisa belum lengkap.') : null,
    t.category === 'dinas' ? h('div', { class: 'note' }, 'KA dinas hanya memuat stasiun awal dan akhir sesuai sumber.') : null,
    !hasTimes ? h('div', { class: 'note' }, 'Sumber tidak mencantumkan jam per stasiun untuk KA ini.') : null,
    h('div', { class: 'note' }, 'Ketentuan hari operasi tidak tercantum pada dokumen sumber. Stasiun yang dilewati langsung tidak dicantumkan pada dokumen Jawa.'),
    tabs, pane);
  show('tabel');
  // Field reports sit below the timetable so the schedule stays the first thing seen. Dinas trains
  // (only origin/destination listed) do not run the normal passenger schedule, so no reports for them.
  if (t.category !== 'dinas') fieldReportCard({ type: 'train', id: t.id, label: 'KA ' + t.no + ' ' + t.name })
    .then((c) => { if (alive() && box.isConnected) c && box.append(c); });
  // Per-train discussion sits after the field reports. It works for every train, including dinas,
  // since people may still want to ask about it even though its timetable is partial.
  trainDiscussionCard({ id: t.id, label: 'KA ' + t.no + ' ' + t.name })
    .then((c) => { if (alive() && box.isConnected) c && box.append(c); });
  // Journey-book crossings/penyusulan for this train, below the discussion. Informational only: they
  // come from the standalone dataset and never alter the scheduled stops above.
  crossingCard({ mode: 'train', id: t.id, no: t.no })
    .then((c) => { if (alive() && box.isConnected) c && box.append(c); });
}
