# Commit them and land for any uncommitted files

A card whose worktree has uncommitted files can't land, and today the only way on outside Ship's own setup is
**Discard them and land**. That's wrong when the files belong in git: Godot writes a `.gd.uid` file for every new
script, and on digging-deep's pump card discarding them only made Godot write them again with new UIDs, which then
turned up untracked in the checkout after landing. This spec offers **Commit them and land** beside Discard them and
land whenever the worktree has uncommitted files: in Ship, in Home's confirm rows for Land on main and Accept & land on
main, and on Try it's card page, where Accept & land on main now asks first when there are files. The files are always
listed before either button is pressed, and Ship's tests on the squash are the safeguard, not Check.

## Outcome

**What you get:**

- Whenever a Try it or Ship card's worktree has uncommitted files, Commit them and land shows beside Discard them and
  land: in Ship's lane bar, in Home's confirm row for Land on main and for Accept & land on main, and on Try it's card
  page.
- On Try it's card page, Accept & land on main asks first when the worktree has uncommitted files, listing them, with
  Commit them and land, Discard them and land and Cancel, and saying the files can include what the app and its test
  data wrote while you tried it. The files are read at the press, so ones the app wrote after the page opened are
  listed too. With no files it goes ahead at once, as today.
- Commit them and land commits every listed file, new or edited, on the card's branch, then lands as usual: one squash
  commit on main.
- Refusals that today point only to Discard them and land name both choices.

**How to verify:**

- Open a Try it card's page, then, with the page left open, create a new untracked file in its worktree and edit a
  tracked one. Press Accept &
  land on main: a question lists both files, with Commit them and land and Discard them and land. Press Commit them and
  land: the card lands, and the landed commit on main contains both files; the checkout shows neither as untracked.
- Do the same from Home's Accept & land on main row: the row lists the files and offers both choices; Commit them and
  land lands them.
- Accept a card into Ship with an uncommitted file: Ship's lane bar shows Commit them and land and Discard them and land,
  and the Ship panel lists the file. Discard them and land still lands without it, as before.
- On a Try it card with a clean worktree, Accept & land on main lands at once with no question.
- When Ship's re-run setup leaves files, its line still offers Commit them and land as the main button, and pressing it
  lands as before.

## Key decisions

- **Commit them and land is offered on uncommitted files, not only on Ship's setup line** (extends). The
  `commit-and-land` rule in `packages/shared/src/laneActions.ts` becomes offered when `shipOffers` says so *or*
  `shipPlan.uncommitted` is non-empty, the same test `discard-and-land` already uses. It stays the main button only when
  Ship's line offers it (`shipWayOn`), so the setup flow looks as it does now; otherwise neither choice is primary.
- **The server stops requiring the line's offer for `commit`** (extends). `Hive.land()` drops
  `requireOffered(cardId, "ship", "commit-and-land")`; with nothing uncommitted, `commitAll` commits nothing and the
  card lands as Land on main would. The existing switch back to the card's branch and its "Discard them and land
  instead." refusal stay.
- **`accept { land: true, commit: true }`** (extends). `AcceptBody` gains `commit`, a twin of `discard`: only with
  `land`, never with `discard` (400s), checks first with `allowUncommitted`, then the app stops, then `commitAll` on the
  card's branch, then the card enters Ship and starts or queues its landing. One request, as
  `2026-12-08-accept-and-land-on-main` decided for `discard`.
- **Try it's card page reads the ship plan** (extends). `TryItView` calls `useShipPlan(detail)` as `ShipView` does
  (`GET /api/cards/:id/ship` already serves Try it), and passes it to `actionsFor`. Today the page never reads it, which
  is why its Accept & land on main could only fail on files. The app you're trying writes files without any of the
  card's fields changing, so the plan is also read again on every press of Accept & land on main, and the question asks
  with that fresh list.
- **Accept & land on main asks with two choices, through the shared confirm row** (extends). When the plan lists files,
  `laneActions` gives `accept-land` a `confirm` line, its `files`, and a new `choices: ["commit-and-land",
  "discard-and-land"]`. `ConfirmRow` draws one button per choice in place of the action's own label;
  `useLaneActionPress.confirm(choice)` sends the matching `accept` body. So the lane bar, the Send back row and the
  phone's dock all ask the same way, and Home's own `LandConfirm` is left as it is.
- **Everything present at the press is committed** (reuses). As Discard them and land does, the server acts on the
  worktree as it is when the press runs, not on the list the page showed; a file that appears while the question is
  open goes with the others. All or none, never a pick. Because in Try it the list can mix files that belong in git
  with what the app and the seeder wrote while you tried it, the question says so, so you read the list before you
  press.
- **One commit message and note for every Commit them and land** (diverges). `commitAll`'s message becomes
  "Uncommitted files, committed before landing", and Ship's note "Committed the uncommitted files in the card's
  worktree to the card's branch.", for the setup's case too. The old "Files the worktree's setup made" named only one
  source, and the commit is squashed away on landing anyway.

## Goals

- Let files that belong in git land with the card, in one press, from every place a card lands.
- Keep the choice yours: the files are shown, and nothing is committed without the button.

## Non-goals

- Committing anything by itself; the hive can't tell a tool's file from junk.
- Sending committed files back through Check, or treating edited and new files differently.
- Picking some of the files.
- Stopping tools from writing the files; a rulebook rule in the project can.
- The known gap where tests cut short leave files that grey Prepare again & land.
- Unsticking digging-deep's pump card; that's a commit by hand.

## Design

### Lane actions (`packages/shared/src/laneActions.ts`)

- `commit-and-land`: `{ ...greyed(landReason(input, false)), offered: shipOffers(id, input) || uncommitted > 0 }`.
  `LANE_ACTIONS.ship` already lists it after `prepare-and-land`, before `discard-and-land`, so Ship's bar reads Land on
  main, Commit them and land, Discard them and land. Home's Ship entry is unchanged (`SHIP_ACTIONS` in
  `board/forYou.ts` keeps only Land on main, and its confirm row, through `landActions(plan)`, now carries both
  choices).
- `accept-land` in Try it, when `input.shipPlan?.uncommitted.length`: `confirm` is "The card's worktree has uncommitted
  files that wouldn't land. They can include what the app and its test data wrote while you tried it, so read the list
  before you choose. Commit them to the card's branch and land, or discard them and land:", `files` is the list,
  and `choices` is `["commit-and-land", "discard-and-land"]`. The button keeps its label and stays the main button; the
  question comes on press. `LaneActionState` gains `choices?: LaneActionId[]`.
- **The press reads the plan first.** On Try it's card page, pressing Accept & land on main reads the ship plan again
  (`useShipPlan` gains a `reload()` that returns the fresh plan) before it sends anything. With files in the fresh plan,
  the press holds the action as `confirming`, with the fresh list as `files` and both choices, and the question shows;
  with none, it sends `{ land: true }`. A plan read before the press is never trusted on its own: the app may have
  written files since, without any of the fields `useShipPlan` follows changing. A press the server still refuses for
  files (written between the read and the press) also reloads the plan, so the refusal's "press again" asks with the
  list.

### The press

- `laneActionCalls["accept-land"]` takes the choice: `commit-and-land` sends `accept(id, { land: true, commit: true })`,
  `discard-and-land` sends `{ land: true, discard: true }`, nothing sends `{ land: true }`. `useLaneActionPress`'s
  `confirm` takes the picked choice and passes it on; actions without `choices` confirm as today.
- `LandConfirm` (Home's row): `LAND_FIRST` already maps `commit-and-land` to `{ commit: true }`. In `accept-land` mode it
  sends `accept { land, commit }` for that button, as it sends `discard` for Discard them and land.

### Server (`packages/backend/src/hive.ts`)

- `accept()`: validate `commit` like `discard`; `commit && !land` and `commit && discard` are 400s. Pass
  `allowUncommitted: discard || commit` to `landingCheck`. After `stopCardServers`, `commitAll(card.worktreePath,
  COMMIT_MESSAGE)`, and when it committed, the note after "Accepted in Try it with Accept & land on main." A git failure
  in the commit leaves the card in Try it with its app stopped, as a failed discard does.
- `land()`: drop the `requireOffered` for `commit`; the rest of its commit path stays, with the new message and note.
- `pressRefusal`, uncommitted: Land on main's reads "…wouldn't land. Commit them and land or Discard them and land, or
  send the card back."; Accept & land on main's reads "…wouldn't land. Press Accept & land on main again to commit them
  or discard them, or send the card back." `turnRefusal`'s reads "…Commit them and land or Discard them and land, or
  send the card back."

### What you see

- `ShipPlanView`'s heading for the files becomes "Uncommitted files in the card's worktree won't land unless you commit
  them:", so Ship's panel and Home's rows say both choices exist.
- `ConfirmRow` with `choices` draws each choice's label as a button, all secondary (neither is the safe default), then
  Cancel, below the line and the file list it already draws.
- Home's `LandConfirm` in `accept-land` mode shows the same sentence as the card page's question above the file list:
  the files can include what the app and its test data wrote while you tried it.

### Docs

`CONCEPT.md` (Lane Actions' "Discard them and land shows when…", Ship's "Uncommitted work … offers to discard it", Try
it's Accept & land on main), `docs/architecture/lane-actions.md`, and `docs/architecture/api.md` where the accept and
land bodies are described, plus a changelog entry `commit-them-and-land-for-any-files` citing
`2026-12-13-discard-them-and-land-from-try-it` and `2026-12-24-prepare-again-in-ship`.

## Open questions

- **Q:** Should the server commit only the files the page listed, refusing when the worktree changed since?
  **Default:** no, as Discard them and land: a file the app writes while it stops goes with the others. Ship's tests
  on the squash still run.
- **Q:** Should a press with nothing uncommitted (a stale plan) be refused? **Default:** no; it lands as Land on main.

## Alternatives considered

- **Open Home's `LandConfirm` on the card page for Accept & land on main.** Reuses a finished component, but a call
  that opens a panel reports a lane action done and sends a card opened from Home back to Home. The shared confirm
  row with choices fits the bar, the Send row and the dock alike.
- **Commit only new files, or pick files in the question** (blind review). Seeded data is often an edit and tool files
  are new, but both reverse the brief's all-or-none, same-for-new-and-edited choice; the question's warning was chosen
  instead.
- **Keep Commit them and land to Ship's setup line, and add a commit-by-hand hint.** Leaves the pump card's case
  without a button, the brief's whole problem.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead settles `choices` and the `commit-and-land` rule in
  `shared/src/laneActions.ts` and `AcceptBody`, then builds the server side in `backend/src/hive.ts` with its tests.
  Once the shared types are settled, one subagent builds the page: `ConfirmRow`, `useLaneActionPress`/
  `laneActionCalls`, `useShipPlan`'s `reload()` and the read at the press, `LandConfirm`, `TryItView` in `pages/Card.tsx` and `ShipPlanView`, with their tests.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The server's ordering around the app's stop and the refusal words need
  judgment; the page transcribes a settled shape. The lead writes the docs and changelog last.
