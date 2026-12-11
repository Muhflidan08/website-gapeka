require('./env').load();

const { createApp } = require('./app');
const { version } = require('../package.json');
const port = process.env.PORT || 3000;
// The start time makes it obvious whether a running server is stale: if a route you just added
// still answers 404, compare this timestamp with the file's mtime and restart.
const startedAt = new Date();
const app = createApp();
app.listen(port, () => {
  console.log(`GAPEKA server v${version} http://localhost:${port}`);
  console.log(`started ${startedAt.toISOString()} — restart after editing server files`);
});
// Departure reminders for favorite trains. Only useful while the server runs; the client polls for
// new notifications so the reminder appears as a toast without leaving the current page.
if (process.env.REMINDERS !== 'off') {
  require('./reminders').startReminders({ db: app.locals.db, appdb: app.locals.appdb, tzOffsetMin: Number(process.env.REMINDER_TZ_OFFSET_MIN) || 420 });
}
