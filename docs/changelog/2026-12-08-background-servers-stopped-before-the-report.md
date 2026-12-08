# Background servers stopped before the report

The developer and reviewer now stop any server or watcher they start in the background before their final report.
One left running keeps the session's Claude Code process alive, and the runner ends a turn only when the process
exits: a developer that left its app running held its card ▶ working in Build for 1 h 45 min, its report already
written. The developer's old line, that whatever listens on the card's ports is stopped when the card leaves Build,
read as leave to keep it running.

## Detail
- **Revisits the developer's line from `2026-11-27-worktree-setup-and-try-it`.** The hive still stops what listens on
  the card's ports when it leaves Build, Check or Try it; only the role's mention of it is gone.
- **A turn's last result wins, not its first.** A session that owes a report and ends a message while background work
  runs (a builder subagent, a test suite) is made to report at once by Claude Code (`[structured-output-enforce]`), and
  usually reports `blocked`. When the background work ends, Claude Code wakes the session for a turn of its own, the
  work goes on, and a later report replaces the forced one. The runner reads until the process exits and keeps the last
  result, which is what lets this work: the flux developer of 2026-12-06 was forced to report `blocked` twice before its
  `done`.
- **Rejected, built and reverted: ending the turn at its first result**, closing a process still alive 10 s later. It
  ran in the hive for one morning and killed a magic-grow build twice: it took the forced `blocked` as final and closed
  the process, killing the background builder halfway; and on Retry it took the result of a turn Claude Code started by
  itself on resume, to answer the dead builder's notification ("No response requested."), as the end, and closed the
  developer mid-work ("didn't return a report").
- **Still open: a backstop for a process that never exits.** The role line only asks. A server left running still
  holds the turn forever, with Stop and a kill of the server as the way out. The SDK's `background_tasks_changed`
  message lists the live background tasks and their `task_type`; a backstop could close a process that is idle with
  only background shells left a long while after its last report. Not built: a slow background test suite after a
  forced report would be cut off too.
- **What closing does,** checked with one real Haiku turn through `SdkRunner`: `close()` ends stdin, sends SIGTERM 2 s
  later and SIGKILL 5 s after that, and Claude Code stops its own background shells as it exits. A normal process exits
  0.5–2.4 s after the turn's last message (measured on 40 turns).
