// Crossings (persilangan & penyusulan) card, Sesi 14. The dataset comes from the journey-book
// annotations and lives in its own table (`crossing_events`), independent of the scheduled stops, so
// this widget is purely informational: it never changes the timetable. It is shown on a train page
// (all events of that train) and on a station page (all events at that station).
import { api } from './api.js';
import { h, put, clear, skeleton, errorBox, time, trainHref, stationHref } from './ui.js';

const JENIS_LABEL = { persilangan: 'Persilangan', penyusulan: 'Penyusulan' };
const VERIFY_LABEL = {
  dua_arah_konsisten: 'Dua arah konsisten',
  dua_arah_simbol_berbeda: 'Dua arah, simbol berbeda',
  satu_arah: 'Satu arah',
  mitra_tidak_ditemukan: 'Mitra tidak ditemukan',
  stasiun_tidak_ada_di_ka_mitra: 'Stasiun tidak ada di KA mitra',
};

// The dataset stores HH:MM:SS; the UI shows HH:MM. Some entries carry :30 seconds, so trimming is the
// only safe normalisation here — never rounding, which would misstate a crossing.
const hm = (t) => (t ? String(t).slice(0, 5) : null);
const refTime = (x) => hm(x.ref) || hm(x.dep) || hm(x.arr);
const keyOf = (block) => String(block.no || '').toLowerCase();

// One compact line: the two trains, the current one marked. `selfNo` is set on a train page.
function pairLine(x, selfNo) {
  const self = selfNo ? keyOf(x.a) === selfNo ? x.a : keyOf(x.b) === selfNo ? x.b : null : null;
  const other = self ? (self === x.a ? x.b : x.a) : null;
  const train = (b, strong) => {
    const label = b.name ? b.name : b.relasi ? b.relasi : '';
    const inner = [h('b', {}, 'KA ' + b.no), label ? ' ' + label : null];
    return b.train_id
      ? h('a', { href: trainHref(b.train_id), class: strong ? 'xing-self' : '' }, ...inner)
      : h('span', { class: strong ? 'xing-self' : '' }, ...inner);
  };
  if (self) {
    const verb = self.role === 'menyusul' ? 'menyusul ' : self.role === 'disusul' ? 'disusul ' : 'bersilang dengan ';
    return h('div', { class: 'xing-pair' }, train(self, true), h('span', { class: 'xing-verb' }, ' ' + verb), train(other, false));
  }
  return h('div', { class: 'xing-pair' }, train(x.a, false), h('span', { class: 'xing-verb' }, ' ↔ '), train(x.b, false));
}

function row(x, { selfNo, showStation }) {
  const when = refTime(x);
  const badge = h('span', { class: 'badge ' + (x.jenis === 'penyusulan' ? 'fak' : 'cat') }, JENIS_LABEL[x.jenis] || x.jenis);
  const head = h('div', { class: 'xing-head' },
    badge,
    when ? h('span', { class: 'xing-time' }, time(when, x.a.day ?? x.b.day)) : null,
    showStation ? h('span', { class: 'xing-station' }, h('a', { href: stationHref(x.station.code) }, x.station.name), h('span', { class: 'muted small' }, ' ' + x.station.code)) : null);
  const meta = [];
  if (x.verify && x.verify !== 'dua_arah_konsisten') meta.push(VERIFY_LABEL[x.verify] || x.verify);
  if (x.gap_minutes != null) meta.push('jarak ' + x.gap_minutes + ' menit');
  const opts = { class: 'xing-row' };
  if (x.summary) opts.title = x.summary;
  return h('li', opts, head, pairLine(x, selfNo),
    meta.length ? h('div', { class: 'xing-meta small muted' }, meta.join(' · ')) : null);
}

export async function crossingCard({ mode, id, no, code, limit = 200 }) {
  const box = h('div', { class: 'card xing-card' });
  const list = h('ul', { class: 'xing-list' });
  const count = h('span', { class: 'badge xing-count', 'aria-live': 'polite' });
  const body = h('div', {});
  const intro = mode === 'train'
    ? 'Catatan pertemuan dengan KA lain di stasiun menurut buku perjalanan KA. Data ini terpisah dari jadwal aplikasi dan tidak mengubah jam perhentian.'
    : 'Catatan persilangan dan penyusulan KA di stasiun ini menurut buku perjalanan KA. Data ini terpisah dari jadwal aplikasi.';
  put(box,
    h('div', { class: 'fr-head xing-top' },
      h('div', {},
        h('h3', { style: 'margin:0' }, mode === 'train' ? 'Persilangan & penyusulan' : 'Persilangan & penyusulan di stasiun ini'),
        h('p', { class: 'small muted', style: 'margin:.25rem 0 0' }, intro)),
      count),
    body, list);

  try {
    const params = mode === 'train' ? { train: id, limit } : { station: code || id, limit };
    const r = await api('/crossings', params);
    clear(body);
    count.textContent = String(r.total);
    if (!r.items.length) {
      put(list, h('li', { class: 'xing-empty small muted' },
        mode === 'train' ? 'Belum ada catatan persilangan untuk KA ini di sumber.' : 'Belum ada catatan persilangan di stasiun ini.'));
      return box;
    }
    const selfNo = mode === 'train' ? keyOf({ no: no || id.replace(/^.*:/, '') }) : null;
    r.items.forEach((x) => put(list, row(x, { selfNo, showStation: mode !== 'station' })));
    if (r.total > r.items.length) {
      put(list, h('li', { class: 'xing-empty small muted' }, (r.total - r.items.length) + ' catatan lainnya tidak ditampilkan.'));
    }
  } catch (e) {
    clear(body);
    put(list, h('li', {}, errorBox(e)));
  }
  return box;
}
