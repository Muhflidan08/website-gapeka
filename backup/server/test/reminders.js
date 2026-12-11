const assert = require('assert');

// Departure reminders: pure selection logic + one end-to-end insert against a temporary app DB.
async function main() {
  const { minutesOf, localParts, dueReminders, runReminders } = require('../src/reminders');
  const { openApp } = require('../src/appdb');

  assert.equal(minutesOf('09:35'), 9 * 60 + 35);
  assert.equal(minutesOf('24:00'), null, 'out-of-range time is not a departure');
  assert.equal(minutesOf(''), null);

  // Fixed offset means the wall clock is deterministic regardless of the test machine's timezone.
  const at = (iso) => new Date(iso);
  const p = localParts(at('2026-12-10T02:30:00Z'), 420);   // 09:30 WIB
  assert.equal(p.minutes, 9 * 60 + 30);
  assert.equal(p.date, '2026-12-10');

  const trains = {
    T1: { no: '1', name: 'Argo Bromo Anggrek', dep: '10:15', origin_name: 'Gambir' },   // in 45 min
    T2: { no: '2', name: 'Serayu', dep: '09:30', origin_name: 'Pasar Senen' },           // now
    T3: { no: '3', name: 'Gajayana', dep: '08:00', origin_name: 'Malang' },              // already left
    T4: { no: '4', name: 'Taksaka', dep: '11:00', origin_name: 'Gambir' },               // 90 min away
    T5: { no: '5', name: 'Lokal', dep: null, origin_name: 'Bandung' },                   // not scheduled
  };
  const byId = (id) => trains[id] || null;
  const favorites = [
    { userId: 1, ref: 'T1' }, { userId: 1, ref: 'T2' }, { userId: 1, ref: 'T3' },
    { userId: 2, ref: 'T4' }, { userId: 2, ref: 'T5' }, { userId: 2, ref: 'gone' },
  ];
  const due = dueReminders({ favorites, trainById: byId, now: at('2026-12-10T02:30:00Z'), windowMin: 60, tzOffsetMin: 420 });
  assert.deepEqual(due.map((d) => d.trainId).sort(), ['T1', 'T2'], 'only favorites inside the 60-minute window');
  const t1 = due.find((d) => d.trainId === 'T1');
  assert.equal(t1.mins, 45);
  assert.equal(t1.date, '2026-12-10');
  assert.equal(t1.key, 'dep:T1:2026-12-10:10:15');
  assert.equal(due.find((d) => d.trainId === 'T2').mins, 0, 'departing now is 0 minutes, not negative');

  // Wider window pulls in T4; an earlier departure never fires from the past.
  const wide = dueReminders({ favorites, trainById: byId, now: at('2026-12-10T02:30:00Z'), windowMin: 120, tzOffsetMin: 420 });
  assert.deepEqual(wide.map((d) => d.trainId).sort(), ['T1', 'T2', 'T4']);
  assert.equal(wide.find((d) => d.trainId === 'T4').mins, 90);

  // ---- end-to-end: insert once, dedupe on the next tick
  const appdb = openApp(':memory:');
  appdb.prepare("INSERT INTO users (email,username,display_name,password_hash) VALUES ('r@x.id','rina','Rina','x')").run();
  const uid = appdb.prepare("SELECT id FROM users WHERE username='rina'").get().id;
  appdb.prepare("INSERT INTO favorites (user_id,kind,ref) VALUES (?,'train','T1')").run(uid);
  const db = { prepare: () => ({ get: (id) => (id === 'T1' ? trains.T1 : null) }) };
  const now = at('2026-12-10T02:30:00Z');
  assert.equal(runReminders({ db, appdb, now, windowMin: 60, tzOffsetMin: 420 }), 1);
  const rows = appdb.prepare("SELECT type,message,dedupe_key,link FROM notifications WHERE user_id=?").all(uid);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].type, 'departure');
  assert.equal(rows[0].dedupe_key, 'dep:T1:2026-12-10:10:15');
  assert.equal(rows[0].link, '#/kereta/T1');
  assert(/Argo Bromo Anggrek/.test(rows[0].message) && /45 menit lagi/.test(rows[0].message));
  assert.equal(runReminders({ db, appdb, now, windowMin: 60, tzOffsetMin: 420 }), 0, 'second tick is deduped');
  assert.equal(appdb.prepare('SELECT COUNT(*) c FROM notifications').get().c, 1);
  // Tomorrow the same departure is a new reminder again.
  assert.equal(runReminders({ db, appdb, now: at('2026-12-11T02:30:00Z'), windowMin: 60, tzOffsetMin: 420 }), 1, 'next day fires again');

  // Unread badge ignores archived notifications (the realm of the inbox endpoints).
  console.log('REMINDERS OK');
}
main().catch((e) => { console.error(e); process.exit(1); });
