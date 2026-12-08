# Accept & land on main in Try it

Once you've tried a card and you're happy with it, landing it is almost always the next step. Today that's two
presses: Accept in Try it, then Land on main on a new Ship entry that turns up at the bottom of Home. This adds
**Accept & land on main**, Try it's new main button: one press accepts the card and starts Land on main's landing
right away, with no stop in Ship. It's the same request as Accept with a `land` flag, the way Review & sign off is
Review with `signoff`. The server runs Land on main's checks before the card leaves Try it, so a refusal moves
nothing. After that the card goes through Ship's own landing, unchanged.

## Outcome

**What you get:**

- Try it offers **Accept & land on main** as its main button, with plain **Accept** beside it, in the lane bar,
  next to Send back, on Home's Try it entry and in the phone's dock.
- One press moves the card into Ship and lands it the way Land on main does: squash, tests, push, clean-up, then
  Done. If another card of the project is landing, it waits in the project's queue instead.
- On Home the press asks first, in the same confirm row as Land on main, showing what landing will do. The card page
  goes ahead at once. While the feedback box has words in it, Accept & land on main is greyed, so a mis-click can't
  land the card and lose them.
- If landing is refused at the press, nothing moves: the card stays in Try it with the reason, and its app keeps
  running.

**How to verify:**

- Open a card in Try it, leave the feedback box empty and press Accept & land on main. The card goes to Done, its
  commit is on main, and it never shows up on Home as a Ship entry.
- On Home, press Accept & land on main on a Try it entry. A confirm row shows what landing will do. Cancel leaves the
  card in Try it, and the row's Accept & land on main lands it.
- Make a commit on your local main that isn't on origin, then press Accept & land on main on a Try it card. The
  reason shows under the buttons, the card is still in Try it, and its app link still opens the app.
- Press it while another card of the same project is landing. The card shows ▶ working, "Queued · 1st", in Ship, and
  lands after the other one. The place counts only the cards queued ahead of it, as Land on main's does, so it's 2nd
  when one card is landing and another is already queued.
- Plain Accept still moves the card to Ship, where it waits for Land on main.

## Key decisions

- **One route with a flag** (extends). `POST /api/cards/:id/accept { land: true }` runs `Hive.accept(cardId, body)`,
  the way `review { signoff: true }` gives Review & sign off. A new lane action, `accept-land`, labelled "Accept &
  land on main", goes into `LANE_ACTIONS.tryit` right after `send-back`. Without the flag, Accept works as it does
  today.
- **Land on main's checks run before the move** (extends). Inside the move's `oneMoveAtATime`, before the app stops,
  the server runs `landingCheck`, the press's three git checks. If one fails, the server answers 409 and nothing has
  changed. Doing the checks inside the move keeps Send back, Park, Delete and Prepare test data again out while git
  runs, so Land on main's separate `pressing` mark isn't needed.
- **The landing goes through Ship, unchanged** (reuses). The card enters Ship, and Land on main's own
  start-or-queue step claims the project's lock and runs `runLanding`, or gives the card a queue ticket. That step is
  moved out of `Hive.land()` into a private method, and `land()` and `accept` both call it. Every failure, conflict,
  queue place and limit wait is therefore Ship's, as it is today.
- **After a conflict, you press Land on main** (reuses). `shipToBuild` and `shipAfterCheck` bring the card back to
  Ship after Build and Check, where it waits for you as it does today. The code changed after you tried it, so
  the second landing is your call.
- **Greyed for Accept's reasons, and while you've typed feedback** (extends). `accept-land` shares Accept's rule in
  `laneActions`: the seeder preparing data, the spec keeper working, and your stored Send back words. It adds one
  reason of its own: while the feedback box has text (`hasFeedback`), it's greyed with "Send your feedback, or clear
  it first.". With an empty box it lands at once. One click pushes to main and removes the worktree, with no way
  back, so a mis-click must not also drop the words you meant to send. Plain Accept is unchanged. The card page
  doesn't read the ship plan in Try it, so a git refusal shows only when you press.
- **One main button, chosen by the feedback box** (extends). With an empty box, Accept & land on main is the main
  button. Once you type in the box, Send back is, and Accept & land on main is greyed. `primary` already depends on
  the card for Park on a plan's wait. Here it depends on `hasFeedback`, so each place still has exactly one main
  button and `greyedReason` reads the right one. Home has no box, so there it's always Accept & land on main.
- **Home asks in Land on main's confirm row** (extends). `LandConfirm` gets an accept mode: a different heading,
  one Accept & land on main button and Cancel. `GET /api/cards/:id/ship` now answers for a card in Try it as well as
  Ship, so the row can show what landing will do.

## Goals

- Land a card you're happy with in one press, from Home, the card page or the phone.
- Make no exception in the landing itself: the queue, checks, failures and Done are Land on main's.

## Non-goals

- Where Ship entries sit on Home. After plain Accept, or a landing that stops, the Ship entry still goes to the bottom.
- Changing Land on main, the landing queue or the landing's steps.
- Cards that skip Try it, which go from Check straight to Ship.
- A project rule that lands every accepted card without a press.

## Design

### The lane action (`packages/shared/src/laneActions.ts`)

- `LaneActionId` gains `"accept-land"`, and `LANE_ACTION_LABEL` gives it "Accept & land on main".
- `LANE_ACTIONS.tryit` becomes `["send-back", "accept-land", "accept", "retry", "back-to-build", "back-to-spec",
  "stop"]`.
- `rule()` handles `"accept-land"` with Accept's reasons first, then "Send your feedback, or clear it first." while
  `input.hasFeedback` is true. Home passes no feedback, so the extra reason never greys it there.
- `send-back` and `accept-land` come out of `PRIMARY`. In `laneActions()`, `send-back` is primary when
  `input.hasFeedback` is true, and `accept-land` is primary when it's false, like Park's primary on a plan's wait.
  Plain Accept is never primary.
- `accept-land` isn't an `ErrorAction`, and it doesn't ask first on the card page: `confirmLine` asks only in talk
  lanes.
- **The feedback box's button stays Send back,** whichever button is the main one. `TryItFeedback`'s `onSend` and
  `canSend` read Send back only. So Enter and Cmd+Enter in an empty box do nothing, as for any greyed box button, and
  never press Accept & land on main. A frontend test pins this.

### The server (`packages/backend/src/hive.ts`)

`accept(cardId, body: AcceptBody = {})`, where `AcceptBody = { land?: boolean }` in `shared`. A `land` that isn't a
boolean gets 400. Accept's refusals run first, unchanged: not in Try it, seeding, a running turn, a wait for Claude's
API, stored Send back words, a keeper question. Then, with `land`:

1. **In `oneMoveAtATime`**, run `landingCheck(worktree, root, { allowUncommitted: false })`. If it fails, throw 409
   with its reason. The app, the ports and the lane haven't been touched yet.
2. **Move as Accept does:** `apps.clear`, `stopCardServers`, then lane `ship` and the `accept` event.
3. **Write Ship's first note,** "Accepted in Try it with Accept & land on main.", so Ship's chat says why the card is
   landing without a press there.
4. **Start or queue,** synchronously after the last await, as `land()` does today. If nothing of the project is
   landing or queued, claim the lock, set the card working and `void runLanding()`. Otherwise give it a ticket, write
   the note "Queued to land on main: 1st in line." (the place counts queued cards only, not the one landing), and
   renumber the queue. This step is the new private
   `startOrQueueLanding(cardId)`, moved out of `land()` without changes.

Like Land on main, the route answers once the card is landing or queued, and returns its `CardSummary`.
`runLanding` runs the checks again when the card's turn comes, as it does for a queued card today. The card is
▶ working in Ship, so it isn't on Home until the landing ends. If the landing stops (tests failing, a refused push, a
check failing at its turn, the committer's limit), the card waits in Ship with the reason and Retry, as a failed Land
on main does today.

**Refusal words.** `pressRefusal` takes the button's name, so the words tell you what to press again: "…then press
Accept & land on main again." Uncommitted work in Try it can't be discarded there, so its words are "The card's
worktree has uncommitted work that wouldn't land. Press Accept, then Discard them and land in Ship, or send the card
back."

**What landing will do.** `shipPlan()` now accepts a card in Try it as well as Ship. Nothing else in it changes:
`wouldQueue`, `uncommitted`, `unpushed` and `checkoutBlocks` read the same for a Try it card.

### The page

- `api.accept(id, body?)` sends the body. `LANE_ACTION_CALLS["accept-land"]` is
  `(id) => api.accept(id, { land: true })`. That's the call the lane bar, the Send back row and the phone's dock all
  use through `useLaneActionPress`, so the card page goes ahead at once, and a refusal shows in the place's own error
  line. After it succeeds, `laneActionDone("accept-land")` takes a card opened from Home back to Home, as any lane
  action does.
- **Home** (`board/forYou.ts`): `ENTRY_ACTIONS` gains `accept-land`. In `ForYouEntry`, pressing it opens
  `LandConfirm` the way Land on main does, instead of calling at once.
- **`LandConfirm`** takes `mode: "land" | "accept-land"`. In `accept-land` it shows "Accept *<title>* and land it on
  main?", reads the same plan through `GET /api/cards/:id/ship`, and offers one button, Accept & land on main, then
  Cancel. The button is greyed for Land on main's plan reasons (`landActions(plan)`'s `land` entry), and Discard them
  and land isn't offered. For uncommitted work, the greyed button gives the server refusal's own words instead: "The
  card's worktree has uncommitted work that wouldn't land. Press Accept, then Discard them and land in Ship, or send
  the card back." The row and the 409 then say the same thing. Its press calls `api.accept(id, { land: true })`.

### Docs

The implementation updates these docs, and adds its changelog entry:

- **`CONCEPT.md`:** the Lane Actions table's Try it row; the bullet that Home asks before Land on main, and now
  before Accept & land on main too; Stop's bullet, which lists what's greyed while the seeder runs; a line in Try it
  after "You accept, or give feedback"; and Ship's step 1, where the approval can be Accept & land on main.
- **`docs/architecture/card-moves.md`:** new Try it rows for Accept & land on main (lands, queues, refused at the
  press). The seeder-refusal row gains the new button.
- **`docs/architecture/api.md`:** `accept { land? }`, and `GET …/ship` in Try it.

## Open questions

- **Q:** What should Accept & land on main do when the card's worktree has uncommitted work? The brief names only the
  unpushed-main and dirty-checkout refusals. **Default:** refuse it in Try it like the other two, so a press either
  lands or moves nothing. The words point to Accept, then Discard them and land in Ship.
- **Q:** Should Send back become the main button while the feedback box has words in it, or should Accept & land on
  main always be the main button? **Default:** swap with the box, as designed above. With words in the box Accept &
  land on main is greyed, so the filled button is the one you can press.

## Alternatives considered

- **Keep Ship's entry in its place on Home** (the original idea). In Refine you chose the button instead, and the
  entry's place is out of scope.
- **The page calls Accept, then Land on main.** Rejected: if the second call were refused, the card would already
  be in Ship with its app stopped, which breaks "nothing moves". It would also split Land on main's
  decide-after-the-last-await ordering across two requests.
- **Stop in Ship when landing is refused.** Rejected, because you chose "stay in Try it" in Refine. A refusal shows
  before anything moves, and your app keeps running.
- **Typed feedback: land anyway, ask first only while there's text, or ask every time on the card page.** You chose
  to grey the button while the box has text: the card page still never asks, and your words can't be lost by a
  mis-click.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds the core: the `accept-land` lane action and its primary
  rule in `shared/src/laneActions.ts`, `Hive.accept`'s `land` path, `startOrQueueLanding` moved out of `land()`,
  `pressRefusal`'s words, `shipPlan` in Try it and the route, with their tests. Once `accept { land }` and the Try it
  ship plan are settled, one subagent builds the page side: `api.accept`'s body, `LANE_ACTION_CALLS`, Home's
  `ENTRY_ACTIONS`, `ForYouEntry` and `LandConfirm`'s accept mode, and their tests. The lead does the docs and the
  integration pass.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The ordering inside the move is where a mistake would land a card
  that should have been refused. The page work follows a settled API and an existing confirm row.

## Amendments

- 2026-12-08: The queue example now reads "Queued · 1st" and "1st in line" for a card pressed while one other card lands, with 2nd when another is already queued. Land on main's numbering, which this card keeps, counts only the queued cards ahead, not the landing one.
