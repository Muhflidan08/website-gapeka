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

module.exports = { DEFAULT_VERSION, hasVersioning, resolveVersionId };
