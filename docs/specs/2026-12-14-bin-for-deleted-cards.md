# Bin for deleted cards

Delete card stops being final. Today it stops the card, removes its worktree and every branch it has had, and erases
its rows at once (`Hive.deleteCard` → `deleteCardNow`). With this change, Delete stops the card as the Stop button
does and puts it in a bin for one hour, together with the ideas that wait for it. Nothing of it runs there, and its
worktree, branches, ports and rows stay as they were. A short line under the board offers Undo, and a Bin page behind
the header's ☰ lists what's there, with Restore and Delete for good. When the hour is up, the hive runs today's delete
on it. The bin is a stamp on the card row, so it survives a restart.

## Outcome

**What you get:**

- Delete, from a Board tile, the card's ☰ or the Ideas page, still asks first. The question now says the card goes to
  the bin for an hour. Once you confirm, the card leaves the Board, Home and the Ideas page, and a line appears:
  "“Title” is in the bin until 15:58", with Undo, Open the bin and ×.
- A **Bin** item at the end of the header's ☰, showing a count. It opens a page listing every card deleted in the last
  hour: its project, the lane it left, the minutes left, whose turn Delete stopped, and the ideas that went with it.
  Each card has Restore and Delete for good, and the page has Empty the bin.
- Restore, or Undo, brings the card back to the lane it left, with its chats, brief, spec, history and the ideas that
  went with it. Nothing it was running starts again by itself: a turn Delete cut off ends as Stop leaves it, with its
  role's stopped line and Retry wherever Stop gives one.
- An hour after Delete, the hive deletes the card for good, as Delete does today. This also happens across a restart.

**How to verify:**

- Delete a card in Build while the developer is working. Its tile disappears and the Undo line appears. Its worktree
  folder and `hive/<card>` branch are still on disk, and nothing listens on its ports. Press Undo: the card is back in
  Build, ● needs you as after Stop, with "The developer was stopped." and Retry. Retry runs the developer in the same
  session.
- Delete a card that ideas wait for. The question lists those ideas, and they disappear from the Ideas page with the
  card. On the Bin page they show under the card, and Restore brings all of them back.
- Delete a card, restart the hive, and open the Bin page. The card is still there with the same "goes for good" time,
  and nothing of it ran at startup. Once that time passes, the card disappears from the bin, and its worktree,
  branches and rows are gone.
- Use Delete for good on one entry, then Empty the bin with the rest. Delete for good's confirm names the card and its
  branch; Empty the bin's says how many cards and ideas go, with their worktrees, branches and history. Afterwards the
  bin is empty and the ☰ shows no count.

## Key decisions

- **The bin is a stamp on the card row** (new). A new `binned` column (JSON) holds `{ at, with, stopped }`. It's set on
  the card and on each idea that goes with it (`with` = the card's id). Rows, worktree, branches and the port block
  are kept. `HiveDb.listCards()` and `getCard()` leave stamped cards out by default. Only the bin's own code passes
  `{ binned: true }`: the Bin page, Restore, the hour, a project's removal and the port allocator. About 80 readers
  list or look up cards, and any one that's forgotten treats a binned card as deleted. That's the safe direction,
  and it's what Delete did before this change.
- **Delete to the bin is Stop, then the stamp** (reuses). Delete runs `Hive.stop`. It also stops what Stop leaves
  running, as Park's step 2 does: a background setup, the app, what listens on the card's ports, and the spec watch.
  Then it waits for the stopped turns to end, at most Park's 30 s (`PARK_WAIT_MS`), and stamps. Each turn ends through
  its role's own stopped handler, so the card already carries the line and Retry that Stop would leave. Restore needs
  no Retry logic of its own.
- **Gone from the page at the press** (extends). A `binning` mark is set in the same tick as the press, as today's
  `deleting` mark is. Home, the Board, the Ideas page, waiting chains and `emitCard` leave the card out from then on,
  `card.deleted` goes out at once, and lane actions and messages are refused. Nothing new starts for the card while it
  carries the mark: `startTurn` and the background starters treat it as gone. Only the ends of turns already running
  go through, as stopped ends, which is how they still write their lines.
- **Binned whatever happens** (reuses). Stopping is best effort: a step that fails is logged, and the stamp runs in a
  `finally`, as today's Delete deletes the card anyway. Restore's cut-off line covers whatever didn't stop cleanly.
- **Restore starts nothing** (extends). Try it's app stays stopped, as after your own Stop (`appStopped`). A queued
  card has left Ship's queue, as Leave the queue does. A setup isn't run again. A card left ▶ working with no turn
  running gets "The last turn was cut off when the card was deleted. Retry carries on.", built the way
  `restoreAfterFailedRemoval` builds its line. Nothing is resumed.
- **Delete for good is today's delete** (reuses). The Bin page's Delete for good, Empty the bin, the hour and a
  project's removal all run `deleteCardNow` on the card and its ideas: git, rows and memory, with `left` for what git
  refused.
- **`DELETE /api/cards/:id` now bins** (breaking). It answers `{ entry: BinEntry }` instead of `{ left }`, so its three
  callers change: the tile, the card page and the Ideas page. New `/api/bin` routes, and a `bin.updated` event.
- **The tester's set-aside data is put back, not dropped** (diverges). Today's Delete throws the copy away because the
  worktree goes. The bin keeps the worktree, so the run ends as Stop ends it and the data goes back first.
- **Refused while bringing in main** (diverges). Delete is refused while a start brings in main, with Stop's and Park's
  words (`bringingInMain(lane, "Delete")`). Today's Delete went ahead and let the start stand down, which would leave
  a restored card in Build with nothing running.

## Goals

- A deleted card can be brought back, whole, for an hour.
- Delete stays one press after its question. The bin costs nothing while it waits.

## Non-goals

- Removing a project, which still deletes its cards for good, binned ones included.
- Deleted project chats, a setting for the hour, and getting a card back after the hour.
- Showing the time in the bin on History or Tokens.

## Design

### Delete

`Hive.deleteCard(cardId, also)` keeps today's refusals: no such card, landing, moving, pressing, a chain that
changed, and an idea in the chain that's moving. It adds Stop's refusal while bringing in main. Then:

1. **Mark.** In one tick, `binning` gets the card and its chain, the ideas `waitingChain` finds. `card.deleted` goes out
   for each of them, and `bin.updated` follows once the stamp is set. From here on, emits for these cards are held back
   from the page, until Restore. Nothing new starts for them either. `startTurn` refuses, and these starters stand
   down as for a card that's gone: a setup's end starting Build or the tester, a limit lift's carry-on, pending
   retries, Try it's app start, and the hand-offs between roles. A turn that ends by itself just before its interrupt
   ends as a stopped turn and moves nothing. The one starter that leaves a line is the developer's: a Build that waited
   for a setup Delete stopped writes "The developer was stopped." with Retry, which starts it afresh after a Restore.
2. **Stop.** Run `stop(cardId)`: running turns, an API wait (ended as Stop ends a wait), the tester's run, the seeder,
   and setup marks. Also interrupt a background setup turn with `stopping`. Drop the card's pending retries, as Delete
   does today. Take a queued card out of Ship's queue with Leave the queue's steps. Record the roles whose turns ran or
   waited, for the bin's `stopped`.
3. **Wait** for those turns to end, at most 30 s. Then end a tester's run and put its data back (`endTesterRun`,
   `putBacks`). Clear the app with `appStopped: true`, stop listeners on the card's ports from inside its worktree,
   unwatch the spec, and clear setup's timer.
4. **Stamp** `binned` on the card and its chain in one transaction, clear `binning`, and start the entry's timer.
   Answer `{ entry }`.

Steps 2 and 3 are best effort. Each step that throws (an `interrupt`, `endTesterRun`, the put back, the app or the
ports) is logged, and the rest go on. The stamp runs in a `finally`, so a card that left the page always gets a bin
entry. A restart before the stamp leaves the card where it was, unbinned, and startup recovery treats it as any cut-off
card. The window is a few seconds, and Delete can be pressed again.

A turn still running after the 30 s keeps `stopping`. Its end, whenever it comes, stands down as a deleted card's
turn end does (`standDown`), because the card is stamped by then. Restore's cut-off line covers it.

The ideas' rows run nothing, so the chain is only marked and stamped. A Done card's ideas don't go with it, as today:
they're ready.

### What sees a binned card

| Reader | Binned card |
| --- | --- |
| Board, Home (`forYou`), Ideas page, In progress, Projects counts, New idea's Waits for picker, waiting chains, limit counts, notifier | Left out (`listCards` default) |
| Card routes (`r.use` guard), card page | 404 "This card is in the bin." The card page shows that, with a link to the Bin |
| `gone()`, every background starter | Gone, through `getCard` |
| A late turn end | Stands down, as for a deleted card |
| Port allocator (`assignPort`) | Counted: its ports stay reserved for Restore |
| `removeProject` and its question's counts | Included: deleted for good |
| Startup recovery | Passed by. Its sessions' `turn_running` is cleared with no line, as for a parked card's lingering session. Nothing is resumed, no app starts, and no seeder line is written |

### The hour

Each entry goes at `binned.at` + 1 hour (`BIN_HOUR_MS` in `shared/`). The backend keeps one `setTimeout` per entry,
set at the stamp and set again at startup. At startup, entries whose time has passed go once `recoverAfterRestart` is
done. Going runs `deleteCardNow(card, ideas)`, with the ideas listed below. A `left` from the hour has no page to show
on, so it goes to the hive's log. Restore and Delete for good clear the timer.

The ideas that go for good with a card are its entry's ideas, plus any binned idea that waits for it, directly or
through other ideas. An idea binned on its own can wait for a card deleted later, and without this rule it would come
back pointing at a card that isn't there. `WaitLink` reads a missing card as "landed", so that idea would wrongly
read as ready.

### Restore

`POST /api/bin/:id/restore`, for Undo and the Bin page's Restore. It's refused with 404 "It's gone for good." once the
hour or Delete for good has started, and while the card's project is being removed. An idea whose Waits for card is
itself in the bin is refused with 409 "Restore “B” first: this idea waits for it."

Restore clears `binned` on the card and its entry's ideas in one transaction. It watches the spec again if the card
is in Spec. It gives the cut-off line to a card that reads ▶ working with no turn running, the way
`restoreAfterFailedRemoval` does for a project's removal that failed. First, a setup still marked running with no turn
ends as stopped, and Build doesn't go on from it. A seeder marked running with no turn (its run never reached its turn,
or its turn outlived Delete's wait) ends as "didn't finish" with "The seeder was stopped." and its own Retry, plus Move
on in Check, and its app doesn't start. Each session still marked `turn_running` with no live turn gets that mark
cleared. Then, unless a turn runs or the seeder's line was just written, the card gets `addError(lane, "The last turn
was cut off when the card was deleted. Retry carries on.", ["retry"])` when a session was cut off, when it reads ▶
working with no line offering a way on, or when it's in Plan, Build or Check with nothing running, nothing to answer,
no pause and no line offering a way on. Try it and Ideas never get this line: Try it's Retry is the seeder's, and an
idea runs nothing. A card that read ▶ working turns ● needs you. That covers a turn that outlived the 30 s, a step that
failed, a report handled just as Delete came, and a restart while the card was in the bin. Restore doesn't reuse
`recoverAfterRestart`, which resumes cut-off turns in Plan, Build and Check and for the keeper. Then it emits `card.updated`
for each restored card and for the card it waits for, plus `bin.updated`, and answers the restored summaries. The
Board, Home and the Ideas page already upsert on `card.updated`, so the tiles come back with no new code there.

### API and events

- `DELETE /api/cards/:id?also=…` → `{ entry: BinEntry }`.
- `GET /api/bin` → `BinEntry[]`, newest first.
- `POST /api/bin/:id/restore` → `{ restored: CardSummary[] }`.
- `DELETE /api/bin/:id` and `DELETE /api/bin` → `{ left: string[] }`.
- `bin.updated { count }` is sent after every stamp, Restore, Delete for good and hour.

`BinEntry` (shared) is `{ card: { id, projectId, title, lane, branch }, binnedAt, goesAt, stopped: string[], ideas:
{ id, title }[] }`. `stopped` holds role words such as "developer".

### The page

- **Delete's questions** (`components/deleteText.ts`) keep today's variants and their parked-branch wording, but each
  one now says where the card goes:
  - An idea: "Delete this idea? It goes to the bin for an hour, where you can restore it."
  - A Done card: "Delete this card's history? It goes to the bin for an hour, where you can restore it. Its commit on
    main stays."
  - A tile: "Delete this card? It goes to the bin for an hour, where you can restore it. Then it's deleted for good."
    On a ▶ working card the question stays first and its second sentence becomes "Its turn stops, and it goes to the
    bin for an hour, where you can restore it."
  - The card page: "Delete this card? It goes to the bin for an hour, where you can restore it.", followed by "After
    that, its worktree and the branch … are removed and its history is deleted: work that isn't on main is lost."
  - The chain: "This idea waits for it, and goes to the bin with it:" or "These N ideas wait for it, and go to the bin
    with it:".
  - The card's ☰ Delete card has the note "To the bin for an hour".
- **The Undo line** (`components/BinnedLine.tsx`, new) is shown on the Board and the Ideas page, where their error line
  sits. It reads "“Title” is in the bin until 15:58.", or "“Title” and the idea that waits for it are…", with **Undo**,
  **Open the bin** and ×.
  - The page that deleted the card shows it. Delete card on the card page goes to `/board` and hands the entry over in
    the location state.
  - One line at a time: a newer Delete replaces it. It goes on ×, on leaving the page, and once its card is restored or
    gone (`bin.updated`). An Undo that's refused shows its error in the line.
- **The Bin page** (`pages/Bin.tsx`, route `/bin`, new):
  - The header: "Bin", the subtitle "A card you delete stays here for an hour. Then the hive deletes it for good: its
    worktree, branches and history.", and **Empty the bin**, greyed when the bin is empty.
  - One entry per card, newest first. Each shows the project's dot and name, and the lane it left with its lane strip
    ("Idea" for an idea). It has a "N min left" badge whose title is the time it goes, the title, and "Deleted at 14:58
    · goes for good at 15:58". When Delete stopped a turn: "Delete stopped the developer's turn.", then what the card
    waits for once restored. In Plan, Build, Check, Try it and Ship, and for the spec keeper, that's "Restored, it waits
    for you to Retry." In Refine and Mockup it's "Restored, it waits for your reply.", since a stopped chat turn leaves
    the chat as Stop does, with no Retry. For the other Spec turns (a chat reply, a review, an amendment), whose
    stopped ends differ, nothing more is said. It lists "With it, the idea that waits for it:" and the ideas. Its
    actions are **Restore** (primary) and **Delete for good**.
  - Delete for good and Empty the bin each ask in an inline confirm, in Delete's warning style. Their questions name
    what goes: the branch and "Work that isn't on main is lost.", or for Empty the bin the count of cards and ideas. A
    `left` shows as the card page shows it today: "Deleted. Left behind, to clean up by hand:".
  - After a Restore, a status line says "“Title” is back in Build, stopped, with Retry. Open it". The ", stopped, with
    Retry" part shows only where the entry said it waits for you to Retry. When empty: "The bin is empty. A card you
    delete stays here for an hour."
  - The minutes tick once a minute, and the list refetches on `bin.updated`. It shows every project, whatever the
    Projects filter says, as the Ideas page does.
- **The header's ☰** (`components/HeaderMenu.tsx`) gets **Bin** as its last item, with the note "Cards deleted in the
  last hour" and the count when there is one, in the phone's sheet too. The count comes from `GET /api/bin` on load
  and from `bin.updated` after that.

### Docs

CONCEPT.md's Worktrees ("Deleting a card"), Lane Actions (Delete), The Page (Bin), and Out of Scope. ARCHITECTURE's
Git table (Delete), `data-model.md` (`cards.binned`), `api.md` (the routes), `restarts-and-long-waits.md` (binned cards
at startup) and the SSE list (`bin.updated`). One changelog entry, `bin-for-deleted-cards`, that revisits
`2026-11-27-delete-a-card`.

## Open questions

- **Q:** Where does the Undo line sit: in the page where the error line is, or floating at the bottom of the window?
  **Default:** in the page, the designer's pick. It's where the Board already speaks, and it doesn't cover tiles.
- **Q:** Does a restored card that needs you notify again? **Default:** yes, as any new wait does. Stay quiet holds it
  back in the usual case, since you're at the hive when you press Restore.
- **Q:** Does the Bin page follow the Projects filter? **Default:** no. It's short, and a card you just deleted
  shouldn't hide behind a filter.

## Alternatives considered

- **Hiding the card with no stop, so Restore resumes what ran.** The brief settled on Restore starting nothing. A turn
  left running in the bin would also spend tokens on a card you deleted.
- **A `binning` mark that counts in `gone()`, as Park's does.** Then the stopped turns' ends would stand down. To get
  their lines, Delete would have to hold the ends and replay them, as `parkFailed` does. Stop already gives those
  lines.
- **Backing out when a step of Delete fails:** the card would come back on the board with "Delete didn't finish". You
  chose to bin it whatever happens, as today's Delete deletes anyway.
- **Stamping first and stopping in the background:** this survives a restart and shows Undo at once, but stopped turns
  would lose their own stopped lines. You chose to bin the card after the stop.
- **Moving rows to bin tables.** That would mean a copy of every per-card table, and a migration whenever one of them
  changes. A stamp and a default filter do the same with one column.
- **One sweep a minute in place of per-entry timers.** It's simpler, but "goes for good at 15:58" could be up to a
  minute late.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds the backend core first: the `binned` column and default
  filter in `db/index.ts`, Delete's stop-then-stamp, Restore, the hour, the startup pass and the routes in
  `routes/api.ts`. It also settles `BinEntry`, the routes and `bin.updated` in `packages/shared`. Then one subagent
  builds the page against those types: `pages/Bin.tsx`, `components/BinnedLine.tsx`, `HeaderMenu.tsx`, `deleteText.ts`
  and the three Delete callers.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The `(new)` filter and Stop-then-stamp touch a lot of `hive.ts`'s
  readers and need judgment. The page follows the mockup's words and the settled API.

## Amendments

- 2026-12-14: How to verify's first bullet expects ● needs you after Undo, not ■ stopped. The hive has no stopped card state, and the Design already said a restored card reads as after Stop, which is ● needs you.
- 2026-12-14: The Bin page's stopped sentence, the Restore status line and What you get now say what each lane waits for once restored: Retry in the hands-off lanes and for the spec keeper, your reply in Refine and Mockup, and nothing more for other Spec turns. A stopped chat turn leaves no Retry, as Stop leaves it, so the single sentence was false there.
- 2026-12-14: Delete's questions spell out the tile's wording on a ▶ working card (the question first, then "Its turn stops, and it goes…") and the card page's full opening. "Opens with" could be read as dropping "Delete this card?".
- 2026-12-14: Restore also ends a setup or seeder left marked running with no turn, with the seeder's own line and Retry, and gives the cut-off line to a Plan, Build or Check card left with no way on; a Build that waited for a setup Delete stopped writes the developer's stopped line. Without these, such a card would come back from the bin with no action at all.
- 2026-12-14: How to verify's fourth bullet says Empty the bin's confirm gives the count of cards and ideas, as the Design already said, not each card by name.
