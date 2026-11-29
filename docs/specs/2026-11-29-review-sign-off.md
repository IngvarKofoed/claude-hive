# Review & sign off

Spec gets a third lane action, **Review & sign off**, between Review and Sign off. It starts the same blind review as
Review and stores a sign-off request on the card. If the review then asks you nothing, the card signs off and goes to
Plan by itself. That covers a review that found nothing, and one the spec writer applied without a question. Today
that last step costs a second visit just to press Sign off. A question, a Stop or a failure ends the request, and
the card waits in Spec as it does after Review. The sign-off goes through the path amendments already use,
`Hive.signoff` with `auto`, so it gets the same checks.

## Outcome

**What you get:**

- A **Review & sign off** button in Spec, between Review and Sign off, on the card page and on For you's Spec entries.
- When the review asks you nothing, the card goes on to Plan without another click. A chat note says it signed off
  by itself because the review asked you nothing.
- When the spec writer asks you something while it applies the review, the card stays in Spec after you answer, and
  you press Sign off yourself.
- While the review runs and is applied, the Review bar says the card will sign off by itself.

**How to verify:**

- On a Spec card with a written spec and no review, press Review & sign off and leave the card alone. If the review
  asks you nothing, the card ends up in Plan with its spec committed on the branch. The Spec chat's last note says
  it signed off by itself because the review asked you nothing.
- Do the same on a spec whose review comes back with a decision for you. Answer the spec writer's question. Once the
  review is applied, the card is still in Spec with Sign off enabled, and a note says Sign off is yours.
- Press Review & sign off, then Stop. The card stays in Spec with the usual "The review was stopped" line, and
  nothing signs off. Restart the hive while a review started with Review & sign off is being applied, and press
  Retry. Once it's applied without a question, the card goes to Plan.
- With the review already fresh, Review & sign off is greyed with "Already reviewed" on the card page and on For you.

## Key decisions

- **The sign-off request is a card column** (extends). It's a new `Card.signoffAfterReview` boolean in SQLite, next
  to `reviewedSpecHash` and `reviewApplying`. The in-memory `reviews` map wouldn't do: the request must outlive a
  restart. Every review start writes it, `true` from Review & sign off and `false` from anything else, so a request
  never leaks into a later review.
- **One route, with a body flag** (extends). `POST /cards/:id/review { signoff?: true }`, the way
  `good { skipMockup? }` carries Good's variants. There's no new route, and `reviewFromPage` and `review()` pass the
  flag through.
- **"Asked you" means a pending item opened** (new). A question or permission that `canUseTool` puts to you while the
  request is set ends it, with a note. Plain code decides this from the pending row, never from the findings' kinds or
  the spec writer's prose. Silent fixes and decisions you had already settled open nothing, so they don't count.
  A question asked in the reply text, or a decision the spec writer settles by itself, would also open nothing. So
  when the request is set, the findings message tells the spec writer the card signs off on its own if nothing is
  asked (see The findings message).
- **It signs off through the amendment path** (reuses). `afterReviewFresh` checks the request before the amendment's
  own rule and calls `autoSignoff`, which clears the request once the sign-off settles. That ends in
  `Hive.signoff(cardId, { auto: true })`, which applies the same fresh-hash gate, spec commit and deletion of a mockup
  you didn't keep. `autoSignoff`'s error line now covers a card without an amendment too.
- **A restart isn't a failure** (new). A Stop, a failed review or a failed apply turn ends the request. An apply turn
  the restart cut off keeps it, because nobody chose to end it, so Retry still signs off. A review the restart cut
  off can't be resumed. Its line offers Review & sign off again, and the request ends once that line is written, so
  only a new press starts one. At startup, a Spec card whose request is set and whose review is fresh, with nothing
  running, signs off. That's a sign-off the restart interrupted.
- **`review-signoff` is a lane action and an error action** (extends). It sits in `LANE_ACTIONS.spec` between
  `review` and `signoff`, is greyed by Review's own `reviewReason`, and isn't primary. For you's `ENTRY_ACTIONS` lists
  it. It joins `ErrorAction`, but only the restart line carries it.
- **`SpecInfo` carries the request** (extends, a shared type). A `signoffAfterReview` field on `SpecInfo` goes out in
  `spec.updated`, so the Review bar's status can say what will happen. It changes in all three packages at once.

## Goals

- Save the second visit to Spec when the review leaves nothing for you to decide.
- Never sign off past a question you were asked, or past a review that didn't finish.
- Keep a single sign-off path with the same checks, whoever presses.

## Non-goals

- Changing how the blind review works, or how the spec writer sorts findings into fixes and questions.
- Amendments: they already sign off by themselves after a fresh or skipped review.
- Signing off without a review.
- Signing off by itself after you've answered the review's questions.

## Design

### The button

`packages/shared/src/laneActions.ts` gets `"review-signoff"` with the label "Review & sign off".
`LANE_ACTIONS.spec` becomes `["review", "review-signoff", "signoff", "retry", "stop"]`. Its rule is
`greyed(reviewReason(input))`, the same as Review's, so it's greyed with "Already reviewed" when the review is fresh
and "Finish the review first" when it's unfinished, and so on. `ErrorAction` adds it. In the frontend,
`LANE_ACTION_CALLS["review-signoff"]` calls `api.review(id, { signoff: true })`, and `ReviewBar` renders it as a third
compact button between Review and Sign off. In the backend, `forYou.ts` adds it to `ENTRY_ACTIONS`. A card opened from
For you goes back there after pressing it, as after any lane action but Stop.

### The sign-off request

`Hive.review(cardId, amendmentDiff?, { signoff })` writes `signoffAfterReview` once the review has started. The
amendment's own automatic review passes nothing, which writes `false`. The request belongs to that one review. One of
these ends it:

| What happens | The request | What you see |
| --- | --- | --- |
| The review becomes fresh: it found nothing, or its apply turn finished | used: `autoSignoff` runs, and clears it when the sign-off settles | "The review found nothing to change." or "The review is applied." Then the card goes to Plan, with the sign-off note |
| A question or permission opens on the card (`canUseTool`, after `insertPending`) | cleared | Note: "The spec writer asked you, so Sign off is yours." |
| The review is stopped, fails, is blocked, has no report, or the spec changed during it (`onReviewEnded`) | cleared | The usual line, with Review |
| The apply turn is stopped or fails (`onWriterEnded`), or the unfinished review is set aside (`sendMessage`) | cleared | The usual line, with Retry, or the set-aside note |
| The card's review state resets: `enterSpec`, Back to Spec, an amendment opening | cleared with `reviewedSpecHash` | — |
| The hive restarts mid-review | cleared once the cut-off line is written | The cut-off line, with Review & sign off (see Restarts) |
| The hive restarts mid-apply | kept | See Restarts |

`afterReviewFresh` reads the request first. When it's set, the method calls `autoSignoff` and leaves the request for
it to clear. Otherwise it runs the amendment rule as today. Plain code reads all of this. Nothing reads prose.

### The findings message

When the request is set, `onReviewEnded` passes it to `findingsMessage` (`spec/reports.ts`), which adds one line to
the message the spec writer applies:

> The card signs off and goes to Plan on its own if you ask the person nothing while applying this review. So put
> every decision the person hasn't already settled in this chat to them with `AskUserQuestion`, never in your reply.
> End your reply by naming each decision you treated as settled, and where they settled it.

Plain code still decides from the pending row alone. The line makes the spec writer's side of the contract explicit,
and the closing list leaves a record in the Spec chat of each decision that went through without a question. Without
the request, the message is unchanged.

### The notes

With the request set, the two notes that make the review fresh drop "You can sign off.". They read "The review found
nothing to change." (`onReviewEnded`) and "The review is applied." (`onWriterEnded`), and the sign-off note follows
each one. Without the request, or after a question has cleared it, both notes stay as they are today.

### Signing off

`autoSignoff` stays the one way the hive signs off on its own. `Hive.signoff` with `auto` already writes the
amendment's note when an amendment is open. Otherwise it now adds "Signed off by itself: the review asked you
nothing." When the sign-off is refused or fails, for example on a git error or a mockup that can't be deleted, the
error line says "The card couldn't sign off by itself: <reason> Press Sign off." `autoSignoff` clears the request
when the sign-off settles: on success in the same update that moves the card to Plan, and on failure along with the
error line. So a failed sign-off doesn't retry by itself. Only a restart during the sign-off, such as during its
awaited spec commit, leaves the request set next to a fresh review.

### Restarts

`recoverAfterRestart` changes two of its lines when the request is set:

- **A cut-off review:** "The review was cut off when the hive stopped. Press Review & sign off again.", offering
  `review-signoff` in place of `review`. A review can't be resumed, so you press again. The request is cleared right
  after the line is written. The line only needs the flag to choose its wording, and a request left set with no
  review running would do harm. A question in a later chat would write a false "Sign off is yours" note. A spec
  brought back to the previous review's text would be signed off at the next startup, with nobody having pressed.
  Pressing Review & sign off on the line starts a new request. Plain Review starts a review without one.
- **A cut-off apply turn:** the usual "Retry sends its findings again." line, plus "It still signs off by itself if it
  asks you nothing." Retry continues the same review, so the kept request still applies.

A new startup pass covers a sign-off the restart interrupted. A Spec card with the request set, a fresh review and
nothing running gets `autoSignoff`.

### The page

`SpecInfo.signoffAfterReview` is filled by `refreshSpec`, and its change key includes it. While it's set and the
state is `running` or `applying`, `ReviewBar` adds "· signs off by itself if it asks you nothing" to the status text.

### Docs

- **CONCEPT.md:** the Spec row of Lane Actions gains Review & sign off, and Where You Come In says what it does.
- **ARCHITECTURE.md:** Card Moves gets rows for "a review started with Review & sign off is fresh and asked you
  nothing → Plan" and "it asked you, or ended unfinished → stays in Spec". The Review gate gets a step for the
  request. The API line becomes `review { signoff? }`, and the Card row of the Data Model gets `signoffAfterReview`.

## Open questions

- **Q:** During an amendment you took over, Review & sign off signs off with `auto`, which records the amendment as
  `signedOff: "auto"` and writes the amendment's own note. Should it record `"you"`, since you pressed it?
  **Default:** keep `auto` and the amendment's note. It's one code path, and the amendment view already says it was
  reviewed.
- **Q:** Should a failed apply turn (not a restart) keep the request, so Retry still signs off? **Default:** no. The
  brief says a failure signs nothing off. Retry finishes the review, and you press Sign off.
- **Q:** Should For you's Spec line mention Review & sign off ("…or press Review when the spec is ready")?
  **Default:** leave the line as it is. The buttons sit right under it.

## Alternatives considered

- **Decide from the findings' kinds** (sign off when there are no `decision` findings). Rejected: the brief counts a
  settled decision as asking nothing, and only the spec writer knows what you settled. A pending item is the one
  observable fact. The review raised it again as a guard, and you chose the findings-message line instead.
- **Accept a prose question or a self-settled decision, and count fixes and decisions in the sign-off note.**
  Rejected for the findings-message line, which asks the spec writer to avoid both cases rather than only record them.
- **A separate `/review-signoff` route.** Rejected for a body flag on `/review`, which follows `good`'s variants and
  keeps one guard path.
- **Keep the request in memory beside `reviews`.** Rejected: the brief wants it to outlive a restart, and every other
  piece of review state is already on the card.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead lands the shared changes first (`laneActions.ts`, `SpecInfo`). It
  then builds the backend core: the `signoffAfterReview` column in `db/index.ts`, the request's lifecycle, restarts
  and `autoSignoff` in `hive.ts`, the route flag, `forYou.ts`, and their tests. It also writes the doc updates. Once
  the shared types are in, one subagent builds the frontend: `ReviewBar.tsx`, `components/laneActions.ts`,
  `api/client.ts` and their tests.
- **Opus 5.5 lead, Sonnet 5.5 for the frontend.** The lead interprets the `(new)` request and restart rules. The
  frontend transcribes a settled action id, field and route flag.

## Amendments

- 2026-11-29: A review cut off by a restart now ends the request once its line is written, and the line still offers Review & sign off; a cut-off apply turn still keeps it. A kept request with no review running could write a false "Sign off is yours" note or sign off at a later startup on a review nobody pressed again.
