# Hands-off turns wait for their background work

A hands-off turn that is forced to report while its background commands or subagents still run no longer stops its
card on that `blocked`: the runner holds it as provisional, keeps the session's input open, and routes on the report
the session gives once the work has reported. Work that goes 60 minutes with no news is stopped, and a subagent that
dies without reporting is named to the session, so no turn waits forever.

## Detail
- **Answers the open backstop question of `2026-12-08-background-servers-stopped-before-the-report`.** A final report
  (anything but `blocked`) now stops whatever still runs with `stopTask()`, ends the input and closes a process still
  alive 30 s later, so a server left running no longer holds a turn. Ending a turn at its first result, rejected there,
  stays rejected: a `blocked` report while work is live is never final.
- **The two cases it comes from,** both on digging-deep: "Faster test runs", whose developer was forced to report at
  08:19, 08:29 and 08:46 while its baseline timing ran, killed its own work with `pkill` and reported `blocked`, and the
  card stopped; and "Supplies are goods", whose background tests subagent got "[Request interrupted by user]" at
  07:47:03 and never sent a `task_notification`, leaving the developer scheduling wake-ups until the hive restarted at
  08:55.
- **Checked against real Haiku turns** (Claude Code 2.1.332, SDK 0.3.332) before building: a background Bash comes as
  `background_tasks_changed` with `task_type: "local_bash"`, then `task_started` with the same `task_id`; at its end
  `task_notification` arrives before the level empties. With the input left open, Claude Code wakes the session by
  itself on the notification, and every turn after the first, woken or pushed, starts with a `system/init`, which the
  runner reads as a turn of the session's own. A message pushed after a provisional `blocked` started a new turn that
  ended in a structured report. A background Agent's `task_id` names its transcript,
  `~/.claude/projects/<cwd, non-alphanumerics as ->/<session>/subagents/agent-<task_id>.jsonl`. `q.stopTask(id)` on a
  subagent emits a `stopped` `task_notification` and leaves "[Request interrupted by user for tool use]" at the end of
  its transcript, so a stop the hive made is never also judged silent.
- **Any turn start counts as news,** the hive's own pushed notices and your messages included, not only turns Claude
  Code starts by itself: the stream doesn't tell them apart, and the cap only needs to catch work that has gone quiet.
- **The ask for a report goes in once per wait:** if the turn it starts still brings no report while nothing runs, the
  turn ends on the provisional `blocked` it holds, rather than asking every 2 minutes.
- **Checked through `SdkRunner` with real Haiku turns:** a background `sleep 61` held a forced `blocked`, showed
  "Waiting for 1 background task · 0 min", and the turn ended on the session's `done` 66 s in; Stop during a
  `sleep 302` wait came back `interrupted` at once with the sleep gone; with the cap at 2 min, a `sleep 3601` was
  stopped at 2 min, the session read the notice and reported, and the turn ended on that report.
- **Not covered by verification:** a usage-limit hit during a live wait (the error-result path is tested with an API
  failure only); a real subagent judged silent ("[Request interrupted" with no notification, or silent for 10 min),
  only in unit tests; and the walk on a card through the page, from Build to Check.
