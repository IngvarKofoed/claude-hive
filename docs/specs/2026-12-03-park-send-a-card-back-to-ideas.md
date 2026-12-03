# Park: send a card back to Ideas

A card's worktree is branched from main when it enters Refine, and nothing brings main in again until Build. So a card
that builds on another card's work gets its spec and plan written against old code. **Park** is a new lane action, from
Refine through Try it, that takes such a card back to Ideas. It stops whatever runs on the card, commits a checkpoint of
unfinished work to the card's branch, removes the worktree and keeps the branch. It closes whatever is open on the card.
The card keeps its row, its id and its history. A card is **started again** when Start is pressed after a Park. It then
begins fresh, from the latest main, on a new branch, with nothing but its idea. The design rests on one new column,
`cards.parked_at`. Every row of the card from before it belongs to an earlier start. The card page and the roles read
only the rows after it, and History, Tokens and Sessions read them all.

## Outcome

**What you get:**

- **Park** on every card in Refine, Mockup, Spec, Plan, Build, Check and Try it, on the card page and on Home. It asks
  first, inline, and names the branch the work is kept on. It works whatever the card is doing: a running turn, a
  question waiting, a setup, a wait for the usage limit, or the app in Try it.
- **A parked card is an idea again.** It's in Ideas with its idea title and text, both editable, and its Waits for can
  be set again. Its card page says where the work was parked from and which branch it's kept on.
- **Start begins fresh.** You get a new worktree and branch from the latest main (`hive/<slug>-2`), a new product owner
  that reads only the idea, and a card page that shows nothing from the earlier start.
- **History keeps the earlier start** (its visits, chats, brief, spec and tokens) and shows the Park as a line: "Parked.
  The work is kept on hive/…". Delete and landing remove every branch the card has had.

**How to verify:**

- Press Park on a card in Build while its developer is running, and confirm. The question names `hive/<slug>`. Within
  seconds the card is in Ideas under its idea title. `git branch` still lists `hive/<slug>`, whose last commit is
  "Parked (unfinished): …" and holds the developer's uncommitted files. The worktree folder is gone.
- Park a card that has a question waiting for you. The question leaves Home. On ☰ History, the lane it left shows the
  question and the line "Parked. The work is kept on hive/<slug>.", and an Ideas visit follows it.
- Edit the parked idea's text, leave its Waits for as it is or set it to Nothing, and press Start. A new worktree on
  `hive/<slug>-2` starts from `origin/main`. The Refine chat holds only the new product owner's opening. History lists the earlier
  visits, then Ideas, then Refine 2.
- An idea that waits for the parked card still says "Waits for …" with the lane Ideas, and its Start stays greyed.
  Delete the parked card: the question names its old branch, and afterwards `git branch --list 'hive/<slug>*'` is
  empty.

## Key decisions

- **One card row, cut by `cards.parked_at`** (new). Park stamps the card with its time. `HiveDb`'s per-card reads that
  serve the card page and the roles keep only rows after the stamp. These are `getSessionFor`, the chat reads, `eventsOf`,
  `issuesFor`, `amendmentsFor` and `decisionsFor`. The Ideas lane's chat is exempt, since it's the idea's and not a
  start's. History, Tokens, Sessions and Delete read every row. Because of the cut, a new start finds no product owner,
  spec writer or developer session, so it makes new ones through the paths a first visit already takes.
- **Park is its own lane action and route** (extends). `park` joins `LANE_ACTIONS` for Refine through Try it, and
  `POST /api/cards/:id/park` serves it. It reuses the existing `confirm` line, so the card page's and Home's confirm
  row ask first without new UI. It's the one action besides Stop that a card waiting for Claude's API still offers.
- **Park stops the card by marking each stopped session, then waits for it** (extends). This follows Delete's
  `markDeleting`, which interrupts every running turn of every session of the card. Park marks the sessions it stops,
  not the card, so a stopped turn writes nothing more, mid-turn or at its end, however late, and a new start's turns
  run normally. While Park runs, every call that would start a turn or a process on the card is refused, as during a
  move. Unlike Delete, Park waits up to 30 s for the stopped turns to end, because the checkpoint must hold what
  they wrote.
- **Git first, then one transaction** (reuses). The checkpoint works like Back to Spec's partial-work commit: an
  unfinished merge is aborted, then `commitAll` runs. After it, `removeWorktree` runs. Only then does one transaction
  move the card, close what's open and reset it. A git failure leaves the card exactly as Stop would: each stopped
  role's ordinary stopped-turn handler runs, with its own Retry, after a note saying why Park didn't finish. A Park
  cut off by a restart is finished by pressing Park again.
- **A `park` event records each Park** (extends). It goes in the existing Event table, with data `{ lane, branch,
  specPath, mockup }`. History reads an earlier start's spec and mockup from it, Delete reads the branches, and the
  card page reads the "kept on" line. No new table.
- **A started-again card's branch is `<cardSlug>-<n>`** (extends). Here n is the start's number (2 after one Park), or
  the next free number. The slug comes from the idea's title, so the old branch is never reused or overwritten.
- **What Park closes keeps its existing shapes** (extends). Questions are closed `{ withdrawn: true }`, as a withdrawn
  question is. An open amendment closes by clearing `Card.amendment`, as entering Try it does. Unsettled spec issues
  get a new status, `parked`, shown as "Settled by Park". It's new because `settled` reads "Settled in Spec", which
  would be false here.
- **Delete and landing remove every branch the card has had** (extends). `deleteCardNow` also deletes each `park`
  event's branch that still exists, the card's and those of the ideas in its waiting chain that go with it, and reports
  a failure in `left` as it already does. The Delete question names the card's own old branches. `finishLanding`
  deletes the card's own the same way, so Ship leaves no branch behind, as CONCEPT promises.

## Goals

- Take a card back to Ideas from any lane between Refine and Try it, whatever it's doing, without losing its work.
- Start it again on the latest main as if it were new, with only its idea.
- Keep the earlier start readable in History, and leave no branch behind on Delete or landing.

## Non-goals

- Drop. It stays unbuilt, and only its rule changes in the docs.
- Park in Ship (use Back to Try it first) or in Done.
- Dragging a card back to Ideas on the board. Park is a button.
- Carrying the old brief, spec or plan into the new start. You edit the idea text yourself before Start.
- Picking a parked card's old branch back up.
- Bringing main into a card in place, before Build.
- The card's "behind main" count.

## Design

### Park, step by step (`Hive.park`)

**Refusals.** A card outside Refine–Try it gets a 409: "Park sends a card back to Ideas from Refine through Try it."
A card being deleted gets a 404, from the routes' existing check. Park runs inside `oneMoveAtATime`, so it's refused
while another move runs ("This card is already moving."), and other moves are refused while Park runs. A card whose
developer is being started (`starting`, Build bringing in main) gets a 409 in the words Stop already uses: "Build is
bringing in main. Park once the developer runs."

**Nothing new starts while Park runs.** Park holds the card's `moving` mark, so `oneMoveAtATime` already refuses
messages, Retry and Review. Every other call that would start a turn or a process on the card checks the same mark
with `refuseWhileMoving` and gets the same 409. These are an answer to any question (today only a keeper question's
answer checks `moving`), Set up again, and the app's Start and Restart.

1. **Stop.**
   - Park cancels the card's API wait (`cancelApiWait`).
   - It interrupts every running turn on every session of the card (lane roles, setup, the blind reviewer, a keeper or
     amendment turn) and adds each session to `parkedSessions`.
   - It waits for those turns to end, for up to 30 s.
   - While a marked session's turn still runs, its mid-turn writes are dropped, as a deleting card's are: chat lines,
     checklist changes, activity and the pulse. Its `canUseTool` denies every call with `interrupt`, so no question
     opens.
   - At the turn end, the turn row and its usage are stored and `turnRunning` cleared. Then a marked session stands
     down, as a deleting card's does. No "was stopped" line, role handler, settle or follow-up runs. The mark stays
     until that turn ends, however late, even after Park has finished.
2. **Clear what runs beside the turns.**
   - Park stops the app (`apps.clear`) and whatever listens on the card's ports from inside its worktree
     (`ports.stopListeners`).
   - It drops the spec watch and the setup timer.
3. **Git.**
   - If the worktree folder exists, Park aborts an unfinished merge, then runs
     `commitAll(worktree, "Parked (unfinished): <title>")`, then `removeWorktree(root, worktree)`.
   - If the folder is already gone, it runs `pruneWorktrees`.
   - If any of these throws, the card ends up as if you had pressed Stop. A marked session's turn end keeps its
     outcome rather than discarding it, so Park can dispatch it.
     - Park first writes the hive note "Park didn't finish: <reason>. The card's work is still on its branch and in its
       worktree."
     - For each stopped turn, the rest of its turn end then runs as for a stopped turn: `clearTurnStatus` for a talk
       role, then `dispatchTurnEnd` with `stopped`. So the planner, developer, reviewer, keeper or amendment writes
       its own "was stopped" line, with its lane's Retry, Back to Spec or Move on.
     - A card whose API wait Park cancelled goes through `stopWaiting`'s path.
     - Then the marks are lifted. A turn still running stays in `stopping` and ends later as an ordinary stopped turn.
     - The card settles, and the route answers 409 with the reason.

     The note comes before the stopped lines because only a lane's newest line offers its error actions.
4. **One transaction.**
   - When a question was open, a hive note in the lane being left: "Not answered, the card was parked:", then each
     question, laid out like Chat about this's note. Nothing else records the question once it closes, and History
     shows it from this note.
   - A hive note in the lane being left: "Parked. The work is kept on hive/<slug>."
   - The `park` event: `{ lane, branch, specPath, mockup }`.
   - Every open pending item on the card closes with `{ withdrawn: true }`.
   - Every issue in `open`, `judged`, `severe`, `waiting` or `held` becomes `parked`.
   - The card patch:
     - `lane: "ideas"`, `state: "needs-you"`, `title: ideaTitle`, `parkedAt: now`;
     - every per-start field nulled or reset: `branch`, `worktreePath`, `brief`, `mockup`, `port`, `setup`,
       `specPath`, `reviewedSpecHash`, `reviewApplying`, `signoffAfterReview`, `signoffAfterAnswers`, `plan`, `build`,
       `check`, `judging`, `keeperFixes`, `keeperRounds`, `blockJudged`, `checklist`, `feedback`, `sendBack`,
       `amendment`, `appStopped`, `shipAfterCheck`, `waiting`, `moveError`;
     - kept: `ideaTitle`, `ideaText`, `chatId` and `waitsFor`.
   - `updateCard` already closes the visit and opens an Ideas one, clears `turnStatus`, and drops every pending retry,
     since Ideas isn't one of `SETUP_RETRY_LANES`.
5. **Afterwards.**
   - The card's memory goes: `reviews`, `lastSpec`, `historySpecs`, `previousSetup`, `setupStopped`, the API timer,
     and the stopped sessions' `followUps`, `withdrawn` and `waiters`.
   - `emitCard` sends the card, and with it the ideas that wait for it.
   - `pending.updated` is sent with null, and `hold.countChanged()` runs if the card waited for the limit.

The note and the event are written in the same transaction as `parkedAt`, at or before it, so they belong to the
earlier start. This is why the cut is "strictly after `parked_at`".

**A restart.** Nothing about Park is kept in memory except the session marks. Git runs first and the database last. A
hive that stops halfway leaves the card in its lane, its turns cut off like any restart's, and possibly with no
worktree folder. Pressing Park again finishes it: the checkpoint already happened, and the missing folder is pruned.

### The current start (`cards.parked_at`)

`parked_at` is a new nullable column, set by Park, and null for a card never parked. A row belongs to the current start
when its time is after it. Each table is cut by its own time column: `sessions.started_at`, `events.at`, and
`created_at` for issues, amendments and decisions. The reads compare in SQL against
`(SELECT parked_at FROM cards WHERE id = ?)`, so no caller passes the stamp and a forgotten caller is safe by default:

| Read | Cut | Why |
| --- | --- | --- |
| `getSessionFor` | yes | Back to Spec, Retry, the developer's resume and the keeper must never find the old start's session |
| `chatsByLane` / `chatFor` / `lastChatItem` | yes, except the Ideas lane | The card page's chats and look-backs, the spec writer's Refine transcript, error-line actions |
| `eventsOf` | yes, by default | Plans, builds, Check rounds and Try it feedback on the card page and in role messages |
| `issuesFor`, `amendmentsFor`, `decisionsFor` | yes, by default | The keeper's earlier verdicts, the Build view, Try it's decisions made for you |
| `sessionsFor`, turns, `lane_visits` | no | Sessions, Tokens and History list every session and visit |

`eventsOf`, `chatsByLane`, `issuesFor` and `amendmentsFor` get an `{ all: true }` form for `cardVisits`,
`cardTokens`, Delete and the `park` events themselves. Numbers keep counting across starts, so History and Sessions
never show two of the same: lane visits (Refine 2), amendments (`COUNT(*)` over all) and review labels.

The cut works on time alone because nothing of the card is written between Park and the next Start except the idea.
Edits to the idea touch the card row only. Two guards in Park keep the earlier start's sessions from writing after
the cut: the refusals while Park runs, and the session marks, which drop a stopped turn's mid-turn writes and its end.

### Starting again

Start, the drag and Add & start already go through `moveCard` → `enterRefine`. Two things change there:

- **The slug.** It's `cardSlug(title, id)` for a card with no `park` event. For one parked n times, it's that slug plus
  `-<n+1>`, and if that branch or folder already exists, the next free number. The title is the idea's, reset at Park
  and editable since.
- **Nothing to carry.** `port` is null, so the setup gets a fresh port block. The product owner's first message is
  `refineFirstMessage` with the idea, the Ideas lane's chat copy (the chat it came from is part of the idea) and
  `earlierCard`, as for any idea. No brief, spec or plan from before is passed on.

### Waits for

- **No server change.** The link is kept at Park. `PATCH /api/cards/:id` already edits Waits for in Ideas, and
  `waitPickRefusal` already refuses a loop. A parked card's tile, Ideas page entry and card page show its link as any
  idea's do.
- **Ideas that wait for the parked card keep waiting,** since it's in Ideas and not in Done.
- **A parked card whose link names a landed card** reads ready at once and joins Home as "Ideas · ready", with Start.
  That's the way back in once the work it builds on is on main.

### History

- **The Park line.** The note lands in the chat of the visit Park closed. The Ideas visit after it already gets an
  `other` cause from `causeOf`, "Sent back from Build", whose line is the last chat line before it: the Park note. No
  new cause kind.
- **Earlier starts' artifacts.** `VisitHistoryInput` gains the card's `park` events. A visit that entered before a Park
  takes that Park's values:
  - a Spec visit is read from that Park's `branch` and `specPath`, in `specReadsNeeded` and its `fileBefore` reads;
  - a Mockup visit shows that Park's `mockup` with `hasWorktree: false`.

  Visits after the last Park read the card's own fields, as today.
- **Once the card has landed,** its branches are gone, its Parks' too, so History reads no git for it. An earlier
  start's Spec visit shows its spec from the copy kept at sign-off, and an earlier start's unsigned draft shows as
  gone, as a landed card's own branch reads today.

### The page

- **The lane action.**
  - `park` is added to `LaneActionId`, last in `LANE_ACTIONS` for `refine`, `mockup`, `spec`, `plan`, `build`, `check`
    and `tryit`, with the label "Park". It's never primary and always enabled.
  - Its `confirm` is "Park this card? It goes back to Ideas, and its work is kept on hive/<slug>. Start begins again
    from the latest main.", so `LaneActionInput` gains `branch`.
  - `laneActions`' waiting filter keeps `stop` and `park`.
  - `LANE_ACTION_CALLS.park` calls `api.park`.
  - `ENTRY_ACTIONS` in `board/forYou.ts` gains `park`.
  - It shows wherever lane actions show (the lane bar, beside Send, the phone's dock and Home), through the existing
    `ConfirmRow`.
- **The Ideas view** of a parked card shows a line from its newest Park above the Idea panel: "Parked from Build on
  3 Dec. The work is kept on hive/<slug>. Its brief and spec are in History." It links to the card's History.
  `CardDetail` gains `parks: { lane, branch, at }[]`, oldest first.
- **Delete's question** (`components/deleteText.ts`) names the old branches.
  - On the card page, an idea reads "Delete this idea? Its old branch hive/<slug> is removed too. Work that isn't on
    main is lost.", and a started card lists its current and old branches.
  - The tile and the Ideas page entry read "Delete this idea and its old branch? Work that isn't on main is lost." They
    use `CardSummary.parkCount`, a count, which is 0 for a card never parked. It can't share the name `parks` with
    `CardDetail`'s list, since `CardDetail` extends `CardSummary` and the page spreads each `card.updated` summary over
    the detail.
- **The issue label** in `BuildView` is `parked: "Settled by Park"`.

### Delete and removal

- **`deleteCardNow`.** After the current worktree and branch, it deletes every distinct branch of the `park` events
  that `hasBranch` still finds, of the card and of every idea in its waiting chain, since those ideas are deleted with
  it. Each failure goes in `left`.
- **Delete's question** names the card's own old branches. A chain idea is named by its title only, and its old branch
  is covered by "Work that isn't on main is lost."
- **Landing.** `finishLanding` deletes every branch of the card's `park` events that git still has, after the current
  worktree and branch. A branch it can't remove becomes the Ship note "The branch <branch>, kept by a Park, couldn't
  be removed: <reason>", and the card still goes to Done.
- **Project removal** goes through the same path. Its preview's `hasUnlandedWork` also counts a card whose old
  branches hold commits that aren't on the base.

### Docs

These change in the same commit, with a changelog entry, `docs/changelog/2026-12-03-park-a-card.md`:

- **`CONCEPT.md`.**
  - Worktrees: Parking removes the worktree and keeps the branch. Starting the card again begins fresh from the latest
    main, on a new branch, with only its idea.
  - Dropping keeps every branch the card has had for a while, then removes them all.
  - Ideas that wait: what a card waits for can't change while it's started, and a parked card's can again.
  - Delete removes every branch the card has had.
  - Ship's last step removes every branch the card has had, those its Parks kept included.
  - History lists a parked card's earlier start, and once the card lands, an earlier start's unsigned draft shows as
    gone.
- **`ARCHITECTURE.md`.**
  - The Card Moves row for Park, and a row for Start after a Park.
  - The Git table's Park / Drop row.
  - The API: `POST /api/cards/:id/park`, and the move route no longer says "also park and drop".
  - The Data Model: `Card.parkedAt`, the `park` Event, and Issue status `parked`.
  - A paragraph on the current start.

## Open questions

- **Q:** Does Park show beside Send too, or only in the lane bar, the dock and on Home? **Default:** beside Send too.
  DESIGN-PRINCIPLES says the Send row shows the lane's whole list but Stop, and Park asks first, so a slip costs nothing.
- **Q:** A parked card whose Waits for has already landed joins Home at once as ready, with a Ready for you
  notification. Is that wanted right after your own Park? **Default:** yes. It's the way back in, and Stay quiet
  silences it while the page is in front.
- **Q:** What happens when a stopped turn hasn't ended after 30 s? **Default:** Park goes on. The checkpoint may miss
  what that turn writes to files afterwards. Its session's mark drops its mid-turn writes and its end, so nothing of it
  reaches the parked card.

## Alternatives considered

- **A new card row for each start.** URLs, Waits for links, the Tokens page and History would all have to follow a
  chain of rows. Rejected: one row with a cut is smaller.
- **A `start` number on every per-card table.** It's sturdier than times against a clock that jumps, but it needs six
  migrations and a value on every insert. One cut column does the job, because nothing of the card is written between
  Park and the next Start.
- **Rebuilding the worktree from the kept branch,** as CONCEPT.md said. That's the old code this card exists to escape.
  Rejected in Refine.
- **Park like Delete, without waiting for stopped turns.** The checkpoint would race the last thing the developer wrote.
- **On a failed Park, the lane's actions on the Park line, a split failure, or only Park again and Delete.** You chose
  the card ending as after Stop. That reuses each role's stopped path, so nothing it would clear is left half set.
- **A spec copy event at Park instead of git reads.** Parked from Build, that copy would stand for a Spec visit that
  ended at sign-off, before the keeper's later edits.

## Implementation strategy

*Not part of the design: a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.**
  - The lead builds the core: the shared types (`park` action, `parked` status, `parkCount` on the summary and `parks`
    on the detail,
    `LaneActionInput.branch`), the `parked_at` cut in `db/index.ts`, `Hive.park`, the slug in `enterRefine`, Delete's
    branches, `history/visits.ts`, `board/forYou.ts`, and their tests against the Card Moves rows.
  - Then, in parallel, a frontend chunk takes `components/laneActions.ts`, `api/client.ts`, `deleteText.ts`, the Ideas
    view line and `BuildView`'s label.
  - A docs chunk takes CONCEPT.md, ARCHITECTURE.md and the changelog entry.
- **Opus 5.5 lead, Sonnet 5.5 for both chunks.** The `(new)` cut and Park's stop-and-wait are where the design risk is.
  The page and the docs transcribe settled shapes.

## Amendments

- 2026-12-03: The summary's count of Parks is `CardSummary.parkCount`, and `parks` stays `CardDetail`'s list. The two can't share a name, since the detail extends the summary and the page spreads each summary over it.
- 2026-12-03: Park's transaction writes a "Not answered, the card was parked:" note listing each open question before the Park line. Without it, History couldn't show the closed question as How to verify asks.
- 2026-12-03: A comment is no longer listed among the calls Park refuses. The hive has no comment route, so there's nothing to guard.
- 2026-12-03: Landing removes every branch the card's Parks kept, with a Ship note for one it can't remove, and once the card has landed History shows an earlier start's unsigned spec draft as gone. You chose this on the spec keeper's question, so Ship leaves no branch behind as CONCEPT promises.
- 2026-12-03: Delete also removes the old branches of the parked ideas in the deleted card's waiting chain, and its question names only the card's own old branches. Those ideas go with the card, and keeping their branches would leave branches behind.
