# Pause before Build

Once you sign off a spec, the card runs straight into Plan and Build and spends the plan's usage at once. The only ways
to hold it are not signing off, or Park, which throws the worktree away. This adds **Sign off & pause** next to Sign
off. It signs the spec off exactly as Sign off does, but leaves the card in Plan with the planner not started. A paused
card is a Home entry, "Plan · paused", with **Resume** and **Back to Spec**, and it sends no notification. Resume starts
the planner, and the card goes on into Build as if it had never paused. Back to Spec reopens the spec for a new review
and sign-off. The pause is a stored card field, `paused`, so it survives a restart and clears itself when the card
leaves Plan.

## Outcome

**What you get:**

- **Sign off & pause** next to Sign off in Spec: in the lane bar, next to Send, in the phone's dock and on Home's Spec
  entry. It's greyed whenever Sign off is, with the same reason.
- A paused card sits in Plan, ● needs you, with nothing running: no new planner turn, no tokens. Its Plan chat ends
  "Signed off and paused. The planner starts when you press Resume." Its Plan panel says it's paused: "No plan yet: the
  card is paused before the planner.", or, above a plan from an earlier sign-off, "Paused before the planner. This is
  the plan from before the spec changed."
- Home lists it as "Plan · paused", with "Paused before the planner. Resume when you want it planned and built.",
  Resume and Back to Spec. No notification is sent, on the Mac or the iPhone.
- Resume starts the planner, and the card goes on into Build as it would have after Sign off.
- Back to Spec takes the paused card back to Spec, with no turn started, for you to tell the spec writer what to
  change. The spec then needs a new review and sign-off.

**How to verify:**

- Review a spec and press Sign off & pause. The card is in Plan, ● needs you, and its Sessions page shows no new
  planner turn after the sign-off. Home shows the "Plan · paused" entry with Resume and Back to Spec. No notification
  arrives, with every switch on and the page in the background.
- Restart the hive. The card is still paused, with the same Home entry, and no planner has started.
- Press Resume, on Home or on the card page. The planner starts, and once its plan is written the card enters Build.
- On another paused card, press Back to Spec. The card is in Spec with nothing running and Sign off greyed. Write a
  change in the chat: the spec writer makes it, and Sign off waits for a new review.
- Press plain Sign off on another card. Its planner starts at once, as today.

## Key decisions

- **The pause is a card field** (new). `Card.paused`, a boolean column, is set in the same transaction as sign-off's
  move to Plan. It isn't a chat line, as the plan's wait is: a pause is your choice, not a turn's outcome. Everything
  that reads an error line (Retry, Back to Spec's guard, Home's `stuck` kind) must keep not seeing it. Lane actions,
  Home and the restart all read the one field.
- **Any lane change clears it** (extends). `HiveDb.updateCard` clears `paused` whenever the lane changes, as it already
  clears `turnStatus` and `checkRun`. So Park needs no change, and no later lane can inherit a stale pause.
- **Sign off & pause is Sign off with `pause`** (extends). `POST /api/cards/:id/signoff` takes `{ pause?: boolean }`.
  `Hive.signoff` runs every check and step as today (the spec commit, deleting a mockup you didn't keep, the spec's
  copy, the amendment's step) and skips only the planner start. The auto paths (Review & sign off, Send & sign off, an
  amendment signing off on its own) never pass it.
- **Two new lane actions** (extends). `signoff-pause` goes in Spec's `LANE_ACTIONS` after `signoff`, with Sign off's
  rule, and asks first while the spec writer says it's waiting. `resume` goes first in Plan's list. It's offered only
  while the card is paused, as the main button. Home's `ENTRY_ACTIONS` gains both.
- **Back to Spec on a paused card** (extends). `back-to-spec` is offered while the card is paused, as well as on an
  error line that carries it. `Hive.backToSpec` accepts a paused card as a full revision, with a new review and
  sign-off, and, inside an open amendment, still the same amendment. Unlike Back to Spec from a blocked plan, it starts
  no spec writer turn: only you know what to change, and the pause exists to save usage.
- **Home's new kind `paused`** (extends). `whatItWants` returns it for a paused card. `NOTIFY_KIND_OF` becomes
  `Record<ForYouKind, NotifyKind | null>`, with `paused: null`. The Notifier leaves a null kind out of its waits, so
  neither the Mac nor the iPhone hears of it. Settings gets no new switch.
- **Resume is the rest of sign-off** (extends). `POST /api/cards/:id/resume` starts the planner exactly as sign-off would
  have, an amendment's diff included, read again. While the plan's usage limit holds, the planner waits for it, as after
  any sign-off under the hold.

## Goals

- Sign a spec off now, and have it planned and built later, when the plan's usage has room.
- Keep the card's worktree, spec and sessions while it waits, which Park doesn't.

## Non-goals

- Pausing from Review & sign off, Send & sign off, or an amendment that signs off on its own.
- Retry on a paused card. It offers Resume and Back to Spec, and ☰'s Park to start over.
- Pausing at any other point, or pausing a card that's already past sign-off.
- Resuming by itself: when usage frees up, at a set time, or when another card lands.
- Pausing several cards, or the whole hive, at once.
- Changes to Park.
- Holding back the worktree's setup. A setup still running at sign-off, or a setup's pending retry after a usage limit,
  carries on. It's the worktree's own Sonnet session, and Build waits for it anyway.

## Design

### Sign off & pause

`LANE_ACTIONS.spec` in `shared/src/laneActions.ts` becomes
`["review", "review-signoff", "signoff", "signoff-pause", "retry", "stop"]`, labelled "Sign off & pause". `rule()`
gives `signoff-pause` Sign off's own `signOffReason`, so the two are greyed together, for the same reason. It isn't in
`PRIMARY`: Sign off stays the main button. `ASKS_WHILE_WAITING` gains it. Every place that shows Sign off shows it next,
since they all read `laneActions`. That's the lane bar, the Send row, the dock, and Home's Spec entry, through
`ENTRY_ACTIONS`. The page's press map in `frontend/src/components/laneActions.ts` sends
`api.signoff(id, { pause: true })`.

The route reads `{ pause }` from the body. Anything but a boolean is 400 "pause must be true or false." The guards are
unchanged: Sign off & pause is refused exactly when Sign off is. `Hive.signoff(cardId, { auto?, pause? })`, with
`pause`:

- The move's transaction adds `paused: true` and `state: "needs-you"` to the card patch. The lane change restarts
  `waitingSince`, so the card joins Home as a new entry.
- An open amendment gets `step: "plan"` and `signedOff: "you"`, as today. It's usually one you took over, but it can
  also be one whose own sign-off failed and left "Press Sign off.", which doesn't set `takenOver`. Its diff isn't read
  here. Resume reads it.
- A note goes in the Plan chat: "Signed off and paused. The planner starts when you press Resume."
- `startPlanner` isn't called. The card's `card.updated` is sent, as the move would otherwise leave to the planner's
  turn.

`auto` and `pause` never come together. The route can't send `auto`, and the hive's own sign-offs (`autoSignoff`, an
amendment's) don't send `pause`.

### While it's paused

- **Stored:** a `paused INTEGER NOT NULL DEFAULT 0` column, added through `db/index.ts`'s column list, read into
  `CardRow.paused` and sent as `CardSummary.paused`, so the card page and Home read it live.
- **Nothing runs:** no planner turn starts, and the card isn't `waiting`. So the limit hold neither carries it on nor
  counts it.
- **Lane actions:** `LANE_ACTIONS.plan` becomes `["resume", "park", "retry", "back-to-spec", "stop"]`.
  `LaneActionInput` gains `paused`. `resume` is offered only while it's set, is in `PRIMARY`, and is never greyed, since
  nothing can run on a paused card. `back-to-spec` is offered while it's set too, never greyed, and otherwise only on
  an error line that carries it, as today. Retry and the wait line's Park read the Plan visit's last error line, and a
  paused visit has none. Stop needs a running turn or a wait. So a paused card shows Resume, then Back to Spec, and ☰'s
  Park is unchanged.
- **The card page:** while the card is paused, `PlanPanel` says so. A card with no plan reads "No plan yet: the card is
  paused before the planner." A card with a plan from an earlier sign-off (a full revision after Back to Spec, or an
  amendment you took over) shows "Paused before the planner. This is the plan from before the spec changed." above
  that plan, since sign-off doesn't clear `Card.plan`. The Plan chat's last line is the note.
- **Home:** `WaitInput` gains `paused`. `whatItWants` returns
  `{ kind: "paused", text: "Paused before the planner. Resume when you want it planned and built." }` right after the
  question and permission checks (which can't match, since nothing runs). `ForYouKind` gains `paused`. The page's
  `KIND_LABEL` maps it to "paused", so the tag reads "Plan · paused", and the link reads "Open the card". In everything
  but notifications it's an entry like any other: it counts in the header's count, sorts by `waitingSince` with the
  rest, and keeps Home from being empty, so the comb under When nothing waits for you doesn't show while a card is
  paused.
- **The Notifier:** `Notifier.current()` skips an item whose `NOTIFY_KIND_OF` is null, before the Mac's and the
  iPhone's gates. Once resumed, a card that needs you again does so with a new `waitingSince`, so its later waits
  notify as usual.
- **A restart** needs nothing new. A paused card is ● needs you in Plan with no running session, which no startup sweep
  touches, and the flag is stored. Sign-off writes the lane and the pause in one transaction, so a restart can't leave
  a half-paused card.
- **The board** shows ● needs you. The Plan visit's time on History includes the pause.

### Resume

`POST /api/cards/:id/resume` calls `Hive.resume(cardId)`:

- It's refused with 409 "Only a paused card in Plan can resume." unless the card is in Plan and paused.
- It runs inside `oneMoveAtATime`, so it's refused while Park or another move runs.
- For an open amendment at step `plan`, it reads `diffFile(worktree, amendment.base, specPath)` as sign-off does. A
  failed read is a 409, and the card stays paused.
- It clears `paused`, notes "Resumed. The planner starts." in the Plan chat, and calls `startPlanner` with the same
  argument sign-off would have passed. From there the path is today's: a `done` plan moves the card to Build, and a
  wait or a block shows as it does today.
- While the limit hold stands, `startTurn` holds the planner back. The card waits ▶ working, off Home, and carries on
  when the hold lifts.

The page's press map sends `api.resume(id)`. Resume and Sign off & pause are both lane actions, so a card opened from
Home goes back to Home after either.

### Back to Spec from a pause

`POST /api/cards/:id/back-to-spec` takes a paused card as well. `Hive.backToSpec`'s guard accepts a card in Plan that's
paused, as well as today's error line carrying `back-to-spec`. With nothing running, it's always allowed. Then, inside
`oneMoveAtATime`:

- The card moves to Spec as today's Back to Spec moves it: `reviewedSpecHash` null, `reviewApplying` and
  `signoffAfterReview` false, any unsettled issue settled, and the spec watched again. The lane change clears `paused`.
  The card is ● needs you, so it's a Spec entry on Home with "Reply to the spec writer, or press Review when the spec is
  ready."
- No spec writer turn starts. A note in the Spec chat says: "Back to Spec from the pause. Tell the spec writer what to
  change. The spec needs a new review and sign-off." Your first message resumes the writer's session, as any Spec
  message does.
- Inside an open amendment, it's still the same amendment. Its `step` goes back to `spec`, and `skippedHash`,
  `signedOff` and `reviewed` are cleared, so Sign off waits for a new review. `takenOver` is left as it was. No
  amendment turn starts. The note says "Back to Spec, still Amendment <n>." in front of the line above.
- For an amendment you took over, Sign off stays yours. For one you paused after its own sign-off failed, `takenOver`
  is still unset: if you press Review without writing in the chat first, a fresh review signs it off on its own and the
  planner starts. Writing in the chat first takes it over, as in any amendment. It's a rare path, kept as built.

Signing off again, with or without the pause, runs as any sign-off does. The planner's message is chosen as today: the
first message when no planner has run yet, "The spec was revised and signed off again" when one has, or the
amendment's diff.

### Docs

These change in the same commit, with the changelog entry `docs/changelog/2026-12-03-pause-before-the-planner.md`:

- **`CONCEPT.md`:** The Board's Spec and Plan rows; Where You Come In's Spec paragraph; the Lane Actions table (Spec:
  Sign off & pause; Plan: Resume), with a line that Resume shows only on a paused card, and Back to Spec on one too;
  Home's description in The Page, which gains "Plan · paused".
- **`ARCHITECTURE.md`:** the Card Moves rows below; the Data Model's `Card.paused`; the API's signoff body, the resume
  route and back-to-spec's paused card; the Notifier, which sends nothing for a paused entry.

| From | Event | To |
| --- | --- | --- |
| Spec | You press **Sign off & pause** (only when Sign off would be accepted) | Plan, paused: signed off as Sign off does, ● needs you, with no planner turn. Home lists it as "Plan · paused" with Resume and Back to Spec, and the Notifier sends nothing. |
| Plan | You press **Resume** on a paused card | Stays in Plan while the planner runs, as after Sign off, then Build once its plan is `done`. While the limit hold stands, the planner waits for it. |
| Plan | You press **Back to Spec** on a paused card | Spec, ● needs you, with no turn started: a full revision that needs a new review and sign-off, or, inside an open amendment, still the same amendment. The lane change clears the pause. |
| Plan | You press Park on a paused card | Ideas, as Park does. The lane change clears the pause. |

## Open questions

- **Q:** Should Sign off & pause be offered during an amendment you took over? **Default:** yes. The brief excludes only
  an amendment that signs off on its own. Resume reads the amendment's diff, so its planner still plans only what's
  left.
- **Q:** Should Home's paused entry show the spec's What you get, as a Spec entry does? **Default:** no. It's one click
  away on the card, and the brief doesn't ask for it.

## Alternatives considered

- **The pause as an error line with a `paused` field, like the plan's wait.** Rejected. Every reader of an error line
  would see a stuck card, and Retry and Back to Spec would each have to leave it out.
- **Staying in Spec, signed off.** Rejected. The brief stops the card in Plan, and Spec's review gate and spec keeper
  read a card in Spec as not yet signed off.
- **A Settings switch for paused cards.** Rejected. You chose no notification at all in Refine.
- **Running the planner and pausing before Build.** Rejected in Refine. You chose "before the planner", to save the
  usage.
- **Only Resume on a paused card, with Resume, Stop, then Back to Spec as the way to change its spec.** Rejected in
  review. A pause can last days, which is when you rethink a spec, and that way spends planner usage first.
- **A paused card on Home but apart** (listed after the entries that need you, left out of the count and of the
  empty-Home check), **or off Home** (a badge of its own on the board, Resume on the card page only). Rejected in
  review. You kept it a Home entry like any other, apart from notifications.

## Implementation strategy

*Not part of the design: a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds everything in code: the shared types and `laneActions` rules,
  the `paused` column, `signoff`'s `pause` and `resume` with their routes, Back to Spec from a pause, `whatItWants`, the
  Notifier's skip, the page's wiring (the API client, the press map, `KIND_LABEL`, the Plan panel's lines), and tests
  for the four Card Moves rows.
  In parallel, one subagent writes the `CONCEPT.md` and `ARCHITECTURE.md` edits and the changelog entry from the Docs
  list.
- **Opus 5.5 lead, Sonnet 5.5 for the docs.** The code is one thread through `hive.ts`'s sign-off and its guards. The docs
  follow shapes this spec settles.

## Amendments

- 2026-12-04: Back to Spec from a pause leaves an amendment's takenOver as it was, so an amendment paused after its own sign-off failed still signs off on its own after a fresh review unless you write in the chat first. A rare path that loses nothing, written in as built rather than worth a trip back to Build.
