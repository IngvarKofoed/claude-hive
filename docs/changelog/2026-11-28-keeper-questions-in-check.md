# Spec keeper questions asked in Check, and your answer moves the card

The spec keeper's questions now come in Check, as soon as the batch that raises them is judged, and the card waits
there for you. Your answer moves it: Change the code, or your own words, sends it to Build with the batch's own code
fixes in one trip, and otherwise it goes on to Try it, or back to Ship for a card Ship sent back. Try it no longer
holds questions or held answers, so Send back always carries words and Accept never waits on a button you had to know
to press. Built to `docs/specs/2026-11-28-keeper-questions-in-check.md`.

## Detail
- **Revisits `2026-11-28-spec-keeper`:**
  - "Answering never moves the card" is gone.
  - That entry rejected "Change the code moves the card at once" because your own Try it feedback couldn't go
    along. In Check there's no feedback to wait for.
- **Revisits `2026-11-27-ship-lane`:** a card Ship sent back no longer stops in Try it when a question waits. It goes
  back to Ship after your answers, and through Build and Check first for Change the code. `shipAfterCheck` itself is
  unchanged, except that Move on now clears it at once, since Move on means "to Try it as built".
- **Rejected along the way:**
  - Asking in Try it and letting the answer move the card. This was the spec's first draft. It kept a stop in Try it
    just for a question, a greyed feedback box, and a mark to send a card Ship sent back past Try it.
  - Sending a mixed batch's own fixes at once and asking after the next Check. A Change the code answer would then
    cost a second Build and Check round.
  - Move on after a failed `answers` turn. It would leave your Keep it as built and your own words out of the spec,
    so that error line offers Retry only.
- **A mixed batch's fixes wait as `judged`** while you're asked, as a severe batch's do. The keeper fix round is
  counted when they go, and only for them: your answers still don't count.
- **Where the card goes is said once, in Check's chat,** not per option. It depends on every answer in the item and
  on the batch's own fixes.
- **Restart, beyond the spec:**
  - `offerCheckWayOn` leaves a card alone while its question waits. Before, a restart gave it "Check hasn't started
    yet" with a Retry that would start a new reviewer. The browser check found this.
  - A cut-off `answers` turn that isn't resumed gets Retry only.
  - `moveToTryIt` now changes the lane, and clears `Card.judging`, before it sweeps the card's ports, as Check's
    passing round does. Before, a restart during the sweep left the card in Check: a kept answer got "Check hasn't
    started yet" with a Retry that ran a whole new review, and a finished `answers` turn got run again.
  - A card found with `held` answers, nothing waiting and no keeper turn is moved at startup, a safety net for a move
    that failed after the answers were stored.
- **Removed as unused:** `LaneActionInput.issues` (only Try it's held and waiting reasons read it), Send back's
  empty-box path, and the held pickup in `sendBackTo`, `amend` and `accept`.
- **Kept:** `refuseWhileKeeperAsks` still guards Send back and Accept on the server. `answerKeeper`'s move also works
  from Try it, so a card caught there with a question when this landed isn't stranded. Its question is answered from
  For you, since the Try it page no longer shows one, and its Accept looks enabled until the server refuses it.
- **Known gaps:**
  - A move after your answers that fails, such as one refused because another move holds the card, is only logged. The
    card waits in Check with no line until the next restart, whose safety net moves it. It was skipped in the code
    review: Retry has no turn or round to rerun there.
  - A card already in Try it with a `held` answer would lose it on Accept. None was on the board when this landed.
  - You answer without the app running, from the keeper's description of what was built.
- **Verified:**
  - 0 type errors.
  - Tests: 416 backend, 428 frontend and 26 shared.
  - Every new Card Moves row has a test: asking in Check; each answer; a mixed batch; a card Ship sent back, both
    ways; Move on after a severe verdict; a failed `answers` turn; and both restart cases.
  - In a browser, beside the running hive on 4327/5183 with a seeded scratch card:
    - the question and the "where it goes" line showed in Check's chat;
    - a restart left no Retry line;
    - Keep it as built on a `no-change` issue moved the card to Try it, which showed no question and an enabled
      Accept;
    - no console errors.
- **Not covered:**
  - No real Opus session ran.
  - Change the code in the browser, which starts a developer session.
