// Journey planner over the GAPEKA timetable: 0 or 1 transfer, always at a single station per change.
//
// Everything is derived from the existing stops/trains tables; nothing is written and no time is ever
// invented. The search is deliberately small:
//   board   -> trains that can be boarded at the origin (first boarding stop)
//   alight  -> trains that can be alighted at the destination (last alighting stop)
//   reach   -> every arrival of those boarding trains (candidate transfer points)
//   leave   -> every departure of those alighting trains (candidate transfer points)
// The last two are intersected in memory, which keeps a full search in single-digit milliseconds.
//
// Times inside a single train are compared using that train's own day flags (they are relative to its
// first stop). Connections are then scheduled on a timeline that starts when the passenger boards,
// so a night train is never shifted by a whole day just because its flag says "day 1".
const { matchStations } = require('./station-match');
const { resolveVersionId, hasVersioning } = require('./versioning');

const BOARD = "('start','stop','stop_unscheduled')";
const ALIGHT = "('end','stop','stop_unscheduled')";
const marks = (n) => Array.from({ length: n }, () => '?').join(',');

// "HH:MM" -> minutes after midnight (null for a missing/invalid clock).
function clock(t) {
  if (!t) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t).trim());
  if (!m) return null;
  const hh = +m[1], mm = +m[2];
  return hh < 24 && mm < 60 ? hh * 60 + mm : null;
}
const hhmm = (min) => {
  const m = ((min % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
};
const dayOf = (min) => Math.floor(min / 1440);
// Absolute minute on a train's own timeline: the day flag is relative to that train's first stop.
const at = (day, min) => (Number(day) || 0) * 1440 + min;

// Run a statement whose placeholder list is driven by `ids`, in chunks, so a hub with hundreds of
// trains never produces an oversized parameter list.
function inChunks(db, sql, ids) {
  if (!ids.length) return [];
  const out = [];
  const size = 400;
  for (let i = 0; i < ids.length; i += size) {
    const part = ids.slice(i, i + size);
    out.push(...db.prepare(sql(marks(part.length))).all(...part));
  }
  return out;
}

// Travel time between two stops of the same train. Day flags can be zero even when the train does
// cross midnight (the source only tracks it where it knows), so a negative difference means +1 day.
function travel(fromDay, fromMin, toDay, toMin) {
  const d = at(toDay, toMin) - at(fromDay, fromMin);
  return d >= 0 ? d : d + 1440;
}

// Reject itineraries with nonsense totals (the source can contain a mis-typed time).
const MAX_LEG_MINUTES = 36 * 60;

// `depAbs`/`arrAbs` are minutes on the passenger's timeline (minute-of-day may exceed 1440 when the
// ride crosses midnight); they are only used to render the clock and the day offset.
function leg(train, from, to, depAbs, arrAbs, dur) {
  return {
    train_id: train.tid, no: train.no, name: train.name,
    class: train.class || null, category: train.category || null, facultative: !!train.facultative,
    from, to, dep: hhmm(depAbs), arr: hhmm(arrAbs),
    day_arr: dayOf(arrAbs) - dayOf(depAbs), duration_minutes: dur,
  };
}

function plan(db, opts) {
  const versioned = hasVersioning(db);
  const version = resolveVersionId(db, opts.version);
  const from = matchStations(db, opts.from);
  const to = matchStations(db, opts.to);
  const meta = {
    asked_from: String(opts.from || ''), asked_to: String(opts.to || ''),
    resolved_from: from.length, resolved_to: to.length,
    from: from[0] ? { code: from[0].code, name: from[0].name } : null,
    to: to[0] ? { code: to[0].code, name: to[0].name } : null,
    after: opts.after || null, min_transfer: opts.minTransfer, max_wait: opts.maxWait,
    version,
  };
  if (!from.length || !to.length) {
    return { items: [], total: 0, ...meta, reason: !from.length ? 'origin_not_found' : 'dest_not_found' };
  }

  const fromIds = from.map((s) => s.id);
  const toIds = to.map((s) => s.id);
  const fromSet = new Set(fromIds);
  const toSet = new Set(toIds);
  // A trip from a station to itself is not a journey; commuter round-trips would just be noise.
  if (fromIds.length === toIds.length && fromIds.every((id) => toSet.has(id))) {
    return { items: [], total: 0, ...meta, reason: 'same_station' };
  }

  // Passenger services only: freight and depot (dinas) trains have times in the source but cannot be
  // used by a traveller. Without this a "transfer" onto a container train looks perfectly valid.
  const vCond = versioned ? ' AND t.version_id = ?' : '';
  const vArg = versioned ? [version] : [];
  const afterMin = clock(opts.after);
  const wantDirect = opts.mode !== 'transfer';
  const wantTransfer = opts.mode !== 'direct';

  const board = db.prepare(`SELECT s.train_id tid, s.seq bseq, s.dep bdep, s.day_dep bday,
      t.no, t.name, t.class, t.category, t.facultative
    FROM stops s JOIN trains t ON t.id = s.train_id
    WHERE s.station_id IN (${marks(fromIds.length)}) AND s.kind IN ${BOARD} AND s.dep IS NOT NULL
      AND t.category NOT IN ('barang','dinas')${vCond}
      AND s.seq = (SELECT MIN(x.seq) FROM stops x WHERE x.train_id = s.train_id
                   AND x.station_id IN (${marks(fromIds.length)}) AND x.kind IN ${BOARD} AND x.dep IS NOT NULL)
    ORDER BY s.dep`).all(...fromIds, ...vArg, ...fromIds);

  const alight = db.prepare(`SELECT s.train_id tid, s.seq aseq, s.arr aarr, s.day_arr aday,
      t.no, t.name, t.class, t.category, t.facultative
    FROM stops s JOIN trains t ON t.id = s.train_id
    WHERE s.station_id IN (${marks(toIds.length)}) AND s.kind IN ${ALIGHT} AND s.arr IS NOT NULL
      AND t.category NOT IN ('barang','dinas')${vCond}
      AND s.seq = (SELECT MAX(y.seq) FROM stops y WHERE y.train_id = s.train_id
                   AND y.station_id IN (${marks(toIds.length)}) AND y.kind IN ${ALIGHT} AND y.arr IS NOT NULL)
    ORDER BY s.arr`).all(...toIds, ...vArg, ...toIds);

  const boardOf = new Map(board.map((r) => [r.tid, r]));
  const alightOf = new Map(alight.map((r) => [r.tid, r]));

  const reach = inChunks(db, (m) => `SELECT s.train_id tid, s.seq, s.station_id sid, s.arr, s.day_arr
    FROM stops s WHERE s.train_id IN (${m}) AND s.arr IS NOT NULL AND s.kind IN ${ALIGHT}`, board.map((r) => r.tid));
  const leave = wantTransfer
    ? inChunks(db, (m) => `SELECT s.train_id tid, s.seq, s.station_id sid, s.dep, s.day_dep
        FROM stops s WHERE s.train_id IN (${m}) AND s.dep IS NOT NULL AND s.kind IN ${BOARD}`, alight.map((r) => r.tid))
    : [];

  // Earliest seq at which each leg-1 train already reaches the destination: a transfer after that
  // point means the passenger rode past the target, so it is discarded.
  const destSeq = new Map();
  for (const r of reach) if (toSet.has(r.sid)) {
    const cur = destSeq.get(r.tid);
    if (cur == null || r.seq < cur) destSeq.set(r.tid, r.seq);
  }

  const direct = [];
  const arrivals = new Map();   // station id -> [{ tid, seq, arrAt }] arrAt = minutes after the boarding-day midnight
  const departures = new Map(); // station id -> [{ tid, clock, dur }] dur = travel time to the destination

  for (const r of reach) {
    const b = boardOf.get(r.tid);
    if (!b || !(r.seq > b.bseq)) continue;                 // must be downstream of the boarding stop
    const arrClock = clock(r.arr), depClock = clock(b.bdep);
    if (arrClock == null || depClock == null) continue;
    if (afterMin != null && depClock < afterMin) continue; // "berangkat setelah" applies at the origin
    const dur = travel(b.bday, depClock, r.day_arr, arrClock);
    if (dur > MAX_LEG_MINUTES) continue;
    const arrAt = depClock + dur;                          // on the passenger's timeline

    if (toSet.has(r.sid)) {
      if (wantDirect) direct.push({ train: b, dep: depClock, arr: arrAt, dur });
      continue;                                            // reaching the destination is not a transfer point
    }
    if (!wantTransfer) continue;
    if (fromSet.has(r.sid)) continue;                      // never "transfer" back at the origin
    if (!arrivals.has(r.sid)) arrivals.set(r.sid, []);
    arrivals.get(r.sid).push({ tid: r.tid, seq: r.seq, arrAt, dur });
  }

  if (wantTransfer) {
    for (const r of leave) {
      const a = alightOf.get(r.tid);
      if (!a || !(r.seq < a.aseq)) continue;               // must be upstream of the alighting stop
      const depClock = clock(r.dep), destClock = clock(a.aarr);
      if (depClock == null || destClock == null) continue;
      if (toSet.has(r.sid) || fromSet.has(r.sid)) continue; // not a transfer point
      const dur = travel(r.day_dep, depClock, a.aday, destClock);
      if (dur > MAX_LEG_MINUTES) continue;
      if (!departures.has(r.sid)) departures.set(r.sid, []);
      departures.get(r.sid).push({ tid: r.tid, clock: depClock, dur });
    }
    for (const list of departures.values()) list.sort((x, y) => x.clock - y.clock);
  }

  // One itinerary per (leg1, transit, leg2), keeping the fastest usable second leg. Departures repeat
  // every day, so the first instance after the minimum change time may be tomorrow's.
  //
  // For a given arrival at `need = arrival + min_transfer` minutes after boarding, the usable
  // departures are those whose clock is >= need%1440 on day floor(need/1440), followed by the earlier
  // clock times on the next day. Departure order is increasing, so the scan stops once the wait
  // exceeds max_wait.
  //
  // A later departure does not always mean a later arrival (an express overtakes a local), so every
  // departure inside the wait window is considered and the one arriving earliest wins.
  const DAY = 1440;
  const best = new Map();
  const firstIndex = (list, target) => {
    let lo = 0, hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].clock < target) lo = mid + 1; else hi = mid;
    }
    return lo;
  };
  const take = (sid, a, d, dep) => {
    const key = a.tid + '|' + sid + '|' + d.tid;
    const prev = best.get(key);
    const arrive = dep + d.dur;
    if (!prev || arrive < prev.arrive || (arrive === prev.arrive && dep < prev.dep)) {
      best.set(key, { sid, a, d, dep, wait: dep - a.arrAt, arrive });
    }
  };
  for (const [sid, arrs] of arrivals) {
    const deps = departures.get(sid);
    if (!deps || !deps.length) continue;
    for (const a of arrs) {
      const ds = destSeq.get(a.tid);
      if (ds != null && a.seq > ds) continue;              // leg 1 already passed the destination
      const need = a.arrAt + opts.minTransfer;
      const day = Math.floor(need / DAY), rem = need - day * DAY;
      const start = firstIndex(deps, rem);
      // Day `day` holds the clocks >= rem, day `day + 1` the clocks that wrap around.
      for (let pass = 0; pass < 2; pass++) {
        const shift = (day + pass) * DAY;
        const from = pass === 0 ? start : 0;
        const to = pass === 0 ? deps.length : start;
        for (let i = from; i < to; i++) {
          const d = deps[i];
          const dep = d.clock + shift;
          if (dep < need) continue;
          if (dep - a.arrAt > opts.maxWait) break;         // sorted by clock: nothing later fits either
          if (d.tid === a.tid) continue;                   // the same train is not a transfer
          take(sid, a, d, dep);
        }
      }
    }
  }

  // Station labels for the transfer points that survive into the answer.
  const used = [...best.values()];
  const sids = [...new Set(used.map((t) => t.sid))];
  const stName = new Map(sids.length
    ? db.prepare(`SELECT id, code, name FROM stations WHERE id IN (${marks(sids.length)})`).all(...sids).map((s) => [s.id, s])
    : []);

  const items = [];
  const fromStation = { code: from[0].code, name: from[0].name };
  const toStation = { code: to[0].code, name: to[0].name };

  if (wantDirect) {
    const seen = new Set();
    for (const t of direct) {
      const key = t.train.tid + '|' + t.dep;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        id: 'direct:' + t.train.tid + ':' + t.dep,
        transfers: 0,
        dep: hhmm(t.dep), arr: hhmm(t.arr),
        day_arr: dayOf(t.arr), duration_minutes: t.dur,
        legs: [leg(t.train, fromStation, toStation, t.dep, t.arr, t.dur)],
        transfer: null,
      });
    }
  }
  for (const t of used) {
    const s = stName.get(t.sid);
    if (!s) continue;
    const leg1 = boardOf.get(t.a.tid);
    if (!leg1) continue;
    const dep1 = clock(leg1.bdep);
    if (dep1 == null) continue;
    const dep2 = t.dep;
    const arr2 = t.arrive;
    const via = { code: s.code, name: s.name };
    items.push({
      id: 'transfer:' + leg1.tid + ':' + s.code + ':' + t.d.tid,
      transfers: 1,
      dep: hhmm(dep1), arr: hhmm(arr2),
      day_arr: dayOf(arr2), duration_minutes: arr2 - dep1,
      legs: [
        leg(leg1, fromStation, via, dep1, t.a.arrAt, t.a.dur),
        leg(alightOf.get(t.d.tid), via, toStation, dep2, arr2, t.d.dur),
      ],
      transfer: { code: s.code, name: s.name, wait_minutes: t.wait },
    });
  }

  // The same pair of trains can be connected at more than one station along their shared corridor
  // (e.g. Cikampek and Bekasi). That is one journey, not several: keep the shortest wait.
  const unique = new Map();
  for (const it of items) {
    const key = it.transfers === 1
      ? it.legs[0].train_id + '|' + it.legs[1].train_id
      : it.id;
    const prev = unique.get(key);
    if (!prev) { unique.set(key, it); continue; }
    const better = it.transfer.wait_minutes < prev.transfer.wait_minutes
      || (it.transfer.wait_minutes === prev.transfer.wait_minutes && it.duration_minutes < prev.duration_minutes);
    if (better) unique.set(key, it);
  }
  const rows = [...unique.values()];

  rows.sort(opts.sort === 'dep'
    ? (x, y) => x.dep.localeCompare(y.dep) || x.arr.localeCompare(y.arr)
    : (x, y) => (x.day_arr * 1440 + clock(x.arr)) - (y.day_arr * 1440 + clock(y.arr))
      || x.transfers - y.transfers                  // same arrival: prefer the simpler journey
      || x.duration_minutes - y.duration_minutes    // then the shorter ride
      || x.dep.localeCompare(y.dep));
  return { items: rows.slice(0, opts.limit), total: rows.length, ...meta };
}

module.exports = { plan, clock, hhmm };
