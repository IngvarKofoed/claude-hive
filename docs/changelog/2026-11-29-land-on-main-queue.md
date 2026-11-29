# Land on main queues a card while another card of the project lands

Land on main no longer greys out while another card of the project lands. The card joins the project's queue, shows
▶ working with "Queued · 1st", "Queued · 2nd" and so on, and leaves For you. Queued cards land one after another in the
order you pressed, each as today's landing on the true latest main. Leave the queue, Back to Try it and Delete take a
card out, and the queue survives a restart. Built to `docs/specs/2026-11-29-queue-land-on-main.md`.

## Detail
- **Discard them and land discards at the press** (diverges from `2026-11-27-ship-lane`, where the discard was the
  landing's first step). Only the files the Ship page listed are thrown away, and a queued card waits in a clean
  worktree. Uncommitted work that turns up while the card waits stops it at its turn. Rejected: discarding at the
  card's turn, which could throw away files you never saw listed.
- **The queue is one integer on the card, `cards.queue_ticket`.** Pressing hands out one more than the highest ticket
  any card holds. A card's place is never stored: it's worked out from the tickets for every summary, so it can't go
  stale. The in-memory one-landing-per-project lock (`landingProjects`) stays, and the queue only decides which card
  takes it next.
  - Rejected a queue held in memory, which a restart would lose.
  - Rejected a `land_queue` table: another table to join and clean up on Delete, for one number per card.
  - Rejected a `queued` card state: For you, the badges, the board's count and startup all read `state`. Queued is
    ▶ working with `CardSummary.queuePlace` set, and "working in Ship" now means landing only with no place.
- **The same three checks run twice:** at the press as today's 409s, and again at the card's turn as an error line,
  "Landing didn't start: …", with Retry. A git error at the turn gets the same line. However a turn ends, the lock is
  released and the next card starts, so nothing can leave queued cards stuck at ▶ working.
- **No pausing:** a check that fails for the whole project, such as unpushed commits on your main, stops every queued
  card in turn. Each gets its own line and comes back to For you, and you press Retry on each once it's fixed.
- **The press marks the card while its checks await git** ("Land on main is still checking this card"). A second
  press, Delete, Back to Try it, Back to Build and removing the card's project are refused meanwhile. The project's
  lock stays free during the checks, unlike before, so another landing can end and start the next card. The decision
  to land at once or queue comes after the last await, so racing presses keep press order.
- **A Retry while another card lands joins the back of the queue.** Its "Queued to land on main" note becomes the last
  line, so the old error line no longer offers Retry or Back to Build.
- **At startup, recovery comes first:** each project's cut-off landing is finished or undone under the lock, then its
  queue starts. A Ship card left working with no ticket and no stored landing gets "Landing was cut off. Nothing
  reached main." with Retry.
- **A queued card's Ship plan says `wouldQueue: null`,** as a landing card's does: Land on main is refused for both, so
  the "will join the queue" warning only shows on cards that could still press.
- **Not covered by tests:** two presses on different cards racing inside the same tick, and a restart while a press is
  still checking (nothing is stored until the press decides, so the card is simply left as it was).
