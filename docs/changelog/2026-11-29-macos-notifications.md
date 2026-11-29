# macOS notifications when a card needs you

The backend now sends a macOS notification each time a card joins For you, and each time a project chat asks a
question, whether or not the page is open. It uses For you's own words, and a click opens the card or the chat. A
Settings page behind ☰ turns them off: all at once, by kind, by project, with or without sound, and while the page is in
front of you. While notifications are on and can't reach you, ☰ carries a warning mark on every page.
Spec: `docs/specs/2026-11-29-notifications-when-a-card-needs-you.md`.

## Detail
- Rejected `osascript -e 'display notification …'`, as the sender and as a fallback: a click can't open the card, and
  on macOS 26 it's reported to do nothing while exiting 0. Rejected bundling `node-notifier`: it vendors
  terminal-notifier 2.0.0, whose clicks fail on macOS 26. terminal-notifier 3.x comes from Homebrew and isn't bundled.
- The 200-character cap is in the notifier, on every notification's message, a long stuck error line too. For you's
  `questionLine` and its page text are unchanged.
- The notifier seeds what is waiting when it's built, before `recoverAfterRestart()`, and then schedules one check by
  itself. So a turn the restart cut off, which stops the card, still notifies even if no event follows.
- The waits already seen live in memory only. A wait is `card:<id>@<waitingSince>` or `chat:<chatId>@<pendingId>`.
  A wait the switches or the page silence is marked seen at once and is never sent later.
- What the helper probe on macOS 26.7 with terminal-notifier 3.1.0 found:
  - `-version` prints `terminal-notifier 3.1.0.`. The sender falls back to the `(x.y.z)` on `-help`'s first line, and
    an unknown version isn't flagged as too old.
  - Exit code 3 means "Notifications are not authorized" (its README, Exit codes). It becomes `lastFailure.blocked`, and
    Settings names it as its own problem, with the System Settings path. `-diagnose` isn't used: it exits non-zero
    both before permission was ever asked and after it was denied, so telling them apart means parsing its text.
  - It reads its arguments through NSUserDefaults. A value starting with `[`, `(`, `{`, `"` or `<` failed as a
    property list (exit 2 for `-message`), and one starting with `-` as the next option. The sender puts a backslash
    before the first, which the helper strips, and a space before a dash, as its own error messages advise. How an
    escaped title and subtitle look was not seen, since no notification could be shown.
  - The first send right after `brew install` exited 3 with "Could not request notification permission". After
    `lsregister -f` on the app bundle, the next send hung over 90 s, apparently on macOS's permission prompt, and
    authorization then read "denied". The sender's 10 s timeout covers a hung send: its failure line says macOS may be
    asking for permission.
- Not verified: a notification showing on screen, and `-open` opening the card on click. macOS denies terminal-notifier
  on the build Mac, so every real send there exited 3. `-execute "open <url>"`, the spec's fallback for a failing
  `-open`, isn't built. Verified by hand on a scratch hive (port 5210): the real helper runs for a cut-off turn after
  a restart, while a card already waiting stays quiet. The blocked line and the ☰ mark show on every page and follow a
  failed send live. Uninstalling the helper and pressing Check again shows `brew install terminal-notifier`.
- The test notification honours Sound, and its title is "Claude Hive", with "Test notification" below it. It looks
  for the helper afresh before it sends. An ordinary send reuses a look up to a minute old, so without this an install
  or uninstall made since the page loaded went unseen by the test.
- Express's `sendFile` refused every link into the built page (`/cards/<id>`, `/for-you`) with a 500 when the page
  lives under a dot-folder, as every worktree's does under `.claude/`. It now passes `root`, so a notification's click
  works in a card's Try it too.
