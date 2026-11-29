# A Tokens page on every card: tokens, subagents and dollars by lane and round

Every turn the hive runs for a card now records what it used when it ends: input, cache write, cache read and output
tokens, per model, split between the session and each subagent it started. Each visit to a lane is a `lane_visits` row,
and a turn counts in the visit open when it started. The card's ☰ menu (Sessions, Tokens, Delete card) opens a Tokens
page with every lane and round, totals, and dollars estimated from `PRICES` in `shared/prices.ts`.
Spec: `docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md`.

## Detail
- **The count was checked live against the result's `modelUsage`.** A throwaway script ran fresh `query()` sessions
  with the runner's options (`forwardSubagentText`, `includePartialMessages`, auto mode, the setting sources, no
  resume, `persistSession: false`), fed every message to `TokenCounter`, and compared it per model with `modelUsage`.
  To rerun it, do the same on a spec review and on a developer turn that starts two Explore subagents.
  - **First run, assistant messages only:** input and both cache figures matched exactly, but output didn't. The spec
    review (Fable) counted 43 of 6,135 output tokens. Claude Code's assistant messages carry each response's figures
    from its start, as the SDK's own docs say ("message.usage is not final").
  - **Fix, as the spec planned:** the counter also reads each response's `message_start` and `message_delta` stream
    events, keeping the largest figure of each kind.
  - **Rerun on the counter itself:** the spec review (Fable, no subagents) matched `modelUsage` exactly, 0.00% on all
    four kinds. On the developer turn (Opus, two Explore subagents on Opus), input, cache write and cache read matched
    exactly, but output was 2,211 of 5,023 (−56%). An earlier run of the same turn gave 3,227 of 12,587.
  - **The gap is the subagents' output:** their stream events never reach the host, and their assistant messages hold
    only start-of-response figures. It's reported as a spec issue, as the spec asks. Until it's settled, the page's
    price fold says a subagent's output tokens come out low.
  - **Haiku appears only in `modelUsage`** on both turns: about 1,300 input and 16–256 output tokens, from Claude
    Code's own side calls, such as the session title. Skipped, as the spec says.
- **`<synthetic>` messages are skipped,** such as Claude Code's "No response requested.", so no zero `<synthetic>` row
  appears.
- **Startup backfill:** every card outside Ideas and Done with no open visit gets one for its current lane, from the
  moment of startup. Its older turns have no `visit_id`, and older sessions may have no turn rows at all. Both land in
  a first round of the session's own lane, "Before rounds were recorded", as "Not recorded", never as 0.
- **Every session that started before the card's first visit gets its own "Not recorded" row** in that round, even
  when only a later ride of it was recorded, such as a keeper turn. Its earliest turns ran before anything was
  counted.
- **A session with no turn rows that started after the card's first visit gets no row:** it never got as far as a
  turn, for example because its role file couldn't be loaded.
- **A turn cut off by a restart loses its tokens.** `endOpenTurns("cut off")` leaves `usage` null, and the row says
  "Not recorded: cut off by a restart". A turn whose runner never started records empty usage, since it used nothing.
- **A stopped or failed turn records what it streamed:** `SdkRunner` puts `usage` on every outcome. A `turn.done`
  that rejects records null.
- **1-hour cache writes are priced apart** from 5-minute ones, at the 1-hour rate. This departs from the mockup's
  single Cache write price. It matters in practice: the live setup turns' cache writes were all 1-hour.
- **`tokens.updated` is also sent when a turn's row is inserted,** not only when its usage is written. A background
  turn (setup) sends no `turn.started`, and the page couldn't show it running. Seen live: a re-run setup appeared only
  once it had ended.
- **A card total with nothing recorded says "Not recorded"** (or "Counted when the turns end" while turns run), with
  dashes in the four boxes, never ≈ $0.00. The ☰ menu's Tokens item shows no figure then.
- `lane_visits.outcome` stays empty until the Lane history page needs it. `updateCard` opens visits inside its own
  transaction, a savepoint when the caller already holds one (`amend()`), so the move and its visits land together.
- **Verified live** on a scratch hive on the card's ports 5220/5221 with a real product owner and setup:
  - ☰ shows only Delete card in Ideas, then Sessions, Tokens and Delete card;
  - Product owner went from "Counted when the turn ends" to figures, and a re-run setup from running to figures, both
    without a reload;
  - the card total equals the lane total;
  - an older card seeded in SQLite showed "Not recorded" everywhere after the backfill;
  - ☰ → Delete card asked first, then deleted the card with its visits.

  **Not run live:** Build and Check rounds, the keeper batch and subagent rows on the page. Tests cover them, and the
  count check above ran real subagents through `TokenCounter`.
