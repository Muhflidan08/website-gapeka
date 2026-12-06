const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);
const N = 16384, R = 8, P = 1, KEYLEN = 64;
const SESSION_MS = 14 * 24 * 3600 * 1000;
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
  const find = appdb.prepare(`SELECT s.token_hash, s.expires_at, u.id, u.email, u.username, u.display_name, u.role, u.status, u.avatar
    FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`);
  const del = appdb.prepare('DELETE FROM sessions WHERE token_hash=?');
  return {
    create(res, userId, ua) {
      const token = newToken();
      insert.run(sha256(token), userId, Date.now() + SESSION_MS, String(ua || '').slice(0, 200));
      res.cookie(COOKIE, token, { ...cookieOpts(), maxAge: SESSION_MS });
    },
    destroy(req, res) {
      const t = parseCookies(req.headers.cookie)[COOKIE]; if (t) del.run(sha256(t));
      res.clearCookie(COOKIE, cookieOpts());
    },
    destroyAll(userId) { appdb.prepare('DELETE FROM sessions WHERE user_id=?').run(userId); },
    middleware(req, _res, next) {
      req.user = null;
      const t = parseCookies(req.headers.cookie)[COOKIE];
      if (t) {
        const row = find.get(sha256(t));
        if (row && row.expires_at > Date.now() && row.status === 'active') {
          req.user = { id: row.id, email: row.email, username: row.username, display_name: row.display_name, role: row.role, avatar: row.avatar };
        } else if (row) del.run(row.token_hash);
      }
      next();
    },
  };
}
const requireAuth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Anda harus masuk terlebih dahulu.' }));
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
module.exports = { hashPassword, verifyPassword, sha256, newToken, sessions, requireAuth, requireRole, csrfGuard, parseCookies };
