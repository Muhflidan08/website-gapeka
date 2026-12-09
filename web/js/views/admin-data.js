// Admin > Data GAPEKA: CRUD for trains / schedules / stations / categories, import & export, change history.
import { api, send, upload } from '../api.js';
import { h, put, clear, debounce, toast, skeleton, empty, errorBox, pager, readQuery } from '../ui.js';
import { modal, confirmDialog, promptDialog, fullDate } from '../social.js';
const D = '/admin/data';
const SUBS = [['kereta', 'Kereta & jadwal'], ['stasiun', 'Stasiun'], ['koordinat', 'Koordinat'], ['kategori', 'Kategori'], ['impor', 'Impor / Ekspor'], ['riwayat', 'Riwayat'], ['versi', 'Versi GAPEKA']];
// All data screens are bound to one version. Kept in the hash so links/refresh stay put.
let CUR_VERSION = '';
let OPTS = null, OPTS_VER = null;
const opts = async () => (OPTS && OPTS_VER === CUR_VERSION ? OPTS : (OPTS = await api(D + '/options', { version: CUR_VERSION }), OPTS_VER = CUR_VERSION, OPTS));
const link = (sub, extra = '') => '#/admin?tab=data&sub=' + sub + (CUR_VERSION ? '&version=' + encodeURIComponent(CUR_VERSION) : '') + extra;
const ACTION = { create: 'Baru', update: 'Diperbarui', unchanged: 'Tidak berubah', skip_duplicate: 'Dilewati (sudah ada)', error: 'Gagal' };
const VSTATUS = { draft: ['Draf', 'fak'], active: ['Aktif', 'ok'], archived: ['Arsip', 'st-ditolak'] };

export default async function data(body, alive) {
  const q = readQuery(); const sub = SUBS.some(([k]) => k === q.sub) ? q.sub : 'kereta';
  CUR_VERSION = q.version ? String(q.version) : '';
  const out = h('div', {});
  clear(body); put(body, out);
  let o;
  try { o = await opts(); } catch (e) { put(out, errorBox(e)); return; }
  if (!alive()) return;
  // The server resolves an empty/unknown version to the active one; adopt it so links stay concrete.
  CUR_VERSION = o.version || CUR_VERSION;
  const vs = o.versions || []; const cur = vs.find((v) => v.id === CUR_VERSION);
  const tabs = h('nav', { class: 'adm-tabs', style: 'margin-top:0', 'aria-label': 'Bagian data' }, SUBS.map(([k, l]) => h('a', { href: link(k), 'aria-current': k === sub ? 'page' : null }, l)));
  const sel = h('select', { 'aria-label': 'Versi GAPEKA', onchange: (e) => { location.hash = '#/admin?tab=data&sub=' + sub + '&version=' + encodeURIComponent(e.target.value); } },
    vs.map((v) => h('option', { value: v.id, selected: v.id === CUR_VERSION }, (v.name || v.id) + (v.status === 'active' ? ' · aktif' : v.status === 'draft' ? ' · draf' : ' · arsip'))));
  put(out, tabs, h('div', { class: 'row between wrap-r', style: 'margin:.2rem 0 .8rem;gap:.6rem' },
    h('div', { class: 'row', style: 'gap:.5rem;align-items:center' }, h('span', { class: 'small muted' }, 'Versi:'), sel,
      cur ? h('span', { class: 'badge ' + (VSTATUS[cur.status] ? VSTATUS[cur.status][1] : '') }, VSTATUS[cur.status] ? VSTATUS[cur.status][0] : cur.status) : null),
    h('a', { class: 'small', href: link('versi') }, 'Kelola versi →')));
  if (sub === 'kereta' && q.train) return trainEditor(out, q.train, o, alive);
  const refresh = () => { OPTS = null; CUR_VERSION = ''; return data(body, alive); };
  return { kereta, stasiun, koordinat, kategori, impor, riwayat, versi }[sub](out, o, alive, refresh);
}
// All admin-data mutations are version-scoped; this wrapper keeps the version on every call.
const apiV = (path, params = {}) => api(path, { ...params, version: CUR_VERSION });

// ---------- generic helpers
function paged(box, alive, { path, filters = [], render, emptyMsg, limit = 15, wrap = 'div' }) {
  const st = { page: 1 }; filters.forEach((f) => { st[f.key] = ''; });
  const bar = h('div', { class: 'row wrap-r', style: 'margin-bottom:.8rem' }), out = h('div', { 'aria-live': 'polite' });
  filters.forEach((f) => bar.append(f.type === 'select'
    ? h('select', { 'aria-label': f.label, onchange: (e) => { st[f.key] = e.target.value; st.page = 1; load(); } }, f.options.map(([v, l]) => h('option', { value: v }, l)))
    : h('input', { type: 'search', placeholder: f.label, 'aria-label': f.label, oninput: debounce((e) => { st[f.key] = e.target.value.trim(); st.page = 1; load(); }, 350) })));
  put(box, bar, out);
  async function load() {
    clear(out); put(out, skeleton(3));
    try { const r = await api(path, { ...st, limit, version: CUR_VERSION }); if (!alive()) return; clear(out); if (!r.items.length) { put(out, empty(emptyMsg)); return; } put(out, render(r.items, load, r)); put(out, pager(r, (p) => { st.page = p; load(); })); }
    catch (e) { clear(out); put(out, errorBox(e, load)); }
  }
  load(); return { reload: load, bar };
}
// builds label+control rows; values() returns an object; fail(e) marks the offending field
function buildForm(fields) {
  const ctl = {};
  const nodes = fields.map((f) => {
    let el;
    if (f.type === 'select') el = h('select', { name: f.name }, (f.options || []).map(([v, l]) => h('option', { value: v, selected: String(f.value ?? '') === String(v) }, l)));
    else if (f.type === 'checkbox') el = h('input', { type: 'checkbox', name: f.name, checked: !!f.value });
    else el = h('input', { type: f.type || 'text', name: f.name, value: f.value ?? '', maxlength: f.max, placeholder: f.placeholder || '', step: f.step, list: f.list, readonly: f.readonly || null, autocomplete: 'off' });
    ctl[f.name] = el;
    return h('label', { class: f.type === 'checkbox' ? 'small' : 'f' + (f.full ? ' full' : ''), style: f.type === 'checkbox' ? 'display:flex;gap:.4rem;align-items:center' : null }, f.type === 'checkbox' ? [el, ' ' + f.label] : [f.label, el], f.hint ? h('span', { class: 'small muted', style: 'font-weight:400' }, f.hint) : null);
  });
  return { nodes, values: () => Object.fromEntries(fields.map((f) => [f.name, f.type === 'checkbox' ? ctl[f.name].checked : ctl[f.name].value])),
    mark: (e) => { Object.values(ctl).forEach((c) => c.removeAttribute('aria-invalid')); const c = e && e.field && ctl[e.field]; if (c) { c.setAttribute('aria-invalid', 'true'); c.focus(); } } };
}
function formModal({ title, fields, submit = 'Simpan', onSubmit }) {
  const form = buildForm(fields), err = h('div', { class: 'ferr', role: 'alert' }); const btn = h('button', { class: 'btn', type: 'button' }, submit);
  const d = modal(title, [h('div', { class: 'formgrid' }, form.nodes), err], [h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Batal'), btn]);
  d.classList.add('wide');
  btn.addEventListener('click', async () => { err.textContent = ''; btn.disabled = true; try { await onSubmit(form.values()); d.close(); } catch (e) { err.textContent = e.message; form.mark(e); btn.disabled = false; } });
  return d;
}
const areaOpts = (o, first) => [['', first], ...o.areas.map((a) => [a.code, a.name])];
const coord = (s) => (s.lat != null ? s.lat.toFixed(4) + ', ' + s.lon.toFixed(4) : '–');
const trainFields = (o, t = {}) => [
  { name: 'no', label: 'Nomor KA *', value: t.no, max: 24 }, { name: 'name', label: 'Nama KA *', value: t.name, max: 80 }, { name: 'relasi', label: 'Relasi *', value: t.relasi, max: 120, placeholder: 'mis. GMR - SLO', full: true },
  { name: 'region_doc', label: 'Wilayah dokumen *', value: t.region_doc || 'JAWA', list: 'dl-regions', max: 20, hint: 'Menentukan ID otomatis: WILAYAH:NOMOR' },
  { name: 'category', label: 'Kategori *', type: 'select', value: t.category, options: o.categories.map((c) => [c.id, c.name]) },
  { name: 'subcategory', label: 'Subkategori', value: t.subcategory, max: 60 }, { name: 'class', label: 'Kelas pelayanan', value: t.class, max: 60 },
  { name: 'operator', label: 'Penyelenggara', value: t.operator, max: 40 }, { name: 'km', label: 'Jarak (km)', value: t.km, max: 12 },
  { name: 'facultative', label: 'Perjalanan fakultatif', type: 'checkbox', value: t.facultative }];

// ---------- trains list
function kereta(box, o, alive) {
  put(box, h('datalist', { id: 'dl-regions' }, o.regions.map((r) => h('option', { value: r }))));
  const add = h('button', { class: 'btn', type: 'button', onclick: () => formModal({ title: 'Tambah kereta api', submit: 'Buat KA',
    fields: [...trainFields(o), { name: 'id', label: 'ID khusus (opsional)', max: 90, hint: 'Hanya bila nomor sama dengan KA lain, mis. JAWA:2701F#GMR-SBI', full: true }],
    onSubmit: async (v) => { const body = { ...v }; if (!body.id.trim()) delete body.id; const r = await send('POST', D + '/trains', { ...body, version: CUR_VERSION }); toast('KA dibuat. Lengkapi jadwal stasiunnya.'); location.hash = link('kereta', '&train=' + encodeURIComponent(r.id)); } }) }, '+ Tambah kereta');
  put(box, h('div', { class: 'row between', style: 'margin-bottom:.8rem' }, h('p', { class: 'small muted', style: 'margin:0' }, 'Semua perubahan tercatat di riwayat dan langsung tampil di situs publik.'), add));
  const holder = h('div', {}); put(box, holder);
  paged(holder, alive, { path: D + '/trains', emptyMsg: 'Tidak ada kereta yang cocok.',
    filters: [{ key: 'q', label: 'Cari nama, nomor, atau relasi' }, { key: 'category', type: 'select', label: 'Kategori', options: [['', 'Semua kategori'], ...o.categories.map((c) => [c.id, c.name])] }, { key: 'region', type: 'select', label: 'Wilayah', options: [['', 'Semua wilayah'], ...o.regions.map((r) => [r, r])] }],
    render: (items, reload) => h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['No', 'Nama', 'Relasi', 'Kategori', 'Jam', 'Stasiun', ''].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, items.map((t) => h('tr', {}, h('td', {}, h('strong', {}, t.no)), h('td', {}, t.name, t.facultative ? h('span', { class: 'badge fak', style: 'margin-left:.4rem' }, 'F') : null), h('td', {}, t.relasi), h('td', {}, t.category + (t.class ? ' · ' + t.class : '')), h('td', { class: 't' }, (t.dep || '–') + ' → ' + (t.arr || '–')), h('td', {}, String(t.n_stops)),
        h('td', { style: 'white-space:nowrap' }, h('a', { class: 'btn ghost sm', href: link('kereta', '&train=' + encodeURIComponent(t.id)) }, 'Edit & jadwal'), ' ',
          h('button', { class: 'btn ghost sm danger', type: 'button', onclick: async () => { const c = await promptDialog({ title: 'Hapus KA ' + t.no + ' ' + t.name, label: 'Ketik nomor KA (' + t.no + ') untuk konfirmasi. Jadwalnya ikut terhapus; riwayat tetap menyimpan salinannya.', required: true, confirmText: 'Hapus', danger: true, multiline: false, max: 30 }); if (c == null) return; try { await send('DELETE', D + '/trains/' + encodeURIComponent(t.id), { confirm: c }); toast('KA dihapus'); reload(); } catch (e) { toast(e.message); } } }, 'Hapus')))))))
  });
}

// ---------- train editor (metadata + schedule)
async function trainEditor(box, id, o, alive) {
  put(box, skeleton(3));
  let t; try { t = await apiV(D + '/trains/' + encodeURIComponent(id)); } catch (e) { clear(box); put(box, e.status === 404 ? empty('KA tidak ditemukan.', h('a', { class: 'btn sm', href: link('kereta') }, 'Kembali ke daftar')) : errorBox(e)); return; }
  if (!alive()) return; clear(box);
  put(box, h('datalist', { id: 'dl-regions' }, o.regions.map((r) => h('option', { value: r }))), h('datalist', { id: 'dl-adm-st' }));
  const sum = h('span', { class: 'muted small' });
  const showSum = () => { sum.textContent = (t.dep || '–') + ' → ' + (t.arr || '–') + ' · ' + t.n_stops + ' stasiun'; };
  // metadata
  const form = buildForm(trainFields(o, t)), merr = h('div', { class: 'ferr', role: 'alert' });
  const saveMeta = h('button', { class: 'btn', type: 'button', onclick: async () => { merr.textContent = ''; merr.className = 'ferr'; try { await send('PATCH', D + '/trains/' + encodeURIComponent(t.id), form.values()); merr.className = 'ferr fok'; merr.textContent = 'Data KA disimpan.'; toast('Data KA disimpan'); } catch (e) { merr.textContent = e.message; form.mark(e); } } }, 'Simpan data KA');
  // schedule
  const KIND = o.kinds.filter((k) => k.kind !== 'start' && k.kind !== 'end');
  let rows = t.stops.map((s) => ({ code: s.code, kind: s.kind, arr: s.arr || '', dep: s.dep || '', note: s.note || '' }));
  if (!rows.length) rows = [{ code: '', kind: 'start', arr: '', dep: '', note: '' }, { code: '', kind: 'end', arr: '', dep: '', note: '' }];
  let rowErr = {}, dirty = false; const dirtyTag = h('span', { class: 'dirty' }), tbody = h('tbody', {}), gerr = h('div', { class: 'ferr', role: 'alert' }), warn = h('div', {});
  const markDirty = () => { dirty = true; dirtyTag.textContent = '● Belum disimpan'; };
  const fixKinds = () => { rows.forEach((r, i) => { if (i === 0) r.kind = 'start'; else if (i === rows.length - 1) r.kind = 'end'; else if (r.kind === 'start' || r.kind === 'end') r.kind = 'stop'; }); };
  const fillDl = debounce(async (v) => { if (v.length < 2) return; try { const r = await apiV(D + '/stations', { q: v, limit: 12 }); const dl = document.getElementById('dl-adm-st'); if (!dl) return; clear(dl); r.items.forEach((s) => dl.append(h('option', { value: s.code }, s.name))); } catch { /* ignore */ } }, 250);
  function drawRows() {
    clear(tbody);
    rows.forEach((r, i) => {
      const first = i === 0, last = i === rows.length - 1, e = rowErr[i + 1];
      const code = h('input', { class: 'code', value: r.code, list: 'dl-adm-st', maxlength: 8, 'aria-label': 'Kode stasiun baris ' + (i + 1), oninput: (ev) => { r.code = ev.target.value.trim().toUpperCase(); markDirty(); fillDl(ev.target.value.trim()); } });
      const kind = h('select', { 'aria-label': 'Jenis baris ' + (i + 1), disabled: first || last, onchange: (ev) => { r.kind = ev.target.value; markDirty(); sync(); } },
        first ? h('option', {}, 'Berangkat (awal)') : last ? h('option', {}, 'Tiba (akhir)') : KIND.map((k) => h('option', { value: k.kind, selected: r.kind === k.kind }, k.label.replace(/ \(.*\)$/, ''))));
      const arr = h('input', { type: 'time', value: r.arr, 'aria-label': 'Jam datang baris ' + (i + 1), oninput: (ev) => { r.arr = ev.target.value; markDirty(); } });
      const dep = h('input', { type: 'time', value: r.dep, 'aria-label': 'Jam berangkat baris ' + (i + 1), oninput: (ev) => { r.dep = ev.target.value; markDirty(); } });
      const note = h('input', { class: 'note', value: r.note, maxlength: 300, placeholder: 'Catatan', 'aria-label': 'Catatan baris ' + (i + 1), oninput: (ev) => { r.note = ev.target.value; markDirty(); } });
      const sync = () => { const k = r.kind; arr.disabled = !(k === 'stop' || k === 'end'); dep.disabled = !(k === 'stop' || k === 'start' || k === 'pass' || k === 'single_time'); if (arr.disabled) { arr.value = ''; r.arr = ''; } if (dep.disabled) { dep.value = ''; r.dep = ''; } dep.title = k === 'pass' || k === 'single_time' ? 'Jam lintas' : ''; }; sync();
      const mv = (d) => { const j = i + d; [rows[i], rows[j]] = [rows[j], rows[i]]; fixKinds(); markDirty(); rowErr = {}; drawRows(); };
      tbody.append(h('tr', { class: e ? 'err' : '' }, h('td', {}, String(i + 1)), h('td', {}, code), h('td', {}, kind), h('td', {}, arr), h('td', {}, dep), h('td', {}, note),
        h('td', { style: 'white-space:nowrap' }, h('button', { class: 'iconb', type: 'button', disabled: i === 0, 'aria-label': 'Naikkan baris ' + (i + 1), onclick: () => mv(-1) }, '↑'), ' ', h('button', { class: 'iconb', type: 'button', disabled: last, 'aria-label': 'Turunkan baris ' + (i + 1), onclick: () => mv(1) }, '↓'), ' ',
          h('button', { class: 'iconb', type: 'button', disabled: rows.length <= 2, 'aria-label': 'Hapus baris ' + (i + 1), onclick: () => { rows.splice(i, 1); fixKinds(); markDirty(); rowErr = {}; drawRows(); } }, '✕'))));
      if (e) tbody.append(h('tr', { class: 'rowerr' }, h('td', {}), h('td', { colspan: 6 }, e.join(' · '))));
    });
  }
  const addRow = () => { rows.splice(rows.length - 1, 0, { code: '', kind: 'stop', arr: '', dep: '', note: '' }); markDirty(); drawRows(); };
  // Saves the schedule. Uses fetch directly (not api()) so that the per-row validation errors returned by the server can be shown on the rows.
  const saveSched = h('button', { class: 'btn', type: 'button' }, 'Simpan jadwal');
  saveSched.addEventListener('click', async () => {
    gerr.textContent = ''; gerr.className = 'ferr'; rowErr = {}; clear(warn); saveSched.disabled = true;
    const res = await fetch('/api' + D + '/trains/' + encodeURIComponent(t.id) + '/stops?version=' + encodeURIComponent(CUR_VERSION || ''), { method: 'PUT', headers: { 'content-type': 'application/json', 'x-requested-with': 'gapeka' }, body: JSON.stringify({ stops: rows.map((x) => ({ station_code: x.code, kind: x.kind, arr: x.arr, dep: x.dep, note: x.note })) }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : { error: 'Tidak dapat terhubung ke server.' };
    if (res && res.ok) {
      t.dep = j.train.dep; t.arr = j.train.arr; t.n_stops = j.train.n_stops; showSum(); dirty = false; dirtyTag.textContent = ''; gerr.className = 'ferr fok'; gerr.textContent = 'Jadwal disimpan.'; toast('Jadwal disimpan');
      if (j.warnings.length) put(warn, h('div', { class: 'note' }, h('strong', {}, 'Periksa kembali:'), j.warnings.map((w) => h('div', { class: 'small' }, '• ' + w))));
    } else {
      if (res && res.status === 401) document.dispatchEvent(new CustomEvent('unauthorized'));
      gerr.textContent = j.error || 'Gagal menyimpan.';
      (j.errors || []).forEach((e) => { if (e.row) (rowErr[e.row] ||= []).push(String(e.message).replace(/^Baris \d+: /, '')); });
      if (Object.keys(rowErr).length) gerr.textContent = 'Jadwal belum disimpan: periksa ' + Object.keys(rowErr).length + ' baris bertanda merah.';
    }
    drawRows(); saveSched.disabled = false;
  });
  put(box, h('nav', { class: 'crumbs' }, h('a', { href: link('kereta') }, '← Daftar kereta'), h('span', {}, '›'), h('span', { 'aria-current': 'page' }, 'KA ' + t.no + ' ' + t.name)),
    h('div', { class: 'row between wrap-r' }, h('h2', { style: 'margin:0' }, t.name + ' (' + t.no + ')'), h('a', { class: 'btn ghost sm', href: '#/kereta/' + encodeURIComponent(t.id), target: '_blank', rel: 'noopener' }, 'Lihat di situs ↗')),
    h('div', { class: 'card', style: 'margin:1rem 0' }, h('h3', {}, 'Data kereta'), h('div', { class: 'formgrid' }, form.nodes), merr, h('div', { style: 'margin-top:.7rem' }, saveMeta), h('p', { class: 'small muted', style: 'margin:.5rem 0 0' }, 'ID: ' + t.id + ' (tidak dapat diubah).')),
    h('div', { class: 'card' }, h('div', { class: 'row between wrap-r' }, h('h3', { style: 'margin:0' }, 'Jadwal per stasiun'), h('span', {}, sum, ' ', dirtyTag)),
      h('p', { class: 'small muted' }, 'Jam hanya diisi bila ada di sumber; jenis "berhenti tanpa jam" dan "tidak tercantum" tidak menyimpan jam. Lewat tengah malam dihitung otomatis.'),
      h('div', { class: 'tw' }, h('table', { class: 'sched' }, h('thead', {}, h('tr', {}, ['#', 'Stasiun (kode)', 'Jenis', 'Datang', 'Berangkat / lintas', 'Catatan', ''].map((x) => h('th', { scope: 'col' }, x)))), tbody)),
      warn, gerr, h('div', { class: 'row', style: 'margin-top:.7rem' }, h('button', { class: 'btn ghost', type: 'button', onclick: addRow }, '+ Tambah stasiun'), saveSched)));
  showSum(); drawRows();
}

// ---------- stations
function stationFields(o, s = {}, edit = false) {
  return [{ name: 'code', label: 'Kode *', value: s.code, max: 8, readonly: edit, hint: edit ? 'Kode tidak dapat diubah.' : '1–8 huruf/angka' }, { name: 'name', label: 'Nama stasiun *', value: s.name, max: 80 },
    { name: 'area', label: 'DAOP/DIVRE', type: 'select', value: s.area || '', options: areaOpts(o, 'Belum ditentukan') }, { name: 'island', label: 'Pulau', type: 'select', value: s.island || '', options: [['', 'Otomatis dari wilayah'], ...o.islands.map((i) => [i, i])] },
    { name: 'kab_kota', label: 'Kabupaten/Kota', value: s.kab_kota, max: 80 }, { name: 'provinsi', label: 'Provinsi', value: s.provinsi, max: 60 },
    { name: 'lat', label: 'Lintang', value: s.lat ?? '', placeholder: 'mis. -6.1767', hint: 'Isi lintang dan bujur sekaligus, atau kosongkan.' }, { name: 'lon', label: 'Bujur', value: s.lon ?? '', placeholder: 'mis. 106.8306' }];
}
function stasiun(box, o, alive) {
  const add = h('button', { class: 'btn', type: 'button', onclick: () => formModal({ title: 'Tambah stasiun', submit: 'Tambah', fields: stationFields(o), onSubmit: async (v) => { await send('POST', D + '/stations', v); toast('Stasiun ditambahkan'); h2.reload(); } }) }, '+ Tambah stasiun');
  put(box, h('div', { class: 'row between', style: 'margin-bottom:.8rem' }, h('p', { class: 'small muted', style: 'margin:0' }, 'Stasiun baru baru tampil di daftar publik setelah dipakai pada jadwal sebuah KA.'), add));
  const holder = h('div', {}); put(box, holder);
  const h2 = paged(holder, alive, { path: D + '/stations', emptyMsg: 'Tidak ada stasiun yang cocok.', limit: 20,
    filters: [{ key: 'q', label: 'Cari kode, nama, atau kabupaten' }, { key: 'area', type: 'select', label: 'Wilayah', options: [['', 'Semua wilayah'], ['_none', 'Belum ada wilayah'], ...o.areas.map((a) => [a.code, a.name])] }, { key: 'used', type: 'select', label: 'Pemakaian', options: [['', 'Semua'], ['1', 'Dipakai jadwal'], ['0', 'Belum dipakai']] }],
    render: (items, reload) => h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['Kode', 'Nama', 'Wilayah', 'Kab/Kota', 'Koordinat', 'KA', ''].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, items.map((s) => h('tr', {}, h('td', {}, h('strong', {}, s.code)), h('td', {}, s.name), h('td', {}, s.area || h('span', { class: 'muted' }, 'belum ada')), h('td', {}, s.kab_kota || '–'), h('td', { class: 't' }, coord(s)), h('td', {}, String(s.trains)),
        h('td', { style: 'white-space:nowrap' }, h('button', { class: 'btn ghost sm', type: 'button', onclick: () => formModal({ title: 'Edit stasiun ' + s.code, fields: stationFields(o, s, true), onSubmit: async (v) => { const b = { ...v }; delete b.code; await send('PATCH', D + '/stations/' + encodeURIComponent(s.code), b); toast('Stasiun disimpan'); reload(); } }) }, 'Edit'), ' ',
          h('button', { class: 'btn ghost sm danger', type: 'button', onclick: async () => { const c = await promptDialog({ title: 'Hapus stasiun ' + s.name, label: 'Ketik kode stasiun (' + s.code + ') untuk konfirmasi.', required: true, confirmText: 'Hapus', danger: true, multiline: false, max: 10 }); if (c == null) return; try { await send('DELETE', D + '/stations/' + encodeURIComponent(s.code), { confirm: c }); toast('Stasiun dihapus'); reload(); } catch (e) { toast(e.message); } } }, 'Hapus'))))))) });
}

// ---------- categories
async function kategori(box, o, alive) {
  const list = h('div', {});
  const add = h('button', { class: 'btn', type: 'button', onclick: () => formModal({ title: 'Tambah kategori', fields: [{ name: 'id', label: 'ID *', max: 31, hint: 'huruf kecil, angka, _' }, { name: 'name', label: 'Nama *', max: 60 }], onSubmit: async (v) => { await send('POST', D + '/categories', v); OPTS = null; toast('Kategori ditambahkan'); load(); } }) }, '+ Tambah kategori');
  put(box, h('div', { class: 'row between', style: 'margin-bottom:.8rem' }, h('p', { class: 'small muted', style: 'margin:0' }, 'Kategori yang masih dipakai perjalanan tidak dapat dihapus.'), add), list);
  async function load() {
    clear(list); put(list, skeleton(2));
    try { const r = await apiV(D + '/categories'); if (!alive()) return; clear(list);
      put(list, h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['ID', 'Nama', 'Perjalanan', ''].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', {}, r.map((c) => h('tr', {}, h('td', {}, h('code', {}, c.id)), h('td', {}, c.name), h('td', {}, String(c.trains)),
        h('td', { style: 'white-space:nowrap' }, h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { const n = await promptDialog({ title: 'Ubah nama kategori', label: 'Nama baru', required: true, confirmText: 'Simpan', multiline: false, max: 60 }); if (n == null) return; try { await send('PATCH', D + '/categories/' + c.id, { name: n }); OPTS = null; toast('Nama diubah'); load(); } catch (e) { toast(e.message); } } }, 'Ubah nama'), ' ',
          h('button', { class: 'btn ghost sm danger', type: 'button', onclick: async () => { if (!(await confirmDialog('Hapus kategori "' + c.name + '"?', { danger: true, confirmText: 'Hapus' }))) return; try { await send('DELETE', D + '/categories/' + c.id); OPTS = null; toast('Kategori dihapus'); load(); } catch (e) { toast(e.message); } } }, 'Hapus'))))))));
    } catch (e) { clear(list); put(list, errorBox(e, load)); }
  }
  load();
}

// ---------- versions (draft / active / archived)
const VD = '/admin/versions';
async function versi(box, o, alive, refresh) {
  const list = h('div', {}); const err = h('div', { class: 'ferr', role: 'alert' });
  // After any change the top version picker must reflect the new list/active version.
  const reload = async () => { OPTS = null; if (refresh) await refresh(); };
  const add = h('button', { class: 'btn', type: 'button', onclick: () => formModal({ title: 'Buat versi GAPEKA', submit: 'Buat versi',
    fields: [{ name: 'id', label: 'ID versi *', max: 32, hint: '1–32 huruf/angka/underscore/strip, mis. 2027' }, { name: 'name', label: 'Nama *', max: 80, hint: 'mis. GAPEKA 2027' },
      { name: 'status', label: 'Status', type: 'select', value: 'draft', options: [['draft', 'Draf'], ['active', 'Aktif'], ['archived', 'Arsip']] },
      { name: 'effective_from', label: 'Mulai berlaku', type: 'date' }, { name: 'effective_to', label: 'Berakhir', type: 'date' },
      { name: 'source', label: 'Sumber', max: 120, full: true }, { name: 'notes', label: 'Catatan', max: 500, full: true }],
    onSubmit: async (v) => { await send('POST', VD, v); await reload(); } }) }, '+ Buat versi');
  put(box, h('div', { class: 'row between wrap-r', style: 'margin-bottom:.8rem' }, h('p', { class: 'small muted', style: 'margin:0' }, 'Satu versi aktif menentukan data yang tampil di situs publik. Versi lain berstatus draf atau arsip.'), add), err, list);
  async function load() {
    clear(list); put(list, skeleton(2));
    try { const r = await api(VD); if (!alive()) return; clear(list);
      const items = r.items || [];
      if (!items.length) { put(list, empty('Belum ada versi.')); return; }
      const row = (v) => {
        const actions = [];
        if (v.status !== 'active') actions.push(h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { if (!(await confirmDialog('Aktifkan versi ' + (v.name || v.id) + '? Data aktif akan berganti ke versi ini.', { confirmText: 'Aktifkan' }))) return; try { await send('POST', VD + '/' + encodeURIComponent(v.id) + '/activate', {}); await reload(); } catch (e) { toast(e.message); } } }, 'Aktifkan'));
        actions.push(h('button', { class: 'btn ghost sm', type: 'button', onclick: () => formModal({ title: 'Edit versi ' + v.id, submit: 'Simpan',
          fields: [{ name: 'name', label: 'Nama *', value: v.name, max: 80 }, { name: 'status', label: 'Status', type: 'select', value: v.status, options: [['draft', 'Draf'], ['active', 'Aktif'], ['archived', 'Arsip']] },
            { name: 'effective_from', label: 'Mulai berlaku', type: 'date', value: v.effective_from || '' }, { name: 'effective_to', label: 'Berakhir', type: 'date', value: v.effective_to || '' },
            { name: 'source', label: 'Sumber', max: 120, value: v.source || '', full: true }, { name: 'notes', label: 'Catatan', max: 500, value: v.notes || '', full: true }],
          onSubmit: async (x) => { await send('PATCH', VD + '/' + encodeURIComponent(v.id), x); await reload(); } }) }, 'Edit'));
        actions.push(h('button', { class: 'btn ghost sm', type: 'button', onclick: () => formModal({ title: 'Salin versi ' + v.id + ' ke versi kosong', submit: 'Salin',
          fields: [{ name: 'to', label: 'ID versi tujuan *', max: 32, hint: 'Versi tujuan harus sudah ada dan masih kosong.' }],
          onSubmit: async (x) => { await send('POST', VD + '/' + encodeURIComponent(v.id) + '/clone', x); await reload(); } }) }, 'Salin'));
        if (v.status !== 'active' && !(v.trains > 0)) actions.push(h('button', { class: 'btn ghost sm danger', type: 'button', onclick: async () => { if (!(await confirmDialog('Hapus versi ' + (v.name || v.id) + '?', { danger: true, confirmText: 'Hapus' }))) return; try { await send('DELETE', VD + '/' + encodeURIComponent(v.id)); await reload(); } catch (e) { toast(e.message); } } }, 'Hapus'));
        return h('tr', {},
          h('td', {}, h('code', {}, v.id)),
          h('td', {}, v.name || v.id),
          h('td', {}, h('span', { class: 'badge ' + (VSTATUS[v.status] ? VSTATUS[v.status][1] : '') }, VSTATUS[v.status] ? VSTATUS[v.status][0] : v.status)),
          h('td', { class: 'small' }, (v.effective_from || '–') + ' → ' + (v.effective_to || '–')),
          h('td', {}, String(v.trains ?? 0)), h('td', {}, String(v.stops ?? 0)),
          h('td', { class: 'small' }, v.imported_at ? fullDate(v.imported_at) : '–'),
          h('td', { style: 'white-space:nowrap' }, actions.map((a, i) => [i ? ' ' : null, a])));
      };
      put(list, h('div', { class: 'tw' }, h('table', {},
        h('thead', {}, h('tr', {}, ['ID', 'Nama', 'Status', 'Berlaku', 'KA', 'Jadwal', 'Dibuat', ''].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, items.map(row)))));
    } catch (e) { clear(list); put(list, errorBox(e, load)); }
  }
  load();
}

// ---------- import / export
function impor(box) {
  const vq = CUR_VERSION ? '&version=' + encodeURIComponent(CUR_VERSION) : '';
  const dl = (label, entity, format) => h('a', { class: 'btn ghost sm', href: '/api' + D + '/export?entity=' + entity + '&format=' + format + vq, download: '' }, label);
  put(box, h('div', { class: 'card' }, h('h3', {}, 'Ekspor data'), h('p', { class: 'small muted' }, 'Unduh data versi ' + (CUR_VERSION || 'aktif') + '. Bundle JSON memuat seluruh data versi ini dan dapat diimpor kembali sebagai cadangan.'),
    h('div', { class: 'row wrap-r' }, dl('Bundle JSON (semua)', 'bundle', 'json'), dl('Stasiun JSON', 'stations', 'json'), dl('Stasiun CSV', 'stations', 'csv'), dl('Kereta JSON', 'trains', 'json'), dl('Kereta CSV', 'trains', 'csv'), dl('Jadwal JSON', 'schedules', 'json'), dl('Jadwal CSV', 'schedules', 'csv')),
    h('p', { class: 'small muted', style: 'margin:.8rem 0 .3rem' }, 'Templat CSV kosong (hanya header):'), h('div', { class: 'row wrap-r' }, ['stations', 'trains', 'schedules'].map((e) => h('a', { class: 'btn ghost sm', href: '/api' + D + '/template?entity=' + e, download: '' }, 'Templat ' + { stations: 'stasiun', trains: 'kereta', schedules: 'jadwal' }[e]))),
    h('p', { class: 'small muted', style: 'margin:.6rem 0 0' }, 'Sel CSV yang diawali = + - @ diberi awalan \' agar aman dibuka di spreadsheet; awalan dihapus otomatis saat diimpor.')));
  const entity = h('select', { 'aria-label': 'Jenis data' }, [['stations', 'Stasiun'], ['trains', 'Kereta (boleh memuat "stops")'], ['schedules', 'Jadwal per stasiun'], ['bundle', 'Bundle JSON (stasiun + kereta + jadwal)']].map(([v, l]) => h('option', { value: v }, l)));
  const mode = h('select', { 'aria-label': 'Mode impor' }, h('option', { value: 'upsert' }, 'Tambah baru & perbarui yang sudah ada'), h('option', { value: 'add_only' }, 'Hanya tambah baru (jangan timpa)'));
  const fin = h('input', { type: 'file', accept: '.json,.csv,.xlsx', 'aria-label': 'Pilih berkas impor' }); const res = h('div', { 'aria-live': 'polite', style: 'margin-top:1rem' }); const err = h('div', { class: 'ferr', role: 'alert' });
  const go = h('button', { class: 'btn', type: 'button' }, 'Pratinjau impor');
  put(box, h('div', { class: 'card', style: 'margin-top:1rem' }, h('h3', {}, 'Impor data'), h('p', { class: 'small muted' }, 'Data diimpor ke versi ' + (CUR_VERSION || 'aktif') + '. Format: JSON, CSV (koma atau titik koma), atau Excel .xlsx (lembar pertama, baris pertama = header). Maks. 10 MB. Berkas divalidasi dan dipratinjau dulu; tidak ada yang tersimpan sebelum Anda menekan "Terapkan". Cadangan database dibuat otomatis sebelum menerapkan.'),
    h('div', { class: 'formgrid' }, h('label', { class: 'f' }, 'Jenis data', entity), h('label', { class: 'f' }, 'Mode', mode), h('label', { class: 'f full' }, 'Berkas', fin)), err, h('div', { style: 'margin-top:.7rem' }, go)), res);
  go.addEventListener('click', async () => {
    err.textContent = ''; clear(res); if (!fin.files[0]) { err.textContent = 'Pilih berkas terlebih dahulu.'; return; }
    const fd = new FormData(); fd.append('entity', entity.value); fd.append('mode', mode.value); fd.append('file', fin.files[0]); if (CUR_VERSION) fd.append('version', CUR_VERSION); go.disabled = true; go.textContent = 'Memeriksa…';
    try { showPreview(res, await upload('POST', D + '/import/preview', fd)); } catch (e) { err.textContent = e.message; } finally { go.disabled = false; go.textContent = 'Pratinjau impor'; }
  });
}
function showPreview(res, p) {
  clear(res); const c = p.counts; let onlyErr = false;
  const tbody = h('tbody', {}); const draw = () => { clear(tbody); p.rows.filter((r) => !onlyErr || r.action === 'error').forEach((r) => put(tbody, h('tr', {}, h('td', {}, String(r.n)), h('td', {}, r.entity), h('td', {}, h('code', {}, r.key)), h('td', {}, h('span', { class: 'badge act-' + r.action }, ACTION[r.action])), h('td', { class: 'small' }, r.errors && r.errors.length ? h('span', { style: 'color:var(--bad)' }, r.errors.join(' · ')) : (r.changes || []).join(', '))))); };
  const skip = h('input', { type: 'checkbox', id: 'skipinv' }); const out = h('div', { class: 'ferr', role: 'alert' });
  const commit = h('button', { class: 'btn', type: 'button' }, 'Terapkan impor'); commit.disabled = !(c.create || c.update) && !c.error;
  commit.addEventListener('click', async () => {
    out.textContent = ''; out.className = 'ferr'; if (c.error && !skip.checked) { out.textContent = c.error + ' baris tidak valid. Perbaiki berkas atau centang "Lewati baris tidak valid".'; return; }
    if (!(await confirmDialog('Terapkan impor ini? ' + c.create + ' baru dan ' + c.update + ' diperbarui. Cadangan database dibuat otomatis.', { confirmText: 'Terapkan' }))) return;
    commit.disabled = true; commit.textContent = 'Menerapkan…';
    try { const r = await send('POST', D + '/import/commit', { token: p.token, skip_invalid: skip.checked });
      clear(res); put(res, h('div', { class: 'card', style: 'border-color:var(--ok)' }, h('h3', { style: 'color:var(--ok)' }, r.message || 'Impor selesai'), h('p', { class: 'small' }, (r.counts.create || 0) + ' baru · ' + (r.counts.update || 0) + ' diperbarui · ' + (r.counts.unchanged || 0) + ' tidak berubah · ' + (r.counts.skip_duplicate || 0) + ' dilewati · ' + (r.counts.error || 0) + ' gagal'), r.backup ? h('p', { class: 'small muted' }, 'Cadangan: ' + r.backup) : null, h('a', { class: 'btn ghost sm', href: link('riwayat') }, 'Lihat riwayat impor')));
      toast('Impor diterapkan');
    } catch (e) { out.textContent = e.message; commit.disabled = false; commit.textContent = 'Terapkan impor'; }
  });
  const kp = (n, l, cls) => h('div', { class: 'card' }, h('div', { class: 'stat', style: cls || '' }, String(n)), h('div', { class: 'stat-l' }, l));
  put(res, h('div', { class: 'card' }, h('h3', {}, 'Pratinjau: ' + p.filename), h('p', { class: 'small muted' }, 'Format ' + p.format + ' · jenis ' + p.entity + ' · mode ' + (p.mode === 'add_only' ? 'hanya tambah baru' : 'tambah & perbarui') + ' · berlaku ' + Math.round(p.expires_in / 60) + ' menit'),
    h('div', { class: 'kpis' }, kp(c.create, 'Baru'), kp(c.update, 'Diperbarui'), kp(c.unchanged, 'Tidak berubah'), kp(c.skip_duplicate, 'Dilewati (sudah ada)'), kp(c.error, 'Gagal', c.error ? 'color:var(--bad)' : '')),
    p.warnings.length ? h('div', { class: 'note' }, h('strong', {}, 'Peringatan'), p.warnings.map((w) => h('div', { class: 'small' }, '• ' + w))) : null,
    h('label', { class: 'small', style: 'display:flex;gap:.4rem;align-items:center;margin:.4rem 0' }, h('input', { type: 'checkbox', onchange: (e) => { onlyErr = e.target.checked; draw(); } }), ' Tampilkan hanya baris gagal'),
    h('div', { class: 'tw', style: 'max-height:420px;overflow:auto' }, h('table', {}, h('thead', {}, h('tr', {}, ['Baris', 'Jenis', 'Kunci', 'Tindakan', 'Rincian / galat'].map((x) => h('th', { scope: 'col' }, x)))), tbody)),
    p.truncated ? h('p', { class: 'small muted' }, 'Menampilkan sebagian baris (semua galat didahulukan). Seluruh baris tetap diproses saat diterapkan.') : null,
    c.error ? h('label', { class: 'small', style: 'display:flex;gap:.4rem;align-items:center;margin-top:.6rem' }, skip, ' Lewati baris tidak valid dan terapkan sisanya') : null, out, h('div', { class: 'row', style: 'margin-top:.7rem' }, commit)));
  draw();
}

// ---------- history
function riwayat(box, o, alive) {
  let which = 'impor'; const tabs = h('div', { class: 'tabs', role: 'tablist', style: 'margin-top:0' }), body = h('div', {});
  const show = (k) => { which = k; tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.k === k))); clear(body); (k === 'impor' ? imports : changes)(body, alive); };
  [['impor', 'Riwayat impor'], ['perubahan', 'Riwayat perubahan data']].forEach(([k, l]) => tabs.append(h('button', { role: 'tab', 'data-k': k, 'aria-selected': String(k === which), onclick: () => show(k) }, l)));
  put(box, tabs, body); show('impor');
}
function imports(box, alive) {
  paged(box, alive, { path: D + '/imports', emptyMsg: 'Belum ada impor.', limit: 10,
    render: (items) => h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['#', 'Waktu', 'Admin', 'Berkas', 'Baru', 'Ubah', 'Tetap', 'Lewat', 'Gagal', 'Status', ''].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, items.map((x) => h('tr', {}, h('td', {}, String(x.id)), h('td', { class: 'small' }, fullDate(x.at)), h('td', {}, x.actor_name || '–'), h('td', {}, x.filename, h('div', { class: 'small muted' }, x.entity + ' · ' + x.format + ' · ' + (x.mode === 'add_only' ? 'tambah baru' : 'upsert'))), h('td', {}, String(x.created)), h('td', {}, String(x.updated)), h('td', {}, String(x.unchanged)), h('td', {}, String(x.skipped)), h('td', {}, String(x.failed)),
        h('td', {}, h('span', { class: 'badge ' + (x.status === 'selesai' ? 'ok' : x.status === 'gagal' ? 'st-ditolak' : 'fak') }, x.status)), h('td', { style: 'white-space:nowrap' }, h('button', { class: 'btn ghost sm', type: 'button', onclick: () => importDetail(x.id) }, 'Detail'))))))) });
}
async function importDetail(id) {
  try { const x = await api(D + '/imports/' + id);
    modal('Impor #' + x.id + ' — ' + x.filename, [h('p', { class: 'small', style: 'margin:0' }, fullDate(x.at) + ' oleh ' + (x.actor_name || '–') + ' · status ' + x.status + (x.backup ? ' · cadangan sebelum impor: ' + x.backup : '')),
      h('p', { class: 'small', style: 'margin:0' }, x.total + ' baris diproses: ' + x.created + ' baru, ' + x.updated + ' diperbarui, ' + x.unchanged + ' tidak berubah, ' + x.skipped + ' dilewati, ' + x.failed + ' gagal.'),
      x.errors.length ? h('div', {}, h('strong', {}, 'Baris gagal (' + x.errors.length + (x.failed > x.errors.length ? ' dari ' + x.failed : '') + ')'), h('div', { class: 'small', style: 'max-height:260px;overflow:auto' }, x.errors.map((e) => h('div', { style: 'padding:.2rem 0;border-bottom:1px solid var(--border)' }, 'Baris ' + e.n + ' · ' + e.entity + ' ' + e.key + ': ' + e.errors.join(' · ')))), h('a', { class: 'btn ghost sm', style: 'margin-top:.5rem', href: '/api' + D + '/imports/' + x.id + '/errors.csv', download: '' }, 'Unduh laporan gagal (CSV)')) : h('p', { class: 'small muted', style: 'margin:0' }, 'Tidak ada baris gagal.')], [h('button', { class: 'btn', type: 'button', onclick: (e) => e.currentTarget.closest('dialog').close() }, 'Tutup')]).classList.add('wide');
  } catch (e) { toast(e.message); }
}
function changes(box, alive) {
  paged(box, alive, { path: D + '/changes', emptyMsg: 'Belum ada perubahan data.', limit: 20,
    filters: [{ key: 'q', label: 'Cari ID atau admin' }, { key: 'entity', type: 'select', label: 'Entitas', options: [['', 'Semua'], ['train', 'Kereta'], ['schedule', 'Jadwal'], ['station', 'Stasiun'], ['category', 'Kategori']] }, { key: 'action', type: 'select', label: 'Aksi', options: [['', 'Semua aksi'], ['create', 'Dibuat'], ['update', 'Diubah'], ['delete', 'Dihapus'], ['replace_stops', 'Jadwal diganti']] }, { key: 'source', type: 'select', label: 'Sumber', options: [['', 'Semua sumber'], ['manual', 'Manual'], ['import', 'Impor']] }],
    render: (items) => h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['Waktu', 'Admin', 'Entitas', 'ID', 'Aksi', 'Sumber', ''].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, items.map((x) => h('tr', {}, h('td', { class: 'small' }, fullDate(x.at)), h('td', {}, x.actor_name || '–'), h('td', {}, x.entity), h('td', {}, h('code', {}, x.entity_id)), h('td', {}, x.action), h('td', {}, x.source + (x.import_id ? ' #' + x.import_id : '')), h('td', {}, h('button', { class: 'btn ghost sm', type: 'button', onclick: () => changeDetail(x.id) }, 'Lihat'))))))) });
}
async function changeDetail(id) {
  try { const x = await api(D + '/changes/' + id);
    const keys = [...new Set([...Object.keys(x.old || {}), ...Object.keys(x.new || {})])];
    const fmt = (o, other) => keys.map((k) => { const v = o && k in o ? JSON.stringify(o[k], null, 1) : '—'; const w = other && k in other ? JSON.stringify(other[k], null, 1) : '—'; const line = k + ': ' + v; return v !== w ? h('mark', {}, line + '\n') : line + '\n'; });
    modal(x.action + ' ' + x.entity + ' ' + x.entity_id, [h('p', { class: 'small', style: 'margin:0' }, fullDate(x.at) + ' oleh ' + (x.actor_name || '–') + ' · sumber ' + x.source + (x.import_id ? ' #' + x.import_id : '')),
      h('div', { class: 'diff' }, h('div', {}, h('strong', {}, 'Sebelum'), h('pre', {}, x.old ? fmt(x.old, x.new) : '(tidak ada)')), h('div', {}, h('strong', {}, 'Sesudah'), h('pre', {}, x.new ? fmt(x.new, x.old) : '(dihapus)'))), h('p', { class: 'small muted', style: 'margin:0' }, 'Bagian yang berubah ditandai.')],
      [h('button', { class: 'btn', type: 'button', onclick: (e) => e.currentTarget.closest('dialog').close() }, 'Tutup')]).classList.add('wide');
  } catch (e) { toast(e.message); }
}

// ---------- station coordinates: source import (dry-run first) + human review queue
const CD = D + '/coords';
const CST = { auto_verified: ['Dua sumber cocok (otomatis)', 'ok'], auto: ['Otomatis (satu sumber)', 'cat'], review: ['Perlu ditinjau', 'fak'], invalid: ['Koordinat sumber tidak valid', 'st-ditolak'], not_found: ['Tidak ditemukan di sumber', 'st-ditolak'], confirmed: ['Dikonfirmasi admin', 'ok'], manual: ['Diisi manual', 'ok'], rejected: ['Ditandai tidak ada', 'st-ditolak'], belum_diproses: ['Belum diproses', ''] };
const stBadge = (k) => h('span', { class: 'badge ' + (CST[k] ? CST[k][1] : '') }, CST[k] ? CST[k][0] : k);
const osm = (lat, lon) => 'https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=16/' + lat + '/' + lon;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 + '%' : '–');
async function koordinat(box, o, alive) {
  const sum = h('div', {}), up = h('div', {}), queue = h('div', {});
  put(box, sum, up, queue);
  async function loadSummary() {
    clear(sum); put(sum, skeleton(1));
    try {
      const s = await api(CD + '/summary'); if (!alive()) return; clear(sum);
      const kp = (n, l, sub) => h('div', { class: 'card' }, h('div', { class: 'stat' }, String(n)), h('div', { class: 'stat-l' }, l), sub ? h('div', { class: 'small muted' }, sub) : null);
      put(sum, h('div', { class: 'kpis' }, kp(s.in_schedules, 'Stasiun di jadwal GAPEKA'), kp(s.with_coords_in_schedules, 'Sudah punya koordinat', pct(s.with_coords_in_schedules, s.in_schedules)), kp(s.reviewed_in_schedules, 'Sudah ditinjau manusia', pct(s.reviewed_in_schedules, s.in_schedules)), kp(Math.max(0, s.in_schedules - s.with_coords_in_schedules), 'Belum punya koordinat')),
        h('div', { class: 'chips', style: 'margin-bottom:.6rem' }, Object.entries(s.by_status).map(([k, v]) => h('span', { class: 'badge' }, (CST[k] ? CST[k][0] : k) + ': ' + v.in_schedules + ' di jadwal / ' + v.n + ' total'))),
        s.runs.length ? h('p', { class: 'small muted' }, 'Proses terakhir: #' + s.runs[0].id + ' · ' + fullDate(s.runs[0].at) + ' · ' + s.runs[0].sources.map((x) => x.label).join(' + ') + ' · ' + s.runs[0].applied + ' proses diterapkan') : h('p', { class: 'small muted' }, 'Belum ada koordinat yang diimpor.'));
    } catch (e) { clear(sum); put(sum, errorBox(e)); }
  }
  // ---- upload + dry run
  const pf = h('input', { type: 'file', accept: '.json,.geojson,.csv,.xlsx', 'aria-label': 'Berkas sumber utama' }), cf = h('input', { type: 'file', accept: '.json,.geojson,.csv,.xlsx', 'aria-label': 'Berkas pembanding' });
  const pl = h('input', { type: 'text', value: 'HUBNET Kemenhub (dataset 424)', maxlength: 80, 'aria-label': 'Nama sumber utama' }), cl = h('input', { type: 'text', value: 'BIG Rupabumi Indonesia (layer 430)', maxlength: 80, 'aria-label': 'Nama sumber pembanding' });
  const err = h('div', { class: 'ferr', role: 'alert' }), res = h('div', { style: 'margin-top:1rem', 'aria-live': 'polite' }), go = h('button', { class: 'btn', type: 'button' }, 'Periksa (tidak mengubah data)');
  put(up, h('div', { class: 'card' }, h('h3', {}, 'Impor koordinat dari sumber resmi'),
    h('p', { class: 'small muted' }, 'Cocokkan berdasarkan KODE stasiun, lalu validasi nama. Koordinat tidak pernah dikarang: yang meragukan hanya disimpan sebagai kandidat untuk Anda tinjau. Pemeriksaan ini tidak mengubah database.'),
    h('details', { class: 'small', style: 'margin-bottom:.8rem' }, h('summary', { style: 'cursor:pointer;font-weight:600' }, 'Cara mendapatkan berkasnya'),
      h('ol', { style: 'margin:.4rem 0;padding-left:1.2rem' }, h('li', {}, 'HUBNET Kemenhub: buka halaman dataset “Daftar Stasiun Kereta Api di Indonesia”, tekan tombol JSON atau EXCEL di bagian Data and Resources, simpan berkasnya, lalu unggah di sini sebagai sumber utama.'),
        h('li', {}, 'BIG (pembanding, opsional): buka ', h('a', { href: 'https://geoservices.big.go.id/rbi/rest/services/BASEMAP/Rupabumi_Indonesia/MapServer/430/query?where=1%3D1&outFields=*&outSR=4326&f=json', target: '_blank', rel: 'noopener' }, 'kueri layer 430 (JSON, WGS84)'), ', simpan hasilnya sebagai berkas .json (maks. 1.000 data per permintaan), lalu unggah sebagai pembanding.')),
      h('p', { style: 'margin:0' }, 'Format yang dikenali: JSON daftar stasiun, hasil kueri ArcGIS, GeoJSON, CSV, dan Excel. Kolom dicari otomatis: kodkod/namobj/lat/lon.')),
    h('div', { class: 'formgrid' }, h('label', { class: 'f' }, 'Sumber utama (wajib)', pf), h('label', { class: 'f' }, 'Nama sumber utama', pl), h('label', { class: 'f' }, 'Sumber pembanding (opsional)', cf), h('label', { class: 'f' }, 'Nama sumber pembanding', cl)), err, h('div', { style: 'margin-top:.7rem' }, go)), res);
  go.addEventListener('click', async () => {
    err.textContent = ''; clear(res); if (!pf.files[0]) { err.textContent = 'Pilih berkas sumber utama.'; return; }
    const fd = new FormData(); fd.append('primary', pf.files[0]); fd.append('primary_label', pl.value); if (cf.files[0]) { fd.append('compare', cf.files[0]); fd.append('compare_label', cl.value); }
    go.disabled = true; go.textContent = 'Memeriksa…';
    try { showCoordPreview(res, await upload('POST', CD + '/preview', fd), () => { loadSummary(); loadQueue(); }); } catch (e) { err.textContent = e.message; } finally { go.disabled = false; go.textContent = 'Periksa (tidak mengubah data)'; }
  });
  // ---- review queue
  const st = { status: 'review', scope: '', q: '', page: 1 }; const picked = new Set();
  async function loadQueue() {
    clear(queue); put(queue, skeleton(2));
    try {
      const r = await api(CD, { ...st, limit: 15 }); if (!alive()) return; clear(queue); picked.clear();
      const bulk = h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { if (!picked.size) { toast('Pilih stasiun dahulu'); return; } try { const x = await send('POST', CD + '/confirm-bulk', { codes: [...picked] }); toast(x.confirmed + ' stasiun ditandai benar'); loadSummary(); loadQueue(); } catch (e) { toast(e.message); } } }, 'Tandai benar yang dipilih');
      put(queue, h('h3', { style: 'margin-top:1.4rem' }, 'Antrean tinjauan koordinat'),
        h('div', { class: 'row wrap-r', style: 'margin-bottom:.6rem' }, h('select', { 'aria-label': 'Status', onchange: (e) => { st.status = e.target.value; st.page = 1; loadQueue(); } }, [['review', 'Perlu ditinjau'], ['invalid', 'Koordinat sumber tidak valid'], ['not_found', 'Tidak ditemukan'], ['auto', 'Otomatis (satu sumber)'], ['auto_verified', 'Dua sumber cocok'], ['confirmed', 'Dikonfirmasi'], ['manual', 'Manual'], ['rejected', 'Ditandai tidak ada'], ['belum_diproses', 'Belum diproses'], ['', 'Semua']].map(([v, l]) => h('option', { value: v, selected: st.status === v }, l))),
          h('select', { 'aria-label': 'Cakupan', onchange: (e) => { st.scope = e.target.value; st.page = 1; loadQueue(); } }, h('option', { value: '' }, 'Hanya stasiun di jadwal'), h('option', { value: 'all', selected: st.scope === 'all' }, 'Semua stasiun')),
          h('input', { type: 'search', placeholder: 'Cari kode atau nama', value: st.q, 'aria-label': 'Cari', oninput: debounce((e) => { st.q = e.target.value.trim(); st.page = 1; loadQueue(); }, 350) }), ['auto', 'auto_verified'].includes(st.status) ? bulk : null));
      if (!r.items.length) { put(queue, empty('Tidak ada stasiun pada status ini.')); return; }
      put(queue, h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['', 'Stasiun', 'Status', 'Koordinat', 'Catatan pemeriksaan', 'Kandidat & tindakan'].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, r.items.map((x) => {
          const okc = x.candidates.filter((c) => Number.isFinite(c.lat));
          const refresh = () => { loadSummary(); loadQueue(); };
          const manual = () => formModal({ title: 'Koordinat manual ' + x.code + ' ' + x.name, submit: 'Simpan', fields: [{ name: 'lat', label: 'Lintang *', value: x.lat ?? '', placeholder: '-6.1767' }, { name: 'lon', label: 'Bujur *', value: x.lon ?? '', placeholder: '106.8306' }, { name: 'note', label: 'Catatan (mis. sumber pengecekan)', max: 300, full: true }],
            onSubmit: async (v) => { try { await send('POST', CD + '/' + encodeURIComponent(x.code) + '/accept', { lat: v.lat, lon: v.lon, note: v.note }); } catch (e) { if (e.status === 409 && await confirmDialog(e.message, { confirmText: 'Ya, koordinat benar' })) await send('POST', CD + '/' + encodeURIComponent(x.code) + '/accept', { lat: v.lat, lon: v.lon, note: v.note, force: true }); else throw e; } toast('Koordinat disimpan'); refresh(); } });
          return h('tr', {}, h('td', {}, ['auto', 'auto_verified'].includes(x.coord_status) ? h('input', { type: 'checkbox', 'aria-label': 'Pilih ' + x.code, onchange: (e) => { e.target.checked ? picked.add(x.code) : picked.delete(x.code); } }) : null),
            h('td', {}, h('strong', {}, x.code), ' ', x.name, h('div', { class: 'small muted' }, [x.kab_kota, x.area].filter(Boolean).join(' · '))), h('td', {}, stBadge(x.coord_status || 'belum_diproses'), x.coord_source ? h('div', { class: 'small muted' }, x.coord_source) : null),
            h('td', { class: 't' }, x.lat != null ? [x.lat.toFixed(5) + ', ' + x.lon.toFixed(5), h('div', {}, h('a', { class: 'small', href: osm(x.lat, x.lon), target: '_blank', rel: 'noopener' }, 'lihat di OSM ↗'))] : '–'),
            h('td', { class: 'small' }, x.flags.length ? x.flags.map((f) => h('div', {}, '• ' + f)) : (x.coord_note || '–')),
            h('td', {}, okc.map((c) => h('div', { style: 'margin-bottom:.3rem' }, h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await send('POST', CD + '/' + encodeURIComponent(x.code) + '/accept', { candidate_id: c.id }); toast('Kandidat diterima'); refresh(); } catch (e) { toast(e.message); } } }, 'Terima ' + c.source + ' ' + c.lat.toFixed(5) + ', ' + c.lon.toFixed(5)), ' ', h('a', { class: 'small', href: osm(c.lat, c.lon), target: '_blank', rel: 'noopener' }, 'OSM ↗'), c.src_name ? h('div', { class: 'small muted' }, c.src_code + ' / ' + c.src_name + (c.flags.length ? ' · ' + c.flags.join(', ') : '')) : null)),
              h('div', { class: 'row wrap-r' }, ['auto', 'auto_verified'].includes(x.coord_status) ? h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await send('POST', CD + '/' + encodeURIComponent(x.code) + '/confirm', {}); toast('Ditandai benar'); refresh(); } catch (e) { toast(e.message); } } }, 'Tandai benar') : null, h('button', { class: 'btn ghost sm', type: 'button', onclick: manual }, 'Isi manual'),
                h('button', { class: 'btn ghost sm danger', type: 'button', onclick: async () => { const n = await promptDialog({ title: 'Tandai tidak ada koordinat: ' + x.name, label: 'Catatan (mis. alasan)', confirmText: 'Tandai', danger: true }); if (n == null) return; try { await send('POST', CD + '/' + encodeURIComponent(x.code) + '/reject', { note: n }); toast('Ditandai'); refresh(); } catch (e) { toast(e.message); } } }, 'Tidak ada'))));
        })))), pager(r, (p) => { st.page = p; loadQueue(); }));
    } catch (e) { clear(queue); put(queue, errorBox(e, loadQueue)); }
  }
  loadSummary(); loadQueue();
}
function showCoordPreview(res, p, done) {
  clear(res); const s = p.summary, a = s.in_schedules, bad = a.review + a.invalid + a.not_found, out = h('div', { class: 'ferr', role: 'alert' });
  const kp = (n, l, c) => h('div', { class: 'card' }, h('div', { class: 'stat', style: c || '' }, String(n)), h('div', { class: 'stat-l' }, l));
  const dlk = (kind, label) => h('a', { class: 'btn ghost sm', href: '/api' + CD + '/report.csv?kind=' + kind + '&token=' + encodeURIComponent(p.token), download: '' }, label);
  const list = (title, rows, cols) => rows.length ? h('details', { style: 'margin-top:.6rem' }, h('summary', { style: 'cursor:pointer;font-weight:600' }, title + ' (' + rows.length + (rows.length >= 100 ? '+' : '') + ')'), h('div', { class: 'tw', style: 'max-height:320px;overflow:auto;margin-top:.4rem' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map(([, l]) => h('th', { scope: 'col' }, l)))), h('tbody', {}, rows.map((r) => h('tr', {}, cols.map(([k]) => h('td', { class: 'small' }, String(r[k] ?? ''))))))))) : null;
  const commit = h('button', { class: 'btn', type: 'button' }, 'Terapkan ' + s.will_apply + ' koordinat otomatis'); commit.disabled = !s.will_apply;
  commit.addEventListener('click', async () => {
    if (!(await confirmDialog('Tulis ' + s.will_apply + ' koordinat otomatis ke database? Koordinat ini BELUM ditinjau manusia (status auto/dua sumber cocok); yang meragukan tidak ditulis dan masuk antrean tinjauan. Jadwal GAPEKA tidak diubah. Cadangan database dibuat otomatis.', { confirmText: 'Terapkan' }))) return;
    commit.disabled = true; commit.textContent = 'Menerapkan…';
    try { const r = await send('POST', CD + '/commit', { token: p.token }); clear(res); put(res, h('div', { class: 'card', style: 'border-color:var(--ok)' }, h('h3', { style: 'color:var(--ok)' }, r.applied + ' koordinat ditulis (proses #' + r.run_id + ')'), h('p', { class: 'small muted' }, 'Cadangan: ' + r.backup + '. Lanjutkan dengan meninjau antrean di bawah.'))); done(); toast('Koordinat diterapkan'); }
    catch (e) { out.textContent = e.message; commit.disabled = false; commit.textContent = 'Terapkan ' + s.will_apply + ' koordinat otomatis'; }
  });
  put(res, h('div', { class: 'card' }, h('h3', {}, 'Hasil pemeriksaan (belum ada yang diubah)'),
    h('div', { class: 'tw', style: 'margin-bottom:.8rem' }, h('table', {}, h('thead', {}, h('tr', {}, ['Sumber', 'Peran', 'Berkas', 'Data', 'Koordinat valid', 'Tidak valid'].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', {}, s.sources.map((x) => h('tr', {}, h('td', {}, x.label), h('td', {}, x.role === 'primary' ? 'utama' : 'pembanding'), h('td', {}, x.filename), h('td', {}, String(x.records)), h('td', {}, String(x.with_valid_coords)), h('td', {}, String(x.invalid))))))),
    h('p', { class: 'small', style: 'margin:.2rem 0' }, 'Untuk ' + s.stations_in_schedules + ' stasiun di jadwal GAPEKA:'),
    h('div', { class: 'kpis' }, kp(a.auto_verified, 'Dua sumber cocok'), kp(a.auto, 'Satu sumber, lolos cek'), kp(a.review, 'Perlu ditinjau', a.review ? 'color:var(--warn)' : ''), kp(a.invalid, 'Koordinat sumber tidak valid', a.invalid ? 'color:var(--bad)' : ''), kp(a.not_found, 'Tidak ditemukan di sumber', a.not_found ? 'color:var(--bad)' : '')),
    h('p', { class: 'small' }, 'Akan ditulis otomatis: ', h('strong', {}, String(s.will_apply_in_schedules)), ' stasiun di jadwal (' + pct(s.will_apply_in_schedules, s.stations_in_schedules) + ') · butuh pemeriksaan manusia: ', h('strong', {}, String(bad)), ' (' + pct(bad, s.stations_in_schedules) + ') · data sumber yang tidak cocok dengan stasiun mana pun: ', h('strong', {}, String(s.source_only)), ' (tidak dibuat sebagai stasiun baru).'),
    Object.keys(s.flags).length ? h('details', { class: 'small' }, h('summary', { style: 'cursor:pointer;font-weight:600' }, 'Rincian catatan pemeriksaan'), Object.entries(s.flags).sort((x, y) => y[1] - x[1]).map(([k, v]) => h('div', {}, '• ' + k + ': ' + v))) : null,
    h('p', { class: 'small muted', style: 'margin:.6rem 0 0' }, 'Daftar di bawah mencakup seluruh stasiun di database, termasuk yang tidak dipakai jadwal (angka kartu di atas hanya stasiun di jadwal).'),
    list('Perlu ditinjau', p.review, [['code', 'Kode'], ['name', 'Nama'], ['catatan', 'Catatan'], ['kandidat', 'Kandidat']]), list('Koordinat sumber tidak valid', p.invalid, [['code', 'Kode'], ['name', 'Nama'], ['catatan', 'Catatan']]), list('Tidak ditemukan di sumber', p.not_found, [['code', 'Kode'], ['name', 'Nama'], ['in_schedules', 'Di jadwal']]), list('Ada di sumber, tidak ada di database', p.source_only, [['code', 'Kode'], ['name', 'Nama'], ['source', 'Sumber']]), list('Masalah pada berkas sumber', p.issues, [['type', 'Jenis'], ['code', 'Kode'], ['name', 'Nama'], ['source', 'Sumber']]),
    h('div', { class: 'row wrap-r', style: 'margin-top:.8rem' }, dlk('all', 'Unduh semua (CSV)'), dlk('review', 'Perlu ditinjau (CSV)'), dlk('invalid', 'Tidak valid (CSV)'), dlk('not_found', 'Tidak ditemukan (CSV)'), dlk('source_only', 'Hanya di sumber (CSV)'), dlk('issues', 'Masalah sumber (CSV)')),
    out, h('div', { class: 'row', style: 'margin-top:.8rem' }, commit), h('p', { class: 'small muted', style: 'margin:.4rem 0 0' }, 'Pratinjau berlaku ' + Math.round(p.expires_in / 60) + ' menit.')));
}
