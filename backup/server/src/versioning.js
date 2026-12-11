const DEFAULT_VERSION = '2026';

function hasVersioning(db) {
  try {
    const t = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='gapeka_versions'").get();
    if (!t) return false;
    const cols = db.prepare("PRAGMA table_info(trains)").all().some((c) => c.name === 'version_id');
    return cols;
  } catch {
    return false;
  }
}

function resolveVersionId(db, requested) {
  const req = String(requested || '').trim();
  if (!hasVersioning(db)) return req || DEFAULT_VERSION;
  if (req) {
    const row = db.prepare('SELECT id FROM gapeka_versions WHERE id=?').get(req);
    if (row) return row.id;
  }
  const active = db.prepare("SELECT id FROM gapeka_versions WHERE status='active' ORDER BY imported_at DESC, id DESC LIMIT 1").get();
  if (active) return active.id;
  const any = db.prepare('SELECT id FROM gapeka_versions ORDER BY id DESC LIMIT 1').get();
  return any ? any.id : DEFAULT_VERSION;
}

// Version ids double as the suffix in cloned train ids, so keep them short and filesystem-safe.
const VALID_VERSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const validVersionId = (id) => VALID_VERSION_ID.test(String(id || ''));

const VERSION_FIELDS = ['name', 'status', 'effective_from', 'effective_to', 'source', 'notes'];
const STATUSES = ['draft', 'active', 'archived'];

function listVersions(db) {
  if (!hasVersioning(db)) return { active: DEFAULT_VERSION, items: [{ id: DEFAULT_VERSION, name: 'GAPEKA 2026', status: 'active' }] };
  const items = db.prepare(`SELECT id,name,status,effective_from,effective_to,source,notes,imported_at FROM gapeka_versions
    ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, id DESC`).all();
  const counts = db.prepare('SELECT version_id, COUNT(*) c FROM trains GROUP BY version_id').all();
  const byId = Object.fromEntries(counts.map((x) => [x.version_id, x.c]));
  const stopCounts = db.prepare('SELECT version_id, COUNT(*) c FROM stops GROUP BY version_id').all();
  const stopsById = Object.fromEntries(stopCounts.map((x) => [x.version_id, x.c]));
  items.forEach((v) => { v.trains = byId[v.id] || 0; v.stops = stopsById[v.id] || 0; });
  const active = items.find((x) => x.status === 'active') || items[0] || { id: DEFAULT_VERSION };
  return { active: active.id, items };
}

// Only one version may be active; activating also un-archives the target.
function activateVersion(db, id) {
  const v = db.prepare('SELECT id FROM gapeka_versions WHERE id=?').get(id);
  if (!v) return null;
  db.transaction(() => {
    db.prepare("UPDATE gapeka_versions SET status='archived' WHERE status='active' AND id<>?").run(id);
    db.prepare("UPDATE gapeka_versions SET status='active' WHERE id=?").run(id);
  })();
  return v.id;
}

// Copy every train (metadata + stops + areas) from `from` to `to`. Stations/categories are shared.
// Train ids are global primary keys, so a copy that collides gets a "#V<version>" suffix.
function cloneVersion(db, from, to, { actor = null } = {}) {
  const src = db.prepare('SELECT id FROM gapeka_versions WHERE id=?').get(from);
  if (!src) return { error: 'Versi sumber tidak ditemukan.' };
  const dst = db.prepare('SELECT id FROM gapeka_versions WHERE id=?').get(to);
  if (!dst) return { error: 'Versi tujuan tidak ditemukan.' };
  const existing = db.prepare('SELECT COUNT(*) c FROM trains WHERE version_id=?').get(to).c;
  if (existing) return { error: 'Versi tujuan masih memiliki ' + existing + ' KA. Pilih versi kosong atau buat versi baru.' };
  const trains = db.prepare('SELECT * FROM trains WHERE version_id=?').all(from);
  const suffix = '#V' + to;
  const mkId = (id) => (db.prepare('SELECT 1 FROM trains WHERE id=?').get(id) ? id + suffix : id);
  const insTrain = db.prepare(`INSERT INTO trains (id,no,name,relasi,source,region_doc,category,subcategory,class,facultative,operator,km,dep,arr,origin_station,dest_station,n_stops,pair_group,kelas_raw,jadwal_doc,unmapped_stations,version_id,legacy_train_id)
    VALUES (@id,@no,@name,@relasi,@source,@region_doc,@category,@subcategory,@class,@facultative,@operator,@km,@dep,@arr,@origin_station,@dest_station,@n_stops,@pair_group,@kelas_raw,@jadwal_doc,@unmapped_stations,@version_id,@legacy_train_id)`);
  const insStop = db.prepare(`INSERT INTO stops (train_id,seq,station_id,arr,day_arr,dep,day_dep,kind,note,raw,flags,version_id)
    VALUES (@train_id,@seq,@station_id,@arr,@day_arr,@dep,@day_dep,@kind,@note,@raw,@flags,@version_id)`);
  const insArea = db.prepare('INSERT OR IGNORE INTO train_areas (train_id,area,version_id) VALUES (?,?,?)');
  const tr = db.transaction(() => {
    const map = new Map();
    for (const t of trains) {
      const id = mkId(t.id); map.set(t.id, id);
      insTrain.run({ ...t, id, version_id: to, legacy_train_id: t.legacy_train_id || t.id });
    }
    for (const t of trains) {
      const id = map.get(t.id);
      db.prepare('SELECT * FROM stops WHERE train_id=? ORDER BY seq').all(t.id).forEach((s) => insStop.run({ ...s, train_id: id, version_id: to }));
      db.prepare('SELECT area FROM train_areas WHERE train_id=?').all(t.id).forEach((a) => insArea.run(id, a.area, to));
    }
  });
  tr();
  return { trains: trains.length, from, to };
}

module.exports = { DEFAULT_VERSION, hasVersioning, resolveVersionId, validVersionId, listVersions, activateVersion, cloneVersion, VERSION_FIELDS, STATUSES };
