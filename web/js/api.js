import { getVersion } from './version.js';
const VERSIONED_PREFIXES = ['/stats', '/categories', '/classes', '/areas', '/autocomplete', '/resolve', '/trains', '/stations', '/journeys', '/versions', '/operators', '/crossings'];
function shouldVersion(path) { return VERSIONED_PREFIXES.some((p) => path === p || path.startsWith(p + '/') || path.startsWith(p + '?')); }
// Build the exact URL the API wrapper will request. Exported so offline precache can store the same
// key (version + query included) the reader will later look up while offline.
export function apiUrl(path, params = {}) {
  const qs = new URLSearchParams();
  const merged = { ...params };
  if (shouldVersion(path) && (merged.version == null || merged.version === '')) {
    const v = getVersion();
    if (v) merged.version = v;
  }
  for (const [k, v] of Object.entries(merged)) if (v !== '' && v != null) qs.set(k, v);
  return '/api' + path + (qs.toString() ? '?' + qs : '');
}
// Fetch API wrapper. All data comes from the backend JSON API.
export async function api(path, params = {}, opts = {}) {
  const url = apiUrl(path, params);
  let res;
  try { res = await fetch(url, opts.method ? { method: opts.method, headers: { 'content-type': 'application/json', 'x-requested-with': 'gapeka' }, body: opts.body ? JSON.stringify(opts.body) : undefined } : undefined); } catch { throw new Error('Tidak dapat terhubung ke server.'); }
  let body = null;
  try { body = await res.json(); } catch { /* ignore */ }
  if (!res.ok) { if (res.status === 401 && !path.startsWith('/auth/')) document.dispatchEvent(new CustomEvent('unauthorized')); const e = new Error((body && body.error) || 'Terjadi kesalahan (' + res.status + ')'); e.status = res.status; e.field = body && body.field; e.code = body && body.code; e.data = body; e.retryAfter = Number(res.headers.get('retry-after')) || 0; throw e; }
  return body;
}
const cache = new Map();
export function cached(path, params = {}) {
  const v = getVersion();
  const key = path + '::' + v + '::' + JSON.stringify(params || {});
  if (!cache.has(key)) cache.set(key, api(path, params).catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
}
export function clearApiCache() { cache.clear(); }
export const send = (method, path, body) => api(path, {}, { method, body: body || {} });
export async function upload(method, path, formData) {
  let res;
  try { res = await fetch('/api' + path, { method, headers: { 'x-requested-with': 'gapeka' }, body: formData }); } catch { throw new Error('Tidak dapat terhubung ke server.'); }
  let body = null; try { body = await res.json(); } catch { /* ignore */ }
  if (!res.ok) { if (res.status === 401) document.dispatchEvent(new CustomEvent('unauthorized')); const e = new Error((body && body.error) || 'Unggahan gagal (' + res.status + ')'); e.status = res.status; e.field = body && body.field; e.code = body && body.code; throw e; }
  return body;
}
