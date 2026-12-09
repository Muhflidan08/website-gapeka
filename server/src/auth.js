const crypto = require('crypto');
const { promisify } = require('util');
const { url } = require('./uploads');
const scrypt = promisify(crypto.scrypt);
const N = 16384, R = 8, P = 1, KEYLEN = 64;
// Session lifetime is configurable; 7 days by default.
function sessionMs() {
  const h = Number(process.env.GAPEKA_SESSION_HOURS);
  return (Number.isFinite(h) && h >= 1 && h <= 8760 ? h : 168) * 3600 * 1000;
}
const SESSION_MS = sessionMs();
const COOKIE = 'sid';

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const dk = await scrypt(pw, salt, KEYLEN, { N, r: R, p: P });
  return ['scrypt', N, R, P, salt.toString('base64'), dk.toString('base64')].join('$');
}
async function verifyPassword(pw, stored) {
  const [alg, n, r, p, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const dk = await scrypt(pw, Buffer.from(salt, 'base64'), expected.length, { N: +n, r: +r, p: +p });
  return crypto.timingSafeEqual(dk, expected);
}
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
function parseCookies(h) {
  const out = {};
  String(h || '').split(';').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) out[kv.slice(0, i).trim()] = decodeURIComponent(kv.slice(i + 1).trim()); });
  return out;
}
const cookieOpts = () => ({ httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' });

function sessions(appdb) {
  const insert = appdb.prepare('INSERT INTO sessions (token_hash,user_id,expires_at,user_agent) VALUES (?,?,?,?)');
  const find = appdb.prepare(`SELECT s.token_hash, s.created_at, s.expires_at, s.user_agent, u.id, u.email, u.username, u.display_name, u.role, u.status, u.avatar
    FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`);
  const del = appdb.prepare('DELETE FROM sessions WHERE token_hash=?');
  const sweep = appdb.prepare('DELETE FROM sessions WHERE expires_at < ?');
  const drop = (res) => res.clearCookie(COOKIE, cookieOpts());
  return {
    ttl: SESSION_MS,
    create(res, userId, ua) {
      const token = newToken();
      sweep.run(Date.now() - 30 * 864e5);   // drop rows that expired over a month ago
      insert.run(sha256(token), userId, Date.now() + SESSION_MS, String(ua || '').slice(0, 200));
      res.cookie(COOKIE, token, { ...cookieOpts(), maxAge: SESSION_MS });
    },
    destroy(req, res) {
      const t = parseCookies(req.headers.cookie)[COOKIE]; if (t) del.run(sha256(t));
      res.clearCookie(COOKIE, cookieOpts());
    },
    destroyAll(userId) { appdb.prepare('DELETE FROM sessions WHERE user_id=?').run(userId); },
    // Details of the current session (for the "Sesi" tab).
    info(req) {
      const t = parseCookies(req.headers.cookie)[COOKIE];
      const row = t && find.get(sha256(t));
      if (!row) return null;
      const others = appdb.prepare('SELECT COUNT(*) c FROM sessions WHERE user_id=? AND token_hash!=? AND expires_at>?').get(row.id, row.token_hash, Date.now()).c;
      return { created_at: row.created_at, expires_at: row.expires_at, ttl_ms: SESSION_MS, user_agent: row.user_agent || '', other_sessions: others };
    },
    middleware(req, res, next) {
      req.user = null;
      const t = parseCookies(req.headers.cookie)[COOKIE];
      if (t) {
        const row = find.get(sha256(t));
        if (row && row.expires_at > Date.now() && row.status === 'active') {
          req.user = { id: row.id, email: row.email, username: row.username, display_name: row.display_name, role: row.role, avatar: url(row.avatar) };
        } else if (row) {
          // Keep the row briefly so the next request can report "session expired" (useful UX),
          // then let the periodic sweep remove it.
          if (row.expires_at <= Date.now()) req.sessionExpired = true;
          else del.run(row.token_hash);          // revoked/disabled account: no special message
          drop(res);
        }
      }
      next();
    },
  };
}
const requireAuth = (req, res, next) => req.user ? next()
  : res.status(401).json(req.sessionExpired
    ? { error: 'Sesi Anda telah berakhir, silakan masuk kembali.', code: 'session_expired' }
    : { error: 'Anda harus masuk terlebih dahulu.' });
const requireRole = (role) => (req, res, next) => (!req.user ? res.status(401).json({ error: 'Anda harus masuk terlebih dahulu.' }) : req.user.role === role ? next() : res.status(403).json({ error: 'Anda tidak memiliki akses.' }));
// CSRF: state-changing requests need a custom header (cannot be set cross-site without CORS preflight, and CORS is off)
// and, when the browser sends Origin, it must match the Host.
function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'gapeka') return res.status(403).json({ error: 'Permintaan ditolak (CSRF).' });
  const o = req.get('origin');
  if (o) { try { if (new URL(o).host !== req.get('host')) return res.status(403).json({ error: 'Permintaan ditolak (origin).' }); } catch { return res.status(403).json({ error: 'Permintaan ditolak (origin).' }); } }
  next();
}
// ---- email verification (soft): an account works before confirming; confirming only records the time.
// A verification link is bound to (user, current email), so changing the email invalidates old links.
const VERIFY_TTL_MS = 24 * 3600 * 1000;
const VERIFY_RESEND_MS = 60 * 1000;   // one link per minute per account
// better-sqlite3 binds Date via .valueOf(); millisecond timestamps are stored as integers.
const issueVerify = (appdb, user) => {
  const token = newToken();
  appdb.prepare('UPDATE email_verifications SET used=1 WHERE user_id=? AND used=0').run(user.id);
  appdb.prepare('INSERT INTO email_verifications (token_hash,user_id,email,expires_at,used,sent_at) VALUES (?,?,?,?,0,?)')
    .run(sha256(token), user.id, user.email, Date.now() + VERIFY_TTL_MS, Date.now());
  return token;
};
const findVerify = (appdb, token) => {
  if (!token) return null;
  const row = appdb.prepare('SELECT * FROM email_verifications WHERE token_hash=? AND used=0').get(sha256(token));
  return row && row.expires_at > Date.now() ? row : null;
};
// How long until the user may request another link (0 when allowed now).
const verifyCooldown = (appdb, userId) => {
  const last = appdb.prepare('SELECT MAX(sent_at) t FROM email_verifications WHERE user_id=?').get(userId).t || 0;
  return Math.max(0, last + VERIFY_RESEND_MS - Date.now());
};
module.exports = { hashPassword, verifyPassword, sha256, newToken, sessions, requireAuth, requireRole, csrfGuard, parseCookies, SESSION_MS,
  VERIFY_TTL_MS, VERIFY_RESEND_MS, issueVerify, findVerify, verifyCooldown };
