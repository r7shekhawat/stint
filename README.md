# Stint

A small time tracker that runs as a Cloudflare Worker behind Cloudflare Access. Add tasks, run a stopwatch per task, see a 7-day dashboard, add or fix time by hand, and export your log as CSV or JSON.

- A stopwatch per task, with Pause and Reset
- Today, last 7 days, per-task breakdown and a stacked bar chart
- Log of every session, with edit and delete
- Add time by hand for a task (date, start and end or duration, optional note) if you forgot to track it
- CSV export: date, task, start, end, duration (h:mm:ss), minutes, note
- JSON export and import of the whole state
- Synced to your account (Cloudflare D1, keyed by your Access email); works offline from `localStorage`
- Light and dark themes that follow your system setting

## Adding and editing time by hand

- Tap the clock icon on a task, or **Add entry** in the Log, to log time you forgot to track. Pick the task, the date, then either a start and end time or a duration (hours and minutes). Add a note if you like.
- Tap the pencil on any log row to change its task, date, times, duration or note. The bin deletes it (tap twice to confirm).
- Checks: the end must be after the start, the duration must be more than zero and at most 24 hours, and the end can't be in the future. An entry can't overlap a task whose stopwatch is running; pause it first. For an entry that runs past midnight, use Duration.
- Manual entries count in Today, the 7-day chart, per-task totals and the CSV export like timed ones. They don't change a task's stopwatch reading.

## How it is built

- `index.html` is the whole app (no dependencies). `scripts/embed-html.mjs` turns it into `index_html.js` (generated, not committed), which `worker.js` serves.
- `worker.js` checks the Cloudflare Access JWT on every request and serves `GET/PUT /api/state`, storing one JSON document per user in the D1 table `user_state` (see `migrations/0001_user_state.sql`).
- `wrangler.toml` binds the existing D1 database `stint` as `DB` and sets `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN`.

## Develop and test locally

```bash
npm install
npm run db:local          # creates user_state in a local D1 (never touches production)
npm run fake-access &     # local stand-in for Access: JWKS on :8799 and test tokens in tests/tokens.json
npm run dev &             # wrangler dev on :8788 with local D1
npm run test:e2e          # headless Chrome end-to-end tests (set CHROME_PATH if needed)
```

## Deploy

```bash
npx wrangler login
npm run deploy            # runs the embed step, then uploads the Worker
```

Do not run D1 migrations against production; the `user_state` table already exists.

## License

MIT, see [LICENSE](LICENSE).
