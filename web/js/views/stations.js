import { api, cached } from '../api.js';
import { favButton } from '../session.js';
import { h, clear, debounce, setTitle, skeleton, empty, errorBox, pager, stationHref, readQuery, writeQuery } from '../ui.js';
export default async function stations(main, _p, alive) {
  setTitle('Daftar Stasiun');
  const KEYS = ['q', 'island', 'area', 'unmapped', 'sort', 'page'];
  const st = { ...Object.fromEntries(KEYS.map((k) => [k, ''])), ...readQuery() }; st.page = +st.page || 1;
  const areas = await cached('/areas'); if (!alive()) return;
  const results = h('div', { 'aria-live': 'polite' });
  const sync = () => writeQuery('/stasiun', Object.fromEntries(KEYS.map((k) => [k, k === 'page' && st.page === 1 ? '' : st[k]])));
  const mk = (key, first, opts) => h('select', { onchange: (e) => { st[key] = e.target.value; st.page = 1; load(); } }, h('option', { value: '' }, first), opts.map(([v, l]) => h('option', { value: v, selected: st[key] === v }, l)));
  const reset = () => { KEYS.forEach((k) => { st[k] = ''; }); st.page = 1; location.hash = '#/stasiun'; };
  const panel = h('aside', { class: 'card filters', 'aria-label': 'Filter stasiun' },
    h('div', { class: 'row between' }, h('h2', {}, 'Cari & filter'), h('button', { class: 'btn ghost sm', type: 'button', onclick: reset, title: 'Reset filter' }, '↺')),
    h('label', { class: 'f' }, 'Nama, kode, atau kabupaten/kota', h('input', { type: 'search', value: st.q, oninput: debounce((e) => { st.q = e.target.value.trim(); st.page = 1; load(); }, 350) })),
    h('label', { class: 'f' }, 'Pulau', mk('island', 'Semua pulau', [['Jawa', 'Jawa'], ['Sumatera', 'Sumatera'], ['Sulawesi', 'Sulawesi']])),
    h('label', { class: 'f' }, 'DAOP / DIVRE', mk('area', 'Semua wilayah', areas.map((a) => [a.code, a.name]))),
    h('label', { class: 'f' }, 'Data wilayah', mk('unmapped', 'Semua stasiun', [['1', 'Hanya yang belum berwilayah']])),
    h('label', { class: 'f' }, 'Urutkan', mk('sort', 'Nama A–Z', [['code', 'Kode']])));
  main.append(h('div', { class: 'wrap min-h' },
    h('div', { class: 'page-h' }, h('h1', {}, 'Daftar Stasiun'), h('p', {}, 'Stasiun yang muncul pada jadwal GAPEKA 2026. Wilayah dan lokasi bersumber dari daftar stasiun yang tersedia; yang belum tercantum ditandai.')),
    h('div', { class: 'layout' }, panel, results)));
  let seq = 0;
  async function load() {
    const my = ++seq; sync(); clear(results).append(skeleton());
    try {
      const r = await api('/stations', { ...Object.fromEntries(KEYS.map((k) => [k, st[k]])), limit: 40 });
      if (my !== seq || !alive()) return; clear(results);
      if (!r.items.length) { results.append(empty('Tidak ada stasiun yang cocok.')); return; }
      results.append(h('div', { class: 'tw' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Kode', 'Stasiun', 'DAOP/DIVRE', 'Kabupaten/Kota', 'Favorit'].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, r.items.map((s) => h('tr', {},
          h('td', {}, h('span', { class: 'badge', style: 'font-family:var(--font-head)' }, s.code)),
          h('td', {}, h('a', { href: stationHref(s.code) }, h('strong', {}, s.name || '(nama tidak tercantum)'))),
          h('td', {}, s.area_name || h('span', { class: 'muted' }, 'belum tercantum')),
          h('td', { class: 'small' }, [s.kab_kota, s.provinsi].filter(Boolean).join(', ') || h('span', { class: 'muted' }, '–')),
          h('td', {}, favButton('station', s.code, { inline: true, name: s.name }))))))));
      results.append(pager(r, (p) => { st.page = p; load(); window.scrollTo(0, 0); }));
    } catch (e) { if (my === seq) clear(results).append(errorBox(e, load)); }
  }
  load();
}
