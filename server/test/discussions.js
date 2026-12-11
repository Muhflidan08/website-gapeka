// Sesi 9: per-train discussion. Reuses community posts with a train_id association; the train feed
// must be isolated per train, validated against the schedule DB, and hydrated with the train metadata.
const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
process.env.GAPEKA_UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'gapeka-disc-'));
const { createApp } = require('../src/app');
const { openApp } = require('../src/appdb');
const { open } = require('../src/db');
const appdb = openApp(':memory:');
const db = open(true);
const app = createApp(db, appdb);
const srv = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port;
  const J = () => ({ c: '' });
  const call = async (j, method, url, body) => {
    const isForm = body instanceof FormData;
    const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'gapeka', ...(isForm ? {} : { 'content-type': 'application/json' }), ...(j.c ? { cookie: j.c } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) { const m = /^sid=([^;]*)/.exec(sc); j.c = m && m[1] ? 'sid=' + m[1] : ''; }
    let json = null; try { json = await r.json(); } catch {} return [r.status, json, r];
  };
  const reset = () => Object.values(app.locals.limits).forEach((l) => l.reset && l.reset());
  const reg = async (name) => { const j = J(); const [s] = await call(j, 'POST', '/api/auth/register', { email: name + '@x.id', username: name, password: 'kereta2026' }); assert.equal(s, 201); return j; };
  const form = (fields) => { const f = new FormData(); Object.entries(fields).forEach(([k, v]) => f.append(k, v)); return f; };
  const E = encodeURIComponent;
  try {
    const t = db.prepare("SELECT id, no, name FROM trains WHERE category='jarak_jauh' ORDER BY id LIMIT 2").all();
    assert(t.length === 2, 'need two trains in the dataset'); const [t1, t2] = t;
    const a = await reg('dina'), b = await reg('ega');

    // ---- validation
    let s, j;
    [s] = await call(J(), 'POST', '/api/posts', form({ caption: 'x', train: t1.id })); assert.equal(s, 401, 'login required');
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: 'halo', train: 'NOPE:0' })); assert.equal(s, 400);
    assert.equal(j.field, 'train');
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: 'Diskusi ' + t1.no, train: t1.id, category: 'diskusi' })); assert.equal(s, 201); const d1 = j;
    assert.equal(d1.train.id, t1.id); assert.equal(d1.train.no, t1.no); assert.equal(d1.train.name, t1.name);
    [s, j] = await call(b, 'POST', '/api/posts', form({ caption: 'Tanya jadwal ' + t1.name, train: t1.id, category: 'tanya' })); assert.equal(s, 201); const d2 = j;
    [s, j] = await call(b, 'POST', '/api/posts', form({ caption: 'KA lain', train: t2.id, category: 'diskusi' })); assert.equal(s, 201);

    // ---- per-train feed
    [s, j] = await call(J(), 'GET', '/api/posts?train=' + E(t1.id)); assert.equal(j.total, 2);
    assert(j.items.every((p) => p.train && p.train.id === t1.id), 'feed isolated per train');
    assert.equal(j.items[0].id, d2.id, 'newest first inside the train feed');
    [s, j] = await call(J(), 'GET', '/api/posts?train=' + E(t2.id)); assert.equal(j.total, 1);
    [s, j] = await call(J(), 'GET', '/api/posts?train=' + E('NOPE:0')); assert.equal(j.total, 0, 'unknown train -> empty, not an error');
    // The general feed still includes train posts and exposes the train badge data.
    [s, j] = await call(J(), 'GET', '/api/posts'); assert.equal(j.total, 3);
    assert(j.items.every((p) => p.train), 'train metadata hydrated in the main feed');
    // Combining with the category filter narrows without breaking the train filter.
    [s, j] = await call(J(), 'GET', '/api/posts?train=' + E(t1.id) + '&category=diskusi'); assert.equal(j.total, 1); assert.equal(j.items[0].id, d1.id);
    // Posts without a train carry train: null so the UI can skip the badge.
    [s, j] = await call(a, 'POST', '/api/posts', form({ caption: 'tanpa KA' })); assert.equal(s, 201); assert.equal(j.train, null);

    // ---- edit keeps / changes the association
    [s, j] = await call(a, 'PATCH', '/api/posts/' + d1.id, { caption: 'Diskusi diperbarui' }); assert.equal(s, 200); assert.equal(j.train.id, t1.id, 'train kept when not supplied');
    [s, j] = await call(a, 'PATCH', '/api/posts/' + d1.id, { train: t2.id }); assert.equal(s, 200); assert.equal(j.train.id, t2.id);
    [s, j] = await call(J(), 'GET', '/api/posts?train=' + E(t1.id)); assert.equal(j.total, 1, 'moved post left the first train');
    [s, j] = await call(a, 'PATCH', '/api/posts/' + d1.id, { train: 'NOPE:0' }); assert.equal(s, 400);

    // ---- detail view matches the feed metadata
    [s, j] = await call(J(), 'GET', '/api/posts/' + d2.id); assert.equal(s, 200); assert.equal(j.train.id, t1.id);

    // ---- an untagged post can be later attached to a train
    [s, j] = await call(a, 'GET', '/api/posts?user=dina'); const bare = j.items.find((p) => p.caption === 'tanpa KA');
    [s, j] = await call(a, 'PATCH', '/api/posts/' + bare.id, { train: t1.id }); assert.equal(s, 200); assert.equal(j.train.no, t1.no);
    reset();
    console.log('DISCUSSIONS OK', { train: t1.id, second: t2.id });
  } catch (e) { console.error('DISCUSSIONS FAIL', e); process.exitCode = 1; } finally { srv.close(); }
});
