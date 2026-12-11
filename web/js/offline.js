// Offline saves (Sesi 11). A reader can prepare a planned route for offline use: the journey search
// plus every train and station involved is pushed into the service worker's data cache, so the trip
// still opens when the connection drops. Saved packages are listed (and removable) in Pengaturan.
// The planning helper is pure so it can be tested in Node, while the rest talks to the DOM and the
// service worker.
import { apiUrl } from './api.js';
import { h, put, clear, toast } from './ui.js';
import { getVersion } from './version.js';

const KEY = 'offlinePacks';
const MAX_PACKS = 10;
const EVT = 'offlinepacks';

// Unique URLs a planned route needs while offline: the journey answer itself, each train's detail
// page and each station's schedule (origin, destination and any transfer point).
// `query` is the exact parameter set the page used for its search, so the cached key matches the
// request the reader will make again; the defaults-only variant is added too so the "Buka" shortcut
// in Pengaturan (a link with just from/to) resolves to the same cached answer.
export function planUrls(journeys, query) {
  const urls = new Set();
  if (!journeys || !journeys.from || !journeys.to) return [];
  const from = journeys.from.code, to = journeys.to.code;
  const exact = { from, to, ...(query || {}), limit: 50 };
  urls.add(apiUrl('/journeys', exact));
  const plain = apiUrl('/journeys', { from, to, limit: 50 });
  if (plain !== apiUrl('/journeys', exact)) urls.add(plain);
  urls.add(apiUrl('/stations/' + encodeURIComponent(from)));
  urls.add(apiUrl('/stations/' + encodeURIComponent(to)));
  (journeys.items || []).forEach((it) => {
    (it.legs || []).forEach((leg) => {
      if (leg.train_id) urls.add(apiUrl('/trains/' + encodeURIComponent(leg.train_id)));
      if (leg.from && leg.from.code) urls.add(apiUrl('/stations/' + encodeURIComponent(leg.from.code)));
      if (leg.to && leg.to.code) urls.add(apiUrl('/stations/' + encodeURIComponent(leg.to.code)));
    });
    if (it.transfer && it.transfer.code) urls.add(apiUrl('/stations/' + encodeURIComponent(it.transfer.code)));
  });
  return [...urls];
}

// ---- saved packages (localStorage, like the other on-device features)
function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((p) => p && typeof p.id === 'string' && Array.isArray(p.urls)) : [];
  } catch { return []; }
}
function write(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_PACKS))); } catch { /* storage unavailable */ }
  try { document.dispatchEvent(new CustomEvent(EVT)); } catch { /* ignore */ }
}
export const packs = () => read();
export const hasPack = (id) => read().some((p) => p.id === id);

export function removePack(id) {
  const next = read().filter((p) => p.id !== id);
  write(next);
  return next;
}
export function clearPacks() { write([]); }

// Push the URLs into the service worker's cache and wait for its report.
export async function precache(urls) {
  if (!('serviceWorker' in navigator)) return { ok: 0, fail: 0, unavailable: true };
  let target = null;
  try {
    // `ready` never settles when no worker is registered (insecure context, private mode), so cap
    // the wait instead of letting a save appear to hang.
    const ready = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((r) => setTimeout(() => r(null), 8000)),
    ]);
    target = (ready && (navigator.serviceWorker.controller || ready.active)) || null;
  } catch { /* no active worker */ }
  if (!target) return { ok: 0, fail: 0, unavailable: true };
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const timer = setTimeout(() => resolve({ ok: 0, fail: 0, timeout: true }), 25000);
    ch.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data || { ok: 0, fail: 0 }); };
    target.postMessage({ type: 'precache', urls }, [ch.port2]);
  });
}

// Save one planned route. `journeys` is the page's last loaded answer (with from/to codes).
export async function saveRoute(journeys, { label, query } = {}) {
  if (!journeys || !journeys.from || !journeys.to) return null;
  const id = journeys.from.code + '~' + journeys.to.code;
  const urls = planUrls(journeys, query);
  const res = await precache(urls);
  const next = read().filter((p) => p.id !== id);
  next.unshift({
    id, label: label || (journeys.from.name + ' → ' + journeys.to.name),
    from: journeys.from.code, to: journeys.to.code, query: query || null,
    version: getVersion() || '', urls, savedAt: new Date().toISOString(),
  });
  write(next);
  if (res.unavailable) toast('Perangkat ini tidak mendukung cache offline; rute tetap dicatat.', { kind: 'warn' });
  else if (res.fail) toast('Sebagian jadwal gagal diunduh (' + res.fail + ' berkas). Coba lagi saat koneksi stabil.', { kind: 'warn' });
  else toast('Rute siap dibuka offline (' + urls.length + ' berkas tersimpan).');
  return { id, urls, result: res };
}

// ---- offline status indicator
// A fixed bar appears only while the browser is offline, showing how many saved routes are ready and
// a shortcut to manage them. When the connection returns the bar fades out and the old toast still
// confirms that new data will be fetched.
let mounted = false;
let bar = null;
export function mountOfflineIndicator() {
  if (mounted) return;
  mounted = true;
  let wasOffline = !navigator.onLine;

  const count = () => packs().length;
  const draw = () => {
    if (navigator.onLine) { if (bar) { bar.classList.add('out'); const b = bar; setTimeout(() => b.remove(), 300); bar = null; } return; }
    if (!bar) {
      bar = h('div', { class: 'offline-bar', role: 'status', 'aria-live': 'polite' },
        h('span', { class: 'offline-bar-ic', 'aria-hidden': 'true' }, '📴'),
        h('span', { class: 'offline-bar-txt' }),
        h('a', { class: 'offline-bar-act', href: '#/pengaturan' }, 'Kelola'),
        h('button', { class: 'offline-bar-x', type: 'button', 'aria-label': 'Tutup status offline', onclick: () => { if (bar) { bar.remove(); bar = null; } } }, '×'));
      document.body.append(bar);
    }
    const n = count();
    bar.querySelector('.offline-bar-txt').textContent = n
      ? 'Mode offline · ' + n + ' rute siap dibuka'
      : 'Mode offline · hanya halaman yang pernah dibuka';
  };

  addEventListener('offline', () => { wasOffline = true; draw(); toast('Anda sedang offline. Jadwal yang pernah dibuka atau disimpan tetap bisa dilihat.', { kind: 'warn' }); });
  addEventListener('online', () => { if (wasOffline) { wasOffline = false; draw(); toast('Kembali online. Data akan diperbarui.'); } });
  document.addEventListener(EVT, draw);
  draw();
}

export { KEY as OFFLINE_KEY, MAX_PACKS, EVT as OFFLINE_EVENT };
