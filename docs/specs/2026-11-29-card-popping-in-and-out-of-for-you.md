# A card that signs off by itself stays ▶ working until Plan

When a card signs off by itself, through Review & sign off or an amendment, it shows up in For you for a moment as a
Spec card ("Reviewed. Sign off…") and then leaves as it moves to Plan. The board's ● needs you badge and the header
count flicker with it. That happens because the turn-end handler decides "nothing runs, so it waits for you" while
the sign-off is still committing the spec. The fix teaches the backend that a move the hive is making on its own
counts as work. A new `handOff` wrapper marks the card as handing off, keeps it ▶ working, and settles it only once
the move ends. Every place that turns an idle card to ● needs you checks that mark first. The page doesn't change: it
already shows whatever state the backend sends.

## Outcome

**What you get:**

- A card that signs off by itself goes from ▶ working in Spec to ▶ working in Plan. In between it never shows in For
  you, in the header count, or as ● needs you on the board.
- A sign-off that fails still leaves the card ● needs you in Spec, with its error line in For you, as today.
- A restart in the middle of such a sign-off doesn't leave the card stuck at ▶ working.

**How to verify:**

- Make the spec commit slow (a test double that holds `commitFile` for a few seconds). Press Review & sign off on a
  spec the review passes. For you, its count and the board never show the card as needing you, and it reaches Plan
  with the planner running.
- Do the same for an amendment whose review the spec writer asks for, once with a review that finds nothing and once
  with one the spec writer applies without a question. The result is the same.
- Make the spec commit fail (an `index.lock` in the worktree's git folder). The card stays in Spec, ● needs you, and
  For you shows "The card couldn't sign off by itself: … Press Sign off."
- Restart the hive while that slow commit is held. Once it's back, the card is in Plan for a Review & sign off card
  and for an amendment you didn't take over, and ● needs you in Spec in any other case. It never sits at ▶ working
  with nothing running.

## Key decisions

- **A hand-off counts as work** (extends). A new in-memory set, `handingOff`, sits beside `starting` and `moving` in
  `hive.ts`. A card in it isn't idle, even with no turn running. It's the same idea as `starting`, which already keeps
  a card ▶ working while `startDeveloper` brings in main before the developer's turn.
- **One settle rule** (extends). Three places set an idle card to ● needs you and emit `turn.ended`: the end of a
  turn, a turn that couldn't start, and `startDeveloper`'s `finally`. All three now go through one
  `settle(cardId)`, which does nothing while the card is handing off. `runLanding`'s own settle in Ship stays as it
  is, since a queued card is ▶ working with no turn and no hand-off.
- **`handOff` wraps the sign-off the hive starts itself** (new). `handOff(cardId, work)` adds the card to
  `handingOff` in the same tick, before `work` reaches its first `await`. It sets the card ▶ working if it isn't
  already, awaits `work`, and then removes the mark and calls `settle`. So a failed sign-off's error line, written
  inside `autoSignoff`, is in place before the card turns ● needs you.
- **`anyTurnRunning` and the guards are unchanged** (reuses). `handingOff` isn't added to `anyTurnRunning`, for two
  reasons. `signoff`'s own "Wait for the running turn to finish" guard would then refuse the auto sign-off. And every
  409 keeps its wording. A press during a hand-off still meets `oneMoveAtATime`'s "This card is already moving."
- **Only the two unawaited sign-offs change** (reuses). The other moves the hive makes on its own already keep the
  card ▶ working:
  - Some are awaited by the turn-end handler before it settles: an amendment's `review: false` sign-off,
    `finishBuild` into Check, `onAnswersEnded`'s move, and the Send back pick's move.
  - Every move into Build is covered by `startDeveloper`'s `starting`.

  `afterReviewFresh`'s two `void this.autoSignoff(…)` calls are the only gap. The rule from now on: a move that a
  turn-end handler starts is either awaited by it or goes through `handOff`.
- **Restart: a Spec card left ▶ working was cut off mid-hand-off** (extends). `handingOff` lives in memory, so after a
  restart it's empty while the card is still stored as ▶ working. At startup, a Spec card still stored as ▶ working
  with nothing running is handled like this:
  - If its review is fresh or skipped, the pass calls `afterReviewFresh` directly, with no outer `handOff`: its own
    `handOff` already marks and settles the card. That widens the existing interrupted-sign-off pass from "request
    set" to "request set, or an amendment that would sign off on its own".
  - If `afterReviewFresh` starts no sign-off, or the review isn't fresh or skipped, the pass sets the card to ●
    needs you itself.

## Goals

- For you, its count and the board badge show a card as needing you only when it really does.
- Keep one rule for "the card waits for you", so the next move the hive makes on its own doesn't bring the flicker
  back.

## Non-goals

- When Review & sign off signs off, and what counts as asking you.
- How For you sorts, words or lays out its entries.
- Smoothing reloads on the page (debounce, animation). The fix is in the state the backend reports.
- **Moves you press:** Sign off, Retry (including Build's checkpoint Retry) and your answers in Check. The card keeps
  its state until the move's next session starts. It doesn't pop in and out: it was already in For you, and it leaves
  once the move is done.

## Design

### Why it flickers

The trace for a Review & sign off whose findings the spec writer applies without a question:

1. The spec writer's turn ends. The `turn.done` handler in `startTurn` removes it from `turns` and calls
   `onWriterEnded`, which records the reviewed hash and calls `afterReviewFresh`.
2. `afterReviewFresh` calls `void this.autoSignoff(cardId)`. That runs into `signoff`, then `oneMoveAtATime`, which
   claims `moving` and awaits `git.commitFile`, and control returns to the handler.
3. The handler checks `anyTurnRunning`, which is false: the writer's turn is gone, the planner hasn't started, and
   `moving` isn't counted. So it calls `setState(cardId, "needs-you")` and emits `turn.ended`. `card.updated`
   reloads For you, which lists the card in Spec with Sign off. The board shows ●, and `waitingSince` is stamped.
4. The commit finishes. `signoff` moves the lane to Plan, and `startPlanner`, then `startTurn`, sets the card ▶
   working. The entry goes.

A review that finds nothing takes the same path through `onReviewEnded`. An amendment's `review: false` sign-off
doesn't flicker: `onAmendmentEnded` awaits `autoSignoff`, so the handler settles only after the planner is running.

### Handing off

```ts
/** A move the hive makes on its own: the card reads ▶ working until it ends, then waits for you if nothing runs. */
private async handOff(cardId: string, work: () => Promise<void>): Promise<void>

/** Nothing runs on the card and the hive isn't moving it on: it waits for you. */
private settle(cardId: string): void   // gone, anyTurnRunning or handingOff → nothing; else needs-you + turn.ended
```

- **`afterReviewFresh`** wraps both of its sign-offs, the Review & sign off request and the amendment's own:
  `void this.handOff(cardId, () => this.autoSignoff(cardId))`. `autoSignoff` already catches its own failure and
  writes the error line, so `handOff` never sees a rejection from it.
- **The settle sites.** The turn-end handler's `if (!this.anyTurnRunning(cardId))` block, `startTurn`'s failure path
  (still only for turns that aren't background), and `startDeveloper`'s `finally` all call `settle`. A planner that
  fails to start inside the hand-off therefore leaves the settle to `handOff`, which runs after `autoSignoff`'s
  error line.
- **`turn.ended`** is emitted only when the card settles to ● needs you. That's how it already works when a handler
  starts the next turn. A sign-off that starts the planner never emits it, and the page keeps showing work until the
  planner's `turn.started` and the lane change.
- **Deleting and removing** a card are refused while it moves, as today. `settle` checks `gone` anyway.

Nothing changes in the page or the shared types. The board badge reads `CardSummary.state` from `card.updated`, and
For you and its count come from `GET /api/for-you`, which lists only `needs-you` cards (`waitsForYou`).

### Restarts

At startup, after the pass over running sessions, which sets each such card to ● needs you, a Spec card still stored
as ▶ working with nothing running was cut off mid-hand-off. The pass that today signs off an interrupted Review &
sign off changes in two ways:

- **It now calls `afterReviewFresh` directly** for a Spec card with nothing running and a fresh or skipped review,
  when the card has the request set or was left ▶ working. There's no outer `handOff`: `afterReviewFresh` wraps its
  own sign-off in one, which marks the card and settles it once the sign-off ends. A second wrapper around it would
  end at once and settle the card ● needs you while the sign-off is still committing. `afterReviewFresh` returns
  whether it started a sign-off. It starts one if the request, or an open amendment you haven't taken over and that
  hasn't signed off, says so.
- **If it starts none,** the pass sets the card ● needs you itself. So does a Spec card left ▶ working that doesn't
  qualify, such as an amendment cut off between its `review: true` report and the start of the blind review. Such a
  card also gets a Spec error line in the existing style, "The review didn't start: the hive stopped first. Press
  Review.", with the `review` action, as `onAmendmentEnded` writes when the review can't start. Otherwise its newest
  line would still read "It goes to the blind review" while nothing runs. Nothing starts by itself, in line with the
  startup rule that no review starts without anyone asking.

`docs/ARCHITECTURE.md`'s Review gate bullet on startup ("a Spec card with the request set, a fresh review and nothing
running signs off") gains the amendment case.

## Open questions

- **Q:** Should the card page count a hand-off as a running turn (`CardDetail.turnRunning`)? A refetch in the middle
  of the sign-off reads `false`, so Sign off is enabled there and answers "This card is already moving." **Default:**
  leave it. The live page keeps showing the last turn as running, since `turn.ended` is held back. Counting the
  hand-off would also show Stop, which has nothing to stop.
- **Q:** An amendment's sign-off cut off by a restart: should it sign off at startup, or wait for you with Sign off?
  **Default:** sign off at startup. It's the move the hive was already making, just as an interrupted Review & sign
  off signs off.

## Alternatives considered

- **Count `moving` in the turn-end check, and settle in `oneMoveAtATime`'s `finally`.** Rejected. `oneMoveAtATime`
  wraps your own presses too, and a Ship card queued to land is ▶ working with no turn, so a settle there would flip
  it to ● needs you. It would also settle before `autoSignoff`'s catch writes the error line.
- **Await `autoSignoff` in `onReviewEnded` and `onWriterEnded`,** as `onAmendmentEnded` does. This works for the two
  call sites. But the restart's sign-off has no turn-end handler to await it, so it would still need a mark of its
  own: two mechanisms for one rule.
- **Debounce or animate For you on the page.** Ruled out by the brief: the backend would still report a state that
  isn't true.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** One file, `packages/backend/src/hive.ts` (the `handingOff` set, `handOff`, `settle`,
  its three call sites, `afterReviewFresh` and the startup pass), plus tests beside the Review & sign off and
  amendment tests in `spec-plan.test.ts` and `sendback.test.ts`. The edits depend on each other, and the race has to
  be reproduced with a held `commitFile`. There's no chunk a second agent could take without re-reading the rest.
