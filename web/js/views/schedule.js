import { api, cached } from '../api.js';
import { favButton } from '../session.js';
import { h, clear, debounce, setTitle, skeleton, empty, errorBox, pager, trainHref, stationHref, time, trainChips, readQuery, writeQuery, CAT } from '../ui.js';
const KEYS = ['q', 'category', 'class', 'area', 'origin', 'dest', 'station', 'mode', 'facultative', 'sort', 'order', 'page'];
export default async function schedule(main, _p, alive) {
  setTitle('Jadwal Kereta Api');
  const st = { limit: 25, ...Object.fromEntries(KEYS.map((k) => [k, ''])), ...readQuery() };
  st.page = +st.page || 1;
  let view = 'list'; try { view = localStorage.getItem('view') || 'list'; } catch { /* ignore */ }
  const [cats, classes, areas] = await Promise.all([cached('/categories'), cached('/classes'), cached('/areas')]);
  if (!alive()) return;
  const results = h('div', { 'aria-live': 'polite' });
  const sync = () => writeQuery('/jadwal', Object.fromEntries(KEYS.map((k) => [k, k === 'page' && st.page === 1 ? '' : st[k]])));
  const field = (label, ctl) => h('label', { class: 'f' }, label, ctl);
  const sel = (key, opts, first) => { const s = h('select', { onchange: (e) => { st[key] = e.target.value; if (key === 'category') { st['class'] = ''; fillClasses(); } st.page = 1; load(); } }, h('option', { value: '' }, first), opts.map(([v, l]) => h('option', { value: v, selected: st[key] === v }, l))); return s; };
  const txt = (key, ph, list) => h('input', { type: 'text', value: st[key], placeholder: ph, list, autocomplete: 'off', oninput: debounce((e) => { st[key] = e.target.value.trim(); st.page = 1; load(); }, 350) });
  const classSel = h('select', { id: 'f-class', onchange: (e) => { st['class'] = e.target.value; st.page = 1; load(); } });
  function fillClasses() {
    clear(classSel); classSel.append(h('option', { value: '' }, 'Semua kelas'));
    const seen = new Set();
    classes.filter((c) => !st.category || c.category === st.category).forEach((c) => { if (seen.has(c.class)) return; seen.add(c.class); classSel.append(h('option', { value: c.class, selected: st['class'] === c.class }, c.class)); });
  }
  fillClasses();
  const qIn = h('input', { type: 'search', value: st.q, placeholder: 'Nama KA, nomor, relasi, stasiun…', 'aria-label': 'Cari', oninput: debounce((e) => { st.q = e.target.value.trim(); st.page = 1; load(); }, 350) });
  const dl = h('datalist', { id: 'dl-st' });
  const fillDl = debounce(async (e) => { const v = e.target.value.trim(); if (v.length < 2) return; try { const r = await api('/autocomplete', { q: v }); clear(dl); r.stations.forEach((s) => dl.append(h('option', { value: s.code }, s.name))); } catch { /* ignore */ } }, 250);
  const facSel = h('select', { onchange: (e) => { st.facultative = e.target.value; st.page = 1; load(); } }, h('option', { value: '' }, 'Reguler & fakultatif'), h('option', { value: '0', selected: st.facultative === '0' }, 'Hanya reguler'), h('option', { value: '1', selected: st.facultative === '1' }, 'Hanya fakultatif'));
  const modeSel = h('select', { onchange: (e) => { st.mode = e.target.value; st.page = 1; load(); } }, h('option', { value: '' }, 'Berhenti atau melintas'), h('option', { value: 'stop', selected: st.mode === 'stop' }, 'Berhenti / berangkat / tiba'), h('option', { value: 'pass', selected: st.mode === 'pass' }, 'Hanya melintas (data Sumatera)'));
  const sortSel = h('select', { onchange: (e) => { const [a, b] = e.target.value.split(':'); st.sort = a; st.order = b; st.page = 1; load(); } }, [['name:asc', 'Nama A–Z'], ['name:desc', 'Nama Z–A'], ['no:asc', 'Nomor KA ↑'], ['no:desc', 'Nomor KA ↓'], ['dep:asc', 'Jam berangkat'], ['arr:asc', 'Jam tiba']].map(([v, l]) => h('option', { value: v, selected: v === (st.sort || 'name') + ':' + (st.order || 'asc') }, l)));
  const reset = () => { KEYS.forEach((k) => { st[k] = ''; }); st.page = 1; location.hash = '#/jadwal'; };
  const panel = h('aside', { class: 'card filters', 'aria-label': 'Filter jadwal' }, h('h2', {}, 'Cari & filter'),
    field('Kata kunci', qIn),
    field('Kategori', sel('category', cats.map((c) => [c.id, c.name]), 'Semua kategori')),
    field('Kelas pelayanan', classSel),
    field('Wilayah (DAOP/DIVRE) yang dilalui', sel('area', areas.map((a) => [a.code, a.name]), 'Semua wilayah')),
    field('Stasiun asal (kode/nama)', h('div', {}, txt('origin', 'mis. GMR', 'dl-st'))),
    field('Stasiun tujuan (kode/nama)', txt('dest', 'mis. SLO', 'dl-st')),
    field('Melewati stasiun', txt('station', 'mis. JNG atau Cirebon', 'dl-st')), field('Jenis lewat', modeSel),
    field('Jenis operasi', facSel),
    field('Urutkan', sortSel),
    h('button', { class: 'btn ghost', type: 'button', onclick: reset }, '↺ Reset filter'), dl);
  panel.addEventListener('input', fillDl);
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Tampilan' }, [['list', 'List'], ['card', 'Card'], ['table', 'Table']].map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(view === v), onclick: (e) => { view = v; try { localStorage.setItem('view', v); } catch { /* ignore */ } seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); if (last) draw(last); } }, l)));
  const head = h('div', { class: 'row between' }, h('h1', { style: 'margin:0;font-size:1.5rem' }, 'Jadwal Kereta Api'), seg);
  main.append(h('div', { class: 'wrap' }, h('div', { class: 'page-h' }, head), h('div', { class: 'layout' }, panel, results)));
  let last = null, seq = 0;
  async function load() {
    const my = ++seq; sync(); clear(results).append(skeleton());
    try {
      const r = await api('/trains', { ...Object.fromEntries(KEYS.map((k) => [k, st[k]])), limit: st.limit });
      if (my !== seq || !alive()) return; last = r; draw(r);
    } catch (e) { if (my === seq) { clear(results).append(errorBox(e, load)); } }
  }
  function draw(r) {
    clear(results);
    if (!r.items.length) { results.append(empty('Tidak ada perjalanan yang cocok dengan filter.', h('button', { class: 'btn ghost sm', onclick: reset }, 'Reset filter'))); return; }
    results.append(h('p', { class: 'muted small' }, r.total.toLocaleString('id-ID') + ' perjalanan ditemukan'));
    if (view === 'table') {
      results.append(h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['No. KA', 'Nama', 'Relasi', 'Kelas', 'Berangkat', 'Tiba', 'Stasiun', 'Wilayah', 'Favorit'].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, r.items.map((t) => h('tr', {}, h('td', {}, h('a', { href: trainHref(t.id) }, t.no)), h('td', {}, t.name, t.facultative ? h('span', { class: 'badge fak', style: 'margin-left:.4rem' }, 'F') : null), h('td', {}, t.origin_name + ' → ' + t.dest_name), h('td', {}, CAT[t.category] + (t.class ? ' · ' + t.class : '')), h('td', { class: 't' }, t.dep || '–'), h('td', { class: 't' }, t.arr || '–'), h('td', {}, String(t.n_stops)), h('td', {}, t.areas.join(', ') || '–'), h('td', {}, favButton('train', t.id, { inline: true, name: t.name }))))))));
    } else {
      results.append(h('div', { class: view === 'card' ? 'cards' : 'list' }, r.items.map((t) => h('div', { class: 'item' },
        view === 'card' ? null : h('span', { class: 'no' }, t.no),
        h('div', {}, h('a', { class: 'stretch', href: trainHref(t.id) }, h('strong', {}, (view === 'card' ? t.no + ' · ' : '') + t.name)), h('div', { class: 'small muted' }, (t.origin_name || '?') + ' (' + t.origin_code + ') → ' + (t.dest_name || '?') + ' (' + t.dest_code + ')'), h('div', { style: 'margin-top:.3rem' }, trainChips(t)), t.areas.length ? h('div', { class: 'chips', style: 'margin-top:.3rem' }, t.areas.map((a) => h('span', { class: 'badge area' }, a))) : null),
        h('div', { class: 'times' }, (t.dep || '–') + ' → ' + (t.arr || '–'), h('div', { class: 'small muted', style: 'font-weight:400' }, t.n_stops + ' stasiun tercantum')), favButton('train', t.id, { name: t.name })))));
    }
    results.append(pager(r, (p) => { st.page = p; load(); window.scrollTo(0, 0); }));
  }
  load();
}
