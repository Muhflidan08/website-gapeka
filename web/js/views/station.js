import { api } from '../api.js';
import { favButton } from '../session.js';
import { h, clear, put, setTitle, skeleton, errorBox, crumbs, trainHref, time, debounce } from '../ui.js';
export default async function station(main, code, alive) {
  const box = h('div', { class: 'wrap min-h' }); main.append(box); box.append(skeleton(4));
  let withDinas = false, filter = '', data;
  const body = h('div', {});
  async function load() {
    clear(body).append(skeleton(5));
    try { data = await api('/stations/' + encodeURIComponent(code), { dinas: withDinas ? 1 : '' }); } catch (e) { clear(body).append(e.status === 404 ? h('div', { class: 'empty' }, h('h2', { text: 'Stasiun tidak ditemukan' })) : errorBox(e, load)); return; }
    if (!alive()) return; draw();
  }
  function entry(x, pass) {
    const timeCell = pass ? h('div', { class: 'times' }, 'lintas ', time(x.waktu_lintas)) : x.kind === 'start' ? h('div', { class: 'times' }, 'Berangkat ', time(x.dep, x.day_dep)) : x.kind === 'end' ? h('div', { class: 'times' }, 'Tiba ', time(x.arr, x.day_arr)) : x.arr || x.dep ? h('div', { class: 'times' }, time(x.arr, x.day_arr), ' / ', time(x.dep, x.day_dep)) : h('div', { class: 'times muted small' }, 'jam tidak dicantumkan');
    return h('a', { class: 'item', href: trainHref(x.train_id) }, h('span', { class: 'no' }, x.no), h('div', {}, h('strong', {}, x.name), x.facultative ? h('span', { class: 'badge fak', style: 'margin-left:.4rem' }, 'Fakultatif') : null, h('div', { class: 'small muted' }, (x.relasi || '') + ' · ' + x.label)), timeCell);
  }
  function draw() {
    const s = data.station; setTitle('Stasiun ' + s.name);
    const match = (x) => !filter || (x.name + ' ' + x.no + ' ' + (x.relasi || '')).toLowerCase().includes(filter);
    clear(body);
    let shown = 0;
    data.groups.forEach((g) => {
      const b = g.berhenti.filter(match), p = g.melintas.filter(match); if (!b.length && !p.length) return; shown += b.length + p.length;
      body.append(h('section', { class: 'group' }, h('h2', {}, g.name, h('span', { class: 'badge' }, b.length + p.length)),
        b.length ? h('div', { class: 'list' }, b.map((x) => entry(x, false))) : null,
        p.length ? h('div', {}, h('h3', { style: 'margin:1.2rem 0 .6rem' }, 'Hanya melintas'), h('div', { class: 'list' }, p.map((x) => entry(x, true)))) : null));
    });
    if (!shown) body.append(h('div', { class: 'empty' }, h('p', { text: 'Tidak ada KA yang cocok.' })));
  }
  const render = () => {
    const s = data.station;
    put(clear(box), crumbs({ label: 'Beranda', href: '#/' }, { label: 'Stasiun', href: '#/stasiun' }, { label: s.name || s.code }),
      h('div', { class: 'page-h row between' },
        h('div', { style: 'min-width:0' },
          h('h1', { style: 'margin:0' }, 'Stasiun ' + (s.name || s.code), ' ', h('span', { class: 'badge cat', style: 'font-size:.85rem;vertical-align:middle' }, s.code)),
          h('p', {}, [s.area_name || 'Belum tercantum di sumber', s.kab_kota, s.provinsi].filter(Boolean).join(' · '))),
        h('div', { class: 'row' }, favButton('station', s.code, { inline: true, name: s.name }), h('button', { class: 'btn ghost sm', onclick: () => history.length > 1 ? history.back() : (location.hash = '#/stasiun') }, '← Kembali'))),
      h('div', { class: 'grid g4', style: 'margin-top:.4rem' },
        h('div', { class: 'card stat-card' }, h('div', { class: 'small muted' }, 'Total perjalanan KA'), h('div', { class: 'stat' }, String(data.total_trains))),
        h('div', { class: 'card stat-card' }, h('div', { class: 'small muted' }, 'DAOP / DIVRE'), h('div', { style: 'font-weight:600;margin-top:.5rem' }, s.area_name || 'Belum tercantum')),
        h('div', { class: 'card stat-card' }, h('div', { class: 'small muted' }, 'Kabupaten/Kota'), h('div', { style: 'font-weight:600;margin-top:.5rem' }, s.kab_kota || 'Belum tercantum')),
        h('div', { class: 'card stat-card' }, h('div', { class: 'small muted' }, 'Koordinat'), h('div', { style: 'font-weight:600;margin-top:.5rem' }, s.lat != null ? s.lat + ', ' + s.lon : 'Belum tersedia'))),
      s.data_flags && s.data_flags.area_candidates_conflict ? h('p', { class: 'small muted' }, 'Wilayah belum pasti: daftar sumber saling bertentangan (' + Object.values(s.data_flags.area_candidates_conflict).join(' vs ') + ').') : null,
      data.notes.map((n) => h('div', { class: 'note' }, n)),
      h('div', { class: 'row between', style: 'margin:1.4rem 0 1rem' },
        h('input', { type: 'search', style: 'max-width:340px', placeholder: 'Filter nama atau nomor KA…', 'aria-label': 'Filter KA', oninput: debounce((e) => { filter = e.target.value.trim().toLowerCase(); draw(); }, 200) }),
        h('label', { class: 'small row', style: 'gap:.4rem' }, h('input', { type: 'checkbox', onchange: async (e) => { withDinas = e.target.checked; await load(); } }), ' Sertakan KA dinas (hanya stasiun awal/akhir)')),
      body);
  };
  await load(); if (!alive()) return; if (!data) { clear(box).append(body); return; } render(); draw();
}
