# Keep the spec keeper's reading of Try it feedback as data

When you press Send back, the spec keeper reads your feedback as points, each a bug or a spec change. Today that
reading is kept as data only when it opens an amendment, as `Amendment.points`. Feedback that goes straight to Build
keeps it only as a chat note in words, so nobody can count the bugs that got past Check. From now on, every `feedback`
event carries the reading itself, `reading: { reason, points }`, on both routes. Feedback you send on yourself after a
failed read carries `reading: null`, and rows from before this change have no `reading` at all, so they read as not
recorded and never as 0 bugs. Nothing on the page changes.

## Outcome

**What you get:**

- Every Send back the spec keeper reads keeps its reading on the card's `feedback` event: the reason, and each point
  with its what, kind (bug or spec) and why. This holds whether the card goes to Build or opens an amendment.
- Feedback you send to Build or Spec yourself after a failed read is marked as having no reading. Send backs from
  before this change read as not recorded.
- One function tells the three apart, so a later Check statistic can count the bugs Check missed without a join
  through amendments.
- The page, Build's chat note and Try it's history look exactly as they do today.

**How to verify:**

- Send back feedback the keeper reads as one bug. The card goes to Build as today, with the same note in Build's chat.
  The card's newest `feedback` row in `hive.db` holds `reading` with the keeper's reason and that one bug point.
- Send back feedback with a spec change and a bug. The card opens an amendment as today. Its `feedback` row holds the
  amendment's id and a `reading` whose points are the amendment's points, in the same order.
- Make the keeper's read fail, then press Back to Build. The new `feedback` row holds `reading: null`. The same goes
  for Back to Spec.
- Open a card with Send backs from before this change. Try it's history and the History page show the same as before,
  and the reader calls those rows not recorded.

These bullets start from a card already in Try it, with a spec keeper whose read can succeed or fail, and from rows
written before this change. The card's own app starts with no data, and no seeder runs for a card with nothing to try,
so a browser can't reach that state. The backend's tests carry each bullet out instead, driving the hive with a
scripted spec keeper.

**Nothing to try:**
The reading is only stored: nothing in the page looks or works differently, so there's nothing to see by hand in Try it.

## Key decisions

- **The reading rides on the `feedback` event** (extends). Both places that write the event, the Build path of
  `sendBackTo` and `amend` in `hive.ts`, add `reading` to the row's data. They write it inside the transaction that
  already moves the card, so the row and the move can't disagree. There's no new event type, table or column: a count
  reads one event type, and each row stays one Send back.
- **`null` means no reading, a missing key means not recorded** (new). `reading: null` is feedback you sent on
  yourself: Back to Build or Back to Spec after a failed read, which reach `feedback()` with a lane. A row without the
  key was written before this change. A reading always has at least one point, since `parseSendBackReport` refuses a
  report with none. So neither "no reading" nor "not recorded" can be counted as 0 bugs by mistake.
- **One reader for the three states** (new). `feedbackReading(data)` in a new `history/feedbackReading.ts` returns
  `read` (with reason and points), `no-reading` or `not-recorded`, and reads anything malformed as not recorded. The
  rule about `null` and a missing key is easy to get wrong, so it's pinned in one tested function now and doesn't have
  to be re-learned by whoever builds the statistic.
- **The amendment keeps its own points** (reuses). `Amendment.points` is still written from the same report, because
  the amendment turn's message and `laneAfterEmptyPlan` read it there. The copy on the event is deliberate. Moving the
  points off the amendment would change `AmendmentInfo` and its old rows, and this card gains nothing from that.
- **Old rows stay as they were written** (reuses). Events aren't rewritten. The 4 Send backs that opened an amendment
  keep their points on the amendment only, and the 7 that went to Build keep their reading only as a chat note.
- **Nothing new reaches the page or a session** (reuses). `history()`, `history/visits.ts`, `askedInTryIt`,
  `earlierCard` and `read_card` pick `text` and `amendment` out of the row by name. So the new key reaches neither the
  page, the reviewer, the keeper nor another card's product owner. Build's note from `readingNote` stays as it is.

## Goals

- Keep the spec keeper's reading of every Send back as data, in one place for both routes.
- Tell three cases apart: read, sent on without a reading, and from before this change.
- Tests cover both routes and the no-reading case.

## Non-goals

- The Check statistic, a stats page, or any count shown anywhere.
- Showing the reading anywhere new: the card page, History, Home or `read_card`.
- Rebuilding the reading of older rounds from their chat notes or from their amendments.
- An id and an outcome for each reviewer bug, or a reason category on the tester's can't-verify bullets.
- Changing how the spec keeper reads feedback (`roles/feedback-reader.md`, `SEND_BACK_SCHEMA`) or how
  `laneAfterSendBack` picks the lane.

## Design

### What the row holds

A `feedback` event's data becomes:

```ts
{
  text: string;                    // your words, as today
  amendment?: string;              // the amendment it opened, as today (Spec route only)
  reading: SendBackReading | null; // new: the keeper's reading, or null when you sent it on yourself
}
```

`SendBackReading` is `{ reason: string; points: SendBackPoint[] }`, the type `sendBackTo` and `amend` already take
inline. It's named once, in `spec/reports.ts` beside `SendBackReport`, and both signatures use it. It stays in the
backend, since the page doesn't read it (`packages/shared/CLAUDE.md`, Only what both sides use). The row gets the
`reason` and the `points` (`what`, `kind`, `why`) exactly as `parseSendBackReport` returned them, in the person's
order, and never the report's `status`. The reason isn't run through `sentence()` the way the chat note's is.

### Where it's written

- **Build route,** `sendBackTo(cardId, "build", text, reading)`: `addEvent(cardId, "feedback", { text, reading })`.
  `reading` is the keeper's reading when `onSendBackEnded` called it, and `null` when `feedback()` did with a lane
  from Back to Build.
- **Spec route,** `amend(cardId, text, reading)`: `addEvent(cardId, "feedback", { text, amendment: id, reading })`, in
  the transaction that also inserts the amendment with `points: reading?.points ?? []`. `reading` is `null` from Back
  to Spec after a failed read.

A pick that's resumed after a restart, or run again with Retry, ends through `onSendBackEnded` like any other, so it
writes its reading the same way. Edit writes no row, as today.

### Reading it back

```ts
export type FeedbackReading =
  | { kind: "read"; reason: string; points: SendBackPoint[] }
  | { kind: "no-reading" }
  | { kind: "not-recorded" };

export function feedbackReading(data: unknown): FeedbackReading;
```

- A `reading` key whose value is `null` is `no-reading`.
- A `reading` with a string `reason` and a non-empty `points` array, where each point has a string `what` and `why`
  and a `kind` of `bug` or `spec`, is `read`.
- Everything else is `not-recorded`: no key, which is every row from before this change, and any malformed value.

There's no caller yet besides the tests. The later Check statistic counts with it, for example the `bug` points of
the `read` rows.

### Docs

The `feedback` entry in `docs/architecture/data-model.md`'s Event row names `amendment` and `reading`, and what a
missing `reading` means. "The pick" in `docs/architecture/spec-keeper-and-review-gate.md` says its reading is kept on
the `feedback` event. The change gets its own changelog entry, which cites `2026-11-28-try-it-send-back`.

## Open questions

- **Q:** A read that succeeds while the move after it fails ("Your feedback couldn't be sent on") loses its reading.
  If you then press Back to Build, the row says `reading: null`. Should the reading be kept on `Card.sendBack` so a
  route you pick afterwards still records it? **Default:** no. The move fails only on a git or worktree error, which
  is rare, and Retry reads again and records a fresh reading.
- **Q:** Should the row also say who picked the lane (`routedBy: "keeper" | "you"`)? **Default:** no. `reading: null`
  already says you did.

## Alternatives considered

- **Backfill old rows from their amendments' points.** This would bring back 4 of the 11 older rounds and leave the 7
  Build ones unknown, so a count would mix two kinds of gaps. Rejected in Refine: old rows read as not recorded.
- **A new `send-back-read` event, or a column on a new table.** That's two places to read for one Send back, and a row
  that could be written without its move. Rejected: the `feedback` row already stands for one Send back.
- **Store the reading only on the event and drop `Amendment.points`.** This would change `AmendmentInfo`, the
  amendment turn's message and `laneAfterEmptyPlan`, plus the old amendment rows. Rejected: out of scope, and nothing
  here needs it.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Two `addEvent` calls and a named type in `hive.ts` and `spec/reports.ts`, one small
  reader module, its tests and assertions in `sendback.test.ts`, two architecture docs and a changelog entry. Every
  decision is settled here, everything is on one code path, and no chunk is big enough to hand off.

## Amendments

- 2026-12-17: How to verify now says its bullets start from a card in Try it with a spec keeper that can read or fail, and that the backend's tests carry them out with a scripted keeper. The card's app starts empty and no seeder runs for a card with nothing to try, so Check's tester couldn't reach that state in a browser.
