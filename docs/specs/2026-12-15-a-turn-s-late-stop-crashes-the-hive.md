# A turn's late stop no longer crashes the hive

A stop request that a session never answers can no longer take the backend down. The session runner catches the
SDK's rejection of `interrupt()`, logs it and resolves, so no caller has to remember a `.catch`. A process-wide
`unhandledRejection` listener, installed first thing in `server.ts`, logs any other stray promise rejection with its
stack and keeps the hive running.

## Outcome

**What you get:**

- Stopping a turn never ends the hive, whatever stopped it: setup's or the seeder's 10-minute limit, the committer's
  3 minutes, Stop on a card or a chat, Cancel on a chat's draft, Park or Delete. A stop the session never answered
  leaves one line in the terminal, and nothing else.
- Any other promise rejection nobody handles is printed in the terminal with its stack, and the hive keeps running.
- Turns still end the way they say they did: a timed-out setup still reads "It ran longer than 10 minutes and was
  stopped."

**How to verify:**

- Let a setup turn reach its time limit, with the SDK rejecting the stop with "Query closed before response received"
  because the session ended first. The backend keeps running and keeps answering the page. The terminal shows one line
  naming the session and that message, and the card's setup reads "It ran longer than 10 minutes and was stopped."
- Press Stop on a card whose session closes before it answers. The press succeeds with no error on the page, and the
  turn ends as stopped.
- Leave a rejected promise unhandled anywhere in the backend. The terminal prints "Unhandled promise rejection" with
  the error's stack, and the process is still running afterwards.
- Make a startup step fail, such as the rulebooks' first read. The hive still ends with exit code 1 and that step's
  error, as today, and never prints "the hive keeps running".

**Nothing to try:**
The change is in the backend's error handling alone: nothing in the page looks or works differently while the hive
stays up.

## Key decisions

- **The runner owns the guard** (extends). `SdkRunner`'s `interrupt()` catches the SDK's rejection, and
  `RunningTurn.interrupt()`'s contract becomes "never rejects". This extends the catch `sdkRunner.ts` already has for
  an interrupt asked for before `query()` existed (line 364, "don't crash on a late reject") to the path that awaits
  the SDK. One place covers all nine callers, five of which have no `.catch`: two bare `void`s and three awaited. It
  also covers the next caller someone writes.
- **Every rejected stop is logged the same way** (new). Whether the turn ended first, Claude Code exited, or the SDK
  failed some other way, the runner writes one line, `Stopping session <id> got no answer: <message>`, and resolves.
  How the turn ended stays the turn's own business: `interruptRequested` is set before the SDK is asked, so `done`
  reads as interrupted, as it does today.
- **The runner takes the hive's `log`** (extends). `new SdkRunner(images.read, log)` in `server.ts`, with
  `console.log` as the default for tests and other callers. It's the same `log` the backend's other services are
  given.
- **A process-wide net for promise rejections** (diverges). Node's default turns an unhandled rejection into an
  uncaught exception and exits, which is what killed the hive. A `process.on("unhandledRejection")` listener replaces
  that default: one stray rejection costs one line in the terminal, not every running card and chat. The line is all
  there is, as you chose: the flow that threw is left half done, and a card can be left ▶ working with no turn, off
  Home and with no notification, until a restart's recovery clears it as it does today. It's installed before
  anything else in `server.ts` runs. A startup step that `server.ts` awaits and that fails still ends the process with
  code 1, since Node never sends that rejection to the listener.
- **Synchronous exceptions keep Node's default** (reuses). `uncaughtException` still ends the process: after a
  synchronous throw, state can be half-written, and the brief leaves it out.
- **Callers, turn rows and outcomes are left alone** (reuses). The `timedOut` and `stopping` marks,
  `turnOutcomeLine`, `onSetupEnded` and the `.catch`es some callers already have stay as they are. With the runner's
  guarantee those `.catch`es can no longer fire, and removing them isn't this card's job.

## Goals

- No rejection from stopping a turn reaches Node's top level, from any of the hive's stop paths.
- A rejection that slips through anywhere else is logged with enough to find it (its stack) and costs nothing more.
- Turns end and are recorded exactly as they are today.

## Non-goals

- Making a timed-out or stopped turn really end when its session ignores the stop (today's setup took 22 minutes).
  That's a separate card. Stop's request still waits for the SDK's answer, as today.
- Uncaught synchronous exceptions.
- Restart recovery, which already picked the cut-off planner turn back up.
- Writing the backend's log to a file, or showing a caught rejection on the page or as a notification.

## Design

### What happened

The turn rows show the sequence (times in UTC, as stored). Setup turn `5ea3fd5a` started at 13:33:55. At 13:43:55,
the timer in `Hive.startTurn` (`hive.ts:9064–9071`) marked it `timedOut` and called `void turn.interrupt()`. The
session was waiting on a hung background check and didn't answer. At 14:06:35 the turn ended by itself, and its row
was written as "stopped". Then the SDK's `readMessages` cleanup rejected the still-pending control request with "Query
closed before response received". `SdkRunner`'s `interrupt` (`sdkRunner.ts:497–500`) awaits `current.interrupt()`, so
the rejection passed to the bare `void` and nothing caught it. Node exited, cutting off planner turn `76765e9b` on
another card, and the hive stayed down until 14:11:36.

### Where stops come from

All nine call sites go through `RunningTurn.interrupt()`:

| Caller | Today |
| --- | --- |
| Setup's and the seeder's time limit, `hive.ts:9069` | `void`, no catch: **crashed today** |
| The committer's 3 minutes, `hive.ts:6421` | `void`, no catch |
| Card Stop, `Hive.stop`, `hive.ts:4348` | awaited: a rejection gives the page a 500 |
| Chat Stop and draft Cancel, `chats/index.ts:277, 325` | awaited: a rejection gives the page a 500 |
| Stop's leftovers, card Delete, Park, chat Delete: `hive.ts:3465, 3698, 3878`, `chats/index.ts:410` | already `.catch` |

The only real runner is `SdkRunner`. `refreshUsageAfterTurns` hands back the same turn object, and `FakeTurn`'s
`interrupt` never rejects. So fixing `SdkRunner` fixes every row.

### The runner

`SdkRunner.start` gets one local helper. Both interrupt paths use it: the early one in `done` (line 364), which today
swallows the rejection silently, and the returned `interrupt`.

```ts
const stop = (q: Query) => q.interrupt().then(
  () => undefined,
  (error: unknown) => this.log(
    `Stopping session ${request.sessionId} got no answer: ${error instanceof Error ? error.message : String(error)}`,
  ),
);
// …
interrupt: async () => {
  interruptRequested = true;
  if (current) await stop(current);
},
```

`interrupt()` still resolves only once the SDK has settled, so Stop waits for its answer as it does today. The JSDoc
on `RunningTurn.interrupt()` in `sessions/types.ts` says it never rejects, and that a stop the session doesn't answer
is the runner's to log.

### The net

The net is a small module, `packages/backend/src/strayRejections.ts`, exporting
`catchStrayRejections(log: (line: string) => void)`. It registers one `unhandledRejection` listener that writes
`Unhandled promise rejection, the hive keeps running:` followed by `reason.stack` (or `String(reason)` when the reason
isn't an `Error`). `server.ts` calls it with `console.error` as its first statement after the imports, before
`claimDatabase`. It goes to stderr, beside the backend's other failure lines.

Startup's awaited steps (`addresses.start()`, `certificates.ensure(…)`, `rulebooks.refreshAll()`, `listening.ready`)
need no wrapping. On this Mac's Node 26.10, both plain and under `tsx`, a top-level `await` in the entry module that
rejects ends the process with code 1 and prints its stack, even with an `unhandledRejection` listener installed. The
listener never sees it. The How-to-verify bullet on a failed startup step pins this, so a future Node that changes it
shows up as a failed check.

Vitest fails a run on any unhandled rejection in its own process, so the net's own check runs in a child Node process,
as `db/lock.test.ts` already does with `spawn(process.execPath, …)`.

### Docs

- `docs/architecture/sessions.md`, first paragraph: Stop calls `interrupt()`, which never rejects, and a stop the
  session doesn't answer is logged by the runner.
- `docs/changelog/2026-12-15-late-stop-request.md`: the lead, plus a Detail on the rejected per-caller `.catch`es and
  that synchronous exceptions still end the process.

## Open questions

- **Q:** Should the runner skip its log line when the turn had already ended before the stop was rejected? That's the
  harmless race, and it's what happened today. **Default:** log it anyway. It's one line per stop, and it's the line
  that would have explained today's crash.

## Alternatives considered

- **A `.catch` at each caller.** It would fix the two bare `void`s and the three awaited calls, but the guarantee
  would live in nine places, and the next caller would be the tenth. Rejected: the runner is the one place every stop
  passes through.
- **`--unhandled-rejections=warn` in the `dev` and `start` scripts.** It would need the same change in two scripts,
  it's lost when `server.ts` is run any other way, and it can't be tested from code. Rejected in favour of the
  listener.
- **A supervisor that restarts the backend (launchd `KeepAlive`).** Every restart still cuts off running turns, and
  each cut-off turn gets only one resume. It treats the symptom, so it's out of scope.
- **Show a caught rejection on the page** (a warning mark on ☰, or a header line). Rejected: the terminal line is
  enough for this card.
- **Also write caught rejections to a file under `~/.claude-hive/logs/`.** Rejected: the brief leaves a log file out.
- **Drop the net and keep only the runner's guard.** Rejected: in Refine you chose the stop fix together with the net.
- **Install the net only once startup is done**, or **wrap startup to exit 1 explicitly**. Rejected: an awaited
  startup step that fails already ends the process with code 1 with the net installed first, and a check pins it.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** It's one small thread: the runner's helper and its `log`, `types.ts`'s JSDoc, the new
  module and its one call in `server.ts`, two tests and two doc edits. Every decision is pinned down here, with
  nothing to interpret and no chunk worth handing off.
