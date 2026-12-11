const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const { migrate } = require('../src/db/migrate');

function mkLegacyDb(file) {
  const db = new Database(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE stations (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT, area TEXT, island TEXT, kab_kota TEXT, provinsi TEXT, lat REAL, lon REAL, area_source TEXT, area_match TEXT, master_code TEXT, in_master_list INTEGER NOT NULL DEFAULT 0, in_schedules INTEGER NOT NULL DEFAULT 0, note_layanan TEXT, data_flags TEXT);
    CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE trains (
      id TEXT PRIMARY KEY, no TEXT NOT NULL, name TEXT, relasi TEXT, source TEXT, region_doc TEXT,
      category TEXT NOT NULL REFERENCES categories(id), subcategory TEXT, class TEXT,
      facultative INTEGER NOT NULL DEFAULT 0, operator TEXT, km TEXT, dep TEXT, arr TEXT,
      origin_station TEXT, dest_station TEXT, n_stops INTEGER, pair_group TEXT,
      kelas_raw TEXT, jadwal_doc TEXT, unmapped_stations TEXT
    );
    CREATE TABLE train_areas (train_id TEXT NOT NULL REFERENCES trains(id) ON DELETE CASCADE, area TEXT NOT NULL, PRIMARY KEY(train_id, area));
    CREATE TABLE stops (
      train_id TEXT NOT NULL REFERENCES trains(id) ON DELETE CASCADE, seq INTEGER NOT NULL,
      station_id TEXT NOT NULL REFERENCES stations(id),
      arr TEXT, day_arr INTEGER, dep TEXT, day_dep INTEGER, kind TEXT NOT NULL, note TEXT, raw TEXT, flags TEXT,
      PRIMARY KEY(train_id, seq)
    );
    INSERT INTO categories VALUES ('jarak_jauh','Jarak Jauh');
    INSERT INTO stations (id,code,name) VALUES ('STN-GMR','GMR','Gambir');
    INSERT INTO stations (id,code,name) VALUES ('STN-SLO','SLO','Solo Balapan');
    INSERT INTO trains VALUES ('JAWA:14','14','Argo Lawu','GMR-SLO','s1','Jawa','jarak_jauh','KAJJ','EKSEKUTIF',0,'KAI','571','08:00','15:00','STN-GMR','STN-SLO',2,'P1',NULL,NULL,'[]');
    INSERT INTO train_areas VALUES ('JAWA:14','DAOP1');
    INSERT INTO stops VALUES ('JAWA:14',1,'STN-GMR',NULL,NULL,'08:00',0,'start',NULL,NULL,NULL);
    INSERT INTO stops VALUES ('JAWA:14',2,'STN-SLO','15:00',0,NULL,NULL,'end',NULL,NULL,NULL);
  `);
  db.close();
}

(function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-ver-'));
  const dbFile = path.join(dir, 'gapeka.db');
  mkLegacyDb(dbFile);

  const db = new Database(dbFile);
  const r = migrate(db, path.join(__dirname, '..', 'migrations', 'gapeka'));
  assert.deepEqual(r.applied, ['001_add_gapeka_versioning.sql']);

  // version row exists
  const v = db.prepare("SELECT id,name,status FROM gapeka_versions WHERE id='2026'").get();
  assert.deepEqual(v, { id: '2026', name: 'GAPEKA 2026', status: 'active' });

  // old data preserved + backfilled
  const t = db.prepare('SELECT id,version_id,legacy_train_id,name FROM trains WHERE id=?').get('JAWA:14');
  assert.equal(t.id, 'JAWA:14');
  assert.equal(t.version_id, '2026');
  assert.equal(t.legacy_train_id, 'JAWA:14');
  assert.equal(t.name, 'Argo Lawu');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM stops WHERE train_id=? AND version_id=?').get('JAWA:14','2026').c, 2);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM train_areas WHERE train_id=? AND version_id=?').get('JAWA:14','2026').c, 1);

  // rerun is idempotent
  const r2 = migrate(db, path.join(__dirname, '..', 'migrations', 'gapeka'));
  assert.deepEqual(r2.applied, []);
  db.close();

  // open() path also migrates legacy DBs (idempotent plumbing)
  const { open } = require('../src/db');
  const db2 = open(false, dbFile);
  const t2 = db2.prepare('SELECT version_id,legacy_train_id FROM trains WHERE id=?').get('JAWA:14');
  assert.equal(t2.version_id, '2026');
  assert.equal(t2.legacy_train_id, 'JAWA:14');
  db2.close();

  console.log('VERSIONING-MIGRATION OK');
})();
