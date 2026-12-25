# Landed on main notification

Each time a card reaches Done, every device gets one notification: the project, the card and "Landed on main as abc1234.".
It is a seventh kind, Landed on main, with a switch per device in Settings that starts on. It never appears on Home or in
the iPhone badge.

## Detail
- A landing is a wait in the notifier's sense: `Notifier.current()` reads `Hive.landedNotices()` (landed events of the last
  12 h, `APP_HOLD_MS`, on unbinned Done cards, via `HiveDb.landedSince` and the new `events_type` index), keyed
  `landed:<cardId>@<at>`. Seeding at startup, the settle delay, retries and the Mac app's hold apply unchanged.
- Rejected sending straight from `finishLanding`: it would need its own dedupe, restart rule and Mac app hold.
- Restore after Delete within the hour notifies again: the binned card left the window and its key was forgotten.
- Stay quiet silences a landing for good when a device is in front at settle time, as for any kind.
- `checkShared` now keeps unknown boolean kinds instead of answering 400, and the page's `applyChange` passes unknown kinds
  through (diverges from the old refusal). Backends older than this change still answer 400 for `landed` and so refuse
  every notification save until they're updated.
- Not covered by verification: a real landing end to end with real devices; only the notifier, db and hive units were run.
