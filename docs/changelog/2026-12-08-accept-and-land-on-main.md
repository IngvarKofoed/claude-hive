# Accept & land on main lands a card from Try it in one press

Try it's main button is now Accept & land on main. One press accepts the card and starts Land on main's landing, or
queues it, with no stop in Ship and no Ship entry on Home. Land on main's checks run before the card leaves Try it, so a
refusal leaves it there with its app running. Plain Accept is unchanged. Built to
`docs/specs/2026-12-08-accept-land-on-main-in-try-it.md`.

## Detail
- **One request, `accept { land: true }`,** the way `review { signoff: true }` is Review & sign off. Rejected: the page
  calling Accept, then Land on main. If the second call were refused, the card would already be in Ship with its app
  stopped. Land on main's decide-after-the-last-await ordering would also span two requests.
- **No `pressing` mark,** unlike Land on main's press (`2026-11-29-land-on-main-queue`). The checks run inside the
  move's `oneMoveAtATime`, which already refuses these while git runs: Delete, Send back, Park, Retry, Prepare test data
  again, the app's Start and Restart, a second Accept, and removing the project.
- **Land on main's start-or-queue step moved, unchanged, out of `Hive.land()` into `startOrQueueLanding`.** Both
  presses end in it, so the queue, failures, limit waits and Done all behave as Land on main's.
- **The card enters Ship already ▶ working.** The lane write sets `state: "working"` along with the lane, so no
  `card.updated` shows it waiting in Ship between the move and the start of the landing. Plain Accept still enters
  Ship needing you.
- **After a conflict, Land on main is yours.** The card comes back to Ship after Build and Check and waits there,
  since the code changed after you tried it.
- **Queue numbering:** a card pressed while one card lands and none is queued is "Queued · 1st", as Land on main
  numbers it. The spec's How-to-verify bullet says "Queued · 2nd", which needs one card already queued. `queue.test.ts`
  tests both.
- **Uncommitted work in the worktree is refused in Try it too.** Its words point to Accept, then Discard them and land
  in Ship. Try it's card page doesn't read the ship plan, so a git refusal shows only when you press; Home's confirm row
  reads the plan first.
- **Known gap: with words in the box, the reason line stays empty.** Send back is then the main button and enabled,
  and `greyedReason` reads only the main button. "Send your feedback, or clear it first." is only the greyed button's
  title, which a phone never shows.
