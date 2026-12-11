/**
 * Minimal forward-only SQLite migration runner.
 * - Keeps a schema_migrations table (id, name, applied_at).
 * - Applies *.sql files in lexical order that have not been applied.
 * - Each migration runs in a transaction.
 * - No schema/data changes are performed by this module itself.
 */
const fs = require('fs');
const path = require('path');

function ensureTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
}

function listMigrationFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => /^\d+.*\.sql$/i.test(f))
    .sort()
    .map((name) => ({ name, file: path.join(dir, name) }));
}

function migrate(db, dir, { dryRun = false } = {}) {
  ensureTable(db);
  const applied = new Set(db.prepare('SELECT name FROM schema_migrations ORDER BY id').all().map((r) => r.name));
  const pending = listMigrationFiles(dir).filter((m) => !applied.has(m.name));
  const result = { dir, applied: [], pending: pending.map((m) => m.name), dryRun };
  if (dryRun || pending.length === 0) return result;
  const applyOne = db.transaction((m) => {
    const sql = fs.readFileSync(m.file, 'utf8');
    if (sql.trim()) db.exec(sql);
    db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(m.name);
  });
  for (const m of pending) {
    applyOne(m);
    result.applied.push(m.name);
  }
  return result;
}

function status(db, dir) {
  ensureTable(db);
  const appliedRows = db.prepare('SELECT name, applied_at FROM schema_migrations ORDER BY id').all();
  const applied = new Set(appliedRows.map((r) => r.name));
  const files = listMigrationFiles(dir);
  return {
    dir,
    applied: appliedRows,
    pending: files.filter((m) => !applied.has(m.name)).map((m) => m.name),
  };
}

module.exports = { migrate, status, listMigrationFiles };
