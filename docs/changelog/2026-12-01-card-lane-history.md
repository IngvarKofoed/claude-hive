# A card's History page lists every lane visit, with times

☰ → History on every card lists each lane visit oldest first, with when it came in, left and how long it stayed, what
sent it back, and, opened, only that visit's chat and what it produced. A Check round the lane strip can't reach after
a send-back is reachable here. Every sign-off now stores a `spec` event with the spec's path and text, so a Done card
keeps every version it signed off. Spec: `docs/specs/2026-12-01-a-card-s-lane-history-with-times.md`.

## Detail
- Built from rows the hive already stores (`history/visits.ts`, `visitHistory()`, pure like `tokensView()`): a row
  joins the latest visit to its lane that entered at or before it. Rejected matching by time alone: the plan's event
  is written after the move to Build and sign-off's note after the move to Plan, so they'd land in the next visit.
- The spec copy is an event, not a `lane_visits` column: the visit closes inside `HiveDb.updateCard`, which can't read
  the worktree. It's written in the same transaction as the move to Plan; a keeper edit after sign-off gets none.
- Rejected reading every spec version from git at Done: Ship deletes the branch while landing. A Spec visit with no
  copy (anything before this change) is read from the branch with `git.fileBefore`, at the visit's end, and kept in
  memory per card. Once the card has landed it is gone, and the page points at the spec's path on main: a read kept
  from before the landing is dropped, so the same hive run never shows a deleted branch's commit. A card that hasn't
  landed but whose version can't be read (its branch is missing, no commit is that old, or git failed) says only that
  the hive kept no copy and the branch couldn't give it, and points at nothing on main.
- Older cards are told apart by a first visit that isn't Ideas (`insertCard` always opens Ideas;
  `2026-11-29-card-token-usage` added visits). Known gap: an idea that waited in Ideas from before 29 Nov and was
  started later shows its first visit as "Came in before …" and "Stayed at least …", though its time is exact.
- Rows older than every visit to their lane go to that lane's first visit (a project chat's copy keeps the chat's
  times); on an older card they go to the lane's unrecorded entry, except in the backfilled lane, whose earlier
  visits fold into the backfilled one.
- A send-back's cause is derived from the earlier visit's rows, never stored. Only `bugs` (Check's last round) and
  `feedback` (Try it) are structured; everything else is `other`, "From Ship", with that visit's last chat line.
  Rejected parsing reasons such as "a conflict with main" out of the hive's prose.
- The Tokens page's rounds carry `id="<lane>-<n>"` (`-before` for the unrecorded round) and scroll to the URL's hash
  once loaded. `minutesText` reads days past 24 h ("1 d 2 h"), on the Tokens page too.
- Sessions with no turn rows (from before turns were recorded) are listed on their lane's unrecorded entry without
  turn numbers. Turns with no `visitId` in the backfilled visit's lane are shown in that visit, while the Tokens page
  keeps them in its `-before` round.
- A lane with more than one recorded visit numbers every visit, "· 1st time" included, as the spec's Design and the
  mockup word it; a lane visited once shows its name alone. A landed card gets no badge, as on the board, though the
  mockup drew "✓ landed"; its Done visit's chip reads "Landed … ago".
- Verified in Chromium on a seeded scratch database (port 5220), light and dark: a card sent back by Check, an older
  card whose unrecorded Spec read from a real branch, and a landed card's Spec copy; the Tokens link landed on its
  round. Not verified against a real older card's data: those cases are covered by tests that delete a card's visits
  and run the startup backfill again.
