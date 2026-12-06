import { api, send } from '../api.js';
import { h, put, clear, setTitle, skeleton, empty, errorBox, pager, crumbs, toast } from '../ui.js';
import { state, needLogin } from '../session.js';
import { postCard, avatar } from '../social.js';
export default async function profile(main, username, alive) {
  const box = h('div', { class: 'wrap' }); put(main, box); put(box, skeleton(3));
  let u; try { u = await api('/users/' + encodeURIComponent(username)); } catch (e) { clear(box); put(box, h('div', { class: 'section' }, e.status === 404 ? h('div', { class: 'empty' }, h('h1', { text: 'Pengguna tidak ditemukan' }), h('a', { class: 'btn', href: '#/komunitas' }, 'Ke Komunitas')) : errorBox(e))); return; }
  if (!alive()) return; setTitle(u.display_name + ' (@' + u.username + ')');
  const posts = h('div', { class: 'feed', 'aria-live': 'polite' }); let page = 1;
  const fol = h('button', { class: 'btn', type: 'button' }); const nFol = h('b', {}, String(u.followers));
  const drawFol = () => { fol.textContent = u.is_following ? '✓ Mengikuti' : '+ Ikuti'; fol.className = 'btn' + (u.is_following ? ' ghost' : ''); fol.setAttribute('aria-pressed', String(u.is_following)); nFol.textContent = String(u.followers); };
  fol.addEventListener('click', async () => { if (!state.user) return needLogin(); fol.disabled = true; try { const r = await send(u.is_following ? 'DELETE' : 'PUT', '/users/' + encodeURIComponent(u.username) + '/follow'); u.is_following = r.following; u.followers = r.followers; drawFol(); } catch (e) { toast(e.message); } finally { fol.disabled = false; } });
  drawFol();
  async function load() {
    clear(posts); put(posts, skeleton(2));
    try { const r = await api('/posts', { user: u.username, page, limit: 10 }); if (!alive()) return; clear(posts);
      if (!r.items.length) { put(posts, empty(u.is_me ? 'Anda belum membuat postingan.' : 'Belum ada postingan.', u.is_me ? h('a', { class: 'btn sm', href: '#/komunitas' }, 'Buat postingan') : null)); return; }
      r.items.forEach((p) => { const c = postCard(p, { onDeleted: () => { c.remove(); u.posts--; head(); } }); posts.append(c); });
      posts.append(pager(r, (n) => { page = n; load(); window.scrollTo(0, 0); }));
    } catch (e) { clear(posts); put(posts, errorBox(e, load)); }
  }
  const stats = h('div', { class: 'pstats' });
  const head = () => { clear(stats); put(stats, h('div', {}, h('b', {}, String(u.posts)), h('span', { class: 'small muted' }, 'postingan')), h('div', {}, nFol, h('span', { class: 'small muted' }, 'pengikut')), h('div', {}, h('b', {}, String(u.following)), h('span', { class: 'small muted' }, 'mengikuti'))); };
  head();
  clear(box); put(box, crumbs({ label: 'Beranda', href: '#/' }, { label: 'Komunitas', href: '#/komunitas' }, { label: '@' + u.username }),
    h('div', { class: 'pcard' }, h('div', { class: 'pbanner', style: u.banner ? "background-image:url('" + u.banner + "')" : '' }),
      h('div', { class: 'pinfo' }, avatar(u, 'lg'), h('div', { class: 'txt' }, h('h1', { style: 'margin:.3rem 0 0;font-size:1.5rem' }, u.display_name, ' ', u.role === 'admin' ? h('span', { class: 'badge ok' }, 'Admin') : null), h('div', { class: 'muted small' }, '@' + u.username + ' · bergabung ' + new Date(u.joined_at.replace(' ', 'T') + 'Z').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })), u.bio ? h('p', { style: 'white-space:pre-wrap;overflow-wrap:anywhere;margin:.6rem 0 0' }, u.bio) : null, stats),
        u.is_me ? h('a', { class: 'btn ghost', href: '#/akun' }, 'Edit profil') : fol)),
    h('h2', {}, 'Postingan'), posts);
  load();
}
