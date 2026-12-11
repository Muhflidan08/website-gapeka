import { api, send } from './api.js';
import { h, toast } from './ui.js';
export const state = { user: null, unread: 0, dm: 0, expired: false, favs: { train: new Set(), station: new Set() } };
const emit = () => document.dispatchEvent(new CustomEvent('session'));
export async function refresh() {
  try {
    const { user } = await api('/auth/me'); state.user = user;
    if (user) { const f = await api('/favorites/ids'); state.favs = { train: new Set(f.train), station: new Set(f.station) }; }
    else { state.favs = { train: new Set(), station: new Set() }; state.dm = 0; }
  } catch (e) { state.user = null; state.dm = 0; if (e && e.code === 'session_expired') state.expired = true; }
  await refreshUnread(false);
  emit();
}
export async function refreshUnread(announce = true) {
  if (!state.user) { state.unread = 0; state.dm = 0; return; }
  try { const r = await api('/notifications/count'); state.unread = r.unread; state.dm = r.dm || 0; } catch { /* keep previous */ }
  if (announce) emit();
}
export const isAdmin = () => !!state.user && state.user.role === 'admin';
export async function login(identifier, password) { await send('POST', '/auth/login', { identifier, password }); await refresh(); }
export async function register(body) { await send('POST', '/auth/register', body); await refresh(); }
export async function logout() { try { await send('POST', '/auth/logout'); } finally { await refresh(); } }
export const isFav = (kind, ref) => state.favs[kind].has(ref);
export function needLogin() { toast('Masuk terlebih dahulu untuk memakai fitur favorit.'); location.hash = '#/masuk?next=' + encodeURIComponent(location.hash.slice(1) || '/'); }
export async function toggleFav(kind, ref) {
  if (!state.user) { needLogin(); return null; }
  const was = isFav(kind, ref);
  was ? state.favs[kind].delete(ref) : state.favs[kind].add(ref); emit();            // optimistic
  try { await send(was ? 'DELETE' : 'PUT', '/favorites/' + kind + '/' + encodeURIComponent(ref)); return !was; }
  catch (e) { was ? state.favs[kind].add(ref) : state.favs[kind].delete(ref); emit(); toast(e.message); return null; }
}
export function favButton(kind, ref, { inline = false, name = '' } = {}) {
  const b = h('button', { type: 'button', class: 'heart' + (inline ? ' inline' : ''), onclick: (e) => { e.preventDefault(); e.stopPropagation(); toggleFav(kind, ref).then((v) => { if (v !== null) toast(v ? 'Ditambahkan ke favorit' : 'Dihapus dari favorit'); }); } });
  const sync = () => { if (!b.isConnected && b.dataset.mounted) { document.removeEventListener('session', sync); return; } const on = isFav(kind, ref); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '♥' : '♡'; b.setAttribute('aria-label', (on ? 'Hapus dari favorit' : 'Tambah ke favorit') + (name ? ': ' + name : '')); b.title = on ? 'Hapus dari favorit' : 'Tambah ke favorit'; };
  sync(); document.addEventListener('session', sync); queueMicrotask(() => { b.dataset.mounted = '1'; });
  return b;
}
