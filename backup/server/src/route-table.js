// Route introspection used by the /api fallbacks (405 for a wrong verb, a helpful 404 otherwise)
// and by the GET /api index. Express 5 keeps the mount prefix on `layer.rawPath`, so nested
// routers (e.g. /api/admin -> /data/coords) can be rebuilt into full paths.

const norm = (p) => {
  let s = String(p == null ? '' : p).replace(/\/{2,}/g, '/');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s || '/';
};
const lower = (p) => norm(p).toLowerCase();
const parts = (p) => lower(p).split('/');

// Express routing is case-insensitive and ignores a trailing slash (strict routing is off),
// so compare segment shapes with those same rules instead of exact strings.
function sameShape(routePath, requestPath) {
  const a = parts(routePath), b = parts(requestPath);
  if (a.length !== b.length) return false;
  return a.every((seg, i) => seg.startsWith(':') || seg === b[i]);
}

// Every registered route as { path, methods[] }, recursively through mounted routers.
// One row per path: Express registers each verb as its own layer, so merge them.
function buildRoutes(app) {
  const byPath = new Map();
  const walk = (stack, prefix) => {
    for (const layer of stack || []) {
      if (layer.route) {
        // RegExp-mounted routes (the SPA fallback) cannot be described as paths; skip them.
        if (typeof layer.route.path !== 'string') continue;
        const p = norm(prefix + layer.route.path);
        const row = byPath.get(p) || { path: p, methods: [] };
        for (const m of Object.keys(layer.route.methods || {})) {
          const up = m.toUpperCase();
          if (!row.methods.includes(up)) row.methods.push(up);
        }
        byPath.set(p, row);
        continue;
      }
      if (layer.name === 'router' && layer.handle && Array.isArray(layer.handle.stack)) {
        walk(layer.handle.stack, prefix + (layer.rawPath || ''));
      }
    }
  };
  walk(app.router && app.router.stack, '');
  const rows = [...byPath.values()];
  // Express answers HEAD wherever GET is registered.
  for (const row of rows) if (row.methods.includes('GET') && !row.methods.includes('HEAD')) row.methods.push('HEAD');
  rows.forEach((row) => row.methods.sort());
  return rows;
}

// null when the path matches no route at all; otherwise the methods that path accepts.
function allowedFor(routes, requestPath) {
  const hits = routes.filter((r) => sameShape(r.path, requestPath));
  if (!hits.length) return null;
  const allow = new Set(['OPTIONS']);
  hits.forEach((r) => r.methods.forEach((m) => allow.add(m)));
  return [...allow].sort();
}

// Levenshtein distance, abandoned once it exceeds `max` (paths are short, so this stays cheap).
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// Nearest known routes for a dev-only "did you mean" hint. Restricted to the same first group
// (/api/<group>/...) so unrelated paths never get suggested; a typo usually stays in its group.
function closest(routes, requestPath, max = 3) {
  const target = lower(requestPath);
  const segs = target.split('/').filter(Boolean);
  const group = segs.slice(0, 2).join('/');
  const inGroup = routes.filter((r) => lower(r.path).split('/').filter(Boolean).slice(0, 2).join('/') === group);
  const pool = inGroup.length > 1 ? inGroup : routes;
  const budget = Math.max(2, Math.ceil(target.length / 4));
  const seen = new Set();
  return pool
    .map((r) => ({ path: r.path, methods: r.methods, d: distance(target, lower(r.path), budget) }))
    .filter((x) => x.d <= budget)
    .sort((x, y) => x.d - y.d || x.path.localeCompare(y.path))
    .filter((x) => !seen.has(x.path) && seen.add(x.path))
    .slice(0, max)
    .map((x) => ({ path: x.path, methods: x.methods }));
}

module.exports = { norm, sameShape, buildRoutes, allowedFor, closest };
