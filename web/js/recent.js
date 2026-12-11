// "Recently viewed" — the trains and stations the reader opened last. Purely local: nothing is sent
// to the server and no account is needed. Deliberately short (12) so the home page stays tidy.
const KEY = 'recentViews';
const MAX = 12;

const keyOf = (x) => (x.type === 'train' ? 'train:' + x.id : 'station:' + x.code);

export function recents() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => x && (x.type === 'train' || x.type === 'station')).slice(0, MAX) : [];
  } catch { return []; }
}

function write(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* storage unavailable */ }
  try { document.dispatchEvent(new CustomEvent('recents')); } catch { /* ignore */ }
}

// Record a visit. Re-visiting an item moves it back to the front instead of duplicating it.
export function addRecent(item) {
  if (!item || (item.type !== 'train' && item.type !== 'station')) return recents();
  if (item.type === 'train' && !item.id) return recents();
  if (item.type === 'station' && !item.code) return recents();
  const k = keyOf(item);
  const clean = { ...item, at: Date.now() };
  delete clean.key;
  write([clean, ...recents().filter((x) => keyOf(x) !== k)]);
  return recents();
}

export function removeRecent(type, id) {
  const k = type === 'train' ? 'train:' + id : 'station:' + id;
  write(recents().filter((x) => keyOf(x) !== k));
  return recents();
}

export function clearRecents() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  try { document.dispatchEvent(new CustomEvent('recents')); } catch { /* ignore */ }
}
