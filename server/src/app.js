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
  const users = require('./routes/users')(appdb);
  app.use('/api/posts', posts);
  app.use('/api/comments', require('./routes/comments')(appdb, posts.limits.actLimit));
  app.use('/api/notifications', require('./routes/notifications')(appdb));
  app.use('/api/reports', reports);
  app.use('/api/admin', require('./routes/admin')(db, appdb));
  app.use('/api', users);
  app.locals.limits = { ...authRouter.limits, ...posts.limits, ...reports.limits, ...users.limits }; app.locals.appdb = appdb;
  app.use('/uploads', express.static(UP_DIR, { maxAge: '30d', immutable: true, index: false, dotfiles: 'ignore' }));
  app.use('/api', require('./routes/meta')(db));
  app.use('/api/trains', require('./routes/trains')(db));
  app.use('/api/stations', require('./routes/stations')(db));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan' }));
  const web = path.join(__dirname, '..', '..', 'web');
  app.use(express.static(web));
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, field: err.field });
    if (err.type === 'entity.parse.failed' || err.status === 400) return res.status(400).json({ error: 'Permintaan tidak valid.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Permintaan terlalu besar.' });
    console.error(err); res.status(500).json({ error: 'Terjadi kesalahan server' }); });
  return app;
}
module.exports = { createApp };
