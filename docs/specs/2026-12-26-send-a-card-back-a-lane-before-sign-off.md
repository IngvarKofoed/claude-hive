# Send a card back a lane before sign-off

Once you say Good, a card in Mockup or Spec can't go back: a mis-pressed Good · skip to Spec leaves Park as the
only way to get a mockup, and Park throws away the brief and the Refine chat. This adds two lane actions, **Back to
Refine** (Mockup and Spec) and **Back to Mockup** (Spec, when the card had a mockup), that move a card with nothing
running one step back while keeping its brief, chats, mockup folder and worktree. Leaving Spec backwards drops the draft
spec and its spec writer; going back past a kept mockup undoes Keep's commit. No turn starts: the earlier product owner
or designer is resumed when you next write to it. Only before the card's first sign-off. On the way, Stop on a session
that waits on a question now closes the question.

## Outcome

**What you get:**

- A Mockup card offers **Back to Refine**. A Spec card that hasn't been signed off offers **Back to Mockup** when it had
  a mockup, and **Back to Refine** either way, on the lane bar, next to Send, in the phone's dock, on Home and in the `/`
  list.
- The card lands in the earlier lane, ● needs you, with its brief, its Refine and Mockup chats, its mockup and its
  worktree, and Good can be said again from there. The draft spec is gone, and the next time the card enters Spec a new
  spec writer writes it in one go, given what you told the earlier one.
- Stop on a session that is waiting on a question closes the question, so Good and the other moves aren't refused with
  "Wait for the product owner to finish." afterwards.

**How to verify:**

- On a Refine card, press Good · skip to Spec, then Stop while the spec writer writes: Back to Refine shows, enabled,
  though no spec exists yet. Press it and confirm: the card is in Refine with its brief and Refine chat, the spec file is gone from the worktree, and writing a message gets
  a reply from the same product owner, which knows the card came back. Good · on to Mockup then starts the designer.
- On a card whose mockup was kept, press Back to Mockup in Spec: the card is in Mockup, `git log` on its branch no
  longer has the `Mockup: <title>` commit, the folder's pages are still in the worktree, and Good · keep commits them
  again.
- Answer a spec writer's question, go back to Refine and say Good · skip to Spec again: the new spec writer's first
  message carries your earlier answer, and it doesn't ask the same thing again.
- While the spec writer or the review runs, Back to Refine and Back to Mockup are greyed with the reason; on a card
  that was signed off once (an amendment, or Back to Spec from Plan) they aren't offered.
- Make the product owner ask a question, press Stop: the question card closes, and Good works.

## Key decisions

- **Two lane actions, `back-to-refine` and `back-to-mockup`** (extends). Added to `LANE_ACTIONS` in
  `shared/laneActions.ts` beside `back-to-spec` and `back-to-build`, so the lane bar, Send's row, the dock, Home's
  entries and the `/` list (`hive:back-to-refine`, `hive:back-to-mockup` in `shared/commands.ts`) get them with no page
  of their own. Unlike Back to Spec they aren't error actions: they're offered whenever the lane rule holds. In Spec
  they also pass the card page's before-the-spec-is-written filter, which today leaves only Stop and Retry, so a
  mis-pressed skip to Spec is undone with Stop, then Back.
- **Only before the card's first sign-off** (new). Refused, and not offered, once the card has a `spec` event in its
  current start, the one `Hive.signoff` writes. That covers an open amendment and a Spec reached through Back to Spec
  from Plan, Build or Check, where dropping a signed-off spec would lose what Plan and Build were made from.
- **Leaving Spec drops the draft and supersedes the writer, without deleting its session row** (new). The spec file is
  removed from the worktree, `Card.specPath` and the review fields are cleared, and the spec watch stops. The spec
  writer's session row stays for Sessions, Tokens and History; it's never resumed, because `enterSpec` makes a new one
  and `getSessionFor` reads the newest.
- **Your words from the dropped Spec visit carry over** (new). The new spec writer's first message gets your own words
  from the earlier Spec visits of this start (your chat messages, comments on the spec, your answers to the spec
  writer's and the review's questions), as earlier decisions to honour unless the brief or the mockup has changed
  them. The dropped writer's own text doesn't carry over: the spec is still written in one go by a fresh writer.
- **Undoing Keep is undoing its commit** (new). When the branch's head is the `Mockup: <title>` commit, the hive resets
  the branch to its parent with a mixed reset, which leaves the pages in the worktree, uncommitted. When something came
  after it, it commits the folder's removal from the index (`git rm -r --cached`) as `Mockup taken back: <title>`, so
  the squash at Ship nets out to nothing. `Card.mockup.kept` goes back to null. A git failure refuses the move with the
  card untouched.
- **The earlier session is resumed, and told once** (extends). Going back starts no turn. A new column,
  `sessions.back_note`, holds one paragraph ("Before this message, the hive sent the card back here from Spec. The spec
  writer's draft is dropped. …") that the session's next turn starts with, then clears. Any move out of a lane clears
  the unread `back_note` of that lane's session, so a note never outlives the visit it was written for. Good · on to
  Mockup on a resumed designer writes its own paragraph instead (below).
- **Good · on to Mockup resumes an existing designer** (diverges). Today Good always makes a new designer session and
  resets `Card.mockup`. When the card already has a designer session in this start, Good keeps `Card.mockup` (with
  `kept` null) and starts a turn in that session with the current brief, instead of a first message.
- **Back from Spec asks first; back from Mockup doesn't** (extends). Back from Spec drops work, so it carries a
  `confirm` line ("This drops the draft spec. The next time the card enters Spec, a new spec writer writes it again.").
  Back from Mockup loses nothing, so it goes at once, as Good does.
- **The Stop fix is in the question's abort path** (extends). `canUseTool`'s waiter, on abort, deletes the waiter
  before the turn ends, so `dropOpenPending` finds no waiter and leaves the row open. The abort path now withdraws the
  pending row itself (`setPendingAnswer(id, { withdrawn: true })` and `pending.updated` null) when it's still open.

## Goals

- Undo a step taken by mistake in Refine, Mockup or Spec without losing the brief or the chats.
- Keep the card's history honest: the earlier visit stays in History, and the visit back says what sent it.

## Non-goals

- Going back from Plan or later: Back to Spec already covers those.
- Going back to Ideas: that's Park.
- A timed Undo toast after Good.
- Keeping a copy of the dropped draft: the spec writer's transcript on Sessions still holds it.

## Design

### The rule (`shared/laneActions.ts`, `pages/Card.tsx`)

`LANE_ACTIONS.mockup` becomes `["keep", "dont-keep", "back-to-refine", "retry", "stop"]`, and `LANE_ACTIONS.spec`
`["review", "review-signoff", "signoff", "back-to-mockup", "back-to-refine", "retry", "stop"]`. Labels: "Back to
Refine", "Back to Mockup". Neither is primary.

`LaneActionInput` gains `signedOff?: boolean` (the card has a sign-off in its current start; missing reads as false),
carried on `CardDetail` and filled by `Hive.forYou()`. `mockup` is already on the input; Back to Mockup is offered only
when it's non-null. Both are offered only while `!signedOff`, and greyed, first match winning:

- in Spec, the review runs or is being applied: "Wait for the review" (first, since the review's turn and the writer
  applying it are running turns too, and would otherwise always show the next reason);
- a turn runs or a question waits: "Wait for the designer to finish" / "Wait for the spec writer to finish".

`Hive.goBack` refuses in the same order.

A waiting card offers only Stop, as today. `confirmLine` gives both Spec actions the drop line above.

The card page's filter that shows Spec's lane bar and Send row only Stop and Retry until the spec is written also
lets `back-to-refine` and `back-to-mockup` through, in the bar, the Send row and the dock. They're greyed while the turn
runs, so a mis-pressed skip to Spec is Stop, then Back. DESIGN-PRINCIPLES' line "In Spec it shows only Stop and Retry
until the spec is written" gains "and Back to Refine and Back to Mockup".

### The move (`board/moves.ts`, `Hive.goBack`)

`CardAction` gains `"back-to-refine"` and `"back-to-mockup"`; `laneAfter` gives Refine from Mockup or Spec, and Mockup
from Spec. Routes `POST /api/cards/:id/back-to-refine` and `/back-to-mockup` both call `Hive.goBack(cardId, to)`, with
client methods beside `backToSpec`.

`goBack` refuses, before anything moves: a lane `laneAfter` doesn't allow; `refuseWhileWaiting`; a running turn or open
pending ("Wait for the … to finish."); a running or applying review ("Wait for the review to finish."); a signed-off
card ("Only a card that hasn't been signed off goes back to Refine or Mockup."); Back to Mockup on a card
with no mockup ("This card skipped Mockup. Go back to Refine and say Good · on to Mockup."). Then, in
`oneMoveAtATime`:

1. Leaving Spec, git first: when `mockup.kept` is true (either target, since both go back past Mockup's Good), undo
   Keep's commit as above; then delete the spec file. A spec file that a branch commit holds (a role committed it) is
   removed with a commit `Spec draft dropped: <title>`. Then `watch.unwatch`, just before the transaction, and the spec
   writer's `retryOnLift` is cleared. The step is safe to repeat: a mockup folder git no longer tracks counts as Keep
   already undone, and a missing spec file isn't an error. On any failure the move is refused, the watch stays (or is
   put back), and `mockup.kept` is set to what git now holds, so a second press finishes what the first started.
2. One transaction: a note in the lane being left ("Back to Refine. The draft spec is dropped." / "Back to Mockup." /
   "Back to Refine."), which History reads as the next visit's cause; the card's `lane`, `state: "needs-you"`,
   `turnStatus: null`, `moveError: null`, and from Spec `specPath`, `reviewedSpecHash`, `reviewApplying`,
   `signoffAfterReview`, `signoffAfterAnswers` cleared and `mockup.kept` null; the target lane's session's `back_note`
   set, and the left lane's session's `back_note` cleared.
3. A note in the new lane ("Back from Spec. Write to the product owner, or say Good again."), then `emitCard`,
   `mockup.updated` and `spec.updated`.

Pause before the planner keeps its setting: it applies to the next sign-off. The setup, ports and worktree are
untouched. Mockup has no versions to pick yet, so there's nothing to tidy there.

### Coming back into a lane

- **Refine:** `requireLaneSession` already finds the product owner; its next turn opens with the back note.
- **Mockup, by Back to Mockup:** the same, for the designer. `Card.mockup.current` is kept, so the page shows the
  mockup at once.
- **Mockup, by Good from Refine:** when `getSessionFor(card, "mockup", designer)` exists, Good makes the folder only if
  it's missing, sets `kept: null` and keeps `current`, clears the designer's `back_note`, and starts a turn in that
  session with a paragraph of its own: the card went back to Refine after your mockup; the draft spec, if there was
  one, was dropped; an earlier Keep was undone (each said only when it happened). Then "The brief now reads: <brief>.
  Carry on from the mockup you have, and say what the brief's changes mean for it."
- **Good · skip to Spec on a card that had a mockup:** the mockup is kept as Don't keep would (`kept: false`), so the
  folder stays for the spec writer and the lane strip doesn't show "– Mockup" over a mockup that exists.
- **Spec:** `enterSpec` as today: a new spec writer, a new spec path, the first message built from the Refine and Mockup
  chats as they now stand, plus a section "What you told an earlier spec writer on this card": your messages,
  comments and answers from the earlier Spec visits of this start, in order, to honour unless the brief or mockup
  changed them. The earlier Spec visit's chat lines stay above the notes on the card page, and History shows it as its
  own visit.

### The Stop fix (`Hive`, `canUseTool`'s waiter)

In the `catch` of the waiter's promise, after `waiters.delete`, the item is withdrawn when `getPending(item.id)` is
still open, and `pending.updated` goes out with null, unless the card is being parked or deleted to the bin: Park and
Delete close open rows themselves and write the "Not answered" line History shows, which an early withdraw would lose.
Every other abort (Stop, an interrupt from a lane move) goes through it, and `dropOpenPending` stays for a turn that
ends with no abort. An answer that arrives after the abort is refused, since the question is closed.

### Docs

DESIGN-PRINCIPLES' lane bar line (above), CONCEPT's lane table (Mockup and Spec's Moves on when) and Lane Actions table, `card-moves.md` (rows for both
actions, the refusals, and Good's resumed designer), `lane-actions.md`, `data-model.md` (`sessions.back_note`), and a
changelog entry `send-a-card-back-before-sign-off`.

## Open questions

- **Q:** Should Back to Refine from Mockup ask first, too? **Default:** no: nothing is lost, and Good · on to Mockup
  resumes the same designer.
- **Q:** Should Good · skip to Spec on a card that had a mockup offer Keep instead of acting as Don't keep?
  **Default:** no: you can still press Keep it after all in Spec.

## Alternatives considered

- **Delete the spec writer's session row.** Simpler lookups, but Tokens, Sessions and History would lose what the
  card already spent. Superseding by a newer row is what Park's new start already relies on.
- **Revert Keep with `git revert`.** Leaves the files deleted from the worktree, the opposite of what Keep's undo
  needs; the mixed reset or index-only removal keeps them.
- **Let Back stop a running spec writer in one press.** Fewer presses for a mis-press, but the move would wait on the
  abort to settle; Stop, then Back, reuses what's there.
- **Drop your Spec words with the draft, and say so in the confirm line.** Rejected: the new writer would ask the same
  questions again, and the review raise the same decisions.
- **Start a turn on going back** so the session greets you. Spends tokens on a step you may take only to press Good
  again; the back note gives the same context on your first message.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** The rule in `shared/laneActions.ts`, the move in `hive.ts` and `board/moves.ts`, the
  back note on sessions and the Good change all hang on one decision chain, and the frontend needs only a client
  method per route and the Spec filter in `pages/Card.tsx`. The Stop fix is a few lines in the same file. No chunk stands alone without re-reading the rest.

## Amendments

- 2026-12-26: The back actions' greyed reasons put the review before a running turn, in the rule and in `Hive.goBack`. The review's turns are running turns, so the other order never showed the review's reason.
- 2026-12-26: The Stop fix's abort path skips a card being parked or deleted to the bin, and an answer after the abort is refused. Park and Delete close the question themselves with History's "Not answered" line.
