import { api, send } from '../api.js';
import { h, put, clear, setTitle, skeleton, errorBox, crumbs, toast } from '../ui.js';
import { state, needLogin } from '../session.js';
import { postCard, avatar, profileHref, ago, fullDate, confirmDialog, reportDialog } from '../social.js';
export default async function post(main, id, alive) {
  const box = h('div', { class: 'wrap', style: 'max-width:760px' }); put(main, box); put(box, skeleton(3));
  let p; try { p = await api('/posts/' + encodeURIComponent(id)); } catch (e) { clear(box); put(box, h('div', { class: 'section' }, e.status === 404 ? h('div', { class: 'empty' }, h('h1', { text: 'Postingan tidak ditemukan' }), h('p', { class: 'muted', text: 'Postingan mungkin sudah dihapus.' }), h('a', { class: 'btn', href: '#/komunitas' }, 'Ke Komunitas')) : errorBox(e))); return; }
  if (!alive()) return; setTitle('Postingan ' + p.author.display_name);
  const list = h('div', { 'aria-live': 'polite' }), head = h('h2', {}, 'Komentar');
  const card = postCard(p, { detail: true, onDeleted: () => { toast('Postingan dihapus'); location.hash = '#/komunitas'; } });
  async function loadComments() {
    let r; try { r = await api('/posts/' + p.id + '/comments'); } catch (e) { clear(list); put(list, errorBox(e, loadComments)); return; }
    if (!alive()) return; clear(list); head.textContent = 'Komentar (' + r.total + ')';
    if (!r.items.length) put(list, h('p', { class: 'muted' }, 'Belum ada komentar. Jadilah yang pertama!'));
    r.items.forEach((c) => { put(list, comment(c, false)); c.replies.forEach((x) => put(list, comment(x, true, c.id))); });
  }
  function replyForm(parentId, after) {
    const ta = h('textarea', { class: 'ta', maxlength: 500, placeholder: 'Tulis balasan…', 'aria-label': 'Balasan', style: 'min-height:60px' }); const err = h('div', { class: 'ferr', role: 'alert' });
    const f = h('form', { style: 'display:grid;gap:.4rem;margin:.3rem 0', novalidate: true, onsubmit: async (e) => { e.preventDefault(); err.textContent = ''; try { await send('POST', '/posts/' + p.id + '/comments', { body: ta.value, parent_id: parentId }); p.comments++; await loadComments(); } catch (x) { err.textContent = x.message; } } },
      ta, err, h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'submit' }, 'Kirim'), h('button', { class: 'btn ghost sm', type: 'button', onclick: after }, 'Batal'))); setTimeout(() => ta.focus(), 0); return f;
  }
  function comment(c, isReply, rootId) {
    const row = h('div', { class: 'cm' + (isReply ? ' rep' : '') }, h('a', { href: profileHref(c.author) }, avatar(c.author, 'sm')));
    const body = h('div', {}); const bub = h('div', { class: 'bub' });
    const draw = () => {
      clear(bub); put(bub, h('a', { href: profileHref(c.author), style: 'font-weight:600;color:var(--text);text-decoration:none' }, c.author.display_name), ' ', h('span', { class: 'small muted', title: fullDate(c.created_at) }, ago(c.created_at) + (c.edited ? ' · diedit' : '')), h('div', { style: 'margin-top:.15rem' }, c.removed ? h('span', { class: 'gone' }, 'Komentar ini telah dihapus' + (c.removed_by ? ' oleh ' + c.removed_by : '') + '.') : c.body));
    };
    draw(); const acts = h('div', { class: 'acts' }); const slot = h('div', {});
    if (!c.removed) {
      const likeBtn = h('button', { class: 'pbtn like', type: 'button', 'aria-pressed': String(!!c.liked), 'aria-label': (c.liked ? 'Batal menyukai' : 'Sukai') + ' komentar' });
      const paint = () => { likeBtn.textContent = (c.liked ? '♥' : '♡') + ' ' + (c.likes || 0); };
      paint();
      likeBtn.onclick = async () => {
        if (!state.user) return needLogin();
        const wasLiked = c.liked; c.liked = !wasLiked; c.likes = Math.max(0, (c.likes || 0) + (wasLiked ? -1 : 1));
        likeBtn.setAttribute('aria-pressed', String(c.liked)); paint();
        try { const r = await send(wasLiked ? 'DELETE' : 'PUT', '/comments/' + c.id + '/like'); c.liked = r.liked; c.likes = r.likes; likeBtn.setAttribute('aria-pressed', String(r.liked)); paint(); }
        catch (x) { c.liked = wasLiked; c.likes = Math.max(0, (c.likes || 0) + (wasLiked ? 1 : -1)); likeBtn.setAttribute('aria-pressed', String(c.liked)); paint(); toast(x.message); }
      };
      put(acts, likeBtn);
      put(acts, h('button', { class: 'pbtn', type: 'button', onclick: () => { if (!state.user) return needLogin(); clear(slot); put(slot, replyForm(rootId || c.id, () => clear(slot))); } }, 'Balas'));
      if (c.mine) put(acts, h('button', { class: 'pbtn', type: 'button', onclick: () => {
        const ta = h('textarea', { class: 'ta', maxlength: 500, 'aria-label': 'Edit komentar', style: 'min-height:60px' }); ta.value = c.body; const err = h('div', { class: 'ferr', role: 'alert' });
        clear(slot); put(slot, h('div', { style: 'display:grid;gap:.4rem;margin:.3rem 0' }, ta, err, h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: async () => { try { const r = await send('PATCH', '/comments/' + c.id, { body: ta.value }); c.body = r.body; c.edited = true; clear(slot); draw(); } catch (x) { err.textContent = x.message; } } }, 'Simpan'), h('button', { class: 'btn ghost sm', type: 'button', onclick: () => clear(slot) }, 'Batal')))); ta.focus(); } }, 'Edit'));
      if (c.can_delete) put(acts, h('button', { class: 'pbtn', type: 'button', onclick: async () => { if (await confirmDialog('Hapus komentar ini?', { danger: true, confirmText: 'Hapus', title: 'Hapus komentar' })) { try { await send('DELETE', '/comments/' + c.id); p.comments--; await loadComments(); } catch (x) { toast(x.message); } } } }, 'Hapus'));
      if (!c.mine) put(acts, h('button', { class: 'pbtn', type: 'button', onclick: () => reportDialog('comment', c.id) }, 'Laporkan'));
    }
    put(body, bub, acts, slot); put(row, body); return row;
  }
  const form = !state.user ? h('p', { class: 'muted' }, h('a', { href: '#/masuk?next=' + encodeURIComponent('/post/' + p.id) }, 'Masuk'), ' untuk ikut berkomentar.') : (() => {
    const ta = h('textarea', { class: 'ta', maxlength: 500, placeholder: 'Tulis komentar…', 'aria-label': 'Komentar' }); const err = h('div', { class: 'ferr', role: 'alert' }); const btn = h('button', { class: 'btn', type: 'submit' }, 'Kirim');
    return h('form', { style: 'display:grid;gap:.5rem;margin-bottom:1rem', novalidate: true, onsubmit: async (e) => { e.preventDefault(); err.textContent = ''; btn.disabled = true; try { await send('POST', '/posts/' + p.id + '/comments', { body: ta.value }); ta.value = ''; p.comments++; await loadComments(); } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; } } }, ta, err, h('div', {}, btn));
  })();
  clear(box); put(box, crumbs({ label: 'Beranda', href: '#/' }, { label: 'Komunitas', href: '#/komunitas' }, { label: 'Postingan ' + p.author.display_name }), card, h('div', { class: 'card', style: 'margin-top:1rem' }, head, form, list));
  loadComments();
}
