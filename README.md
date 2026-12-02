# Stint

A small, single-file time tracker. Add tasks, start and stop timers, see a 7-day dashboard, and export your log as CSV.

- Pomodoro mode (15, 25 or 50 minute rounds) and stopwatch mode
- Any number of tasks; starting one stops the previous one and logs it
- Today, last 7 days, per-task breakdown and a stacked bar chart
- Log of every session, with edit and delete
- Add time by hand for a task (date, start and end or duration, optional note) if you forgot to track it, and edit any logged entry
- CSV export: date, task, start, end, duration (h:mm:ss), minutes, note
- Light and dark themes that follow your system setting
- No build step, no dependencies, no tracking

## Use

Open `index.html` in a browser. Data is stored in your browser's `localStorage`, so it stays on your device.

To host it, serve the file from any static host (GitHub Pages works: Settings, Pages, deploy from the main branch).

## Adding and editing time by hand

- Tap the clock icon on a task, or **Add entry** in the Log, to log time you forgot to track. Pick the task, the date, then either a start and end time or a duration (hours and minutes). Add a note if you like.
- Tap the pencil on any log row to change its task, date, times, duration or note. The bin deletes it (tap twice to confirm).
- Checks: the end must be after the start, the duration must be more than zero and at most 24 hours, and the end can't be in the future. Entries can't overlap a timer that is running; stop it first. For an entry that runs past midnight, use Duration.
- Manual entries count in Today, the 7-day chart, per-task totals and the CSV export like timed ones.

## Notes

- Clear site data and you lose the log, so export the CSV now and then.
- If the browser blocks the CSV download, Export CSV shows the text with a Copy button instead.
- Last maintenance bump: October 28, 2026.

## License

MIT, see [LICENSE](LICENSE).

