# Park moves into the card's ☰ menu

Park (`docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md`) is a lane action today. So it sits beside Good, Send,
Send back and the rest on every card from Refine through Try it, in the phone's dock and on Home's entries, though it's
rarely pressed. This change takes Park out of the lane actions and puts it in the card's ☰, above Delete card, as a
**card control** like Delete and Drop. Taking `park` out of the one shared definition (`packages/shared/src/laneActions.ts`)
removes it from every place that draws lane actions in one go. The band then asks Park's question where it asks Delete's.
What Park does, and the server's route and guards, stay as they are.

## Outcome

**What you get:**

- The card's ☰ lists **Park** above Delete card for a card in Refine, Mockup, Spec, Plan, Build, Check or Try it, on
  the card page, History, Sessions and Tokens, and in the phone's Card sheet. Cards in Ideas, Ship and Done don't list it.
- Park is gone from the lane bar, from beside Send and Send back, from the phone's dock and from Home's entries. A card
  that waits for Claude's API offers only Stop among its lane actions.
- Choosing Park asks today's question, naming the branch, under the band where Delete card's question shows. Park then
  parks the card as today, and a card you opened from Home takes you back to Home.
- CONCEPT.md, ARCHITECTURE.md and DESIGN-PRINCIPLES.md call Park a card control, and a changelog entry cites
  `park-a-card`.

**How to verify:**

- Open a card in Build and open ☰. It lists History, Sessions, Tokens, a rule, then Park and Delete card. Choose Park.
  Under the band you see "Park this card? It goes back to Ideas, and its work is kept on hive/<slug>. Start begins
  again from the latest main." with Park and Cancel. Press Park. The card is in Ideas, with "Parked from Build on …".
- Choose Park again on another card, then press Cancel, or Esc. The question closes and the card stays in its lane.
  Do the same from History and from the phone's Card sheet: the question shows under the band there too.
- Open ☰ on a card in Ideas, in Ship and in Done. None of them lists Park.
- Look at a Refine card's Send row, a Try it card's Send back row, a Spec card's lane bar, the phone's dock and Home.
  None of them shows Park. A Plan, Build or Check card with nothing running and no error line shows no lane bar at all.
- Open a card from a Home entry and park it from ☰. You land on Home.

## Key decisions

- **Park leaves the lane actions** (breaking). `"park"` comes out of `LaneActionId`, `LANE_ACTIONS`,
  `LANE_ACTION_LABEL`, `LANE_ACTION_CALLS` and Home's `ENTRY_ACTIONS`. `/api/for-you` entries stop carrying it. Every
  reader of the type and of that payload is in this repo. One removal clears the lane bar, the Send and Send back rows,
  the dock and Home at once, since all of them draw `laneActions()`'s list.
- **Park sits in `CardMenu`, above Delete card** (extends). It goes after the rule, as a button like Delete card's, but
  not `data-danger`, since Park loses nothing. `CardMenu` gets an optional `onPark` and lists Park only when it's given.
  `CardBand` passes it only when `canPark(detail.lane)`. The phone's Card sheet gets the same item in the same place.
- **`canPark(lane)` in shared** (new). It's true for Refine through Try it, in `packages/shared/src/park.ts`, and the
  page reads it to decide whether ☰ lists Park. It mirrors the server's own guard, `laneAfter(lane, "park")` in
  `board/moves.ts`, which stays. A backend unit test checks that the two agree for every lane, so they can't drift apart.
- **The question is today's line, asked by the band** (extends). `confirmLine`'s Park branch moves out of `laneActions`
  as `parkQuestion(branch)` in the same shared file, word for word. A new `ParkCard` asks it in `CardBand`, in the slot
  where `DeleteCard` asks its question, and draws it with `ConfirmRow`, today's Park look. The band holds one question
  at a time: choosing Park closes an idle Delete question, and the other way round. A question whose call is running
  is never replaced: meanwhile ☰ greys both Park and Delete card.
- **`ConfirmRow` takes `{ label, confirm }`, not a lane action** (extends). Its prop narrows to
  `Pick<LaneActionState, "label" | "confirm">`, so its four callers pass their actions unchanged and `ParkCard` passes
  `{ label: "Park", confirm: parkQuestion(branch) }`. It also gains an optional `busyLabel`, which Park sets to "Parking…".
  Park can take up to 30 s (`parkWaitMs`), and Delete's row says "Deleting…" for the same reason.
- **Back to Home after Park, as today** (reuses). A card opened from Home goes back to Home after its lane actions
  except Stop, and Park did as one of them. The frame's `fromForYou` and Card.tsx's reload-then-navigate step become one
  hook, `useBackToHome`. Card.tsx's `laneActionDone` and the band's Park both call it, on all four of the card's pages.
- **A waiting card offers only Stop** (extends). `laneActions()`'s `waiting` filter keeps only `stop`. A Try it card
  that waits offers no lane action, so the lane bar isn't drawn. Spec's early set, before the spec is written, becomes
  Stop and Retry. `LaneActionInput.branch` goes, since only Park's line read it.

## Goals

- Take Park off the places you press many times a day, without making it any harder to find when you need it.
- Keep Park's question and what it does exactly as they are.

## Non-goals

- Changing what Park does: stopping, the checkpoint, the kept branch, back to Ideas.
- The park route, `Hive.park` and the server's guards.
- Moving other rarely used actions into the ☰.
- Park on the board's tiles or on the Ideas page.

## Design

### Shared

`packages/shared/src/laneActions.ts` loses every trace of Park: the id, the seven `LANE_ACTIONS` entries, the label,
the `rule()` case, `confirmLine`'s first branch and the `branch` input. The comments that say "Stop and Park" now say
Stop. A new `packages/shared/src/park.ts` exports:

```ts
export const PARK_LANES: readonly Lane[] = ["refine", "mockup", "spec", "plan", "build", "check", "tryit"];
export function canPark(lane: Lane): boolean;
export function parkQuestion(branch: string | null): string; // today's line, "its branch" when null
```

### The band

`CardBand` swaps its `confirming: boolean` for `asking: "delete" | "park" | null`, and renders `ParkCard` beside
`DeleteCard` on a wide window and inside `PhoneBand`'s children on the phone. `ParkCard`
(`components/ParkCard.tsx`, with a module that gives the row the band's full width, as `DeleteCard`'s `.panel` does)
works like this:

- **Shows** while `asking === "park"`, and either `canPark(detail.lane)` or its own Park call is running. If the card
  leaves Refine through Try it while the question is idle, for example after Accept in another tab, the question
  closes, as `useStillAsking` drops a stale lane-action row. A question whose call is running stays up with "Parking…"
  whatever the lane, because Park's own move to Ideas usually arrives before its answer. It closes once the call
  settles, as below.
- **Park** calls `api.park(detail.id)`. Meanwhile both buttons are greyed, the button reads "Parking…", and Esc does
  nothing (ConfirmRow's `busy`).
- **On success** the question closes, the frame's `reload()` runs, and `onParked()` goes back to Home when the card was
  opened from there. Otherwise you stay on the page you were on. The lane view then shows the idea with its "Parked from …"
  line, and History, Sessions and Tokens keep their place, with the band now in Ideas.
- **On a refusal** the question stays open, with the server's message under it in `DeleteCard`'s error style: "This
  card is already moving.", "Build is bringing in main. Park once the developer runs." or "Park didn't finish: …".
- **Cancel and Esc** close it. `ConfirmRow` already carries `data-takes-escape`, so Esc doesn't also stop a chat reply.
- **One call at a time.** `ParkCard` and `DeleteCard` both tell the band when their call starts and when it settles.
  `DeleteCard`'s `deleting` state is reported through a new `onBusy`. While either call runs, the band passes
  `CardMenu` a `busy` flag that greys Park and Delete card, so the running question stays up with its "Parking…" or
  "Deleting…". Its refusal shows under it, and its success acts as above. Once the call settles, choosing the other
  item swaps the idle question for its own.

### Back to Home

`useBackToHome(cardId, fromForYou)` lives in `components/fromForYou.ts`, beside `cameFromForYou`. It returns a function
that reloads Home's list, then navigates to `/`, but only while the frame still shows that card. That's today's
`shownRef` guard, so an answer that arrives after you moved on doesn't pull you away. `Card()` builds `laneActionDone`
on it, still skipping Stop. `CardFrame` passes the band `onParked` from it.

### Home and the backend

`board/forYou.ts` drops `"park"` from `ENTRY_ACTIONS` and stops passing `branch` into `laneActions`. Nothing else in the
backend changes. A Home entry of a card waiting for Claude's API now carries no actions, where it carried only Park.

### The docs

- **CONCEPT.md:** Park leaves the Lane Actions table. The waiting bullet reads: "A card that waits for Claude's API
  offers only Stop, in a lane that has it. In Try it, where Stop isn't a lane action, it offers none, and that includes
  a card whose Send back is waiting for its pick to run." The card-controls
  bullet becomes: "Park, Delete and Drop are card controls, not lane actions. Park, in the card's ☰ from Refine through
  Try it, sends the card back to Ideas. Delete and Drop end the card from any lane." The ☰ bullet in The Page lists Park
  above Delete card. "after any of its lane actions but Stop" gains "and after Park".
- **ARCHITECTURE.md:** Lane Actions says only Stop is on offer while waiting, and adds that the Card page goes back to
  Home after Park from the band too. The card frame's band list gains Park.
- **DESIGN-PRINCIPLES.md:** "In Spec it shows only Stop and Retry until the spec is written". The "Not lane actions"
  bullet gains "Park and Delete card, in the card's ☰".
- **Changelog:** `docs/changelog/2026-12-03-park-in-the-card-menu.md`, citing `park-a-card` as the decision it revisits.

## Open questions

- **Q:** Should Park's item in the wide ☰ list carry a note under its name, as History, Sessions and Tokens do?
  **Default:** yes, "Back to Ideas, its work kept on its branch". Park is the item you've forgotten by the time you
  need it. The phone's sheet stays plain, like its other items.
- **Q:** Should Park in ☰ be greyed while the card runs a turn or waits for Claude's API? **Default:** no. Park works
  whatever the card is doing, as today, and the server's own refusals show under the question.

## Alternatives considered

- **Keep `park` a lane action and filter it out of each place.** Every place (bar, Send row, dock, Home) would carry its
  own exception to the one definition that's meant to decide what's offered. Rejected.
- **Ask Park's question in Delete's red panel.** Red reads as loss, and Park keeps everything on the branch. Rejected
  for today's neutral confirm row.
- **Keep Park on Home's entries.** You chose in Refine to drop it there as well.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead lands the shared change first (`laneActions.ts`, `park.ts`). Then it
  builds `ParkCard`, `CardMenu`, `CardBand`, `ConfirmRow`, `useBackToHome` and `CardFrame` with their tests, then the
  three docs and the changelog.
- **In parallel, once the shared change is in:** one subagent sweeps the tests that expect Park among the lane actions.
  These are `shared/src/laneActions.test.ts`, backend `forYou.test.ts` and `tryit.test.ts`, and frontend
  `components/laneActions.test.ts`, `ForYouEntry.test.tsx`, `LaneBar.test.tsx` and `pages/Card.test.tsx`, about a
  hundred assertions. The Park behaviour they covered is rewritten against ☰ by the lead.
- **Opus 5.5 lead, Sonnet 5.5 for the sweep.** The sweep is mostly mechanical. Some Card.test cases press Park in the
  lane bar, though, and need judgment about whether to delete them or leave them to the lead's ☰ tests.

## Amendments

- 2026-12-03: The band's Park question stays up while its own call runs, whatever the lane, and only an idle question closes when the card leaves Refine through Try it. Park's own move to Ideas reaches the page before its answer, so closing on the lane change would have cut off the running question.
