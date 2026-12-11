# Database migrations (forward-only)

This folder contains **forward-only** SQL migrations for the project's SQLite databases.

- `migrations/gapeka/` — migrations for `server/data/gapeka.db` (GAPEKA schedule data)
- `migrations/app/` — migrations for `server/data/app.db` (user/community app data)

## Rules (important)
- Migrations are **additive/forward-only**. Do not rewrite old migration files after they are applied.
- File naming: `NNN_description.sql` (lexical order). Example: `001_add_gapeka_versions.sql`.
- Each migration runs inside a transaction by the runner (`server/src/db/migrate.js`).
- Before applying migrations to real data: backup `server/data/gapeka.db`, `server/data/app.db`, and `server/uploads/`.
- For risky schema changes (like GAPEKA versioning), test the migration on a copied DB first.

## Current status
- The runner exists, but **no schema-changing migrations are committed yet**.
- Existing bootstrap still uses `schema.sql` / `appdb.js` inline schema for current behavior.
- Future versioning/migration work must be approved before changing production schema/data.
