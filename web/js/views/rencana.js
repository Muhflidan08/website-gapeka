import { api } from '../api.js';
import { h, clear, debounce, setTitle, skeleton, empty, errorBox, trainHref, stationHref, time, timeText, readQuery, writeQuery, CAT, toast, shareUrl } from '../ui.js';
import { downloadCsv, printSchedule, slug, stamp } from '../export.js';
import { saveTrip, removeTrip, hasTrip } from '../watchlist.js';
import { shareButton, shareToDm } from '../share.js';
import { buildIcs, downloadIcs, copySummary, fmtDur as durText, isValidDate, summaryText } from '../ics.js';
import { saveRoute, removePack, hasPack } from '../offline.js';
import { exportPng, journeyCardData } from '../png.js';

// Trip planner: direct trains plus journeys with exactly one change. All the searching happens on
// the server (GET /api/journeys); this page only renders the answer and keeps the form in the URL so
// a planned trip can be shared or bookmarked.
const KEYS = ['from', 'to', 'after', 'max_wait', 'mode', 'sort', 'date'];
// Defaults are left out of the URL so a plain search keeps a short, readable link.
const DEFAULTS = { from: '', to: '', after: '', max_wait: '360', mode: 'all', sort: 'arr', date: '' };
const MODES = [['all', 'Langsung & 1 transit'], ['direct', 'Hanya KA langsung'], ['transfer', 'Hanya 1 transit']];
const WAITS = [['180', 'Maks 3 jam'], ['360', 'Maks 6 jam'], ['720', 'Maks 12 jam']];
const SORTS = [['arr', 'Tiba paling awal'], ['dep', 'Berangkat paling awal']];

const fmtDur = (min) => {
  if (min == null || !Number.isFinite(min)) return '–';
  const m = Math.max(0, Math.round(min));
  if (m < 60) return m + ' mnt';
  const hours = Math.floor(m / 60), rest = m % 60;
  return rest ? hours + ' j ' + rest + ' mnt' : hours + ' jam';
};

export default async function rencana(main, _p, alive) {
  setTitle('Rencana Perjalanan');
  const fromUrl = Object.fromEntries(Object.entries(readQuery()).filter(([k]) => KEYS.includes(k)));
  const st = { ...DEFAULTS, ...fromUrl };
  // A hand-edited URL must not switch the page into an unsupported state.
  if (!WAITS.some(([v]) => v === st.max_wait)) st.max_wait = '360';
  if (!MODES.some(([v]) => v === st.mode)) st.mode = 'all';
  if (!SORTS.some(([v]) => v === st.sort)) st.sort = 'arr';
  // The date only affects the calendar export and the transit-date line, never the timetable search.
  if (st.date && !isValidDate(st.date)) st.date = '';

  const results = h('div', { 'aria-live': 'polite' });
  const sync = () => writeQuery('/rencana', Object.fromEntries(KEYS
    .filter((k) => st[k] !== DEFAULTS[k])
    .map((k) => [k, st[k]])));
  const field = (label, ctl) => h('label', { class: 'f' }, label, ctl);

  const fromIn = h('input', { type: 'text', value: st.from, placeholder: 'Kode atau nama, mis. GMR', 'aria-label': 'Stasiun asal', autocomplete: 'off', list: 'dl-jr', oninput: debounce((e) => { st.from = e.target.value.trim(); load(); }, 350) });
  const toIn = h('input', { type: 'text', value: st.to, placeholder: 'Kode atau nama, mis. ML', 'aria-label': 'Stasiun tujuan', autocomplete: 'off', list: 'dl-jr', oninput: debounce((e) => { st.to = e.target.value.trim(); load(); }, 350) });
  const afterIn = h('input', { type: 'time', value: st.after, 'aria-label': 'Berangkat setelah jam', onchange: (e) => { st.after = e.target.value; load(); } });
  const todayISO = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();
  const dateNote = h('span', { class: 'small muted rs-date-note' });
  const syncDateNote = () => {
    if (!st.date) { dateNote.textContent = 'hari ini'; return; }
    const d = new Date(st.date + 'T00:00:00');
    dateNote.textContent = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short' });
  };
  const dateIn = h('input', {
    type: 'date', value: st.date || todayISO, 'aria-label': 'Tanggal perjalanan untuk ekspor kalender',
    onchange: (e) => {
      // A date equal to today is the default, so it is kept out of the URL to keep links short.
      st.date = isValidDate(e.target.value) && e.target.value !== todayISO ? e.target.value : '';
      syncDateNote(); sync(); updateIcs();
    },
  });
  syncDateNote();
  const waitSel = h('select', { 'aria-label': 'Batas waktu tunggu saat transit', onchange: (e) => { st.max_wait = e.target.value; load(); } }, WAITS.map(([v, l]) => h('option', { value: v, selected: st.max_wait === v }, l)));
  const modeSel = h('select', { 'aria-label': 'Jenis perjalanan', onchange: (e) => { st.mode = e.target.value; load(); } }, MODES.map(([v, l]) => h('option', { value: v, selected: st.mode === v }, l)));
  const sortSel = h('select', { 'aria-label': 'Urutkan hasil', onchange: (e) => { st.sort = e.target.value; load(); } }, SORTS.map(([v, l]) => h('option', { value: v, selected: st.sort === v }, l)));
  const dl = h('datalist', { id: 'dl-jr' });
  const fillDl = debounce(async (e) => {
    const v = e.target.value.trim();
    if (v.length < 2) return;
    try { const r = await api('/autocomplete', { q: v }); clear(dl); r.stations.forEach((s) => dl.append(h('option', { value: s.code }, s.name))); } catch { /* offline or no matches */ }
  }, 250);

  const swap = () => { const a = fromIn.value; fromIn.value = toIn.value; toIn.value = a; st.from = fromIn.value.trim(); st.to = toIn.value.trim(); load(); };
  const form = h('form', { class: 'route-search', onsubmit: (e) => { e.preventDefault(); load(); } },
    h('div', { class: 'rs-grid' },
      field('Dari stasiun', fromIn),
      h('button', { class: 'btn ghost sm rs-swap', type: 'button', onclick: swap, title: 'Tukar stasiun asal dan tujuan', 'aria-label': 'Tukar stasiun asal dan tujuan' },
        h('span', { class: 'rs-swap-ic', 'aria-hidden': 'true' }, '⇄'), h('span', { class: 'rs-swap-txt' }, 'Tukar arah')),
      field('Ke stasiun', toIn)),
    h('div', { class: 'rs-extra' },
      field('Berangkat setelah', afterIn),
      field('Tanggal (untuk kalender)', h('span', { class: 'rs-date-wrap' }, dateIn, dateNote)),
      field('Waktu tunggu transit', waitSel),
      field('Jenis perjalanan', modeSel),
      field('Urutkan', sortSel)),
    h('div', { class: 'row' },
      h('button', { class: 'btn', type: 'submit' }, 'Cari perjalanan'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { location.hash = '#/rencana'; } }, '↺ Reset')),
    h('p', { class: 'small muted rs-hint' }, 'Mencari KA langsung dan perjalanan dengan satu kali pindah kereta di stasiun yang sama. Waktu pindah minimum 15 menit.'),
    dl);

  const exportBtn = h('button', { class: 'btn ghost sm no-print', type: 'button', onclick: () => exportCsv(), title: 'Unduh hasil pencarian sebagai CSV' }, '⬇ Ekspor CSV');
  const printBtn = h('button', { class: 'btn ghost sm no-print', type: 'button', onclick: () => printResults() }, '🖨 Cetak');
  const saveBtn = h('button', { class: 'btn ghost sm no-print', type: 'button', onclick: () => toggleSave(), title: 'Simpan pasangan stasiun ini ke Beranda' }, '☆ Simpan');
  const shareBtn = shareButton({ title: 'Rencana perjalanan — GAPEKA 2026', text: 'Rencana perjalanan kereta api' });
  const icsBtn = h('button', { class: 'btn ghost sm no-print', type: 'button', onclick: () => exportIcs(), title: 'Unduh semua perjalanan yang tampil sebagai file kalender (.ics)' }, '📅 Kalender .ics');
  const offlineBtn = h('button', { class: 'btn ghost sm no-print', type: 'button', onclick: () => toggleOffline(), title: 'Simpan rute beserta jadwal KA/stasiunnya agar bisa dibuka saat offline' }, '📥 Simpan offline');
  shareBtn.disabled = true;
  exportBtn.disabled = true; printBtn.disabled = true; saveBtn.disabled = true; offlineBtn.disabled = true;
  const toolbar = h('div', { class: 'row no-print' }, saveBtn, offlineBtn, exportBtn, icsBtn, printBtn, shareBtn);

  main.append(h('div', { class: 'wrap' },
    h('div', { class: 'page-h' },
      h('h1', {}, 'Rencana Perjalanan'),
      h('p', {}, 'Cari cara sampai ke tujuan bila tidak ada kereta langsung: situs menyambungkan dua KA di satu stasiun transit, lengkap dengan waktu tunggu dan total durasi.')),
    h('div', { class: 'jr-layout' }, form, h('div', { class: 'jr-results' }, toolbar, results))));

  let last = null;
  let seq = 0;

  function legCard(leg, dir) {
    return h('li', { class: 'itn-leg' },
      h('span', { class: 'itn-dot', 'aria-hidden': 'true' }, dir === 'from' ? '○' : '●'),
      h('div', { class: 'itn-leg-body' },
        h('div', { class: 'row between' },
          h('div', { class: 'itn-leg-name' },
            h('a', { href: trainHref(leg.train_id) }, h('strong', {}, leg.name)),
            h('span', { class: 'badge cat' }, CAT[leg.category] || 'Kereta'),
            leg.class ? h('span', { class: 'badge' }, leg.class) : null,
            leg.facultative ? h('span', { class: 'badge fak' }, 'Fakultatif') : null,
            h('span', { class: 'small muted' }, 'KA ' + leg.no)),
          h('div', { class: 'itn-leg-dur small muted' }, fmtDur(leg.duration_minutes))),
        h('div', { class: 'itn-leg-track small' },
          h('span', { class: 'itn-clock' }, time(leg.dep)),
          h('a', { href: stationHref(leg.from.code) }, leg.from.code + ' ' + leg.from.name),
          h('span', { class: 'itn-sep', 'aria-hidden': 'true' }, '→'),
          h('span', { class: 'sr-only' }, ' menuju '),
          h('a', { href: stationHref(leg.to.code) }, leg.to.code + ' ' + leg.to.name),
          h('span', { class: 'itn-clock' }, time(leg.arr, leg.day_arr)))));
  }

  function draw(r) {
    clear(results);
    // A rejected search (unknown station, same station) explains itself even though `from`/`to` are null.
    if (r.reason) {
      exportBtn.disabled = true; printBtn.disabled = true; saveBtn.disabled = true; shareBtn.disabled = true; icsBtn.disabled = true; offlineBtn.disabled = true;
      const why = r.reason === 'origin_not_found'
        ? 'Stasiun asal "' + (r.asked_from || '') + '" tidak ditemukan. Periksa kembali kode atau nama stasiunnya.'
        : r.reason === 'dest_not_found'
          ? 'Stasiun tujuan "' + (r.asked_to || '') + '" tidak ditemukan. Periksa kembali kode atau nama stasiunnya.'
          : 'Stasiun asal dan tujuan sama, jadi tidak ada perjalanan yang perlu dicari.';
      results.append(h('div', { class: 'note small' }, why));
      results.append(empty('Belum ada perjalanan yang cocok.'));
      return;
    }
    const ready = !!(r.from && r.to);
    if (!ready) {
      results.append(empty('Isi stasiun asal dan tujuan untuk mulai mencari perjalanan.',
        h('p', { class: 'small muted', style: 'margin:.5rem 0 0' }, 'Contoh: BD ke SMT, GMR ke ML, atau Jakarta Kota ke Surabaya Gubeng.')));
      exportBtn.disabled = true; printBtn.disabled = true; saveBtn.disabled = true; shareBtn.disabled = true; icsBtn.disabled = true; offlineBtn.disabled = true;
      return;
    }
    // Saving is useful even when there are zero results right now (the pair stays as a shortcut), so
    // it only depends on both stations being resolved.
    saveBtn.disabled = false;
    shareBtn.disabled = false;
    refreshSave(r);
    if (!r.items.length) {
      exportBtn.disabled = true; printBtn.disabled = true; icsBtn.disabled = true; offlineBtn.disabled = true;
      const why = st.mode === 'direct'
        ? 'Tidak ada KA langsung yang berhenti di kedua stasiun. Pilih "Langsung & 1 transit" untuk melihat perjalanan dengan satu kali pindah.'
        : st.mode === 'transfer'
          ? 'Tidak ada sambungan satu transit dalam batas waktu tunggu yang dipilih. Coba perbesar waktu tunggu atau ubah jam berangkat.'
          : 'Tidak ada KA langsung maupun sambungan dalam batas waktu tunggu yang dipilih. Coba perbesar waktu tunggu atau ubah jam berangkat.';
      results.append(h('div', { class: 'note small' }, why));
      results.append(empty('Belum ada perjalanan yang cocok.'));
      return;
    }
    exportBtn.disabled = false; printBtn.disabled = false; icsBtn.disabled = false; offlineBtn.disabled = false; refreshOffline();

    results.append(h('div', { class: 'seg-summary' },
      h('span', { class: 'seg-route' }, h('b', {}, r.from.code), ' → ', h('b', {}, r.to.code)),
      h('span', { class: 'small muted' }, (r.from.name || '') + ' ke ' + (r.to.name || '')),
      r.after ? h('span', { class: 'badge ok' }, 'berangkat ≥ ' + r.after) : null,
      h('span', { class: 'small muted' }, 'transit ≥ ' + r.min_transfer + ' mnt · tunggu ≤ ' + fmtDur(r.max_wait))));

    results.append(h('p', { class: 'muted small' },
      h('b', {}, r.total.toLocaleString('id-ID')), ' perjalanan ditemukan',
      r.total > r.items.length ? h('span', {}, ' · menampilkan ' + r.items.length + ' teratas, persempit dengan jam berangkat') : null));

    results.append(h('div', { class: 'itn-list' }, r.items.map((it) => {
      const legs = it.legs;
      const body = [legCard(legs[0], 'from')];
      if (it.transfer) {
        const slack = it.transfer.wait_minutes - (r.min_transfer || 15);
        body.push(h('li', { class: 'itn-change' },
          h('span', { class: 'itn-change-ic', 'aria-hidden': 'true' }, '⇄'),
          h('span', { class: 'itn-change-main' },
            h('span', {}, 'Transit di ',
              h('a', { href: stationHref(it.transfer.code) }, h('b', {}, it.transfer.code + ' ' + it.transfer.name))),
            h('span', { class: 'itn-change-times small' },
              h('span', {}, 'tiba ', h('b', { class: 'itn-clock' }, timeText(legs[0].arr, legs[0].day_arr))),
              h('span', { class: 'itn-sep', 'aria-hidden': 'true' }, '·'),
              h('span', {}, 'berangkat ', h('b', { class: 'itn-clock' }, timeText(legs[1].dep))),
              h('span', { class: 'itn-sep', 'aria-hidden': 'true' }, '·'),
              h('span', {}, 'tunggu ', h('b', {}, fmtDur(it.transfer.wait_minutes))),
              slack > 0 ? h('span', { class: 'badge ok', title: 'Di atas waktu pindah minimum ' + (r.min_transfer || 15) + ' menit' }, '+' + fmtDur(slack)) : null))));
        body.push(legCard(legs[1], 'to'));
      }
      const date = st.date || todayISO;
      const dayLabel = new Date(date + 'T00:00:00').toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
      return h('article', { class: 'itn' },
        h('header', { class: 'itn-head' },
          h('div', { class: 'itn-times' },
            h('span', { class: 'itn-time' }, time(it.dep)),
            h('span', { class: 'itn-arrow', 'aria-hidden': 'true' }, '→'),
            h('span', { class: 'itn-time' }, time(it.arr, it.day_arr))),
          h('div', { class: 'itn-actions no-print' },
            h('button', {
              class: 'btn ghost sm itn-act', type: 'button', title: 'Salin ringkasan perjalanan sebagai teks',
              'aria-label': 'Salin ringkasan perjalanan ' + it.dep,
              onclick: () => copySummary(it, { from: r.from, to: r.to, minTransfer: r.min_transfer }),
            }, '⧉ ', h('span', { class: 'itn-act-txt' }, 'Salin ringkasan')),
            h('button', {
              class: 'btn ghost sm itn-act', type: 'button', title: 'Kirim ringkasan perjalanan ke pesan langsung',
              'aria-label': 'Kirim perjalanan ' + it.dep + ' ke pesan langsung',
              onclick: () => shareSummary(it, r),
            }, '✉ ', h('span', { class: 'itn-act-txt' }, 'Pesan')),
            h('button', {
              class: 'btn ghost sm itn-act', type: 'button', title: 'Unduh perjalanan ini sebagai kalender (.ics)',
              'aria-label': 'Unduh perjalanan ' + it.dep + ' sebagai kalender',
              onclick: () => exportOneIcs(it, r),
            }, '📅 ', h('span', { class: 'itn-act-txt' }, dayLabel)),
            h('button', {
              class: 'btn ghost sm itn-act', type: 'button', title: 'Unduh perjalanan ini sebagai gambar PNG',
              'aria-label': 'Unduh perjalanan ' + it.dep + ' sebagai gambar PNG',
              onclick: () => exportPng(journeyCardData(it, { from: r.from, to: r.to, minTransfer: r.min_transfer, date: st.date || todayISO }), 'rencana-' + slug(r.from.code + '-' + r.to.code) + '-' + it.dep.replace(':', '') + '-' + stamp() + '.png'),
            }, '🖼 ', h('span', { class: 'itn-act-txt' }, 'PNG'))),
          h('div', { class: 'itn-meta' },
            h('span', { class: 'badge' }, it.transfers === 0 ? 'Langsung' : '1 transit'),
            h('span', {}, fmtDur(it.duration_minutes) + ' total'))),
        h('ol', { class: 'itn-legs' }, body));
    })));

    results.append(h('p', { class: 'small muted' }, 'Jam di atas adalah pola harian GAPEKA. Tanggal dan hari operasi tidak tercantum di dokumen sumber, jadi periksa kembali sebelum bepergian.'));
    results.append(h('p', { class: 'small muted no-print' }, 'Tanggal pada tombol 📅 hanya dipakai untuk ekspor kalender; pencarian jadwal sendiri tidak berubah karena pola hariannya sama setiap hari.'));
  }

  // The calendar date used by the per-row buttons and the whole-result export.
  const calendarDate = () => (isValidDate(st.date) ? st.date : todayISO);
  const icsName = (suffix) => 'gapeka-' + slug(st.from) + '-ke-' + slug(st.to) + '-' + calendarDate() + (suffix || '') + '.ics';

  // Send one journey to a friend as a DM. The body is the same summary the copy button produces,
  // plus the shareable link to this exact search (filters and date already live in the hash).
  function shareSummary(it, r) {
    if (!it || !r.from || !r.to) return;
    const text = summaryText(it, { from: r.from, to: r.to, minTransfer: r.min_transfer });
    const url = shareUrl();
    shareToDm({
      title: 'KA ' + it.legs.map((l) => l.no).join(' + ') + ': ' + r.from.code + ' → ' + r.to.code,
      url,
      body: text + '\n\n' + url,
    });
  }

  function exportOneIcs(it, r) {
    if (!it || !r.from || !r.to) return;
    const text = buildIcs([it], { dateISO: calendarDate(), from: r.from, to: r.to, minTransfer: r.min_transfer });
    downloadIcs(icsName('-' + it.dep.replace(':', '')), text);
  }

  function exportIcs() {
    if (!last || !last.items.length || !last.from || !last.to) return;
    const dateISO = calendarDate();
    const text = buildIcs(last.items, { dateISO, from: last.from, to: last.to, minTransfer: last.min_transfer });
    downloadIcs(icsName(), text);
  }

  // Enabled-only-when-ready handling for the toolbar export buttons lives in draw(); this keeps the
  // .ics button in step when only the date changed (the search results did not).
  function updateIcs() {
    if (icsBtn) icsBtn.disabled = !(last && last.items && last.items.length);
    if (last) draw(last);
  }

  // The saved-state of the button always reflects the pair currently shown, not the last click.
  function refreshSave(r) {
    const on = !!(r.from && r.to && hasTrip(r.from.code, r.to.code));
    saveBtn.textContent = on ? '★ Tersimpan' : '☆ Simpan';
    saveBtn.title = on ? 'Hapus pasangan stasiun ini dari Beranda' : 'Simpan pasangan stasiun ini ke Beranda';
    saveBtn.dataset.saved = on ? '1' : '0';
  }
  function toggleSave() {
    if (!last || !last.from || !last.to) return;
    const { from, to } = last;
    if (hasTrip(from.code, to.code)) {
      removeTrip(from.code, to.code);
      toast('Rencana ' + from.code + ' → ' + to.code + ' dihapus dari Beranda.');
    } else {
      saveTrip({ from: from.code, to: to.code, fromName: from.name, toName: to.name });
      toast('Rencana ' + from.code + ' → ' + to.code + ' disimpan ke Beranda.');
    }
    refreshSave(last);
  }

  // Offline save of the whole planned route (Sesi 11). The button reflects whether the current pair
  // already has a saved package, so the same control also removes it.
  function refreshOffline() {
    const on = !!(last && last.from && last.to && hasPack(last.from.code + '~' + last.to.code));
    offlineBtn.textContent = on ? '📥 Tersimpan offline' : '📥 Simpan offline';
    offlineBtn.title = on ? 'Hapus paket offline rute ini' : 'Simpan rute beserta jadwal KA/stasiunnya agar bisa dibuka saat offline';
    offlineBtn.dataset.saved = on ? '1' : '0';
  }
  async function toggleOffline() {
    if (!last || !last.from || !last.to) return;
    const id = last.from.code + '~' + last.to.code;
    if (hasPack(id)) {
      removePack(id);
      toast('Paket offline ' + last.from.code + ' → ' + last.to.code + ' dihapus.');
      refreshOffline();
      return;
    }
    offlineBtn.disabled = true; offlineBtn.textContent = 'Menyimpan…';
    try {
      // Cache the answer key the page actually requests (after/max_wait/mode/sort), so reopening
      // this route offline hits a stored response instead of a different query string.
      const query = { after: st.after, max_wait: st.max_wait, mode: st.mode, sort: st.sort };
      await saveRoute(last, { label: last.from.name + ' → ' + last.to.name, query });
    } finally {
      refreshOffline();
      offlineBtn.disabled = false;
    }
  }

  async function load() {
    const my = ++seq;
    // Nothing to ask for until both stations are filled in: show the hint instead of an error.
    if (!st.from || !st.to) { last = null; sync(); draw({ items: [], from: null, to: null }); return; }
    sync();
    clear(results).append(skeleton(4));
    try {
      const r = await api('/journeys', { from: st.from, to: st.to, after: st.after, max_wait: st.max_wait, mode: st.mode, sort: st.sort, limit: 50 });
      if (my !== seq || !alive()) return;
      last = r;
      draw(r);
    } catch (e) {
      if (my !== seq) return;
      clear(results).append(errorBox(e, load));
    }
  }

  const csvCols = () => [
    { label: 'berangkat', value: (it) => it.dep },
    { label: 'tiba', value: (it) => it.arr + (it.day_arr ? ' (+' + it.day_arr + ')' : '') },
    { label: 'durasi_menit', value: (it) => it.duration_minutes },
    { label: 'jumlah_transit', value: (it) => it.transfers },
    { label: 'stasiun_transit', value: (it) => (it.transfer ? it.transfer.code : '') },
    { label: 'nama_transit', value: (it) => (it.transfer ? it.transfer.name : '') },
    { label: 'tunggu_menit', value: (it) => (it.transfer ? it.transfer.wait_minutes : '') },
    { label: 'ka_1', value: (it) => it.legs[0].no },
    { label: 'nama_ka_1', value: (it) => it.legs[0].name },
    { label: 'ka_2', value: (it) => (it.legs[1] ? it.legs[1].no : '') },
    { label: 'nama_ka_2', value: (it) => (it.legs[1] ? it.legs[1].name : '') },
  ];

  function exportCsv() {
    if (!last || !last.items.length) return;
    downloadCsv('rencana-' + slug(st.from) + '-ke-' + slug(st.to) + '-' + stamp() + '.csv', csvCols(), last.items);
  }

  // Print the journeys currently shown, using the shared landscape print sheet.
  function printResults() {
    if (!last || !last.items.length) return;
    const route = last.from.code + ' (' + last.from.name + ') → ' + last.to.code + ' (' + last.to.name + ')';
    const caps = [route, last.after ? 'Berangkat ≥ ' + last.after : '',
      'Transit ≥ ' + last.min_transfer + ' mnt · tunggu ≤ ' + fmtDur(last.max_wait)];
    printSchedule({ items: last.items, total: last.items.length, cols: csvCols(),
      title: 'Rencana Perjalanan — GAPEKA 2026',
      meta: caps.filter(Boolean).join(' · ') + ' · ' + last.items.length + ' perjalanan' });
  }

  form.addEventListener('input', fillDl);
  // Keep the saved-state button honest if another tab adds/removes the same pair. The listener
  // detaches itself once the page has been navigated away from.
  const onTrips = () => {
    if (!alive()) { document.removeEventListener('trips', onTrips); return; }
    if (last) refreshSave(last);
  };
  document.addEventListener('trips', onTrips);
  load();
}
