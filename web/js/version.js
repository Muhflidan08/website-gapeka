const KEY = 'gapeka-version';
let current = '';
let meta = { active: '2026', items: [{ id: '2026', name: 'GAPEKA 2026', status: 'active' }] };

export function getVersion() {
  if (current) return current;
  try { current = localStorage.getItem(KEY) || ''; } catch { current = ''; }
  return current;
}

export function setVersion(id) {
  current = String(id || '').trim();
  try {
    if (current) localStorage.setItem(KEY, current); else localStorage.removeItem(KEY);
  } catch { /* ignore */ }
}

export function getVersionMeta() { return meta; }

export async function loadVersions(apiFn) {
  try {
    const r = await apiFn('/versions');
    if (r && Array.isArray(r.items) && r.items.length) {
      meta = { active: r.active || r.items[0].id, items: r.items };
      const cur = getVersion();
      const exists = meta.items.some((v) => v.id === cur);
      if (!cur || !exists) setVersion(meta.active);
      return meta;
    }
  } catch { /* keep default */ }
  if (!getVersion()) setVersion(meta.active);
  return meta;
}
