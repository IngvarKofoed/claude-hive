# Measure how much time tests take

A card's tests can run three times: the developer runs them in Build, the reviewer in Check, and Ship on the squash
before it lands. On a project with a slow suite that looks like the biggest single cost, but the hive records none of
it. This change measures it without changing how tests run: Ship times its own run and stores it with the landing, and
every card turn times its Bash runs of the setup's test command, subagents' included, through an SDK `PostToolUse`
hook the session runner adds. Stats shows the result as an "Of which tests" figure beside time, per role, by week and
by project, with Ship's runs as a row of their own.

## Outcome

**What you get:**

- Stats' Where the money goes has an **Of which tests** column beside Time: how much of each role's turn time went to
  test runs, with its share of that time.
- A row **Ship's tests** under the table's Total: how many test runs Ship made and their time, with no tokens or
  dollars.
- A new panel, **Time in tests by week** (or **by project**, with the page's own switch): each role's test time and
  Ship's, per row, with a Total.
- Turns from before this change, and turns a restart cut off, read "Not recorded" for test time, never 0.

**How to verify:**

- Land a card on a project whose setup has a test command: Stats' Ship's tests row gains one run, with about the time
  the Ship history's "Running the tests on it" to "The tests passed" took. A run that fails, or one cut short by the
  20-minute limit, counts too.
- Let a card go through Build and Check on such a project: the Developer and Reviewer rows show a non-zero Of which
  tests, no larger than their Time, and the week's row in Time in tests shows the same figures.
- A developer turn that runs `timeout 600 npm test -- one.test.ts` or `npm run test`, where the setup's command is
  `npm test`, counts; one that only runs `npm run build` doesn't. With setup `pytest`, `pip install pytest` doesn't
  count.
- A developer that starts the suite in the background and is woken when it ends, with no wait loop, still gets the
  suite's whole run counted.
- With the Projects filter on a project with only old cards, Of which tests reads "Not recorded".

## Key decisions

- **Time Bash calls with SDK hooks in the runner** (new). `sdkRunner.ts` passes `hooks: { PreToolUse, PostToolUse,
  PostToolUseFailure }`, each matched to `Bash`, on every card session's turn. Hooks fire for subagents' calls too
  (`agent_id` is set), which reading the stream wouldn't give us reliably. The hooks only observe: they return
  `{ continue: true }` at once and never block or change a call. Your own hooks from `settingSources` keep running.
- **What counts as a test run** (new). A pure matcher, `sessions/testRuns.ts`, against the card's setup test command
  as it stood when the turn started, widened to its obvious equivalents (`npm test` ↔ `npm run test`, leading
  `VAR=value` dropped, each `&&`/`;` part on its own) and matched only where a command starts, so wrappers and extra
  arguments count (`timeout 600 npm test -- x`, `cd pkg && npm test 2>&1 | tail`), and `npm run test:unit` and
  `pip install pytest` don't. Background runs and wait loops count as described under Design.
- **Background runs timed to their task's end** (extends). A matching Bash call run in the background counts from its
  start to its task's `task_notification`, read from the task messages the runner already handles for
  `BackgroundWork`, or to the turn's end, whether or not a wait loop waits for it.
- **Wall-clock coverage, not summed call time** (new). A turn's test time is the union of its test calls' intervals,
  clipped to the turn, so subagents running tests in parallel never make Of which tests exceed Time.
- **`turns.test_ms`, NULL for not recorded** (extends). A new nullable column on `turns`, written by `endTurn` beside
  `usage`. NULL is "Not recorded", as `usage` NULL is for tokens; a turn whose runner timed calls writes a number, 0
  included.
- **Ship's run as a `ship-tests` card event** (extends). `landFlow` adds one event per run of `runToEnd` on the squash,
  `{ ms, result: "passed" | "failed" | "cut-short", command }`, read through the existing `statsEvents`. No new table.
- **`Cost` carries test time** (extends). `testMs` and `testMissing` join `Cost` in `shared/stats.ts`, summed by
  `addCost`, so every role row, cell and backend merge carries them with no new plumbing. Ship's runs are a separate
  `shipTests` figure, since they aren't turns.
- **Ship's tests sit outside the Total** (new). The Total is the hive's spend in turns; Ship's run is no turn and
  costs no tokens, so its row sits under Total, set apart, and isn't added to it.

## Goals

- Know how much of the developer's and reviewer's time goes to tests, and how much Ship's run adds.
- Enough to decide whether a "skip a rerun on a commit that already passed" tool is worth building.

## Non-goals

- Changing how tests run: same commands, same limits, same role instructions.
- A `run_tests` hive tool, or skipping reruns.
- A test figure on a card's Tokens or History page.
- Back-filling test time from old transcripts.
- Timing test commands other than the setup's and its equivalents (a developer's own `npx vitest run x` when setup
  says `npm test`).

## Design

### Timing a turn's test runs

`TurnRequest` gains `testCommand: string | null`, which the hive fills from `card.setup.test` when the setup is done,
for every card session's turn. Project chats and the usage read get no hooks.

In `sdkRunner.ts`, a `TestClock` (in `sessions/testRuns.ts`, pure, every method takes `now`) lives for the turn:

- **PreToolUse** on Bash: if `isTestRun(tool_input.command, testCommand)` or it's a counted wait loop, remember
  `tool_use_id → startedAt`. A call with `run_in_background: true` that matches opens a background interval instead:
  its PostToolUse comes at once, carrying the background task's id in `tool_response`, and the interval stays open
  until that task's `task_notification` arrives in the stream (the same messages `BackgroundWork` reads), or the turn
  ends. While it's open, "a background test run is out" for its thread.
- **PostToolUse / PostToolUseFailure** on Bash: close the interval. The end is now; the start is `now − duration_ms`
  when the SDK gives it (it excludes hook and permission time), else the remembered PreToolUse time. A failing suite
  (non-zero exit) and an interrupted call (`is_interrupt`) both come through PostToolUseFailure and count.
- **Turn end:** calls still open (a Stop, the turn ended under them) close at the turn's end. The union of the
  intervals, clipped to the turn's start and end, is `testMs`, returned on `TurnOutcome` beside `usage` and written by
  `endTurn`.

With no test command, the clock still runs and returns 0: nothing can be told apart as a test run, and every turn
reading "some not recorded" for want of a setup would only be noise.

### The matcher

`isTestRun(command, testCommand)`: whitespace is normalised in both. The candidates come from the test command:

- each of its `&&`/`;` parts on its own, leaving out `cd …` parts (a `cd x && npm test` or `a; b` setup matches a
  plain `npm test`, or `a` or `b`);
- each with leading `VAR=value` assignments dropped (`PORT=5213 npm test` gives `npm test`);
- for npm, pnpm and yarn, `<pm> test` and `<pm> run test` as each other's equivalents.

A candidate matches only at a command position: the start of the command, or after one of `; & | (` (`&&` and `||`
included), skipping leading `VAR=value` assignments and the known wrappers `timeout N`, `time` and `env`. It must
then be followed by the end, whitespace, or one of `; & | )`. So `npm test -w packages/backend` counts,
`npm run test:unit` doesn't, and with setup `pytest`, `pip install pytest` doesn't, since `pytest` there is an
argument.

**Wait loops.** A Bash command with a `while` or `until` loop that contains `sleep` counts when it names a candidate,
or when a background test run is out in the same turn and thread (main thread or the same `agent_id`). That catches
`until ! pgrep -f vitest; do sleep 5; done` after a backgrounded `npm test`. Once the background run's task ends, it's
no longer out, so a later sleep loop (waiting for a server, say) isn't counted. A loop's time overlaps the background
run's own interval, and the union counts it once.

### Ship's run

In `landFlow`, around the existing `runToEnd(test.command, worktree, LANDING_TESTS_LIMIT_MS)`, the hive times the run
and adds a `ship-tests` event: `result` is `passed` when `ok`, `cut-short` when `cutShort()` says so (time limit or a
kill), else `failed`. Every attempt counts, a squash retried after main moved included. A run the hive's own exit
kills leaves no event: the landing never sees its end, and that run is simply missing.

### Stats

- `StatsTurnRow` gains `testMs: number | null` (`statsTurns` selects `t.test_ms`). `turnCost` sets `cost.testMs`, or
  `testMissing = 1` when it's null. A session from before turns were recorded counts `testMissing = 1` with its turn.
- `StatsFigures` gains `shipTests: { runs: number; ms: number }`, filled from `ship-tests` events into the cell of the
  event's project and week. `StatsStart` gains `"tests"`: the date of the first turn with `testMs` recorded, so the
  week rows can say where recording began, as they do for tokens.
- `addFigures`, `emptyFigures` and the page's `statsMerge` carry both; a backend on an older version sends neither,
  and a missing `testMs` reads as missing for each of its turns.

On the page (`pages/Stats.tsx`):

- **Where the money goes:** an **Of which tests** column after Time, in every role row and the Total: the time, with
  its share of the row's Time under it ("36% of its time"), through `Fig` with `gapOf(turns, testMissing)`. Under
  Total, a **Ship's tests** row: runs in the Turns column ("3 runs"), its time under Time and Of which tests, and
  `NO_FIGURE` for Tokens, ≈ Dollars and Share. A line under the table says Ship's tests aren't turns and aren't in the
  Total.
- **Time in tests by week / by project:** a `RowsTable` panel after Every role by week, with a column for each role
  that has recorded test time anywhere in the shown figures, then Ship's tests, then Total. Each cell is the time with
  "N% of its time" under it; `weekNotes={["tests"]}`.

`docs/CONCEPT.md`'s Stats bullet, `docs/architecture/data-model.md` (`turns.test_ms`, the `ship-tests` event) and
`docs/architecture/sessions.md` (the hooks) are updated with it.

## Open questions

- **Q:** Should a turn with no setup test command record 0, or "Not recorded"? **Default:** 0. The figure is "time in
  the setup's test command", and with none that's truly 0; "Not recorded" would mark every early product-owner turn.
- **Q:** Should Ship's tests be added into the Total's time? **Default:** no. The Total is turn time, the hive's spend;
  Ship's row stands apart under it.
- **Q:** Should the hooks run on the tester's and seeder's turns too? **Default:** yes, on every card session: they
  never run the suite in practice, and leaving them out would make their rows read "Not recorded" instead of 0.

## Alternatives considered

- **Read Bash timings from the transcript after the turn.** No hook needed, and it could even back-fill, but a
  subagent's calls live in their own transcript files and old ones get deleted. The brief rules out back-filling.
- **Sum each call's duration.** Simpler, but parallel subagents would make test time exceed turn time, and "of which"
  would stop meaning anything.
- **Count background runs only while a wait loop runs.** A woken-on-notification wait would read as 0, so slow suites
  would be undercounted most; rejected in review for wait loops plus the task's end.
- **Time background runs by their task's end alone, dropping wait loops.** Rejected in review: wait loops stay, as
  agreed in Refine, and the task's end is added to them.
- **Match the setup's test command word for word, and show the misses on the page.** Rejected in review for the
  widened matcher.
- **Have the setup report the patterns that count** (the command plus the runner it calls). Rejected in review for
  the widened matcher; targeted runs through the runner (`npx vitest run x`) stay uncounted.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds the backend: `sessions/testRuns.ts` with its tests, the hooks
  in `sdkRunner.ts`, `turns.test_ms`, the `ship-tests` event in `hive.ts`, and `statsView.ts`, and settles the new
  `Cost`/`StatsFigures` fields in `shared/stats.ts` first. Then one subagent builds the Stats page column, Ship's row,
  the new panel and `statsMerge` against those types, checked against the Outcome bullets.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The matcher and hook timing carry the `(new)` decisions; the page work
  is a settled shape over existing `Fig` and `RowsTable` parts.
