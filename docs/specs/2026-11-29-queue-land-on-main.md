# Queue Land on main

Today only one card per project lands at a time. While one lands, Land on main is greyed on every other card of that
project ("Another card of this project is landing."), so landing several cards means coming back after each one.
With this change, pressing Land on main while another card of the project lands puts the card in the project's queue.
Queued cards land one after another, in the order you pressed. Each one gets today's landing unchanged: squash, tests
and push, on the true latest main. The queue is stored on the card, so it survives a restart. The hive's existing
one-landing-per-project lock stays: the queue only decides which card takes it next.

## Outcome

**What you get:**

- **Land on main and Discard them and land work while another card of the project lands:** the card joins the
  project's queue and lands when its turn comes, in the order you pressed.
- **A queued card shows ▶ working** with "Queued · 1st", "Queued · 2nd" and so on, on its tile and its page, and
  isn't in For you, since it needs nothing from you.
- **Leave the queue** on the card's page takes it out before its landing starts. Back to Try it and Delete take it
  out too.
- **The queue survives a hive restart.**

**How to verify:**

- **Three in a row:** in a project with an `origin`, get three cards into Ship and press Land on main on each, one
  after another. The first lands. The second shows ▶ working · "Queued · 1st" and the third "Queued · 2nd", and
  neither is in For you. `origin/main` gains three commits in the order you pressed, each on top of the last, with no
  merge commits.
- **Leave the queue:** while the first card lands, press Leave the queue on the third. It goes back to ● needs you, is
  in For you with Land on main, and the second card still lands after the first.
- **A conflict:** queue a card that edits the same line as the landing card. Once the landing card is on main, the
  queued card goes to Build with the conflict, and the card queued behind it lands.
- **A restart:** restart the hive while one card lands and two are queued. After the restart, neither queued card
  has gone back to ● needs you. The first starts landing once the cut-off landing has been finished or undone, and
  while it lands, the second shows ▶ working · "Queued · 1st". Both then land in the order you pressed.

## Key decisions

- **The queue is a ticket on the card row** (extends the `cards` table's added columns). There's a new
  `cards.queue_ticket` integer. Pressing gives one more than the highest ticket any card holds, so press order is
  exact. A card's place is 1 plus the number of the project's queued cards with a lower ticket. Nothing else is
  stored, so places can never go stale.
- **The lock stays, and the queue feeds it** (extends `landingProjects` in `hive.ts`). The in-memory map still says
  which card lands on each project now. `land()` splits in two:
  - **the press:** the checks, then the discard, then it lands at once or joins the queue;
  - **`startLanding`:** it claims the lock, runs the checks again, then runs today's `landFlow`.

  However a landing ends, its `finally` releases the lock and calls `landNext(projectId)`.
- **The same checks run twice** (extends `land()`'s refusals). These are uncommitted work in the card's worktree,
  unpushed commits on your main, and, without a remote, a checkout that has main checked out with uncommitted changes.
  - **At the press,** a failed check is a 409 refusal, as today.
  - **At the card's turn,** a failed check is an error line in Ship with Retry. The card leaves the queue, and the
    next card starts.
- **Discard them and land discards when you press** (diverges: today the discard is `landFlow`'s first step). That way
  only the files the Ship page listed are thrown away, and a queued card waits in a clean worktree. If new
  uncommitted work turns up before the card's turn, the turn's check stops the card.
- **Queued is ▶ working, not a new card state** (reuses `CardState`).
  - A new `CardSummary.queuePlace: number | null` carries the place.
  - For you's `waitsForYou` and the board's "waiting for you" count need no change.
  - One reading on the page does change: "working in Ship means landing". It becomes "working in Ship with no place".
- **Leave the queue is a new Ship lane action** (new). `leave-queue` joins `LANE_ACTIONS.ship`, and a new route
  `POST /api/cards/:id/leave-queue` serves it. It's on the card page only, since a queued card isn't in For you.
- **Joining the queue adds a note to Ship's chat** (reuses Ship's notes): "Queued to land on main: 2nd in line." The
  note becomes the last line, so the error line of the Retry that queued the card no longer offers Retry or Back to
  Build while it waits. The server's guards already read the last line.
- **At startup, the cut-off landing is handled first, under the lock** (extends `recoverLanding`). The queue starts
  once that landing is finished or undone. A card whose turn had started but stored no landing yet gets "Landing was
  cut off. Nothing reached main." with Retry. Without that line, it would silently drop out of the queue.

## Goals

- **Approve several cards of one project and walk away:** each lands in turn, with no further press.
- **Every landing stays exactly today's landing:** the queue changes when a landing starts, not what it does.

## Non-goals

- **Accept and land,** approving the landing from Try it.
- **A Land all button** for a project's Ship cell.
- **Pausing the queue when a card stops.**
- **One queue across projects.** Projects already land side by side.
- **Reordering the queue.**
- **A badge of its own for queued cards.**
- **Park and Drop.** Neither is built yet (Ship's row in `CONCEPT.md`'s Lane Actions has no Park). When they're
  built, leaving Ship clears the ticket the way Back to Try it does.

## Design

### The queue

- **`Card.queueTicket: number | null`,** stored in the new `queue_ticket` column. A card holds a ticket only in Ship,
  only while waiting, and never while it lands.
- **The place is worked out, never stored.** The hive builds every summary for the page with it: the board, the
  `card.updated` event, the card detail and For you. `cardSummary(row)` gains the place as an argument, and the board
  counts places for all its cards in one pass.
- **Renumbering:** whenever a ticket is given out or taken back, the hive sends `card.updated` for every queued card
  of that project, so the tiles stay right.

### Pressing Land on main

`land(cardId, { discard })`, in order:

1. **Refuse,** as today, if the card isn't in Ship, is moving, or has a turn running. Also refuse if it's already
   queued ("The card is already queued to land."), landing, or in the middle of a press. Then, in the same
   synchronous step, mark the card as pressing.
   - **The pressing mark** is a per-card set in memory, like `moving`. It stays on across the awaits below and comes
     off in a `finally` after step 4.
   - **While it's on,** a second Land on main on the card, Delete, Back to Try it and Back to Build are all refused
     with "Land on main is still checking this card. Try again in a moment." Removing the card's project is refused
     too, with "Land on main is still checking a card of this project. Try again in a moment."
   - **It does what claiming the lock before the checks does today** (`hive.ts`, "so a second press can't pass them
     while they run"), but for one card. The project's lock is left free, so another card's landing can end and
     start the next card meanwhile.
2. **Run the checks** above. Any failure is a 409 with today's words.
3. **With `discard`,** run `discardChanges` and add today's note, "Discarded the uncommitted work in the card's
   worktree."
4. **Then decide, synchronously, after the awaits above.**
   - **Land at once** if the project's lock is free and none of its cards is queued: claim the lock, as today.
   - **Otherwise queue it:** give it the next ticket, set it to working, add the "Queued to land on main: Nth in
     line." note, and renumber. If the lock is free, the queue has stalled, so call `landNext` to start it again.

   The decision comes after the awaits, so two presses on different cards that race, or a landing ending during the
   checks, can't break press order. The pressing mark keeps a card from being deleted, sent back or pressed again
   before the decision.

Retry in Ship already calls `land(cardId, {})`, so a Retry while another card lands joins the back of the queue. A
card that went back to Build comes back to Ship without a ticket, and waits for a new press, as today.

### A card's turn

`landNext(projectId)` runs from every landing's `finally`, from a failed turn check, and at startup:

- It takes the project's queued card with the lowest ticket. A card that's being deleted is skipped, and its ticket
  cleared.
- It clears that card's ticket and claims the lock. It adds the note "Its turn came: landing now." and renumbers.
- It runs the checks again. If one fails, the card gets an error line in Ship with `["retry"]` and goes to ● needs
  you. The lock is released, and `landNext` runs again. The error lines:
  - "Landing didn't start: the card's worktree has uncommitted work that wouldn't land. Discard it, or send the card
    back." Discard them and land still shows, from the Ship plan.
  - "Landing didn't start: your local main has 2 commits that aren't on origin. Push them first, then press Retry."
  - "Landing didn't start: your checkout has main checked out with uncommitted changes, and without a remote main can
    only move through it. Commit or stash them, then press Retry."
- If they pass, today's `landFlow` runs unchanged. A conflict sends the card to Build, and a failed test or a refused
  push stops it with its line. Either way the card is out of the queue, and its `finally` starts the next card.
- **Everything after the lock is claimed runs under one try/finally,** the checks and `landFlow` alike.
  - **A throw before `landFlow` takes over,** such as a git error in `worktreeStatus`, `hasOrigin`, `unpushedCount` or
    `mainCheckout`, becomes "Landing didn't start: <reason>" with Retry on that card, and the card goes to ● needs
    you.
  - **The `finally` always** releases the lock and calls `landNext` again. So no throw can leave the project's queued
    cards stuck at ▶ working with nothing landing.

**What follows from "no pausing":** a check that fails for the whole project, such as unpushed commits on your main,
stops every queued card in turn. Each card gets its own error line and comes back to For you. You press Retry on each
once it's fixed.

### Leaving the queue

- **Leave the queue,** `leaveQueue(cardId)`:
  - It clears the ticket, sets ● needs you, adds the note "Left the queue." and renumbers the rest.
  - If the card isn't queued, it's refused: "The card isn't queued." If the card's turn has already started, it's
    refused: "The card is landing."
- **Back to Try it** is still refused while the card lands, and now also during a press. It's allowed while the card
  is queued. The move clears the ticket in the same synchronous step as the lane change.
- **Delete** of a queued card is allowed, and Delete during a press is refused. A Delete clears the ticket first,
  before any await, and renumbers the rest. `landNext` skips a card being deleted anyway.

### Restart

- **Queued cards keep ▶ working.** Startup's "a Ship card left working has nothing running" now resets only Ship cards
  with no ticket.
- **For each project,** startup claims the lock and runs `recoverLanding` for a card that has a stored landing. Then
  it releases the lock and runs `landNext`. A project with no stored landing goes straight to `landNext`.
- **A Ship card left working with no ticket and no stored landing** was cut off between its turn starting and its
  squash being stored. It gets "Landing was cut off. Nothing reached main." with Retry. That's the same line as an
  undone landing.

### The page

- **Tile:** a queued card shows "Queued · 2nd" beside its ▶ working badge. On a Compact tile, the label goes in the
  badge's tooltip and accessible name ("working · Queued · 2nd").
- **Card page, top band:** the same label beside the badge.
- **Ship panel, while queued:**
  - "Queued · 2nd: it lands once the cards ahead of it have landed."
  - **Leave the queue** and **Back to Try it** are enabled. Land on main and Discard them and land are greyed with
    "Queued to land on main."
- **Ship plan** (the Ship panel, and For you's confirm row): `ShipPlan.busy` becomes `wouldQueue: number | null`. It's
  the place Land on main would give the card now, and null when the card would land at once. The warning "Another card
  of this project is landing." becomes "Another card of this project is landing: this card will join the queue, 2nd in
  line." It's no longer a reason to grey Land on main.
- **Lane action rules,** in `packages/shared/src/laneActions.ts`:
  - `LaneActionInput.queuePlace` is new (a missing value reads as none).
  - `landReason` drops the `busy` reason and adds "Queued to land on main." after "Landing…".
  - `leave-queue` is offered only while `queuePlace` isn't null.
  - The frontend's `laneActionsFor` and `ShipPanel` take `landing` from `detail.landing`, or from working in Ship with
    no `queuePlace`.

### Data and API

- **Shared:**
  - `CardSummary.queuePlace`, `ShipPlan.wouldQueue` and `LaneActionInput.queuePlace`;
  - `"leave-queue"` in `LaneActionId`, labelled "Leave the queue";
  - an `ordinal(n)` helper (1st, 2nd, 3rd, 11th, 22nd), used by the backend's notes and the page's label, with a
    test.
- **Database:** `cards.queue_ticket INTEGER`, added through `ADDED_COLUMNS`.
- **API:** `POST /api/cards/:id/leave-queue`. `POST /api/cards/:id/land` is unchanged: it answers once the card is
  landing or queued.

### Docs that change

- **`CONCEPT.md`:**
  - **Lane Actions:** Ship's row gains Leave the queue, after Discard them and land, with a bullet: "Leave the queue
    shows while the card waits its turn to land."
  - **Ship,** the "One card ships at a time per project" bullet: Land on main on another card meanwhile queues it.
    Queued cards land in the order you pressed, each shows ▶ working with its place, and Leave the queue takes one
    out before its turn.
- **`ARCHITECTURE.md`:**
  - **Card Moves:** new Ship rows: Land on main while another card lands (stays in Ship, queued); the landing before
    it ends (its landing starts, after the checks); a check fails at its turn (stays in Ship, with Retry); Leave the
    queue (stays in Ship, needs you).
  - **Data model:** `queueTicket`.
  - **API:** `leave-queue`.
  - **Restarts:** the queue survives, and recovery comes first.
  - **Git:** the Ship row's "one project at a time" now names the queue.
- **`docs/changelog/2026-11-29-land-on-main-queue.md`.**

## Open questions

- **Q:** Does a card's place count the card that's landing now? With 1st, "Queued · 1st" lands next. With 2nd, the
  landing card counts as 1st. **Default:** the landing card isn't counted, so "Queued · 1st" lands next.
- **Q:** Is "Leave the queue" the right label for the new action? **Default:** yes. It's short, and it uses the same
  word as "Queued".
- **Q:** Should a project-wide check failure at a turn (unpushed commits, a dirty checkout) stop only the card whose
  turn it is, and leave the rest queued? **Default:** no. Each card stops at its own turn, as the brief says ("a check
  fails at its turn"), and pausing is out of scope.

## Alternatives considered

- **A queue held in memory:** less to store, but the brief asks for the queue to survive a restart.
- **A `land_queue` table of its own:** another table to join and to clean up on Delete, all for one number per card.
- **A `queued` card state:** every reader of `state` would need it: For you, the badges, the board's count and
  startup. The brief asks for ▶ working anyway.
- **Discarding at the card's turn:** that could throw away files you never saw listed, and changed after you pressed.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: an Opus 5.5 lead plus one Sonnet 5.5 chunk, in sequence.**
- **The lead** settles the shared types, `ordinal` and the lane-action rule first. Then it builds the backend in
  `hive.ts`, `db/index.ts` and `routes/api.ts`: the press split, `landNext`, `leaveQueue`, the startup order, a test
  per new Card Moves row, and the docs and changelog.
- **The subagent** builds the page against the settled types: `CardTile`, the Card page's top band, `ShipPanel`,
  `ShipPlanView`, `laneActions.ts` and the api client, with their tests. The work is UI over a finished contract, with
  no design calls in it.

## Amendments

- 2026-11-29: Outcome's restart check now uses two queued cards: the second shows "Queued · 1st" while the first lands. With one queued card, recovery finishes about 200 ms after startup and the card is already landing before the page reconnects, so the label can't be seen.
- 2026-11-29: The pressing mark also refuses Back to Build in Ship and removing the card's project. The project's lock is free during a press, so either could otherwise move or delete the card mid-press.
