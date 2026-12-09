import { api, cached } from '../api.js';
import { favButton } from '../session.js';
import { h, clear, debounce, setTitle, skeleton, empty, errorBox, pager, trainHref, time, trainChips, readQuery, writeQuery, CAT } from '../ui.js';
import { downloadCsv, printSchedule, slug, stamp } from '../export.js';
const KEYS = ['q', 'category', 'class', 'area', 'origin', 'dest', 'dep_after', 'station', 'mode', 'facultative', 'sort', 'order', 'page'];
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
  const txt = (key, ph) => h('input', { type: 'text', value: st[key], placeholder: ph, list: 'dl-st', autocomplete: 'off', 'aria-label': ph, oninput: debounce((e) => { st[key] = e.target.value.trim(); st.page = 1; load(); }, 350) });
  const classSel = h('select', { id: 'f-class', onchange: (e) => { st['class'] = e.target.value; st.page = 1; load(); } });
  function fillClasses() {
    clear(classSel); classSel.append(h('option', { value: '' }, 'Semua kelas'));
    const seen = new Set();
    classes.filter((c) => !st.category || c.category === st.category).forEach((c) => { if (seen.has(c.class)) return; seen.add(c.class); classSel.append(h('option', { value: c.class, selected: st['class'] === c.class }, c.class)); });
  }
  fillClasses();
  const qIn = h('input', { type: 'search', value: st.q, placeholder: 'Nama KA, nomor, relasi, stasiun…', 'aria-label': 'Cari', 'data-f': 'q', oninput: debounce((e) => { st.q = e.target.value.trim(); st.page = 1; load(); }, 350) });
  const dl = h('datalist', { id: 'dl-st' });
  const fillDl = debounce(async (e) => { const v = e.target.value.trim(); if (v.length < 2) return; try { const r = await api('/autocomplete', { q: v }); clear(dl); r.stations.forEach((s) => dl.append(h('option', { value: s.code }, s.name))); } catch { /* ignore */ } }, 250);
  const facSel = h('select', { onchange: (e) => { st.facultative = e.target.value; st.page = 1; load(); } }, h('option', { value: '' }, 'Reguler & fakultatif'), h('option', { value: '0', selected: st.facultative === '0' }, 'Hanya reguler'), h('option', { value: '1', selected: st.facultative === '1' }, 'Hanya fakultatif'));
  const modeSel = h('select', { onchange: (e) => { st.mode = e.target.value; st.page = 1; load(); } }, h('option', { value: '' }, 'Berhenti atau melintas'), h('option', { value: 'stop', selected: st.mode === 'stop' }, 'Berhenti / berangkat / tiba'), h('option', { value: 'pass', selected: st.mode === 'pass' }, 'Hanya melintas (data Sumatera)'));
  const sortSel = h('select', { onchange: (e) => { const [a, b] = e.target.value.split(':'); st.sort = a; st.order = b; st.page = 1; load(); } },
    h('option', { value: '', selected: !st.sort }, 'Otomatis (jam berangkat)'),
    [['name:asc', 'Nama A–Z'], ['name:desc', 'Nama Z–A'], ['no:asc', 'Nomor KA ↑'], ['no:desc', 'Nomor KA ↓'], ['dep:asc', 'Jam berangkat ↑'], ['dep:desc', 'Jam berangkat ↓'], ['arr:asc', 'Jam tiba ↑'], ['arr:desc', 'Jam tiba ↓']]
      .map(([v, l]) => h('option', { value: v, selected: v === (st.sort || 'name') + ':' + (st.order || 'asc') }, l)));

  // Dari -> ke block. Both stations are needed for a directional search; the departure time then
  // filters boardings at the origin. Kept visually separate so it reads as a trip planner.
  const originIn = txt('origin', 'Kode atau nama, mis. GMR');
  const destIn = txt('dest', 'Kode atau nama, mis. SLO');
  const depIn = h('input', { type: 'time', value: st.dep_after, 'aria-label': 'Berangkat setelah jam', onchange: (e) => { st.dep_after = e.target.value; st.page = 1; load(); } });
  const swap = () => { const a = originIn.value; originIn.value = destIn.value; destIn.value = a; st.origin = originIn.value.trim(); st.dest = destIn.value.trim(); st.page = 1; load(); };
  const routeBox = h('div', { class: 'route-search' },
    h('div', { class: 'rs-grid' },
      field('Dari stasiun', originIn),
      h('button', { class: 'btn ghost sm rs-swap', type: 'button', onclick: swap, title: 'Tukar stasiun asal dan tujuan', 'aria-label': 'Tukar stasiun asal dan tujuan' },
        h('span', { class: 'rs-swap-ic', 'aria-hidden': 'true' }, '⇄'), h('span', { class: 'rs-swap-txt' }, 'Tukar arah')),
      field('Ke stasiun', destIn)),
    field('Berangkat setelah jam', depIn),
    h('p', { class: 'small muted rs-hint' }, 'Isi kedua stasiun untuk mencari perjalanan yang benar-benar berhenti di keduanya, sesuai urutan perjalanan.'));

  const reset = () => { KEYS.forEach((k) => { st[k] = ''; }); st.page = 1; location.hash = '#/jadwal'; };
  const panel = h('aside', { class: 'card filters', 'aria-label': 'Filter jadwal' },
    h('div', { class: 'row between' }, h('h2', {}, 'Cari perjalanan'), h('button', { class: 'btn ghost sm', type: 'button', onclick: reset, title: 'Reset filter' }, '↺')),
    routeBox,
    h('h2', { class: 'filters-sub' }, 'Filter tambahan'),
    field('Kata kunci', qIn),
    field('Kategori', sel('category', cats.map((c) => [c.id, c.name]), 'Semua kategori')),
    field('Kelas pelayanan', classSel),
    field('Wilayah (DAOP/DIVRE)', sel('area', areas.map((a) => [a.code, a.name]), 'Semua wilayah')),
    field('Melewati stasiun', txt('station', 'mis. JNG atau Cirebon')),
    field('Jenis lewat', modeSel),
    field('Jenis operasi', facSel),
    field('Urutkan', sortSel), dl);
  panel.addEventListener('input', fillDl);
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Tampilan' }, [['list', 'List'], ['card', 'Card'], ['table', 'Table']].map(([v, l]) => h('button', { type: 'button', 'data-v': v, 'aria-pressed': String(view === v), onclick: (e) => { view = v; try { localStorage.setItem('view', v); } catch { /* ignore */ } seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v))); if (last) draw(last); } }, l)));
  const syncSeg = () => seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === view)));
  // Export the whole filtered result set (by re-running the same search page by page).
  const exportCols = () => [
    { key: 'no', label: 'no_ka' }, { key: 'name', label: 'nama_ka' }, { key: 'relasi', label: 'relasi' },
    { key: 'category', label: 'kategori', value: (r) => CAT[r.category] || r.category }, { key: 'class', label: 'kelas' },
    { key: 'origin_code', label: 'kode_asal' }, { key: 'origin_name', label: 'nama_asal' },
    { key: 'dest_code', label: 'kode_tujuan' }, { key: 'dest_name', label: 'nama_tujuan' },
    { key: 'dep', label: 'berangkat', value: (r) => r.seg_dep || r.dep || '' },
    { key: 'arr', label: 'tiba', value: (r) => r.seg_arr || r.arr || '' },
    { key: 'n_stops', label: 'jumlah_stasiun' }, { key: 'facultative', label: 'fakultatif', value: (r) => r.facultative ? 'ya' : 'tidak' },
  ];
  const exportName = () => {
    const head = st.origin && st.dest ? 'jadwal-' + slug(st.origin) + '-ke-' + slug(st.dest) : 'jadwal';
    return head + '-' + stamp() + '.csv';
  };
  // Page through the API with a larger limit, capped so a runaway filter cannot hammer the server.
  const fetchAll = async () => {
    const base = Object.fromEntries(KEYS.filter((k) => k !== 'page').map((k) => [k, st[k]]));
    const rows = [], LIMIT = 100, MAX = 3000;
    for (let page = 1; page <= Math.ceil(MAX / LIMIT); page++) {
      const r = await api('/trains', { ...base, limit: LIMIT, page });
      rows.push(...r.items);
      if (!r.items.length || page >= r.pages) break;
    }
    return rows;
  };
  let exporting = false;
  const exportCur = async () => {
    if (exporting) return;
    exporting = true; exportBtn.disabled = true; exportBtn.textContent = 'Menyiapkan…';
    try { downloadCsv(exportName(), exportCols(), await fetchAll()); }
    catch (e) { clear(results).append(errorBox(e, load)); }
    finally { exporting = false; exportBtn.disabled = false; exportBtn.textContent = '⬇ Ekspor CSV'; }
  };
  const exportBtn = h('button', { class: 'btn ghost sm no-print', type: 'button', onclick: exportCur, title: 'Unduh seluruh hasil pencarian sebagai CSV' }, '⬇ Ekspor CSV');
  const printBtn = h('button', { class: 'btn ghost sm no-print', type: 'button', onclick: () => printSchedule({ items: last ? last.items : [], total: last ? last.total : 0, segment: last && last.segment, rows: () => fetchAll(), cols: exportCols() }) }, '🖨 Cetak');
  main.append(h('div', { class: 'wrap' },
    h('div', { class: 'page-h' }, h('h1', {}, 'Jadwal Kereta Api'), h('p', {}, 'Cari perjalanan dari satu stasiun ke stasiun lain, lengkap dengan jam berangkat. Filter dan pengurutan tersimpan pada tautan halaman.')),
    h('div', { class: 'layout' }, panel, h('div', {}, h('div', { class: 'row between', style: 'margin-bottom:1rem' }, h('div', { class: 'row grow' }, exportBtn, printBtn), seg), results))));
  let last = null, seq = 0;
  async function load() {
    const my = ++seq; sync(); clear(results).append(skeleton());
    try {
      const r = await api('/trains', { ...Object.fromEntries(KEYS.map((k) => [k, st[k]])), limit: st.limit });
      if (my !== seq || !alive()) return; last = r; draw(r);
    } catch (e) { if (my === seq) { clear(results).append(errorBox(e, load)); } }
  }
  // Times shown per row: the segment's own boarding/alighting times when a route was searched,
  // otherwise the whole-journey times.
  const depOf = (t) => (t.seg_dep ? time(t.seg_dep, t.seg_day_dep) : h('span', {}, t.dep || '–'));
  const arrOf = (t) => (t.seg_arr ? time(t.seg_arr, t.seg_day_arr) : h('span', {}, t.arr || '–'));
  function segSummary(r) {
    const m = r.segment; if (!m) return null;
    if (m.from && m.to && m.ordered) {
      return h('div', { class: 'seg-summary' },
        h('span', { class: 'seg-route' }, h('b', {}, m.from.code), ' → ', h('b', {}, m.to.code)),
        h('span', { class: 'small muted' }, (m.from.name || '') + ' ke ' + (m.to.name || '')),
        m.dep_after ? h('span', { class: 'badge ok' }, 'berangkat ≥ ' + m.dep_after) : null);
    }
    const missingFrom = m.asked_from && !m.from;
    const missingTo = m.asked_to && !m.to;
    if (missingFrom || missingTo) {
      return h('div', { class: 'note small' }, 'Stasiun ' + (missingFrom ? 'asal' : 'tujuan') + ' tidak ditemukan. Periksa kembali kode atau nama stasiunnya.');
    }
    if ((m.from && !m.ordered) || (m.to && !m.ordered)) {
      return h('div', { class: 'note small' }, 'Isi kedua stasiun (asal dan tujuan) untuk mencari perjalanan dari → ke. Saat ini ' +
        'hanya ' + (m.from ? 'asal ' + (m.from.name || m.from.code) : 'tujuan ' + (m.to.name || m.to.code)) + ' yang disaring.');
    }
    return null;
  }
  function draw(r) {
    clear(results);
    syncSeg();
    const summary = segSummary(r);
    if (summary) results.append(summary);
    if (!r.items.length) {
      const m = r.segment;
      const missing = m && ((m.from && !m.ordered) || (m.to && !m.ordered));
      const fromUnresolved = m && !m.from;
      const why = missing
        ? 'Lengkapi stasiun asal dan tujuan untuk mencari perjalanan dari → ke.'
        : fromUnresolved
          ? 'Stasiun asal tidak ditemukan. Periksa kembali kode atau nama stasiunnya.'
          : 'Tidak ada perjalanan yang cocok dengan filter.';
      // No direct train for a "from -> to" search: offer the transfer planner for the same pair.
      const tryTransfer = m && m.from && m.to && m.ordered
        ? h('a', { class: 'btn ghost sm', href: '#/rencana?from=' + encodeURIComponent(m.from.code) + '&to=' + encodeURIComponent(m.to.code) + (m.dep_after ? '&after=' + encodeURIComponent(m.dep_after) : '') }, 'Coba cari dengan 1 transit')
        : null;
      results.append(empty(why, h('div', { class: 'row', style: 'justify-content:center;margin-top:.6rem' },
        h('button', { class: 'btn ghost sm', onclick: reset }, 'Reset filter'), tryTransfer)));
      return;
    }
    results.append(h('p', { class: 'muted small' }, h('b', {}, r.total.toLocaleString('id-ID')), ' perjalanan ditemukan'));
    if (view === 'table') {
      results.append(h('div', { class: 'tw' }, h('table', {},
        h('thead', {}, h('tr', {}, ['No. KA', 'Nama', 'Relasi', 'Kelas', 'Berangkat', 'Tiba', 'Stasiun', 'Wilayah', ''].map((x, i) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, r.items.map((t) => h('tr', {},
          h('td', {}, h('a', { href: trainHref(t.id) }, h('strong', {}, t.no))),
          h('td', {}, t.name, t.facultative ? h('span', { class: 'badge fak', style: 'margin-left:.4rem' }, 'Fakultatif') : null),
          h('td', { class: 'small' }, t.origin_name + ' → ' + t.dest_name),
          h('td', {}, CAT[t.category] + (t.class ? ' · ' + t.class : '')),
          h('td', { class: 't' }, depOf(t)), h('td', { class: 't' }, arrOf(t)),
          h('td', { class: 't' }, String(t.n_stops)),
          h('td', { class: 'small' }, t.areas.join(', ') || '–'),
          h('td', {}, favButton('train', t.id, { inline: true, name: t.name }))))))));
    } else {
      results.append(h('div', { class: view === 'card' ? 'cards' : 'list' }, r.items.map((t) => h('div', { class: 'item' },
        view === 'card' ? null : h('span', { class: 'no' }, t.no),
        h('div', {}, h('a', { class: 'stretch', href: trainHref(t.id) }, h('strong', {}, (view === 'card' ? t.no + ' · ' : '') + t.name)), h('div', { class: 'small muted' }, (t.origin_name || '?') + ' (' + t.origin_code + ') → ' + (t.dest_name || '?') + ' (' + t.dest_code + ')'), h('div', { style: 'margin-top:.35rem' }, trainChips(t)), t.areas.length ? h('div', { class: 'chips', style: 'margin-top:.35rem' }, t.areas.map((a) => h('span', { class: 'badge area' }, a))) : null),
        h('div', { class: 'times' }, depOf(t), ' → ', arrOf(t), h('div', { class: 'small muted', style: 'font-weight:400' }, t.n_stops + ' stasiun tercantum')), favButton('train', t.id, { name: t.name })))));
    }
    results.append(pager(r, (p) => { st.page = p; load(); window.scrollTo(0, 0); }));
  }
  load();
}
