# A pause switch that every sign-off honours

Sign off & pause is greyed until a review has run on the current spec, and Review & sign off, Send & sign off and an
amendment's own sign-off never pause. So pausing takes several steps, and most of the time you look at the button it's
greyed: in practice it reads as always disabled. This replaces the button with a **Pause before the planner** switch,
per card, off when the card enters Spec, and never greyed for want of a review. The switch is a card field,
`pauseBeforePlanner`, and `Hive.signoff` reads it when it moves the card. So every sign-off honours it, yours and the
hive's own: with it on, the card lands in Plan paused, exactly as Sign off & pause left it, and the switch turns off.
What a paused card does (Resume, Back to Spec, its Home entry, no notification) doesn't change.

## Outcome

**What you get:**

- A "Pause before the planner" switch in Spec where Sign off & pause was: on its own line under the lane's buttons in
  the lane bar and next to Send, between the buttons and the reply box in the phone's dock, and right after Sign off on
  Home's Spec entries. It's never greyed for want of a review: flip it before a review, or while one runs.
- With it on, the card's next sign-off pauses, whichever it is: Sign off, Review & sign off once the review asks
  nothing, Send & sign off, or an amendment signing off on its own. The card waits in Plan as "Plan · paused", with
  Resume and Back to Spec and no planner turn, as today.
- It lasts one sign-off: it's off again once it has paused the card, and whenever the card leaves Spec. With it off,
  every sign-off starts the planner, as today.
- While a sign-off is set to happen by itself, the review line says it will pause: "signs off by itself if it asks you
  nothing, then pauses before the planner".

**How to verify:**

- On a card whose spec has no review yet, turn the switch on (it isn't greyed) and press Review & sign off. Once the
  review asks nothing, the card is in Plan, ● needs you, Home lists it as "Plan · paused", and its Sessions page shows
  no planner session after the sign-off.
- Press Back to Spec on it: the switch is off. Review it, press plain Sign off: the planner starts.
- With the switch on, let an amendment sign off on its own: the card pauses. Press Back to Spec, then Review without
  writing in the chat. Once the review is fresh, the card stays in Spec, and Sign off is yours.
- Flip the switch in the lane bar: the one next to Send flips with it, and so does the card's Home entry in another tab.
- Sign off & pause shows nowhere: not in the lane bar, next to Send, in the dock or on Home.

## Key decisions

- **The switch is a card field** (extends). `Card.pauseBeforePlanner`, a boolean column next to `paused`, and
  `HiveDb.updateCard` clears it on every lane change, as it clears `paused`. So it starts off on every Spec visit, Park
  and Delete need nothing, and sign-off's move to Plan turns it off in the same transaction that sets `paused`.
- **Sign-off reads the switch, not its caller** (breaking). `Hive.signoff` pauses when the card's switch is on, read in
  the synchronous step that writes the move. Its `pause` option, `SignoffBody` and the `signoff-pause` lane action go,
  so `POST /signoff` takes no options, and refuses a stale page's `{ pause }` with 400. The four sign-off paths (Sign off, and `autoSignoff` for Review & sign off,
  Send & sign off and an amendment) then honour it with no change of their own. Every caller is in this repo.
- **Every sign-off pauses while it's on** (diverges). This reverses `pause-before-the-planner`'s "the auto sign-off paths
  never pause", as the brief asks: the switch is the one place you say you want the card held.
- **Its own route, not a lane action** (new). `PUT /api/cards/:id/pause-before-planner { on }`, refused only outside
  Spec. A lane action moves the card, can ask first while the spec writer waits, greys, and sends you back to Home; the
  switch does none of that.
- **It shows wherever Sign off shows** (diverges). Each place draws it when its action list holds `signoff`. The lane
  bar has held only buttons, Spec's review state and the reason line; it now holds the switch too, and
  DESIGN-PRINCIPLES.md says so.
- **The review line warns before a pause by itself** (extends). `ReviewStateLine`'s Review & sign off notes gain ",
  then pauses before the planner", and an amendment that signs off on its own gets a note of its own. The amendment's
  needs `AmendmentInfo.takenOver`, which the page doesn't get today.
- **The pause itself is unchanged** (reuses). `Card.paused`, Resume, the "Plan · paused" entry and its silence on the
  Mac and iPhone stay as `docs/specs/2026-12-03-pause-before-build.md` built them.
- **Back to Spec from a pause takes an amendment over** (extends). `Hive.backToSpec` sets `takenOver` on an open
  amendment it sends back from a pause, so Sign off is yours from then on. That spec's 2026-12-04 amendment kept
  `takenOver` as it was, as a rare path. With the switch, an amendment that pauses after signing off on its own is the
  common case.

## Goals

- One press, or none, to have a card held before the planner: set the switch, then sign off however you like.
- A control that's never greyed for a reason you can't act on yet.

## Non-goals

- What a paused card does: Resume, Back to Spec and its Home entry stay as they are, but for Back to Spec taking an
  open amendment over.
- A project or Settings default for the switch, or a hive-wide one.
- Resuming by itself when usage frees up.
- Pausing at any other point than sign-off.

## Design

### The switch on the card

- **Stored:** `{ table: "cards", column: "pause_before_planner", type: "INTEGER NOT NULL DEFAULT 0" }` in
  `db/index.ts`'s column list, read into `CardRow.pauseBeforePlanner`, and listed with the other boolean keys in
  `updateCard`. `updateCard` adds `pause_before_planner = 0` on a lane change whose patch doesn't set it, beside today's
  `paused = 0`.
- **Sent:** `CardSummary.pauseBeforePlanner`, so the card page (`CardDetail`) and Home (`ForYouItem.card`) read it live.
- **Set:** `PUT /api/cards/:id/pause-before-planner { on: boolean }` calls `Hive.setPauseBeforePlanner(cardId, on)`.
  Anything but a boolean is 400 "on must be true or false." A card outside Spec is 409 "Pause before the planner is
  set in Spec." Nothing else refuses it: a running turn, a review, an open question, the spec writer waiting, or a wait
  for Claude's API. It writes the field, sends `card.updated`, and answers the card's summary. It doesn't take
  `oneMoveAtATime`: see the next section for a flip during a sign-off.

### Sign-off

`Hive.signoff(cardId, { auto? })` keeps every check and step it has (the review gate, the spec commit, deleting a
mockup you didn't keep, the spec's copy, the amendment's step). Two things change:

- **The pause is read at the move.** After the last await, in the same synchronous step as the move's transaction,
  `const pause = this.requireCard(cardId).pauseBeforePlanner`. A flip while the spec commits still counts, and one that
  arrives after the move is refused, since the card is in Plan. With `pause`, the transaction adds `paused: true` and
  `state: "needs-you"`, as Sign off & pause did. The lane change clears the switch.
- **An amendment's diff is read whatever the switch says,** as plain Sign off reads it, since the switch isn't known
  until the move. A pause drops it, and Resume reads it again, as today. A failed read now refuses a sign-off that
  would have paused, as it refuses any other.

After a pause, the Plan chat's note becomes "Signed off and paused: Pause before the planner was on. The planner starts
when you press Resume." It names the switch because a sign-off you didn't press can now pause. The Spec chat's notes for
the hive's own sign-offs ("Signed off by itself: the review asked you nothing.", "Amendment 2 signed off on its own,
reviewed.") stay. The route calls `signoff(cardId)`. `signoffFromPage` keeps one body check: a body that carries
`pause` at all is 400 "Reload the page: pausing is now the Pause before the planner switch." A page left open from
before this change still shows Sign off & pause and sends `{ pause: true }`, and ignoring it would sign off and start
the planner, the opposite of what was pressed.

A sign-off that's refused, or an `autoSignoff` that fails and leaves "Press Sign off.", leaves the switch as it was: it
lasts until a sign-off pauses the card, or the card leaves Spec.

### Back to Spec from a pause

Inside an open amendment, `Hive.backToSpec` from a pause now also sets `takenOver: true`, in the same
`updateAmendment` that resets `step`, `skippedHash`, `signedOff` and `reviewed`. Without it, an amendment that signed
off on its own and paused would sign off on its own again after a fresh review, if you pressed Review before writing
in the chat. The switch is off by then, so the planner and Build would start on a card you pulled back to change. The
note "The spec needs a new review and sign-off." already reads as yours to give, and the code's own comment at that
step says Sign off stays yours. Now both are true. Nothing else in Back to Spec from a pause changes.

### Where it shows

A new `components/PauseSwitch.tsx`, on `ui/Switch`, labelled "Pause before the planner", with the `title` "When it's on,
the next sign-off leaves the card in Plan, paused, until you press Resume. It turns off once it has paused the card."
It shows the card's live `pauseBeforePlanner`, flips at once when pressed, and greys only while its own call runs. A
refused call puts it back, with the server's words under it. Every place reads the same card field, so a flip in one
shows in the others through `card.updated`.

Each place draws it only when its own action list holds `signoff`. That's what "wherever Sign off shows" means in code.
So it's left out before the spec is written, and while the card waits for Claude's API, when the list is only Stop.

| Place | Where the switch goes |
| --- | --- |
| Lane bar (`LaneBar`, through `LaneBarSlot`) | A line of its own under the buttons, lined up with their end, compact, before the reason line |
| Next to Send (`useSendRow` in `pages/Card.tsx`, drawn by `Chat`) | A line of its own under the lane's buttons, before the confirm row and reason line |
| Phone dock (`Chat`'s docked footer) | A full-size row between the buttons and the reply box, carrying `DOCK_FOLDS`, so it folds away while you type |
| Home's Spec entry (`ForYouEntry`) | Right after Sign off in the actions row, compact, centred on the buttons' vertical middle, as you asked in Try it; on the phone, a row of its own under them |

`LaneBar` gains an optional `control` prop for the line, and `useSendRow` returns it as `sendRowSwitch`, which `Chat`
places in both layouts. `ui/Switch` gains `compact` and `title`. Home's greyed reason lines lose "Sign off & pause: …",
since the action is gone.

### The review line

`ReviewStateLine` reads `pauseBeforePlanner`. With it on:

- a Review & sign off request reads "· signs off by itself if it asks you nothing, then pauses before the planner";
- after Send & sign off, "· signs off by itself once it's applied, then pauses before the planner";
- an open amendment that signs off on its own (`signedOff` null, `takenOver` false), "· pauses before the planner when
  the amendment signs off".

`AmendmentInfo` gains `takenOver: boolean`, from the amendment row's field. With the switch off the line is as today.

### What goes

`signoff-pause` leaves `LaneActionId`, `LANE_ACTIONS.spec`, `LANE_ACTION_LABEL`, `ASKS_WHILE_WAITING`, `rule()`,
`ENTRY_ACTIONS` and `LANE_ACTION_CALLS`. `SignoffBody` and `api.signoff`'s body go; the route's 400 for `pause` stays
(see Sign-off). `api.pauseBeforePlanner(id, on)`
is added. Resume, Back to Spec from a pause, `whatItWants`' `paused` kind and `NOTIFY_KIND_OF.paused = null` are
untouched.

### Docs

In the same commit, with `docs/changelog/2026-12-06-pause-before-the-planner-switch.md`, which cites
`pause-before-the-planner` as the decision it revisits:

- **`CONCEPT.md`:** The Board's Spec and Plan rows; Where You Come In's Sign off & pause paragraph, rewritten for the
  switch, and its "Review & sign off, Send & sign off and an amendment's own sign-off never pause" reversed; the Lane
  Actions table's Spec row; the Amendment's Sign-off bullet, which gains that the switch pauses it, and that Back to
  Spec from a pause makes Sign off yours.
- **`ARCHITECTURE.md`:** Lane Actions' `signoff-pause` sentence; `docs/architecture/card-moves.md`'s Spec row, now "A
  sign-off (yours, Review & sign off's, Send & sign off's or an amendment's own) while Pause before the planner is on",
  and its Back to Spec from a pause row, which gains that an open amendment is taken over;
  `docs/architecture/data-model.md`'s `Card.pauseBeforePlanner`; `docs/architecture/api.md`'s signoff route without
  `{ pause? }`, with its 400 for a body that carries `pause`, and the new PUT.
- **`DESIGN-PRINCIPLES.md`:** "The bar holds buttons, Spec's review state, its pause switch and the reason, never a
  prompt", and, under Where lane actions show, that Pause before the planner isn't a lane action but shows wherever
  Sign off does, with the four placements above.

## Open questions

- **Q:** Should a pause from a sign-off you didn't press (Review & sign off, Send & sign off, an amendment) send a
  notification, since it can happen while you're away? **Default:** no. The paused card stays as it is, which the brief
  keeps out of scope, and you turned the switch on yourself. It still joins Home.
- **Q:** Should the switch show while a Spec card waits for Claude's API, when only Stop is offered? **Default:** no. It
  follows Sign off, and the card is off Home then anyway. Stop ends the wait if you want the switch back.
- **Q:** Should the switch also be offered in Try it, so the amendment a Send back starts can pause? **Default:** no.
  Pausing at any other point is out of scope. You can flip it in Spec while the amendment's turn runs, and the review
  line then says it will pause.

## Alternatives considered

- **Keep Sign off & pause, and add Review, sign off & pause.** Rejected in Refine. Send & sign off and amendments would
  each need a paused twin, and the row of buttons was already long.
- **A switch that stays on until you turn it off.** Rejected in Refine: it lasts one sign-off, so a later sign-off
  can't pause by surprise.
- **Each caller passes `pause`, as Sign off & pause did.** Rejected. The hive's own sign-offs would each have to read
  the card and pass it on. One read at the move is one place, and it closes the race with a flip.
- **Back to Spec from a pause leaving an amendment's `takenOver` as it was**, either as built or with the note and review
  line saying it still signs off on its own. Rejected in review: you pulled the card back to change it, so Sign off is
  yours.
- **The switch as a lane action of a new toggle kind.** Rejected. It moves nothing, never asks, never greys for the
  lane's reasons, and a lane action sends a card opened from Home back to Home.

## Implementation strategy

*Not part of the design: a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead builds the core: the column and `CardSummary` field, the PUT route,
  `signoff` reading the switch at the move, Back to Spec from a pause taking an amendment over,
  `AmendmentInfo.takenOver`, removing `signoff-pause` and `SignoffBody` across
  all three packages so they compile, and tests for the Card Moves rows. Then, in parallel: one subagent builds
  `PauseSwitch` and its four places and the review line's notes in `packages/frontend`. Another writes the Docs list
  and the changelog entry.
- **Opus 5.5 lead, Sonnet 5.5 for both chunks.** The `(breaking)` and `(diverges)` sign-off change lives in `hive.ts`.
  The UI and the docs follow shapes this spec settles.

## Amendments

- 2026-12-06: Home's Spec entry centres the switch on the buttons' vertical middle beside Sign off; on the phone it stays a row of its own. You asked for it in Try it, so a later change shouldn't undo it.
