import { api } from '../api.js';
import { h, put, clear, setTitle, skeleton, empty, errorBox, trainHref, stationHref, trainChips, time } from '../ui.js';
import { state, favButton } from '../session.js';
export default async function favorites(main, _p, alive) {
  setTitle('Favorit');
  const box = h('div', { class: 'wrap' }); main.append(box);
  if (!state.user) { put(box, h('div', { class: 'card formcard', style: 'text-align:center' }, h('h1', {}, 'Favorit'), h('p', { class: 'muted' }, 'Fitur favorit membutuhkan akun. Masuk untuk menyimpan KA dan stasiun yang sering Anda cari.'), h('div', { class: 'row', style: 'justify-content:center' }, h('a', { class: 'btn', href: '#/masuk?next=%2Ffavorit' }, 'Masuk'), h('a', { class: 'btn ghost', href: '#/daftar?next=%2Ffavorit' }, 'Daftar')))); return; }
  put(box, h('div', { class: 'page-h' }, h('h1', {}, 'Favorit saya'), h('p', {}, 'KA dan stasiun yang Anda simpan untuk akses cepat.')), skeleton(3));
  let data; try { data = await api('/favorites'); } catch (e) { clear(box).append(errorBox(e, () => location.reload())); return; }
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
  clear(box); put(box, h('div', { class: 'page-h' }, h('h1', {}, 'Favorit saya'), h('p', {}, 'KA dan stasiun yang Anda simpan untuk akses cepat.')), tabs, pane); show();
}
