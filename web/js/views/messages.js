import { api, send } from '../api.js';
import { h, put, clear, setTitle, skeleton, empty, errorBox, pager, toast } from '../ui.js';
import { icon } from '../icons.js';
import { state, refreshUnread } from '../session.js';
import { avatar, profileHref, ago, fullDate, confirmDialog, reportDialog } from '../social.js';
// Direct messages (#/pesan and #/pesan/:username). One page renders both panes on desktop and
// switches between them on phones: the thread list and the open conversation.
export default async function messages(main, username, alive) {
  setTitle('Pesan');
  if (!state.user) { location.hash = '#/masuk?next=%2Fpesan'; return; }
  const wrap = h('div', { class: 'wrap dm-wrap' });
  put(main, wrap);
  if (username) await chat(wrap, decodeURIComponent(username), alive);
  else await inbox(wrap, alive);
}

// ---- inbox: list of conversations + "new message"
async function inbox(wrap, alive) {
  const list = h('div', { class: 'list dm-threads', 'aria-live': 'polite' });
  const picker = h('div', { class: 'dm-picker' });
  const openPicker = () => { picker.hidden = !picker.hidden; if (!picker.hidden) loadPicker(); };
  const newBtn = h('button', { class: 'btn dm-new', type: 'button', onclick: openPicker }, icon('plus', { size: 16 }), h('span', {}, 'Pesan baru'));
  // Header: title, one-line description, and the primary action. Spacing is set in CSS so the
  // button sits on the same baseline as the title on desktop and wraps cleanly on phones.
  const head = h('div', { class: 'dm-inbox-h' },
    h('div', { class: 'dm-inbox-txt' }, h('h1', {}, 'Pesan'), h('p', {}, 'Percakapan langsung dengan teman Anda.')),
    newBtn);
  // Search filters the already-loaded conversations (name, @username or last message) with no
  // extra request. The count in the section label reports both the total and the filtered number.
  const search = h('input', { type: 'search', class: 'dm-search', placeholder: 'Cari percakapan…', 'aria-label': 'Cari percakapan' });
  const searchBox = h('div', { class: 'dm-search-box' }, icon('search', { size: 16 }), search);
  const toolbar = h('div', { class: 'dm-toolbar' }, searchBox);
  const totalLabel = h('span', { class: 'dm-total' });
  const section = h('div', { class: 'dm-section' }, h('h2', {}, 'Terbaru'), totalLabel);
  put(wrap, head, picker, toolbar, section, list);
  picker.hidden = true; toolbar.hidden = true; section.hidden = true;

  async function loadPicker() {
    clear(picker); put(picker, skeleton(2));
    try {
      const r = await api('/messages/candidates'); if (!alive()) return; clear(picker);
      if (!r.items.length) { put(picker, h('p', { class: 'small muted', style: 'margin:.2rem 0' }, 'Belum ada teman yang bisa dikirimi pesan. Tambahkan teman dulu dari profil pengguna.')); return; }
      put(picker, h('div', { class: 'small muted', style: 'margin-bottom:.4rem' }, 'Pilih teman untuk memulai percakapan:'),
        h('div', { class: 'dm-cands' }, r.items.map((u) => h('a', { class: 'dm-cand', href: '#/pesan/' + encodeURIComponent(u.username) }, avatar(u, 'sm'), h('span', {}, u.display_name)))));
    } catch (e) { clear(picker); put(picker, errorBox(e, loadPicker)); }
  }

  // Entries back the client-side filter: the conversation payload plus its rendered card.
  let entries = [];
  const noMatch = h('div', { class: 'dm-nomatch', hidden: true }, 'Tidak ada percakapan yang cocok dengan pencarian.');

  function applyFilter() {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    entries.forEach(({ t, row }) => {
      const hay = t.user.display_name + ' ' + t.user.username + ' ' + t.last.body;
      const ok = !q || hay.includes(q);
      row.hidden = !ok;
      if (ok) shown++;
    });
    noMatch.hidden = !(q && entries.length && shown === 0);
    totalLabel.textContent = q ? shown + ' dari ' + entries.length + ' percakapan' : entries.length + ' percakapan';
  }
  search.addEventListener('input', applyFilter);

  async function load(silent = false) {
    if (!silent) { clear(list); put(list, skeleton(3)); }
    try {
      const r = await api('/messages/threads'); if (!alive()) return; clear(list);
      entries = [];
      if (!r.items.length) {
        toolbar.hidden = true; section.hidden = true;
        put(list, h('div', { class: 'dm-empty' },
          h('div', { class: 'dm-empty-ic' }, icon('chat', { size: 30 })),
          h('h2', {}, 'Belum ada percakapan'),
          h('p', {}, 'Mulai percakapan dengan teman Anda. Pesan baru akan muncul di sini.'),
          h('button', { class: 'btn ghost', type: 'button', onclick: openPicker }, icon('plus', { size: 16 }), h('span', {}, 'Pesan baru'))));
        return;
      }
      toolbar.hidden = false; section.hidden = false;
      r.items.forEach((t) => {
        const card = h(t.user_removed ? 'div' : 'a', {
          class: 'dm-thread' + (t.unread ? ' unread' : ''),
          href: t.user_removed ? null : '#/pesan/' + encodeURIComponent(t.user.username),
          title: t.user_removed ? 'Pengguna tidak lagi aktif' : t.last.body,
        },
          avatar(t.user, 'dm-av'),
          h('div', { class: 'dm-thread-body' },
            h('div', { class: 'dm-thread-name' }, t.user.display_name),
            h('p', { class: 'dm-preview' }, (t.last.mine ? 'Anda: ' : '') + t.last.body),
            t.blocked ? h('span', { class: 'badge fak' }, 'Diblokir') : t.blocked_by_them ? h('span', { class: 'badge fak' }, 'Tidak dapat membalas') : null),
          h('div', { class: 'dm-thread-side' },
            h('span', { class: 'dm-thread-time' }, ago(t.last.created_at)),
            t.unread ? h('span', { class: 'dm-badge', title: t.unread + ' pesan belum dibaca', 'aria-label': t.unread + ' pesan belum dibaca' }, String(t.unread)) : null));
        list.append(card);
        entries.push({ t, row: card });
      });
      list.append(noMatch);
      if (r.pages > 1) list.append(pager(r, (p) => { page = p; load(); window.scrollTo(0, 0); }));
      applyFilter();
    } catch (e) { clear(list); put(list, errorBox(e, load)); }
  }
  let page = 1;
  load();
  // Refresh the thread list quietly so a new message appears without a manual reload.
  const timer = setInterval(() => { if (!document.hidden && alive() && page === 1) load(true); }, 20000);
  addEventListener('hashchange', () => clearInterval(timer), { once: true });
}

// ---- one conversation
async function chat(wrap, username, alive) {
  // First load tells us who the peer is and whether we can reply.
  let head;
  try { head = await api('/messages/with/' + encodeURIComponent(username)); } catch (e) {
    if (!alive()) return;
    clear(wrap); put(wrap, e.status === 404 ? empty('Pengguna tidak ditemukan.', h('a', { class: 'btn ghost sm', href: '#/pesan' }, 'Kembali ke Pesan')) : errorBox(e));
    return;
  }
  if (!alive()) return;
  const u = head.user;
  setTitle('Pesan · ' + u.display_name);
  await send('POST', '/messages/with/' + encodeURIComponent(u.username) + '/read').catch(() => {});
  refreshUnread();

  const list = h('div', { class: 'dm-msgs', 'aria-live': 'polite' });
  const moreBtn = h('button', { class: 'btn ghost sm', type: 'button' }, 'Muat pesan sebelumnya');
  let oldest = head.oldest_id, canMore = head.more, state_ = head.state;
  const ta = h('textarea', { class: 'dm-input', placeholder: 'Tulis pesan…', maxlength: 2000, 'aria-label': 'Tulis pesan', rows: 1 });
  const sendBtn = h('button', { class: 'btn dm-send', type: 'button', 'aria-label': 'Kirim pesan' }, icon('send', { size: 17 }), h('span', {}, ' Kirim'));
  const err = h('div', { class: 'ferr', role: 'alert' });
  const form = h('form', { class: 'dm-form', onsubmit: (e) => { e.preventDefault(); submit(); } }, ta, sendBtn);
  const bar = h('div', { class: 'dm-bar' });
  const status = h('div', { class: 'dm-status' });

  const header = h('div', { class: 'dm-head' },
    h('a', { class: 'icon-btn dm-back', href: '#/pesan', 'aria-label': 'Kembali ke daftar pesan', title: 'Kembali ke daftar pesan' }, icon('back', { size: 18 })),
    h('a', { class: 'dm-peer', href: profileHref(u) }, avatar(u, 'sm'), h('div', { class: 'dm-peer-txt' }, h('strong', {}, u.display_name), h('div', { class: 'small muted' }, '@' + u.username))),
    h('div', { class: 'dm-tools' }, bar));

  clear(wrap);
  put(wrap, h('div', { class: 'dm-chat' }, header, (() => { const l = h('div', { class: 'dm-list' }); put(l, moreBtn, list); return l; })(), status, err, form));
  moreBtn.hidden = !canMore;

  // Toolbar (header ⋯ menu): relationship actions live in one tidy dropdown instead of
  // floating buttons that inflate the header. "Hapus obrolan" is destructive (red).
  function drawBar() {
    clear(bar);
    const items = [];
    if (state_ === 'blocked') {
      items.push(h('button', { type: 'button', onclick: async () => {
        closeMenu();
        try { await send('DELETE', '/messages/blocks/' + encodeURIComponent(u.username)); state_ = 'ok'; toast('Blokir dibuka'); drawBar(); drawStatus(); } catch (e) { toast(e.message); }
      } }, icon('block', { size: 15 }), h('span', {}, 'Buka blokir')));
    } else if (state_ !== 'blocked_by_them') {
      items.push(h('button', { type: 'button', onclick: async () => {
        closeMenu();
        if (!await confirmDialog('Blokir ' + u.display_name + '? Anda tidak akan menerima pesan darinya sampai blokir dibuka.', { danger: true, confirmText: 'Blokir', title: 'Blokir pengguna' })) return;
        try { await send('POST', '/messages/blocks/' + encodeURIComponent(u.username)); state_ = 'blocked'; toast('Pengguna diblokir'); drawBar(); drawStatus(); } catch (e) { toast(e.message); }
      } }, icon('block', { size: 15 }), h('span', {}, 'Blokir pengguna')));
    }
    items.push(h('button', { class: 'danger-item', type: 'button', title: 'Hapus percakapan dari daftar Anda', onclick: () => { closeMenu(); removeThread(); } },
      icon('trash', { size: 15 }), h('span', {}, 'Hapus obrolan')));

    const menuEl = h('div', { class: 'dm-menu' }, items);
    const menu = h('details', { class: 'dm-more' },
      h('summary', { class: 'icon-btn dm-menu-btn', 'aria-label': 'Opsi percakapan', title: 'Opsi percakapan' }, icon('more', { size: 18 })),
      menuEl);
    const closeMenu = () => { menu.open = false; };
    // Choosing an item closes the menu behind the modal/confirm that follows.
    menuEl.addEventListener('click', () => { menu.open = false; });
    put(bar, menu);
  }
  function drawStatus() {
    clear(status);
    if (state_ === 'ok') { form.hidden = false; return; }
    form.hidden = true;
    const msg = state_ === 'blocked_by_them' ? 'Anda tidak dapat mengirim pesan ke ' + u.display_name + ' saat ini.'
      : state_ === 'blocked' ? 'Anda memblokir ' + u.display_name + '. Buka blokir untuk melanjutkan percakapan.'
      : 'Anda hanya dapat mengirim pesan kepada teman.';
    put(status, h('div', { class: 'dm-notice' }, msg, state_ === 'not_friends' ? h('a', { href: profileHref(u), style: 'margin-left:.35rem' }, 'Buka profil') : null));
  }

  async function removeThread() {
    if (!await confirmDialog('Hapus seluruh percakapan ini dari daftar Anda? Pesan terhapus untuk Anda saja, bukan untuk ' + u.display_name + '.', { danger: true, confirmText: 'Hapus percakapan', title: 'Hapus percakapan' })) return;
    try { await send('DELETE', '/messages/with/' + encodeURIComponent(u.username)); toast('Percakapan dihapus'); location.hash = '#/pesan'; } catch (e) { toast(e.message); }
  }

  // Render a message bubble. Mine gets edit/delete; the peer's gets report.
  // `fresh` marks a just-sent/received message so only it animates in, not the whole history.
  function bubble(m, fresh = false) {
    const actions = h('div', { class: 'dm-acts' });
    const menuEl = h('div', { class: 'dm-msg-menu' }, m.mine ? [
      h('button', { type: 'button', onclick: () => { menu.open = false; startEdit(m); } }, icon('pencil', { size: 14 }), h('span', {}, 'Edit pesan')),
      h('button', { type: 'button', onclick: () => { menu.open = false; removeMine(m); } }, icon('trash', { size: 14 }), h('span', {}, 'Hapus untuk saya')),
      h('button', { class: 'danger-item', type: 'button', onclick: () => { menu.open = false; removeAll(m); } }, icon('trash', { size: 14 }), h('span', {}, 'Hapus untuk semua')),
    ] : [
      h('button', { type: 'button', onclick: () => { menu.open = false; reportDialog('message', m.id); } }, icon('flag', { size: 14 }), h('span', {}, 'Laporkan pesan')),
    ]);
    const menu = h('details', { class: 'dm-more dm-msg-more' },
      h('summary', { class: 'dm-msg-menu-btn', 'aria-label': 'Opsi pesan', title: 'Opsi pesan' }, icon('more', { size: 16 })),
      menuEl);
    // Flip the dropdown upward when the bubble sits near the bottom of the scrolling area
    // (the list clips its overflow, so compared against the list box, not the window).
    menu.addEventListener('toggle', () => {
      if (!menu.open) return;
      menuEl.classList.remove('up');
      const btn = menu.getBoundingClientRect();
      const box = list.parentNode.getBoundingClientRect();
      const mh = menuEl.offsetHeight || 0;
      if (btn.bottom + mh + 8 > box.bottom && btn.top - mh - 8 > box.top) menuEl.classList.add('up');
    });
    menuEl.addEventListener('click', () => { menu.open = false; });
    actions.append(menu);
    const body = h('span', { class: 'dm-text' }, m.body);
    const edited = m.edited
      ? h('span', { class: 'dm-edited', title: m.edited_at ? 'Diedit ' + fullDate(m.edited_at) : 'Sudah diedit' }, ' · diedit')
      : null;
    const time = h('div', { class: 'dm-time', title: fullDate(m.created_at) },
      ago(m.created_at), m.mine ? ' · ' + (m.read ? 'dibaca' : 'terkirim') : '', edited);
    return h('div', { class: 'dm-msg' + (m.mine ? ' mine' : '') + (fresh ? ' fresh' : ''), 'data-id': m.id },
      h('div', { class: 'dm-bubble' }, body, time),
      actions);
  }
  // Inline edit: swap the bubble text for a textarea + Save/Cancel, without losing scroll position.
  function startEdit(m) {
    const node = list.querySelector('.dm-msg[data-id="' + m.id + '"]');
    if (!node) return;
    node.classList.add('dm-editing');   // keep the ⋯ control visible while editing
    const bubbleEl = node.querySelector('.dm-bubble');
    const ta = h('textarea', { class: 'dm-input', maxlength: 2000, 'aria-label': 'Edit pesan', rows: 1 }, m.body);
    const err = h('div', { class: 'ferr', role: 'alert' });
    const save = h('button', { class: 'btn sm', type: 'button' }, 'Simpan');
    const cancel = h('button', { class: 'btn ghost sm', type: 'button' }, 'Batal');
    const box = h('div', { class: 'dm-edit' }, ta, h('div', { class: 'row', style: 'gap:.4rem;margin-top:.35rem' }, save, cancel, h('span', { class: 'grow' })), err);
    clear(bubbleEl);
    put(bubbleEl, box);
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; });
    const abort = () => { node.classList.remove('dm-editing'); clear(bubbleEl); put(bubbleEl, h('span', { class: 'dm-text' }, m.body), h('div', { class: 'dm-time', title: fullDate(m.created_at) }, ago(m.created_at), m.mine ? ' · ' + (m.read ? 'dibaca' : 'terkirim') : '', m.edited ? h('span', { class: 'dm-edited', title: m.edited_at ? 'Diedit ' + fullDate(m.edited_at) : 'Sudah diedit' }, ' · diedit') : null)); };
    cancel.addEventListener('click', abort);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') abort(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(); } });
    async function commit() {
      const body = ta.value.trim();
      if (!body) { err.textContent = 'Pesan tidak boleh kosong.'; return; }
      if (body === m.body) { abort(); return; }
      save.disabled = true;
      try {
        const r = await send('PATCH', '/messages/' + m.id, { body });
        m.body = r.body; m.edited = true; m.edited_at = r.edited_at;
        abort();
        toast('Pesan diperbarui');
      } catch (e) { err.textContent = e.message; save.disabled = false; }
    }
    save.addEventListener('click', commit);
  }
  async function removeMine(m) {
    if (!await confirmDialog('Hapus pesan ini dari sisi Anda? Pesan tetap ada untuk ' + u.display_name + '.', { danger: true, confirmText: 'Hapus', title: 'Hapus pesan' })) return;
    try { await send('DELETE', '/messages/' + m.id); dropMessage(m.id); toast('Pesan dihapus'); } catch (e) { toast(e.message); }
  }
  async function removeAll(m) {
    if (!await confirmDialog('Hapus pesan ini untuk semua orang? ' + u.display_name + ' juga tidak akan melihatnya lagi.', { danger: true, confirmText: 'Hapus untuk semua', title: 'Hapus untuk semua' })) return;
    try { await send('DELETE', '/messages/' + m.id + '?scope=all'); dropMessage(m.id); toast('Pesan dihapus untuk semua'); } catch (e) { toast(e.message); }
  }
  const dropMessage = (id) => { const n = list.querySelector('.dm-msg[data-id="' + id + '"]'); if (n) n.remove(); };
  function draw(msgs) {
    clear(list);
    if (!msgs.length) { put(list, h('div', { class: 'empty', style: 'padding:1rem' }, h('p', { style: 'margin:0' }, 'Belum ada pesan. Sapa ' + u.display_name + ' dengan sopan.'))); return; }
    msgs.forEach((m) => list.append(bubble(m)));
    scrollBottom();
  }
  const scrollBottom = () => { try { list.parentNode.scrollTop = list.parentNode.scrollHeight; } catch { /* ignore */ } };

  draw(head.items);
  drawBar(); drawStatus();

  let newest = head.newest_id;
  async function loadMore() {
    moreBtn.disabled = true;
    try {
      const r = await api('/messages/with/' + encodeURIComponent(u.username), { before: oldest, limit: 30 });
      if (!alive()) return;
      if (r.items.length) {
        oldest = r.oldest_id; canMore = r.more; moreBtn.hidden = !canMore;
        const frag = document.createDocumentFragment();
        r.items.forEach((m) => frag.append(bubble(m)));
        list.prepend(frag);
      } else { canMore = false; moreBtn.hidden = true; }
    } catch (e) { toast(e.message); } finally { moreBtn.disabled = false; }
  }
  moreBtn.addEventListener('click', loadMore);

  // Poll for new messages while this chat is open: appended without disturbing scroll position
  // unless the reader was already at the bottom.
  const nearBottom = () => { const l = list.parentNode; return l.scrollHeight - l.scrollTop - l.clientHeight < 80; };
  async function poll() {
    if (document.hidden || !alive()) return;
    try {
      const r = await api('/messages/with/' + encodeURIComponent(u.username), { limit: 30 });
      if (!alive() || !r.items.length) return;
      const fresh = r.items.filter((m) => m.id > (newest || 0));
      if (!fresh.length) return;
      newest = r.newest_id;
      const atBottom = nearBottom();
      fresh.forEach((m) => list.append(bubble(m, true)));
      if (atBottom) scrollBottom();
      await send('POST', '/messages/with/' + encodeURIComponent(u.username) + '/read').catch(() => {});
      refreshUnread();
    } catch { /* polling is best-effort */ }
  }
  const pollTimer = setInterval(poll, 8000);
  addEventListener('hashchange', () => clearInterval(pollTimer), { once: true });

  async function submit() {
    const body = ta.value.trim();
    if (!body) return;
    err.textContent = ''; sendBtn.disabled = true;
    try {
      const r = await send('POST', '/messages/with/' + encodeURIComponent(u.username), { body });
      const m = { id: r.id, body, mine: true, read: false, created_at: r.created_at };
      list.querySelector('.empty')?.remove();
      list.append(bubble(m, true)); newest = m.id; scrollBottom();
      ta.value = ''; ta.style.height = '';
    } catch (e) { err.textContent = e.message; } finally { sendBtn.disabled = false; ta.focus(); }
  }
  // Enter sends, Shift+Enter adds a newline; the textarea grows to a small cap.
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } });
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; });
  ta.focus();
}
