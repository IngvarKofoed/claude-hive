# Send & sign off on the review's questions

When the blind review raises decisions, the spec writer asks you while it applies the review. Today you answer, wait
for the review to be applied, then press Sign off as a separate step, even when your answers were the last thing you
wanted to decide. This happened three times on 2026-11-29. This spec gives the question card the spec writer shows
while applying a review a second button, **Send & sign off**, next to Send. It sends your answers and sets the card's
existing sign-off request, `Card.signoffAfterReview`. Once the review is applied, the card signs off through the same
auto path Review & sign off uses (`docs/specs/2026-11-29-review-sign-off.md`). Send keeps today's behaviour. The
findings message also asks the spec writer to put all of a review's decisions in one question card, so that card is
the last one.

## Outcome

**What you get:**

- While the spec writer applies a review, its question card offers **Send** and **Send & sign off** side by side
  under the last question, on the card page and in For you, whether the review started from Review or from Review &
  sign off.
- Send & sign off: once the review is applied, the card goes to Plan by itself, and the Spec chat's last note says
  "Signed off by itself after your answers."
- Send, or a reply typed while the question waits: the card waits in Spec for you to press Sign off, as today. After
  Review & sign off, a note says "You answered without Send & sign off, so Sign off is yours."
- A review's decisions come to you in one question card, or in a second one only when there are more than four.

**How to verify:**

- Press Review on a spec whose review raises a decision. Answer the question card with Send & sign off and leave the
  card alone. It ends up in Plan with the spec committed, and the chat's last note says it signed off after your
  answers.
- Do the same, but press Review & sign off and answer with Send in For you. The card stays in Spec with Sign off
  enabled, Review & sign off greyed "Already reviewed", and the "You answered without Send & sign off" note in the
  chat.
- Press Send & sign off, then Stop while the review is still being applied. The card stays in Spec with the usual
  "The review wasn't finished" line, and nothing signs off.
- A question the spec writer asks outside a review, or one asked in Refine or Mockup, still shows Send alone.

## Key decisions

- **The offer is a flag on the pending question** (extends). `canUseTool` sets `offersSignoff: true` on a question
  the spec writer asks during a review's apply turn, when Sign off would be yours. The flag is stored with the pending
  row, so it survives a restart. The one `PendingCard` component draws it on the card page and in For you. This
  changes the shared `PendingItem` type.
- **The answer carries the choice** (extends). Send & sign off posts `{ answers, signoff: true }` to the existing
  `POST /for-you/:itemId`. There's no new route, just as Review & sign off is a flag on `/review`. It's refused
  unless the item offers it and the review is still being applied.
- **Send & sign off sets the existing request** (reuses). It writes `signoffAfterReview: true`, so `onWriterEnded`,
  `afterReviewFresh` and `autoSignoff` run unchanged, through `Hive.signoff(cardId, { auto: true })`. The review
  gate is untouched: the hash is recorded when the apply turn ends, so the card signs off only on the text that turn
  left. An answer in your own words works with either button (settled in Refine). With Send & sign off, the text the
  spec writer makes of it goes to Plan without a second review or a read by you, because you chose to sign off
  knowingly.
- **Your last answer decides** (diverges from `review-and-sign-off`). Today any question ends a Review & sign off
  request as soon as it opens. A question that offers Send & sign off no longer does. Its answer decides: Send ends
  the request, and Send & sign off sets it. A permission, or a question with no offer, still ends it at once, as
  today.
- **Why it signed off is a second column** (new). `Card.signoffAfterAnswers`, sent as `SpecInfo.signoffAfterAnswers`,
  picks the sign-off note and the Review bar's wording. It's read only while the request is set, and every review
  start writes it `false`. That way none of the request's dozen existing writes change.
- **One question card per review** (extends). Every findings message now asks for all of the review's open
  decisions in one `AskUserQuestion` call. One call holds four questions at most, so a review with more decisions
  asks again, and the next card offers both buttons too.
- **Neither button is highlighted** (diverges). On a card that offers it, Send and Send & sign off are both
  secondary, so you pick one on purpose (settled in Mockup). Every other question card keeps one primary Send.
- **No offer during an amendment that signs off on its own** (reuses). An open amendment you haven't taken over
  already signs off once its review is fresh, so its questions keep Send alone. `canUseTool` already writes its note
  only when this test passes, and `afterReviewFresh` reads it before the amendment rule. The three places share it as
  one helper.

## Goals

- Let your answer to the review's last question also be the sign-off, so the card doesn't wait in Spec for a click
  you'd have made anyway.
- Keep one sign-off path with the same checks, whoever presses.
- Never sign off past a Stop, a failure, or a review that hasn't been applied in full. An answer in your own words
  is yours to vouch for when you press Send & sign off.

## Non-goals

- Signing off without a review.
- Send & sign off on questions asked outside a review's apply turn, or by sessions in other lanes, or on a
  permission request.
- Changing what the blind review finds, or how the spec writer sorts findings into fixes and questions.
- Amendments: their own rule stays.
- Chat about this on a review's questions.

## Design

### Which questions offer it

In `canUseTool`, before `insertPending`, an `AskUserQuestion` gets `offersSignoff: true` when all of these hold:

- The session is the spec writer (`LANE_ROLE.spec`) and no keeper turn runs (`card.judging` is null). The keeper's
  questions are refused anyway.
- The card is in Spec with `reviewApplying` set. Only the apply turn, or its Retry, runs the spec writer while that
  flag is set: a message sent while no turn runs sets the review aside first (`sendMessage`).
- Sign off would be yours: there's no open amendment, or you took it over, or it has signed off. This is the test
  `canUseTool` and `afterReviewFresh` already use, pulled into one helper, `signoffIsYours(card)`.

Every other question has no flag and keeps one Send. That covers a permission, a Spec chat question outside a review,
Refine, Mockup, the hands-off lanes and project chats.

### The answer

`AnswerBody`'s question variant gains `signoff?: boolean`. `Hive.answer` refuses a `signoff` that isn't a boolean
(400). It refuses `signoff: true` (409, "This question can't sign off: the review isn't being applied any more. Press
Send.") unless the item has `offersSignoff` and the card is still in Spec with `reviewApplying` set.

For an item with `offersSignoff`, the card is updated before the answer reaches the session, whether through its
waiter or as a new turn after a restart:

| Your answer | The request | Chat |
| --- | --- | --- |
| Send & sign off | `signoffAfterReview` and `signoffAfterAnswers` set | your answers, as today |
| Send, or a reply typed while the question waits, with the request set | cleared | your answers, then "You answered without Send & sign off, so Sign off is yours." |
| Send, with no request | stays clear | your answers, as today |

`refreshSpec` runs after each of these, so the Review bar follows. The rest is today's path. The apply turn ends,
`onWriterEnded` records the hash and writes "The review is applied.", and then `afterReviewFresh` calls
`autoSignoff`. A second question card during the same turn follows the same table, so your last answer decides.

### The request while a question waits

`canUseTool` leaves the request alone when it opens an offering question, and writes no note, since the card itself
now asks. A non-offering question or a permission still clears the request and writes "The spec writer asked you, so
Sign off is yours.", as today. A Stop, a failed apply turn and a set-aside review still clear the request in
`onWriterEnded` and `sendMessage`. A Stop withdraws the open question, so nothing can sign off after it.

### The findings message

`findingsMessage` (`spec/reports.ts`) rewrites its decision bullet for every review, whether or not a request is set:

> Put every finding marked decision to the person in one AskUserQuestion call, offering the options listed, so the
> review asks them once. A call holds up to four questions: only with more decisions, ask the rest in a second call.
> A decision the person already settled in this chat is noted in one line, not asked again.

`SIGNOFF_LINE` and `withoutSignoffLine` are unchanged. Plain code still decides from the pending row and the answer
body, never from prose.

### The sign-off note and the Review bar

- **The note.** `Hive.signoff` with `auto`, outside an amendment, writes "Signed off by itself after your answers."
  when `signoffAfterAnswers` is set, and today's "Signed off by itself: the review asked you nothing." otherwise. It
  reads the flag before the move clears the request. Inside an amendment you took over, it writes the amendment's own
  note, as Review & sign off does today.
- **The Review bar.** `SpecInfo` gains `signoffAfterAnswers`, which `refreshSpec` fills and adds to its change key.
  While the request is set and the review is `running` or `applying`, `ReviewBar`'s status adds
  " · signs off by itself once it's applied" after Send & sign off, or today's " · signs off by itself if it asks
  you nothing" otherwise. While a question waits on the card (`detail.pending?.kind === "question"`), it adds
  nothing, because your answer decides.

### The question card

When `item.offersSignoff` is set, `PendingCard`'s `QuestionCard` ends with a row holding **Send** and then
**Send & sign off**. Both are `secondary`, and both are disabled until every question has an answer (`isComplete`)
and while an answer is being sent. Their titles:

- Send: "Send your answers. Once the review is applied, you press Sign off."
- Send & sign off: "Send your answers. Once the review is applied, the card signs off and goes to Plan."

Without the flag, the card keeps its single primary Send. For you's entries render the same `PendingCard`, so they
get the button with no change in `ForYouEntry`. The project chat's answer function never sees the flag.

### Restarts

A restart during the apply turn leaves an open question's pending row as it is, flag included, and leaves the request
as it was. The cut-off line still offers Retry. While an offering question waits, the line leaves out "It still signs
off by itself if it asks you nothing.", because the answer decides.

Answering the question goes to the spec writer as a new turn, as any answer that outlives its turn does, with the
table above applied first. With Send & sign off, that turn's message is the findings again, as Retry would send them
(the writer's `lastMessage`), followed by your answers (`answerAsMessage`). The cut-off turn may not have applied every
fix, and the hash is recorded when this turn ends, so the card signs off only after the whole review has been applied.
Send keeps today's message, your answers alone, since you read the spec before Sign off.

### Docs

- **CONCEPT.md, Where You Come In:** the review's question card offers Send & sign off, and with it the card signs off
  once the review is applied. Send leaves Sign off to you.
- **ARCHITECTURE.md:** a Card Moves row for "you answered the review's question with Send & sign off, and the review
  is fresh → Plan". The "asked you" row becomes "you answered with Send". Review gate step 5 says a question that
  offers Send & sign off leaves the request to its answer. The Data Model gets `signoffAfterAnswers`, and the
  `/for-you/:itemId` API line gets `{ answers, signoff? }`.
- **Changelog:** `docs/changelog/2026-11-29-send-and-sign-off.md`, citing `review-and-sign-off` for the rule it
  revisits.

## Open questions

- **Q:** The mockup's For you entry shows a greyed row of lane actions (Review, Review & sign off, Sign off, Stop)
  under the question. Today a question entry has no lane actions, since everything waits on the answer. Add them?
  **Default:** no. Keep For you's question entries as they are. The new button lives in the question card.
- **Q:** Should Send & sign off write a chat note at once, such as "The card signs off once the review is applied."?
  **Default:** no. The Review bar says so while the review is applied, and the sign-off note records it.
- **Q:** If the spec writer ends its reply with a question in prose after you pressed Send & sign off, the card still
  signs off. Should the answer tell the spec writer that the card will sign off? **Default:** no. Every role is
  already told to ask with `AskUserQuestion`, never in its reply, and you chose to sign off.

## Alternatives considered

- **Sign off by itself after any answer during a Review & sign off review, with no new button.** In Refine you chose
  two buttons, so Send still leaves you the chance to read the applied spec before signing off.
- **Clear the request when the question opens, as today, and remember on the item whether one was set.** That gives
  two things to read where one will do. Keeping the request until the answer makes "your last answer decides" a
  single rule.
- **Turn `signoffAfterReview` into a three-way value.** Rejected because it changes every write of the request and
  the shared `SpecInfo` boolean. A second boolean, read only while the request is set, costs one column.
- **Highlight Send & sign off as the recommended button.** In Mockup you chose neither.
- **Only offered options can sign off, or an own-words answer ends the request** (from the review). The brief
  already settled that an answer in your own words works with either button.
- **After a restart, offer Send alone, or send only your answers** (from the review). You chose to send the findings
  again with Send & sign off, so the button stays and the card signs off only after a full apply.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead lands the shared types first: `PendingItem.offersSignoff`,
  `AnswerBody.signoff` and `SpecInfo.signoffAfterAnswers`. It then builds the backend in `hive.ts`, `db/index.ts` and
  `spec/reports.ts`: the offer in `canUseTool`, the answer, the column, the note, the restart line and their tests.
  It also writes the doc and changelog updates. Once the types are in, one subagent builds the frontend:
  `PendingCard.tsx`, `ReviewBar.tsx` and their tests.
- **Opus 5.5 lead, Sonnet 5.5 for the frontend.** The lead interprets the `(diverges)` request rule. The frontend
  transcribes a settled flag, body field and wording.
