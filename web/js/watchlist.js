// Saved journeys ("watchlist"). Purely local: no account needed and no user data leaves the browser.
// A saved trip is just a pair of station codes plus display names, so it can be re-opened on the
// planner page with one click. Deliberately capped so the home page never turns into a long list.
const KEY = 'savedTrips';
const MAX = 8;
const clean = (t) => t && typeof t.from === 'string' && typeof t.to === 'string' && t.from && t.to;

export function trips() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter(clean).slice(0, MAX) : [];
  } catch { return []; }
}

const write = (list) => {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* storage unavailable */ }
  document.dispatchEvent(new CustomEvent('trips'));
};

export const hasTrip = (from, to) => trips().some((t) => t.from === from && t.to === to);

// Save (or move to the front when it already exists). Names are optional; they only improve the card.
export function saveTrip({ from, to, fromName, toName }) {
  if (!from || !to) return trips();
  const list = [{ from, to, fromName: fromName || '', toName: toName || '', at: Date.now() },
    ...trips().filter((t) => !(t.from === from && t.to === to))];
  write(list);
  return trips();
}

export function removeTrip(from, to) {
  write(trips().filter((t) => !(t.from === from && t.to === to)));
  return trips();
}
