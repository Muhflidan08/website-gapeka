PRAGMA foreign_keys = ON;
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
CREATE TABLE IF NOT EXISTS stations (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT, area TEXT, island TEXT,
  kab_kota TEXT, provinsi TEXT, lat REAL, lon REAL,
  area_source TEXT, area_match TEXT, master_code TEXT,
  in_master_list INTEGER NOT NULL DEFAULT 0, in_schedules INTEGER NOT NULL DEFAULT 0,
  note_layanan TEXT, data_flags TEXT
);
CREATE INDEX IF NOT EXISTS idx_st_name ON stations(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_st_area ON stations(area);
CREATE TABLE IF NOT EXISTS categories (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS trains (
  id TEXT PRIMARY KEY, no TEXT NOT NULL, name TEXT, relasi TEXT, source TEXT, region_doc TEXT,
  category TEXT NOT NULL REFERENCES categories(id), subcategory TEXT, class TEXT,
  facultative INTEGER NOT NULL DEFAULT 0, operator TEXT, km TEXT, dep TEXT, arr TEXT,
  origin_station TEXT, dest_station TEXT, n_stops INTEGER, pair_group TEXT,
  kelas_raw TEXT, jadwal_doc TEXT, unmapped_stations TEXT,
  version_id TEXT NOT NULL DEFAULT '2026' REFERENCES gapeka_versions(id),
  legacy_train_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_tr_no ON trains(no COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_tr_name ON trains(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_tr_cat ON trains(category);
CREATE TABLE IF NOT EXISTS train_areas (
  train_id TEXT NOT NULL REFERENCES trains(id) ON DELETE CASCADE, area TEXT NOT NULL,
  version_id TEXT NOT NULL DEFAULT '2026' REFERENCES gapeka_versions(id),
  PRIMARY KEY (train_id, area)
);
CREATE INDEX IF NOT EXISTS idx_ta_area ON train_areas(area);
-- kind: start | end | stop | stop_unscheduled | pass | single_time | unknown
CREATE TABLE IF NOT EXISTS stops (
  train_id TEXT NOT NULL REFERENCES trains(id) ON DELETE CASCADE, seq INTEGER NOT NULL,
  station_id TEXT NOT NULL REFERENCES stations(id),
  arr TEXT, day_arr INTEGER, dep TEXT, day_dep INTEGER,
  kind TEXT NOT NULL, note TEXT, raw TEXT, flags TEXT,
  version_id TEXT NOT NULL DEFAULT '2026' REFERENCES gapeka_versions(id),
  PRIMARY KEY (train_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_stops_station ON stops(station_id);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

-- Admin data management: history of every manual edit / import (the data DB is the source of truth once admins edit it)
CREATE TABLE IF NOT EXISTS change_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')),
  actor_id INTEGER, actor_name TEXT, entity TEXT NOT NULL, entity_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create','update','delete','replace_stops')),
  source TEXT NOT NULL DEFAULT 'manual', import_id INTEGER, old_json TEXT, new_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_chg_entity ON change_log(entity, entity_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_chg_id ON change_log(id DESC);
CREATE TABLE IF NOT EXISTS import_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')),
  actor_id INTEGER, actor_name TEXT, filename TEXT, format TEXT, entity TEXT, mode TEXT,
  total INTEGER, created INTEGER, updated INTEGER, unchanged INTEGER, skipped INTEGER, failed INTEGER,
  status TEXT, backup TEXT, errors TEXT
);

-- Station coordinates: provenance + every candidate from every source (auditable; nothing is overwritten silently)
CREATE TABLE IF NOT EXISTS coord_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')), actor_id INTEGER, actor_name TEXT,
  sources TEXT NOT NULL, counts TEXT NOT NULL, applied INTEGER NOT NULL DEFAULT 0, backup TEXT, report TEXT
);
CREATE TABLE IF NOT EXISTS coord_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL, station_code TEXT NOT NULL, source TEXT NOT NULL, role TEXT NOT NULL,
  src_code TEXT, src_name TEXT, src_ref TEXT, lat REAL, lon REAL, method TEXT NOT NULL, flags TEXT, issue TEXT, chosen INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_cc_station ON coord_candidates(station_code, run_id DESC);

-- Crossings (persilangan/penyusulan) from the journey-book annotation dataset. Kept as its own
-- standalone table: the dataset is authoritative and does NOT depend on the app's scheduled stops,
-- so importing it never touches stations/trains/stops. One row per event, both trains flattened.
-- Times keep the source's HH:MM:SS (some are :30); `gap_minutes` is the dataset's own wall-clock gap
-- and is stored as-is (never recomputed from `day`).
CREATE TABLE IF NOT EXISTS crossing_events (
  id TEXT PRIMARY KEY,
  jenis TEXT NOT NULL CHECK (jenis IN ('persilangan','penyusulan')),
  station_code TEXT NOT NULL, station_name TEXT,
  a_no TEXT NOT NULL, a_name TEXT, a_relasi TEXT, a_role TEXT, a_status TEXT,
  a_arr TEXT, a_dep TEXT, a_ref TEXT, a_day INTEGER, a_seq INTEGER, a_page INTEGER, a_qual TEXT,
  a_found INTEGER,
  b_no TEXT NOT NULL, b_name TEXT, b_relasi TEXT, b_role TEXT, b_status TEXT,
  b_arr TEXT, b_dep TEXT, b_ref TEXT, b_day INTEGER, b_seq INTEGER, b_page INTEGER, b_qual TEXT,
  b_found INTEGER,
  gap_minutes INTEGER, verify TEXT NOT NULL, summary TEXT,
  sources TEXT,
  version_id TEXT NOT NULL DEFAULT '2026' REFERENCES gapeka_versions(id),
  dataset TEXT NOT NULL DEFAULT 'persilangan_ka_gapeka_jawa_2026',
  imported_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_xing_station ON crossing_events(station_code);
CREATE INDEX IF NOT EXISTS idx_xing_a ON crossing_events(a_no);
CREATE INDEX IF NOT EXISTS idx_xing_b ON crossing_events(b_no);
CREATE INDEX IF NOT EXISTS idx_xing_version ON crossing_events(version_id);
