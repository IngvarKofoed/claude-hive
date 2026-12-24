# Setup runs again when a CLAUDE.md changed, and Ship says when the tests were cut short

A card's worktree setup now runs again at the end of Build when a `CLAUDE.md` in the worktree changed since it was set
up, so Ship no longer lands with an old test command. Before, raising a project's test timeout never reached open cards:
they failed in Ship every time, and Back to Build couldn't help. Ship also says when a test run hit a time limit or was
killed, and lets the tests run for 20 minutes, up from 10.

## Detail
- **Found on digging-deep:** its suite outgrew the `timeout 300` stored in every open card's setup (exit code 124), and
  a leak in its tests hit `MemoryMax=3G` (137). Ship's line showed an unrelated parse error from earlier in the run.
- **At the end of Build, not at the merge:** a merge can stop on conflicts, in `CLAUDE.md` too, and the developer or
  Check's reviewer would be running tests while the setup reinstalls dependencies.
- **The card's ports are swept before the setup runs,** as when a card leaves Build: a server the developer left there
  would answer the setup's check of its start command.
- **Compared by fingerprint, not by what the merge brought in:** that also catches the planner's merge and the card's
  own edits. A setup from before the fingerprint counts as changed, so each card already open runs its setup once more.
  A `CLAUDE.md` that is a symlink counts with the file it links to. A setup that failed runs again too.
- **Known gaps:** only files named `CLAUDE.md` count, not a README or a doc one imports. A card already in Ship keeps
  its command until it passes through Build, or you press Prepare it again in Try it.
- **Known gap, a re-run that hits the plan's usage limit:** the card goes on to Check with the earlier setup, as for any
  re-run that fails, and the lane change drops the setup's pending retry, so Ship can still run the old test command.
  Back to Build runs the setup again. Holding the card in Build until the limit lifts would close it; not decided.
- **The setup being replaced is stored on the card (`previous`),** not in memory: a restart during a re-run would
  otherwise lose it, and Ship runs no tests for a card without a finished setup.
- **124 counts as a time limit only when the command uses `timeout`.** 137 and SIGKILL say "probably" out of memory:
  nothing tells the hive who sent the kill.
- **A run cut short shows its last lines** unless one says a test failed: its ERROR lines are no sign of why it ended.
  This narrows `2026-12-08-ship-shows-the-failing-test`.
- **20 minutes is only a guard against a hung run,** which holds the project's landing queue that long. A project that
  wants less puts its own `timeout` in its test command.
