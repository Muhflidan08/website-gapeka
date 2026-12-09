// "Next departures" helper. GAPEKA is a static timetable with no operating-day rules, so this
// only compares clock times for the current day; it is a convenience countdown, not live data.
export const WINDOW_MIN = 60;

const MINUTES = (hhmm) => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || '').trim());
  return m ? +m[1] * 60 + +m[2] : null;
};

// Minutes from `now` (a Date) until a departure at hh:mm. day > 0 shifts it into the next day;
// null when the time is missing or the departure already happened today.
export function minutesUntil(hhmm, day, now = new Date()) {
  const dep = MINUTES(hhmm);
  if (dep == null) return null;
  const today = now.getHours() * 60 + now.getMinutes();
  const shift = (Number(day) || 0) * 1440;
  const diff = dep + shift - today - now.getSeconds() / 60;
  return diff >= 0 ? diff : null;
}

// True when a departure is due within the window (inclusive of "now"). Earlier ones return false.
export const isUpcoming = (hhmm, day, now = new Date(), windowMin = WINDOW_MIN) => {
  const d = minutesUntil(hhmm, day, now);
  return d != null && d <= windowMin;
};

// Human countdown used in the badge and the summary card.
export function waitLabel(mins) {
  if (mins == null) return '';
  const m = Math.max(0, Math.round(mins));
  if (m <= 0) return 'sekarang';
  if (m < 60) return m + ' mnt lagi';
  const h = Math.floor(m / 60), rest = m % 60;
  return h + ' jam' + (rest ? ' ' + rest + ' mnt' : '') + ' lagi';
}

// Boarding rows (a passenger can only depart from a real stop) that leave within the window,
// sorted by how soon they leave.
export function upcoming(rows, now = new Date(), windowMin = WINDOW_MIN) {
  return rows
    .filter((x) => ['start', 'stop', 'stop_unscheduled'].includes(x.kind) && x.dep)
    .map((x) => ({ row: x, mins: minutesUntil(x.dep, x.day_dep, now) }))
    .filter((x) => x.mins != null && x.mins <= windowMin)
    .sort((a, b) => a.mins - b.mins);
}

// Next n boardings from a station within the next 24 hours. The passenger timeline is the clock at
// this station, so `day_dep` (relative to the train's own origin) is deliberately ignored: a train
// calling here at 05:00 is a 05:00 departure whether its flag says day 0 or 1. A clock that already
// passed today is treated as tomorrow, so the list never goes empty after the last train.
export function nextDepartures(rows, now = new Date(), limit = 6) {
  const today = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  return rows
    .filter((x) => ['start', 'stop', 'stop_unscheduled'].includes(x.kind) && x.dep)
    .map((x) => {
      const dep = MINUTES(x.dep);
      if (dep == null) return null;
      let mins = dep - today, tomorrow = false;
      if (mins < 0) { mins += 1440; tomorrow = true; }
      return { row: x, mins, tomorrow };
    })
    .filter(Boolean)
    .sort((a, b) => a.mins - b.mins)
    .slice(0, Math.max(0, limit));
}
