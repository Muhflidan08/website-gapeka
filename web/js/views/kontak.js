import { h, setTitle } from '../ui.js';
import { icon } from '../icons.js';

// Halaman kontak: akun sosial media pemilik situs dan saluran WhatsApp komunitas.
// Semua tautan keluar ke domain lain, jadi dibuka di tab baru dengan rel="noopener noreferrer"
// (mencegah halaman tujuan mengakses window ini). Ikon dibuat sebagai SVG inline dari icons.js
// karena CSP tidak mengizinkan gambar dari CDN (mis. badge shields.io).
const SOCIAL = [
  { key: 'instagram', name: 'Instagram', handle: '@Muhflidan08', url: 'https://instagram.com/Muhflidan08' },
  { key: 'tiktok', name: 'TikTok', handle: '@edanuya_bknerep', url: 'https://tiktok.com/@edanuya_bknerep' },
  { key: 'youtube', name: 'YouTube', handle: '@edanuya_erepd1', url: 'https://youtube.com/@edanuya_erepd1' },
  { key: 'facebook', name: 'Facebook', handle: 'Much Alif Romadhon', url: 'https://www.facebook.com/much.alif.romadhon' },
  { key: 'link', name: 'Linktree', handle: 'linktr.ee/muhflidan08', url: 'https://linktr.ee/muhflidan08' },
];

const CHANNELS = [
  { name: 'ERI || Enthusiast Railway Information', note: 'Saluran WhatsApp komunitas pecinta kereta api Indonesia.', url: 'https://whatsapp.com/channel/0029VbBXJvpATRSoBrV5ub08' },
  { name: 'Pendengar HT Citayam', note: 'Saluran WhatsApp komunitas pendengar HT Citayam.', url: 'https://whatsapp.com/channel/0029Vb7olSSFSAsv6JdyAK30' },
];

const outbound = { target: '_blank', rel: 'noopener noreferrer' };

// Kartu tautan yang bisa diklik; label aria menjelaskan tujuan agar pembaca layar tahu
// tautan membuka tab baru.
function linkCard({ iconName, title, sub, url, label, delay = 0 }) {
  return h('a', { class: 'contact-card', href: url, ...outbound, style: '--d:' + delay + 'ms', 'aria-label': label || (title + ' (buka di tab baru)') },
    h('span', { class: 'contact-ic', 'aria-hidden': 'true' }, icon(iconName, { size: 22 })),
    h('span', { class: 'contact-body' },
      h('span', { class: 'contact-title' }, title),
      h('span', { class: 'contact-sub' }, sub)),
    h('span', { class: 'contact-go', 'aria-hidden': 'true' }, icon('external', { size: 16 })));
}

export default function kontak(main) {
  setTitle('Kontak');
  main.append(
    h('section', { class: 'page-hero' }, h('div', { class: 'wrap' },
      h('span', { class: 'eyebrow' }, 'Kontak'),
      h('h1', {}, 'Terhubung dengan kami'),
      h('p', {}, 'Temukan akun sosial media pemilik situs dan saluran WhatsApp komunitas yang bisa Anda ikuti.'))),

    h('section', { class: 'section contact-sec' }, h('div', { class: 'wrap' },
      h('div', { class: 'contact-group' },
        h('div', { class: 'section-head' },
          h('div', {}, h('h2', {}, 'Sosial media saya'), h('p', {}, 'Ikuti untuk pembaruan seputar kereta api dan proyek di balik situs ini.'))),
        h('div', { class: 'contact-grid' }, SOCIAL.map((s, i) => linkCard({
          iconName: s.key, title: s.name, sub: s.handle, url: s.url,
          label: s.name + ' — ' + s.handle + ' (buka di tab baru)', delay: i * 60,
        })))),

      h('div', { class: 'contact-group' },
        h('div', { class: 'section-head' },
          h('div', {}, h('h2', {}, 'Ikuti saluran kami'), h('p', {}, 'Saluran WhatsApp (channels) untuk kabar komunitas. Tautan membuka WhatsApp.'))),
        h('div', { class: 'contact-grid' }, CHANNELS.map((c, i) => linkCard({
          iconName: 'whatsapp', title: c.name, sub: c.note, url: c.url,
          label: c.name + ' (saluran WhatsApp, buka di tab baru)', delay: i * 80,
        })))),

      h('p', { class: 'small muted contact-note' }, 'Tautan di atas mengarah ke platform pihak ketiga. Karena itu, identitas akun dan saluran sepenuhnya dikelola di luar situs ini.'))));
}
