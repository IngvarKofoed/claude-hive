# A card's lane history, with times

A card page shows only where a card is now. Once Check sends a card back to Build, the lane strip can't reach Check's
rounds any more, and nothing says when the card entered or left a lane. The hive has recorded every lane visit with its
times since the Tokens page (`LaneVisit`), but nothing shows them. This adds a **History** page to the card's ☰ menu,
beside Sessions and Tokens. It lists every visit oldest first, with its times and what sent it back. Each visit opens,
read-only, on only what that visit produced. Visits are built from rows the hive already stores, each matched to its
visit by lane and time. The one new thing the hive records is a copy of the spec at every sign-off, so a Done card
keeps every version. The look is the approved mockup, `docs/mockups/lane-history-for-cards-5587e2/history.html` and
`card.html`.

## Outcome

**What you get:**

- ☰ → **History** on every card. It lists every lane visit, oldest first and grouped by day, each with when the card
  came in, when it left and how long it stayed. The visit the card is in now sits at the bottom with its badge.
- A visit that came from a send-back says what sent it ("↩ From Check: 2 bugs", "↩ From Try it: your feedback") and
  shows its Amendment chip.
- A visit opens on only its own chat and what it produced, read-only, with links to its sessions and to its round on
  the Tokens page. A Spec visit shows the spec as that visit left it.
- An older card says what wasn't recorded ("Times not recorded", "Came in before …") and never shows a made-up time.
  Its Spec shows "From git" while its branch exists, and says it's gone once the card has landed.

**How to verify:**

- Take a card through Check with a bug, so it goes Build → Check → Build → Check. History lists Build, then Check, then
  Build "2nd time" with "↩ From Check: 1 bug", then Check "2nd time", each with its times. Opening the first Check
  shows round 1's bug and only round 1's chat. Opening Build 2nd time shows that bug under "Sent back from Check".
- Send a card back from Try it with a spec change. Spec "2nd time" carries the Amendment 1 chip and "↩ From Try it:
  your feedback". The first Spec visit shows the spec as you signed it off, without the amendment's line, and the second
  shows it with that line. After the card lands, both still show, marked "The hive's copy".
- In an open visit, the Tokens link opens the Tokens page scrolled to that lane's round, and a session's name opens
  that session's feed.
- Open a card that began before visits were recorded (before 29 Nov 2026). Its early lanes say "Times not recorded",
  and its first recorded visit says "Came in before …". Its Spec says "From git" with a commit while the branch exists,
  and "This version of the spec is gone" on a landed card.

## Key decisions

- **A page beside Sessions and Tokens** (reuses). `/cards/:id/history` and `/cards/:id/history/:visitId`, reached as
  the first item of the card's ☰ (`CardMenu.tsx`). It has the Sessions page's layout: the list on the left and the open
  visit on the right. The lane strip's look-back (`PastLaneView`) stays as it is.
- **One read-only endpoint, built by a pure function** (extends). `GET /api/cards/:id/visits` answers `CardVisits`,
  built by `visitHistory()` in a new `backend/src/history/visits.ts` from visits, events, sessions, turns and
  amendments. It's the same shape as `tokensView()` beside the Tokens page. Nothing new is stored except the spec copy.
- **Rows join visits by lane, then by time** (new). Every row has a lane: a chat line carries its own, and each
  artifact type has one. A row belongs to the latest visit to its lane that entered at or before it. Matching by time
  alone would misplace rows: the plan's event is written after the card moves to Build, and sign-off's note after it
  moves to Plan.
- **A copy of the spec at every sign-off** (new). `Hive.signoff` writes a `spec` event `{ path, text }` together with
  the move to Plan. Every sign-off goes through it: yours, Review & sign off, Send & sign off, and an amendment's own.
  Today sign-off is the only way out of Spec, since Park and Drop aren't built.
- **Older Spec visits read git by time** (extends). A Spec visit with no copy reads the spec at the last commit on the
  card's branch that touched it before the visit ended, through a new git `fileBefore()`. This works only while the
  branch exists and the card hasn't landed. Otherwise the visit says the version is gone and points at the spec's path
  on main.
- **Older cards are recognised from their visit rows** (reuses). `insertCard` always opens an Ideas visit, so a card
  whose first visit isn't Ideas began before visits were recorded. That first visit is the one `backfillVisits` opened
  at startup. No new column is needed.
- **The cause of a send-back is derived, not stored** (new). A visit is a send-back when the visit before it is in a
  later lane, in board order. What sent it back is read from that earlier visit's own rows. This way the visits
  already recorded get causes too.
- **The Tokens page gets round anchors** (extends). Each round gets an `id`, and the page scrolls to the URL's hash
  once it has loaded, so a visit can link to its round.

## Goals

- See the path a card took through the lanes, with real times, especially after a send-back.
- Reach what any one visit produced, including a Check round that the lane strip can no longer reach.
- Keep every spec version a Done card went through.

## Non-goals

- Changing the lane strip's look-back.
- The Lane page: one lane's history across all cards.
- Totals per lane, charts, or comparisons across cards.
- Copies of other artifacts: the brief, plan, build, Check and feedback rows are already kept as events.
- Mockup versions, comments and the picked screenshot: none of these is built yet. A Mockup visit shows today's Mockup
  look-back.

## Design

### What a visit holds

`CardVisits` (in `packages/shared`) is `{ visits: VisitEntry[] }`, oldest first. Each entry has:

- `id`: the visit's id, or `before-<lane>` for an entry from before visits were recorded.
- `lane` and `n`: the visit's own `n`, its round on the Tokens page; null before recording.
- `times`, one of three:
  - `recorded`, with `enteredAt` and `leftAt` (null while the card is there);
  - `since-recording`, for the backfilled first visit: the card came in before `enteredAt`;
  - `unrecorded`.
- `amendment` (its number, or null) and `cause` (below).
- `sessions`: each session with turns in the visit, with its role, its label and the visit's first and last turn
  numbers. A turn's `visitId` decides this. A turn that rides in another role's session keeps its label, such as
  "Spec keeper · batch".
- `chat`: the visit's chat lines.
- `artifact`: what the visit produced, below.

### Matching rows to visits

These rows already exist, each with a lane:

| Row | Lane |
| --- | --- |
| `chat`, `error` events | the lane in their data |
| `brief` | Refine |
| `spec` (new) | Spec |
| `plan` | Plan |
| `build` | Build |
| `check` | Check |
| `feedback`, `accept` | Try it |
| `landed` | Ship |
| `judged` | by its `kind`: `blocking` to Build, `send-back` to Try it, the rest (`batch`, `as-built`, `answers`) to Check |

`setup` rows aren't shown. Setup runs in the background beside the lanes and produces nothing a visit made.

A row goes to the latest visit to its lane that entered at or before it. A row older than every visit to its lane goes
to that lane's first visit. A project chat's copy keeps the chat's own older times, and a note can be written just
before a lane change. There is one exception: on a card that began before recording, the row goes to the lane's
unrecorded entry instead, unless that first visit is the backfilled one.

### Older cards

A card whose first visit isn't Ideas, or which has no visits at all, began before visits were recorded. It gets one
`unrecorded` entry per lane it passed before its first recorded visit:

- every lane before that visit's lane in board order, leaving out Mockup when `card.mockup` is null, as `skippedLanes`
  does;
- any other lane that holds rows no visit claims.

These entries come first, in board order, under a "Before visits were recorded" heading. Each one holds all of its
lane's unclaimed rows and says so: "Visits weren't recorded yet when the card was here, so this shows everything Spec
wrote, from every visit." Its sessions are that lane's sessions with turns that have no `visitId`.

A card with no visits (in Done or Ideas from before recording) lists its current lane last, also unrecorded.

This has one accepted gap. An idea that waited in Ideas from before 29 Nov and was started later has a first visit
that isn't Ideas: a Refine visit with an exact time. It still shows as "Came in before …" and "Stayed at least …".

### What sent it back

A visit is a send-back when the visit before it is in a later lane in board order: Check, Try it or Ship to Build, any
lane to Spec, or Ship to Try it. `cause` is `{ from, kind, short, detail }`, read from that earlier visit's rows:

- **`bugs`:** the earlier visit is Check, and its last `check` round has bugs. Short: "From Check: 2 bugs". Detail:
  the round number and its bugs.
- **`feedback`:** the earlier visit is Try it, and it has a `feedback` row. Short: "From Try it: your feedback".
  Detail: your words, and when they opened an amendment, how the keeper read them (`AmendmentView`).
- **`other`:** anything else, such as keeper fixes, Ship's conflict or failed test, Back to Spec, Back to Build or
  Back to Try it. Short: "From Ship". Detail: the earlier visit's last chat line, the hive's note or error line that
  said why. For example: "Back to Build: Landing on main stopped on conflicts with origin/main in …".

The mockup's "From Ship: a conflict with main" becomes "From Ship" here, with Ship's own line under it. The hive writes
no structured reason for these moves, and reading one out of prose isn't worth it.

### What each lane's visit produced

| Lane | `artifact` |
| --- | --- |
| Ideas | The idea, its title and text; its chat is the project chat's copy |
| Refine | The visit's last `brief`, or `card.brief` for a card with no brief rows |
| Mockup | The card's mockup, as `MockupLookBack` shows it today |
| Spec | The spec, with where it came from (below) |
| Plan | The visit's plan, or none for a blocked one |
| Build | The visit's build rounds, usually one; the files changed only on the card's newest, as the look-back does; then the spec keeper's judgment of a blocked build in the visit |
| Check | The visit's rounds, each with its bugs and spec issues; then the spec keeper's judgments made in the visit, each with its verdict, level and reason beside the issue it judged |
| Try it | Your feedback, each with the amendment it opened, and "Accepted" |
| Ship | What landed in the visit, or nothing: its chat says why |
| Done | The landed commit |

The visit the card is in now shows what it has written so far, read-only. With no artifact yet, it says "Nothing
finished yet. What Build is producing shows on the card." and links to the card. It never reads the live worktree,
and it shows no activity line or streaming text: the card page has those.

### The spec of a Spec visit

`artifact.spec` is `{ source, text, at, commit }`. `source` is one of:

- **`copy`:** the visit's `spec` row. "The hive's copy: the spec as it stood when this visit ended, at Mon 30 Nov
  13:02." On a landed card it adds: "The card's branch went when it landed, so this copy is the only one."
- **`git`:** no copy, and the branch is still there. `fileBefore(project.path, card.branch, specPath, before)` runs
  `git log -1 --format=%H%x09%cI --before=<before> <branch> -- <path>` in the project's folder, then `fileAt`. For a
  recorded visit, `before` is its `leftAt`: sign-off commits the spec just before the move, so that commit is found.
  For an unrecorded entry, `before` is the first recorded visit's `enteredAt`. Results are kept in memory per card and
  visit, as `landedSpecs` keeps landed specs: a branch's past doesn't change. Shown as "From git: 9c41e0b, the spec as
  committed 28 Nov 16:12."
- **`gone`:** no copy, and the card has landed, or its branch is missing, or git finds no commit. "This version of the
  spec is gone. The hive kept no copy yet when the card was in Spec, and the card's branch went when it landed. The
  spec as it landed is on main: `docs/specs/…`."

**The copy.** In `Hive.signoff`, after the spec commit, the mockup delete and the amendment's diff, the hive reads the
spec from disk and writes `addEvent(cardId, "spec", { path, text })` in one transaction with the `updateCard` that moves
the card. A sign-off refused earlier leaves no copy, and a retried one writes exactly one. The keeper's edits after
sign-off get no copy: they're in the spec's `## Amendments` and on the branch.

### The page

The look follows the mockup's `history.html`:

- **The top:** a back link to the card, "History", a one-line subtitle, and a summary line: "15 visits · since Mon
  30 Nov 08:50 · sent back 3 times · in Try it now". For a landed card it ends "landed Tue 1 Dec 10:24", and for an older
  card it says "the first 4 from before the hive recorded visits".
- **The list:** a timeline with a day heading over each day's visits. Each row has the lane, the Amendment chip, the
  "↩" cause line, and a time line. When the lane has more than one recorded visit, every one of them is numbered
  ("· 1st time", "· 2nd time"), as the mockup shows; a lane visited once shows its name alone. The time line reads:
  - "09:12 – 10:00 · 48 min";
  - "Since 17:42 · 2 h so far";
  - "In before 14:02 · left 14:40";
  - "Times not recorded".

  The visit the card is in now has the card's badge, as the board shows it. A landed card has none, as on the board and
  the card page, so its Done visit has no "✓ landed" badge: the summary line and the visit's "Landed … ago" chip say
  when it landed.
- **The open visit:**
  - A heading with ← Earlier and Later →.
  - Chips with the times: "Came in Mon 30 Nov 09:12", "Left 10:00", "Stayed 48 min" or "Here 2 h so far". An
    older card's visits get "Came in before …, when the hive started recording visits" and "Stayed at least …".
  - The Sessions and Tokens line. Each session name links to `/cards/:id/sessions/:sessionId`, with "turns 3–4" as
    plain text. Tokens links to `/cards/:id/tokens#<lane>-<n>` with the round's dollars, or `#<lane>-before` for an
    unrecorded entry. Ideas and Done say "Nothing used".
  - "Sent back from Check" with the cause's detail, when there is one.
  - Two columns: the chat (`PastChat`) titled as the look-back titles it (Product owner, Planner, …), and the artifact.
- **Which visit opens:** the one the URL names, or else the newest visit the card has left, or its only visit. An id
  that isn't there falls back the same way.
- **Durations:** `minutesText` in `tokenWords.ts` gains days past 24 hours ("1 d 2 h"). The Tokens page's round times
  read the same.
- **Read-only:** the page is built only from display components: `PastChat`, `IdeaView`, `BriefPanel`,
  `MockupLookBack`, `PlanView`, `BuildRoundView`, `CheckView`, `AmendmentView`, `DonePanel`, and the spec through
  `SpecView`. `SpecView`'s prop narrows to the spec's path and text, which is all it reads. Nothing on the page can
  press a lane action.
- **Live:** the page fetches `api.visits(id)` and `api.tokens(id)`, and fetches them again on `card.updated`,
  `chat.message`, `turn.started`, `turn.ended` and `tokens.updated` for the card. It uses the Tokens page's
  one-at-a-time loader, so a burst of events causes one fetch at a time.
- **The ☰ menu:** History comes first, with the note "Every lane it's been in, with times". It shows on every card,
  including one with no sessions, which today lists only Delete card.

### Docs

The same change updates the docs:

- **`CONCEPT.md`:** the card's ☰ menu, and History and Done.
- **`ARCHITECTURE.md`:**
  - the pages list;
  - the API list, with `GET /api/cards/:id/visits`;
  - the Event table's types, adding `spec`;
  - the `LaneVisit` row: older cards are recognised by a first visit that isn't Ideas.

## Open questions

- **Q:** Should a send-back's cause be stored when the card moves, so every kind gets a short line like "From Ship: a
  conflict with main"? **Default:** no. Deriving it covers the visits already recorded, and `other` shows the lane's
  own words.
- **Q:** Should the Spec visit the card is in now show the live spec from the worktree? **Default:** no. It says
  "Nothing finished yet" and links to the card, where the spec is live with its review bar.
- **Q:** Should a session link jump to the visit's first turn in the feed? **Default:** no. It opens the session, and
  the turn numbers beside it say where to look. A turn anchor on the Sessions page can come later.

## Alternatives considered

- **The copy as a column on `lane_visits`.** The visit closes inside `HiveDb.updateCard`, which can't read the worktree,
  and every one of its callers would have to pass the text. An event row is written beside the move instead. It follows
  `brief`, which already keeps every version.
- **Rows matched to visits by time alone.** This is wrong for rows written just after a move, such as the plan and
  sign-off's note, which would land in the next lane's visit.
- **Reading every spec version from git at Done.** Ship deletes the branch while landing, and the copy is a few kB per
  sign-off.
- **Telling a backfilled visit apart by rows older than its start, or by a marker stored from now on.** Rejected in
  review: the gap for ideas started after 29 Nov is accepted as it is.
- **Growing the lane strip's look-back into the history.** The brief keeps it as it is, and a look-back per lane can't
  show the same lane twice.

## Implementation strategy

*Not part of the design: a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead writes `CardVisits` in `packages/shared` first. Then it builds the
  backend: `history/visits.ts` (the matching, older cards and causes), the route, the copy in `Hive.signoff`, git's
  `fileBefore`, the docs and the changelog entry. Once the types are written, a subagent builds the frontend in
  parallel against them and the mockup: `pages/History.tsx` and its CSS module, the routes in `main.tsx`,
  `api.visits`, the ☰ item in `CardMenu.tsx`, the Tokens round anchors, `minutesText`'s days and `SpecView`'s narrower
  prop.
- **Opus 5.5 lead, Sonnet 5.5 for the frontend.** The matching rules and the older-card cases are the `(new)`
  decisions to interpret. The page transcribes a settled type and an approved mockup.

## Amendments

- 2026-12-01: Every visit of a lane visited more than once is numbered, "1st time" included. The Design's wording allowed two readings, and the approved mockup numbers the first visit too.
- 2026-12-01: A landed card's Done visit has no badge; the summary line and its "Landed … ago" chip say when it landed. The hive gives a landed card no badge anywhere, and the mockup's "✓ landed" isn't one of the board's badges.
