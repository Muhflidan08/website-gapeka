-- 001_add_gapeka_versioning.sql
-- Stage 3A (additive, forward-only): add GAPEKA version plumbing with default "2026".
-- Safe for existing single-version DBs; does not remove/rename existing IDs.

CREATE TABLE IF NOT EXISTS gapeka_versions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  effective_from TEXT,
  effective_to TEXT,
  source TEXT,
  notes TEXT,
  imported_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO gapeka_versions (id, name, status, source)
VALUES ('2026', 'GAPEKA 2026', 'active', 'KP-DJKA 2026');

ALTER TABLE trains ADD COLUMN version_id TEXT NOT NULL DEFAULT '2026';
ALTER TABLE trains ADD COLUMN legacy_train_id TEXT;

ALTER TABLE train_areas ADD COLUMN version_id TEXT NOT NULL DEFAULT '2026';
ALTER TABLE stops ADD COLUMN version_id TEXT NOT NULL DEFAULT '2026';

UPDATE trains SET version_id = '2026' WHERE version_id IS NULL OR version_id = '';
UPDATE trains SET legacy_train_id = id WHERE legacy_train_id IS NULL OR legacy_train_id = '';
UPDATE train_areas SET version_id = '2026' WHERE version_id IS NULL OR version_id = '';
UPDATE stops SET version_id = '2026' WHERE version_id IS NULL OR version_id = '';

CREATE INDEX IF NOT EXISTS idx_tr_version ON trains(version_id);
CREATE INDEX IF NOT EXISTS idx_tr_version_legacy ON trains(version_id, legacy_train_id);
CREATE INDEX IF NOT EXISTS idx_ta_version ON train_areas(version_id);
CREATE INDEX IF NOT EXISTS idx_stops_version ON stops(version_id);

