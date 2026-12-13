# Planner says when a card has to wait

When a spec builds on code that isn't on main yet, the planner today can only report `blocked`. Its red line offers
Retry and Back to Spec, and neither can fix it. So the card goes round Spec, review and sign-off and blocks again.
"Barley → beer acceptance" in value-chains went round three times. Park now exists and is the way out, but nothing
points to it. This adds a third status to the planner's report, `waiting`, with what has to be on main first. The card
gets a wait line in its Plan chat and on Home that offers **Park** first, Retry second and Back to Spec third. When the
missing code comes with exactly one of the project's cards, the planner names it, and Park sets the parked idea's
Waits for to that card. Back to Spec from a wait asks the spec writer to change the spec so the card no longer needs
that code.

## Outcome

**What you get:**

- A plan that has to wait says so. The card stays in Plan, ● needs you, with an orange line, not a red one: "The plan
  has to wait for code that isn't in this card's worktree.", what's missing, the card that brings it when it's one card, and advice:
  Retry once that code is on main, or Park until then. **Park**, Retry and Back to Spec show in that order, with Park as
  the main button, or Retry once the named card is on main. They're the same on the line, in the lane bar, in the
  phone's dock and on Home, where the tag reads "Plan · waits".
- Park on a wait that names a card, in Plan with nothing running, puts the idea back in Ideas waiting for that card,
  and its question says so. The idea turns ready on Home once that card lands.
- Back to Spec from a wait has the spec writer change the spec so the card no longer needs the missing code. Just
  saying again that the card has to wait doesn't count.
- A blocked plan is as today: a red line with Retry and Back to Spec.

**How to verify:**

- Give a card a spec that builds on code another card of the project brings, while that card is still in Build, and
  let it reach Plan. The Plan chat ends in an orange line that names that card, with a link to it and its lane, and
  offers Park, Retry and Back to Spec in that order. Home lists the card as "Plan · waits" with the same three buttons.
- Press Park on that line. The question says the idea goes back to Ideas and waits for the named card. After
  confirming, the idea's Waits for is that card, and Start is greyed with "Start waits until “…” is on main.". Land
  the named card, and the idea shows on Home as "Ideas · ready".
- On a second such card, press Back to Spec instead. The spec writer's turn starts from a message that says the plan
  waited for code that isn't in the card's worktree, and asks it to change the spec so the card doesn't need that code.
- A wait on code that no single card brings (Barley → beer's case) names no card, and Park leaves Waits for empty.

## Key decisions

- **A third status in the planner's report** (extends). `PLAN_SCHEMA`'s `status` gains `waiting`, with two new fields.
  `missing` says in plain words what has to be on main first. `waitsFor` is the id of the card that brings all of it,
  or null. The other reports keep `blockable` as it is. `laneAfterPlan` keeps the card in Plan for `waiting`, as it
  does for `blocked`.
- **The planner is told the project's cards that aren't on main** (new). Every planner message ends with a list of
  them: id, title, lane and idea text. The list leaves out the card itself, the ideas in its waiting chain, and cards
  being deleted. A `waitsFor` that Park couldn't set when the report arrives (gone, of another project, or one that
  would loop) reads as null; one that landed during the planner's turn is kept, as on main. Cards are named by id, not by a number as the tester's bullets are: Retry sends the stored message
  again, and numbers would need their mapping stored with it.
- **The wait is an error line with a `wait` field** (extends). It isn't a new `ChatItem` kind. That way, everything
  that reads a lane's last line works unchanged: which actions it offers, Back to Spec's guard, Home, History, look-backs
  and the notifier. Its `message` holds the whole wait in plain words for readers that show only text. The card page
  draws it from `wait` instead.
- **Park is a lane action only on the wait line** (extends). Since `docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md`,
  Park is a card control in the card's ☰, not a lane action. `ErrorAction` gains `park`, Plan's `LANE_ACTIONS` lists it
  first, and like any error action it's offered only on a line that carries it. Only the wait line does, with
  `["park", "retry", "back-to-spec"]`. There `laneActions` makes Park the main button. The line, the lane bar, the dock
  and Home all read that one rule, so they can't disagree. ☰'s Park stays on every card from Refine through Try it.
- **Park reads the wait line for Waits for** (extends). `POST /api/cards/:id/park` takes no new body. When the card is
  in Plan, the wait is the Plan lane's newest line and no planner turn runs, Park's transaction sets `waitsFor` to the
  card the line names. It replaces the link the idea had before Start. Park from any other lane sets nothing.
- **One check decides what Park will set** (new). `parkWaitTarget` in `board/waits.ts`, built on `waitPickRefusal`,
  gives the named card unless it's gone or would loop. A card that landed meanwhile still counts, so the idea reads
  ready at once. The line's link, Park's question, Park's note and what Park sets all follow it, so they can't
  disagree.
- **Home's new kind `plan-waits`** (extends). It has the tag "Plan · waits" and `message` as its text. It falls under the
  Stuck notification switch, so no new switch is added.
- **Back to Spec from a wait asks for a spec without that code** (extends). `backToSpec` and the amendment's stopped
  cause get their own wording for a wait, in place of "couldn't plan from the signed-off spec".

## Goals

- End the Plan → Spec → Plan loop for a card whose spec builds on code that isn't on main.
- Point to the way out: Retry once the code is on main, since every planner turn brings in the latest main, or Park for
  a long wait, and make one Park enough by setting what the idea waits for.
- Keep `blocked` for a spec that can't be planned.

## Non-goals

- The planner looking anywhere but the card's worktree. Every planner turn outside an amendment brings the latest main
  into it first (see Amendments), and the wait's words say "isn't in this card's worktree", which holds either way.
- A notice when the named card lands while the card still sits in Plan.
- The hive parking a card by itself.
- A wait reported by the developer, reviewer or tester.
- An earlier lane (the product owner or the spec writer) catching the wait before Plan.
- Naming several cards, or a card in another project. A wait on more than one card is told in words, and Park sets no
  Waits for.

## Design

### The planner's report and instructions

`PLAN_SCHEMA` in `spec/reports.ts` stops spreading `blockable` and gets its own:

- `status`: `done`, `blocked` or `waiting`;
- `blockedReason`: as today, null unless `blocked`;
- `missing`: what has to be on main before this spec can be built, in plain words; null unless `waiting`;
- `waitsFor`: the id of the card in the hive's list that brings all of it, or null when it's none of them or takes
  more than one.

`parsePlanReport` returns `{ status: "waiting", missing, waitsFor }` for a `waiting` report with a non-empty
`missing`. A `waiting` report without one is no report, as a malformed report is today.

`roles/planner.md` gains the line between the two:

- Report `waiting` when the spec can be planned, but code it takes as given isn't in this worktree and is meant to come
  from other work: another card, or work the spec itself says comes first. Say what's missing in `missing`, judged from
  the code in this worktree. Put a card's id in `waitsFor` only when all of it comes with that one card of the list.
- Report `blocked` when the spec can't be planned even with that code. It contradicts itself or the code, or it's
  wrong about code that should already be there.
- Before each of your turns the hive brings the latest main into this worktree, and your message's first paragraph
  says how that went. Judge what's missing from the worktree as it is, and say it's missing from it, never that it
  isn't on main.

`startPlanner` appends the list to each of its three messages (first, again, amendment):

```
The project's cards that aren't on main yet:
- <id>: “Editor: lanes and steps” (Build). The idea: <idea text>
```

When no card qualifies, the list is replaced by "No other card of this project is under way.". The idea text is the
card's `ideaText`, the two sentences it began as. The list is built when the message is, and again for each Retry,
so a card that landed since isn't listed (`docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md`).
The check when the report arrives is what keeps a stale list harmless.

### The wait line

`onPlannerEnded` handles a `waiting` report through a new `addWait(cardId, missing, waitsFor)`:

- `waitsFor` is kept when `parkWaitTarget` gives it, with this card as the idea. A card that's gone or being deleted,
  of another project, the card itself or in its waiting chain reads as null. A card in Done, one that landed during the
  planner's turn, is kept, and the line says it's on main.
- The event is an ordinary `error` event, `{ message, actions: ["park", "retry", "back-to-spec"], lane: "plan", wait:
  { missing, cardId } }`, sent as a `chat.message`. The card turns ● needs you as after a blocked plan.

Shared `planWaitWords({ missing, title, landed })` in `shared/src/waits.ts` holds the words, so the backend's `message`,
Home and the page's line say the same. `landed` is the named card being in Done:

- **lead:** "The plan has to wait for code that isn't in this card's worktree."
- **missing:** the planner's words.
- **comes with**, with a card: "It comes with “<title>”."
- **advice**, with a card that hasn't landed: "Retry once “<title>” has landed: every planner turn first brings in the
  latest main. Or Park the card: in Ideas it waits for that card, turns ready on Home once it's on main, and starts
  again from its idea." With a card that has landed: "“<title>” is on main now, so Retry: every planner turn first
  brings in the latest main." Without one: "Retry once that code is on main: every planner turn first brings in the
  latest main. Or Park the card, and Start it again from its idea then."

`message` is the four parts joined, with the title as it was when the line was written.

`ChatItem`'s `error` shape gains `wait?: { missing: string; card: WaitLink | null }`. The hive fills `card` from the
stored id where it builds the card's chat and Home's last line, through `parkWaitTarget`: the named card as it is now,
or null when Park wouldn't set it (gone, or since put in this card's waiting chain). So `card` non-null means Park sets
it, and `card.lane === "done"` means the idea will read ready at once.

**On the card page,** `ChatItems` draws an error item with `wait` as a wait line, a new `ChatBubble` variant `wait` in
the needs-you tokens (`--color-needs-you-bg`, `--color-needs-you-text`), with `role="status"`. It shows the lead in
bold, then the missing words, then "It comes with" with the card's title as a link to it and its lane beside it, then
the advice, then the buttons. A line whose `card` is null shows `message` as written, with no link. The Plan
panel's empty line reads "No plan yet: it waits for “<title>” to land.", "No plan yet: “<title>” is on main now, so Retry
plans it." or "No plan yet: it waits for code that isn't in this card's worktree." while the Plan chat's last line is a
wait.

**The actions.** Plan's `LANE_ACTIONS` lists `park` first, offered only on a line that carries it, and `laneActions`
marks it primary when that line has `wait`, unless the card it names is in Done: then `retry` is primary. Stop isn't offered then, since nothing runs. `errorLineActions` keeps that
order, since it filters the ordered list. Park's question is shared `parkQuestion(branch, parkWaitCard(card))` in
`shared/park.ts`, which ☰'s Park asks too, so `LaneActionInput` takes `branch` again. `parkWaitCard` gives
`wait.card` only while the card is in Plan, the wait is the lane's last line and no turn runs:

- a card that still waits: "Park this card? It goes back to Ideas and waits for “<title>”. Its work is kept on
  <branch>. Start begins again from the latest main."
- a card in Done: "Park this card? It goes back to Ideas, ready to Start, since “<title>” is on main. Its work is kept
  on <branch>. Start begins again from the latest main."
- otherwise, today's line.

**On Home,** `whatItWants` returns `{ kind: "plan-waits", text }` for a last line with `wait`, ahead of the `stuck`
case. `text` is `planWaitNow(message, wait)`: the words built again from the named card as it is now, or `message` with
no card. `ForYouKind` gains `plan-waits`, `KIND_LABEL` maps it to "waits", and `NOTIFY_KIND_OF` maps it to
`stuck`. Stuck's description in Settings gains "or a plan has to wait for code". The entry's actions
come from `forYouActions` unchanged: Park, Retry, Back to Spec, with the main button as on the line.

### Park

`parkNow` reads the Plan lane's last line before it stops anything, alongside what the `park` event keeps. Park sets
Waits for only when the card is in Plan, that line is a wait with a `cardId`, and no planner turn runs. Then, if
`parkWaitTarget` gives the card, Park's transaction adds `waitsFor: cardId` to the card patch. The Park line follows
what was set:

- a card that still waits: "Parked. It waits for “<title>”. The work is kept on <branch>."
- a card in Done: "Parked. “<title>” is on main, so it's ready to Start. The work is kept on <branch>."
- otherwise, today's line, and `waitsFor` stays as it was.

Park from Spec after Back to Spec from a wait sets nothing: Back to Spec chose to change the spec instead. Park from the
line, the lane bar, the dock, Home or the card's ☰ is the same call, so each one sets Waits for the same way, and each
asks the same question. The existing `emitCard` already sends the parked card and the cards that name it.

### Back to Spec and Retry

- **Back to Spec**'s guard is unchanged: the last line is an error carrying `back-to-spec`. When that line has `wait`,
  the spec writer's opening is: "The planner found that the spec builds on code that isn't in this card's worktree.
  What it reported:", then `message`, then "The person sent the card back to Spec instead of parking it. Change the spec so this
  card no longer needs that code, and say briefly what you changed. Don't only restate that it has to wait. It needs a
  new review and sign-off." During an amendment, the stopped cause carries `wait: true` and gets the same ask, for the
  amendment.
- **Retry** brings in the latest main, then sends the planner's last message again in the same session, its opening
  paragraph replaced by what bringing in main did this time. Once the code it waited for has landed, the planner finds
  it in the worktree.

### Docs

The docs below change in the same commit, with the changelog entry `docs/changelog/2026-12-03-plan-waits-for-code-on-main.md`:

- **`CONCEPT.md`:**
  - the Plan row of The Board;
  - Lane Actions: a plan that has to wait puts Park first;
  - Hands Off: a sixth item, a plan that has to wait for code that isn't in its worktree;
  - Ideas that wait: Park from a plan's wait sets the idea's Waits for.
- **`ARCHITECTURE.md`:**
  - Role reports, the planner's bullet;
  - Card Moves: the three rows below;
  - Lane Actions: Park first on a wait;
  - the Data Model: the `error` event's `wait`.
- **`roles/planner.md`:** as above.

| From | Event | To |
| --- | --- | --- |
| Plan | The planner's report is `waiting` | Stays in Plan, ● needs you, with the wait line: Park, Retry, Back to Spec. Home lists it as "Plan · waits". |
| Plan | You press Park while the newest line is a wait that names a card and no planner turn runs | Ideas, as Park does, with `waitsFor` set to that card unless it's gone or would loop |
| Plan | You press Back to Spec on a waiting plan | Spec, the spec writer asked to change the spec so the card no longer needs that code |

## Open questions

- **Q:** Should Park replace a Waits for the idea already had, the card it waited for before Start? **Default:** yes.
  That card is on main or deleted, since Start was refused until then, so the old link no longer holds anything back.
  The card page stops saying what it waited for the first time.
- **Q:** Should the list given to the planner include ideas not yet started? **Default:** yes. A later phase from Make
  it phases that hasn't started is the commonest card to wait for.
- **Q:** Should a wait notify under Stuck, or get a switch of its own? **Default:** Stuck. Its description already
  covers "the card needs you to carry on", and a seventh switch for one lane's line is more than it's worth.

## Alternatives considered

- **A new `ChatItem` kind `wait`.** Rejected. Every reader of a lane's last line (the actions, Back to Spec's guard,
  Home, History, the notifier) would have to learn it.
- **Park's route taking `{ waitsFor }` from the page.** Rejected. The card page and Home would both have to read the
  line, and the server already has it.
- **Numbers for the listed cards, as the tester's bullets have.** Rejected. Retry sends the stored message again, so
  the mapping would have to be stored with it.
- **Retry bringing in main first, and a notice when the named card lands.** You cut both in Refine. Park and Start
  already begin from the latest main. The first was reversed on 2026-12-12 (see Amendments); the notice is still cut.
- **The planner reading main before it reports a wait, or the hive merging main before each planner turn.** These came
  up again in review. You kept the Refine choice: the planner reads only the worktree, and the words say "this card's
  worktree". The merge before each planner turn was taken on 2026-12-12 (see Amendments); the planner still reads only
  the worktree.
- **Keeping "isn't on main" and accepting an occasional false wait.** Rejected in review: the line would sometimes be
  untrue.
- **Park setting Waits for from Spec after Back to Spec, or from any lane.** Rejected in review. Back to Spec chose to
  change the spec, and Park in Spec shouldn't read another lane's line.

## Implementation strategy

*Not part of the design: a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.**
  - The lead builds the core: the shared types (`ErrorAction`'s `park`, `ChatItem`'s `wait`, `plan-waits`,
    `planWaitWords`), the `laneActions` rule, `PLAN_SCHEMA` and its parser, `roles/planner.md`, `startPlanner`'s list,
    `addWait`, `parkWaitTarget` and Park's `waitsFor`, Back to Spec's wording, `whatItWants`, and tests for the three Card Moves rows.
  - Then, in parallel:
    - a frontend chunk takes `ChatItems`' wait line, the `wait` variant of `ChatBubble` and its CSS, `KIND_LABEL`, and
      the Plan panel's line;
    - a docs chunk takes CONCEPT.md, ARCHITECTURE.md and the changelog entry.
- **Opus 5.5 lead, Sonnet 5.5 for both chunks.** The judgment is in the planner's instructions and in where the wait
  plugs into lines and Park. The page and the docs follow shapes the lead has settled.

## Amendments

- 2026-12-03: Park is a lane action only on the wait line, which Plan lists first, and ☰'s Park asks the same question and sets Waits for the same way. The spec was signed off before Park moved into the card's ☰ (`docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md`), and assumed Park was a lane action everywhere.
- 2026-12-12: Every planner turn outside an amendment, at sign-off, Resume and Retry, first brings the latest main into the card's branch, as Build does, so a plan that waited for code that has landed since goes on with Retry and keeps its brief, mockup and spec, where Park started the card again from its idea. A card named by the wait that landed during the planner's turn is kept, and the line, Home and the Plan panel say it's on main, with Retry as the main button. The advice leads with Retry, and Park stays for a long wait. Reverses two choices under Alternatives considered (`docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md`).
