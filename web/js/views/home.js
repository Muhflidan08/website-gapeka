import { api, cached } from '../api.js';
import { h, clear, setTitle, errorBox, history_, stationHref } from '../ui.js';
import { searchHref } from '../search.js';
import { avatar, ago, postHref } from '../social.js';
import { trips, removeTrip } from '../watchlist.js';
import { recents, removeRecent } from '../recent.js';
import { routeBlock } from '../departures.js';

const ORDER = ['jarak_jauh', 'commuter', 'lokal', 'bandara', 'barang', 'dinas'];
const fmt = (n) => n.toLocaleString('id-ID');
const NS = 'http://www.w3.org/2000/svg';

// Minimal inline icon set (stroke, currentColor). Keeps the page dependency-free under a strict CSP.
const PATHS = {
  train: 'M7 3h10a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2M5 9h14M12 3v6M9 21l1.5-3M15 21l-1.5-3M5 17h14',
  bolt: 'M13 2 4 14h6l-1 8 9-12h-6l1-8Z',
  shield: 'M12 3 5 6v6c0 4.5 3 7.6 7 9 4-1.4 7-4.5 7-9V6l-7-3Zm-3 9 2 2 4-4',
  station: 'M4 21V8l8-4 8 4v13M9 21v-5h6v5M7 10h2M15 10h2M7 13h2M15 13h2',
  map: 'M9 3 3 6v15l6-3 6 3 6-3V3l-6 3-6-3Zm0 0v15M15 6v15',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2',
  users: 'M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  data: 'M12 8c4.4 0 8-1.1 8-2.5S16.4 3 12 3 4 4.1 4 5.5 7.6 8 12 8Zm8-2.5v13c0 1.4-3.6 2.5-8 2.5s-8-1.1-8-2.5v-13M12 11c4.4 0 8-1.1 8-2.5M12 16c4.4 0 8-1.1 8-2.5',
  book: 'M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2V5Zm4 0v14M14 7h4M14 11h4',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  calendar: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Zm4-4v4M16 2v4M4 10h16',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 17h6a4 4 0 0 0 4-4V9',
};
function icon(name, cls = '') {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  if (cls) svg.setAttribute('class', cls);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', PATHS[name] || PATHS.train);
  svg.append(p);
  return svg;
}

// Brief count-up for the statistic cards. Respects prefers-reduced-motion.
function countUp(el, target, delay = 0) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(target); return; }
  setTimeout(() => {
    const t0 = performance.now(), dur = 900;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur), eased = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(Math.round(target * eased));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, delay);
}

const CAT_ICON = { jarak_jauh: 'route', commuter: 'users', lokal: 'train', bandara: 'clock', barang: 'data', dinas: 'shield' };
const CAT_DESC = {
  jarak_jauh: 'Perjalanan antarkota jarak jauh', commuter: 'Commuter Line dan angkutan perkotaan',
  lokal: 'Kereta lokal, KRD, dan feeder', bandara: 'Kereta bandara dan akses bandara',
  barang: 'Angkutan barang dan logistik', dinas: 'Rangkaian dan lokomotif dinas',
};

export default async function home(main) {
  setTitle('');
  const q = async (e) => { e.preventDefault(); const v = e.currentTarget.q.value.trim(); if (!v) { location.hash = '#/jadwal'; return; } history_.add(v); location.hash = await searchHref(v); };
  const form = h('form', { class: 'hero-form', role: 'search', onsubmit: q, style: '--d:120ms' },
    h('input', { name: 'q', type: 'search', placeholder: 'Cari nama kereta, nomor KA, atau stasiun...', 'aria-label': 'Cari jadwal kereta' }),
    h('button', { class: 'btn hero-submit', type: 'submit' }, 'Cari Jadwal'));
  const recent = history_.get();
  const hero = h('section', { class: 'hero' }, h('div', { class: 'wrap hero-in' },
    h('div', { class: 'hero-copy' },
      h('p', { class: 'hero-eyebrow', style: '--d:0ms' }, 'GAPEKA 2026 · Berlaku 1 Desember 2026'),
      h('h1', { style: '--d:40ms' }, 'GAPEKA ', h('span', { class: 'hero-title-accent' }, '2026')),
      h('p', { class: 'hero-sub', style: '--d:80ms' }, 'Akses informasi jadwal perjalanan kereta api Indonesia dengan mudah. Temukan perjalanan kereta api berdasarkan nama KA, nomor KA, maupun stasiun.'),
      form,
      recent.length ? h('div', { class: 'hero-recent', style: '--d:160ms' }, h('span', { class: 'recent-label' }, 'Pencarian terakhir'), h('div', { class: 'chips' }, recent.map((x) => h('a', { class: 'badge recent-chip', href: '#/jadwal?q=' + encodeURIComponent(x), onclick: async (e) => { e.preventDefault(); location.hash = await searchHref(x); } }, x)))) : null,
      h('div', { class: 'shortcuts', style: '--d:200ms' }, h('a', { class: 'btn ghost', href: '#/jadwal' }, icon('train'), ' Jadwal Kereta'), h('a', { class: 'btn ghost', href: '#/stasiun' }, icon('station'), ' Daftar Stasiun'))),
    h('div', { class: 'hero-visual' },
      h('div', { class: 'hero-photo' },
        h('img', { src: 'img/hero-kereta.jpg', width: 1100, height: 733, alt: 'Kereta api Commuter Line berhenti di peron stasiun', fetchpriority: 'high', decoding: 'async' }),
        h('div', { class: 'hero-badge' }, h('span', { class: 'hb-ic' }, icon('train')),
          h('div', {}, h('b', {}, 'Informasi perjalanan KA'), h('span', {}, 'Jadwal stasiun, relasi, dan kelas layanan')))))));
  const features = h('div', { class: 'wrap' }, h('div', { class: 'features' },
    h('a', { class: 'feature-card', href: '#/jadwal', style: '--d:240ms' }, h('span', { class: 'f-ic' }, icon('train')), h('div', {}, h('h3', {}, 'Jadwal Lengkap'), h('p', {}, 'Informasi perjalanan kereta api berdasarkan GAPEKA 2026.'))),
    h('a', { class: 'feature-card', href: '#/jadwal', style: '--d:300ms' }, h('span', { class: 'f-ic' }, icon('bolt')), h('div', {}, h('h3', {}, 'Akses Cepat'), h('p', {}, 'Temukan informasi jadwal kereta dengan mudah dan cepat.'))),
    h('a', { class: 'feature-card', href: '#/tentang', style: '--d:360ms' }, h('span', { class: 'f-ic' }, icon('shield')), h('div', {}, h('h3', {}, 'Informasi Terpercaya'), h('p', {}, 'Data perjalanan berdasarkan dokumen GAPEKA 2026.')))));

  const stats = h('div', { class: 'grid stat-grid' });

  // Saved journeys: local-only shortcuts to the planner, each with a "next departures" board. The
  // board does one lightweight /api/trains call per route (cached five minutes) and reticks every
  // minute against the WIB clock.
  const savedBody = h('div', { class: 'grid g3 saved-grid rt-grid' });
  const savedSection = h('section', { class: 'section saved-section' },
    h('div', { class: 'section-head' },
      h('div', {}, h('span', { class: 'eyebrow' }, 'Rencana tersimpan'), h('h2', {}, 'Keberangkatan berikutnya'),
        h('p', {}, 'Rute yang Anda simpan, lengkap dengan perkiraan KA berikutnya menurut jam WIB. Pola jadwal, bukan pelacakan langsung.')),
      h('a', { class: 'btn ghost sm', href: '#/rencana' }, 'Buka Rencana')),
    savedBody);
  const drawSaved = () => {
    const list = trips();
    savedSection.hidden = !list.length;
    // Each card holds a live board (one interval subscription); drop the old ones explicitly before
    // rebuilding so a quick “save/remove” tap does not leave stale countdowns running.
    savedBody.querySelectorAll('.rt-body').forEach((b) => { if (b.__unsub) b.__unsub(); });
    clear(savedBody);
    list.forEach((t) => {
      const codes = h('a', { class: 'saved-link', href: '#/rencana?from=' + encodeURIComponent(t.from) + '&to=' + encodeURIComponent(t.to) },
        h('span', { class: 'saved-codes' }, h('b', {}, t.from), h('span', { class: 'saved-arrow', 'aria-hidden': 'true' }, '→'), h('b', {}, t.to)),
        h('span', { class: 'small muted' }, [t.fromName, t.toName].filter(Boolean).join(' → ') || 'Rencana perjalanan'));
      savedBody.append(h('div', { class: 'card saved-card rt-card' },
        h('div', { class: 'rt-head' }, codes,
          h('button', { class: 'icon-btn saved-del', type: 'button', title: 'Hapus dari Beranda', 'aria-label': 'Hapus rencana ' + t.from + ' ke ' + t.to,
            onclick: () => { removeTrip(t.from, t.to); drawSaved(); } }, '✕')),
        h('div', { class: 'rt-panel' }, routeBlock(t.from, t.to))));
    });
  };
  drawSaved();

  // Recently viewed: the last trains/stations opened, recorded locally by those views. Hidden until
  // there is something to show; each card can be dismissed individually.
  const recentBody = h('div', { class: 'grid recent-grid' });
  const recentSection = h('section', { class: 'section recent-section' },
    h('div', { class: 'section-head' },
      h('div', {}, h('span', { class: 'eyebrow' }, 'Baru dilihat'), h('h2', {}, 'Terakhir Anda buka'),
        h('p', {}, 'KA dan stasiun yang baru saja Anda kunjungi. Disimpan di perangkat ini saja.')),
      h('a', { class: 'btn ghost sm', href: '#/pengaturan' }, 'Atur riwayat')),
    recentBody);
  const drawRecent = () => {
    const list = recents();
    recentSection.hidden = !list.length;
    clear(recentBody);
    list.forEach((x) => {
      const train = x.type === 'train';
      const href = train ? '#/kereta/' + encodeURIComponent(x.id) : '#/stasiun/' + encodeURIComponent(x.code);
      const title = train ? (x.no ? x.no + ' · ' : '') + (x.name || 'KA') : 'Stasiun ' + (x.name || x.code);
      const sub = train ? (x.relasi || 'Perjalanan KA') : ([x.name && x.code, x.area].filter(Boolean).join(' · ') || 'Stasiun');
      recentBody.append(h('div', { class: 'card recent-card' },
        h('a', { class: 'recent-link', href },
          h('span', { class: 'recent-kind' }, train ? 'KA' : 'ST'),
          h('span', { class: 'recent-txt' }, h('b', {}, title), h('span', { class: 'small muted' }, sub))),
        h('button', {
          class: 'icon-btn recent-del', type: 'button', title: 'Hapus dari daftar', 'aria-label': 'Hapus ' + title + ' dari daftar baru dilihat',
          onclick: () => { removeRecent(x.type, train ? x.id : x.code); drawRecent(); },
        }, '✕')));
    });
  };
  drawRecent();
  document.addEventListener('recents', () => { if (recentSection.isConnected) drawRecent(); });

  const about = h('section', { class: 'section' }, h('div', { class: 'wrap split' },
    h('div', {},
      h('span', { class: 'eyebrow' }, 'Tentang GAPEKA'),
      h('h2', {}, 'Grafik Perjalanan Kereta Api 2026'),
      h('p', { class: 'muted' }, 'GAPEKA adalah dokumen resmi yang mengatur seluruh perjalanan kereta api di Indonesia: rute, waktu keberangkatan dan kedatangan, stasiun pemberhentian, serta kelas layanan. Situs ini menyajikan data GAPEKA 2026 agar mudah dicari dan dibaca.'),
      h('ul', { class: 'info-list' },
        h('li', {}, h('span', { class: 'dot' }), h('span', {}, h('b', {}, 'Ruang lingkup: '), 'Jawa, Sumatera, dan wilayah operasi lainnya')),
        h('li', {}, h('span', { class: 'dot' }), h('span', {}, h('b', {}, 'Sumber: '), 'KP-DJKA 116, 117, 118, dan 119 Tahun 2026')),
        h('li', {}, h('span', { class: 'dot' }), h('span', {}, h('b', {}, 'Berlaku: '), '1 Desember 2026'))),
      h('div', { class: 'row', style: 'margin-top:1.4rem' }, h('a', { class: 'btn', href: '#/tentang' }, 'Pelajari Lebih Lanjut'), h('a', { class: 'btn ghost', href: '#/panduan' }, 'Panduan Penggunaan'))),
    h('div', { class: 'split-visual' },
      h('img', { src: 'img/tentang-kereta.jpg', width: 1000, height: 750, alt: 'Suasana peron dan kereta api Commuter Line', loading: 'lazy', decoding: 'async' }),
      h('div', { class: 'info-float' }, h('b', {}, 'GAPEKA 2026'), h('span', {}, 'Ditetapkan 30 Oktober 2026'), h('span', {}, 'Berlaku 1 Desember 2026')))));

  const cats = h('div', { class: 'grid cats-grid' });
  const areas = h('div', { class: 'grid g3' });
  const top = h('div', { class: 'grid busy-grid' });
  const feed = h('div', { class: 'grid g3' });
  const dataCard = h('div', { class: 'card data-card' });

  const body = h('div', { class: 'wrap' },
    h('section', { class: 'section', style: 'padding-top:2.4rem' },
      h('div', { class: 'section-head' }, h('div', {}, h('span', { class: 'eyebrow' }, 'Ringkasan'), h('h2', {}, 'Statistik GAPEKA'), h('p', {}, 'Angka diambil langsung dari basis data jadwal GAPEKA 2026.'))),
      stats),
    savedSection,
    recentSection,
    about,
    h('section', { class: 'section' },
      h('div', { class: 'section-head' }, h('div', {}, h('span', { class: 'eyebrow' }, 'Kategori'), h('h2', {}, 'Kategori perjalanan'), h('p', {}, 'Jelajahi perjalanan berdasarkan jenis layanan.')), h('a', { class: 'btn ghost sm', href: '#/jadwal' }, 'Lihat semua jadwal')),
      cats),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' }, h('div', {}, h('span', { class: 'eyebrow' }, 'Wilayah'), h('h2', {}, 'Wilayah operasi'), h('p', {}, 'DAOP dan DIVRE yang tercakup dalam jadwal.'))),
      areas),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' }, h('div', {}, h('span', { class: 'eyebrow' }, 'Tersibuk'), h('h2', {}, 'Stasiun tersibuk'), h('p', {}, 'Berdasarkan jumlah perjalanan KA (di luar dinas) yang berangkat, berhenti, atau tiba di stasiun.'))),
      top),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' }, h('div', {}, h('span', { class: 'eyebrow' }, 'Komunitas'), h('h2', {}, 'Dari komunitas'), h('p', {}, 'Foto, cerita, dan diskusi dari sesama pecinta kereta api.'))),
      feed),
    h('section', { class: 'section' }, dataCard));

  main.append(hero, features, body);

  try {
    const [s, c, a, b, pf, vr] = await Promise.all([
      api('/stats'), cached('/categories'), cached('/areas'), api('/stations/top/busiest', { limit: 8 }),
      api('/posts', { limit: 3 }).catch(() => ({ items: [] })), api('/versions').catch(() => null),
    ]);
    const items = [
      [s.trains, 'Total perjalanan KA', 'train'],
      [s.stations_in_schedules, 'Stasiun dalam jadwal', 'station'],
      [a.length, 'Wilayah operasi', 'map'],
      [s.facultative, 'Perjalanan fakultatif', 'calendar'],
    ];
    items.forEach(([n, l, ic], i) => {
      const num = h('div', { class: 'stat' }, '0');
      stats.append(h('div', { class: 'card stat-card' }, h('span', { class: 'stat-ic' }, icon(ic)), num, h('div', { class: 'stat-l' }, l)));
      countUp(num, n, 260 + i * 90);
    });

    [...c].sort((x, y) => ORDER.indexOf(x.id) - ORDER.indexOf(y.id)).forEach((cat) => {
      cats.append(h('a', { class: 'card cat-card', href: '#/jadwal?category=' + cat.id },
        h('div', { class: 'cat-top' }, h('span', { class: 'cat-ic' }, icon(CAT_ICON[cat.id] || 'train')),
          h('div', {}, h('h3', {}, cat.name), h('div', { class: 'small muted' }, CAT_DESC[cat.id] || ''))),
        h('div', { class: 'cat-n' }, fmt(cat.trains), h('small', {}, ' perjalanan'), cat.facultative ? h('small', {}, ' · ' + fmt(cat.facultative) + ' fakultatif') : null)));
    });

    a.forEach((ar) => areas.append(h('a', { class: 'card area-card', href: '#/jadwal?area=' + encodeURIComponent(ar.code) },
      h('h3', {}, ar.name), h('div', { class: 'muted' }, fmt(ar.trains) + ' KA melewati · ' + fmt(ar.stations) + ' stasiun'))));

    b.forEach((t) => top.append(h('a', { class: 'card busy-card', href: stationHref(t.code) },
      h('div', { class: 'busy-h' }, h('h3', {}, t.name), h('span', { class: 'busy-code' }, t.code)),
      h('div', { class: 'small muted' }, t.area_name || 'Wilayah belum tercantum'),
      h('div', { class: 'busy-n' }, fmt(t.trains), h('small', {}, ' KA')))));

    if (!pf.items.length) {
      feed.append(h('div', { class: 'card', style: 'grid-column:1/-1;text-align:center;padding:2.2rem' },
        h('span', { class: 'f-ic', style: 'margin:0 auto .8rem' }, icon('users')),
        h('h3', {}, 'Belum ada postingan komunitas'),
        h('p', { class: 'muted small' }, 'Jadilah yang pertama membagikan foto atau cerita perjalanan kereta api.'),
        h('a', { class: 'btn sm', href: '#/komunitas' }, 'Buka komunitas')));
    } else {
      pf.items.forEach((p) => feed.append(h('a', { class: 'card', href: postHref(p.id) },
        h('div', { class: 'row', style: 'margin-bottom:.6rem' }, avatar(p.author, 'sm'), h('div', {}, h('strong', {}, p.author.display_name), h('div', { class: 'small muted' }, ago(p.created_at)))),
        p.images.length ? h('img', { src: p.images[0].url, alt: '', loading: 'lazy', style: 'width:100%;height:150px;object-fit:cover;border-radius:10px;margin-bottom:.6rem;display:block' }) : null,
        h('div', { class: 'small' }, p.caption.length > 120 ? p.caption.slice(0, 120) + '…' : p.caption || '(foto)'),
        h('div', { class: 'small muted', style: 'margin-top:.5rem' }, '♥ ' + p.likes + ' · 💬 ' + p.comments))));
    }

    const active = vr && vr.items ? vr.items.find((v) => v.id === vr.active) : null;
    dataCard.append(
      h('span', { class: 'eyebrow' }, 'Informasi data'),
      h('h2', {}, 'Sumber & status data'),
      h('dl', { class: 'kv' },
        h('div', {}, h('dt', {}, 'Versi'), h('dd', {}, active ? (active.name || 'GAPEKA ' + active.id) : 'GAPEKA 2026')),
        h('div', {}, h('dt', {}, 'Periode berlaku'), h('dd', {}, active && active.effective_from ? active.effective_from + (active.effective_to ? ' – ' + active.effective_to : '') : 'Mulai 1 Desember 2026')),
        h('div', {}, h('dt', {}, 'Dasar hukum'), h('dd', {}, 'KP-DJKA 116, 117, 118, dan 119 Tahun 2026')),
        h('div', {}, h('dt', {}, 'Sumber data'), h('dd', {}, s.source || 'Dokumen GAPEKA 2026')),
        h('div', {}, h('dt', {}, 'Pembaruan basis data'), h('dd', {}, s.imported_at ? new Date(s.imported_at).toLocaleString('id-ID') : '—'))),
      h('p', { class: 'small muted', style: 'margin-top:.9rem' }, s.stations_without_area + ' stasiun dalam jadwal belum memiliki informasi wilayah karena tidak tercantum pada daftar sumber. Dokumen Jawa tidak mencantumkan stasiun yang dilewati langsung.'));
  } catch (e) {
    body.append(h('div', { class: 'section' }, errorBox(e, () => location.reload())));
  }
}
