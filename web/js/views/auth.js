import { send } from '../api.js';
import { h, put, clear, setTitle, readQuery } from '../ui.js';
import { login, register, refresh, state } from '../session.js';

function form({ title, intro, fields, submit, onSubmit, footer }) {
  const msg = h('div', { class: 'ferr', role: 'alert', 'aria-live': 'assertive' });
  const inputs = {};
  const rows = fields.map((f) => {
    const inp = h('input', { name: f.name, type: f.type || 'text', required: true, autocomplete: f.ac || 'off', minlength: f.min, maxlength: f.max || 128, 'aria-describedby': 'hint-' + f.name, value: f.value || '' });
    inputs[f.name] = inp;
    return h('label', { class: 'f' }, f.label, inp, f.hint ? h('span', { id: 'hint-' + f.name, class: 'small muted', style: 'font-weight:400' }, f.hint) : null);
  });
  const btn = h('button', { class: 'btn', type: 'submit' }, submit);
  const el = h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); msg.textContent = ''; msg.className = 'ferr'; Object.values(inputs).forEach((i) => i.removeAttribute('aria-invalid'));
    const data = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]));
    const miss = fields.find((f) => !String(data[f.name]).trim()); if (miss) { msg.textContent = miss.label + ' wajib diisi.'; inputs[miss.name].setAttribute('aria-invalid', 'true'); inputs[miss.name].focus(); return; }
    btn.disabled = true; btn.textContent = 'Memproses…';
    try { await onSubmit(data, msg); }
    catch (err) { msg.textContent = err.message; if (err.field && inputs[err.field]) { inputs[err.field].setAttribute('aria-invalid', 'true'); inputs[err.field].focus(); } }
    finally { btn.disabled = false; btn.textContent = submit; }
  } }, rows, msg, btn);
  return h('div', { class: 'wrap' }, h('div', { class: 'card formcard' }, h('h1', {}, title), intro ? h('p', { class: 'muted small' }, intro) : null, el, footer ? h('p', { class: 'small', style: 'margin-top:1rem' }, footer) : null));
}
const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/');
const go = (n) => { location.hash = '#' + safeNext(n); };

export function loginView(main) {
  setTitle('Masuk'); const q = readQuery();
  if (state.user) return go(q.next);
  main.append(form({ title: 'Masuk', intro: 'Masuk untuk menyimpan KA dan stasiun favorit.',
    fields: [{ name: 'identifier', label: 'Email atau username', ac: 'username' }, { name: 'password', label: 'Kata sandi', type: 'password', ac: 'current-password' }],
    submit: 'Masuk', onSubmit: async (d) => { await login(d.identifier.trim(), d.password); go(q.next); },
    footer: h('span', {}, h('a', { href: '#/lupa' }, 'Lupa kata sandi?'), ' · Belum punya akun? ', h('a', { href: '#/daftar' + (q.next ? '?next=' + encodeURIComponent(q.next) : '') }, 'Daftar')) }));
}
export function registerView(main) {
  setTitle('Daftar'); const q = readQuery();
  if (state.user) return go(q.next);
  main.append(form({ title: 'Buat akun', intro: 'Gratis. Anda dapat menyimpan favorit dan (nanti) ikut komunitas.',
    fields: [{ name: 'email', label: 'Email', type: 'email', ac: 'email', max: 254 }, { name: 'username', label: 'Username', ac: 'username', hint: '3–24 karakter: huruf, angka, garis bawah.', max: 24 },
      { name: 'display_name', label: 'Nama tampilan', ac: 'name', max: 50 }, { name: 'password', label: 'Kata sandi', type: 'password', ac: 'new-password', min: 8, hint: 'Minimal 8 karakter, mengandung huruf dan angka.' }],
    submit: 'Daftar', onSubmit: async (d) => { await register({ email: d.email.trim(), username: d.username.trim(), display_name: d.display_name.trim(), password: d.password }); go(q.next); },
    footer: h('span', {}, 'Sudah punya akun? ', h('a', { href: '#/masuk' }, 'Masuk')) }));
}
export function forgotView(main) {
  setTitle('Lupa kata sandi');
  main.append(form({ title: 'Lupa kata sandi', intro: 'Masukkan email akun Anda. Jika terdaftar, tautan reset akan dikirim.',
    fields: [{ name: 'email', label: 'Email', type: 'email', ac: 'email', max: 254 }], submit: 'Kirim tautan reset',
    onSubmit: async (d, msg) => { const r = await send('POST', '/auth/forgot', { email: d.email.trim() }); msg.className = 'ferr fok'; msg.textContent = r.message; },
    footer: h('a', { href: '#/masuk' }, '← Kembali ke halaman masuk') }));
}
export function resetView(main) {
  setTitle('Reset kata sandi'); const token = readQuery().token || '';
  if (token) history.replaceState(null, '', '#/reset');   // keep the token out of the address bar / history
  main.append(form({ title: 'Atur kata sandi baru', fields: [{ name: 'password', label: 'Kata sandi baru', type: 'password', ac: 'new-password', min: 8, hint: 'Minimal 8 karakter, mengandung huruf dan angka.' }],
    submit: 'Simpan kata sandi', onSubmit: async (d, msg) => { if (!token) throw new Error('Tautan reset tidak lengkap. Buka tautan dari email Anda.'); await send('POST', '/auth/reset', { token, password: d.password }); msg.className = 'ferr fok'; msg.textContent = 'Kata sandi diperbarui. Mengalihkan ke halaman masuk…'; setTimeout(() => { location.hash = '#/masuk'; }, 1200); } }));
}
// Email verification landing page. Confirms on load (idempotent server-side), then offers the way on.
export async function verifyView(main) {
  setTitle('Verifikasi email'); const token = readQuery().token || '';
  if (token) history.replaceState(null, '', '#/verifikasi');   // keep the token out of the address bar / history
  const body = h('div', {}), next = state.user ? '#/akun' : '#/masuk';
  main.append(h('div', { class: 'wrap' }, h('div', { class: 'card formcard' }, h('h1', {}, 'Verifikasi email'), body)));
  if (!token) { put(body, h('p', { class: 'ferr', role: 'alert' }, 'Tautan verifikasi tidak lengkap. Buka tautan dari email Anda, atau minta tautan baru dari halaman Akun.'), h('p', {}, h('a', { class: 'btn', href: next }, state.user ? 'Ke halaman Akun' : 'Ke halaman masuk'))); return; }
  put(body, h('p', { class: 'muted small' }, 'Memeriksa tautan…'));
  try {
    await send('POST', '/auth/verify', { token });
    clear(body);
    put(body, h('p', { class: 'ferr fok', role: 'status' }, 'Terima kasih! Email Anda sudah terverifikasi.'), h('p', { class: 'small muted' }, 'Anda dapat menutup halaman ini.'), h('p', {}, h('a', { class: 'btn', href: next }, state.user ? 'Ke halaman Akun' : 'Masuk ke akun')));
    if (state.user) await refresh();
  } catch (e) {
    clear(body);
    put(body, h('p', { class: 'ferr', role: 'alert' }, e.message), h('p', { class: 'small muted' }, 'Masuk lalu buka Akun → E-mail untuk meminta tautan baru.'), h('p', {}, h('a', { class: 'btn ghost', href: state.user ? '#/akun' : '#/masuk?next=%2Fakun' }, state.user ? 'Ke halaman Akun' : 'Masuk')));
  }
}
