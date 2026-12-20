# Electron notifications on macOS 26: what a locally signed app gets

Electron 45.8.2 on macOS 26.7.3 can't use Web Push: `subscribe()` throws "push service not available". So a Mac app's
notifications would come from its main process. Ad-hoc signing makes each build a new identity; a certificate keeps one.
Results: `docs/probes/electron-notifications-macos-26.md`, from `docs/specs/2026-12-20-probe-electron-notifications-on-macos-26.md`.
It follows `2026-11-29-macos-notifications`, where terminal-notifier got no permission. Your hand answers follow after Try it.

## Detail
- **The probe's source never lands.** It lived in the worktree's `.probe/`, which a `.gitignore` of `*` keeps out
  of git, as the hive does for `.hive-data/`. That's `probe.sh`, `main.js`, `index.html`, `sw.js` and its own
  `package.json`, with `electron` and `@electron/packager` pinned exactly. The results file names the commands and
  calls, so it can be rebuilt from that.
- **Electron's download stayed in the worktree.** The zip went to `.probe/.cache`, passed as `electron_config_cache`
  and as the packager's `download.cacheRoot`. Electron 45's `npm install` doesn't download the binary any more, so
  the script runs its `install.js`. Only npm's shared `~/.npm` cache holds the two packages outside the worktree.
- **Electron 45.8.2 posts through the User Notifications framework.** PR #47817 replaced `NSUserNotification` in
  Electron 42, whose notes say an app that isn't code-signed gets a `failed` event. So whether an ad-hoc signature
  counts as signed is the first thing Try it answers.
- **Codesign's first use of a newly imported key opens a keychain prompt,** even with `security import -T
  /usr/bin/codesign`. A `codesign` killed by a timeout leaves that SecurityAgent window on screen, and it closed only
  when SecurityAgent was killed. So `probe.sh auto` makes the certificate but signs with it only once `probe.sh cert`
  has, with a person at the Mac. A plain timeout, as the plan had it, left a dialog up for whoever came back.
- **An untrusted certificate still signs.** `security find-identity` lists it as `CSSMERR_TP_NOT_TRUSTED`, and
  `codesign` signs with it all the same. `add-trusted-cert` stays in `cert`, but only for a refusal as untrusted.
- **The developer's runs kept your first prompt.** They used `.auto` bundle ids of their own and
  opened them with `open -g`, so no window took the focus. They sent no notification. Your bundle ids were never
  launched.
- **What verification didn't cover.** The window's Yes and No buttons, the notes and Badge after were exercised once:
  a copy of the ad-hoc `.auto` app was put in person mode and driven by headless Chrome, and the results file it
  wrote was deleted after. Send in 5 s, every notification event, Click, Rebuild's send and Lock have never run:
  they need you, in Try it.
- **Not tried:** the hardened runtime, a certificate made in Keychain Access, and everything the spec leaves out.
