# Tokens page per card: tokens, agents and dollars per lane and round

Every turn the hive runs for a card now records what it used when it ends: input, cache write, cache read and output
tokens, per model, split between the session itself and each subagent it started. The session runner counts them from
the SDK's own message stream. Each visit to a lane becomes a `LaneVisit` row, and a turn belongs to the visit that was
open when it started, so every round stays on its own row. A new **Tokens** page, opened from a new ☰ menu on the card
page, shows it all by lane and round, with totals and dollars estimated from a price table in the hive's own code.
The look is the approved mockup, `docs/mockups/agent-and-token-usage-for-card-e47395/tokens.html` and `card.html`.

## Outcome

**What you get:**

- A Tokens page for every card. It lists each lane the card has been in, and each visit to a lane as its own round.
  Every session and subagent in a round has its own row, with its input, cache write, cache read and output tokens and
  an estimated dollar figure. Totals are shown for the card and for each lane.
- A ☰ menu in the card page's top band, holding Sessions (with its count), Tokens (with the card's estimated dollars)
  and Delete card. It takes the place of the Sessions link and the Delete card button.
- Gaps are labelled, never shown as 0. A turn that's still running says "Counted when the turn ends", and a turn from
  before this change says "Not recorded".

**How to verify:**

- Start a new card and chat once in Refine, then open ☰ → Tokens. In Refine's Round 1, Product owner shows tokens and
  dollars once its turn ends. Setup shows "Counted when the turn ends" while it runs in the background, and then its
  figures once it's done, without a reload. The card's total equals the sum of its lane totals.
- Take a card through Check with a bug, so it goes back to Build and through Check again. Build and Check each show
  Round 1 and Round 2 as separate rows, and the spec keeper's batch shows in the Check round where it ran, as
  "Spec keeper · batch".
- Let a developer turn use subagents. Each subagent is its own indented row under Developer, with its own model and
  figures.
- Check the count against the SDK's own total. Take a spec review, and the first developer turn of a card that uses
  subagents: neither session was resumed, so the result's `modelUsage` covers exactly that one turn. For each model,
  the turn's stored tokens, the session's and its subagents' together, are within 2% of `modelUsage` for input, cache
  write and cache read. Output is within 2% on a turn without subagents. On a turn with subagents it comes out lower,
  because a subagent's output is counted low, and the page's "How dollars are estimated" fold says so.
- Open a card that began before this change. Its earlier sessions say "Not recorded", and none of them shows 0.
  ☰ → Delete card still asks first and deletes the card.

## Key decisions

- **Count from the stream, once per API response** (new). `SdkRunner` reads `message.usage` and `message.model` from
  every assistant message, the session's own and every subagent's, and counts each response once, by `message.id`.
  `parent_tool_use_id` says whose it is: null for the session, otherwise the Agent call that started the subagent. The
  runner turns on `forwardSubagentText: true`, because without it the SDK drops a subagent's text-only messages and
  their usage with them. The session's own final figures come from each response's `message_delta` stream event. A
  subagent's stream events never reach the host, so its output tokens are counted low. The result's `modelUsage` is
  rejected as the source (see Alternatives considered), but it is the reference the count is checked against.
- **Usage lives on the turn row** (extends). `turns` gets a `usage` JSON column, written by `HiveDb.endTurn` from the
  runner's outcome. Null means not recorded. This covers every turn of a card, since all of them end in `endTurn`: chat
  lanes, setup, the spec reviewer, the keeper's turns and the committer.
- **`LaneVisit` is built now** (new). ARCHITECTURE lists the table, but the code has none. Visits are opened and closed
  inside `HiveDb.updateCard` whenever the lane changes, the same place that already restarts `waiting_since`, so no
  move in `hive.ts` can skip one. Each visit also records the open amendment, for the "Amendment 1" chip.
- **A turn counts in the visit open when it starts** (new). `insertTurn` stores the card's open visit in `turns.visit_id`
  in the same INSERT, the way `insertSession` takes `cwd`. A developer turn that ends by moving the card to Check stays
  in Build. A keeper batch run while the card is in Check counts in Check.
- **Dollars are worked out at read time from a shared price table** (new). `packages/shared/src/prices.ts` holds the
  table, updated by hand. Fixing a price changes the dollars of every card, including old ones. 1-hour cache writes are
  counted apart from 5-minute ones and priced at 2× input, not 1.25×. This departs from the mockup's single Cache
  write price.
- **The card page gets a ☰ menu** (extends). It follows `HeaderMenu`'s disclosure pattern: a button and a list, not an
  ARIA menu, closed by an outside click or Escape. Delete card in it opens `DeleteCard`'s existing confirm row.
- **One new SSE event, `tokens.updated { cardId }`** (extends). It's sent when a turn's row is inserted and when its
  usage is written. Setup and the committer send no `turn.started` or `turn.ended`, so the page couldn't otherwise tell
  when they start running or when their figures arrive.

## Goals

- See where a card's work went: which lane, which round, which session or subagent, and what it would have cost on the
  API.
- Keep the figures in the hive's own database, so they outlast Done and Claude Code deleting old transcripts.

## Non-goals

- Budgets, limits, or pacing near the plan's limits.
- Usage outside cards: project chats, the `/usage` read, the trust probe.
- Totals across cards, and the Lane history page. `LaneVisit.outcome` stays empty until that page needs it.
- Turning a card's tokens into a share of the plan's usage windows.
- Fetching prices online.
- A ☰ menu on board tiles or For you entries.

## Design

### Counting a turn

A small pure class, `sessions/tokenCounter.ts`, is fed every SDK message, the way `ChecklistReader` is.

- **Assistant messages.** For each one it keys `message.usage` by `message.id`. Claude Code can emit one message per
  content block of a single response, so it keeps the largest value seen for each field and never adds two of them.
  The fields are `input_tokens`, `cache_creation_input_tokens` (with `cache_creation.ephemeral_1h_input_tokens` as its
  1-hour part), `cache_read_input_tokens` and `output_tokens`.
- **Stream events.** An assistant message carries its response's figures from the start of the response: input and
  cache are final there, but output isn't. So the counter also reads the session's `message_start` and `message_delta`
  stream events, which `includePartialMessages` turns on. A response's `message_start` names it, and its
  `message_delta` carries its final figures, kept by the same largest-value rule. A subagent's stream events never reach
  the host, so a subagent is counted from its assistant messages alone: its input and cache are exact, and its output is
  low.
- **Agent and Task calls** (`tool_use` blocks named `Agent` or `Task`, at any depth). These give each subagent its label,
  from the call's `description`, and its `subagent_type`. A subagent started by some other call, such as a Skill that
  runs in a subagent or a Workflow, is still its own row. Its label is that tool's name, and its `type` is null.

At the end of the turn the counter adds the responses up, by owner and model:

```ts
/** cacheWrite includes cacheWrite1h, as the SDK's own figures do. */
type TokenCounts = { input: number; cacheWrite: number; cacheWrite1h: number; cacheRead: number; output: number };
type TurnUsage = {
  own: Record<string, TokenCounts>; // by model id
  subagents: { id: string; label: string; type: string | null; models: Record<string, TokenCounts> }[];
};
```

`TurnOutcome` gets an optional `usage: TurnUsage` on both of its kinds, so a stopped or failed turn still records what
it streamed. Tests give the fake runner's outcome a `usage`. The counter is tested on its own with scripted SDK
messages, like the checklist reader.

The count leaves some calls out. Claude Code's calls outside the conversation never arrive as assistant messages:
compaction summaries, session titles, and auto mode's classifier. So the figures can come out slightly low, and the
price fold on the page says so.

**Checking the count.** The count is checked against the result's `modelUsage` on turns from sessions that were never
resumed, where `modelUsage` covers that one turn and nothing earlier. One is a spec review. The other is a card's first
developer turn that uses subagents. A model that appears only in `modelUsage` is left out of the comparison, since it
comes from one of Claude Code's own side calls, such as a Haiku title.

- **The session's own figures and every subagent's input and cache** must be within 2% of `modelUsage`. On the build's
  check, they matched exactly.
- **A subagent's output** is counted low, because only the start of each of its responses reaches the host. On the
  build's check, a developer turn with two Explore subagents counted 2,211 of 5,023 Opus output tokens. The page's
  "How dollars are estimated" fold says a subagent's output comes out low. The gap is accepted. Two ways of closing it
  were left for later: taking a completed Agent call's own figures from its result, and reading the subagent's
  transcript after the turn.

The measured figures are in the changelog entry, under Detail.

### What the hive stores

- **`lane_visits`:** id, card_id, lane, n (1, 2… per card and lane), entered_at, left_at, amendment_id, outcome (unused
  for now).
  - `insertCard` opens the Ideas visit.
  - `updateCard`, when `patch.lane` differs from the stored lane, closes the open visit and opens the next one. Both
    happen in the same transaction as the UPDATE. The new visit takes the card's `amendment` as it stands after the
    UPDATE, which is why `amend()` setting `lane: "spec"` and `amendment` in one patch gives Spec its chip, and why
    `moveToTryIt` clearing `amendment` leaves Try it without one.
- **Turns** get two columns. `visit_id` is filled by `insertTurn` from the card's open visit. `usage` is filled by
  `endTurn(id, outcome, usage)`.
  - A turn whose runner never started records empty usage, because it used nothing.
  - A turn ended by `endOpenTurns("cut off")` at startup keeps `usage` null. Its tokens are lost with the process.
- **Startup backfill:** every card outside Ideas and Done that has no open visit gets one for its current lane. Its
  turns are counted from then on. Its older sessions have turns with no `visit_id`, or no turn rows at all.
- **Delete card** also deletes the card's `lane_visits`. Removing a project deletes its cards the same way.

### The Tokens view

`GET /api/cards/:id/tokens` returns the card's lanes in board order, from Refine to Ship. Ideas and Done are left out,
since no session runs there.

- **Rounds.** Each lane lists its visits as rounds, oldest first, each with n, its amendment number, and when it
  started and ended. A lane that has old sessions with no visit gets a first round, "Before rounds were recorded".
- **Rows in a round.** There is one row per session for its own turns in that visit, and one more for each kind of turn
  that rode in that session there, named by the turn label without its "· resumed after a restart" suffix.
  - Examples of ridden turns: "Spec keeper · batch" and "Spec amender · Amendment 1".
  - "Review findings" counts as the spec writer's own turn, as the mockup shows.
- **Subagent rows** come under the session row whose turn started them, in call order.
- **What each row carries:** the role, the session id, the turn label, and its turn counts: all turns, running,
  not recorded and cut off. It also carries its tokens by model.
- **Sums and dollars** are left to pure functions in `packages/shared/src/prices.ts`, so the page and the ☰ menu add
  up the same way.

The page refetches on `tokens.updated`, `turn.started` and `card.updated` for its card. `tokens.updated` comes when
any turn's row is inserted, which shows a new running row, a background setup's included, and again when its usage is
written. `card.updated` covers a lane change, which opens a new round.

### Dollars

`PRICES` is copied from the "Model pricing" table on https://platform.claude.com/docs/en/about-claude/pricing, with the
same five prices per million tokens for each model. `PRICES_UPDATED` is the date it was last checked against that page.
Updating it by hand means copying that page's rows. The values below were checked against the page on 2026-11-29:

| Model | Input | Output | Cache read | Cache write, 5 min | Cache write, 1 h |
| --- | --- | --- | --- | --- | --- |
| Opus 5.5 `claude-opus-5-5` | 4 | 20 | 0.20 | 5 | 8 |
| Sonnet 5.5 `claude-sonnet-5-5` | 2 | 10 | 0.10 | 2.50 | 4 |
| Haiku 5.5 `claude-haiku-5-5` | 0.10 | 0.50 | 0.01 | 0.125 | 0.20 |
| Fable 5.2 `claude-fable-5-2` | 8 | 40 | 0.20 | 10 | 16 |

- **Matching a model.** A stored model id matches the entry whose id it starts with, so a suffix such as a date or
  `[1m]` still finds its price.
- **A model with no entry.** Its tokens still count, and its dollars show "–". The card total then says it leaves those
  tokens out.
- **Showing dollars.** Figures are shown as "≈ $1.34", or as "< $0.01" for a sliver.

### The page

The page is at `/cards/:id/tokens`. Its look is the mockup's `tokens.html`:

- **Top:** a back link to the card, the title "Tokens", and a line saying the dollars are an estimate at API list
  prices.
- **Card total:** the card's ≈ dollars, its total tokens, how many sessions and subagents ran, a box for each kind of
  token, and a line splitting the total by model.
  - The label says "so far" while turns run, and "what was recorded" when some weren't.
  - A note names the running turns, or the lanes and rounds that weren't recorded.
- **One panel per lane,** with the lane's total on its heading, or "Not recorded" when nothing in it was.
- **The table:**
  - Each round is a shaded row with its own sums, an "Amendment n" chip when it has one, and its start time and
    length ("since 12 min" while it's open). A round in which no session ran says so.
  - Each session's row links to its feed on the Sessions page, `/cards/:id/sessions/:sessionId`.
  - Its meta line says how many turns, and "in the spec writer's session" for a ridden turn.
  - The model cell shows the main model, plus "+ Haiku" for any other model, with the split in its title.
  - A running row says "Counted when the turn ends". A not-recorded row says "Not recorded: ran before the hive counted
    tokens", or "Not recorded: cut off by a restart".
- **"How dollars are estimated":** a fold at the bottom. It shows the price table and its date, and links to the
  pricing page it was copied from. It says your subscription isn't billed per token, that Claude Code's calls outside
  the conversation aren't counted, and that a subagent's output tokens come out low.

Role names come from `sessionWords.ts`'s `roleName`, as on the Sessions page.

### The card's ☰ menu

`CardMenu` replaces `SessionsLink` and Delete card's opening button at the end of the top band, as `card.html` shows.

- **Sessions** shows its count. The count is kept current the way `SessionsLink` keeps it now.
- **Tokens** shows the card's ≈ dollars, read from the tokens endpoint when the menu opens.
- **Delete card** comes after a rule. It closes the menu and opens `DeleteCard`'s confirm row, which is unchanged.

A card with no sessions yet, which is always the case in Ideas, shows only Delete card.

### Docs

- **CONCEPT, Out of Scope:** "Cost tracking and budgets" becomes "Budgets".
- **CONCEPT, The Page:** gains Tokens. Sessions is now reached from the card's ☰ menu, which also holds Tokens and
  Delete card.
- **CONCEPT, Card:** its list gains "what each lane and round used".
- **ARCHITECTURE:** brought up to date in the Data Model (`LaneVisit` with `amendment`, `Turn` with `visitId` and
  `usage`), the API (`GET /api/cards/:id/tokens`), the SSE list (`tokens.updated`), the Sessions section
  (`forwardSubagentText`), the Project Structure (`shared/prices.ts`, the Tokens page) and the overview diagram's list
  of pages.

## Open questions

- **Q:** Check counts its own rounds, and starts again at 1 after keeper fixes. On the Tokens page, "Round 3" of Check
  can therefore be Check's own round 1. How should that show? **Default:** keep numbering visits, as the brief says.
  The reviewer's and tester's rows add their session label to their meta line ("1 turn · round 1"), so the difference
  is visible.
- **Q:** The pricing page has a second Haiku 5.5 row, 5× higher, for a request whose prompt is over 100K tokens
  (cache reads and writes included). Should the estimate price those calls apart?
  **Default:** no. Every Haiku call is priced at the lower price, and the fold says so. Haiku runs only in subagents
  here, and costs little next to Opus.
- **Q:** Should a turn's usage be written as it streams, so a turn cut off by a restart keeps what it used?
  **Default:** no. The brief says usage is recorded when a turn ends, and a cut-off turn says so on its row.

## Alternatives considered

- **The result's `modelUsage`.** It's cumulative over the whole `query()` call. Per its own type docs, a resumed
  session "continues from the totals its transcript saved, when it has them". That makes a resumed turn's share
  impossible to tell reliably, and it doesn't split by subagent. It does include compaction, which the stream misses.
- **The Agent tool result's `usage`.** Background subagents return "launched" at once and report only `total_tokens`.
  Its fields also look like the last call's figures, not the subagent's sum.
- **Reading the transcript after the turn.** Turn boundaries in the file can only be told by timestamp, and the stream
  already carries every message, subagents' included.
- **Rounds worked out from events.** No event records a lane change, and `waiting_since` only tracks waits.
- **The SDK's `costUSD`.** The brief asks for the hive's own price table, and `costUSD` can be at managed rates.
- **Dollars fixed when the turn ends.** A corrected price would then leave older cards wrong.
- **Storing `modelUsage` on every turn as a cross-check.** Not chosen: one check against it during the build, on
  sessions that were never resumed, settles whether the count is right.
- **Leaving the count unchecked, as an estimate.** Not chosen: a count that is wrong by a large factor would get through
  Check and Try it without anyone noticing.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds the backend and shared core: `sessions/tokenCounter.ts` and
  its wiring in `sdkRunner.ts`, the `lane_visits` table and the turn columns in `db/index.ts`, the tokens view and its
  route, `shared/prices.ts` with the view's types, and the CONCEPT and ARCHITECTURE edits. Once the view's types are
  settled, one subagent builds the frontend from the mockup: `pages/Tokens.tsx`, `CardMenu` in `pages/Card.tsx`, and
  their tests.
- **Opus 5.5 for the lead, Sonnet 5.5 for the frontend.** The counting rules and the visit bookkeeping are the
  `(new)` decisions that need judgment. The page transcribes an approved mockup against a fixed shape.

## Amendments

- 2026-11-29: `tokens.updated` is also sent when a turn's row is inserted, not only when its usage is written. A background setup sends no `turn.started`, so without it the Tokens page couldn't show setup running, as How to verify asks.
- 2026-11-29: A subagent's output tokens are counted low, and the 2% check against `modelUsage` covers only the session's own figures and the subagents' input and cache. A subagent's stream events never reach the host, its assistant messages carry only start-of-response output, and you chose to keep it as built.
