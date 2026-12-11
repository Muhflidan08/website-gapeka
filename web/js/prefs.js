// On-device preferences, stored in one JSON key (`prefs`) so the settings page, the pre-paint
// theme script and the schedule/station views all read the same source of truth.
// Everything here is local: nothing is sent to the server and nothing needs an account.
const KEY = 'prefs';

// Defaults preserve the old behaviour: light theme, normal text, system motion, list view, 25 rows.
export const DEFAULTS = { theme: 'light', text: 'normal', motion: 'system', view: 'list', perPage: 25, density: 'comfortable' };

const VALID = {
  theme: ['light', 'dark', 'system'],
  text: ['normal', 'large'],
  motion: ['system', 'reduce'],
  view: ['list', 'card', 'table'],
  perPage: [10, 25, 50],
  density: ['comfortable', 'compact'],
};

function raw() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}');
    return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  } catch { return {}; }
}

// Read one preference, falling back to the legacy single keys (`theme`, `view`) written by older
// versions, then to the default. Invalid/unknown stored values are ignored.
export function get(key) {
  const v = raw()[key];
  if (VALID[key] && VALID[key].includes(v)) return v;
  if (key === 'theme') {
    try { const t = localStorage.getItem('theme'); if (t === 'light' || t === 'dark') return t; } catch { /* ignore */ }
  }
  if (key === 'view') {
    try { const v2 = localStorage.getItem('view'); if (VALID.view.includes(v2)) return v2; } catch { /* ignore */ }
  }
  return DEFAULTS[key];
}

// Whether a preference was explicitly chosen by the user (as opposed to falling back to a default).
export function has(key) {
  const v = raw()[key];
  return !!(VALID[key] && VALID[key].includes(v));
}

// Persist one preference. Returns false when the value is not one of the allowed options.
export function set(key, value) {
  if (!VALID[key] || !VALID[key].includes(value)) return false;
  const p = raw();
  p[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
  // Keep the legacy key in sync for anything that still reads it, and notify the shell so the
  // navbar theme icon updates without a reload. Theme in "system" mode has no legacy value.
  if (key === 'theme') {
    try { if (value === 'system') localStorage.removeItem('theme'); else localStorage.setItem('theme', value); } catch { /* ignore */ }
  }
  if (key === 'view') {
    try { localStorage.setItem('view', value); } catch { /* ignore */ }
  }
  try { document.dispatchEvent(new CustomEvent('prefschange', { detail: { key, value } })); } catch { /* ignore */ }
  return true;
}

// Resolve the effective theme: "system" follows the OS setting, everything else is explicit.
export function resolveDark(theme = get('theme')) {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  try { return matchMedia('(prefers-color-scheme: dark)').matches; } catch { return false; }
}

// Apply every preference to the document root. Called at boot and after each change.
export function apply() {
  const d = document.documentElement;
  const t = get('theme');
  d.dataset.theme = resolveDark(t) ? 'dark' : 'light';
  d.dataset.themePref = t;
  d.dataset.text = get('text');
  d.dataset.motion = get('motion');
  d.dataset.density = get('density');
  // Keep the browser chrome in step when the theme is forced against the OS setting.
  try {
    const meta = document.getElementById('theme-color-live');
    if (meta) meta.setAttribute('content', d.dataset.theme === 'dark' ? '#0b1424' : '#ffffff');
  } catch { /* ignore */ }
}

// Remove only the user's local app data. Account data lives on the server and is untouched.
export function clearHistory() {
  try { localStorage.removeItem('searches'); } catch { /* ignore */ }
}

export function clearDismissed() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith('notice:')).forEach((k) => localStorage.removeItem(k));
  } catch { /* ignore */ }
}

// Reset every preference and local convenience value, then re-apply the defaults.
export function resetAll() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem('theme');
    localStorage.removeItem('view');
    localStorage.removeItem('searches');
    localStorage.removeItem('recentViews');
    Object.keys(localStorage).filter((k) => k.startsWith('notice:')).forEach((k) => localStorage.removeItem(k));
    sessionStorage.removeItem('station:perPage');
  } catch { /* ignore */ }
  apply();
  try { document.dispatchEvent(new CustomEvent('prefschange', { detail: { key: 'reset' } })); } catch { /* ignore */ }
}
