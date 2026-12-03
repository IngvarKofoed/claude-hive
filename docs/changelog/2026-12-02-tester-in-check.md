# Check's tester runs the How-to-verify bullets in a browser

Every Check round of a card whose setup has a page to open now runs a Sonnet tester after the reviewer: the hive
starts the card's app, the tester checks each How-to-verify bullet in a headless browser of its own and compares a kept
mockup's pages, and the round lands once with both parts. A failed bullet, or an app that won't start, goes back to the
developer with the reviewer's bugs in one trip. Try it's test guide says which bullets the tester passed and which are
yours. Spec: `docs/specs/2026-12-02-tester-in-check-for-web-apps.md`.

## Detail
- **Revisits `2026-11-27-try-it-runs-the-app`:** "only Try it runs the app" no longer holds. The hive runs the app for
  the tester's turn too, with the same `AppRunner` and checks, and only for that turn: the run begins before every
  start, carry-on and resume of a tester turn, and ends before the round lands or the turn waits for Claude's API.
  Try it still starts its own app afresh (`apps.clear` at the run's end, so nothing is reused).
- **Revisits `2026-11-27-check-lane-reviewer`,** which left the tester for later: the reviewer's `done` report now waits
  on the card as `Card.checkRun` until the tester's part is in, and Retry with the reviewer's part in starts a new tester
  for the same round, never the reviewer again.
- **The local data is the folder on disk, not a table:** `<data dir>/set-aside/<card>/files/` with `entries.json`
  written last. A folder without `entries.json` was cut short and is only deleted. A put back that fails keeps the copy
  with a note, the next set-aside replaces it, and every startup tries it again. A run stopped before its set-aside
  started puts nothing back, so an older kept copy can't overwrite newer data.
- **Git lists a folder holding only ignored files as `x/`** even when `x/` itself isn't ignored (`*.db` inside it).
  `setAside` opens such a folder up into its children, or the guard would skip it and the data wouldn't be set aside.
- **Junk is localFiles.ts's own test,** now exported as `isJunk`, so set-aside and setup can't drift apart.
- **A bullet is matched to its result by text in Try it** (whitespace collapsed, trimmed), and by number in the
  tester's report. Rejected: the tester copying each bullet's text into its report, which is fragile to match. A bullet
  the spec keeper reworded after the round has no result, so it's listed as yours to try.
- **Each role's spec issues stay its own:** the tester's ride in `TesterRound.issues`, and the round's `check` event
  keeps only the reviewer's as its `issues`, so History and the Check look-back show each under its part. The issues
  table still gets both, with `foundIn: "check"` and no role, for the spec keeper's batch. A part stored without
  `issues` reads as none (`testerOf` in `db/index.ts`).
- **Stop while the tester waits for a running setup stops the tester,** as the spec keeper judged: the setup ends as
  Build's Stop ends it, and its end gives "The tester was stopped." with Retry instead of starting the tester, so the
  round never lands as `setup-failed` behind your back. The line is written after the setup's own note, so Retry
  stays on the lane's last line.
- **Check's Tester part follows the card's own state,** as the spec keeper judged: "Checking" only while the card is
  ▶ working on the tester (its run, its turn, its wait for a setup), with the limit's line, and no link to the app,
  while it waits for Claude's API. With nothing running it says "Didn't finish" with the bullets still to check, or
  "The tester hasn't started yet." for a tester that never began, and leaves why to Check's chat.
- **Every turn resumed at startup waits for its card's put back,** as you chose when the spec keeper asked: a kept
  copy from a failed put back is put back at the next startup, and a cut-off developer, planner, reviewer, setup,
  keeper or amendment turn on that card now starts only once that's done (`resumeAfterPutBack`), the card ▶ working
  meanwhile. Before, only a resumed tester, Try it's app and a fresh Build start waited, so a resumed turn could run
  while the copy was written into its worktree. Stop meanwhile ends the turn as a stopped one. Check then found two
  more ways in, now closed too: a wait for Claude's API carrying on at startup (a limit whose reset passed while the
  hive was down lifts in `hold.start()`, and a due API wait fires at once), and a pending retry (a talk reply's, or a
  setup's, which copies files the put back's prune could remove). Each waits as a whole (`afterPutBack`), and
  `startTurn` itself starts no turn on a card whose put back is pending, so a path nobody listed can't slip through.
- **A refused entry to open** (port outside the block, folder outside the worktree) lands the round as `app-failed`
  with every bullet `cant-verify` and the refusal, but is no bug: it's the setup's problem, and its reason says Prepare
  it again. `TesterRound.app` holds only processes that didn't come up, so `roundBugs` can count every entry in it.
- **Park had nothing to hook:** `canMove` only allows Ideas → Refine, so there's no Park yet. When it's built, it must
  abort a set-aside under way, stop the app, and drop the copy without putting it back, as Delete does.
- **The tester's browser** is `@playwright/mcp` 0.0.86, pinned, run with the hive's own Node from the package's `bin`
  (it exports no `cli.js`). Its turns set `strictMcpConfig`, and `allowedTools` gains `mcp__browser`. It opens the
  installed Google Chrome; on a Mac without it, the tester reports `blocked`.
- **The Card's Journey example** in `CONCEPT.md` had the tester asking a question; the tester's questions are refused
  now, so the developer asks it there instead.
- **The backend's tests now time out at 30 s, not vitest's 5 s** (`packages/backend/vitest.config.ts`). Ship's test
  run on this card's squash failed on 9 timeouts alone, none in the tester's code: whole card flows through real git
  that take about 2 s alone took 8–11 s in the full parallel run on a loaded machine. Several files already set 30 s
  on their describe by hand; the config sets it for every file.
- **Not verified live:** no test drives a real Claude session or a real browser. A stdio `tools/list` against the
  installed server answered with its 25 tools; the How-to-verify bullets themselves are left to Check's own tester and
  to Try it.
