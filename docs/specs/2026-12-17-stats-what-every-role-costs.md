# Stats: what every role costs

Stats opens with a new **Where the money goes** part: every role's turns, time, tokens, ≈ dollars and share of the
hive's spend, then a matrix of each role's ≈ dollars by week or by project. Today the page sets only the four check
roles against what they catch, and the rest of the spend is one total behind their share. The roles that ride in the
spec writer's session (spec keeper, feedback reader, spec amender) and the spec writer's applying of a blind review
are split out by the label each turn already carries, so they count as their own roles. Every figure comes from what
`GET /api/stats` already reads: its cell gains one cost per role, and the page adds the shown projects' cells up as it
does today. The check roles' Cost against catches and its panels stay as they are.

## Outcome

**What you get:**

- **Where the money goes** at the top of Stats: the hive's spend as one figure, then a table with one row per role in
  lane order (15 of them today), each with Turns, Time, Tokens, ≈ Dollars and Share of the hive's spend, and a Total.
- **Every role by week** (or **by project**, following the page's Rows choice) below it: a ≈ dollars column per role,
  a Total column and a Total row, each cell shaded by the role's share of its row.
- The spec keeper, feedback reader, spec amender and Applying the review each have their own row, so the spec
  writer's row holds only the spec it writes.
- ☰'s Stats line and the page's head say Stats now covers every role.

**How to verify:**

- Open ☰ → Stats. Where the money goes comes first, above Cost against catches. Its Total ≈ dollars is the hive's
  spend, and the Reviewer, Tester, Seeder and Blind spec review rows add up to Cost against catches' own figure.
- With the Projects filter on one project, the Developer row's tokens equal the sum of the developer rows on that
  project's cards' Tokens pages; the Spec keeper row's equal the sum of their "Spec keeper · …" rows; and Spec writer
  plus Applying the review equal the sum of their spec writer rows.
- Switch Rows to By project. The matrix lists one row per shown project, each row's Total column is the sum of its
  role cells, and the rows add up to the Total row. Untick a project: every figure drops by its share.
- On a phone-width window, the matrix scrolls sideways in its own box while the Week or Project column stays put. A
  week before token counts reads "Not recorded" in its cells, never 0.

## Key decisions

- **One cost per role rides in the existing cell** (extends). `StatsFigures` gains `roles: Record<string, Cost>`,
  keyed by the row's key. `GET /api/stats`, its one fetch and `sumCells` carry it as they carry the rest: no new route,
  table, cache or event, and nothing new is stored when a turn ends.
- **The spec writer's turns split by their turn label** (diverges). A `spec-writer` turn labelled "Spec keeper · …",
  "Feedback reader · …", "Spec amender · …" or "Review findings" (each also with " · resumed after a restart") goes to
  that row. The Tokens page's `rideOf` counts Review findings as the spec writer's own work; Stats gives it a row, as
  the brief asks, so the blind review's full cost shows beside it. The fold says so, since Stats' spec writer then
  reads lower than the Tokens pages'.
- **The rows split the hive's spend exactly** (new). Each ended turn goes to one row, and a session from before turns
  were recorded to its session role's row, by the counting rule `Cost` already has. So the Total is `hive.cost`, the
  figure Cost against catches' share already uses. A session role the list doesn't name (a future one, such as the
  planned manager) gets its own row after Committer, under its role name, so a new role never drops out of the sum.
- **A fixed row list in lane order** (new). `SPEND_ROLES` in `shared/stats.ts` lists the 15 keys in the brief's order,
  and every one shows even at 0, so rows don't jump when the filter changes. Their names live with the page's words in
  `components/statsWords.ts`.
- **Shading in steps, as a data attribute** (reuses). A matrix cell carries `data-share="0"` to `"10"`, its share of
  the row rounded to a tenth, and the CSS maps each step to a mix of one share color: a state that changes the look is
  a `data-` attribute (DESIGN-PRINCIPLES, Look), never a `style` prop. The summary's share bar is an SVG rect, as the
  cost bar's segments are.
- **The matrix is `RowsTable`, with a sticky first column** (extends). Its rows, week labels, start lines and Total are
  the ones every table on the page uses, so By week and By project behave alike; it gains a flag that keeps the first
  column in place while the table scrolls sideways.
- **The check part is untouched** (reuses). `reviewer.cost`, `tester.cost`, `seeder.cost` and `specReview.cost` stay,
  built by the same call that fills `roles`, and a test holds each equal to its row in `roles`.

## Goals

- Show which roles the hive's money goes to, and how that moves from week to week and project to project.
- Count the riders in the spec writer's session as the roles they are.
- Use only what the hive already records, and say plainly what it didn't.

## Non-goals

- Outcome measures for the roles outside Check: the planner's departures, spec issues found later, trips back per card.
- Project chats' tokens, the trust probe and usage reads: not recorded, or not a card's sessions.
- Exact subagent output tokens (still counted low, as on Tokens), a split by model within a role, budgets, pacing,
  charts over time and a date-range picker.
- Any change to the check roles' figures.

## Design

### The rows

| Row | Key | Its turns |
| --- | --- | --- |
| Product owner | `product-owner` | the role's sessions |
| Setup | `setup` | the role's sessions |
| Designer | `designer` | the role's sessions, every mockup version's included |
| Spec writer | `spec-writer` | `spec-writer` turns with no rider label: none, or "Resumed after a restart" |
| Blind spec review | `spec-reviewer` | the role's sessions |
| Applying the review | `review-findings` | `spec-writer` turns labelled "Review findings" |
| Planner | `planner` | the role's sessions |
| Developer | `developer` | the role's sessions; its subagents' tokens are in its turns |
| Reviewer | `reviewer` | the role's sessions |
| Tester | `tester` | the role's sessions |
| Seeder | `seeder` | the role's sessions, Check's and Try it's |
| Spec keeper | `spec-keeper` | `spec-writer` turns labelled "Spec keeper · …": batch, as built, blocked build, your answers |
| Feedback reader | `feedback-reader` | `spec-writer` turns labelled "Feedback reader · …" |
| Spec amender | `spec-amender` | `spec-writer` turns labelled "Spec amender · …" |
| Committer | `committer` | the role's sessions |

`spendRoleOf(sessionRole, label)` in `stats/statsView.ts` picks the key: on a `spec-writer` session, the label without
" · resumed after a restart" is matched by its start against the rider labels, and anything else is the session's
role. A session from before turns were recorded has no label and counts as one unrecorded turn of its session's role,
as today: a spec writer session from then may have carried keeper work, which can't be told apart. The labels have
been stored since turns were, so no labelled kind of turn is lost. `StatsTurnRow` and `statsTurns()` gain the turn's
`label`. Tests pin the labels as they're stored today, written out by hand, so renaming one in `turnLabel` still has
to read the old rows, as `reviewNote.test.ts` pins the review's note.

### The view

```ts
interface StatsFigures {
  // … every field as today …
  /** Every card session's cost by row key: SPEND_ROLES' keys, and any other session role. Only keys with a cost. */
  roles: Record<string, Cost>;
}
export const SPEND_ROLES = ["product-owner", "setup", "designer", "spec-writer", "spec-reviewer", "review-findings",
  "planner", "developer", "reviewer", "tester", "seeder", "spec-keeper", "feedback-reader", "spec-amender",
  "committer"] as const;
```

`addRoleCost` in `statsView` adds each cost to `hive.cost` and to `roles[spendRoleOf(…)]`, then to the check role's own
cost as today. `addFigures` adds `roles` key by key with `addCost`, a key one side lacks counting as `emptyCost()`. A
test holds, for every cell, that `roles` summed field by field equals `hive.cost`.

### Where the money goes

A panel at the top of the page, above Cost against catches, built from the shown cells' sum as the rest is:

- **The hive's spend:** `hive.cost`'s ≈ dollars as the figure, with its tokens, its time, and "n turns, m roles" under
  it, where m counts the rows the table shows: `SPEND_ROLES`' 15, plus any other key in the shown cells.
- **The table:** Role, Turns, Time, Tokens, ≈ Dollars, Share of the hive's spend. The rows are `SPEND_ROLES` in order,
  then any other key in the shown cells, alphabetically, under its role name. The four check roles keep their
  `--color-stats-*` swatch before their name; the others keep its room, empty, so the names line up. The four rows in
  the spec writer's session carry a second line, "In the spec writer's session". A Total row closes it with
  `hive.cost`'s figures and 100%.
- **Share** is the row's ≈ dollars over the hive's, in the projects shown: a whole percent, "< 1%" above 0 and under
  0.5%, and "–" (the page's `NO_FIGURE`) for a row with no turns, and for every row while the hive's ≈ dollars in the
  projects shown are 0, as Cost against catches' share does today. It takes its row's tokens gap, so a row whose tokens weren't recorded reads
  "Not recorded". Beside the figure, a thin bar (an SVG track and fill rect) in the role's check color, or in
  `--color-stats-share` for the rest.
- A role with no turns in the projects shown reads 0 turns, "0 min", 0 tokens and ≈ $0.00: a true 0, as an empty
  week's is today.
- A note under the table: the spec writer's session also runs the spec keeper, the feedback reader, the spec amender
  and the applying of the blind review's findings, and each has its own row.

### Every role by week, or by project

A second panel, titled "Every role by week" or "Every role by project" with the page's Rows choice. It's `RowsTable`
with the page's `rows` and `total`, `weekNotes={["tokens"]}` ("Token counts from …" under that week), and a new
`stickyFirst` flag. Columns: Week or Project, one per row of the summary table in the same order (headings wrap onto
two lines), and Total, set off by a left border.

- **A role's cell** is its ≈ dollars in that row, with the usual gap ("Not recorded", or "some not recorded" under
  it), and "–" in the subtle text color when the role has no turns there. Its `data-share` step is its dollars over the
  row's, rounded to a tenth, and "0" when the row's ≈ dollars are 0; CSS mixes `--color-stats-share` from nothing up to `--stats-share-max`. The Total column
  isn't shaded. The cell's `title` gives the share as a percent; the summary table shows shares without hover.
- **The Total column** is the row's `hive.cost` ≈ dollars, with its gap.
- **Under the table:** "≈ Dollars in every cell. Scroll sideways for every role." and a key, a ramp from nothing to the
  share color, "Shading: the role's share of its row".
- **On the phone**, it scrolls sideways in its own box like the page's other tables, and the sticky first column stays
  narrow, its lines wrapping, so a role's column shows beside it.

New tokens in `tokens.css`, light and dark: `--color-stats-share`, `--stats-share-max`, `--stats-share-bar-width`,
`--stats-share-bar-height`.

### The page's words

- **Head:** "What every role costs, and what the reviewer, tester, seeder and blind spec review catch for theirs.
  Dollars are estimated at API list prices, from the Tokens page's table."
- **☰:** Stats' line becomes "What every role costs, and what the check roles catch", on the Mac and in the phone's
  sheet.
- **How these are counted** gains **Roles** (every session a card runs, by its role, setup and the committer
  included; the spec writer's labelled turns count as their own roles, and Applying the review is in the spec writer's
  row on the Tokens page; project chats, the trust probe and usage reads aren't counted) and **Share of the hive's
  spend** (a row's dollars over every row's, in the projects shown; a turn with no token count is left out of both).
  **Time** adds that a turn which asked you something counts its wait for your answer, which is why the chat roles
  read in hours or days.

### The docs

CONCEPT.md's Stats bullet says it shows what every role costs, then the check roles against their catches.
ARCHITECTURE.md's `stats.ts` line names `SPEND_ROLES`. `docs/architecture/api.md`'s `GET /api/stats` line says each
cell carries every role's cost, and `frontend.md`'s Stats paragraph names the two new panels and the share tokens. A
changelog entry cites `2026-12-17-stats-page-for-the-check-roles`.

## Open questions

- **Q:** Should Time leave out a turn's wait for your answer? **Default:** no. It's the turn's time, as the check
  roles' is, and the fold says it includes the wait; leaving it out would need question times read per turn.
- **Q:** Should the matrix offer tokens or turns as well as dollars? **Default:** no, dollars only; the summary table
  carries the rest for the projects shown.
- **Q:** Should a role with no turns in the projects shown be left out of the summary? **Default:** no, every row
  shows, so the list doesn't jump when the filter changes.

## Alternatives considered

- **A second route for the roles' costs.** Rejected: the cell already reads every turn for `hive.cost`, and a second
  route would need its own filter sums.
- **Count Review findings as the spec writer's, as the Tokens page does.** Rejected in Refine: its own row shows the
  blind review's full cost, the review plus the work it causes.
- **Shading as a continuous mix from a `--share` set per cell.** The mockup's way, but it needs a per-cell style;
  ten steps look the same at a glance and keep to the data-attribute rule.
- **A switch to turn the shading off.** Dropped in Mockup: shading stays on.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead settles `shared/stats.ts` (`roles`, `SPEND_ROLES`, `addFigures`)
  and builds the backend: `spendRoleOf`, the label on `StatsTurnRow`, `statsView`'s split, and their tests. Once the
  types are settled, one subagent builds the two panels in `pages/Stats.tsx`, `RowsTable`'s sticky flag, the CSS, the
  tokens, `statsWords.ts`, the fold, ☰'s line and the page's tests. The lead finishes with the docs and the changelog.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The label split and the exact-sum rule carry the judgement; the page
  transcribes a settled view and the mockup's look, now in this spec's words.
