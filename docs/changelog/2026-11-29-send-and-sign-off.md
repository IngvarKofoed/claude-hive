# Send & sign off: answering the review's last question can also sign off

While the spec writer applies a review, its question card offers **Send & sign off** beside Send, on the card page
and in For you, after Review or Review & sign off. With it, the card signs off by itself once the review is applied,
through the same auto path as Review & sign off. Send leaves Sign off to you. Every findings message now asks for a
review's decisions in one question card. Spec: `docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md`.

## Detail
- **Revisits `review-and-sign-off`'s "asked you means a pending item opened".** A question that offers Send & sign
  off no longer ends the request when it opens, and writes no note; its answer decides, and the last answer wins. A
  permission, or a question without the offer, still ends it at once with "The spec writer asked you, so Sign off is
  yours."
- **The offer is `PendingItem.offersSignoff`,** set in `canUseTool` only for the spec writer's `AskUserQuestion`
  while `reviewApplying` is set, no keeper turn runs, and `signoffIsYours(card)` holds. That helper is the one test
  the "asked you" note and `afterReviewFresh`'s amendment rule used to spell out each. An open amendment you haven't
  taken over signs off on its own anyway, so its questions keep Send alone.
- **Why the request is set is a second column,** `signoff_after_answers` (`Card.signoffAfterAnswers`,
  `SpecInfo.signoffAfterAnswers`). It picks "Signed off by itself after your answers." over "…the review asked you
  nothing." and the Review bar's " · signs off by itself once it's applied". It's read only while the request is set,
  so the request's other writes (Stop, failure, set-aside, the move) don't touch it. Every review start writes it
  false, and Send clears it along with the request.
- **After a restart, Send & sign off resends the findings only when its answer starts a new turn.** The new turn's
  message is the writer's `lastMessage` (what Retry would send) followed by `answerAsMessage`, since the cut-off turn
  may not have applied every fix. If a Retry turn is already running, it carries the findings, so the answers join it
  alone. Send after a restart keeps today's message, the answers alone.
- **A reply typed in the box while the question waits is Send:** `sendMessage` calls `answer` without `signoff`.
- **Rejected:** signing off after any answer with no new button (you'd lose the chance to read the applied spec);
  clearing the request when the question opens and remembering on the item whether one was set (two things to read);
  a three-way `signoffAfterReview` (changes every write and the shared boolean); highlighting Send & sign off as
  recommended (neither button is primary, settled in Mockup); offering Send alone after a restart.
- **Not covered by tests:** the live walk-through with a real spec writer and blind reviewer, which is the tester's
  How-to-verify job.
