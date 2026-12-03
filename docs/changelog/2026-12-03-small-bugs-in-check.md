# Small bugs don't fail a Check round

Check's reviewer now reports a bug as small when it's only in docs or tests, or on a rare path that loses nothing.
A small bug doesn't fail the round: it goes to the developer with the card's next trip back to Build, from Check,
the keeper, Try it or Ship, and otherwise Try it lists it under Check for your Send back. This revises "only bugs
fail a round" from `2026-11-27-check-lane-reviewer`: every bug used to cost a full trip, whatever its size.

## Detail
- **Why:** in the review of 64 extra rounds (see `2026-12-03-keeper-weighs-a-code-fix`), reviewer bugs gave 5 of the
  6 rounds rated 5, but also 11 of the 24 they triggered were rated 1–2: a doc-only fix that moved two sentences
  ($7.80), test-only gaps, a flaky test and rare races. So the reviewer stays strict and only the trip is spared.
- **The report gains `smallBugs`,** in the bugs' shape, required by `CHECK_SCHEMA`. `parseCheckReport` reads a report
  without it as none, so a reviewer that started before the change still lands. `roundBugs()` is unchanged: small
  bugs never reach `laneAfterCheck`, the round limit or the Back to Build count.
- **Where they come from on a trip:** every trip to Build but Check's own bugs clears `Card.check`, so
  `startDeveloper` reads the small bugs from the last stored `check` event, not the card. A fresh build and an
  amendment's carry none. Known gap: an amendment's Build doesn't get them, since its plan starts fresh; the next
  reviewer finds any still there again.
- **`Card.smallBugsSent`** (column `small_bugs_sent`) records what rode along, written at every entry to Build, so
  the next reviewer is told to check each one. Rejected keeping `Card.check` on those trips: clearing it is what
  starts Check's round count again at 1.
- **Rejected sending small bugs to the spec keeper's batch:** another keeper turn, from the role the same review found
  most eager to send cards back. Rejected listing them in Try it only: they'd be skipped even when the card goes back
  for something else, when fixing them costs almost nothing.
- **Old rounds** stored without `smallBugs` read as none: `checkRound()` and `checkRunOf()` in `db/index.ts`,
  `checkRecord` in History and the card's history of Check rounds.
- **The page:** the Check view lists them under "Small bugs", apart from the bugs, wherever it shows a round. In
  Build, Check's own trip shows them inside Check found; every other trip, whose `Card.check` is cleared, shows
  `CardDetail.smallBugsSent` in a "Small bugs from Check" panel. Try it gets a note when the card arrives with some.
- **Not covered:** a card Ship sent back returns to Ship after Check, not Try it, so its small bugs get no note; they
  show only under Check in Ship's right column.
- **Not covered:** small bugs in a History visit's "sent back by" line (it lists only the bugs of the round).
