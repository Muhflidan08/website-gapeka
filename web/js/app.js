import { api, clearApiCache } from './api.js';
import { getVersion, setVersion, getVersionMeta, loadVersions } from './version.js';
import { h, clear, debounce, setTitle, trainHref, stationHref, history_, toast, dismissable } from './ui.js';
import { searchHref } from './search.js';
import { shortcutsHelp, isTypingTarget } from './shortcuts.js';
import { icon, hydrateIcons, setIcon } from './icons.js';
import home from './views/home.js';
import schedule from './views/schedule.js';
import train from './views/train.js';
import stations from './views/stations.js';
import station from './views/station.js';
import favorites from './views/favorites.js';
import akun from './views/akun.js';
import community from './views/community.js';
import post from './views/post.js';
import profile from './views/profile.js';
import notifications from './views/notifications.js';
import messages from './views/messages.js';
import tentang from './views/tentang.js';
import panduan from './views/panduan.js';
import kontak from './views/kontak.js';
import pengaturan from './views/pengaturan.js';
import rencana from './views/rencana.js';
import compare from './views/compare.js';
import admin from './views/admin.js';
import { loginView, registerView, forgotView, resetView, verifyView } from './views/auth.js';
import { refresh, refreshUnread, logout, state, isAdmin } from './session.js';
import { registerServiceWorker } from './pwa.js';
import { mountOfflineIndicator } from './offline.js';
import { mountCompareBar } from './compare.js';
import { focusMain } from './a11y.js';
import { get as getPref, set as setPref, apply as applyPrefs } from './prefs.js';

const main = document.getElementById('main');
const routes = [
  [/^\/?$/, 'home', home], [/^\/jadwal$/, 'jadwal', schedule], [/^\/kereta\/(.+)$/, 'jadwal', train],
  [/^\/rencana$/, 'rencana', rencana],
  [/^\/bandingkan$/, 'jadwal', compare],
  [/^\/stasiun$/, 'stasiun', stations], [/^\/favorit$/, 'favorit', favorites], [/^\/akun$/, 'akun', akun],
  [/^\/komunitas$/, 'komunitas', community], [/^\/post\/(\d+)$/, 'komunitas', post], [/^\/u\/(.+)$/, 'komunitas', profile], [/^\/@(.+)$/, 'komunitas', profile], [/^\/notifikasi$/, 'notifikasi', notifications], [/^\/pesan$/, 'pesan', messages], [/^\/pesan\/(.+)$/, 'pesan', messages], [/^\/admin$/, 'admin', admin],
  [/^\/tentang$/, 'tentang', tentang], [/^\/panduan$/, 'panduan', panduan], [/^\/kontak$/, 'kontak', kontak], [/^\/pengaturan$/, 'pengaturan', pengaturan],
  [/^\/masuk$/, 'masuk', loginView], [/^\/daftar$/, 'masuk', registerView], [/^\/lupa$/, 'masuk', forgotView], [/^\/reset$/, 'masuk', resetView], [/^\/verifikasi$/, 'masuk', verifyView], [/^\/stasiun\/(.+)$/, 'stasiun', station],
];
let token = 0;
async function render() {
  const raw = location.hash.slice(1) || '/';
  const path = raw.split('?')[0];
  const my = ++token;
  const hit = routes.map(([re, nav, fn]) => [re.exec(path), nav, fn]).find(([m]) => m);
  document.querySelectorAll('.menu a').forEach((a) => {
    const on = !!(hit && a.dataset.nav === hit[1]);
    a.classList.toggle('on', on);
    // Tell assistive tech which section is current, not just which link is coloured.
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.getElementById('menu').classList.remove('open');
  document.getElementById('burger').setAttribute('aria-expanded', 'false');
  setMenuIcon(false);
  clear(main);
  if (!hit) { setTitle('Halaman tidak ditemukan'); main.append(h('div', { class: 'wrap section' }, h('div', { class: 'empty' }, h('h1', { text: '404' }), h('p', { text: 'Halaman tidak ditemukan.' }), h('a', { class: 'btn', href: '#/' }, 'Ke Beranda')))); return; }
  const [m, , fn] = hit;
  try { await fn(main, m[1] ? decodeURIComponent(m[1]) : null, () => my === token); } catch (e) { if (my === token) { console.error(e); main.append(h('div', { class: 'wrap section' }, h('div', { class: 'error', role: 'alert' }, h('p', { text: e.message || 'Terjadi kesalahan.' })))); } }
  if (my === token) {
    window.scrollTo(0, 0);
    // Hand focus to the new page (heading, else <main>) so keyboard and screen-reader users are
    // not left on the old page's link. Skipped on the very first render unless the URL has a hash,
    // where the browser's own focus handling should win.
    if (booted || location.hash) focusMain(main);
    booted = true;
    if (state.user) refreshUnread();
  }
}
let booted = false;
const ready = Promise.all([refresh(), loadVersions(api).catch(() => null)]);
addEventListener('hashchange', render);
ready.then(() => {
  initVersionSelect(); render();
  // Booted with an expired cookie: tell the user why they are logged out.
  if (state.expired) {
    state.expired = false;
    toast(SESSION_MSG);
    const next = (location.hash.slice(1) || '/').split('?')[0];
    if (!/^\/(masuk|daftar|lupa|reset)/.test(next)) location.hash = '#/masuk?next=' + encodeURIComponent(next);
  }
});

// The skip link must not change the URL hash: the SPA router reads the hash, and "#main" would be
// treated as an unknown page (404). Instead, intercept the click and move focus to <main> directly.
const skip = document.querySelector('.skip');
if (skip) {
  skip.addEventListener('click', (e) => {
    e.preventDefault();
    const m = document.getElementById('main');
    if (!m) return;
    m.focus();
    try { m.scrollIntoView({ block: 'start', behavior: 'auto' }); } catch { /* ignore */ }
  });
}

// Replace any static [data-icon] markers in index.html with vector icons.
hydrateIcons();

// Offline support: cache the shell + timetable pages already visited.
registerServiceWorker();
// Fixed bar shown only while offline, with the number of explicitly saved routes.
mountOfflineIndicator();

// Floating "compare" bar: appears while trains are picked, hidden on the comparison page itself.
mountCompareBar();

// user menu (login link or dropdown)
const slot = document.getElementById('user-slot');
function drawUser() {
  clear(slot);
  if (!state.user) {
    // Keep the primary "Masuk" CTA, and add a compact Menu dropdown so Beranda/Tentang/Panduan/Kontak
    // stay reachable after they were removed from the horizontal navbar (the brand also links home).
    slot.append(h('a', { class: 'login-link', href: '#/masuk?next=' + encodeURIComponent((location.hash.slice(1) || '/').split('?')[0]) },
      icon('user', { size: 16 }), h('span', {}, 'Masuk')));
    const gs = h('summary', { 'aria-label': 'Menu situs', title: 'Menu' }, icon('menu', { size: 18 }), h('span', { class: 'user-name' }, 'Menu'));
    const gd = h('details', { class: 'guest-menu' }, gs,
      h('div', { class: 'user-menu' },
        h('a', { href: '#/' }, 'Beranda'),
        h('a', { href: '#/tentang' }, 'Tentang'),
        h('a', { href: '#/panduan' }, 'Panduan'),
        h('a', { href: '#/pengaturan' }, 'Pengaturan situs'),
        h('a', { href: '#/kontak' }, 'Kontak')));
    gd.addEventListener('click', (e) => { if (e.target.closest('a')) gd.open = false; });
    slot.append(gd);
    return;
  }
  const summary = h('summary', { 'aria-label': 'Menu pengguna' }, icon('user', { size: 16 }), h('span', { class: 'user-name' }, state.user.display_name));
  const d = h('details', {}, summary,
    h('div', { class: 'user-menu' },
      h('a', { href: '#/' }, 'Beranda'),
      h('a', { href: '#/u/' + encodeURIComponent(state.user.username) }, 'Profil saya'),
      h('a', { href: '#/akun' }, 'Pengaturan akun'),
      h('a', { href: '#/pesan' }, 'Pesan', state.dm ? h('span', { class: 'menu-badge' }, String(state.dm)) : null),
      h('a', { href: '#/favorit' }, 'Favorit'),
      h('a', { href: '#/panduan' }, 'Panduan'),
      h('a', { href: '#/pengaturan' }, 'Pengaturan situs'),
      h('a', { href: '#/tentang' }, 'Tentang'),
      h('a', { href: '#/kontak' }, 'Kontak'),
      isAdmin() ? h('a', { href: '#/admin' }, 'Dashboard admin') : null,
      h('div', { class: 'user-menu-sep' }),
      h('button', { type: 'button', onclick: async () => { await logout(); location.hash = '#/'; } }, 'Keluar')));
  d.addEventListener('click', (e) => { if (e.target.closest('a')) d.open = false; });
  slot.append(d);
}
// session revoked server-side (logout elsewhere, disabled account, expiry): resync and send the user to login
let reauth = false;
const SESSION_MSG = 'Sesi Anda telah berakhir, silakan masuk kembali.';
document.addEventListener('unauthorized', async () => {
  if (reauth || !state.user) return; reauth = true;
  const next = (location.hash.slice(1) || '/').split('?')[0];
  await refresh(); state.expired = false; toast(SESSION_MSG); location.hash = '#/masuk?next=' + encodeURIComponent(next); reauth = false;
});
// Email-verification reminder (soft): shown as a floating toast until verified or dismissed;
// hidden on the Akun and verification pages so it cannot cover the action it points at. Re-rendering
// on route change reuses the same card instead of stacking/animating a new one each time.
function drawNotice() {
  const shown = document.querySelector('.toast.notice');
  const path = (location.hash.slice(1) || '/').split('?')[0];
  const wanted = !!state.user && !state.user.email_verified && path !== '/akun' && path !== '/verifikasi' && path !== '/masuk';
  if (!wanted) { if (shown) shown.remove(); return; }
  if (shown) return;
  dismissable('verify-email', 'Email Anda belum diverifikasi. Cek kotak masuk, atau', '#/akun');
}
document.addEventListener('session', drawNotice);
addEventListener('hashchange', drawNotice);
drawNotice();
const bell = document.getElementById('bell'), bellN = document.getElementById('bell-n');
const dmLink = document.getElementById('dm-link'), dmN = document.getElementById('dm-n');
// Phone breakpoint, shared by the bell/menu placement logic below.
const mq = matchMedia('(max-width:767px)');
function drawBell() {
  // Mobile keeps the bell in the drawer; a label there is more useful than a bare icon.
  const mobile = !!mq.matches;
  bell.hidden = !state.user; bellN.hidden = !state.unread; bellN.textContent = state.unread > 99 ? '99+' : String(state.unread);
  bell.setAttribute('aria-label', 'Notifikasi' + (state.unread ? ' (' + state.unread + ' belum dibaca)' : ''));
  if (mobile) { bell.removeAttribute('title'); } else { bell.setAttribute('title', 'Notifikasi'); }
  if (dmLink) {
    dmLink.hidden = !state.user;
    dmN.hidden = !state.dm; dmN.textContent = state.dm > 99 ? '99+' : String(state.dm);
    dmLink.setAttribute('aria-label', 'Pesan langsung' + (state.dm ? ' (' + state.dm + ' belum dibaca)' : ''));
    if (mobile) { dmLink.removeAttribute('title'); } else { dmLink.setAttribute('title', 'Pesan langsung'); }
  }
}
document.addEventListener('session', () => { drawUser(); drawBell(); syncNavPlacement(); });
// Poll for fresh notifications (notably departure reminders). A plain unread count is too little:
// reminders should surface as a toast while the reader stays on the current page. `lastNotifId`
// makes the first poll a silent sync so existing history never appears as "new".
let lastNotifId = null;
const TOAST_TYPES = new Set(['departure', 'report_new', 'report_update', 'moderation', 'warning', 'announcement', 'message']);
const notifHref = (n) => n.link || (n.type === 'report_new' ? '#/admin?tab=laporan' : (n.post_id && n.type !== 'moderation' ? '#/post/' + n.post_id : null));
async function pollNotifications() {
  if (!state.user || document.hidden) return;
  try {
    const r = await api('/notifications/since', lastNotifId == null ? {} : { after: lastNotifId });
    if (lastNotifId == null) { lastNotifId = Number(r.maxId) || 0; return; }   // silent first sync
    if (!Array.isArray(r.items) || !r.items.length) return;
    const maxId = r.items.reduce((m, n) => Math.max(m, n.id), Number(r.maxId) || 0);
    lastNotifId = Math.max(lastNotifId, maxId);
    r.items.filter((n) => TOAST_TYPES.has(n.type)).slice(0, 3).reverse().forEach((n) => {
      const href = notifHref(n);
      toast(n.message || 'Notifikasi baru', href ? { href, actionLabel: 'Buka' } : {});
    });
    refreshUnread();
  } catch { /* polling is best-effort */ }
}
document.addEventListener('session', () => {
  if (!state.user) { lastNotifId = null; return; }
  // refreshUnread() emits `session`, so calling pollNotifications() here would recurse forever.
  // The interval below drives polling; this listener only kicks the first silent sync.
  if (lastNotifId == null) pollNotifications();
});
setInterval(() => { if (state.user && !document.hidden) { refreshUnread(); pollNotifications(); } }, 60000);
addEventListener('hashchange', () => { if (!state.user) drawUser(); const d = slot.querySelector('details'); if (d) d.open = false; closeSearchbar(); });
document.addEventListener('click', (e) => {
  const d = slot.querySelector('details'); if (d && !d.contains(e.target)) d.open = false;
  // Post "⋯" menus and DM chat/message menus: only one open at a time, and a click elsewhere closes it.
  document.querySelectorAll('details.more[open],details.dm-more[open]').forEach((m) => { if (!m.contains(e.target)) m.open = false; });
});
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  document.querySelectorAll('details.more[open],details.dm-more[open]').forEach((m) => m.open = false);
});

// theme + menu
const themeBtn = document.getElementById('theme');
const themeIcon = () => {
  const dark = document.documentElement.dataset.theme === 'dark';
  setIcon(themeBtn, dark ? 'sun' : 'moon', { size: 19 });
  themeBtn.setAttribute('aria-label', dark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap');
};
// Re-apply the stored preferences after the module bundle boots (theme-init already applied them
// before paint; this refreshes the live theme-color meta and keeps the navbar icon honest).
applyPrefs();
themeIcon();
// The navbar button is a quick explicit switch: it always sets light/dark, leaving "Ikuti sistem"
// (and the full set of options) to the settings page. Clicking it off an auto theme pins the
// opposite palette so the result matches what the user just saw.
themeBtn.addEventListener('click', () => {
  const nxt = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setPref('theme', nxt);
  applyPrefs();
  themeIcon();
});
// Follow OS changes while the theme is set to "system"; re-apply the stored preferences whenever
// the settings page changes them so the navbar reacts without a reload.
try {
  const mqTheme = matchMedia('(prefers-color-scheme: dark)');
  const onScheme = () => { if (getPref('theme') === 'system') { applyPrefs(); themeIcon(); } };
  mqTheme.addEventListener ? mqTheme.addEventListener('change', onScheme) : mqTheme.addListener(onScheme);
} catch { /* ignore */ }
document.addEventListener('prefschange', () => { applyPrefs(); themeIcon(); });
const burgerEl = document.getElementById('burger');
const setMenuIcon = (open) => { setIcon(burgerEl, open ? 'close' : 'menu', { size: 20 }); burgerEl.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu'); };
setMenuIcon(false);
burgerEl.addEventListener('click', (e) => {
  const o = document.getElementById('menu').classList.toggle('open');
  e.currentTarget.setAttribute('aria-expanded', String(o));
  setMenuIcon(o);
  if (o) closeSearchbar();   // one panel at a time on phones
});
// keyboard: Escape closes the mobile menu and returns focus to the toggle
const burger = burgerEl;
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !document.getElementById('menu').classList.contains('open')) return;
  document.getElementById('menu').classList.remove('open');
  burger.setAttribute('aria-expanded', 'false');
  setMenuIcon(false);
  burger.focus();
});

// ---- mobile navbar (≤767px) --------------------------------------------------------------
// The desktop header keeps search + version + bell + profile inline. On phones that row cannot
// fit, so the search field moves into a slide-down overlay and the tools move into the burger
// drawer. Elements are re-parented (not re-created) so their listeners and state survive, and
// swapped back to the exact desktop order whenever the viewport grows again.
const searchBtn = document.getElementById('nav-search');
const searchbar = document.getElementById('nav-searchbar');
const navTools = document.querySelector('.nav-tools');
const navMenu = document.getElementById('menu');
const qsBox = document.querySelector('.qs');
const verWrap = document.querySelector('.ver-wrap');
const slotEl = document.getElementById('user-slot');
const themeEl = document.getElementById('theme');
// Desktop order inside .nav-tools: search, version, bell, profile. `.nav-theme` is not part of it
// (it is a direct child of .nav-in and never moves), so it is tracked only to restore order.
const toolOrder = [qsBox, verWrap, bell, dmLink, slotEl].filter(Boolean);
function syncNavPlacement() {
  const mobile = mq.matches;
  const navIn = document.querySelector('.nav-in');
  if (!mobile) {
    searchBtn.hidden = true; searchbar.hidden = true;
    // Restore the tools row into the header, and each tool to its desktop order.
    if (navTools.parentNode !== navIn) navIn.insertBefore(navTools, searchBtn.parentNode === navIn ? searchBtn : themeEl);
    toolOrder.forEach((el) => navTools.append(el));   // append preserves toolOrder exactly
    return;
  }
  searchBtn.hidden = false;
  // Tools (version, bell, messages, profile) belong in the drawer; the search field in the overlay.
  [verWrap, bell, dmLink, slotEl].forEach((el) => { if (el && el.parentNode !== navTools) navTools.append(el); });
  if (!navMenu.contains(navTools)) navMenu.append(navTools);
  if (qsBox && qsBox.parentNode !== searchbar) searchbar.append(qsBox);
  if (searchbar.parentNode !== document.querySelector('.nav')) document.querySelector('.nav').append(searchbar);
  if (searchBtn.parentNode !== navIn) navIn.insertBefore(searchBtn, themeEl);
  drawBell();   // label/state depends on breakpoint
}
function openSearchbar() {
  searchbar.hidden = false; searchBtn.setAttribute('aria-expanded', 'true');
  setIcon(searchBtn, 'close', { size: 19 }); searchBtn.setAttribute('aria-label', 'Tutup pencarian');
  navMenu.classList.remove('open'); burgerEl.setAttribute('aria-expanded', 'false'); setMenuIcon(false);
  const qsInput = searchbar.querySelector('input[type=search]');
  const qsList = searchbar.querySelector('.qs-list');
  if (qsList) qsList.hidden = true;
  if (qsInput) { qsInput.setAttribute('aria-expanded', 'false'); setTimeout(() => { try { qsInput.focus(); } catch { /* ignore */ } }, 0); }
}
function closeSearchbar() {
  if (searchbar.hidden) return;
  searchbar.hidden = true; searchBtn.setAttribute('aria-expanded', 'false');
  setIcon(searchBtn, 'search', { size: 19 }); searchBtn.setAttribute('aria-label', 'Cari KA atau stasiun');
}
if (searchBtn) searchBtn.addEventListener('click', () => { if (searchbar.hidden) openSearchbar(); else closeSearchbar(); });
// After a result is chosen the overlay should get out of the way.
document.addEventListener('click', (e) => { if (mq.matches && e.target.closest('.qs-list a')) closeSearchbar(); });
addEventListener('hashchange', () => { if (mq.matches) closeSearchbar(); });
// Close the drawer after choosing a nav link.
document.getElementById('menu').addEventListener('click', (e) => {
  if (!e.target.closest('a')) return;
  if (!mq.matches) return;   // on desktop the menu is inline; opening links must not hide it
  navMenu.classList.remove('open');
  burgerEl.setAttribute('aria-expanded', 'false');
  setMenuIcon(false);
});
const syncOnResize = debounce(() => { syncNavPlacement(); drawBell(); }, 120);
mq.addEventListener ? mq.addEventListener('change', syncOnResize) : mq.addListener(syncOnResize);
addEventListener('resize', syncOnResize);
syncNavPlacement();

// version selector (read-only; default active version)
const verSel = document.getElementById('ver-sel');
const footVer = document.getElementById('foot-ver');
function initVersionSelect() {
  const meta = getVersionMeta();
  if (verSel) {
    clear(verSel);
    meta.items.forEach((v) => verSel.append(h('option', { value: v.id, selected: v.id === getVersion() }, v.name || ('GAPEKA ' + v.id))));
    if (!meta.items.length) verSel.append(h('option', { value: '2026', selected: true }, 'GAPEKA 2026'));
  }
  if (footVer) {
    const cur = (meta.items || []).find((v) => v.id === getVersion());
    footVer.textContent = (cur && cur.name ? cur.name : 'GAPEKA ' + getVersion()) + ' · aktif';
  }
}
if (verSel) verSel.addEventListener('change', () => {
  setVersion(verSel.value);
  clearApiCache();
  close();
  initVersionSelect();
  render();
});

// quick search with autocomplete (keyboard accessible)
const qs = document.getElementById('qs'), list = document.getElementById('qs-list');
let items = [], idx = -1, lastQuery = '', lastTarget = '';
const close = () => { list.hidden = true; qs.setAttribute('aria-expanded', 'false'); idx = -1; };
function mark() { items.forEach((a, i) => a.setAttribute('aria-selected', String(i === idx))); }
// Enter with nothing highlighted: decide between a station page and the schedule search.
// The query is already typed, so waiting for /resolve would delay the navigation noticeably;
// remember the last resolved target and use it when it matches exactly.
const goSearch = async (term) => {
  // Reuse the target computed while the user was typing; only ask again if the text is new.
  const target = term === lastQuery && lastTarget ? lastTarget : await searchHref(term);
  history_.add(term); location.hash = target; close(); qs.blur();
};
const search = debounce(async () => {
  const q = qs.value.trim();
  if (q.length < 2) { close(); return; }
  try {
    const [r, people, target] = await Promise.all([
      api('/autocomplete', { q: q.replace(/^@/, '') }),
      api('/users/search', { q, limit: 4 }).catch(() => ({ items: [] })),
      searchHref(q),
    ]);
    lastQuery = q; lastTarget = target;
    clear(list);
    if (people.items && people.items.length) {
      list.append(h('h4', {}, 'Pengguna'));
      people.items.forEach((u) => list.append(h('a', { href: '#/u/' + encodeURIComponent(u.username), role: 'option' }, u.display_name + ' ', h('small', {}, '@' + u.username))));
    }
    if (r.trains.length) { list.append(h('h4', {}, 'Kereta api')); r.trains.forEach((t) => list.append(h('a', { href: trainHref(t.id), role: 'option' }, t.name + ' ', h('small', {}, '(' + t.no + ') ' + (t.relasi || ''))))); }
    if (r.stations.length) { list.append(h('h4', {}, 'Stasiun')); r.stations.forEach((s) => list.append(h('a', { href: stationHref(s.code), role: 'option' }, s.name + ' ', h('small', {}, '(' + s.code + ')')))); }
    // An @-prefixed query is a people lookup: send it to the Komunitas user tab instead of the schedule.
    // Only @-queries and people-only matches divert to the community tab; a matched station must not
    // send the reader there just because a community member happens to share the name.
    const toPeople = q.startsWith('@') || (!r.trains.length && !r.stations.length && people.items && people.items.length);
    const allHref = toPeople ? '#/komunitas?tab=users&q=' + encodeURIComponent(q) : target;
    const allLabel = toPeople ? 'Lihat semua hasil untuk “' + q + '” →'
      : target.startsWith('#/stasiun') && !target.startsWith('#/stasiun/')
        ? 'Lihat stasiun yang cocok dengan “' + q + '” →'
        : target.startsWith('#/stasiun/') ? 'Buka halaman stasiun “' + q + '” →' : 'Lihat semua hasil untuk “' + q + '” →';
    list.append(h('a', { href: allHref, role: 'option' }, allLabel));
    items = [...list.querySelectorAll('a')]; idx = -1; list.hidden = false; qs.setAttribute('aria-expanded', 'true');
  } catch { close(); }
}, 250);
qs.addEventListener('input', search);
qs.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
  else if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); idx = (idx + 1) % items.length; mark(); }
  else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); idx = (idx - 1 + items.length) % items.length; mark(); }
  else if (e.key === 'Enter') { e.preventDefault(); const q = qs.value.trim(); if (!q) return; if (idx >= 0 && items[idx]) { history_.add(q); location.hash = items[idx].getAttribute('href'); close(); qs.blur(); } else goSearch(q); }
});
document.addEventListener('click', (e) => { if (!e.target.closest('.qs')) close(); else if (e.target.closest('.qs-list a')) close(); });

// The footer "Pintasan keyboard" link opens the same help dialog as the "?" key.
const shortcutsLink = document.getElementById('shortcuts-help');
if (shortcutsLink) shortcutsLink.addEventListener('click', () => shortcutsHelp());

// ---- keyboard shortcuts ------------------------------------------------------------------
// Global keys: "/" or Ctrl/⌘+K jump to the search field, "?" opens the shortcut list, and a
// two-key "g <letter>" sequence navigates (g h = Beranda, g j = Jadwal, …). Everything is ignored
// while the user is typing in a field, so shortcuts never steal a keystroke from a form.
const GO = { h: '#/', j: '#/jadwal', r: '#/rencana', s: '#/stasiun', f: '#/favorit', k: '#/komunitas' };
let goPending = 0;
function focusSearch() {
  if (mq.matches && searchbar.hidden) openSearchbar();
  else if (mq.matches) { const i = searchbar.querySelector('input[type=search]'); if (i) i.focus(); }
  try { (mq.matches ? searchbar.querySelector('input[type=search]') : qs).focus(); } catch { /* ignore */ }
}
addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey && e.altKey || e.metaKey && e.altKey) return;
  if (e.key === 'Escape') { goPending = 0; return; }
  if (isTypingTarget(e.target)) return;
  // Ctrl/⌘ + K works even with the modifier bit set.
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault(); focusSearch(); return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/' || e.key === '?') { e.preventDefault(); if (e.key === '/') focusSearch(); else shortcutsHelp(); return; }
  if (goPending && GO[e.key]) {
    e.preventDefault(); goPending = 0;
    location.hash = GO[e.key];
    return;
  }
  if (e.key === 'g' || e.key === 'G') { goPending = Date.now(); setTimeout(() => { if (Date.now() - goPending >= 1200) goPending = 0; }, 1250); }
});
