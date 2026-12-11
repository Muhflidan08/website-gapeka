// Resolve a user-typed station ("GMR", "Gambir", "gamb") to station rows. Shared by the timetable
// segment search and the journey planner so both accept exactly the same input.
//
// An exact code or name wins, but every match is kept so stations that share a name on different
// lines still work. The cap keeps the generated IN (...) clause (and its parameter list) small.
const { likeEsc, list } = require('./util');

function matchStations(db, raw) {
  const found = new Map();
  const q = db.prepare(`SELECT id, code, name, area FROM stations
    WHERE code = ? COLLATE NOCASE OR name = ? COLLATE NOCASE OR name LIKE ? ESCAPE '\\'
    ORDER BY (code = ? COLLATE NOCASE) DESC, (name = ? COLLATE NOCASE) DESC, name LIMIT 40`);
  for (const token of list(raw).slice(0, 6)) {
    for (const row of q.all(token, token, likeEsc(token), token, token)) {
      if (!found.has(row.id)) found.set(row.id, row);
      if (found.size >= 60) break;
    }
  }
  return [...found.values()];
}

module.exports = { matchStations };
