import { api, cached } from '../api.js';
import { h, setTitle, errorBox, CAT, history_, stationHref } from '../ui.js';
import { avatar, ago, captionNodes, postHref } from '../social.js';
const ORDER = ['jarak_jauh', 'commuter', 'lokal', 'bandara', 'barang', 'dinas'];
export default async function home(main) {
  setTitle('');
  const form = h('form', { class: 'hero-form', role: 'search', onsubmit: (e) => { e.preventDefault(); const q = e.currentTarget.q.value.trim(); history_.add(q); location.hash = '#/jadwal' + (q ? '?q=' + encodeURIComponent(q) : ''); } },
    h('input', { name: 'q', type: 'search', placeholder: 'Nama KA, nomor KA, atau stasiun (mis. Argo Lawu, 14, Gambir)', 'aria-label': 'Cari jadwal kereta' }),
    h('button', { class: 'btn', type: 'submit' }, 'Cari jadwal'));
  const recent = history_.get();
  main.append(h('section', { class: 'hero' }, h('div', { class: 'wrap' },
    h('h1', {}, 'Jadwal Kereta Api Indonesia — GAPEKA 2026'),
    h('p', {}, 'Cari perjalanan kereta api jarak jauh, Commuter Line, lokal, bandara, barang, dan dinas berdasarkan Grafik Perjalanan Kereta Api 2026, lengkap dengan jadwal per stasiun.'),
    form,
    recent.length ? h('div', { class: 'chips', style: 'margin-top:.8rem' }, h('span', { class: 'small' }, 'Pencarian terakhir:'), recent.map((q) => h('a', { class: 'badge', href: '#/jadwal?q=' + encodeURIComponent(q) }, q))) : null,
    h('div', { class: 'shortcuts' }, h('a', { class: 'btn ghost', href: '#/jadwal' }, '🚆 Jadwal Kereta'), h('a', { class: 'btn ghost', href: '#/stasiun' }, '🏢 Daftar Stasiun')))));
  const stats = h('div', { class: 'wrap stats' }), body = h('div', { class: 'wrap' });
  main.append(stats, body);
  try {
    const [s, cats, areas, top, feed] = await Promise.all([api('/stats'), cached('/categories'), cached('/areas'), api('/stations/top/busiest', { limit: 8 }), api('/posts', { limit: 3 }).catch(() => ({ items: [] }))]);
    const fmt = (n) => n.toLocaleString('id-ID');
    stats.append(h('div', { class: 'grid g4' }, [[s.trains, 'perjalanan KA'], [s.stations_in_schedules, 'stasiun dalam jadwal'], [areas.length, 'DAOP/DIVRE/wilayah'], [s.facultative, 'perjalanan fakultatif']].map(([n, l]) => h('div', { class: 'card' }, h('div', { class: 'stat' }, fmt(n)), h('div', { class: 'stat-l' }, l)))));
    body.append(
      h('section', { class: 'section' }, h('h2', {}, 'Kategori perjalanan'), h('div', { class: 'grid g3' }, [...cats].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)).map((c) => h('a', { class: 'card', href: '#/jadwal?category=' + c.id }, h('h3', {}, c.name), h('div', { class: 'muted small' }, fmt(c.trains) + ' perjalanan' + (c.facultative ? ' · ' + c.facultative + ' fakultatif' : '')))))),
      h('section', { class: 'section' }, h('h2', {}, 'Wilayah operasi'), h('div', { class: 'grid g3' }, areas.map((a) => h('a', { class: 'card', href: '#/jadwal?area=' + encodeURIComponent(a.code) }, h('h3', {}, a.name), h('div', { class: 'muted small' }, fmt(a.trains) + ' KA melewati · ' + a.stations + ' stasiun'))))),
      h('section', { class: 'section' }, h('h2', {}, 'Stasiun tersibuk'), h('p', { class: 'muted small' }, 'Berdasarkan jumlah perjalanan KA (di luar dinas) yang berangkat, berhenti, atau tiba di stasiun pada GAPEKA 2026.'),
        h('div', { class: 'grid g4' }, top.map((t) => h('a', { class: 'card', href: stationHref(t.code) }, h('h3', {}, t.name), h('div', { class: 'muted small' }, t.code + (t.area_name ? ' · ' + t.area_name : '')), h('div', { class: 'stat', style: 'font-size:1.4rem;margin-top:.4rem' }, fmt(t.trains), h('span', { class: 'small muted', style: 'font-weight:400' }, ' KA')))))),
      h('section', { class: 'section' }, h('div', { class: 'row between' }, h('h2', { style: 'margin:0' }, 'Dari komunitas'), h('a', { href: '#/komunitas' }, 'Lihat semua →')),
        feed.items.length ? h('div', { class: 'grid g3', style: 'margin-top:1rem' }, feed.items.map((p) => h('a', { class: 'card', href: postHref(p.id) }, h('div', { class: 'row', style: 'margin-bottom:.5rem' }, avatar(p.author, 'sm'), h('div', {}, h('strong', {}, p.author.display_name), h('div', { class: 'small muted' }, ago(p.created_at)))), p.images.length ? h('img', { src: p.images[0].url, alt: '', loading: 'lazy', style: 'width:100%;height:140px;object-fit:cover;border-radius:8px;margin-bottom:.5rem' }) : null, h('div', { class: 'small', style: 'overflow-wrap:anywhere' }, p.caption.length > 110 ? p.caption.slice(0, 110) + '…' : p.caption || '(foto)'), h('div', { class: 'small muted', style: 'margin-top:.4rem' }, '♥ ' + p.likes + ' · 💬 ' + p.comments)))) : h('p', { class: 'muted small' }, 'Belum ada postingan komunitas. Jadilah yang pertama membagikan foto kereta api!')),
      h('section', { class: 'section' }, h('div', { class: 'card' }, h('h2', {}, 'Informasi data'),
        h('p', { class: 'small' }, s.source || ''),
        h('p', { class: 'small muted' }, 'Data diekstrak dari dokumen sumber dan divalidasi silang: seluruh jam berangkat/tiba tiap KA cocok dengan Lampiran IV. ' + s.stations_without_area + ' stasiun belum memiliki informasi wilayah karena tidak tercantum di daftar stasiun yang tersedia. Dokumen Jawa tidak mencantumkan stasiun yang dilewati langsung.'),
        h('p', { class: 'small muted' }, 'Diperbarui ke basis data: ' + (s.imported_at ? new Date(s.imported_at).toLocaleString('id-ID') : '-')))));
  } catch (e) { body.append(h('div', { class: 'section' }, errorBox(e, () => location.reload()))); }
}
