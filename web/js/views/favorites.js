import { api } from '../api.js';
import { h, put, clear, setTitle, skeleton, empty, errorBox, trainHref, stationHref, trainChips, time } from '../ui.js';
import { state, favButton } from '../session.js';
import { trips, removeTrip } from '../watchlist.js';
import { routeBlock } from '../departures.js';

export default async function favorites(main, _p, alive) {
  setTitle('Favorit');
  const box = h('div', { class: 'wrap' }); main.append(box);

  // Saved routes work without an account (they live in localStorage), so they are shown even to
  // visitors who are not signed in. Train/station favorites still require an account.
  const savedHead = h('div', { class: 'section-head' },
    h('div', {}, h('span', { class: 'eyebrow' }, 'Rute tersimpan'), h('h2', {}, 'Keberangkatan berikutnya'),
      h('p', {}, 'Rute dari halaman Rencana, dengan perkiraan keberangkatan berikutnya menurut jam WIB. Pola jadwal, bukan pelacakan langsung.')));
  const savedBody = h('div', { class: 'grid g3 saved-grid rt-grid' });
  const savedSection = h('section', { class: 'faves-routes' }, savedHead, savedBody);
  const drawSaved = () => {
    const list = trips();
    savedSection.hidden = !list.length;
    // Detach the live boards of the previous render before replacing them (see departures.js).
    savedBody.querySelectorAll('.rt-body').forEach((b) => { if (b.__unsub) b.__unsub(); });
    clear(savedBody);
    list.forEach((t) => {
      const codes = h('a', { class: 'saved-link', href: '#/rencana?from=' + encodeURIComponent(t.from) + '&to=' + encodeURIComponent(t.to) },
        h('span', { class: 'saved-codes' }, h('b', {}, t.from), h('span', { class: 'saved-arrow', 'aria-hidden': 'true' }, '→'), h('b', {}, t.to)),
        h('span', { class: 'small muted' }, [t.fromName, t.toName].filter(Boolean).join(' → ') || 'Rencana perjalanan'));
      savedBody.append(h('div', { class: 'card saved-card rt-card' },
        h('div', { class: 'rt-head' }, codes,
          h('button', { class: 'icon-btn saved-del', type: 'button', title: 'Hapus rute', 'aria-label': 'Hapus rute ' + t.from + ' ke ' + t.to,
            onclick: () => { removeTrip(t.from, t.to); drawSaved(); } }, '✕')),
        h('div', { class: 'rt-panel' }, routeBlock(t.from, t.to))));
    });
  };
  drawSaved();

  const reminderHint = h('div', { class: 'hint-note', role: 'note' }, '🚆 Selama aplikasi terbuka, KA favorit yang berangkat dalam 60 menit akan memunculkan pengingat (perkiraan dari jam jadwal asal). Riwayatnya ada di ', h('a', { href: '#/notifikasi' }, 'Notifikasi'), '.');

  if (!state.user) {
    put(box, h('div', { class: 'page-h' }, h('h1', {}, 'Favorit'),
      h('p', {}, 'Rute tersimpan di perangkat ini, plus KA dan stasiun favorit setelah Anda masuk.')),
      savedSection,
      h('div', { class: 'card formcard', style: 'text-align:center' },
        h('h2', {}, 'KA & stasiun favorit'),
        h('p', { class: 'muted' }, 'Fitur favorit KA dan stasiun membutuhkan akun. Masuk untuk menyimpan KA dan stasiun yang sering Anda cari.'),
        h('div', { class: 'row', style: 'justify-content:center' },
          h('a', { class: 'btn', href: '#/masuk?next=%2Ffavorit' }, 'Masuk'),
          h('a', { class: 'btn ghost', href: '#/daftar?next=%2Ffavorit' }, 'Daftar'))));
    return;
  }

  let data; try { data = await api('/favorites'); } catch (e) { put(box, h('div', { class: 'page-h' }, h('h1', {}, 'Favorit saya')), savedSection, errorBox(e, () => location.reload())); return; }
  if (!alive()) return;
  const pane = h('div', {}); let tab = 'kereta';
  const trainRow = (t) => h('div', { class: 'item' }, h('span', { class: 'no' }, t.no), h('div', {}, h('a', { class: 'stretch', href: trainHref(t.id) }, h('strong', {}, t.name)), h('div', { class: 'small muted' }, (t.origin_name || '?') + ' → ' + (t.dest_name || '?')), h('div', { style: 'margin-top:.3rem' }, trainChips(t))), h('div', { class: 'times' }, (t.dep || '–') + ' → ' + (t.arr || '–')), favButton('train', t.id, { name: t.name }));
  const stRow = (s) => h('div', { class: 'item' }, h('span', { class: 'no' }, s.code), h('div', {}, h('a', { class: 'stretch', href: stationHref(s.code) }, h('strong', {}, s.name)), h('div', { class: 'small muted' }, [s.area, s.kab_kota].filter(Boolean).join(' · ') || 'Wilayah belum tercantum')), h('span', {}), favButton('station', s.code, { name: s.name }));
  const show = () => {
    clear(pane); const rows = tab === 'kereta' ? data.trains : data.stations;
    if (!rows.length) { pane.append(empty(tab === 'kereta' ? 'Belum ada KA favorit. Tekan ♡ pada halaman jadwal atau detail KA.' : 'Belum ada stasiun favorit. Tekan ♡ pada daftar atau detail stasiun.', h('a', { class: 'btn ghost sm', href: tab === 'kereta' ? '#/jadwal' : '#/stasiun' }, tab === 'kereta' ? 'Lihat jadwal' : 'Lihat stasiun'))); return; }
    pane.append(h('div', { class: 'list' }, rows.map(tab === 'kereta' ? trainRow : stRow)));
  };
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['kereta', 'Kereta api (' + data.trains.length + ')'], ['stasiun', 'Stasiun (' + data.stations.length + ')']].map(([k, l]) => h('button', { role: 'tab', 'aria-selected': String(k === tab), 'data-k': k, onclick: (e) => { tab = k; tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b === e.currentTarget))); show(); } }, l)));
  clear(box);
  put(box, h('div', { class: 'page-h' }, h('h1', {}, 'Favorit saya'), h('p', {}, 'Rute tersimpan, KA, dan stasiun yang Anda simpan untuk akses cepat.')),
    savedSection, reminderHint, tabs, pane);
  show();
}
