// Field reports ("laporan lapangan") widget: shown on train and station pages. Readers tell the
// rest of the app what they see right now — a delay, how crowded a train or station is — and the
// aggregate for today (WIB) is shown right above the buttons. One answer per question per reader per
// day; clicking the selected answer again withdraws it, and a note can be attached to the answer.
import { api, send } from './api.js';
import { h, put, clear, toast, skeleton, errorBox } from './ui.js';
import { state } from './session.js';

export async function fieldReportCard({ type, id, label }) {
  const box = h('div', { class: 'card fr-card' });
  const totalBadge = h('span', { class: 'badge fr-total', 'aria-live': 'polite' });
  const body = h('div', { class: 'fr-body' });
  const note = h('input', { type: 'text', maxlength: '140', placeholder: 'Catatan singkat (opsional, maks. 140 karakter)', 'aria-label': 'Catatan laporan' });
  put(box,
    h('div', { class: 'fr-head' },
      h('div', {},
        h('h3', { style: 'margin:0' }, 'Laporan lapangan'),
        h('p', { class: 'small muted', style: 'margin:.2rem 0 0' }, 'Kondisi hari ini menurut pembaca (WIB).')),
      totalBadge),
    body);
  let data = null;
  try { data = await api('/field/summary', { type, id }); }
  catch (e) { put(body, errorBox(e)); return box; }

  const draw = () => {
    clear(body);
    totalBadge.textContent = data.total ? data.total + ' laporan' : 'Belum ada';
    const d = data.delay;
    if (d) {
      put(body, h('div', { class: 'fr-verdict' },
        h('div', { class: 'fr-verdict-txt' }, h('b', {}, 'Keterlambatan: '), d.verdict),
        h('div', { class: 'fr-bar', role: 'img', 'aria-label': d.verdict },
          h('span', { class: 'fr-bar-ok', style: 'flex:' + d.on_time + ' 1 0' }, d.on_time ? String(d.on_time) : ''),
          h('span', { class: 'fr-bar-warn', style: 'flex:' + d.delay_small + ' 1 0' }, d.delay_small ? String(d.delay_small) : ''),
          h('span', { class: 'fr-bar-bad', style: 'flex:' + d.delay_big + ' 1 0' }, d.delay_big ? String(d.delay_big) : '')),
        h('div', { class: 'small muted' }, 'Tepat waktu ' + d.on_time + ' · < 15 mnt ' + d.delay_small + ' · > 15 mnt ' + d.delay_big)));
    }
    const opts = h('div', { class: 'fr-opts', role: 'group', 'aria-label': 'Pilih kondisi' });
    data.kinds_spec.forEach((k) => {
      const on = data.mine.some((m) => m.kind === k.kind);
      const count = (data.kinds.find((x) => x.kind === k.kind) || {}).count || 0;
      put(opts, h('button', { type: 'button', class: 'fr-opt' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => pick(k, on) },
        h('span', { class: 'fr-opt-label' }, k.label), count ? h('span', { class: 'fr-opt-n' }, String(count)) : null));
    });
    put(body, opts);
    if (data.can_report) {
      const mineNote = data.mine.find((m) => m.note);
      note.value = mineNote ? mineNote.note : '';
      put(body, h('div', { class: 'fr-note-row' }, note,
        h('button', { type: 'button', class: 'btn ghost sm', onclick: saveNote }, 'Simpan catatan')));
      put(body, h('p', { class: 'small muted', style: 'margin:.6rem 0 0' },
        'Klik kondisi yang Anda alami; klik lagi untuk membatalkan. Angka dihitung sekali per pembaca per hari.'));
    } else {
      put(body, h('p', { class: 'small muted', style: 'margin:.6rem 0 0' },
        h('a', { href: '#/masuk?next=' + encodeURIComponent(location.hash.slice(1) || '/') }, 'Masuk'),
        ' untuk ikut melaporkan kondisi ' + label + '.'));
    }
  };

  const pick = async (k, on) => {
    if (!state.user) { toast('Masuk terlebih dahulu untuk mengirim laporan lapangan.', { kind: 'notice' }); return; }
    try {
      if (on) {
        await send('DELETE', '/field/' + encodeURIComponent(k.kind) + '?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id));
        note.value = '';
        data = await api('/field/summary', { type, id });
      } else {
        const payload = { type, id, kind: k.kind };
        if (note.value.trim()) payload.note = note.value.trim();
        data = await send('POST', '/field', payload);
      }
      draw();
      toast(on ? 'Laporan dibatalkan.' : 'Terima kasih, laporan Anda tercatat.');
    } catch (e) { toast(e.message); }
  };

  const saveNote = async () => {
    if (!state.user) { toast('Masuk terlebih dahulu untuk mengirim laporan lapangan.', { kind: 'notice' }); return; }
    const mine = data.mine[0];
    if (!mine) { toast('Pilih kondisi terlebih dahulu, lalu simpan catatannya.'); return; }
    try {
      const keep = note.value;
      data = await send('POST', '/field', { type, id, kind: mine.kind, note: keep.trim() });
      draw();
      note.value = keep;
      toast('Catatan disimpan.');
    } catch (e) { toast(e.message); }
  };

  draw();
  return box;
}

// Community pulse: the busiest reported targets today. Small and read-only; the community page drops
// it into its sidebar, so it doubles as an invitation to report something.
export async function fieldPulseCard({ limit = 6 } = {}) {
  const box = h('div', { class: 'card fr-pulse' });
  const list = h('div', { class: 'fr-pulse-list' });
  put(box,
    h('h3', { style: 'margin:0 0 .3rem' }, 'Laporan lapangan'),
    h('p', { class: 'small muted', style: 'margin:0 0 .6rem' }, 'Yang paling banyak dilaporkan hari ini.'),
    list);
  put(list, skeleton(2));
  try {
    const r = await api('/field/recent', { limit });
    clear(list);
    if (!r.items.length) { put(list, h('p', { class: 'small muted', style: 'margin:0' }, 'Belum ada laporan hari ini.')); return box; }
    r.items.forEach((it) => put(list, h('a', { class: 'fr-pulse-item', href: it.href },
      h('div', { class: 'fr-pulse-main' },
        h('b', {}, it.label),
        h('div', { class: 'small muted' }, it.meta || '—')),
      h('div', { class: 'fr-pulse-side' },
        h('span', { class: 'badge' }, it.total + ' laporan'),
        h('div', { class: 'small muted' }, it.people + ' pembaca')))));
    put(box, h('p', { class: 'small muted', style: 'margin:.6rem 0 0' }, r.totals.reports + ' laporan dari ' + r.totals.people + ' pembaca hari ini.'));
  } catch (e) { clear(list); put(list, errorBox(e)); }
  return box;
}
