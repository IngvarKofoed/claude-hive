# Hands-off turns wait for their background work

A hands-off session (planner, developer, reviewer, tester, seeder, spec keeper and the other turns that owe a report)
that ends a message while a background command or subagent still runs is forced by Claude Code to report at once. It
reports `blocked`, often after killing its own work, and the card stops. The runner already reads until the Claude Code
process exits and keeps the last report (`2026-12-08-background-servers-stopped-before-the-report`), so the fix is not
in reading longer. It's in three things the hive doesn't do yet: tell the session to leave its background work running
when it's forced to report, treat a `blocked` report given while that work runs as provisional, and look after the wait
itself: a 60-minute cap, and a word to the session when a subagent dies without reporting.

## Outcome

**What you get:**

- A card whose developer (or any hands-off role) starts long background work, such as an 11-minute test timing or a
  background subagent, carries on by itself when that work reports, and the board routes on the report it gives after.
- While it waits, the card stays ▶ working and off Home, and its chat's activity line reads "Waiting for 2 background
  tasks · 12 min".
- Background work that goes 60 minutes with no news (no task reporting back, no turn of the session's own) is stopped,
  and the session is told so and asked for its report. A long build whose helpers keep reporting carries on.
- A background subagent that stops without reporting no longer leaves its session asleep: the session is told which one
  stopped and that no result will come.

**How to verify:**

- On a test project, have a card's developer start `sleep 300` in the background and end its message: the card stays in
  Build ▶ working with the waiting line, no `blocked` stop appears, and about 5 minutes later the developer carries on
  and the card moves to Check on its `done` report.
- Press Stop during that wait: the card stops as it does today, the `sleep` is gone, and Retry starts a new turn.
- On a hive started with `HIVE_BACKGROUND_WAIT_MS=120000`, a background `sleep 3600` is stopped after 2 minutes with
  no news, the chat shows the session was told, and the card routes on the report that follows.
- Interrupt a developer's background subagent mid-run (kill its API call, or Stop it through Claude Code's task list):
  within a few minutes the developer's chat shows it was told the subagent stopped without a result, and it carries on.

## Key decisions

- **The fix lives in the runner** (extends). `SdkRunner` in `sessions/sdkRunner.ts` already reads until the process
  exits and keeps the turn's last report. It now also tracks live background work and decides whether a report is
  final. The board engine, `startTurn` and every role handler see one outcome per turn, as today.
- **Live work is read from `background_tasks_changed`** (new). The SDK's level signal lists every live background task
  with its `task_type`; the runner replaces its set with each payload, as the SDK's docs ask, and leaves out `ambient`
  tasks. `task_started` and `task_notification` are read only to name tasks and to tell a reported end from a silent one.
- **A report is provisional only when it's `blocked` and work still runs** (new). Any other report (`done`, the
  planner's `waiting`, a report with no `status`) is final at once: the runner stops what still runs with
  `stopTask()` and ends the turn, which also gives the 12-08 changelog its backstop for a server left running. A
  `blocked` report while the set isn't empty waits; a later report replaces it.
- **The session is told, not Claude Code changed** (new). Claude Code's `[structured-output-enforce]` stays: the hive
  can't turn it off while it uses `outputFormat`. Every turn with an `outputFormat` gets one rule appended to its
  instructions, `BACKGROUND_WORK_RULE`, in the runner: when told to report while background work whose result you still
  need runs, leave it running and report `blocked` with a reason that starts "Waiting for background work"; you'll be
  woken when it reports. If all that still runs is a server or watcher, stop it and give the final report. One place,
  so no role file can miss it.
- **The input stays open while the turn waits** (diverges). Today the runner ends the input stream at the first result
  with no queued turns. A turn with live background work keeps it open, so the hive can still push a message into the
  session: the cap's notice, a dead subagent's notice, or the ask for a report.
- **The 60-minute cap counts time with no news** (new). Its clock restarts whenever a background task reports (a
  `task_notification`) or the session takes a turn of its own, so only 60 minutes in which nothing happened is
  stopped: a long build whose overlapping helpers keep reporting runs on, while a stuck test or a forgotten server is
  caught. `BACKGROUND_WAIT_MS = 60 * 60_000` is a constant in the runner, passed through `SdkRunner`'s constructor;
  the backend reads `HIVE_BACKGROUND_WAIT_MS` at startup to shorten it, only for checking this. Not a setting.
- **A silent stop is judged from what the hive already sees** (new). A task counts as stopped without reporting when it
  left the set and no `task_notification` for it has come by the next minute's check, or, for a subagent, when its transcript ends on "[Request interrupted"
  or hasn't grown for 10 minutes while its last entry isn't a tool call still waiting for its result.

## Goals

- No hands-off card stops on a forced `blocked` while its own background work runs.
- No hands-off session waits forever: on a dead subagent, on work past the cap, or on a server left running.
- The wait is visible on the card's chat, and Stop and Retry work during it.

## Non-goals

- Talk turns (Refine, Mockup and Spec chats) and project chats' own turns: they have no `outputFormat` and end with
  you. A project chat's Make it an idea and Make it phases draft turns do have one, and are covered like any other turn
  with an `outputFormat`.
- A line on the board tile or Home for the wait.
- Pacing or limiting how much background work a session starts.
- Changing the role rule that servers and watchers are stopped before the report; it stays.

## Design

### The forced report today

On digging-deep's "Faster test runs" card the developer started the baseline timing and two watchers in the background
and ended its message "Waiting for the baseline to finish." Claude Code answered with `[structured-output-enforce]`, a
prompt-started turn's rule. The developer read that as the end, ran `pkill` on its own test run, stopped its Monitor,
committed and reported `blocked`. The runner took it, the process exited, and the card stopped. It happened at 08:19,
08:29 and 08:46. Nothing killed the work but the session, because it believed its turn was over.

On "Supplies are goods" the developer's background tests subagent got "[Request interrupted by user]" at 07:47:03 and
never sent a `task_notification`. The developer, in turns Claude Code starts by itself (which get no enforce), kept
scheduling `ScheduleWakeup` and reading `git status` as "still working" until the hive restarted at 08:55, when Claude
Code finally reported the subagent `stopped` as an orphan.

### What the runner tracks

Per turn with an `outputFormat`, beside `openTools`:

- `live`: the latest `background_tasks_changed` payload, without `ambient` entries, as a map from `task_id` to
  `{ type, description, since }`. Reset to empty when the turn starts, as the SDK says a new process does.
- `named`: descriptions from `task_started`, for the notices' words.
- `reported`: `task_id`s a `task_notification` has ended.
- `lastNewsAt`: when the turn first waits, and again at every `task_notification` and every turn of the session's own;
  cleared when `live` empties.
- `provisional`: the last report, while it's `blocked` and `live` isn't empty.

### At each result

1. A report whose `status` isn't `blocked`, or one with no `status`: final. An error result (a limit, an API failure, a
   hook block) during a wait is handled the same way, and returns the error outcome. `stopTask()` each live task, end the input,
   and once the process has exited (or 30 s after, `close()`), return the outcome.
2. A `blocked` report with `live` not empty: provisional. Keep the input open and wait. The activity line becomes
   "Waiting for N background tasks · M min", refreshed every minute through `onActivity`.
3. No report, `live` not empty: wait the same way; the session ended a self-started turn without a report.
4. No report, `live` empty, a provisional report held: the work has ended. If no turn of the session's own starts within
   2 minutes, push "Your background work has finished. Carry on, then end with your report." A prompt-started turn ends
   in the enforce, so a report follows. This 2-minute timer isn't only started here: it starts whenever `live` becomes
   empty while the turn waits, on a `background_tasks_changed` payload as well as at a result, and a turn of the
   session's own cancels it. So a wait whose last task ended with no turn after it still gets the ask.
5. `live` empty and nothing provisional: today's behaviour, unchanged (`queued_turn_count`, end the input).

A turn started by Claude Code on resume to answer an old notification (the 12-08 failure: "No response requested.")
brings no report, so it never ends the turn by itself: the rules above only end a turn on a report.

### The cap

When `now - lastNewsAt` passes `BACKGROUND_WAIT_MS`, the runner `stopTask()`s each live task and pushes: "Your
background work went 60 minutes without news and was stopped: <description, one per line>. End with your report."
News is a background task reporting or a turn of the session's own; either restarts the clock. A long build whose
helpers overlap, so `live` never empties, runs on as long as one of them reports at least once an hour.

### A task that stopped without reporting

Checked every minute while the turn waits:

- A task that left `live` and still has no `task_notification` at the minute's check after it left. The SDK leaves the
  order of the level and the notifications unspecified, so a task is never judged the moment it leaves: it gets at
  least one full minute for its notification to come.
- A `local_agent` task whose transcript, `<session dir>/subagents/agent-<task_id>.jsonl`, ends on a line starting
  "[Request interrupted", or hasn't grown for 10 minutes while its last entry isn't an assistant tool call still waiting
  for its result. A transcript the runner can't find means the task isn't judged silent.

The runner `stopTask()`s it if it's still listed, and pushes: "Your background subagent “<description>” stopped at
<time> without reporting (<interrupted | silent for 10 min | ended with no notification>). No result will come from it:
check what it left in the worktree and carry on." Each task is reported once.

### Stop, Retry and a restart

- **Stop** during a wait: `interruptRequested` as today, then `stopTask()` each live task, end the input, and `close()`
  if the process is still alive 10 s later. The outcome is `interrupted`, so the role's Stop line and Retry are as now.
- **Retry** starts a new turn on the same session, as now; `live` starts empty.
- **A hive restart** kills the process; the restart path's "Your last turn was cut off…" resumes the session, and
  Claude Code itself reports the orphaned tasks `stopped` (`reason: "worker_restart"`), as it did at 08:55.
- **The usage limit and API failures** end the turn as an error at once, wait or not. During a wait, the error result
  is handled like a final report (step 1): `stopTask()` each live task, end the input, `close()` if the process is
  still alive 30 s later, then return the error outcome, so a retry never resumes the session beside a process that
  still runs.

### The rule the session gets

Appended after the role's instructions and any `extraInstructions`, for every request with an `outputFormat`:

> The hive waits for background work you start. If you're told to call StructuredOutput while background work whose
> result you still need is running (a command or a subagent), leave it running: don't stop or kill it. Report `blocked`,
> with a reason that starts "Waiting for background work", and you'll be woken when it reports; then carry on and
> report again. If all that still runs is a server or watcher, stop it and give your final report. Don't use
> ScheduleWakeup, CronCreate or /loop to wait.

### Docs

`docs/architecture/sessions.md` gets a paragraph on the wait beside **API failures**, and the changelog entry
`hands-off-turns-wait-for-background-work` records the two digging-deep cases and cites
`2026-12-08-background-servers-stopped-before-the-report`, whose open backstop question this answers.

## Open questions

- **Q:** Should a `blocked` report whose reason doesn't start "Waiting for background work" still count as provisional
  while work runs? **Default:** yes. The status and the live set decide, never the prose; a real block reported while a
  test runs waits for the test, then the session is asked again and can repeat it.
- **Q:** Does a `ScheduleWakeup` or cron count as background work? **Default:** no. It isn't in
  `background_tasks_changed`; the appended rule tells hands-off sessions not to use one, and a final report closes a
  process that lingers on it.
- **Q:** Is 10 minutes of silence right for a subagent with no open tool call? **Default:** yes. A live subagent between
  tool calls is waiting on the API, which answers or fails within minutes; one running a long command has an open call
  and is never judged silent.

## Alternatives considered

- **A hive `report` tool in place of `outputFormat`**, so Claude Code never enforces and the hive asks for the report
  only when nothing runs. Rejected: it replaces the checked `structured_output` path for every role, and the SDK's
  `tool()` takes a zod shape, not the roles' JSON schemas.
- **A Stop hook that blocks the stop while work runs.** A block makes the session continue at once, not sleep, so it
  would poll its own work.
- **One 60-minute clock per wait, or a cap on each task's own age.** Rejected: both stop a long, healthy build whose
  background helpers overlap; restarting the clock on news stops only work that has gone quiet.
- **Ending the turn at the first result and closing the process** was built and reverted on 12-08; this design ends a
  turn only on a final report.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** Nearly all of it is one code path in `sessions/sdkRunner.ts` and its tests, where the
  result handling, the open input and the timers depend on each other; the doc and changelog edits are small.
  Start by checking against a real Haiku turn that `background_tasks_changed` arrives and that a pushed message after a
  provisional result starts a prompt-started turn, as the 12-08 entry did for `close()`, and that a `local_agent`
  task's `task_id` names its transcript (`subagents/agent-<task_id>.jsonl`; the hive reads subagent transcripts through
  `getSubagentMessages` today).

