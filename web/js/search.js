// Decides where a free-text search should land. A query that unambiguously names a station goes
// straight to that station's page; anything else (trains, mixed, unknown) goes to the schedule
// search. The backend resolves with the same matcher the timetable uses, so the two never disagree.
import { api } from './api.js';

export async function searchHref(q) {
  const term = String(q || '').trim();
  if (!term) return '#/jadwal';
  // An @-prefixed query is a people lookup even if a station happens to match.
  if (term.startsWith('@')) return '#/komunitas?tab=users&q=' + encodeURIComponent(term);
  try {
    const r = await api('/resolve', { q: term });
    if (r && r.kind === 'station' && r.station && r.station.code) {
      return '#/stasiun/' + encodeURIComponent(r.station.code);
    }
    // No station resolved but stations were the only matches: show the station list filtered.
    if (r && r.kind === 'stations' && r.stations && r.stations.length) {
      return '#/stasiun?q=' + encodeURIComponent(term);
    }
  } catch { /* network/API failure: fall back to the timetable search */ }
  return '#/jadwal?q=' + encodeURIComponent(term);
}
