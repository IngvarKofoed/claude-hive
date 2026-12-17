# Stats page for the check roles

☰ → Stats sets what the reviewer, tester, seeder and blind spec review cost (tokens, ≈ dollars, their turns' time)
against what they caught, with the ≈ dollars per catch and the bugs you still found in Try it, by week or by project.
`GET /api/stats` gives one cell per project and week, worked out from the rows on every GET; the page adds the shown
projects' cells up itself, so the Projects filter needs no fetch. A gap reads "Not recorded", never 0.

## Detail

- Spec: `docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md`. Reuses the Tokens page's price table and
  the way `rowTotals` adds a turn's subagents into its row (`docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md`,
  changelog `2026-11-29-card-token-usage`), and the spec keeper's kept reading of a Send back, `feedbackReading`
  (`2026-12-17-send-back-reading-kept`). An older Send back with no reading counts as read when it opened an amendment
  with points: the amendment's points are its reading.
- **One counting rule for a `Cost`, the Tokens page's:** `turns` counts ended turns, and a session with no turn rows
  that started before its card's first lane visit (or on a card with none) is one turn with neither its time nor its
  tokens recorded, as `tokensView` counts it, so `tokensMissing` and `timeMissing` never pass `turns`. A later session
  with no turn rows counts nothing: the hive opens a tester session before the app starts, and an app-failed round
  never runs a turn. Counting every session with no turns as unrecorded, as first built, made fully recorded weeks
  read "not recorded" and drop out of the costs per catch. Running turns count nowhere until they end. A turn cut off
  by a restart has no time of its own.
- **The review note's wording is pinned:** the blind review's report isn't stored, only its Spec note, so the note moved
  into `spec/reviewNote.ts` with a builder `onReviewEnded` uses and a reader Stats uses. `reviewNote.test.ts` pins the
  lines as stored, written by hand: rewording the builder still has to read every old row. The db finds the notes with
  `GLOB 'The review found*'`, not `LIKE`, which ignores case.
- **A Check spec issue is the tester's** when its where, problem and guess match an entry in any `check` event's
  `tester.issues` on the same card, and the reviewer's otherwise. Issue rows only say `found_in = 'check'`. Two reports of
  the same words on one card would both count as the tester's.
- **Only a round the tester checked counts its bullets.** An app that didn't come up, or a tester that didn't finish,
  stores every bullet as can't-verify for you; those aren't the tester's can't-verifies, and the round counts under
  Didn't run.
- **Weeks are Monday to Sunday in the Mac's local time,** bucketed on the server; `starts` are local dates, so the page
  needs no time zone. A cost goes to its turn's start, a catch to its row's time.
- **Left out:** project chats' tokens (the hive doesn't record them, so the hive's spend is every card session's
  turns), binned cards, and cards deleted for good. A parked card's earlier starts count. Subagents' output tokens are
  still counted low, as on the Tokens page.
- Verified against a copy of the real hive: each project's reviewer tokens and dollars matched the sum of its cards'
  Tokens-page reviewer rows to the cent, and its Fixes and Decisions its review notes. Never run the hive's server on a
  copy of the real database: its startup sweeps the bin and stops card ports, both against the real repos.
