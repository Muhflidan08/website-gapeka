require('./env').load();

const { createApp } = require('./app');
const { version } = require('../package.json');
const port = process.env.PORT || 3000;
// The start time makes it obvious whether a running server is stale: if a route you just added
// still answers 404, compare this timestamp with the file's mtime and restart.
const startedAt = new Date();
createApp().listen(port, () => {
  console.log(`GAPEKA server v${version} http://localhost:${port}`);
  console.log(`started ${startedAt.toISOString()} — restart after editing server files`);
});
