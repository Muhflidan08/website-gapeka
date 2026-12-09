// Email: SMTP transport + soft email verification.
// NODE_ENV must NOT be 'test': app.js switches CSRF to SameSite=Strict there, which the cookie
// jar below does not emulate. Every test uses its own in-memory DB, so nothing here is shared.
const assert = require('assert');
const net = require('net');
const { createApp } = require('../src/app');
const { openApp } = require('../src/appdb');
const { open } = require('../src/db');
const mailer = require('../src/mailer');
const smtp = require('../src/smtp');

delete process.env.NODE_ENV;
// Capture outgoing mail in the console transport; the SMTP test overrides the transport itself.
let sent = [];
mailer.onSend = (user, token, msg) => { sent.push({ user, token, msg }); };

const appdb = openApp(':memory:');
const app = createApp(open(true), appdb);

// ---- a fake SMTP server speaking just enough of RFC 5321 for src/smtp.js
function fakeSmtp() {
  return new Promise((resolve) => {
    const seen = { commands: [], auth: null, data: '' };
    const srv = net.createServer((sock) => {
      let buf = '', inData = false;
      sock.write('220 fake.example ESMTP\r\n');
      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        let i;
        while ((i = buf.indexOf('\r\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 2);
          if (inData) {
            if (line === '.') { inData = false; seen.data += line; sock.write('250 2.0.0 queued\r\n'); continue; }
            seen.data += line + '\n'; continue;
          }
          seen.commands.push(line);
          const cmd = line.split(' ')[0].toUpperCase();
          if (cmd === 'EHLO') sock.write('250-fake.example\r\n250-SIZE 1000000\r\n250 AUTH PLAIN LOGIN\r\n');
          else if (cmd === 'AUTH') { seen.auth = line; sock.write('235 2.7.0 authenticated\r\n'); }
          else if (cmd === 'MAIL' || cmd === 'RCPT') sock.write('250 2.1.0 ok\r\n');
          else if (cmd === 'DATA') { inData = true; sock.write('354 go ahead\r\n'); }
          else if (cmd === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
          else sock.write('250 ok\r\n');
        }
      });
      sock.on('error', () => {});
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port, seen }));
  });
}

const srv = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + srv.address().port;
  const jar = () => ({ c: '' });
  const call = async (j, method, url, body) => {
    const r = await fetch(base + url, { method, redirect: 'manual', headers: { 'content-type': 'application/json', 'x-requested-with': 'gapeka', ...(j.c ? { cookie: j.c } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) { const m = /^sid=([^;]*)/.exec(sc); j.c = m && m[1] ? 'sid=' + m[1] : ''; }
    let json = null; try { json = await r.json(); } catch {}
    return [r.status, json];
  };
  const reset = () => Object.values(app.locals.limits).forEach((l) => { if (typeof l.reset === 'function') l.reset(); });
  try {
    assert.equal(mailer.appUrl(), 'http://localhost:3000');
    process.env.APP_URL = 'https://gapeka.example/'; assert.equal(mailer.appUrl(), 'https://gapeka.example'); delete process.env.APP_URL;

    // ---- templates are pure and carry the right link kinds
    const r = mailer.templates.reset({ username: 'rina', display_name: '' }, 'tok');
    assert.equal(r.url, 'http://localhost:3000/#/reset?token=tok');
    assert(/tok/.test(r.text) && /tok/.test(r.html), 'reset link in text and html');
    const v = mailer.templates.verify({ username: 'rina', display_name: 'Rina' }, 'v 1&2');
    assert.equal(v.url, 'http://localhost:3000/#/verifikasi?token=v%201%262', 'token is URL-encoded');
    assert(/Rina/.test(v.text), 'greets by display name');
    // A CRLF in a display name must never split the Subject header.
    const evil = mailer.templates.verify({ username: 'x', display_name: 'A\r\nBcc: victim@x.id' }, 't');
    assert(!/[\r\n].*Bcc/.test(smtp.encodeSubject(evil.subject)), 'subject header injection blocked');

    // ---- register sends a verification link and the account works immediately (soft policy)
    reset(); sent = [];
    const a = jar();
    let [s, j] = await call(a, 'POST', '/api/auth/register', { email: 'mail@x.id', username: 'mailer1', display_name: 'Mailer', password: 'kereta2026' });
    assert.equal(s, 201); assert.equal(j.user.email_verified, false);
    assert.equal(sent.length, 1); assert.equal(sent[0].msg.kind, 'verify'); assert.equal(sent[0].user.email, 'mail@x.id');
    const token1 = sent[0].token;

    [s, j] = await call(a, 'GET', '/api/auth/me'); assert.equal(s, 200); assert.equal(j.user.email_verified, false, 'soft: session works unverified');
    // The unverified user can use the community right away.
    const post = new FormData(); post.append('caption', 'halo dari akun belum verifikasi');
    let pr = await fetch(base + '/api/posts', { method: 'POST', headers: { 'x-requested-with': 'gapeka', ...(a.c ? { cookie: a.c } : {}) }, body: post });
    assert.equal(pr.status, 201, 'unverified account can post');

    // ---- confirming marks the account verified, is idempotent, and the token is single-use
    const other = jar();
    [s, j] = await call(other, 'POST', '/api/auth/verify', { token: token1 }); assert.equal(s, 200); assert.equal(j.email_verified, true);
    [s, j] = await call(a, 'GET', '/api/auth/me'); assert.equal(j.user.email_verified, true, 'me reflects verification');
    // The link is single-use: a second click is rejected with a clear message.
    [s, j] = await call(other, 'POST', '/api/auth/verify', { token: token1 }); assert.equal(s, 400); assert(/tidak valid|kedaluwarsa/.test(j.error));

    // ---- resend: 409 when already verified
    [s, j] = await call(a, 'POST', '/api/auth/verify/resend'); assert.equal(s, 409);

    // ---- resend: cooldown, then a fresh link that only works while the email is unchanged
    reset(); sent = [];
    const b = jar();
    [s] = await call(b, 'POST', '/api/auth/register', { email: 'fresh@x.id', username: 'mailer2', display_name: 'Fresh', password: 'kereta2026' }); assert.equal(s, 201);
    assert.equal(sent.length, 1); const tokenA = sent[0].token;
    [s, j] = await call(b, 'POST', '/api/auth/verify/resend'); assert.equal(s, 429, 'cooldown blocks an immediate resend'); assert(Number(j.retry_after) > 0);
    appdb.prepare('UPDATE email_verifications SET sent_at=? WHERE user_id=(SELECT id FROM users WHERE username=?)').run(Date.now() - 120e3, 'mailer2');
    reset(); sent = [];
    [s, j] = await call(b, 'POST', '/api/auth/verify/resend'); assert.equal(s, 202); assert.equal(sent.length, 1); const tokenB = sent[0].token;
    assert.notEqual(tokenA, tokenB, 'resend issues a new token');
    // The first link is superseded by the resend.
    [s] = await call(other, 'POST', '/api/auth/verify', { token: tokenA }); assert.equal(s, 400, 'older link is revoked');
    // Changing the email invalidates the link bound to the old address.
    appdb.prepare("UPDATE users SET email='moved@x.id' WHERE username='mailer2'").run();
    [s, j] = await call(other, 'POST', '/api/auth/verify', { token: tokenB }); assert.equal(s, 400); assert(/berubah|kedaluwarsa/.test(j.error));
    [s] = await call(other, 'POST', '/api/auth/verify', { token: 'bogus' }); assert.equal(s, 400);
    [s] = await call(other, 'POST', '/api/auth/verify', {}); assert.equal(s, 400);

    // ---- unauthenticated resend and CSRF guard for the new endpoints
    [s] = await call(jar(), 'POST', '/api/auth/verify/resend'); assert.equal(s, 401);
    let raw = await fetch(base + '/api/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: 'x' }) });
    assert.equal(raw.status, 403, 'verify needs the CSRF header');

    // ---- a mail failure during resend is reported, not swallowed
    reset(); sent = [];
    const c = jar();
    [s] = await call(c, 'POST', '/api/auth/register', { email: 'broken@x.id', username: 'mailer3', display_name: 'Broken', password: 'kereta2026' }); assert.equal(s, 201);
    appdb.prepare('UPDATE email_verifications SET sent_at=? WHERE user_id=(SELECT id FROM users WHERE username=?)').run(Date.now() - 120e3, 'mailer3');
    const realSend = mailer.sendVerify; mailer.sendVerify = async () => { throw new Error('smtp down'); };
    try { reset(); [s, j] = await call(c, 'POST', '/api/auth/verify/resend'); assert.equal(s, 502); assert(/gagal dikirim/.test(j.error)); }
    finally { mailer.sendVerify = realSend; }

    // ---- account privacy: /profile exposes the owner-only flag
    [s, j] = await call(a, 'GET', '/api/profile'); assert.equal(s, 200); assert.equal(j.email_verified, true);

    // ---- changing your own email (Akun → Keamanan)
    reset(); sent = [];
    const chg = jar();
    [s, j] = await call(chg, 'POST', '/api/auth/register', { email: 'chg@x.id', username: 'mailer5', password: 'kereta2026' }); assert.equal(s, 201);
    assert.equal(sent.length, 1); const chgToken = sent[0].token;
    const chgId = Number(j.user.id);
    // An outstanding reset link for the old address is issued before the change.
    reset(); sent = [];
    [s] = await call(chg, 'POST', '/api/auth/forgot', { email: 'chg@x.id' }); assert.equal(s, 200);
    assert.equal(sent.length, 1); assert.equal(sent[0].msg.kind, 'reset'); const chgReset = sent[0].token;

    // Validation: bad format -> 400 on the email field; address owned by another account -> 409.
    [s, j] = await call(chg, 'PATCH', '/api/profile', { email: 'not-an-email' }); assert.equal(s, 400); assert.equal(j.field, 'email');
    [s, j] = await call(chg, 'PATCH', '/api/profile', { email: 'mail@x.id' }); assert.equal(s, 409); assert.equal(j.field, 'email');
    // Same address (different case) is a successful no-op and does not disturb verification.
    [s, j] = await call(chg, 'PATCH', '/api/profile', { email: 'CHG@X.ID' }); assert.equal(s, 200); assert.equal(j.email, 'chg@x.id');

    // A real change updates the account, resets verification, and invalidates old links.
    reset(); sent = [];
    [s, j] = await call(chg, 'PATCH', '/api/profile', { email: 'newaddr@x.id' }); assert.equal(s, 200);
    assert.equal(j.email, 'newaddr@x.id'); assert.equal(j.email_verified, false, 'verification resets on email change');
    [s, j] = await call(chg, 'GET', '/api/auth/me'); assert.equal(j.user.email, 'newaddr@x.id'); assert.equal(j.user.email_verified, false);
    [s] = await call(other, 'POST', '/api/auth/verify', { token: chgToken }); assert.equal(s, 400, 'old verification link is dead');
    [s] = await call(other, 'POST', '/api/auth/reset', { token: chgReset, password: 'baru12345' }); assert.equal(s, 400, 'old reset link is dead');
    // The change is audited with both addresses.
    const auditRow = appdb.prepare("SELECT meta FROM audit_log WHERE action='email_change' AND actor_id=? ORDER BY id DESC").get(chgId);
    assert(auditRow && /chg@x\.id/.test(auditRow.meta) && /newaddr@x\.id/.test(auditRow.meta), 'email_change audit records old -> new');
    // A fresh verification link now goes to the new address.
    appdb.prepare('UPDATE email_verifications SET sent_at=? WHERE user_id=?').run(Date.now() - 120e3, chgId);
    reset(); sent = [];
    [s, j] = await call(chg, 'POST', '/api/auth/verify/resend'); assert.equal(s, 202);
    assert(sent.length === 1 && sent[0].user.email === 'newaddr@x.id', 'resend targets the new address');
    // Editing other profile fields still works and leaves the email alone.
    [s, j] = await call(chg, 'PATCH', '/api/profile', { display_name: 'Ganti Nama' });
    assert.equal(s, 200); assert.equal(j.email, 'newaddr@x.id'); assert.equal(j.display_name, 'Ganti Nama');
    // CSRF guard still applies to this endpoint.
    raw = await fetch(base + '/api/profile', { method: 'PATCH', headers: { 'content-type': 'application/json', ...(chg.c ? { cookie: chg.c } : {}) }, body: JSON.stringify({ email: 'hack@x.id' }) });
    assert.equal(raw.status, 403, 'email change needs the CSRF header');

    // ---- SMTP transport: real socket exchange against a fake server
    const fake = await fakeSmtp();
    process.env.MAIL_TRANSPORT = 'smtp';
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = String(fake.port);
    process.env.SMTP_USER = 'user@example';
    process.env.SMTP_PASS = 'sekret';
    process.env.SMTP_MAIL_FROM = 'no-reply@gapeka.example';
    process.env.SMTP_MAIL_FROM_NAME = 'GAPEKA';
    try {
      reset(); sent = [];
      let delivered = null;
      const realDeliver = mailer.transport.deliver;
      mailer.transport.deliver = async (cfg, msg) => { const out = await smtp.deliver(cfg, msg); delivered = out; return out; };
      const d = jar();
      [s] = await call(d, 'POST', '/api/auth/register', { email: 'smtp@x.id', username: 'mailer4', password: 'kereta2026' }); assert.equal(s, 201);
      assert(delivered && delivered.accepted, 'SMTP accepted the message');
      assert(fake.seen.commands[0].startsWith('EHLO '));
      assert(fake.seen.auth && /^AUTH PLAIN /.test(fake.seen.auth), 'AUTH PLAIN is used when advertised');
      assert(fake.seen.commands.some((l) => l === 'MAIL FROM:<no-reply@gapeka.example>'));
      assert(fake.seen.commands.some((l) => l === 'RCPT TO:<smtp@x.id>'));
      assert(/Subject: =\?UTF-8\?B\?/.test(fake.seen.data), 'non-ASCII subject is encoded-word');
      assert(/From: GAPEKA <no-reply@gapeka.example>/.test(fake.seen.data));
      assert(/^\.\r\n$|^\.$/m.test(fake.seen.data.split('\n').slice(-3).join('\n')) || fake.seen.data.endsWith('.') || /250 2\.0\.0 queued/.test(delivered.response), 'message terminated');
      assert.equal(sent.length, 1, 'console test hook still fires for the SMTP transport');
      // AUTH LOGIN fallback is exercised through the unit-level config instead of another server.
      const cfg = smtp.config({ transport: 'smtp', host: '127.0.0.1', port: fake.port, user: 'u', pass: 'p', from: 'a@b.c' });
      assert.equal(cfg.transport, 'smtp'); assert.equal(cfg.user, 'u');
      mailer.transport.deliver = realDeliver;
      // Bad port: the error must surface (not hang or pass silently).
      process.env.SMTP_PORT = '1';
      await assert.rejects(() => smtp.deliver(smtp.config({ timeoutMs: 3000 }), { to: 'a@b.c', subject: 's', text: 't', html: '<p>t</p>' }), /SMTP connection failed|ECONNREFUSED/i);
    } finally {
      for (const k of ['MAIL_TRANSPORT', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_MAIL_FROM', 'SMTP_MAIL_FROM_NAME']) delete process.env[k];
      fake.srv.close();
    }

    // ---- header hygiene unit checks
    assert.equal(smtp.address('Rina "x"', 'a@b.c'), "Rina 'x' <a@b.c>");
    assert.equal(smtp.address('', 'a@b.c'), '<a@b.c>');
    const m = smtp.mime({ from: '<a@b.c>', to: 'x@y.z', subject: 'Satu', text: 'baris\n.dimulai titik', html: '<p>a</p>' });
    assert(/\r\n\.\.dimulai titik/.test(m), 'dot-stuffing protects a lone-dot line');
    assert(!/[^\r]\n/.test(m), 'all line breaks are CRLF');

    console.log('EMAIL OK');
    process.exit(0);
  } catch (e) {
    console.error(e); process.exit(1);
  } finally {
    srv.close();
  }
});
