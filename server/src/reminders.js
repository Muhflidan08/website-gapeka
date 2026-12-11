// Departure reminders for favorited trains.
//
// GAPEKA is a static timetable with no operating-day rules, so this is a clock-based estimate: the
// origin departure time is compared against the current wall clock in WIB (UTC+7 by default). When
// the departure is within the reminder window, an in-app notification is inserted. The browser only
// sees it while the app is open (polling /notifications/since); real push is out of scope.
//
// Each reminder carries a dedupe_key so a 60-second scheduler can run continuously without ever
// inserting the same train/day/departure twice (the unique index on notifications enforces it).

const { notify } = require('./social');

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minutesOf = (s) => { const m = HHMM.exec(String(s || '').trim()); return m ? +m[1] * 60 + +m[2] : null; };

// Wall-clock minutes + YYYY-MM-DD in the reminder timezone (fixed offset in minutes).
function localParts(now, tzOffsetMin) {
  const d = new Date(now.getTime() + tzOffsetMin * 60000);
  return { minutes: d.getUTCHours() * 60 + d.getUTCMinutes(), date: d.toISOString().slice(0, 10) };
}

// Pure selection: given the user's favorite train refs and a resolver, return the reminders that
// are due right now. `trainById(ref)` may return null for a train that was removed (skip it).
function dueReminders({ favorites, trainById, now = new Date(), windowMin = 60, tzOffsetMin = 420 }) {
  const { minutes: today, date } = localParts(now, tzOffsetMin);
  const out = [];
  for (const f of favorites) {
    const t = trainById(f.ref);
    if (!t) continue;
    const dep = minutesOf(t.dep);
    if (dep == null) continue;
    const diff = dep - today;
    // 0..window: still upcoming today. Negative means it already left; it fires again tomorrow.
    if (diff < 0 || diff > windowMin) continue;
    const mins = Math.max(0, Math.round(diff));
    out.push({
      userId: f.userId, trainId: f.ref, no: t.no, name: t.name, origin: t.origin_name || null,
      dep: String(t.dep).trim(), mins, date, key: 'dep:' + f.ref + ':' + date + ':' + String(t.dep).trim(),
    });
  }
  return out;
}

// Query the favorites + trains and deliver a notification per due reminder.
function runReminders({ db, appdb, now = new Date(), windowMin = 60, tzOffsetMin = 420 }) {
  const favorites = appdb.prepare("SELECT user_id userId, ref FROM favorites WHERE kind='train'").all();
  if (!favorites.length) return 0;
  const q = db.prepare(`SELECT t.id,t.no,t.name,t.dep,so.name origin_name FROM trains t
    LEFT JOIN stations so ON so.id=t.origin_station WHERE t.id=?`);
  const cache = new Map();
  const trainById = (id) => { if (!cache.has(id)) cache.set(id, q.get(id) || null); return cache.get(id); };
  const due = dueReminders({ favorites, trainById, now, windowMin, tzOffsetMin });
  let sent = 0;
  for (const r of due) {
    const where = r.origin ? ' dari ' + r.origin : '';
    const when = r.mins === 0 ? 'sekarang' : 'sekitar ' + r.mins + ' menit lagi';
    const before = appdb.prepare('SELECT 1 FROM notifications WHERE user_id=? AND dedupe_key=?').get(r.userId, r.key);
    if (before) continue;
    notify(appdb, {
      user_id: r.userId, type: 'departure', message: 'KA ' + (r.name || r.no) + ' (' + r.no + ') berangkat' + where + ' pukul ' + r.dep + ' (' + when + ').',
      dedupe_key: r.key, link: '#/kereta/' + encodeURIComponent(r.trainId),
    });
    sent++;
  }
  return sent;
}

// Start the 60-second loop. Returns a stop function. Never lets a failure (e.g. DB busy) kill the
// process: the next tick simply retries.
function startReminders({ db, appdb, intervalMs = 60000, windowMin = 60, tzOffsetMin = 420, log = console }) {
  const tick = () => {
    try { const n = runReminders({ db, appdb, windowMin, tzOffsetMin }); if (n) log.log(`[reminders] ${n} pengingat keberangkatan dikirim`); }
    catch (e) { log.error('[reminders]', e.message); }
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  if (timer.unref) timer.unref();
  return () => clearInterval(timer);
}

module.exports = { minutesOf, localParts, dueReminders, runReminders, startReminders };
