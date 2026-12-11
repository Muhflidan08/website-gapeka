const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const DB_PATH = process.env.GAPEKA_DB || path.join(__dirname, '..', '..', 'data', 'gapeka.db');

function ensureColumns(db, table, cols) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  for (const [name, sqlType] of Object.entries(cols)) {
    if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${sqlType}`);
  }
}

function migrateGapekaVersioning(db) {
  // Additive/idempotent plumbing for Stage 3A: default version "2026" with full compatibility.
  db.exec(`CREATE TABLE IF NOT EXISTS gapeka_versions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
    effective_from TEXT,
    effective_to TEXT,
    source TEXT,
    notes TEXT,
    imported_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.prepare(`INSERT OR IGNORE INTO gapeka_versions (id,name,status,source) VALUES ('2026','GAPEKA 2026','active','KP-DJKA 2026')`).run();

  ensureColumns(db, 'trains', {
    version_id: "TEXT NOT NULL DEFAULT '2026'",
    legacy_train_id: 'TEXT',
  });
  ensureColumns(db, 'train_areas', { version_id: "TEXT NOT NULL DEFAULT '2026'" });
  ensureColumns(db, 'stops', { version_id: "TEXT NOT NULL DEFAULT '2026'" });

  // Backfill for existing DBs created before versioning plumbing.
  db.exec(`UPDATE trains SET version_id = '2026' WHERE version_id IS NULL OR version_id = ''`);
  db.exec(`UPDATE trains SET legacy_train_id = id WHERE legacy_train_id IS NULL OR legacy_train_id = ''`);
  db.exec(`UPDATE train_areas SET version_id = '2026' WHERE version_id IS NULL OR version_id = ''`);
  db.exec(`UPDATE stops SET version_id = '2026' WHERE version_id IS NULL OR version_id = ''`);

  db.exec(`CREATE INDEX IF NOT EXISTS idx_tr_version ON trains(version_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tr_version_legacy ON trains(version_id, legacy_train_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ta_version ON train_areas(version_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_stops_version ON stops(version_id)`);
}

function open(readonly = false, file = DB_PATH) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file, { readonly });
  if (!readonly) { db.pragma('journal_mode = WAL'); db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')); }   // idempotent: adds newer tables to an existing DB
  db.pragma('foreign_keys = ON');
  if (!readonly) {   // columns added after the first release (CREATE TABLE IF NOT EXISTS never alters existing tables)
    ensureColumns(db, 'stations', { coord_status: 'TEXT', coord_source: 'TEXT', coord_ref: 'TEXT', coord_method: 'TEXT', coord_flags: 'TEXT', coord_updated_at: 'TEXT', coord_note: 'TEXT' });
    migrateGapekaVersioning(db);
  }
  return db;
}
module.exports = { open, DB_PATH };
