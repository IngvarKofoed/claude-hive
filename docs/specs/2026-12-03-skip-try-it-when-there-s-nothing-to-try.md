# Skip Try it when there's nothing to try

Every card passes through Try it today. Try it starts the app, runs the seeder and lists the How-to-verify bullets left
for you. A card whose change you can't see in the app (backend, routing, role instructions, docs) has nothing to try by
hand. Yet you still open it, read it and press Accept, then press Land on main in Ship: two stops where one would do.
With this change, the spec can say a card has nothing to try, and why, in a `**Nothing to try:**` line at the end of its
Outcome, where you see it and can change it before you sign off. When Check passes such a card, plain code reads that
line from the spec on disk and sends the card straight to Ship. No app starts, no seeder runs, and there's no Accept to
press. Ship, the card's lane strip and its Home entry say Try it was skipped and why. Ship's existing **Back to Try it**
opens Try it as usual, if you want to try the card after all.

## Outcome

**What you get:**

- A spec can say a card has nothing for you to try, with one sentence on why. You see it at the end of the spec's
  Outcome and on the card's Home entry in Spec, before you sign off.
- When Check passes such a card, it goes straight to Ship: no app, no seeder, no Accept. Land on main is your one
  press.
- Ship, the card's lane strip ("– Try it") and its Home entry say Try it was skipped and why. Ship also lists the
  How-to-verify bullets: the ones the tester passed, and the ones nobody tried. When you pressed Move on past a Check
  that didn't pass, Ship and Home say that too.
- Back to Try it opens Try it as usual for such a card, with the app, the seeder and Send back. Once you've taken a
  card there, it goes through Try it every time.

**How to verify:**

- Sign off a spec whose Outcome ends with `**Nothing to try:**` and a reason, and let Check pass it. The card lands in
  Ship, not Try it. No app process starts, no "Test data" session appears on its Sessions page, and the lane strip
  shows "– Try it".
- Its Home entry reads "Ready to land on main. Try it was skipped: <the reason>". Ship's panel shows the reason, and
  the How-to-verify bullets split into the ones the tester passed and the ones nobody tried.
- Press Back to Try it. Try it opens with the seeder first (for an app whose data is in the worktree), then the app,
  and Send back and Accept work as usual. Send back a bug. When Check passes the fix, the card comes back to Try it,
  not to Ship.
- A spec without the line goes through Try it exactly as today.

## Key decisions

- **The spec says it, in its Outcome** (new). A `**Nothing to try:**` label on its own line ends the Outcome, after
  How to verify, with a one-sentence reason under it. The Outcome is the acceptance contract you sign off on, and the
  Spec page shows it open above the full spec. So the call sits where you already look, and you change it by asking
  the spec writer, like any other line. A label with no reason under it doesn't count.
- **Read at the move, from disk, by plain code** (reuses). When Check would send the card to Try it, the hive reads the
  spec in the worktree with `readSpec`, as the tester's bullets are read, and a new `nothingToTry()` in
  `shared/specChapters.ts` cuts the reason out, beside `whatYouGet` and `howToVerify`. Nothing is stamped at sign-off,
  so the spec keeper's edits and a revision after Back to Spec count. No model decides at move time.
- **One rule for every way out of Check** (extends). `laneAfterCheck`, `laneAfterJudging` and `laneAfterAnswers`
  already send a card Ship sent back to Ship. Their `shipAfterCheck` parameter becomes `toShip`, which the hive works
  out once per move with a new `pastCheck()` in `board/moves.ts`: true when Ship sent the card back, or when the card
  skips Try it.
- **Move on takes a skipping card to Ship** (diverges). Today Move on means "to Try it as built". For a card that skips
  Try it, it now means "to Ship as built", whichever way Check didn't pass: bugs left after the round limit, a reviewer
  or tester that didn't finish, or a keeper turn that failed. Move on still clears `shipAfterCheck` first, so only the
  spec's line can send a moved-on card to Ship. The Check line you pressed Move on on is kept as `Card.movedOn`, so
  Ship and Home can say plainly that Check didn't pass.
- **Once tried, always tried** (new). A card that has entered Try it since its last start never skips it again. After
  you press Back to Try it and Send back a bug, the fix comes back to Try it, where you were checking it. It also
  means an amendment, which only Send back opens, never meets a skip. "Since its last start" is read from the card's
  lane visits after `parkedAt`, as `firstTryItVisit` already does.
- **`Card.skippedTryIt` records it** (new). It's `{ reason, movedOn }`, written in the move's transaction when the card
  enters Ship by the skip, and null for a card that never skipped. `reason` is the spec's reason. `movedOn` is the
  Check line you pressed Move on on, or null when Check passed. The field stays set from the skip until the card
  enters Try it (`HiveDb.updateCard` clears it on that lane change) or is parked, through any trip from Ship to Build
  and Check and back, and it's kept at Done. Home, the lane strip and Ship read it, never the spec again: the spec can
  change after the move, but what happened can't.
- **Ship shows what's already there, plus the skip** (extends). Ship already shows Check (bugs, small bugs, the
  tester's results), Build ("Decided without you") and Plan under its own panel. This adds a **Try it skipped**
  section to Ship's panel. The notes Try it would have written go to Ship's chat, worded for Ship.
- **Back to Try it opens a skipped card as a first visit** (extends). Today Back to Try it only starts the app. For a
  card with `skippedTryIt`, it writes Try it's notes and calls `openTryIt`, so `seederPlan` decides and the seeder runs
  before the app, as it does when a card comes from Check.
- **The spec writer adds the line, and the blind review may question it** (extends). `roles/spec-writer.md` says when
  to add the line. `roles/spec-reviewer.md` says the line is the hive's own, and a wrong call is a decision for you,
  not something to strip as off-format. `~/.claude/skills/spec-format/format.md` stays as it is: it's shared with the
  `/spec` skill, which has no Try it.

## Goals

- A card with nothing to try by hand reaches Ship without a stop in Try it.
- You see that call, and why, in the spec before you sign off, and on the card and Home after it's made.
- Trying the card after all stays one press away, with everything Try it normally gives.

## Non-goals

- The hive deciding by itself, from facts such as no page to open or no data.
- A feedback box in Ship: feedback still goes through Try it's Send back.
- Changes to Check's reviewer and tester, or to how Ship lands a card.
- Other lanes per card type, such as a bugfix that skips Refine and Mockup (CONCEPT's open question 1).

## Design

### The line in the spec

```markdown
**How to verify:**

- …

**Nothing to try:**

Only the planner's instructions change, so there's nothing to open in the app; Check's reviewer reads the change.
```

`nothingToTry(specText): string | null` reads the Outcome chapter as `whatYouGet` does. The label matches on a
trimmed line with the colon inside or outside the bold, in any case. The reason is whatever follows: text on the
label's own line, then the lines up to the next bold label, heading or chapter end. Fenced code is skipped, and the
whitespace is collapsed into one paragraph. It returns null when there's no spec, no Outcome, no label, or no reason.

`whatYouGet` and `howToVerify` already stop at a bold label on its own line. They also stop at a line that starts with
`**Nothing to try:**` and has text after it, so a reason written on the label's line can never join the last
How-to-verify bullet. That matters because the tester numbers those bullets.

### Where Check sends the card

```ts
pastCheck({ shipAfterCheck, nothingToTry, triedThisStart }):
  { toShip: boolean; skipped: string | null }
```

`skipped` is the reason when `nothingToTry` is set and `triedThisStart` is false. `toShip` is
`shipAfterCheck || skipped !== null`. The hive calls it through one private helper that reads the spec from disk and
the visits. A missing worktree, spec or file reads as no line. The helper is called wherever a card leaves Check
toward Try it:

- **a passing round** (`landRound`);
- **a judged batch** with nothing to ask;
- **the answers** to the keeper's questions;
- **Move on's** direct move.

Move on still clears `shipAfterCheck` before it calls the helper, as today. So only the spec's line, on a card never
in Try it since its last start, can take a moved-on card to Ship. That holds on Move on's direct move, and after its
`as-built` turn and your answers. A card Ship sent back that has no line goes to Try it, as today. Move on writes the
error line it was pressed on to `Card.movedOn`, replacing any earlier one. The move to Ship copies it into
`skippedTryIt.movedOn`, and every lane change clears `Card.movedOn`, since that move is its only reader.

Check's own seeder (`docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md`) runs once per start, before
the tester of the first round the reviewer passes. It doesn't run for a card that `pastCheck` says goes on to Ship:
one that skips Try it, or one that skipped it and that Ship sent back. Check notes "No test data before the tester: the
card goes on to Ship, not Try it.", and the tester runs on the data as it is. `Card.seed` stays null, so no "Test data"
session appears, and Back to Try it seeds the card as a first visit. The tester checking a skipping card's bullets
without seeded data is the cost, and it's accepted: such a card has nothing to see in the app.

### Entering Ship by the skip

In the transaction that changes the lane, the card gets `skippedTryIt`, and `shipAfterCheck` is cleared as today.
Check's line that closes the move says where the card went: "Round 2: no bugs. On to Ship: the spec says there's
nothing to try." The same ending goes after the keeper's batch line and after "Your answers are in." Ship's chat gets,
in order:

1. "Try it is skipped: <reason> Land on main when you're ready, or press Back to Try it to try it after all." For a
   moved-on card, "Check didn't pass: you moved the card on past “<movedOn>”." comes before "Land on main".
2. The small bugs line, when Check left any: "… they're listed under Check. Back to Try it, then Send back, can ask
   for any of them."
3. The tester line, when the tester ran: "The tester passed 3 of the 4 How-to-verify bullets. 1 wasn't tried: Ship
   lists it."

`tryItNote` takes the lane and its wording, so Try it and Ship share one counting. The card's ports are swept, as the
Check → Ship move already does.

A card that skipped Try it, then went back to Build from Ship (a conflict, a failed test), still has `skippedTryIt`,
and returns to Ship through `shipAfterCheck`. Its notes stay today's "Back to Ship.". The re-entry replaces `reason`
only when the spec still gives one, and otherwise keeps the earlier reason, for instance after the keeper or a Back to
Spec revision removed the line. So a card that has never been in Try it always shows the skip, and Back to Try it
opens it as a first visit. `movedOn` always says how this Check ended: null after a passing round. Check's other lines that say where the card goes next name Ship for a card that will skip:
the ask note's "otherwise on to Try it", the round-limit line's "Move on takes the card to Try it as built", and Move
on's own note. They follow the precedent the ask note already sets for `shipAfterCheck`.

### What Ship, Home and the card show

- **Ship's panel** shows a **Try it skipped** section above what Land on main will do. It holds the reason and "Back to
  Try it opens it with the app, the test data and Send back." For a moved-on card it adds "Check didn't pass: you
  moved the card on past “<movedOn>”." Below that come the How-to-verify bullets, split by the
  existing `testGuide()`: "The tester passed N, in Check round R", then **Not tried**, each bullet with the tester's
  reason when it has one. The Check panel under it gets `bulletsInGuide`, so the bullets aren't listed twice.
- **The lane strip:** `skippedLanes` adds Try it for a card past it (Ship, Done) with `skippedTryIt` set. It's drawn
  "– Try it" and never a link, like a skipped Mockup.
- **Home's Ship entry:** `whatItWants` makes the `land` line "Ready to land on main. Try it was skipped: <reason>", or
  "Check didn't pass, and you moved it on. Try it was skipped: <reason>" for a moved-on card. The Mac and iPhone
  notifications build their text from these words, so they say it too.
- **Home's Spec entry:** `ForYouWhatYouGet`'s spec variant gains `nothingToTry: string | null`. The entry shows it
  under What you get as "Nothing to try: <reason>", so Review & sign off from Home doesn't pass it unseen.
- **`CardSummary.skippedTryIt`** carries the field to the page.

### Back to Try it

For a card with `skippedTryIt`, Back to Try it does three things. Its lane change clears the field. It writes Try it's
small-bug and tester notes, in Try it's words. Then it calls `openTryIt`. This is the card's first Try it visit since
its last start, so the seeder runs where `seederPlan` says `run`, and the app starts after it. A setup that's still
running is waited for, as from Check. A card without the field goes back as today: the app starts, and nothing more.

### The roles

- **`roles/spec-writer.md`** gains one bullet. When the card's change leaves the person nothing to try by hand in the
  running app (no visible effect: backend, routing, role instructions, docs), end the Outcome with
  `**Nothing to try:**` on its own line and one sentence under it saying why. The card then goes from Check straight to
  Ship. Leave the line out when there's anything the person would want to see or click. Add or remove it when they
  ask.
- **`roles/spec-reviewer.md`** gains one bullet. The line is the hive's own, so don't flag it as off-format. If the
  Design changes something the person would see or use, raise the line as a decision.

### The docs

CONCEPT's board table and Where You Come In say a card whose spec says nothing to try goes from Check to Ship. The
Lane Actions table is unchanged. ARCHITECTURE's Card Moves table gains the Check → Ship rows and the Back to Try it
row, and its Data Model gains `skippedTryIt`. The changelog entry is `skip-try-it`.

## Open questions

- **Q:** Should Back to Try it get another label for a card that was never in Try it? **Default:** no. One name per
  action, and the brief names it.

## Alternatives considered

- **A hive tool the spec writer calls, stored on the card.** Rejected: the call would live outside the text you read
  and sign off on, and the brief wants it in the spec.
- **A `## Try it` chapter of its own.** Rejected: the Spec page doesn't show it open, and whether you try the card by
  hand belongs with How to verify, in the Outcome.
- **Stamping the call at sign-off.** Rejected: the spec keeper's edits after sign-off, and a revision through Back to
  Spec, would be ignored.
- **Always following the line, even after Back to Try it.** Rejected: you'd just shown you want to try the card, and
  the fix would land in Ship, needing Back to Try it again.
- **Move on never skips, keeping "to Try it as built".** Rejected in the review: you chose Ship every time, with Ship
  and Home saying plainly when Check didn't pass.
- **Move on skips only past the round limit's known bugs.** Rejected in the review, for the same choice.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds the core. That's `nothingToTry` and the readers' end rule in
  `shared/specChapters.ts`, `pastCheck` in `board/moves.ts`, the four Check exits and Back to Try it in `hive.ts`, the
  `skipped_try_it` and `moved_on` columns through `CardSummary`, Home's `whatItWants` and `entryWhatYouGet`, the two role files and the
  docs. Then one subagent builds the page against the settled `CardSummary.skippedTryIt` and `ForYouWhatYouGet` shape:
  Ship's Try it skipped section (`ShipPanel.tsx`, `Card.tsx`'s `bulletsInGuide`), `skippedLanes.ts`, and
  `ForYouEntry.tsx`'s Nothing to try line, with their tests.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The `(new)` once-tried rule and the four exits need judgment in a large
  `hive.ts`. The page work follows settled fields.

## Amendments

- 2026-12-04: Check's seeder, added on main after sign-off, doesn't run before the tester for a card headed for Ship past Check, and Check says so. Keeps this spec's promise of no "Test data" session and Back to Try it seeding as a first visit.
