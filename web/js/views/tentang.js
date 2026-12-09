import { api, cached } from '../api.js';
import { h, setTitle, errorBox } from '../ui.js';
import { getVersionMeta } from '../version.js';
const fmt = (n) => Number(n || 0).toLocaleString('id-ID');

// Official DJKA decrees behind GAPEKA 2026, one PDF per operating region.
// Links open the source on djka.kemenhub.go.id in a new tab (the app's CSP allows outbound
// navigation, and rel prevents the target page from touching this window).
const DOCS = [
  { no: '116', year: '2026', region: 'Jawa', url: 'https://djka.kemenhub.go.id/uploads/202611/KP%20DJKA%20116%20TAHUN%202026%20GAPEKA%20JAWA.pdf' },
  { no: '117', year: '2026', region: 'Sumatera Bagian Utara', url: 'https://djka.kemenhub.go.id/uploads/202611/KP%20DJKA%20117%20TAHUN%202026%20GAPEKA%20SUMBAGUT.pdf' },
  { no: '118', year: '2026', region: 'Sumatera Bagian Barat', url: 'https://djka.kemenhub.go.id/uploads/202611/KP%20DJKA%20118%20TAHUN%202026%20GAPEKA%20SUMBAGBAR.pdf' },
  { no: '119', year: '2026', region: 'Sumatera Bagian Selatan', url: 'https://djka.kemenhub.go.id/uploads/202611/KP%20DJKA%20119%20TAHUN%202026%20GAPEKA%20SUMBAGSEL.pdf' },
];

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
        h('a', { onclick: () => document.getElementById('tentang-fokus')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Fokus & batasan'),
        h('a', { onclick: () => document.getElementById('tentang-resmi')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Dokumen resmi DJKA'),
        h('a', { onclick: () => document.getElementById('tentang-lingkup')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Ruang lingkup data'),
        h('a', { onclick: () => document.getElementById('tentang-statis')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Angka utama'),
        h('a', { onclick: () => document.getElementById('tentang-sumber')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Sumber & pembaruan'),
        h('a', { onclick: () => document.getElementById('tentang-batas')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Keterbatasan data')),
      h('div', { class: 'prose' },
        h('h2', { id: 'tentang-dokumen' }, 'Dokumen GAPEKA 2026'),
        h('p', {}, 'GAPEKA 2026 ditetapkan melalui Keputusan Direktur Jenderal Perkeretaapian (KP-DJKA) 116, 117, 118, dan 119 Tahun 2026. Dokumen ini menjadi dasar operasional perjalanan kereta api mulai 1 Desember 2026.'),
        h('p', {}, 'Setiap perjalanan dicatat sebagai nomor KA dengan relasi (stasiun asal–tujuan), waktu berangkat dan tiba, serta daftar stasiun yang disinggahi. Data pada situs ini diekstrak dari dokumen sumber dan divalidasi silang terhadap rekap jadwal.'),

        h('h2', { id: 'tentang-fokus' }, 'Fokus dan batasan situs ini'),
        h('div', { class: 'scope' },
          h('p', {}, 'Website GAPEKA 2026 ini berfokus sepenuhnya pada penyajian data jadwal resmi yang tercantum dalam Grafik Perjalanan Kereta Api (GAPEKA) perkeretaapian Indonesia tahun 2026. Platform ini dirancang sebagai referensi cepat dan ringan untuk menelusuri nomor kereta api (KA), relasi perjalanan, jam keberangkatan, jam kedatangan, hingga jadwal melintas langsung (Ls) di setiap stasiun dan lintas operasional.'),
          h('p', {}, 'Sebagai situs referensi jadwal statis, website ini tidak menyediakan fitur pelacakan posisi kereta secara real-time (live tracking), informasi dinas lokomotif maupun rangkaian sarana harian, serta peta perjalanan langsung (live map). Seluruh informasi yang ditampilkan mengacu pada perencanaan grafik perjalanan 2026 sehingga dapat berbeda dari kondisi operasional aktual di lapangan akibat rekayasa pola operasi atau perjalanan luar biasa (PLB).')),

        h('h2', { id: 'tentang-resmi' }, 'Dokumen resmi DJKA'),
        h('p', {}, 'Keempat keputusan ditetapkan oleh Direktorat Jenderal Perkeretaapian (DJKA), Kementerian Perhubungan. Tautan berikut membuka berkas PDF asli di situs resmi DJKA:'),
        h('ul', { class: 'doc-links' }, DOCS.map((d) =>
          h('li', {},
            h('a', {
              href: d.url, target: '_blank', rel: 'noopener noreferrer',
              // explicit accessible name: the two text spans are laid out side by side, so a
              // reader would otherwise announce "2026GAPEKA Jawa".
              'aria-label': 'KP-DJKA ' + d.no + ' Tahun ' + d.year + ' — GAPEKA ' + d.region + ' (PDF, buka di tab baru)',
            },
              h('span', { class: 'doc-name' }, 'KP-DJKA ' + d.no + ' Tahun ' + d.year), ' ',
              h('span', { class: 'doc-region' }, 'GAPEKA ' + d.region), ' ',
              h('span', { class: 'doc-ext', 'aria-hidden': 'true' }, 'PDF ↗'))))),
        h('p', { class: 'small muted' }, 'Sumber: djka.kemenhub.go.id. Jika tautan berubah sewaktu-waktu, cari "KP DJKA ' + DOCS[0].no + ' Tahun ' + DOCS[0].year + '" pada situs resmi tersebut.'),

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
