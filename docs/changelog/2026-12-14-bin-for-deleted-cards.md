# Deleted cards go to a bin for an hour

Delete card no longer deletes at once (revisits `2026-11-27-delete-a-card`). It stops the card as Stop does and
stamps it binned, with the ideas that wait for it, keeping its worktree, branches, ports and rows. Undo or Restore
brings it back to its lane with nothing running; after an hour, across a restart too, or on Delete for good, the hive
runs the old delete. Built to `docs/specs/2026-12-14-bin-for-deleted-cards.md`.

## Detail
- **A stamp and a default filter, not bin tables.** `cards.binned` holds `{ at, with, stopped }`; `listCards()`,
  `getCard()`, `cardsWaitingFor()` and `cardsFromChat()` leave stamped rows out unless asked with `{ binned: true }`.
  A reader that forgets the option treats a binned card as deleted, which is the safe way round. Rejected a copy of
  every per-card table, which would need a migration whenever one changes.
- **`binning` hides the card at the press; `gone()` doesn't count it.** Readers skip it through `hidden()`, starters
  stand down through `standsDown()`, `startTurn` refuses with a log line, and `emitCard` sends nothing for it. Turn
  ends still run their roles' stopped handlers, which write the stopped line and Retry that Restore relies on.
  Rejected counting the mark in `gone()`, as Park does: Delete would then have to hold and replay the ends, as
  `parkFailed` does.
- **Stop, then wait, then stamp; binned whatever happens.** The stamp runs in a `finally`; each stop step that throws
  is logged. Rejected backing out on a failed step ("Delete didn't finish"), and stamping first while stopping in the
  background, which would lose the stopped lines. The wait is Park's 30 s, on every turn end of the card's sessions
  (`turnEnds`), not only the live ones, so an end already handling a report finishes first.
- **Restore ends stale running marks before it looks for a cut-off.** A setup or seeder still marked running with no
  turn behind it (it stood down at the mark) ends as stopped, with "The seeder was stopped." and its Retry for a
  seeder. Then a cut-off session, a card left ▶ working, or a Plan, Build or Check card with nothing running, nothing
  to answer and no line offering a way on gets "The last turn was cut off when the card was deleted. Retry carries
  on." The last case is beyond the spec's wording: without it, a report handled just as Delete came could move the
  card on and leave it with no action at all. Try it and Ideas never get the line (Try it's Retry is the seeder's).
- **Build waiting for a setup Delete stopped:** `startDeveloper` writes "The developer was stopped." with Retry
  instead of starting, and the entry's `stopped` says "developer". A setup the tester waits for counts as the
  tester's; a background setup counts for no one, since nothing waits for Retry after it.
- **A turn that outlives the wait** keeps `stopping`; once the card is stamped its late text, checklist and hive-tool
  calls write nothing (`writesBack`), and its end stands down with its session still marked running, so Restore's
  cut-off line covers it.
- **Delete for good takes more than the entry's ideas:** every binned idea that waits for the card, directly or
  through other ideas, and those ideas' own entries' ideas. An idea binned alone can wait for a card binned later,
  and would otherwise come back naming a card that's gone, which `WaitLink` reads as landed.
- **Restore takes entries only.** An idea that went with a card comes back with it; asked for alone it's 404 "It's
  gone for good.", the words the spec gives for a missing entry.
- **One timer per entry,** armed at the stamp and again at the end of `recoverAfterRestart`, so an overdue one goes
  just after recovery. Rejected one sweep a minute, which could run up to a minute late. `binHourMs` overrides the
  hour in tests; there's no setting for it.
- **The working tile's question** keeps its question first: "Delete this card? Its turn stops, and it goes to the bin
  for an hour, …". The spec's "opens with" could be read as dropping "Delete this card?".
- **The Bin page says what a restored card waits for by its lane.** "Restored, it waits for you to Retry." in Plan,
  Build, Check, Try it and Ship and for the spec keeper; "Restored, it waits for your reply." in Refine and Mockup,
  where a stopped turn leaves no line, as Stop leaves it; nothing more for the rest of Spec. The spec's one sentence
  was written for the developer.
- **A restored card reads ● needs you, not ■ stopped,** because Stop leaves a stopped developer ● needs you with its
  line and Retry; nothing in the hive sets ■ stopped for a Stop yet.
- **Verified in the running hive** on a throwaway repo, with real sessions: Delete on the card page while the product
  owner worked, and on a Build tile while a developer worked (the question opening "Its turn stops", the waiting
  ideas listed), the Undo line, the worktree and branch kept and the card's ports empty, Undo back to Build with
  "The developer was stopped." and Retry resuming the same developer session; a restart that kept the entry's time
  and started nothing; an entry whose stamp was moved two hours back going for good just after a restart; Delete for
  good and Empty the bin removing the worktree, branch and rows, and the ☰ count gone. Not run live: the tester's
  set-aside, a queued Ship card, a limit wait and a turn that outlives the 30 s, which the fake-runner tests cover.
- **A message that missed the turn Delete stopped is kept.** Stop would send it as a new turn; Delete can't start one.
  Where Retry sends the session's last message again (the lane's own chat in Refine, Mockup and Spec, and the
  developer), it becomes that message, and "Your message wasn't sent: the card was deleted before the turn ended.
  Retry sends it." is the lane's newest line after Restore. Elsewhere the line says so without Retry. Not covered: a
  message waiting on a turn that outlives Delete's wait, whose end stands down on the binned card.
- **`startTurn` stores the message before it refuses a binning card,** as it does for any turn that can't start. A
  hand-off caught by Delete (a keeper batch after Check passed, a review to apply) has already set `judging` or
  `reviewApplying`, so Retry after Restore sends that hand-off's own message, not the session's older one.
- **Delete clears Try it's seeder waiting for a setup,** so Restore's ending of that setup as stopped opens nothing.
- **Pasted images stay with a binned card** (`2026-12-14-pasted-images`): they go with its rows, at Delete for good.
- **The full backend suite under heavy machine load** (load average ~20) timed out git-heavy tests in files this
  change doesn't touch; each passed when run again on its own, and the whole suite passed with `--maxWorkers=4`.
