# Try it opens on test data the seeder prepared

The first time a card enters Try it, a Sonnet seeder puts the app's data in the state the spec's How-to-verify bullets
start from, before the app starts, following the project's rules for it. Setup now points an app's own data into the
worktree's git-ignored `.hive-data/` and reports where the data lives; the seeder runs only for data in the worktree.
Try it's Test data section says what it made, or why none, with Prepare test data again. Every role file now has a
one-line `description:`, shown on Role prompts and in the rulebook's new role picker.
Built to `docs/specs/2026-12-03-test-data-for-try-it.md`.

## Detail
- **Revisits `2026-12-02-tester-in-check`** (the hive ran the app for the tester's turn): the seeder runs with no app
  running. It may start the app briefly with setup's commands on the card's ports; the hive sweeps the ports from
  inside the worktree after it, then starts Try it's app, so data written to files shows.
- **Revisits `2026-11-27-worktree-setup-and-try-it`** (setup copies only what your checkout has, at Refine, before the
  feature exists): that's why Try it opened on an empty app. Setup still copies the same; it now also points the app's
  data at `.hive-data/` and reports `data` (`worktree`, `outside`, `none`).
- **The worktree boundary is the role's instructions only,** as for every role: the seeder gets your MCP servers and
  full access, and nothing checks after its turn that your own data, repos or services weren't touched. The only check
  in code is `git status --porcelain` after it, which notes tracked changes as uncommitted work that won't land.
- **Setups from before `data`** read `data: null`: the seeder is skipped with a note pointing at Prepare it again, then
  Prepare test data again. A setup report with a missing or malformed `data` reads the same, and never fails the setup.
- **Retry finds the seeder's line by whose it is:** Retry runs the seeder again only when the seed didn't finish and
  the lane's last line is the seeder's own (`isSeederLine` in `hive.ts`): an error line written at or after
  `seed.endedAt` that opens with the seed's reason, which every line `endSeeder` and the restart write does. A failed
  Send back pick also offers Retry and keeps `judging` set, so neither `judging` nor the time alone can tell the two
  apart: Check found a seeder stopped after a failed pick's Prepare test data again whose Retry read the feedback again.
  Rejected: refusing Prepare test data again while a failed pick's words wait, which the spec doesn't ask for; and
  comparing the spec writer's last turn time, which misses a pick whose message couldn't be built and has no turn.
  The newer line wins either way round.
- **The seeder never waits for Claude's API** (not in `waitsOnApi`, no `retryOnLift`): a pending retry would stop the
  app under you once the limit lifted. A limit it hits sets the hold quietly, as a talk turn's does.
- **Marked running before the sweep:** `openTryIt` has `startSeeder` write `seed.running` and set ▶ working in the same
  tick as the move, before the last lane's ports are swept, and `anyTurnRunning` counts a running seed in Try it. Without
  it, the tester's turn end settled the card to needs-you for the length of the sweep, and Home could flash it.
- **Setup is told what to do with the data folder,** in `roles/setup.md` and in its message: point the app's own data
  into it by its absolute path wherever a variable or flag can move it, never `/tmp` or the person's home, and report
  `data`. Check's first round found the folder named but no instruction to use it, so claude-hive's own setup kept a
  `/tmp` database.
- **Retry and Prepare test data again mark the seed running before Try it's app is cleared** (`seedAgain` passes the
  clearing to `startSeeder` as its `before`), so a second press, Send back and Accept are refused while the app stops,
  as while the seeder runs. Before, the clearing ran first with no guard holding, and two seeder turns could resume the
  same session. The button is also greyed while its own call runs.
- **A Stop before the seeder's turn exists** (during the sweep or the data folder) is kept in `seederStopped`, and the
  start ends as "The seeder was stopped." when it gets there. A Park in that gap makes it stand down
  (`seederStoodDown`), and a Park that fails ends it the same way, as it ends a setup still listing files.
- **The data folder is made after the card's ports are assigned,** not first thing in `startSetup`: one more await
  before the port moved the port's assignment past a Park test's settle.
- **Prepare test data again is also refused while the card waits for Claude's API** (a Send back pick held by the
  limit), beside the spec's refusals.
- **Stop stays in Try it's lane actions after Park moved to the card's ☰** (`2026-12-03-park-in-the-card-menu`): it's
  offered only while the seeder runs, and a waiting Try it card still offers none.
- **The rules quote** on Test data says "rule" for one and "rules" for several. It shows the seeder's own group only;
  the Every role rules still reach the seeder through its rulebook block.
- **A Try it card with no seed shows Test data as None prepared,** "the seeder hasn't run for this card.", with Prepare
  test data again, as the spec keeper judged: a card already in Try it when the seeder came, or one whose wait for a
  running setup a restart lost, would otherwise have no section and no button. The fallback lives in the page
  (`TestData.tsx`); the card's `seed` stays null until the button runs `seederPlan()`.
- **Known gaps:**
  - A card that enters Try it while its setup runs, then meets a hive restart before the setup ends, never seeds by
    itself: the wait for the setup is kept in memory. Its Test data reads None prepared, and Prepare test data again
    seeds it.
  - While Try it waits for a running setup, the card isn't ▶ working, as before this change.
- **Not verified live:** no test drives a real seeder session or a real app; the How-to-verify bullets are left to
  Check's tester and to Try it.
