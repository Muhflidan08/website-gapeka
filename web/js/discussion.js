// Discussion attached to a single train (Sesi 9). It reuses the community post model: a train page
// shows the latest threads tagged with that train, plus a compact composer that presets the train and
// the "diskusi" category. Everything still lives in the normal Komunitas feed with a KA badge, so
// moderation, likes, saving and replies keep working without a second system.
import { api } from './api.js';
import { h, put, clear, skeleton, errorBox } from './ui.js';
import { postCard, composer } from './social.js';
import { state } from './session.js';

export async function trainDiscussionCard({ id, label, limit = 4 }) {
  const box = h('div', { class: 'card disc-card' });
  const list = h('div', { class: 'disc-list' });
  const more = h('a', { class: 'btn ghost sm', href: '#/komunitas?train=' + encodeURIComponent(id) }, 'Lihat semua diskusi KA ini');
  const slot = h('div', {});
  put(box,
    h('div', { class: 'fr-head' },
      h('div', {},
        h('h3', { style: 'margin:0' }, 'Diskusi KA'),
        h('p', { class: 'small muted', style: 'margin:.2rem 0 0' }, 'Tanya jadwal, bagikan pengalaman, atau bahas ' + label + '.')),
      more),
    list, slot);

  const drawComposer = () => {
    clear(slot);
    if (!state.user) {
      put(slot, h('p', { class: 'small muted', style: 'margin:.9rem 0 0' },
        h('a', { href: '#/masuk?next=' + encodeURIComponent('/kereta/' + encodeURIComponent(id)) }, 'Masuk'),
        ' untuk ikut berdiskusi tentang ' + label + '.'));
      return;
    }
    put(slot, composer(() => load(), {
      train: id, category: 'diskusi', placeholder: 'Tulis pertanyaan atau pengalaman tentang ' + label + '…',
    }));
  };

  async function load() {
    put(list, skeleton(2));
    try {
      const r = await api('/posts', { train: id, limit });
      clear(list);
      if (!r.items.length) { put(list, h('p', { class: 'small muted', style: 'margin:0 0 .8rem' }, 'Belum ada diskusi tentang KA ini. Jadilah yang pertama.')); return; }
      r.items.forEach((p) => put(list, postCard(p, { onChange: load })));
    } catch (e) { clear(list); put(list, errorBox(e, load)); }
  }

  await load();
  drawComposer();
  return box;
}
