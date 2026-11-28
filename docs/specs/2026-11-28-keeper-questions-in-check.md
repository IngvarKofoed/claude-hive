# Spec keeper questions asked in Check

Today the spec keeper's questions wait on the card until it reaches Try it. These are the spec issues that change
what you signed off, and they're judged in Check. In Try it:
- a **Change the code** answer is held until you press **Send back**;
- Accept stays greyed until you do;
- the feedback box sits beside the question while both buttons refuse.

A card that Ship sent back for conflicts stops in Try it only to be asked, and after the fix it comes through Try it
for a second Accept.

This slice asks the questions in Check, as soon as the batch that raises them is judged, and lets your answer move
the card:
- back to **Build** if any answer asks for a code change;
- otherwise on to **Try it**, or to **Ship** for a card Ship sent back.

Try it no longer holds keeper questions or held answers. Batching of spec issues stays as it is.

## Outcome

**What you get:**

- **The keeper's questions come in Check,** once the batch that raises them is judged. The card waits there with
  ● needs you, and the question shows in Check's chat and in For you.
- **Your answer moves the card.**
  - Any Change the code answer, or your own words, sends it back to Build, together with the keeper's own code fixes
    from the same batch.
  - Otherwise it goes on to Try it, or to Ship for a card Ship sent back.
  - Check's chat says where the card will go after your answer, before you give it.
- **Try it is only for trying.** No keeper question waits there, Send back always carries your words, and Accept
  never waits on held answers.
- **A card Ship sent back goes straight back to Ship** after its question, with no stop in Try it and no second
  Accept.

**How to verify:**

- Use a card whose build reported a spec issue that changes what you signed off. When Check's round passes and the
  keeper has judged, the card stays in Check, with the question in its chat and in For you.
- Answer **Change the code**:
  - the card goes to Build, and the developer makes the change;
  - Check runs again from round 1;
  - the card reaches Try it with nothing to answer.
- Answer **Keep it as built** instead. The keeper changes and commits the spec while the card is in Check, then the
  card goes on to Try it.
- On a card Ship sent back for conflicts, answer either way. It ends up in Ship without visiting Try it: through
  Build and Check for Change the code, directly for Keep it as built.

## Key decisions

- **Questions are raised in Check** (diverges from CONCEPT: "The card goes on to Try it as built, and the question
  waits for you there").
  - The keeper's batch raises one question item for every issue waiting for you, and the card stays in Check. So does
    its `as-built` turn after Move on.
  - `laneAfterJudging` gets an "ask" outcome, ahead of Build, Try it and Ship.
  - The question shows through the card chat's existing pending item, as a blocked build's question already does in
    Build.
- **The answer moves the card** (diverges from `2026-11-28-spec-keeper`: "Answering never moves the card").
  - That spec rejected "Change the code moves the card at once" for two reasons, both about Try it. A bug you found
    while trying couldn't go along, and answering would take the card away from you. In Check, neither holds.
  - A new pure rule, `laneAfterAnswers` in `board/moves.ts`, picks the lane.
- **One trip to Build for a mixed batch** (extends).
  - The batch's own code fixes wait as `judged` until you've answered, as a severe batch's already do.
  - They then go to the same developer, together with your Change the code answers, in one `keeperFixes` list from
    `check`.
  - A keeper fix round counts only when the batch had fixes of its own. Your answers still don't count.
- **The spec edit first, then the move** (reuses).
  - Keep it as built and your own words go to the keeper in one `answers` turn, as today, now while the card is in
    Check.
  - The card moves when that turn ends, in the same transaction that clears `Card.judging`.
- **Try it loses its keeper paths** (diverges):
  - questions raised on entering Try it (`askWaitingIssues`);
  - Send back's empty-box path for held answers;
  - Accept's held-answers reason;
  - Try it's own copy of the question.
  
  `shipAfterCheck` needs no change, since the card no longer passes through Try it on its way back to Ship.
- **Move on clears `shipAfterCheck` at once** (extends). Move on means "to Try it as built". So a card Ship sent back
  that you move on goes to Try it after its questions, not to Ship.

## Goals

- A question that needs you is asked where the card is, and answering is all it takes.
- Try it asks you only to try the build.

## Non-goals

- Changing batching, or what makes an issue a question.
- Asking during Build, apart from a blocked build, which is unchanged.
- Running the app in Check so you can look before you answer.
- A way to take back an answer.

## Design

### Asking in Check

After the keeper's batch (`afterBatchJudged`), the first rule that matches decides:

| The batch | The card |
| --- | --- |
| Has a `severe` verdict | Stays in Check, stopped, with Back to Spec and Move on (unchanged) |
| Has an issue that waits for you | Stays in Check and asks |
| Has a code fix | Goes to Build (unchanged) |
| Otherwise | Goes to Try it, or to Ship for a card Ship sent back (unchanged) |

What an issue that waits for you is doesn't change: `changes-signoff`, a repeat, or a code fix after the fix rounds
are used up.

When the card asks:
- the waiting issues become `waiting`, as today;
- the batch's code fixes become `judged`, with no round counted yet;
- one question item holds every waiting issue (`raiseKeeperQuestion`), and the card needs you;
- Check's chat says where the card will go. For example: "The spec keeper judged the issues: 1 for you. The card
  waits here for your answer, then goes back to Build if you ask for a code change, otherwise on to Try it." With
  fixes of the batch's own it says "then goes to Build with the spec keeper's 2 code fixes". For a card Ship sent
  back, it says "back to Ship" in place of Try it.

**Move on** works the same way:
- After a severe verdict, the severe issue and the batch's code fixes become questions, asked in Check.
- After Check's round limit, with open issues, the `as-built` turn's questions are asked in Check.
- After a failed keeper turn, the issues are marked "Not judged" and the card goes to Try it, as today.

### The options

- **Keep it as built:** "The spec changes to describe what was built."
- **Change the code:** "The developer changes the code to match the spec, and Check runs again."

The options describe what happens to the issue. Where the card goes depends on every answer in the item and on the
batch's own fixes, so Check's chat says it once, as above.
- **Your own words** count as Change the code, and the keeper also writes them into the spec, as today.

### After your answers

`answerKeeper` records each answer as today: Keep it as built → `kept`, Change the code or your words → `held`.
- **An answer needs a spec edit:** the `answers` turn runs while the card stays in Check, and the keeper's text shows
  in Check's chat. `onAnswersEnded` commits the spec and then makes the move.
- **No spec edit:** the move happens at once.

```ts
// board/moves.ts
export function laneAfterAnswers(held: boolean, batchFixes: boolean, shipAfterCheck: boolean): "build" | "tryit" | "ship" {
  if (held || batchFixes) return "build";
  return shipAfterCheck ? "ship" : "tryit";
}
```

- **To Build,** as the batch's own move to Build does today:
  - the `held` issues and the batch's `judged` fixes become `sent`, in one `keeperFixes` list from `check`;
  - `keeperRounds` counts one more only for batch fixes;
  - Check starts again at round 1.
  
  The developer's message lists each issue with your words when you wrote any, as `keeperFixList` already does.
  Build's note says "You asked for 1 code change on the spec keeper's question", adding ", and the spec keeper sent 2
  code fixes" when the batch had its own.
- **To Try it** through `moveToTryIt`, or **to Ship** as the batch's own move to Ship does today.

An answer is refused while a turn runs, as today, and while a move is under way.

**A failed or stopped `answers` turn in Check offers Retry only,** as one in Try it does today. The card can't leave
Check until the spec has your answers, so Move on, which would leave them unread, isn't offered.

### Try it

**These go, since nothing reaches them any more:**
- `askWaitingIssues` in `moveToTryIt` and in Check's passing round.
- `laneAfterCheck`'s `waitingForYou`.
- `TryItPanel`'s copy of the question.
- Send back without words. It refuses with "Write what's wrong first." again, and `sendBackTo` and `amend` no longer
  pick up held issues.
- In `laneActions.ts`, Accept's "Changes you asked for go to Build with Send back." and Try it's "Answer the spec
  keeper's question first."

**Cards caught in Try it when this lands:**
- **An unanswered keeper question:** it can still be answered from the chat or For you. With anything held, the move
  takes the card to Build, stopping its app as any move out of Try it does. With nothing held it stays where it is:
  `tryit` from `laneAfterAnswers` makes no move for a card already in Try it.
- **An answer already held:** it would be lost on Accept once the held paths go. No card on the board holds one
  today (checked 2026-11-28). If one does when the build lands, press Send back on it before restarting the hive.
- **The server's guards stay:** `refuseWhileKeeperAsks` still refuses Send back and Accept while a keeper question
  waits or a keeper turn failed. Only the page's reason text goes.

### Docs

- **CONCEPT:**
  - The board table's Check row moves on once you've answered the keeper's questions.
  - Where You Come In: Try it's list loses the waiting question, and the answers paragraph becomes one about Check.
  - Hands Off, item 2: the card waits in Check for your answer.
  - Spec Issues During the Build: the "Changes what you signed off" row, the mixed batch, and Move on after a severe
    verdict.
  - Send back's table note ("its bugs travel with the amendment") and the Amendment concept's Build and Check line,
    where they mention held answers.
- **ARCHITECTURE:**
  - Card Moves:
    - the Check rows for asking and for each answer replace the Try it rows for answers and held changes;
    - "Check | You press Move on after a severe verdict";
    - "Try it | Any point is `spec`" and "Back to Spec while an amendment is open", which mention held answers.
  - The spec keeper's bullets: "`changes-signoff`, and any repeat", "`severe`", Questions and Your answers.
  - "Send back and amendments": "the new plan with your words and held answers".
  - Questions and Permissions: a keeper question in Check goes straight to the page, like a blocked build's. It isn't
    a session's question, so the manager never sees it.
  - The API line for `POST /feedback`: text may no longer be empty.
  - The Data Model: `held` in the Issue table now lasts only from your answer to the move. `shipAfterCheck` returns the
    card to Ship after Check, and after your answers in Check.

### Restart

- **A card waiting for your answer** keeps its question, which is a `PendingItem` row.
- **A cut-off `answers` turn** is resumed once, like any keeper turn, and its end makes the move.
- **No gap between the turn's end and the move:** the move's database changes land with the clearing of
  `Card.judging`. The developer's start, which follows, is recovered as every entry to Build is.

## Alternatives considered

- **A mixed batch sends its own fixes at once, and asks after the next Check passes.** The hive would keep working
  while you're away, but a Change the code answer would then cost a second Build and Check round, and the card can't
  finish without your answer anyway.
- **Keep asking in Try it, and let the answer move the card** (this spec's first draft). It kept a stop in Try it
  just for a question, a greyed feedback box, and a mark to send a card Ship sent back past Try it.
- **Move on after a failed `answers` turn, making the answers' move without the spec edit.** Rejected: the spec
  would miss your Keep it as built and your own words, and Retry is enough.
- **Keep the hold, and show held answers by Send back.** It's still a button you have to know to press.
- **The page presses Send back after you answer.** The card's move would be decided in the page, not in
  `board/moves.ts`, and an answer from For you wouldn't move the card.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.**
  - **The lead (Opus 5.5)** builds the backend and page change, with their tests, on one path: `board/moves.ts`, then
    `hive.ts` (`afterBatchJudged`, `answerKeeper`, `onAnswersEnded`, `moveOn`, `moveToTryIt`, `feedback`,
    `sendBackTo`, `amend`, `accept`), `laneActions.ts` and `TryItPanel`. The keeper, Try it and Send back tests that
    answer in Try it move to Check.
  - **In parallel, a Sonnet 5.5 subagent** updates `docs/CONCEPT.md` and `docs/ARCHITECTURE.md` from this spec's Docs
    section. It has its own files and a settled input.
