// Fetch API wrapper. All data comes from the backend JSON API.
export async function api(path, params = {}, opts = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== '' && v != null) qs.set(k, v);
  const url = '/api' + path + (qs.toString() ? '?' + qs : '');
  let res;
  try { res = await fetch(url, opts.method ? { method: opts.method, headers: { 'content-type': 'application/json', 'x-requested-with': 'gapeka' }, body: opts.body ? JSON.stringify(opts.body) : undefined } : undefined); } catch { throw new Error('Tidak dapat terhubung ke server.'); }
  let body = null;
  try { body = await res.json(); } catch { /* ignore */ }
  if (!res.ok) { if (res.status === 401 && !path.startsWith('/auth/')) document.dispatchEvent(new CustomEvent('unauthorized')); const e = new Error((body && body.error) || 'Terjadi kesalahan (' + res.status + ')'); e.status = res.status; e.field = body && body.field; throw e; }
  return body;
}
const cache = new Map();
export function cached(path) { if (!cache.has(path)) cache.set(path, api(path).catch((e) => { cache.delete(path); throw e; })); return cache.get(path); }
export const send = (method, path, body) => api(path, {}, { method, body: body || {} });
export async function upload(method, path, formData) {
  let res;
  try { res = await fetch('/api' + path, { method, headers: { 'x-requested-with': 'gapeka' }, body: formData }); } catch { throw new Error('Tidak dapat terhubung ke server.'); }
  let body = null; try { body = await res.json(); } catch { /* ignore */ }
  if (!res.ok) { if (res.status === 401) document.dispatchEvent(new CustomEvent('unauthorized')); const e = new Error((body && body.error) || 'Unggahan gagal (' + res.status + ')'); e.status = res.status; e.field = body && body.field; throw e; }
  return body;
}
