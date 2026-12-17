# Stats page: are the check roles worth their time and tokens

A new **Stats** page, opened from the ☰ menu. It sets what the reviewer, tester, seeder and blind spec review cost
(tokens, estimated dollars, and how long their own turns ran) against what they caught: bugs, small bugs, spec issues
by the spec keeper's level, the tester's bullets, and the blind review's fixes and decisions. It shows the cost per
catch, rows by week or by project, and the header's Projects filter narrows it. Everything comes from what the hive
already records. One new route, `GET /api/stats`, returns a figure set per project and week, and the page adds them up
on the page, the way Home and the Board apply the filter. Anything the hive didn't record reads "Not recorded", never
0. A Found in Try it column counts the bugs you still found after Check, from the spec keeper's reading of your
feedback.

## Outcome

**What you get:**

- **Stats** in the ☰ menu, between Role prompts and Settings, on the Mac and in the phone's sheet.
- A **Cost against catches** overview for the four roles: what each ran, its time, tokens and ≈ dollars, and its
  share of the hive's spend. Beside each kind of catch, its count and the ≈ dollars per catch.
- **What Check caught and missed**: the reviewer, tester and seeder together, the bugs they caught, and the bugs you
  found in Try it, with how many of your Send backs could be read.
- **One panel per role** with rows by week or by project, and a Total row. Anything unrecorded reads "Not recorded"
  or "some not recorded".

**How to verify:**

- Open ☰ → Stats. With the Projects filter on one project, the reviewer's tokens and ≈ dollars equal the sum of the
  reviewer rows on that project's cards' Tokens pages. The blind review's Fixes and Decisions equal the sum of the
  numbers in those cards' "The review found …" lines in Spec.
- A week whose turns have no token count shows "Not recorded" in its Tokens and ≈ Dollars cells, never 0. Check rounds
  from before the tester read "Not recorded: before the tester" in the Tester table.
- Untick a project in the Projects filter. Every figure drops by that project's share, and a line says how many
  projects are shown, with Show all. By project lists one row per shown project, and those rows add up to the Total
  row.
- Send back feedback the spec keeper reads as two bugs. After a reload, Found in Try it for this week is 2 higher.

## Key decisions

- **One route, figures per project and week** (new). `GET /api/stats` returns one cell for each project and week that
  has any figure. The page sums the cells for the shown projects and for each row (a week, or a project), so the
  Projects filter stays in the browser, as it does on Home and the Board (`useProjectFilter`). The figures are worked
  out on every GET, with no table and no cache. They aren't live: the page fetches once when it opens.
- **Dollars come from the Tokens page's table, at read time** (reuses). Each cell carries tokens by model
  (`ModelTokens`), and the page prices them with `dollars()` from `shared/prices.ts`. A corrected price then changes
  Stats and every Tokens page alike. Time is the sum of `endedAt − startedAt` over the role's own turns.
- **A count and its gap, never a null** (extends). Each figure travels with a count of the items behind it that
  weren't recorded: turns with no token count, sessions from before turns were recorded, turns cut off by a restart, and Check rounds
  stored without `smallBugs` or `tester`. Shared helpers turn these counts into "Not recorded" or "some not recorded",
  in the spirit of the Tokens page's `TurnTally`. So adding up cells stays exact, and a gap can't turn into 0.
- **The blind review is counted from its Spec note, and tests pin the note** (new). The "The review found …" line moves
  into `spec/reviewNote.ts`, with a builder that `onReviewEnded` uses and a reader that Stats uses. Tests pin the
  wording of the lines already stored, and that the hive's own line still reads. Past reviews count too.
- **Check's spec issues are split by who reported them** (new). Issue rows say only `foundIn: "check"`. An issue counts
  as the tester's when its where, problem and guess match one in a `check` event's `tester.issues` on the same card.
  Otherwise it's the reviewer's. The tester's spec issues are a catch of the tester's, with the same level split.
- **Found in Try it reads the keeper's reading, and says how many it could read** (extends). It uses `feedbackReading`
  from "Keep the spec keeper's reading of Try it feedback as data" (`history/feedbackReading.ts`). For older rows that
  opened an amendment, it falls back to that amendment's `points`. It counts `bug` points, and the column says
  "n of m Send backs read" whenever any weren't. That replaces a fixed Partial label: the gap shrinks on its own.
- **A cost per catch counts only cells where both were recorded** (new). Both the dollars and the catches are summed
  over the same cells: those with no unrecorded token count for the role, and with that kind of catch recorded for
  every round. Each kind is set against the role's whole cost, so the costs per catch don't add up, and the page says
  so. When any cell was left out, a line under the cost per catch says what it covers ("from 9 of 12 weeks"), so a
  figure that isn't the row's dollars over its catches says why.
- **Weeks run Monday to Sunday in the Mac's local time, bucketed on the server** (new). A cost belongs to the week its
  turn started in. A catch belongs to the week of the row that records it: the `check` event, the issue, the Spec
  note, or the `feedback` event.

## Goals

- Show whether each check role's catches are worth its tokens, dollars and time, per kind of catch.
- Show it by week, to see whether a change to a role's instructions helped, and by project.
- Use only what the hive already records, and say plainly what it didn't record.

## Non-goals

- New data from the roles: an id and outcome for each bug, a reason for each can't-verify, and the feedback reading
  itself (that's its own card).
- A verdict from the hive on whether a role is worth keeping. The page shows the numbers and you judge.
- Time cards sit in Check, the developer's rework cost a caught bug causes, and every role outside Check and the blind
  review.
- Budgets or pacing, the planned Lane page, a date-range picker, charts over time, and exact subagent output tokens
  (still counted low).
- Project chats' tokens: the hive doesn't record them, so "the hive's spend" means every card's turns.

## Design

### What counts for each role

| Role | Cost: the turns of every session with this role | Ran | Catches |
| --- | --- | --- | --- |
| Reviewer (`reviewer`) | its turns, by the week each started | rounds: `check` events | **Failed rounds** (the reviewer's own `bugs` ≥ 1), **bugs**, **small bugs**, **spec issues** by level |
| Tester (`tester`) | its turns | rounds: `check` events that carry `tester` | **failed bullets**, **spec issues** by level; also passed, can't verify, and the rounds it didn't run by `tester.outcome` |
| Seeder (`seeder`) | its turns, split by the session's lane: Check or Try it | runs: one per turn (first run, Retry, Prepare test data again) | none: cost only |
| Blind spec review (`spec-reviewer`) | its turns | reviews: sessions | **fixes**, **decisions**; also the reviews that found nothing to change |

- **Spec issue levels** are the keeper's `IssueLevel`: minor, changes what you signed off, severe. An issue without a
  level is **not judged**: open, "Not judged" after Move on, settled by Back to Spec, or settled by Park. Issues found
  in Build are the developer's, and are left out.
- **The tester's "didn't run" reasons** come from `TesterRound.outcome`: no page to open, setup failed, app didn't come
  up, moved on before it reported, nothing to check. An app that didn't come up goes to the developer as a bug, but
  here it's a round the tester didn't run, not a catch of the tester's.
- **The tester's Passed, Failed and Can't verify** count only the bullets of rounds it ran (`outcome` `checked`). A
  round it didn't run has its bullets stored as unverified for you, and those aren't the tester's can't-verify: such a
  round shows only under Rounds it didn't run, by reason.
- **Which cards:** every card outside the bin, every start of it (a parked card's earlier work cost what it cost), in
  projects still on the hive. A card deleted for good takes its figures with it.
- **The hive's spend**, for the share, is every card session's turns, every role included.

### What wasn't recorded

| Gap | How it's told | Shows as |
| --- | --- | --- |
| A turn that ended with no token count (`usage` null), or a session from before turns were recorded | counted in `tokensMissing` | its tokens and dollars "Not recorded", or "some not recorded" under a partial figure |
| A session from before turns were recorded, or a turn cut off by a restart (its end is the restart's time) | counted in `timeMissing` | the same, for Time |
| A `check` event with no `smallBugs` key | counted per round | small bugs "Not recorded" or "some not recorded" |
| A `check` event with no `tester` key | counted as a round before the tester | a week row with only such rounds: "Not recorded: before the tester", across the Tester table's figures; otherwise "n before the tester" under Rounds |
| A week before the hive's first seeder session | `starts.seeder` | "Not recorded: before the seeder" across the Seeder row |

A session from before turns were recorded is one with no turn rows that started before its card's first lane visit,
across every start, or on a card with no visits, as the Tokens page counts it: one turn, with its tokens and time
missing. A session with no turn rows that started later never ran a turn, such as a tester whose app didn't come up,
and adds no cost and no gap. A blind review's session counts as a review either way.

Turns still running are left out until they end, and mark nothing. A week in which a start falls says so under its
date ("Tester from 2 Dec"), from the view's `starts`: the first token count, the first round with a tester, the first
with small bugs, and the first seeder session.

### The view: `GET /api/stats`

The types live in `shared/src/stats.ts`, since both sides use them. A sketch:

```ts
interface Cost { turns: number; ms: number; timeMissing: number; models: ModelTokens; tokensMissing: number }
interface Levels { minor: number; signoff: number; severe: number; notJudged: number }

interface StatsCell {
  projectId: string;
  week: string;                       // the Monday, YYYY-MM-DD, in the Mac's local time
  reviewer: { cost: Cost; rounds: number; failedRounds: number; bugs: number;
              smallBugs: number; smallMissing: number; issues: Levels };
  tester: { cost: Cost; outcomes: Record<TesterRound["outcome"], number>; before: number;
            passed: number; failed: number; cantVerify: number; issues: Levels };
  seeder: { cost: Cost; inCheck: Cost };
  specReview: { cost: Cost; reviews: number; fixes: number; decisions: number; nothing: number };
  missed: { sendBacks: number; read: number; bugs: number };
  hive: { cost: Cost };
}

interface StatsView { weeks: string[]; cells: StatsCell[]; starts: Record<"tokens" | "tester" | "smallBugs" | "seeder", string | null> }
```

A `Cost`'s `models` holds the turns' own tokens and their subagents' tokens together, as `rowTotals` adds them.
`weeks` runs from the first week with any cell to this week, newest first, with empty weeks included: an empty week's
0 is a true 0. Beside the types, `shared/src/stats.ts` holds the pure sums the page uses: `sumCells`,
`dollarsOf(cost)`, `perCatch(cells, pick)` (Key decisions), and the "not recorded" test. They get tests like
`prices.ts`'s. `perCatch` returns the dollars per catch, or null with no catches, together with how many of the row's
cells it used and how many the row spans. The page words that by what the row spans: "from 9 of 12 weeks" on a
project's row, "from 3 of 4 projects" on a week's row, and "from 20 of 26 project-weeks" where both vary (the overview,
the tiles and the Total rows). The line shows only when a cell was left out.

On the backend, `stats/statsView.ts` is a pure builder from rows, like `tokensView`. `Hive.stats()` reads those rows
with new `HiveDb` queries across every card: sessions of the four roles with their turns, every turn's usage for the
hive's spend, `check` and `feedback` events, Check's issues, amendments, and the Spec notes. The notes are found in SQL
with `json_extract(data, '$.from') = 'hive'` and the text starting `The review found`.

### The blind review's note

`spec/reviewNote.ts` exports `reviewNote({ fixes, decisions, signoff })`, which gives today's exact lines, and
`readReviewNote(text)`, which gives `{ fixes, decisions }` or null. `onReviewEnded` builds both of its notes with the
builder. The reader accepts "The review found nothing to change." (with or without " You can sign off.") as 0 and 0,
and "The review found N fix(es) and M decision(s). …". Its tests pin those literal lines as they're stored today, so a
reworded builder still has to read the old rows. A test in `spec-plan.test.ts` also checks that a review with 2 fixes
and 1 decision writes a note the reader reads as 2 and 1. Other Spec notes ("The review is applied.", "The review was
stopped. …") read as null.

### Found in Try it

Each `feedback` event is one Send back. `feedbackReading(data)` returns `read`, and its `bug` points count. When it
returns not recorded and the row has an `amendment` whose `points` aren't empty, those points count: the amendment's
reading predates the event's. Everything else is a Send back nobody could read, such as an older one that went to
Build, or one you routed yourself. `read` counts the Send backs that could be read, and the column shows
"n of m Send backs read" under the figure whenever `read < sendBacks`.

This builds on that card's code, which isn't in this worktree yet. The shape used here (`read` with `reason` and
`points`, `no-reading`, `not-recorded`) was checked against its signed-off spec,
`docs/specs/2026-12-17-keep-the-spec-keeper-s-reading-of-try-it.md`, which lands with it. This card signs off now, and
its plan waits with the hive's plan wait until that card is on main. If `feedbackReading` lands with a different shape,
this card goes Back to Spec, and Found in Try it is written again against the real code.

### The page

`pages/Stats.tsx` at `/stats`, with its own module CSS, built from `Panel`, `Button` and the token tables' look.
Figures are formatted with `tokenCount`, `approxDollars` and `minutesText` from `components/tokenWords.ts`. Top to
bottom:

- **Head:** the title Stats, a line on what the page is (dollars estimated at API list prices, from the Tokens page's
  table), and a **Rows** choice, By week (the default) or By project, as two pressed-state buttons. While the Projects
  filter hides any project, a line says "2 of 6 projects shown, from the Projects filter." with **Show all**.
- **Cost against catches:** the four roles' ≈ dollars as one figure, with tokens, time and their share of the hive's
  spend under it. A bar split by role is drawn as SVG rects, as `UsageBar` draws its bar, with one new role token per
  segment in `tokens.css`, light and dark. Below the bar, a table: Role, Ran, Time, Tokens, ≈ Dollars, then one line
  per kind of catch with How many and ≈ Dollars a catch ("–" when there's none, and its coverage line under it when a
  cell was left out). The seeder's line says it catches
  nothing itself, and its data is what the tester and you start from. An "All four" row closes the table. A note says
  the costs per catch don't add up.
- **What Check caught and missed,** with rows and a Total: Rounds, Time, ≈ Dollars (the reviewer, the tester and the
  seeder's Check runs), then Reviewer's bugs, Tester's failed bullets, Bugs caught, ≈ Dollars a bug caught, then Found
  in Try it.
- **One panel per role**, headed by its name and its one-line description from `GET /api/roles` (`RoleInfo.description`,
  as Role prompts shows it), with its total cost on the right. Tiles show each catch with its ≈ dollars each, then a
  table with rows and a Total:
  - **Reviewer:** Rounds and cost, then Failed rounds, Bugs, Small bugs, then spec issues as Minor, Changed what you
    signed off, Severe and Not judged.
  - **Tester:** Rounds and cost, then Failed, Passed, Can't verify and Spec issues, then Rounds it didn't run. A Didn't
    run tile lists each reason with its count, so nothing is shown only on hover. A Before the tester tile counts the
    rounds from before it.
  - **Seeder:** the line "Cost only: it catches nothing itself." and a table of Runs and cost, with ≈ dollars in Check
    as its own column.
  - **Blind spec review:** Reviews and cost, then Fixes, Decisions and Found nothing to change.
- **How these are counted,** a fold: dollars, time, cost per catch, where bugs and spec issues come from, the blind
  review's note, Found in Try it, and what "Not recorded" means.

By week rows are labelled "14–20 Dec", and this week adds "This week, so far". By project rows show each project's
`ProjectMark` and name, in board order, for every shown project that has a figure. "Not recorded" is set in the muted
italic token. On the phone, each table scrolls sideways in its own box, and the tiles wrap.

### The menu and docs

`HeaderMenu.tsx` gains **Stats**, "What the check roles cost and what they catch", after Role prompts, in the desktop
list and the phone's sheet. It's marked current on `/stats`. CONCEPT.md's The Page gains a Stats bullet.
ARCHITECTURE.md's Project Structure gains `stats/` and `shared/src/stats.ts`. `docs/architecture/api.md` and
`frontend.md` gain the route and the page. A changelog entry cites
`docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md` and the feedback-reading card's entry.

## Open questions

- **Q:** Should the Rows choice be remembered in this browser? **Default:** no. By week each time: it's the view for
  "did my change help".
- **Q:** Should every week be listed, however many there are? **Default:** yes, newest first. A range picker can come
  once there are enough weeks to need one.
- **Q:** Should a round whose app didn't come up count as a catch of the tester's? **Default:** no. It's often the
  environment, and it's listed under the rounds it didn't run.

## Alternatives considered

- **Filter on the server (`?projects=…`).** Rejected: the Projects filter lives in the browser on every page, and the
  cells are small, so the page re-sums them without a fetch.
- **Count the blind review from its report.** The report isn't stored, only the note. Refine chose the note, with a
  test that pins its wording.
- **Hard-code when the tester, seeder and small bugs started.** Rejected: a missing key on the round and the first
  seeder session say it from the data, and a test database needs no special dates.
- **A stats table updated at each turn's end.** Rejected: the page is opened rarely, and reading the rows on each GET
  keeps one source of truth.
- **Count every cell in a cost per catch, or explain the rule only in the fold.** Rejected in the review: counting
  every cell reads low, and a fold alone leaves a row's figures not adding up with nothing on the row to say why.
- **Hold sign-off until the feedback-reading card lands, or cut Found in Try it into a follow-up card.** Rejected in
  the review: the plan wait already holds the build until that card is on main, and Back to Spec covers a changed shape.
- **Count all of Check's spec issues as the reviewer's.** Rejected: the tester reports issues too, and counting them as
  the reviewer's would flatter the reviewer and hide what the tester costs.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead first settles `shared/src/stats.ts` (types, sums, `perCatch`, the
  not-recorded test, and their tests). Then it builds the backend: `stats/statsView.ts`, the `HiveDb` queries,
  `spec/reviewNote.ts` with its pinning tests, `Hive.stats()` and the route. In parallel, once the types are settled,
  one subagent builds `pages/Stats.tsx`, its CSS, the role tokens, the route and the ☰ item against them. The lead
  finishes with the docs and the changelog.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The backend carries the judgement calls: issue attribution, the gaps, and
  the weeks. The page transcribes a settled view.

## Amendments

- 2026-12-17: The tester's Passed, Failed and Can't verify count only bullets from rounds it ran; a round it didn't run shows only under Rounds it didn't run. The spec was silent, and the hive stores such a round's bullets as unverified for you, not as the tester's can't-verify.
- 2026-12-17: A session with no turn rows is a gap only when it started before its card's first lane visit, as on the Tokens page; a later one, such as a tester whose app didn't come up, adds no cost and no gap, and a blind review's session counts as a review either way. The code was fixed to this rule, and the spec still said every such session was unrecorded.
