// Field reports ("laporan lapangan"): readers tell the rest of the app what they observe right now —
// a delay on a train, how crowded a station is, whether the AC works. Aggregates are shown on the
// train/station pages and on a small community page.
//
// Rules that keep the numbers honest:
// - Reports are only counted for "today" in WIB (Asia/Jakarta), whatever the server's zone is.
// - One report per reader, target and kind per day; sending again replaces the previous answer, so a
//   reader can change their mind without inflating a count. Options that answer the same question
//   (delay buckets, how busy a station is) sit in one `group` and stay mutually exclusive: picking
//   "on time" after "big delay" replaces the old answer instead of counting twice.
// - Everything shown concerns the current WIB day only: a delay observed yesterday says nothing about
//   today's trip, and "today" is what a reader showing up at the station cares about.
const express = require('express');
const { httpError } = require('./http');
const { int } = require('./util');
const { limiter } = require('./ratelimit');

const IST_OFFSET_MIN = 7 * 60;
// "Today" in WIB as YYYY-MM-DD. Using the calendar day (not a 24h window) matches how people talk
// about their trip and rolls over at midnight Jakarta time.
const todayWib = (now = Date.now()) => new Date(now + IST_OFFSET_MIN * 60000).toISOString().slice(0, 10);

const TYPES = {
  train: {
    label: 'Kereta',
    kinds: {
      // The three delay buckets answer one question ("was it late?"), so they share a group and are
      // mutually exclusive per reader per day. The stored kind is always the option's own key.
      on_time: { label: 'Tepat waktu', tone: 'ok', group: 'delay' },
      delay_small: { label: 'Terlambat < 15 mnt', tone: 'warn', group: 'delay' },
      delay_big: { label: 'Terlambat > 15 mnt', tone: 'bad', group: 'delay' },
      crowded: { label: 'Ramyai / penuh', tone: 'warn' },
      calm: { label: 'Lega', tone: 'ok' },
      ac_off: { label: 'AC tidak dingin', tone: 'warn' },
    },
  },
  station: {
    label: 'Stasiun',
    kinds: {
      crowded: { label: 'Ramyai', tone: 'warn', group: 'busy' },
      normal: { label: 'Normal', tone: 'ok', group: 'busy' },
      quiet: { label: 'Lengang', tone: 'ok', group: 'busy' },
      queue_long: { label: 'Antrean loket panjang', tone: 'warn' },
      clean: { label: 'Bersih', tone: 'ok' },
      dirty: { label: 'Kotor', tone: 'warn' },
    },
  },
};

// What a report refers to, in the timetable DB. Returns a human label plus the fields the pages keep.
function target(db, type, id) {
  if (type === 'train') {
    const row = db.prepare('SELECT t.id,t.no,t.name,t.relasi,t.class,t.category FROM trains t WHERE t.id=?').get(id);
    if (!row) return null;
    return { id: row.id, type, label: 'KA ' + row.no + ' ' + row.name, href: '#/kereta/' + encodeURIComponent(row.id), meta: row.relasi || '', category: row.category, today: todayWib() };
  }
  const row = db.prepare('SELECT code,name,area FROM stations WHERE code=? COLLATE NOCASE').get(id);
  if (!row) return null;
  return { id: row.code, type, label: 'Stasiun ' + row.name, href: '#/stasiun/' + encodeURIComponent(row.code), meta: row.area || '', today: todayWib() };
}

// The aggregate the pages render: all counting happens in the app DB, over today's reports.
function summary(appdb, t) {
  const spec = TYPES[t.type];
  const since = t.today;
  const rows = appdb.prepare(`SELECT kind, COUNT(*) n, MAX(updated_at) last FROM field_reports
    WHERE target_type=? AND target_id=? AND reported_for=? GROUP BY kind`).all(t.type, t.id, since);
  const kinds = rows.map((r) => { const k = spec.kinds[r.kind] || {}; return { kind: r.kind, label: k.label || r.kind, tone: k.tone || 'muted', count: r.n }; });
  const total = rows.reduce((s, r) => s + r.n, 0);
  // Delay verdict: mostly late vs mostly on time is more honest than inventing an average minute count.
  let delay = null;
  if (t.type === 'train') {
    const pick = (v) => (rows.find((x) => x.kind === v) || {}).n || 0;
    const n = pick('on_time') + pick('delay_small') + pick('delay_big');
    if (n) delay = { total: n, on_time: pick('on_time'), delay_small: pick('delay_small'), delay_big: pick('delay_big'),
      verdict: pick('delay_big') > n / 2 ? 'sering terlambat lebih dari 15 menit' : pick('on_time') > n / 2 ? 'umumnya tepat waktu' : 'campuran tepat waktu dan terlambat' };
  }
  return { type: t.type, id: t.id, label: t.label, href: t.href, meta: t.meta, date: since, total, kinds, delay,
    latest: rows.reduce((m, r) => (r.last > m ? r.last : m), '') || null };
}

// Everything the client needs: the public aggregate, the options to offer, and the reader's own
// answers for today (empty when signed out). Options whose stored value the reader already has are
// reported as picked so the UI can show them as selected.
function hydrate(appdb, t, userId) {
  const out = summary(appdb, t);
  const mineRows = userId
    ? appdb.prepare('SELECT kind, note, updated_at FROM field_reports WHERE user_id=? AND target_type=? AND target_id=? AND reported_for=?')
      .all(userId, t.type, t.id, out.date)
    : [];
  out.kinds_spec = Object.entries(TYPES[t.type].kinds).map(([kind, k]) => ({
    kind, label: k.label, tone: k.tone, group: k.group || null,
    picked: mineRows.some((m) => m.kind === kind),
  }));
  out.mine = mineRows.map((m) => ({ kind: m.kind, note: m.note, at: m.updated_at }));
  out.can_report = !!userId;
  return out;
}

module.exports = (db, appdb) => {
  const r = express.Router();
  // One report per target per reader per day is enforced by the table itself; this limiter only stops
  // a script from hammering many different targets. Cheap and per-user, so honest readers never see it.
  const lim = limiter({ windowMs: 3600e3, max: 60, key: (req) => 'u' + (req.user ? req.user.id : req.ip), message: 'Terlalu banyak laporan. Coba lagi nanti.' });
  r.limits = { lim };

  // Public read: the summary plus the reader's own answers (if signed in).
  r.get('/summary', (req, res) => {
    const type = String(req.query.type || ''), id = String(req.query.id || '').trim();
    if (!TYPES[type]) throw httpError(400, 'Jenis laporan tidak valid.');
    if (!id || id.length > 80) throw httpError(400, 'Target laporan tidak valid.');
    const t = target(db, type, id);
    if (!t) throw httpError(404, type === 'train' ? 'KA tidak ditemukan.' : 'Stasiun tidak ditemukan.');
    const out = hydrate(appdb, t, req.user ? req.user.id : null);
    res.json(out);
  });

  // Community pulse: the busiest targets today (trains and stations), for the community page.
  r.get('/recent', (req, res) => {
    const limit = int(req.query.limit, 8, 1, 24);
    const today = todayWib();
    const rows = appdb.prepare(`SELECT target_type, target_id, COUNT(*) n, COUNT(DISTINCT user_id) people FROM field_reports
      WHERE reported_for=? GROUP BY target_type, target_id ORDER BY n DESC, target_id LIMIT ?`).all(today, limit);
    const items = rows.map((x) => {
      const t = target(db, x.target_type, x.target_id);
      if (!t) return null;   // data removed from the timetable: skip rather than show a dead link
      return { ...summary(appdb, t), people: x.people };
    }).filter(Boolean);
    const totals = appdb.prepare(`SELECT COUNT(*) n, COUNT(DISTINCT user_id) people FROM field_reports WHERE reported_for=?`).get(today);
    res.json({ date: today, items, totals: { reports: totals.n, people: totals.people } });
  });

  r.post('/', lim, (req, res) => {
    if (!req.user) throw httpError(401, 'Masuk untuk mengirim laporan lapangan.');
    const type = String(req.body.type || ''), id = String(req.body.id || '').trim(), kind = String(req.body.kind || '');
    const note = String(req.body.note ?? '').trim();
    if (!TYPES[type]) throw httpError(400, 'Jenis laporan tidak valid.', 'type');
    if (!TYPES[type].kinds[kind]) throw httpError(400, 'Pilih kondisi yang sesuai.', 'kind');
    if (!id || id.length > 80) throw httpError(400, 'Target laporan tidak valid.', 'id');
    if (note.length > 140) throw httpError(400, 'Catatan maksimal 140 karakter.', 'note');
    const t = target(db, type, id);
    if (!t) throw httpError(404, type === 'train' ? 'KA tidak ditemukan.' : 'Stasiun tidak ditemukan.');
    const day = todayWib();
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    // Options in the same group answer one question, so switching ("big delay" → "on time") must
    // remove the earlier answer first; the unique index then keeps one row per question per day.
    const grp = TYPES[type].kinds[kind].group;
    if (grp) {
      const siblings = Object.entries(TYPES[type].kinds).filter(([, k]) => k.group === grp).map(([k]) => k);
      appdb.prepare(`DELETE FROM field_reports WHERE user_id=? AND target_type=? AND target_id=? AND reported_for=?
        AND kind IN (${siblings.map(() => '?').join(',')})`).run(req.user.id, type, t.id, day, ...siblings);
    }
    appdb.prepare(`INSERT INTO field_reports (user_id,target_type,target_id,kind,note,reported_for,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,target_type,target_id,kind,reported_for) DO UPDATE SET note=excluded.note, updated_at=excluded.updated_at`)
      .run(req.user.id, type, t.id, kind, note || null, day, now, now);
    res.status(201).json(hydrate(appdb, t, req.user.id));
  });

  // Withdraw the reader's own answer (a single option, or a whole group by sending its name).
  r.delete('/:kind', (req, res) => {
    if (!req.user) throw httpError(401, 'Masuk untuk mengubah laporan.');
    const type = String(req.query.type || ''), id = String(req.query.id || '').trim(), kind = String(req.params.kind);
    const spec = TYPES[type];
    const isGroup = spec && Object.values(spec.kinds).some((k) => k.group === kind);
    if (!spec || (!spec.kinds[kind] && !isGroup)) throw httpError(400, 'Laporan tidak valid.');
    const t = target(db, type, id);
    if (!t) throw httpError(404, 'Target laporan tidak ditemukan.');
    const where = isGroup
      ? { sql: `user_id=? AND target_type=? AND target_id=? AND reported_for=? AND kind IN (${Object.entries(spec.kinds).filter(([, k]) => k.group === kind).map(() => '?').join(',')})`,
        args: [req.user.id, type, t.id, todayWib(), ...Object.entries(spec.kinds).filter(([, k]) => k.group === kind).map(([k]) => k)] }
      : { sql: 'user_id=? AND target_type=? AND target_id=? AND reported_for=? AND kind=?', args: [req.user.id, type, t.id, todayWib(), kind] };
    appdb.prepare('DELETE FROM field_reports WHERE ' + where.sql).run(...where.args);
    res.json({ ok: true });
  });

  return r;
};

module.exports.TYPES = TYPES;
module.exports.summary = summary;
module.exports.target = target;
module.exports.todayWib = todayWib;
