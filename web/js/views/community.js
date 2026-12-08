import { api, cached } from '../api.js';
import { h, put, clear, debounce, setTitle, skeleton, empty, errorBox, pager, readQuery, writeQuery } from '../ui.js';
import { state } from '../session.js';
import { postCard, composer, avatar, profileHref } from '../social.js';
export default async function community(main, _p, alive) {
  setTitle('Komunitas');
  const KEYS = ['feed', 'q', 'category', 'tag', 'page'];
  const st = { ...Object.fromEntries(KEYS.map((k) => [k, ''])), ...readQuery() }; st.page = +st.page || 1; st.feed ||= 'latest';
  const opts = await cached('/posts/meta/options'); if (!alive()) return;
  const feedEl = h('div', { class: 'feed', 'aria-live': 'polite' }), side = h('aside', { class: 'side', 'aria-label': 'Info komunitas' }), compSlot = h('div', {});
  const sync = () => writeQuery('/komunitas', Object.fromEntries(KEYS.map((k) => [k, (k === 'page' && st.page === 1) || (k === 'feed' && st.feed === 'latest') ? '' : st[k]])));
  const FEEDS = [['latest', 'Terbaru'], ['popular', 'Populer'], ['following', 'Diikuti'], ['saved', 'Tersimpan']];
  const tabs = h('div', { class: 'tabs', role: 'tablist', style: 'margin-top:0' }, FEEDS.map(([k, l]) => h('button', { role: 'tab', 'data-k': k, 'aria-selected': String(st.feed === k), onclick: () => { st.feed = k; st.page = 1; tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.k === k))); load(); } }, l)));
  const q = h('input', { type: 'search', value: st.q, placeholder: 'Cari postingan, #hashtag, atau pengguna…', 'aria-label': 'Cari postingan', oninput: debounce((e) => { st.q = e.target.value.trim(); st.page = 1; load(); }, 350) });
  const cat = h('select', { 'aria-label': 'Kategori diskusi', onchange: (e) => { st.category = e.target.value; st.page = 1; load(); } }, h('option', { value: '' }, 'Semua kategori'), Object.entries(opts.categories).map(([k, v]) => h('option', { value: k, selected: st.category === k }, v)));
  const tagBar = h('div', {});
  const drawTag = () => { clear(tagBar); if (st.tag) put(tagBar, h('span', { class: 'badge cat' }, '#' + st.tag + ' ', h('button', { class: 'pbtn', style: 'padding:0 .2rem', 'aria-label': 'Hapus filter hashtag', onclick: () => { st.tag = ''; st.page = 1; load(); } }, '×'))); };
  const drawComposer = () => { clear(compSlot); put(compSlot, composer(() => { st.feed = 'latest'; st.page = 1; tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.k === 'latest'))); load(); loadSide(); })); };
  put(main, h('div', { class: 'wrap' }, h('div', { class: 'page-h' }, h('h1', {}, 'Komunitas Pecinta Kereta Api'), h('p', { class: 'muted small' }, 'Bagikan foto, tanya jadwal, dan berdiskusi dengan sesama pecinta kereta api.')),
    h('div', { class: 'comm' }, h('div', {}, compSlot, tabs, h('div', { class: 'row wrap-r', style: 'margin:.8rem 0' }, h('div', { class: 'grow' }, q), cat), tagBar, feedEl), side)));
  drawComposer();
  let seq = 0;
  async function load() {
    const my = ++seq; sync(); drawTag(); clear(feedEl); put(feedEl, skeleton(3));
    if ((st.feed === 'following' || st.feed === 'saved') && !state.user) { clear(feedEl); put(feedEl, empty('Masuk untuk melihat ' + (st.feed === 'saved' ? 'postingan tersimpan' : 'postingan dari akun yang Anda ikuti') + '.', h('a', { class: 'btn sm', href: '#/masuk?next=%2Fkomunitas' }, 'Masuk'))); return; }
    try {
      const r = await api('/posts', { feed: st.feed, q: st.q, category: st.category, tag: st.tag, page: st.page, limit: 10 });
      if (my !== seq || !alive()) return; clear(feedEl);
      if (!r.items.length) {
        const msg = st.feed === 'following' ? 'Belum ada postingan dari akun yang Anda ikuti.' : st.feed === 'saved' ? 'Belum ada postingan tersimpan.' : 'Belum ada postingan yang cocok dengan pencarian Anda.';
        put(feedEl, h('div', { class: 'empty', style: 'padding:2.6rem 1.2rem' },
          h('div', { style: 'width:52px;height:52px;border-radius:16px;display:grid;place-items:center;margin:0 auto .9rem;background:var(--primary-soft);color:var(--primary);font-size:1.4rem' }, '🚉'),
          h('h3', { style: 'margin:0 0 .3rem' }, 'Belum ada postingan'),
          h('p', { class: 'muted small', style: 'margin:0 0 1rem' }, msg),
          st.feed === 'following' || st.feed === 'saved' ? null : h('a', { class: 'btn sm', href: '#/komunitas' }, 'Mulai diskusi')));
        return;
      }
      r.items.forEach((p) => { const c = postCard(p, { onDeleted: () => { c.remove(); loadSide(); } }); feedEl.append(c); });
      feedEl.append(pager(r, (n) => { st.page = n; load(); window.scrollTo(0, 0); }));
    } catch (e) { if (my === seq) { clear(feedEl); put(feedEl, errorBox(e, load)); } }
  }
  async function loadSide() {
    try {
      const [act, tags] = await Promise.all([api('/users/active', { limit: 6 }), api('/posts/tags/trending')]); if (!alive()) return; clear(side);
      put(side, h('div', { class: 'card' }, h('h3', {}, 'Pengguna aktif'), act.length ? act.map((u) => h('div', { class: 'mini' }, avatar(u, 'sm'), h('div', {}, h('a', { href: profileHref(u) }, u.display_name), h('div', { class: 'small muted' }, u.posts + ' postingan · ' + u.comments + ' komentar (30 hari)')))) : h('p', { class: 'small muted' }, 'Belum ada aktivitas.')),
        h('div', { class: 'card' }, h('h3', {}, 'Hashtag populer'), tags.length ? h('div', { class: 'chips' }, tags.map((t) => h('a', { class: 'badge', href: '#/komunitas?tag=' + encodeURIComponent(t.tag), onclick: (e) => { e.preventDefault(); st.tag = t.tag; st.page = 1; load(); } }, '#' + t.tag + ' · ' + t.n))) : h('p', { class: 'small muted' }, 'Belum ada hashtag.')),
        h('div', { class: 'card' }, h('h3', {}, 'Aturan singkat'), h('ul', { class: 'small muted', style: 'margin:0;padding-left:1.1rem' }, h('li', {}, 'Hormati sesama anggota.'), h('li', {}, 'Dilarang spam, SARA, dan konten tidak pantas.'), h('li', {}, 'Jangan bagikan data pribadi orang lain.'), h('li', {}, 'Gunakan tombol Laporkan bila menemukan pelanggaran.'))));
    } catch { /* sidebar is optional */ }
  }
  load(); loadSide();
}
