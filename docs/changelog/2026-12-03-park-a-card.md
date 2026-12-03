# Park sends a card back to Ideas and keeps its work on its branch

Park, a lane action from Refine through Try it, stops everything on a card, commits its unfinished work to its branch,
removes the worktree and puts the card back in Ideas as its idea. Start then begins fresh from the latest main on a
new branch (`hive/<slug>-2`), with only the idea. History keeps the earlier start, and Delete removes every branch the
card has had. Built to `docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md`.

## Detail
- **Revisits** `2026-11-27-delete-a-card`: Park's session marks follow Delete's mark-and-stand-down, and Delete now
  removes every branch the card has had, not only its current one. Also `2026-12-01-ideas-that-wait-for-another-card`:
  a parked card's Waits for can be changed again, and ideas that wait for it keep waiting. CONCEPT.md used to say
  moving a parked card forward "rebuilds the worktree"; that is gone.
- **Rejected:** a new card row for each start (URLs, Waits for links, Tokens and History would follow a chain); a start
  number on every per-card table (sturdier, but six migrations); rebuilding the worktree from the kept branch (the old
  code this exists to escape); Park like Delete without waiting (the checkpoint would race the developer's last
  write); other failure shapes (actions on the Park line, a split failure), since reusing each role's stopped path
  leaves nothing half set; a spec copy event at Park instead of git reads (a Build park would stand for a Spec visit
  that ended at sign-off, before the keeper's edits).
- **Naming departure from the spec:** it called both the summary count and the detail list `parks`. `CardDetail`
  extends `CardSummary` and the page spreads every `card.updated` summary over the detail, so the count is
  `CardSummary.parkCount` and the list stays `CardDetail.parks`.
- **Questions:** Park writes "Not answered, the card was parked:" with each open question into the lane's chat before
  the Park line, because How-to-verify's second bullet needs History to show the question and nothing else recorded it.
- **The 30 s cap:** Park waits at most 30 s for stopped turns (`parkWaitMs`). After it, Park goes on: the checkpoint may
  miss later file writes, and the session mark drops that turn's mid-turn writes and its end.
- **Guards while Park runs:** the card keeps its `moving` mark, so messages, Retry, Review, answers, Chat about this,
  Send back, Set up again and the app's Start and Restart are refused, and Stop does nothing. The hive's own starters
  (a hold lift's carry-on, pending retries, a setup still listing files, a tester's run beginning) stand down through
  `gone()`, which counts a card being parked. A setup or Try it app start that was already past its last check before
  the Park compares the card's worktree afterwards and stands down too.
- **Delete takes the chain's old branches too:** a parked card's Waits for can be set again, so a parked idea can end
  up in another card's waiting chain. Deleting that card deletes the idea with it, and the idea's parked branches with
  it, since nothing in the hive could find them once its rows are gone. The Delete question names only the card's own
  old branches; a chain idea is listed by its title.
- **Landing removes the Parks' branches too,** as CONCEPT's Ship promises no branches left behind (the person chose this
  over keeping them for History). A branch git won't delete is a Ship note, and the card still lands. History then shows
  an earlier start's signed-off spec from its sign-off copy, and an unsigned draft, from a start parked in Spec before
  sign-off, as gone.
- **A failed Park ends as Stop:** each stopped role's own stopped handler runs, so the lines and actions are that
  role's (the developer's "The developer was stopped." offers Retry only), after the "Park didn't finish" note.
  Check's tester ends as Stop ends it too: a run Park stopped before its turn began, and a tester that waited for the
  setup, each get "The tester was stopped." with Retry, so the round never lands untested.
- **Known weakness of the time-based cut:** a clock that jumps backwards between Park and the next start would
  misplace rows. Accepted over a start number's six migrations. Nothing of the card is written between Park and Start
  except the idea.
- **Not verified:** a real developer turn that ignores interrupt for 30 s, and a real Tailscale or phone run.
