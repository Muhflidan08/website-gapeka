const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const { migrate, status } = require('../src/db/migrate');

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-mig-')); }

(function main() {
  // empty dir => no-op
  {
    const db = new Database(':memory:');
    const dir = path.join(tmpDir(), 'migrations');
    const r = migrate(db, dir);
    assert.deepEqual(r.applied, []);
    assert.deepEqual(r.pending, []);
    const s = status(db, dir);
    assert.deepEqual(s.applied, []);
    assert.deepEqual(s.pending, []);
    db.close();
  }

  // applies in lexical order, records applied, ignores non-sql
  {
    const db = new Database(':memory:');
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, '002_second.sql'), "CREATE TABLE t2(id INTEGER PRIMARY KEY); INSERT INTO t2(id) VALUES (2);");
    fs.writeFileSync(path.join(dir, '001_first.sql'), "CREATE TABLE t1(id INTEGER PRIMARY KEY); INSERT INTO t1(id) VALUES (1);");
    fs.writeFileSync(path.join(dir, 'README.txt'), 'ignore me');
    const r1 = migrate(db, dir);
    assert.deepEqual(r1.applied, ['001_first.sql', '002_second.sql']);
    assert.deepEqual(r1.pending, ['001_first.sql', '002_second.sql']);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM t1').get().c, 1);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM t2').get().c, 1);

    // rerun is idempotent
    const r2 = migrate(db, dir);
    assert.deepEqual(r2.applied, []);
    assert.deepEqual(r2.pending, []);

    // new pending migration is detected/applied
    fs.writeFileSync(path.join(dir, '003_third.sql'), "CREATE TABLE t3(id INTEGER PRIMARY KEY);");
    const st = status(db, dir);
    assert.deepEqual(st.pending, ['003_third.sql']);
    assert.equal(st.applied.length, 2);
    const r3 = migrate(db, dir);
    assert.deepEqual(r3.applied, ['003_third.sql']);
    assert.deepEqual(status(db, dir).pending, []);
    db.close();
  }

  // dry-run reports pending but does not apply
  {
    const db = new Database(':memory:');
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, '001_one.sql'), "CREATE TABLE t(id INTEGER PRIMARY KEY);");
    const r = migrate(db, dir, { dryRun: true });
    assert.equal(r.dryRun, true);
    assert.deepEqual(r.applied, []);
    assert.deepEqual(r.pending, ['001_one.sql']);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='t'").all();
    assert.equal(tables.length, 0);
    // not recorded either
    const rec = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").all();
    // ensureTable was called, but no migration row inserted
    const rows = db.prepare('SELECT name FROM schema_migrations').all();
    assert.deepEqual(rows, []);
    db.close();
  }

  // failed migration does not record partial application
  {
    const db = new Database(':memory:');
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, '001_bad.sql'), "CREATE TABLE ok(id INTEGER); CREATE TABLE broken(");
    assert.throws(() => migrate(db, dir));
    const rows = db.prepare('SELECT name FROM schema_migrations').all();
    assert.deepEqual(rows, []);
    // transactional: first statement rolled back
    const ok = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ok'").all();
    assert.equal(ok.length, 0);
    db.close();
  }

  console.log('MIGRATE OK');
})();
