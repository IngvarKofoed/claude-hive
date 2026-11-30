# Notification sounds and texts chosen in Settings

Settings now picks the sound every notification plays (None, macOS default, or any sound in `/System/Library/Sounds`,
each playable first with ▶), and holds one set of title, subtitle and message templates with five placeholders, with
live example notifications. A hive that never opens them sounds and reads as before.
Spec: `docs/specs/2026-11-30-notification-sounds-and-texts.md`.

## Detail
- Builds on `2026-11-29-macos-notifications`. The old boolean `sound` is never migrated: `false` reads as `none` and
  `true` as `default`, and the next save writes the string.
- Whether a named sound is audible through terminal-notifier 3.1.0 is unverified. When the spec was written macOS
  denied it notifications on the build Mac; during the build its sends exited 0, but nobody listened. The
  `-sound <name>` argument follows terminal-notifier's `-help`. The checks in the running app read the backend's log
  lines and the play route's answers (▶ Glass answered ok after afplay ran for 2.5 s), never the speakers.
- A stored sound that's missing from the folder is mapped to `default` only when it's used (each send, and the
  settings response), never rewritten: `patchSettings` saves the whole object it reads, so a fallback at read time would
  turn a saved Glass into macOS default for good after one unreadable folder. It comes back if the sound does.
- macOS default has no ▶: no command plays the notification sound macOS picks. Rejected `osascript -e beep` (the alert
  sound, which may differ) and a real notification with `-sound default` (shows a banner, and fails where macOS blocks
  terminal-notifier).
- ▶ plays with `/usr/bin/afplay` through `execFile`, no shell, 10 s timeout. A newer play kills the one still running,
  and the play cut short answers `{ ok: true }`, so its tile's playing mark just clears.
- A placeholder token is `{[^{}\s]+}`, matched case-sensitively and filled in one pass: a card title that reads
  `{lane}` stays as it is, and `{Lane}` or `{nope}` shows as typed.
- The 200-character cap, which used to cover only the message, now covers the title and subtitle too. It lives in
  shared `fillNotification`; the backend's `capMessage` is gone.
- An empty subtitle leaves `-subtitle` out; an empty title reads "Claude Hive", since terminal-notifier shows
  "Terminal" without `-title`.
