import { api } from './api.js';
import { h } from './ui.js';

// "Next departures" helpers for a station page. GAPEKA is a static timetable with no operating-day
// rules, so this only compares clock times for the current day; it is a convenience countdown, not
// live data.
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

// ---------------------------------------------------------------------------------------------
// "Live" board for saved routes. There is no real-time train tracking in this dataset, so "live"
// here means: the next departures for a saved station pair, recomputed every minute against the WIB
// clock from the GAPEKA pattern. The timetable itself is fetched once per route (and refreshed every
// few minutes while the page stays open), so a running countdown costs no network traffic.
const TTL = 5 * 60 * 1000;   // refetch a route at most every five minutes
const MAX = 3;               // departures shown per route
const cache = new Map();     // "FROM>TO" -> { at, data }
const subs = new Set();      // route views currently on screen
let timer = null;

const key = (from, to) => from + '>' + to;
const toMin = (t) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  if (!m) return null;
  const hh = +m[1], mm = +m[2];
  return hh < 24 && mm < 60 ? hh * 60 + mm : null;
};

// Current wall clock in WIB (UTC+7). The device may be in another zone, so the zone is named
// explicitly; GAPEKA times are Indonesian local time.
export function wibNow(now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta', hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(now);
    const p = {};
    for (const x of parts) p[x.type] = x.value;
    const hour = (+p.hour) % 24;
    return { minutes: hour * 60 + +p.minute, hhmm: String(hour).padStart(2, '0') + ':' + p.minute, dateISO: p.year + '-' + p.month + '-' + p.day };
  } catch {
    return { minutes: now.getHours() * 60 + now.getMinutes(), hhmm: String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'), dateISO: now.toISOString().slice(0, 10) };
  }
}

export const fmtIn = (min) => {
  if (min == null || !Number.isFinite(min)) return '–';
  const m = Math.round(min);
  if (m < 60) return m + ' mnt';
  const hrs = Math.floor(m / 60), rest = m % 60;
  return rest ? hrs + ' j ' + rest + ' mnt' : hrs + ' jam';
};

async function load(from, to, force) {
  const k = key(from, to);
  const hit = cache.get(k);
  if (hit && !force && Date.now() - hit.at < TTL) return hit.data;
  try {
    const r = await api('/trains', { origin: from, dest: to, limit: 100, sort: 'dep' });
    const data = {
      items: Array.isArray(r.items) ? r.items : [],
      route: r.segment || null,
      total: r.total || 0,
      at: Date.now(),
    };
    cache.set(k, { at: Date.now(), data });
    return data;
  } catch (e) {
    // Keep the last successful answer so an offline page still shows the board.
    return (hit && hit.data) || { items: [], route: null, total: 0, at: 0, error: e };
  }
}

// Turn the cached timetable into the board: next departures after the WIB clock. Departures are a
// daily pattern, so a time earlier than "now" simply belongs to tomorrow (shown as "besok").
function compute(from, to, count, data) {
  const now = wibNow();
  if (!data) return { loading: true, from, to, colors: null };
  const seen = new Set();
  const rows = data.items
    .map((t) => {
      const dep = toMin(t.seg_dep || t.dep);
      if (dep == null) return null;
      // Segment times matter: the same train can pass the origin twice.
      const id = (t.id || '') + '|' + dep;
      if (seen.has(id)) return null;
      seen.add(id);
      const ahead = dep - now.minutes;
      const inMinutes = ahead >= 0 ? ahead : ahead + 1440;
      return {
        id: t.id, no: t.no, name: t.name, category: t.category, cls: t.class,
        dep: String(t.seg_dep || t.dep).slice(0, 5),
        arr: String(t.seg_arr || t.arr || '').slice(0, 5) || null,
        dayArr: t.seg_day_arr || t.day_arr || 0,
        inMinutes,
        tomorrow: ahead < 0,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.inMinutes - b.inMinutes);
  return {
    from, to,
    route: data.route,
    total: data.total,
    rows: rows.slice(0, count || MAX),
    rest: Math.max(0, rows.length - (count || MAX)),
    nowMin: now.minutes,
    hhmm: now.hhmm,
    at: data.at,
    error: data.error || null,
  };
}

function tick() {
  for (const s of subs) {
    // The router replaces the page body without an unmount hook, so a removed card is the signal
    // that this subscription no longer has anything to paint.
    if (s.node && !s.node.isConnected) { subs.delete(s); continue; }
    try { s.paint(); } catch { /* a detached card must never break the timer */ }
  }
  if (!subs.size) { clearInterval(timer); timer = null; }
}

function ensureTimer() {
  if (timer) return;
  timer = setInterval(tick, 60000);
}

// Watch a saved route. `render(view)` is called immediately (if cached), after the fetch, and once
// every minute for the countdown. `node` is the element being painted; when it is removed from the
// page the subscription unsubscribes itself. Returns an unsubscribe function.
export function watchRoute(from, to, count, render, node) {
  const sub = {
    node,
    paint: () => {
      const hit = cache.get(key(from, to));
      if (!hit) return;
      // A stale entry is refreshed quietly; the countdown keeps working from the cached clocks.
      if (Date.now() - hit.at > TTL) load(from, to, true).then((d) => { if (subs.has(sub)) render(compute(from, to, count, d)); });
      render(compute(from, to, count, hit.data));
    },
    // The first fetch has not answered yet: show the loading state exactly once.
    boot: () => { if (!cache.get(key(from, to))) render(compute(from, to, count, null)); },
  };
  subs.add(sub);
  ensureTimer();
  sub.boot();
  load(from, to).then((d) => { if (subs.has(sub)) render(compute(from, to, count, d)); });
  return () => { subs.delete(sub); };
}

// A compact card block for one saved route: next departures with a countdown, or a clear reason
// when there is nothing direct (the planner still finds transfers). The returned element carries an
// `__unsub` escape hatch so a caller that rebuilds its list can detach immediately instead of
// waiting for the next timer tick to notice the card is gone.
export function routeBlock(from, to, count = MAX) {
  const body = h('div', { class: 'rt-body' }, h('span', { class: 'small muted' }, 'Memuat keberangkatan…'));
  const paint = (v) => {
    body.replaceChildren();
    if (v.loading) { body.append(h('span', { class: 'small muted' }, 'Memuat keberangkatan…')); return; }
    if (v.error) { body.append(h('span', { class: 'small muted' }, 'Data tidak dapat dimuat. Periksa koneksi Anda.')); return; }
    if (!v.rows.length) {
      body.append(h('span', { class: 'small muted' }, 'Tidak ada KA langsung untuk rute ini.'),
        h('a', { class: 'rt-more', href: '#/rencana?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to) }, 'Cari dengan transit →'));
      return;
    }
    v.rows.forEach((r, i) => {
      const soon = r.inMinutes <= 30;
      body.append(h('a', {
        class: 'rt-row' + (i === 0 ? ' rt-first' : ''), href: '#/kereta/' + encodeURIComponent(r.id),
        'aria-label': 'KA ' + (r.no || '') + ' ' + (r.name || '') + ' berangkat ' + r.dep,
      },
      h('span', { class: 'rt-time' }, r.dep, r.tomorrow ? h('span', { class: 'rt-tom' }, 'besok') : null),
      h('span', { class: 'rt-train' }, h('b', {}, r.no || 'KA'), ' ', h('span', { class: 'rt-name' }, r.name || '')),
      h('span', { class: 'rt-in' + (soon ? ' soon' : '') }, soon ? (r.inMinutes <= 1 ? 'sekarang' : fmtIn(r.inMinutes)) : fmtIn(r.inMinutes))));
    });
    body.append(h('span', { class: 'rt-foot small muted' }, 'pola jadwal · ' + v.hhmm + ' WIB'
      + (v.rest ? ' · ' + v.rest + ' KA lain' : '')));
  };
  body.__unsub = watchRoute(from, to, count, paint, body);
  return body;
}
