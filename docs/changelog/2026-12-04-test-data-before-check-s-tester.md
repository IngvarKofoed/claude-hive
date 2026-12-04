# Test data before Check's tester

The seeder now runs once per start in Check, before the tester of the first round the reviewer passes and before the
tester's set-aside, so the tester checks the How-to-verify bullets on data in place and Try it opens on the same data
with no second run. In Check it's a hands-off turn: it waits for the plan's limit, and one that doesn't finish stops the
card with Retry and Move on. A card whose tester doesn't run still seeds as it first enters Try it. Revisits
`2026-12-03-seeder-test-data-for-try-it`, which listed seeding for the tester as a non-goal, and
`2026-12-02-tester-in-check`, whose set-aside the seed now comes before.

## Detail

- **Spec:** `docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md`.
- **Which seeder it is** comes from the session's lane, never the card's: `waitsOnApi`, `onSeederEnded` and the
  restart sweep all read `session.lane`, and `SeedRun.lane` says where the stored seed came from. A seed from before
  the field reads `tryit`.
- **Move on on the seeder's line runs the tester,** not Try it: the round still lands and routes on the tester's
  result. Move on on any other Check line is unchanged.
- **A Check seeder whose turn can't start again** (after a wait or a restart, from a broken role file) ends as a failed
  seeder turn with Retry and Move on (`seederCouldntGoOn`), rather than the generic "couldn't carry on" line, so its
  seed never stays `running` with nothing to press.
- **`laterVisit` changed meaning:** true once some Try it visit other than the open one ended after the run began. A
  seed from Check isn't a later visit on the card's first Try it visit; a Try it seed reads as before.
- **`SeedRun.changed`** holds what `git status` listed after a Check run, because a trip back to Build checkpoints
  everything with `git add -A`. The developer's next message lists them once, then they're emptied. Try it's run keeps
  its own note, since nothing there commits them.
- **`CheckRun.seeded` is optional** in the type, so rounds stored before it read as unseeded; the tester's message then
  says the data was "prepared earlier" and asks it to check the state.
- **Not built:** seeding again after a trip to Build, Prepare test data again in Check, a Test data section on Check's
  page. A tester that fails bullets after the seed can leave the seed stale; Prepare test data again in Try it refreshes
  it.
- **Not verified end to end** with a real seeder session in a real app: the backend tests drive it through the fake
  runner.
