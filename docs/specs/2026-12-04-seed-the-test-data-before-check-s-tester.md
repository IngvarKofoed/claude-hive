# Seed the test data before Check's tester

Check's tester opens the card's app on empty data, because the seeder runs only as a card first enters Try it. Bullets
that need a signed-in user or records already in place come back `cant-verify` or blocked, and land on you in Try it.
This moves the seeder's one run per start to Check, in the first round whose reviewer found no bugs, between the
reviewer and the tester, before the tester's data is set aside, so the put back keeps the seed and every later tester
round and Try it start from it. In Check the seeder is an ordinary hands-off turn: it waits for the plan's limit, and
one that doesn't finish stops the card with Retry and Move on, which runs the tester without it. A card whose tester doesn't run still seeds in Try it, as today. The seeder's instructions also
say that writing the app's database directly is fine, that what it points at must pass the app's own checks, and to
report what a person or the tester needs to use the data.

## Outcome

**What you get:**

- **Check's tester starts from test data:** in the first round the reviewer passes, the seeder prepares the app's data
  before the tester, ▶ working with its messages in Check's chat, and the tester is told what it made, a login
  included.
- **Try it opens on the same data,** with no second seeder run, and its Test data section says it was prepared before
  Check's tester.
- **A seeder that doesn't finish in Check stops the card there,** with Retry (the seeder again, then the tester) and
  Move on (the tester runs without it). One that hits the plan's limit waits and carries on by itself.
- **The seeder reaches states it gave up on:** it writes the app's database directly, and makes what the data points at
  the way the app accepts it, such as a `git init`ed throwaway repo.

**How to verify:**

- **A first Check round:** take a small claude-hive card with How-to-verify bullets through Build. After "Round 1: the
  reviewer found no bugs.", the seeder runs in Check (▶ working, "Seeder" in the chat), then "The test data is ready.
  The tester starts." and the tester's run. The tester's message on the Sessions page lists the seeder's `made` lines.
  A round whose reviewer found bugs runs the tester with no seeder, as today.
- **Try it after it:** the card enters Try it with no seeder run. Test data reads ✓ Ready, "Prepared before Check's
  tester", with the same list, and the app shows that data (a project, cards in every lane), not what the tester did.
- **Stop in Check:** on another card, press Stop while the seeder works: "The seeder was stopped." with Retry and Move
  on. Retry runs the seeder, then the tester. On a third card, Move on runs the tester on the data as the seeder left
  it, and once the card reaches Try it, Test data reads Didn't finish.
- **No tester, no seed in Check:** a card whose spec has no How-to-verify bullets and no kept mockup passes Check with
  no seeder, and the seeder runs as it enters Try it, as today.

## Key decisions

- **Check seeds from `startTester`, in a round the reviewer passed** (extends `testerPlan`). Once `testerPlan()` says
  `run`, the round's reviewer found no bugs and `Card.seed` is null, `seederPlan()` decides; `run` starts the seeder
  and its end starts the tester. So the seed is made against code the reviewer passed, a round with reviewer bugs runs
  the tester unseeded as today, and a card whose tester never runs keeps today's Try it seeding.
- **Before the set-aside** (extends `2026-12-02-tester-in-check-for-web-apps`). The seeder writes the worktree's data
  before `beginTesterRun` clones it aside, so the put back restores the seed, not the empty data. Check stops being
  read-only for the app's data, once per start.
- **Hands-off in Check, never waiting in Try it** (diverges from `seeder-test-data-for-try-it`, only in Check).
  `waitsOnApi` counts a seeder session filed under Check: it holds back and waits for the limit, retries passing
  failures, and is resumed once after a restart. Try it's seeder keeps its rule: it never holds the app back.
- **A Check seeder that doesn't finish stops the card** (new line, extends Move on). Its line offers Retry and Move
  on. Retry runs the seeder again, told the data may hold the last run's work, then the tester. Move on here means on
  to the tester without the seed, not to Try it: the tester runs on the data as the seeder left it.
- **One seed per start, which says where it ran** (extends `SeedRun`). `SeedRun.lane` is `check` or `tryit`. Try it's
  `openTryIt` sees the seed and doesn't run the seeder; Test data and the entry note say the data came from Check.
- **A seeder session per lane** (extends the one session per start). Check's run gets its own session filed under
  Check, labelled "Test data", resumed by Check's Retry; Prepare test data again in Try it keeps using Try it's. So the
  seeder always speaks in the lane it's filed under, and `waitsOnApi` can tell the two apart by the session's lane.
- **What it takes to use the data rides in `made`** (reuses `SEEDER_SCHEMA`). A login and its password are a `made`
  line of their own, so Try it's Test data shows them to you with no new field, and the tester's message carries
  `made` and the summary.

## Goals

- The tester checks bullets that need data in place, so fewer land on you in Try it.
- You try a card on the same data the tester checked, without waiting for a second seeder run.
- The seeder reaches the states the bullets start from instead of calling them a guess.

## Non-goals

- Giving the seeder the tester's browser.
- Seeding again by itself after a trip to Build, on a later round, or for an amendment.
- Prepare test data again in Check, or a Test data section on Check's page.
- Letting the tester make its own data.
- Apps that keep their data outside the worktree, and any change to what setup does.
- Moving claude-hive's "Add cards in all lanes" rule from feedback-reader to the seeder: you do that on Projects.

## Design

### When Check seeds

`startTester` today waits for a running setup, reads the bullets, runs `testerPlan()`, and either lands the round
without a tester or starts its run. After `testerPlan()` says `run`, and before the tester's session is made, it now
checks the round's reviewer and `Card.seed`:

- **The reviewer found bugs** (`checkRun.reviewer.bugs`; small bugs don't count): the tester runs unseeded, as today.
  The round goes back to Build anyway, and the seed waits for a round the reviewer passes, so it's made against code
  closer to final.
- **No reviewer bugs, seed null:** `seederPlan()` decides. Its `setup-failed` and `no-page` can't arise here, since `testerPlan()` already
  passed. `outside`, `no-data` and `data-unknown` store `seed = { state: "none", lane: "check", reason }`, write their
  "No test data: …" note in Check, and the tester runs as today. `run` starts the seeder in Check and returns.
- **Seed set** (by an earlier round, an earlier Try it visit, or a `none`): the tester runs. No path seeds by itself
  again in this start. A tester that fails bullets after the seed still sends the card to Build, and a fix that changes
  how the app stores its data can leave the seed stale: Prepare test data again in Try it refreshes it.

A card that waits for the setup (`testerWaitsForSetup`) reaches the check when the setup's end calls `startTester`.

### The seeder's turn in Check

`startSeeder` takes the lane it runs in, and every place it names `"tryit"` (the session it looks up and makes, its
notes and lines) uses that lane. In Check:

- **Its session** is the card's Check seeder session for this start, `getSessionFor(cardId, "check", SEEDER)`, made
  with label "Test data". It shows in Check's chat as "Seeder", and on Sessions under Check.
- **No hold check of its own:** Try it's `startSeeder` ends at once while the hold stands; in Check it goes to
  `startTurn`, which holds it back as any hands-off turn, with `Card.waiting`. `waitsOnApi` adds
  `session.role === SEEDER && session.lane === "check"`, and `RESUMED.seeder` gives its carry-on words ("Finish
  putting the app's data in the state the bullets start from, then end with your report."), used after a limit, a
  passing failure and a restart.
- **Its note:** "The seeder is putting test data in the app, so the tester's How-to-verify checks start where they
  should. The tester starts when it's done."
- **Its message** opens with where the card is: "The card … is in Check. The reviewer has read the branch; the tester
  checks the How-to-verify bullets in a browser on the app next, and then the person tries them in Try it." The rest is
  today's: the spec's What you get and bullets, the data's place, the data folder, the card's ports, setup's commands,
  what's shared. "The app isn't running. The hive starts it for the tester once you're done."
- **Its 10 minutes** are setup's limit, as in Try it.
- **Its end** takes Try it's steps, in Check: `seed` written with `lane: "check"`, the card's ports swept from inside
  the worktree, `git status --porcelain` read, then its line. Nothing starts Try it's app.
- **Changes `git status` shows** get Check's own note, not Try it's "they won't land": in Check they would, since a trip
  back to Build ends with a checkpoint (`git add -A`) on the card's branch. "The seeder left changes outside its data
  folder: <files>. A trip back to Build would commit them with the card's work, so they need undoing: the developer is
  told." The files are kept as `SeedRun.changed`, and the developer's message on the card's next entry to Build lists
  them, to undo before its work is committed.

| Seeder's end in Check | `seed.state` | Check's chat, and what follows |
| --- | --- | --- |
| `done` | `ready` | "The test data is ready. The tester starts.", then `startTester` through `handOff`, so the card stays ▶ working |
| `blocked` | `didnt-finish`, with `made` | "The seeder couldn't finish the test data: <reason>" |
| No report | `didnt-finish` | "The seeder didn't return a report." |
| Stop, while waiting too | `didnt-finish` | "The seeder was stopped." |
| Its 10 minutes | `didnt-finish` | "The seeder ran longer than 10 minutes and was stopped." |
| Failed, or a fourth passing failure | `didnt-finish` | "The seeder failed: …", or "The seeder failed 4 times in 8 min: …" |

Every `didnt-finish` line is an error line with Retry and Move on, and the card needs you, the round not landed.

- **Retry** finds the seeder's line with `isSeederLine`, now in Check as in Try it, and runs `startSeeder` again in
  Check's session with `again`. Its `done` end starts the tester, as above.
- **Move on** on the seeder's line (`isSeederLine`) runs the tester without the seed, instead of landing the round:
  "You moved on without the test data. The tester runs on the data as the seeder left it.", then `startTester`, which
  finds the seed set and runs the tester. The round lands and routes as usual. Move on on any other Check line is
  unchanged.
- **No Back to Build:** the seeder runs only in a round with no reviewer bugs, so its line never has bugs to send back.
- **While it runs,** from `startSeeder` until its end writes the seed, `anyTurnRunning` counts a running seed in Check
  as in Try it, so Retry, Move on and Back to Build wait. Stop before its turn exists ends it as stopped
  (`seederStopped`, now in Check too). Set up again is refused as while the tester runs. Park and Delete stop it as any
  turn; Park's reset already clears the seed.
- **A restart:** a Check seeder turn that was running is resumed once, with `RESUMED.seeder`'s words, as the tester and
  reviewer are. A Check card whose seed is `running` with no live turn and no wait (cut off between the start and its
  turn) ends as `didnt-finish` with "The seeder was cut off by a restart.", Retry and Move on. A wait survives as for
  every hands-off turn.

### What the tester is told

`testerMessage` gains a block after the app, from `Card.seed`, worded by case, so a later round never trusts a state
it may not be in:

- **Made for this round** (`checkRun.seeded`, set when this round's seeder ends `ready`): "The test data: before your
  round, the seeder put the app's data in the state the bullets start from. Start from it, and use the logins it
  lists." Then the `made` lines and the summary.
- **`didnt-finish`:** "The seeder didn't finish the test data. What it made:" with the `made` lines, and its reason.
- **`ready` from an earlier round or from Try it:** "Test data was prepared earlier. It may have changed since, in Try
  it or by the developer, and the bullets may have too, so check the state before you rely on it." Then the `made`
  lines and the summary.
- `none`: "No test data was prepared: <reason>"
- Null (no seed yet in a later round of an older card): nothing.

The tester's own rules don't change: what it saves in the app is put back when its turn ends.

### Try it after a seed in Check

`openTryIt` already runs the seeder only when `Card.seed` is null, so a seed from Check means none runs. Its notes on
the first Try it visit after a Check seed:

- `ready`: "The test data was prepared before Check's tester. The tester worked on it and its changes were put back,
  so the app opens on the seeder's data."
- `didnt-finish`: "The seeder didn't finish before Check's tester, so the app opens on the data as it left it. Prepare
  test data again runs it again."
- `none`: no note, as today.

Later visits keep today's "The test data is as you left it: …".

**`laterVisit`** becomes: some Try it visit other than the open one ended after the run began. A seed made in Try it
reads as today; a seed from Check is not a later visit on the card's first Try it visit, and is on the next.

**Test data** (`components/TestData.tsx`) adds "Prepared before Check's tester" beside Ready's time, and "Before
Check's tester:" in front of Didn't finish's reason, for a seed with `lane: "check"`. Preparing's line becomes "It
runs once per start: before Check's tester, or as the card first enters Try it when the tester didn't run."

**Prepare test data again** works as today, in Try it's own seeder session: a new one after a Check seed. Its `again`
message adds the last run's `made` lines, so a session that didn't make them knows what's there.

### `roles/seeder.md`

- **The opening and `description:`** speak of Check as well as Try it: "Puts test data in the card's app before Check's
  tester and Try it, in the state the How-to-verify checks start from." The front matter keeps `lane: tryit`.
- **How:** writing the app's database or data files directly is fine, with the app's own tools where it has them
  (`sqlite3` for a SQLite file).
- **Records of work that already happened** (a card that went through Build, an order that shipped, a chat's history)
  are test data, not a guess: write them as the app would have stored them.
- **What the data points at must pass the app's own checks:** a repo it names is a real repo (`git init`, with a first
  commit where the app wants one), a folder or file exists, an id it refers to is in the data.
- **Report what it takes to use the data:** a login and its password, or which project to open, each a line of its
  own in `made`. `SEEDER_SCHEMA`'s `made` description says the same.

### Docs that change

- **`CONCEPT.md`:** the Check row of The Board (the seeder writes the app's test data once per start, before the
  tester of the first round the reviewer passes; no longer read-only for the app's data); the Try it row and Where You
  Come In's test data bullet (seeded before Check's tester, or on Try it's first visit when it didn't run); The plan's
  usage limit (the seeder's turns in Check are hands-off; Try it's still don't wait).
- **`ARCHITECTURE.md`:** the seeder's Roles row (Check, then Try it; a session per lane); Sessions' `waitsOnApi` list;
  Card Moves (the rows above, and Try it after a Check seed); Restarts (a Check seeder resumed once); Preview Service
  (the seeder runs before the set-aside); `SeedRun.lane`, `SeedRun.changed` and `checkRun.seeded` in the Data Model.
- **The changelog entry** `test-data-before-check-s-tester` cites `seeder-test-data-for-try-it`, which listed seeding
  for the tester as a non-goal, and `tester-in-check`, whose set-aside the seed now comes before.

## Open questions

- **Q:** Should a Check seeder cut off by a restart be resumed once, or end with Retry and Move on as Try it's does?
  **Default:** resumed once, like every other hands-off turn in Check.
- **Q:** Should the seeder's role file move to `lane: check`, so the rulebook's Add rules for lists it under Check?
  **Default:** no. It still seeds in Try it when the tester didn't run, and Try it is where you see its data.
- **Q:** Should Check's page show the Test data section too, read-only? **Default:** no. Check's chat shows the seeder's
  run, and Try it's section says where the data came from.

## Alternatives considered

- **The seeder before the reviewer, or at Build's end:** the reviewer needs no data, and you chose after the reviewer.
- **The seeder never waits in Check either:** you chose the plan's limit to hold it like any hands-off turn, since
  Check is hands-off and nothing in it is yours to try yet.
- **One seeder session across both lanes:** its messages would show in the lane it was first filed under, and
  `waitsOnApi` couldn't tell a Check run from a Try it one by the session.
- **A `use` field in the seeder's report** for logins: a line in `made` already reaches both Test data and the tester.
- **A seeder that doesn't finish lets the tester run anyway, with no stop:** you kept your Refine choice that it stops
  Check, with Move on to run the tester.
- **Move on lands the round without the tester:** more bullets would land on you, and a round's reviewer bugs could
  skip Build.
- **Seeding at round 1, whatever the reviewer found:** the seed would be made against code still going back to Build.
- **Seeding again before the tester after each trip to Build:** a seeder turn every round; seeding once, in a round
  the reviewer passed, was chosen instead.
- **Retry or Prepare test data again on Check's page** to refresh a stale seed: Prepare test data again stays in Try
  it.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: an Opus 5.5 lead plus 2 Sonnet 5.5 chunks.** The lead adds `SeedRun.lane` and `SeedRun.changed` first, then builds the core
  in `hive.ts` (`startTester`'s check on the reviewer's bugs and the seed, `startSeeder` and `onSeederEnded` by lane,
  `waitsOnApi`, `RESUMED.seeder`, Retry, Move on to the tester, Stop, restart, `checkRun.seeded` and `testerMessage`'s
  cases, `SeedRun.changed` and the developer's message, `openTryIt`'s notes, `laterVisit`), `roles/seeder.md`,
  `SEEDER_SCHEMA`'s description, the docs and the changelog.
- **In parallel once `SeedRun.lane` is in:** one chunk does `TestData.tsx`'s lines and their test. **After the core:**
  one chunk writes the backend tests for each new Card Moves row, in `seeder.test.ts` and `tester.test.ts`.
