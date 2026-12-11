import { api, cached } from '../api.js';
import { h, put, clear, debounce, setTitle, skeleton, empty, errorBox, pager, readQuery, writeQuery } from '../ui.js';
import { state } from '../session.js';
import { postCard, composer, avatar, profileHref } from '../social.js';
import { userCard } from '../people.js';
import { fieldPulseCard } from '../fieldreport.js';

export default async function community(main, _p, alive) {
  setTitle('Komunitas');
  const KEYS = ['feed', 'q', 'category', 'tag', 'page', 'tab', 'train'];
  const st = { ...Object.fromEntries(KEYS.map((k) => [k, ''])), ...readQuery() }; st.page = +st.page || 1; st.feed ||= 'latest'; st.tab = st.tab === 'users' ? 'users' : 'posts';
  if (st.q.trim().startsWith('@')) st.tab = 'users';
  const opts = await cached('/posts/meta/options'); if (!alive()) return;
  const feedEl = h('div', { class: 'feed', 'aria-live': 'polite' }), side = h('aside', { class: 'side', 'aria-label': 'Info komunitas' }), compSlot = h('div', {});
  const sync = () => writeQuery('/komunitas', Object.fromEntries(KEYS.map((k) => [k, (k === 'page' && st.page === 1) || (k === 'feed' && st.feed === 'latest') || (k === 'tab' && st.tab === 'posts') ? '' : st[k]])));
  const FEEDS = [['latest', 'Terbaru'], ['popular', 'Populer'], ['following', 'Diikuti'], ['saved', 'Tersimpan']];
  const tabs = h('div', { class: 'tabs', role: 'tablist', style: 'margin-top:0' }, FEEDS.map(([k, l]) => h('button', { role: 'tab', 'data-k': k, 'aria-selected': String(st.feed === k), onclick: () => { st.feed = k; st.page = 1; tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.k === k))); load(); } }, l)));
  const q = h('input', { type: 'search', value: st.q, placeholder: 'Cari postingan, #hashtag, atau pengguna…', 'aria-label': 'Cari postingan atau pengguna', oninput: debounce((e) => { st.q = e.target.value.trim(); st.page = 1; if (st.q.startsWith('@')) setMode('users', false); load(); }, 350) });
  // Search scope: posts vs people.
  const modeBar = h('div', { class: 'people-tabs', role: 'group', 'aria-label': 'Jenis pencarian' });
  const setMode = (m, reload = true) => {
    st.tab = m; st.page = 1;
    modeBar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === m)));
    if (reload) load();
  };
  put(modeBar, [['posts', 'Postingan'], ['users', 'Pengguna']].map(([m, l]) => h('button', { type: 'button', 'data-m': m, 'aria-pressed': String(st.tab === m), onclick: () => setMode(m) }, l)));
  const cat = h('select', { 'aria-label': 'Kategori diskusi', onchange: (e) => { st.category = e.target.value; st.page = 1; load(); } }, h('option', { value: '' }, 'Semua kategori'), Object.entries(opts.categories).map(([k, v]) => h('option', { value: k, selected: st.category === k }, v)));
  const tagBar = h('div', {});
  const drawTag = () => { clear(tagBar); if (st.tag) put(tagBar, h('span', { class: 'badge cat' }, '#' + st.tag + ' ', h('button', { class: 'pbtn', style: 'padding:0 .2rem', 'aria-label': 'Hapus filter hashtag', onclick: () => { st.tag = ''; st.page = 1; load(); } }, '×'))); };
  const trainBar = h('div', {}); let trainLabel = '';
  const drawTrain = () => {
    clear(trainBar);
    if (!st.train) return;
    put(trainBar, h('span', { class: 'badge cat' }, '🚆 ' + (trainLabel || 'Diskusi KA') + ' ', h('button', { class: 'pbtn', style: 'padding:0 .2rem', 'aria-label': 'Hapus filter KA', onclick: () => { st.train = ''; st.page = 1; load(); } }, '×')));
  };
  if (st.train) api('/trains/' + encodeURIComponent(st.train)).then((t) => { trainLabel = 'KA ' + t.no + ' ' + t.name; if (alive()) drawTrain(); }).catch(() => {});
  const drawComposer = () => { clear(compSlot); put(compSlot, composer(() => { st.feed = 'latest'; st.page = 1; tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.k === 'latest'))); load(); loadSide(); })); };
  put(main, h('div', { class: 'wrap' }, h('div', { class: 'page-h' }, h('h1', {}, 'Komunitas Pecinta Kereta Api'), h('p', { class: 'muted small' }, 'Bagikan foto, tanya jadwal, dan berdiskusi dengan sesama pecinta kereta api.')),
    h('div', { class: 'comm' }, h('div', {}, compSlot, tabs, h('div', { class: 'row wrap-r', style: 'margin:.8rem 0' }, h('div', { class: 'grow' }, q), cat), modeBar, tagBar, trainBar, feedEl), side)));
  drawComposer();
  setMode(st.tab, false);
  let seq = 0;
  async function load() {
    const my = ++seq; sync(); drawTag(); drawTrain(); clear(feedEl);
    if (st.tab === 'users') return loadUsers(my);
    put(feedEl, skeleton(3));
    if ((st.feed === 'following' || st.feed === 'saved') && !state.user) { clear(feedEl); put(feedEl, empty('Masuk untuk melihat ' + (st.feed === 'saved' ? 'postingan tersimpan' : 'postingan dari akun yang Anda ikuti') + '.', h('a', { class: 'btn sm', href: '#/masuk?next=%2Fkomunitas' }, 'Masuk'))); return; }
    try {
      const r = await api('/posts', { feed: st.feed, q: st.q, category: st.category, tag: st.tag, train: st.train, page: st.page, limit: 10 });
      if (my !== seq || !alive()) return; clear(feedEl);
      if (!r.items.length) {
        const msg = st.feed === 'following' ? 'Belum ada postingan dari akun yang Anda ikuti.' : st.feed === 'saved' ? 'Belum ada postingan tersimpan.' : 'Belum ada postingan yang cocok dengan pencarian Anda.';
        put(feedEl, h('div', { class: 'empty', style: 'padding:2.6rem 1.2rem' },
          h('div', { style: 'width:52px;height:52px;border-radius:16px;display:grid;place-items:center;margin:0 auto .9rem;background:var(--primary-soft);color:var(--primary);font-size:1.4rem' }, '🚉'),
          h('h3', { style: 'margin:0 0 .3rem' }, 'Belum ada postingan'),
          h('p', { class: 'muted small', style: 'margin:0 0 1rem' }, msg),
          st.feed === 'following' || st.feed === 'saved' ? null : h('a', { class: 'btn sm', href: '#/komunitas' }, 'Mulai diskusi')));
        if (st.feed === 'following') loadSuggestions(feedEl);
        return;
      }
      r.items.forEach((p) => { const c = postCard(p, { onDeleted: () => { c.remove(); loadSide(); } }); feedEl.append(c); });
      feedEl.append(pager(r, (n) => { st.page = n; load(); window.scrollTo(0, 0); }));
    } catch (e) { if (my === seq) { clear(feedEl); put(feedEl, errorBox(e, load)); } }
  }
  // People search results.
  async function loadUsers(my) {
    put(feedEl, skeleton(3));
    const qv = st.q.trim();
    if (qv.replace(/^@/, '').length < 2) {
      if (my !== seq || !alive()) return;
      clear(feedEl); put(feedEl, empty('Ketik minimal 2 huruf nama atau @username untuk mencari pengguna.'));
      loadSuggestions(feedEl);
      return;
    }
    try {
      const r = await api('/users/search', { q: qv, page: st.page, limit: 10 });
      if (my !== seq || !alive()) return; clear(feedEl);
      if (!r.items.length) { put(feedEl, empty('Tidak ada pengguna yang cocok dengan “' + qv + '”.')); return; }
      const list = h('div', { class: 'feed' });
      r.items.forEach((u) => put(list, userCard(u)));
      put(feedEl, list);
      if (r.pages > 1) put(feedEl, pager(r, (n) => { st.page = n; load(); window.scrollTo(0, 0); }));
    } catch (e) { if (my === seq) { clear(feedEl); put(feedEl, errorBox(e, load)); } }
  }
  // Suggested active users (used when a feed is empty or before typing).
  async function loadSuggestions(container) {
    const slot = h('div', { style: 'margin-top:1.2rem' });
    put(container, slot);
    try {
      const r = await api('/users/suggestions', { limit: 6 });
      if (!alive()) return;
      const items = (r.items || []).filter((u) => !u.is_me).slice(0, 4);
      if (!items.length) return;
      clear(slot);
      put(slot, h('h3', { style: 'margin:0 0 .6rem;font-size:.95rem' }, 'Rekomendasi pengguna untuk diikuti'),
        h('div', { class: 'feed' }, items.map((u) => userCard(u, { showStats: true }))));
    } catch { /* suggestions are optional */ }
  }
  async function loadSide() {
    try {
      const [act, tags] = await Promise.all([api('/users/active', { limit: 6 }), api('/posts/tags/trending')]); if (!alive()) return; clear(side);
      put(side, h('div', { class: 'card' }, h('h3', {}, 'Pengguna aktif'), act.length ? act.map((u) => h('div', { class: 'mini' }, avatar(u, 'sm'), h('div', {}, h('a', { href: profileHref(u) }, u.display_name), h('div', { class: 'small muted' }, u.posts + ' postingan · ' + u.comments + ' komentar (30 hari)')))) : h('p', { class: 'small muted' }, 'Belum ada aktivitas.')),
        h('div', { class: 'card' }, h('h3', {}, 'Hashtag populer'), tags.length ? h('div', { class: 'chips' }, tags.map((t) => h('a', { class: 'badge', href: '#/komunitas?tag=' + encodeURIComponent(t.tag), onclick: (e) => { e.preventDefault(); st.tag = t.tag; st.page = 1; load(); } }, '#' + t.tag + ' · ' + t.n))) : h('p', { class: 'small muted' }, 'Belum ada hashtag.')),
        h('div', { class: 'card' }, h('h3', {}, 'Aturan singkat'), h('ul', { class: 'small muted', style: 'margin:0;padding-left:1.1rem' }, h('li', {}, 'Hormati sesama anggota.'), h('li', {}, 'Dilarang spam, SARA, dan konten tidak pantas.'), h('li', {}, 'Jangan bagikan data pribadi orang lain.'), h('li', {}, 'Gunakan tombol Laporkan bila menemukan pelanggaran.'))));
      fieldPulseCard({ limit: 6 }).then((c) => { if (alive()) side.append(c); });
    } catch { /* sidebar is optional */ }
  }
  load(); loadSide();
}
