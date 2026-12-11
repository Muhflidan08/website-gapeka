// Simple in-memory sliding-window limiter (single process). Use Redis or similar if you scale out.
function limiter({ windowMs, max, key = (req) => req.ip, message = 'Terlalu banyak percobaan. Coba lagi nanti.' }) {
  const hits = new Map();
  const timer = setInterval(() => { const now = Date.now(); for (const [k, v] of hits) { const f = v.filter((t) => now - t < windowMs); f.length ? hits.set(k, f) : hits.delete(k); } }, windowMs); timer.unref();
  const mw = (req, res, next) => {
    const k = key(req); const now = Date.now();
    const arr = (hits.get(k) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) { res.set('Retry-After', String(Math.ceil((windowMs - (now - arr[0])) / 1000))); return res.status(429).json({ error: message }); }
    arr.push(now); hits.set(k, arr); next();
  };
  mw.reset = () => hits.clear();
  return mw;
}
module.exports = { limiter };
