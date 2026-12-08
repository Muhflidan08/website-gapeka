const express = require('express');
const { hashPassword, verifyPassword, sha256, newToken, requireAuth } = require('../auth');
const { audit } = require('../appdb');
const { limiter } = require('../ratelimit');
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const USER = /^[A-Za-z0-9_]{3,24}$/;
const bad = (res, msg, field) => res.status(400).json({ error: msg, field });
const str = (v) => (typeof v === 'string' ? v : '');
function validPassword(pw) { return pw.length >= 8 && pw.length <= 128 && /[A-Za-z]/.test(pw) && /\d/.test(pw); }
const PW_MSG = 'Kata sandi minimal 8 karakter dan mengandung huruf dan angka.';
const publicUser = (u) => ({ id: u.id, username: u.username, display_name: u.display_name, email: u.email, role: u.role });
let DUMMY = null;

module.exports = (appdb, sess, mailer) => {
  const r = express.Router();
  const regLimit = limiter({ windowMs: 3600e3, max: 10, message: 'Terlalu banyak pendaftaran dari alamat ini. Coba lagi nanti.' });
  const loginIp = limiter({ windowMs: 15 * 60e3, max: 20 });
  const loginId = limiter({ windowMs: 15 * 60e3, max: 8, key: (req) => 'id:' + str(req.body && req.body.identifier).toLowerCase().slice(0, 100) });
  const forgotLimit = limiter({ windowMs: 3600e3, max: 5 });
  r.limits = { regLimit, loginIp, loginId, forgotLimit };

  r.post('/register', regLimit, async (req, res) => {
    const email = str(req.body.email).trim(), username = str(req.body.username).trim(), name = str(req.body.display_name).trim() || username, pw = str(req.body.password);
    if (!EMAIL.test(email)) return bad(res, 'Format email tidak valid.', 'email');
    if (!USER.test(username)) return bad(res, 'Username 3–24 karakter: huruf, angka, atau garis bawah.', 'username');
    if (name.length < 1 || name.length > 50) return bad(res, 'Nama tampilan 1–50 karakter.', 'display_name');
    if (!validPassword(pw)) return bad(res, PW_MSG, 'password');
    const exists = appdb.prepare('SELECT 1 FROM users WHERE email=? OR username=?').get(email, username);
    if (exists) return res.status(409).json({ error: 'Email atau username sudah terpakai.' });
    const info = appdb.prepare('INSERT INTO users (email,username,display_name,password_hash) VALUES (?,?,?,?)').run(email, username, name, await hashPassword(pw));
    audit(appdb, info.lastInsertRowid, 'register', username);
    sess.create(res, info.lastInsertRowid, req.get('user-agent'));
    res.status(201).json({ user: { id: Number(info.lastInsertRowid), username, display_name: name, email, role: 'user' } });
  });

  r.post('/login', loginIp, loginId, async (req, res) => {
    const id = str(req.body.identifier).trim(), pw = str(req.body.password);
    if (!id || !pw || pw.length > 128) return bad(res, 'Isi email/username dan kata sandi.');
    const u = appdb.prepare('SELECT * FROM users WHERE email=? OR username=?').get(id, id);
    DUMMY ||= await hashPassword('dummy-password-1');
    const ok = await verifyPassword(pw, u ? u.password_hash : DUMMY);   // equalise timing for unknown users
    if (!u || !ok) { audit(appdb, u && u.id, 'login_failed', id.slice(0, 60)); return res.status(401).json({ error: 'Email/username atau kata sandi salah.' }); }
    if (u.status !== 'active') return res.status(403).json({ error: 'Akun dinonaktifkan. Hubungi admin.' });
    appdb.prepare("UPDATE users SET last_login_at=datetime('now') WHERE id=?").run(u.id);
    audit(appdb, u.id, 'login', u.username);
    sess.create(res, u.id, req.get('user-agent'));
    res.json({ user: publicUser(u) });
  });

  r.post('/logout', (req, res) => { sess.destroy(req, res); res.json({ ok: true }); });
  r.post('/logout-all', requireAuth, (req, res) => { sess.destroyAll(req.user.id); sess.destroy(req, res); res.json({ ok: true }); });
  r.get('/me', (req, res) => {
    if (!req.user && req.sessionExpired) return res.status(401).json({ error: 'Sesi Anda telah berakhir, silakan masuk kembali.', code: 'session_expired' });
    res.json({ user: req.user });
  });
  r.get('/session', requireAuth, (req, res) => {
    const info = sess.info(req);
    res.json(info || { created_at: null, expires_at: null, ttl_ms: sess.ttl, user_agent: '', other_sessions: 0 });
  });

  r.patch('/me', requireAuth, (req, res) => {
    const name = str(req.body.display_name).trim();
    if (name.length < 1 || name.length > 50) return bad(res, 'Nama tampilan 1–50 karakter.', 'display_name');
    appdb.prepare('UPDATE users SET display_name=? WHERE id=?').run(name, req.user.id);
    res.json({ user: { ...req.user, display_name: name } });
  });

  r.post('/password', requireAuth, loginIp, async (req, res) => {
    const cur = str(req.body.current_password), nw = str(req.body.new_password);
    const u = appdb.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    if (!(await verifyPassword(cur, u.password_hash))) return res.status(403).json({ error: 'Kata sandi saat ini salah.', field: 'current_password' });
    if (!validPassword(nw)) return bad(res, PW_MSG, 'new_password');
    appdb.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await hashPassword(nw), u.id);
    sess.destroyAll(u.id); sess.create(res, u.id, req.get('user-agent'));   // sign out other devices, keep this one
    audit(appdb, u.id, 'password_change', u.username);
    res.json({ ok: true });
  });

  // Always answers the same way so that it cannot be used to discover which emails are registered.
  r.post('/forgot', forgotLimit, async (req, res) => {
    const email = str(req.body.email).trim();
    const u = EMAIL.test(email) && appdb.prepare("SELECT * FROM users WHERE email=? AND status='active'").get(email);
    if (u) {
      const token = newToken();
      appdb.prepare('INSERT INTO password_resets (token_hash,user_id,expires_at) VALUES (?,?,?)').run(sha256(token), u.id, Date.now() + 3600e3);
      audit(appdb, u.id, 'password_reset_requested', u.username);
      try { await mailer.sendReset(u, token); } catch (e) { console.error('mailer error', e.message); }
    }
    res.json({ ok: true, message: 'Jika email terdaftar, tautan reset kata sandi telah dikirim.' });
  });

  r.post('/reset', loginIp, async (req, res) => {
    const token = str(req.body.token), pw = str(req.body.password);
    if (!validPassword(pw)) return bad(res, PW_MSG, 'password');
    const row = token && appdb.prepare('SELECT * FROM password_resets WHERE token_hash=? AND used=0').get(sha256(token));
    if (!row || row.expires_at < Date.now()) return res.status(400).json({ error: 'Tautan reset tidak valid atau sudah kedaluwarsa.' });
    appdb.transaction(() => {
      appdb.prepare('UPDATE password_resets SET used=1 WHERE token_hash=?').run(row.token_hash);
    })();
    appdb.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await hashPassword(pw), row.user_id);
    sess.destroyAll(row.user_id);
    audit(appdb, row.user_id, 'password_reset', null);
    res.json({ ok: true });
  });
  return r;
};
