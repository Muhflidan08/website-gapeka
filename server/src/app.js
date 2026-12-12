const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const path = require('path');
const { open } = require('./db');
const { openApp } = require('./appdb');
const { sessions, csrfGuard } = require('./auth');
const mailer = require('./mailer');
const { HttpError } = require('./http');
const { UP_DIR } = require('./uploads');
const { buildRoutes, allowedFor, closest } = require('./route-table');
const VERSION = require('../package.json').version;
function createApp(db = open(false), appdb = openApp()) {
  const app = express();
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
  const sess = sessions(appdb);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { useDefaults: false, directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'],
    connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"] } } }));
  app.use(cors({ origin: process.env.CORS_ORIGIN || false }));
  app.use(express.json({ limit: '100kb' }));
  app.use((req, _res, next) => { if (!req.body || typeof req.body !== 'object') req.body = {}; next(); });
  app.use('/api', (_q, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use('/api', sess.middleware, csrfGuard);
  const authRouter = require('./routes/auth')(appdb, sess, mailer);
  app.use('/api/auth', authRouter);
  app.use('/api/favorites', require('./routes/favorites')(db, appdb));
  const posts = require('./routes/posts')(db, appdb);
  const reports = require('./routes/reports')(appdb);
  const messages = require('./routes/messages')(appdb);
  const users = require('./routes/users')(appdb);
  const friends = require('./routes/friends')(appdb);
  app.use('/api/posts', posts);
  app.use('/api/comments', require('./routes/comments')(appdb, posts.limits.actLimit));
  app.use('/api/notifications', require('./routes/notifications')(appdb));
  app.use('/api/messages', messages);
  app.use('/api/reports', reports);
  const field = require('./fieldreports')(db, appdb);
  app.use('/api/field', field);
  app.use('/api/admin', require('./routes/admin')(db, appdb));
  app.use('/api/friends', friends);
  // Liveness probe. Must be mounted before the `users` router, whose GET /:username would
  // otherwise swallow /api/health as an unknown profile.
  app.get('/api/health', (_req, res) => res.json({ ok: true, version: VERSION }));
  app.use('/api', users);
  app.locals.limits = { ...authRouter.limits, ...posts.limits, ...reports.limits, ...users.limits, ...friends.limits, ...messages.limits, ...field.limits }; app.locals.appdb = appdb; app.locals.db = db;
  app.use('/uploads', express.static(UP_DIR, { maxAge: '30d', immutable: true, index: false, dotfiles: 'ignore' }));
  app.use('/api', require('./routes/meta')(db));
  // Dataset download lives under /api/stations but must be mounted before the stations router:
  // its GET /:code would otherwise swallow /dataset.
  app.use('/api/stations', require('./routes/dataset')(db));
  app.use('/api/trains', require('./routes/trains')(db));
  app.use('/api/stations', require('./routes/stations')(db));
  app.use('/api/journeys', require('./routes/journeys')(db));
  app.use('/api/crossings', require('./routes/crossings')(db));

  // Route table is introspected lazily, once, after every router is mounted.
  const routeTable = () => (app.locals.routes || (app.locals.routes = buildRoutes(app)));

  // Small self-documenting index of the mounted endpoints.
  app.get('/api', (_req, res) => {
    const rows = routeTable().filter((row) => row.path === '/api' || row.path.startsWith('/api/'));
    const groups = new Map();
    for (const row of rows) {
      const segs = row.path.split('/').filter(Boolean);            // ['api','users',':username']
      const prefix = '/' + segs.slice(0, Math.min(2, segs.length)).join('/');
      if (!groups.has(prefix)) groups.set(prefix, []);
      groups.get(prefix).push({ path: row.path, methods: row.methods });
    }
    res.json({
      name: 'GAPEKA API', version: VERSION, endpoints: rows.length,
      groups: [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([prefix, routes]) => ({ prefix, routes })),
    });
  });

  // Fallback for /api: a real 405 when the path exists but the verb does not (Express has no
  // method-not-allowed handling of its own), otherwise a 404 that is verbose outside production.
  app.use('/api', (req, res) => {
    const requestPath = (req.originalUrl || req.url || '').split('?')[0];
    const allow = allowedFor(routeTable(), requestPath);
    if (allow) {
      res.set('Allow', allow.join(', '));
      return res.status(405).json({ error: `Metode ${req.method} tidak didukung untuk ${requestPath}.`, allow });
    }
    const body = { error: 'Endpoint tidak ditemukan' };
    if (process.env.NODE_ENV !== 'production') {
      body.method = req.method;
      body.path = requestPath;
      const hints = closest(routeTable(), requestPath);
      if (hints.length) body.hints = hints;
    }
    res.status(404).json(body);
  });
  const web = path.join(__dirname, '..', '..', 'web');
  // Browsers still probe /favicon.ico even when index.html declares an inline icon.
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.use(express.static(web));
  // SPA fallback: the app routes client-side with #/..., so a deep link like /komunitas is not a
  // real file. Serve index.html for extension-less paths; keep missing assets as honest 404s.
  app.get(/^\/(?!api(\/|$)|uploads(\/|$))[^.]*$/, (_req, res, next) => {
    res.sendFile(path.join(web, 'index.html'), (err) => { if (err) next(err); });
  });
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, field: err.field });
    if (err.type === 'entity.parse.failed' || err.status === 400) return res.status(400).json({ error: 'Permintaan tidak valid.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Permintaan terlalu besar.' });
    console.error(err); res.status(500).json({ error: 'Terjadi kesalahan server' }); });
  return app;
}
module.exports = { createApp };
