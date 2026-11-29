# A card that signs off by itself stays ▶ working until Plan

A Review & sign off, or an amendment's own sign-off, no longer flickers through For you, the header count and the
board's ● needs you while the spec commits. The hive marks such a move as a hand-off (`handingOff`, set by
`Hive.handOff`), and one `settle` rule turns an idle card ● needs you only when nothing runs and no hand-off is under
way. Spec: `docs/specs/2026-11-29-card-popping-in-and-out-of-for-you.md`; follows `2026-11-29-review-and-sign-off`.

## Detail
- **The rule from now on: a move a turn-end handler starts is either awaited by it or goes through `handOff`.**
  `afterReviewFresh`'s two sign-offs were the only unawaited ones. An amendment's `review: false` sign-off,
  `finishBuild`, `onAnswersEnded`'s move and the Send back pick's move are awaited before the handler settles, and
  every move into Build is covered by `startDeveloper`'s `starting`.
- **`settle` is the one place an idle card turns ● needs you and gets `turn.ended`** after a turn ends, a turn can't
  start, or `startDeveloper` finishes. `runLanding`'s settle in Ship, the project-removal recovery and `answer`'s
  fallback keep their own.
- **`handOff` settles only after the work**, so a failed sign-off's error line ("The card couldn't sign off by
  itself: … Press Sign off.") reaches the page before ● needs you and `turn.ended`.
- **`handingOff` isn't counted in `anyTurnRunning`.** `signoff`'s "Wait for the running turn to finish" guard would
  refuse the auto sign-off, and every 409 keeps its wording. So `CardDetail.turnRunning` reads false mid-hand-off: a
  refetch then shows Sign off enabled, which answers "This card is already moving." (the spec's open question, default
  taken). The live page still shows the last turn running, since `turn.ended` is held back.
- **Restart:** a Spec card stored ▶ working with nothing running was cut off mid-hand-off. With a fresh or skipped
  review, `afterReviewFresh` runs again directly (no outer `handOff`, which would end at once and settle the card
  while the sign-off still commits), now that it returns whether it started a sign-off. Otherwise the card turns
  ● needs you. "The review didn't start: the hive stopped first. Press Review." is written only when the review
  isn't fresh or skipped (an amendment cut off between its `review: true` report and the blind review start), since
  only then is it true; a fresh review that starts no sign-off just leaves Sign off to you. Nothing starts a review
  by itself.
- **Rejected: counting `moving` in the turn-end check and settling in `oneMoveAtATime`'s `finally`.** It wraps your
  own presses too, a Ship card queued to land is ▶ working with no turn and would flip to ● needs you, and it would
  settle before `autoSignoff`'s catch writes the error line.
- **Rejected: awaiting `autoSignoff` in `onReviewEnded` and `onWriterEnded`.** The restart's sign-off has no
  turn-end handler to await it, so it would still need a mark of its own: two mechanisms for one rule.
- **Rejected: a debounce or animation on the page.** The backend would still report a state that isn't true.
- **Tests hold the commit with `holdOnce`** in `testing.ts`, a one-shot gate on a git double, so a restarted hive
  that shares the double runs its own commit while the first stays held.
