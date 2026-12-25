# Time in tests on Stats

Stats now shows how much of each role's turn time went to running the setup's test command, as an Of which tests
column, a Ship's tests row under the Total and a Time in tests panel by week or by project. Card turns time their Bash
test runs, subagents' included, through observe-only SDK hooks (`turns.test_ms`); Ship stores each run on the squash as
a `ship-tests` event. Turns from before, and turns a restart cut off, read "Not recorded".

## Detail
- Rejected reading Bash timings from transcripts after the turn: a subagent's calls live in their own transcript files,
  which Claude Code deletes after a while, and back-filling was out of scope anyway.
- Rejected summing each call's duration: parallel subagents would make test time exceed turn time. A turn's figure is
  the union of its test calls' intervals, clipped to the turn.
- Rejected counting background runs only while a wait loop runs (a woken-on-notification wait would read 0) and
  dropping wait loops for the task's end alone: both count. A backgrounded test call is timed to its
  `task_notification`, found through `tool_response.backgroundTaskId` (checked against `sdk-tools.d.ts` and a real
  transcript), or to the turn's end.
- Rejected matching the setup's command word for word, and having the setup report runner patterns. Targeted runner
  calls such as `npx vitest run x` when setup says `npm test` aren't counted: the figure undercounts a developer that
  runs single files that way.
- A turn with no setup test command records 0, not "Not recorded"; so does a turn whose setup wasn't done yet.
- A Ship run the hive's own exit kills leaves no `ship-tests` event: the landing never sees its end. A setup turn that
  fails to start writes null.
- Ship's tests stay out of the Where the money goes Total (no turn, no tokens); the Time in tests panel's own Total
  adds Ship's time to the roles'.
