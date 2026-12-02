-- Documents the existing production schema (already applied). Used for local dev only:
--   npx wrangler d1 execute stint --local --file=migrations/0001_user_state.sql
CREATE TABLE IF NOT EXISTS user_state (user_email TEXT PRIMARY KEY, state_json TEXT NOT NULL, updated_at TEXT NOT NULL);
