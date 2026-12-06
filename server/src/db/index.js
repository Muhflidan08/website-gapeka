const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const DB_PATH = process.env.GAPEKA_DB || path.join(__dirname, '..', '..', 'data', 'gapeka.db');
function open(readonly = false, file = DB_PATH) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file, { readonly });
  if (!readonly) { db.pragma('journal_mode = WAL'); db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')); }   // idempotent: adds newer tables to an existing DB
  db.pragma('foreign_keys = ON');
  if (!readonly) {   // columns added after the first release (CREATE TABLE IF NOT EXISTS never alters existing tables)
    const have = new Set(db.prepare('PRAGMA table_info(stations)').all().map((c) => c.name));
    for (const [c, t] of Object.entries({ coord_status: 'TEXT', coord_source: 'TEXT', coord_ref: 'TEXT', coord_method: 'TEXT', coord_flags: 'TEXT', coord_updated_at: 'TEXT', coord_note: 'TEXT' })) if (!have.has(c)) db.exec(`ALTER TABLE stations ADD COLUMN ${c} ${t}`);
  }
  return db;
}
module.exports = { open, DB_PATH };
