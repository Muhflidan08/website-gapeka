import { api, send } from '../api.js';
import { h, put, clear, setTitle, skeleton, empty, errorBox, pager, crumbs, toast } from '../ui.js';
import { state, needLogin } from '../session.js';
import { postCard, avatar, profileHref } from '../social.js';
import { followButton, friendButton, peopleDialog } from '../people.js';
import { icon } from '../icons.js';
const iconChat = () => icon('chat', { size: 16 });

export default async function profile(main, username, alive) {
  const box = h('div', { class: 'wrap' }); put(main, box); put(box, skeleton(3));
  let u; try { u = await api('/users/' + encodeURIComponent(username)); } catch (e) { clear(box); put(box, h('div', { class: 'section' }, e.status === 404 ? h('div', { class: 'empty' }, h('h1', { text: 'Pengguna tidak ditemukan' }), h('a', { class: 'btn', href: '#/komunitas' }, 'Ke Komunitas')) : errorBox(e))); return; }
  if (!alive()) return; setTitle(u.display_name + ' (@' + u.username + ')');
  const posts = h('div', { class: 'feed', 'aria-live': 'polite' }); let page = 1;
  const stats = h('div', { class: 'pstats' });
  const head = () => {
    clear(stats);
    const stat = (n, label, kind) => kind
      ? h('button', { class: 'pstat-btn', type: 'button', title: 'Lihat ' + label, onclick: () => peopleDialog(label + ' @' + u.username, kind, u.username) },
        h('b', {}, String(n || 0)), h('span', { class: 'small muted' }, label))
      : h('div', { class: 'pstat-btn', style: 'cursor:default' }, h('b', {}, String(n || 0)), h('span', { class: 'small muted' }, label));
    put(stats, stat(u.posts, 'postingan', null), stat(u.followers, 'pengikut', 'followers'), stat(u.following, 'mengikuti', 'following'), stat(u.friends, 'teman', 'friends'));
  };
  head();

  // action area: friendship + follow
  const acts = h('div', { class: 'p-acts' });
  const reqWrap = h('div', {});
  const drawRequests = async () => {
    if (!u.is_me || !state.user) return;
    let r;
    try { r = await api('/friends/requests', { type: 'incoming', limit: 5 }); } catch { return; }
    if (!alive() || !r.items.length) return;
    const cards = h('div', { class: 'feed' });
    r.items.forEach((x) => {
      const row = h('div', { class: 'friend-req row between' },
        h('a', { class: 'row', href: profileHref(x), style: 'gap:.6rem;text-decoration:none;color:inherit' },
          avatar(x, 'sm'), h('div', {}, h('div', { style: 'font-weight:600' }, x.display_name), h('div', { class: 'small muted' }, '@' + x.username))));
      const btns = h('span', { class: 'friend-in' });
      const act = async (path, msg) => {
        try { await send('POST', '/friends/requests/' + encodeURIComponent(x.username) + '/' + path); toast(msg); row.remove(); u.friends++; head(); }
        catch (e) { toast(e.message); }
      };
      put(btns,
        h('button', { class: 'btn sm', type: 'button', onclick: () => act('accept', 'Pertemanan diterima') }, 'Terima'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => act('reject', 'Permintaan ditolak') }, 'Tolak'));
      put(row, btns); cards.append(row);
    });
    clear(reqWrap);
    put(reqWrap, h('section', { class: 'acct-card', style: 'margin-bottom:1rem' },
      h('h2', { style: 'margin:0 0 .2rem;font-size:1.08rem' }, 'Permintaan pertemanan'),
      h('p', { class: 'small muted', style: 'margin:0 0 .8rem' }, 'Terima atau tolak permintaan yang masuk. Daftar lengkap ada di halaman Akun.'),
      cards,
      r.total > r.items.length ? h('a', { class: 'btn ghost sm', href: '#/akun', style: 'margin-top:.7rem' }, 'Lihat semua (' + r.total + ')') : null));
  };
  const drawActs = () => {
    clear(acts);
    if (u.is_me) put(acts, h('a', { class: 'btn ghost', href: '#/akun' }, 'Edit profil'));
    else if (state.user) {
      put(acts, friendButton(u, { onChange: () => head() }), followButton(u, { onChange: (x) => { u.followers = x.followers; head(); } }));
      // Direct messaging is limited to accepted friends; the server enforces the same rule.
      const canMsg = u.friend_status === 'friends' && u.message_state !== 'blocked' && u.message_state !== 'blocked_by_them';
      if (canMsg) put(acts, h('a', { class: 'btn', href: '#/pesan/' + encodeURIComponent(u.username) }, iconChat(), ' Pesan'));
    }
    else put(acts, h('button', { class: 'btn', type: 'button', onclick: needLogin }, 'Tambah Teman'),
      h('button', { class: 'btn ghost', type: 'button', onclick: needLogin }, '+ Ikuti'));
  };
  drawActs();

  async function load() {
    clear(posts); put(posts, skeleton(2));
    try { const r = await api('/posts', { user: u.username, page, limit: 10 }); if (!alive()) return; clear(posts);
      if (!r.items.length) { put(posts, empty(u.is_me ? 'Anda belum membuat postingan.' : 'Belum ada postingan.', u.is_me ? h('a', { class: 'btn sm', href: '#/komunitas' }, 'Buat postingan') : null)); return; }
      r.items.forEach((p) => { const c = postCard(p, { onDeleted: () => { c.remove(); u.posts--; head(); } }); posts.append(c); });
      posts.append(pager(r, (n) => { page = n; load(); window.scrollTo(0, 0); }));
    } catch (e) { clear(posts); put(posts, errorBox(e, load)); }
  }
  // Same card structure as the Akun page: banner, avatar left, identity block, actions right.
  const headH = h('h1', { style: 'margin:.15rem 0 0' }, u.display_name, ' ', u.role === 'admin' ? h('span', { class: 'badge ok' }, 'Admin') : null);
  const headMeta = h('div', { class: 'muted small' }, '@' + u.username + ' · bergabung ' + new Date(u.joined_at.replace(' ', 'T') + 'Z').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }));
  clear(box); put(box, crumbs({ label: 'Beranda', href: '#/' }, { label: 'Komunitas', href: '#/komunitas' }, { label: '@' + u.username }),
    reqWrap,
    h('div', { class: 'pcard' }, h('div', { class: 'pbanner', style: u.banner ? "background-image:url('" + u.banner + "')" : '' }),
      h('div', { class: 'pinfo' }, avatar(u, 'lg'),
        h('div', { class: 'txt' }, headH, headMeta,
          u.bio ? h('p', { style: 'white-space:pre-wrap;overflow-wrap:anywhere;margin:.6rem 0 0' }, u.bio) : null, stats),
        acts)),
    h('h2', {}, 'Postingan'), posts);
  load();
  drawRequests();
}
