import { api, cached } from '../api.js';
import { h, setTitle, errorBox } from '../ui.js';
import { getVersionMeta } from '../version.js';
const fmt = (n) => Number(n || 0).toLocaleString('id-ID');

export default async function tentang(main, _p, alive) {
  setTitle('Tentang GAPEKA');
  let s = null, areas = [], cats = [], vr = null;
  try {
    [s, areas, cats] = await Promise.all([
      api('/stats'), cached('/areas'), cached('/categories'),
    ]);
  } catch (e) { main.append(h('div', { class: 'wrap section' }, errorBox(e))); return; }
  if (!alive()) return;
  // Versions are already fetched once at boot by loadVersions(); reuse that metadata
  // instead of issuing a second /versions request on this page.
  const vm = getVersionMeta();
  vr = { active: vm.active, items: vm.items };
  const active = vr.items ? vr.items.find((v) => v.id === vr.active) : null;
  const k = (dt, dd) => h('div', {}, h('dt', {}, dt), h('dd', {}, dd));

  main.append(
    h('section', { class: 'page-hero' }, h('div', { class: 'wrap' },
      h('span', { class: 'eyebrow' }, 'Tentang'),
      h('h1', {}, 'Apa itu GAPEKA?'),
      h('p', {}, 'Grafik Perjalanan Kereta Api (GAPEKA) adalah dokumen resmi yang mengatur seluruh perjalanan kereta api di Indonesia — rute, jadwal, stasiun pemberhentian, dan kelas layanan. Situs ini menghadirkan GAPEKA 2026 dalam bentuk yang mudah dicari dan dibaca.'))),

    h('section', { class: 'section' }, h('div', { class: 'wrap doc-layout' },
      h('nav', { class: 'card toc', 'aria-label': 'Isi halaman' },
        h('b', {}, 'Isi halaman'),
        h('a', { onclick: () => document.getElementById('tentang-dokumen')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Dokumen GAPEKA'),
        h('a', { onclick: () => document.getElementById('tentang-lingkup')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Ruang lingkup data'),
        h('a', { onclick: () => document.getElementById('tentang-statis')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Angka utama'),
        h('a', { onclick: () => document.getElementById('tentang-sumber')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Sumber & pembaruan'),
        h('a', { onclick: () => document.getElementById('tentang-batas')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Keterbatasan data')),
      h('div', { class: 'prose' },
        h('h2', { id: 'tentang-dokumen' }, 'Dokumen GAPEKA 2026'),
        h('p', {}, 'GAPEKA 2026 ditetapkan melalui Keputusan Direktur Jenderal Perkeretaapian (KP-DJKA) 116, 117, 118, dan 119 Tahun 2026. Dokumen ini menjadi dasar operasional perjalanan kereta api mulai 1 Desember 2026.'),
        h('p', {}, 'Setiap perjalanan dicatat sebagai nomor KA dengan relasi (stasiun asal–tujuan), waktu berangkat dan tiba, serta daftar stasiun yang disinggahi. Data pada situs ini diekstrak dari dokumen sumber dan divalidasi silang terhadap rekap jadwal.'),

        h('h2', { id: 'tentang-lingkup' }, 'Ruang lingkup data'),
        h('p', {}, 'Data mencakup perjalanan kereta api penumpang dan dinas di Jawa, Sumatera, serta wilayah operasi lain yang tercantum pada dokumen. Setiap perjalanan dikelompokkan ke dalam kategori layanan:'),
        h('div', { class: 'tw' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Kategori'), h('th', { scope: 'col' }, 'Perjalanan'), h('th', { scope: 'col' }, 'Fakultatif'))),
          h('tbody', {}, [...cats].sort((a, b) => b.trains - a.trains).map((c) =>
            h('tr', {}, h('td', {}, c.name), h('td', { class: 't' }, fmt(c.trains)), h('td', { class: 't' }, c.facultative ? fmt(c.facultative) : '—')))))),
        h('p', { class: 'small muted' }, 'Wilayah operasi yang tercakup: ' + areas.map((a) => a.name).join('; ') + '.'),

        h('h2', { id: 'tentang-statis' }, 'Angka utama'),
        h('div', { class: 'grid g4' },
          h('div', { class: 'card' }, h('div', { class: 'stat' }, fmt(s.trains)), h('div', { class: 'stat-l' }, 'Perjalanan KA')),
          h('div', { class: 'card' }, h('div', { class: 'stat' }, fmt(s.stations_in_schedules)), h('div', { class: 'stat-l' }, 'Stasiun dalam jadwal')),
          h('div', { class: 'card' }, h('div', { class: 'stat' }, fmt(s.areas)), h('div', { class: 'stat-l' }, 'Wilayah operasi')),
          h('div', { class: 'card' }, h('div', { class: 'stat' }, fmt(s.facultative)), h('div', { class: 'stat-l' }, 'Perjalanan fakultatif'))),

        h('h2', { id: 'tentang-sumber' }, 'Sumber & pembaruan'),
        h('div', { class: 'card data-card' }, h('dl', { class: 'kv' },
          k('Versi aktif', active ? (active.name || 'GAPEKA ' + active.id) : 'GAPEKA 2026'),
          k('Dasar hukum', 'KP-DJKA 116, 117, 118, dan 119 Tahun 2026'),
          k('Ditetapkan', '30 Oktober 2026'),
          k('Periode berlaku', active && active.effective_from ? active.effective_from + (active.effective_to ? ' – ' + active.effective_to : '') : 'Mulai 1 Desember 2026'),
          k('Sumber data', s.source || 'Dokumen GAPEKA 2026'),
          k('Pembaruan basis data', s.imported_at ? new Date(s.imported_at).toLocaleString('id-ID') : '—'))),

        h('h2', { id: 'tentang-batas' }, 'Keterbatasan data'),
        h('p', {}, 'Kami berusaha menampilkan data apa adanya sesuai dokumen sumber. Beberapa informasi belum lengkap dan ditandai secara terbuka di antarmuka:'),
        h('ul', {},
          h('li', {}, h('strong', {}, String(s.stations_without_area)), ' stasiun dalam jadwal belum memiliki informasi wilayah karena tidak tercantum pada daftar sumber.'),
          h('li', {}, 'Dokumen Jawa tidak mencantumkan stasiun yang dilewati langsung, sehingga waktu lintas hanya tersedia untuk sebagian data.'),
          h('li', {}, 'Hari operasi dan periode fakultatif tidak tercantum pada dokumen; hanya penanda Reguler/Fakultatif yang tersedia.'),
          h('li', {}, 'Sebagian pemberhentian tidak mencantumkan jam pada sumber dan ditandai sebagai berhenti tanpa jam.')),
        h('blockquote', {}, h('p', {}, 'Situs ini bukan layanan resmi PT KAI atau Kemenhub. Selalu periksa kembali jadwal ke kanal resmi sebelum bepergian.')),
        h('div', { class: 'row', style: 'margin-top:1.6rem' }, h('a', { class: 'btn', href: '#/jadwal' }, 'Cari Jadwal'), h('a', { class: 'btn ghost', href: '#/panduan' }, 'Baca Panduan'))))));
}
