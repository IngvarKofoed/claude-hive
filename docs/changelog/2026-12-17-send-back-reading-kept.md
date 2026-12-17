# The spec keeper's reading of a Send back is kept as data

Every `feedback` event now carries the keeper's reading, `reading: { reason, points }`, on the Build route and on the
Spec route. Feedback you sent on yourself after a failed read carries `reading: null`. Before, a reading that went
straight to Build lived only as a chat note, so nobody could count the bugs that got past Check. Nothing on the page
changes. Spec: `docs/specs/2026-12-17-keep-the-spec-keeper-s-reading-of-try-it.md`.

## Detail
- **`null` and a missing key differ on purpose:** `null` is feedback you sent on yourself (Back to Build or Back to
  Spec after a failed read); a row with no `reading` key is from before this change. `feedbackReading` in
  `history/feedbackReading.ts` calls them `no-reading` and `not-recorded`, and reads anything malformed as
  `not-recorded`, so neither is ever counted as 0 bugs. It has no caller yet besides its tests.
- **Old rows are not rewritten.** Rejected: backfilling from amendments' points, which would bring back 4 of the 11
  older rounds and leave the 7 Build ones unknown. Rejected: a separate event type or table, since the `feedback` row
  already stands for one Send back.
- **`Amendment.points` stays** and is still written from the same report; the copy on the event is deliberate
  (extends `2026-11-28-try-it-send-back`).
- **The reason is stored as given,** not run through `sentence()` as the chat note's is.
- **Known gap:** a read that succeeds while the move after it fails ("Your feedback couldn't be sent on") loses its
  reading. If you then press Back to Build, the row says `reading: null`. Retry reads again and records a fresh one.
