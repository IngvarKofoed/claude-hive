# Usage status

The hive runs many Claude sessions at once on your subscription, yet the page gives no sign of how close you are to
the plan's session (5-hour) and weekly limits. This card adds a small usage meter to the header on every view, showing
the session window and the weekly all-models window. Clicking it opens a **Usage** page with everything Claude Code's
`/usage` shows: every window the server lists, with % used and reset time, and the "What's contributing to your
usage?" tips for the last 24 hours and 7 days. The backend reads it by running `/usage` as a one-off query on the
Agent SDK, which costs no tokens. It reads it again every 5 minutes and shortly after session turns end, and pushes it
to the page over SSE. Colour follows the server's own severity. Nothing else happens near a limit.

The look is the approved mockup: `docs/mockups/usage-status-39e4aa/index.html` (the header meter, on the Board) and
`usage.html` (the Usage page), with their styles in that folder's `app.css` ("New: the usage meter" and the Usage
page sections) and new tokens at the bottom of its `tokens.css`. The purple "Mockup states" box isn't part of the app.

## Outcome

**What you get:**

- **A usage meter in the header** on every view, right of the version and before New idea: `Session ▬ 16%` and
  `Week ▬ 2%`, each bar in the server's colour (grey when normal, orange at warning, red at critical). It stays current
  without a reload. Its tooltip gives both reset times and when it was last read.
- **A Usage page** (click the meter) listing every window Claude Code reports, in the server's order (current session,
  current week for all models, current week per model such as Fable), each with % used, a bar and its reset time.
- **The tips** on the same page: "What's contributing to your usage?" for the last 24 h and 7 days, with each tip's
  share and the top skills, subagents and MCP servers. They come from the latest read, so they show at once with the
  windows and follow every read.
- **Honest states:** "Reading usage…" right after the hive starts, "No plan limits" when Claude Code isn't on a plan
  with limits, and "Usage unavailable" when a read fails. The page then shows the error, with the last numbers greyed
  and marked as possibly out of date.

**How to verify:**

- Start the hive and open the board. Within a few seconds the header shows Session and Week percentages that match
  `claude -p "/usage"` run in a terminal.
- Click the meter. The Usage page lists the same windows as `/usage`, Fable's included, with the same reset times.
  The tips panel shows the 24 h and 7-day tips at once, and they match `/usage`'s text.
- With the board open in two tabs, run a turn on any card. Within about a minute of the turn ending, the meter's
  tooltip in both tabs says it was read just now, and any changed percentage shows without a reload.
- Turn off the network and wait for the next read and its retry 30 s later. The header says "Usage unavailable",
  never "No plan limits". The Usage page shows the error, when the hive tries again, and the last numbers greyed, with
  when they were read. Turn the network back on: the next read brings the meter back.

## Key decisions

- **Read by running `/usage` as a one-off SDK query** (extends the trust probe's pattern in
  `sessions/trustProbe.ts`). `query()` with the prompt `/usage`, `persistSession: false`, `tools: []`,
  `strictMcpConfig: true` and hooks off (`settings: { disableAllHooks: true }`), on the SDK's bundled Claude Code. The
  windows come from `usage_report` on the synthetic assistant message, and the tips from that message's text. Checked
  on 2026-11-29: $0, 0 turns, about 4 s with startup, and no hook ran. We don't spawn `claude -p` as the brief's
  command does: that would depend on whatever `claude` is on PATH, while the SDK's own binary is the one every session
  runs on, with the same login.
- **The server's rows, verbatim** (new). Windows are `usage_report.rate_limits.limits`, in the server's order,
  classified on `kind` and never on a label. `severity` is passed through as the server sent it, and the hive never
  grades a percentage itself. The header picks the rows of kind `session` and `weekly_all`.
- **Tips parsed from `/usage`'s text, with the raw text as fallback** (new). The structured `usage_report` carries no
  tips. The only structured tips are on the SDK's experimental control request (see Alternatives). A small parser
  turns the text into periods, tips and top lists. If any line doesn't parse, the page shows the section's raw text
  instead, so a changed format degrades and doesn't break.
- **A `UsageService` beside the Hive, holding its state in memory** (new). It lives in `packages/backend/src/usage/`
  and is built in `server.ts` next to `ProjectChats`. The last read isn't stored in SQLite: a restart reads again in
  seconds, and old numbers must never come back looking current.
- **Reads at startup, every 5 minutes, and after turns** (new). Turn ends are caught by wrapping the
  `SessionRunner` in `server.ts`, so `Hive` and `ProjectChats` don't change. Only one read runs at a time. Reads
  triggered by turns are throttled to one a minute, so a burst of turn ends costs one read.
- **One endpoint and one event, tips included** (extends the API and the event stream). Every read already pays for
  the tips, so the service keeps the last read's parsed tips in `UsageInfo`, beside the windows. `GET /api/usage`
  (already in ARCHITECTURE.md) answers the held state at once. Every finished read goes out as a `usage.updated`
  event. The page keeps it in a `UsageProvider`, as `ForYouProvider` does for For you. Opening the Usage page starts
  no read.
- **A failed read is a state, not old numbers** (new). `UsageInfo.status` is `reading`, `ok`, `no-limits` or
  `failed`. The header shows numbers only when it's `ok`. When it's `failed`, the page greys the last good windows and
  says when they were read. A failure is retried once after 30 s, so a Mac waking before its network is up doesn't
  hide the meter for 5 minutes. `no-limits` is only possible before any read in this run has been `ok`: after that,
  a read without rows is `failed`.
- **Bars drawn as SVG, with the width as an attribute** (new). The no-inline-styles rule (`styles/rules.test.ts`)
  rules out `style={{ width }}`. A `UsageBar` renders `<svg viewBox="0 0 100 1">` with a fill `<rect width={percent}>`,
  coloured from CSS through `data-severity`. The width is data, not look, so the rule's intent holds.

## Goals

- See at a glance, on every view, how much of the session and weekly limits is used.
- See everything `/usage` shows without leaving the hive.
- Never show a stale or missing reading as if it were current.

## Non-goals

- Pausing or slowing lanes near a limit, or a For you entry about it (CONCEPT.md Open question 5).
- Cost tracking, budgets, or token use per card or session.
- Extra usage: showing its spend, buying it or changing its settings.
- A history of usage over time.
- Fix actions for the tips (the SDK has a `fix` field for some recommendations). The tips are read-only here.

## Design

### Reading `/usage`

`usage/sdkUsage.ts` implements a `UsageSource` interface with one method, `read(): Promise<UsageRead>`. Tests replace
it with a fake, as they replace the session runner. A read is one `query()`:

- **prompt** `/usage`, through an `InputQueue` (the same input type the runner and the trust probe use);
- **cwd** the OS temp folder, so no project's settings or CLAUDE.md load. **settingSources** `SETTING_SOURCES`, as
  every session has, so the read uses the same account and environment as the hive's sessions;
- **`settings: { disableAllHooks: true }`.** The user's settings still give the login and environment, but none of
  their hooks, or their plugins' hooks, run. Otherwise a SessionStart hook would fire on every read, all day. Checked on
  2026-11-29: with it, a read sent no `hook_started` message and still returned every row;
- **`strictMcpConfig: true`, `tools: []`, `persistSession: false`.** No MCP server starts: the product owner saw a
  run hang while the user's MCP servers loaded. No transcript is written. No model is called;
- **`abortController`**, aborted after 30 s.

From the messages it keeps the assistant message's `usage_report` and text, and the `result`'s subtype. Then
`classify()` decides the status. It's given whether any read since the hive started has been `ok`:

| What came back | Status |
| --- | --- |
| An error, a timeout, or a `result` that isn't `success` | `failed`, with the error (e.g. "Claude Code didn't answer within 30 s") |
| `usage_report.rate_limits.limits` is a non-empty array | `ok`, with those rows as windows |
| `limits` is `null` while `rate_limits` is there | `failed`: the SDK says `limits` is null while Claude Code's own usage fetch fails |
| No `usage_report`, `rate_limits` null, or `limits` empty, after an `ok` read in this run | `failed` ("Claude Code returned no plan usage"): a plan doesn't vanish mid-run, so this is a fetch that failed |
| The same, with no `ok` read yet in this run | `no-limits`: an API key or another login without plan limits |

Two cases still land on `no-limits` wrongly, because they look the same as no plan: a long-lived token without the
profile scope, and a hive that starts while Claude Code can't reach claude.ai, if that comes back as `rate_limits`
null. Both are known gaps. The second fixes itself on the first `ok` read, and the page's wording says only that no
plan limits could be shown.

### The service

`usage/index.ts` holds `UsageService`. It's built in `server.ts` with the source and the `EventHub`.

- **State:** the current `UsageInfo`. It starts as `reading`, and the first read starts at once.
- **One read at a time.** `read()` returns the read in flight if there is one, otherwise starts one. When it ends,
  the state is updated and `usage.updated` is emitted, whatever the outcome.
- **Timer:** a read every 5 minutes (`USAGE_REFRESH_MS`), unref'd so it never keeps the process alive. A failed read
  is retried once after 30 s (`USAGE_RETRY_MS`). If the retry fails too, the next try is the 5-minute tick.
  `nextReadAt` says when the next read runs, for the page's "tries again in 30 s" or "in 5 min".
- **After a turn:** `afterTurn()` reads at once if no read has started in the last 60 s. Otherwise it schedules one
  read for 60 s after the last one started. Further turn ends before then add nothing.
- **Turn ends** come from `refreshUsageAfterTurns(runner, usage)`, a `SessionRunner` wrapper in `usage/index.ts`. Its
  `start()` passes through and calls `usage.afterTurn()` when the turn's `done` settles. `server.ts` gives the
  wrapped runner to both `Hive` and `ProjectChats`. The trust probe and the usage read itself don't go through the
  runner, so they don't trigger reads.
- **On `failed`**, `windows`, `tips` and `readAt` keep the last good read, and `error` says what went wrong. On `ok`
  they're replaced. `no-limits` only happens before any `ok` read, so there are no windows to keep, and its `tips` are
  that read's.

### Shared types

In `packages/shared/src/index.ts`:

```ts
export interface UsageWindow {
  kind: string;            // the server's: "session", "weekly_all", "weekly_scoped", …
  label: string;           // "Current session", "Current week (all models)", "Current week (Fable)"
  percent: number;         // 0–100
  resetsAt: string | null; // ISO
  severity: string;        // the server's: "normal", "warning", "critical", …
}
export interface UsageInfo {
  status: "reading" | "ok" | "no-limits" | "failed";
  windows: UsageWindow[];  // the last good read; greyed on the page when failed
  tips: UsageTips | null;  // the last good read's; null before the first read ends
  readAt: string | null;   // when `windows` and `tips` were read
  error: string | null;    // when failed
  nextReadAt: string | null;
}
export type UsageTips =
  | { kind: "parsed"; note: string | null; periods: UsagePeriod[] }
  | { kind: "raw"; text: string };
// UsagePeriod: name, requests, sessions, tips [{ share, title, detail }], tops [{ name, items [{ name, share }] }]
```

The `label` is made in one place in the backend. `session` becomes "Current session", `weekly_all` becomes "Current
week (all models)", and `weekly_scoped` becomes "Current week (<scope's model or surface display name>)". An unknown
kind shows its `kind` in words, and so does a `weekly_scoped` row whose `scope` is null or names neither a model nor a
surface. The HiveEvent union gains `{ type: "usage.updated"; usage: UsageInfo }`.

### Tips

`usage/tips.ts` exports `parseTips(text)`. It takes the part of the text after "What's contributing to your
usage?": the note line under the heading, then one block per period. A period starts with a heading line such as
`Last 24h · 5213 requests · 141 sessions`. Its indented lines are either a tip (`60%  Title · detail`) or a top list
(`Top skills: /code-review 3%, /spec 2%`). Any other line inside the section makes the result `raw`, holding the
section's text. With no section at all (no plan, or a scan that failed), the result is `parsed` with no periods, and
the page says Claude Code listed nothing.

Each read that isn't `failed` runs `parseTips` on its text, and the result becomes `UsageInfo.tips`. It reaches the
page through `GET /api/usage` and `usage.updated` like the windows, so the Usage page shows the tips at once and
they follow every read.

### The page

- **`components/usage.tsx`** — `UsageProvider` and `useUsage()`, mounted in `main.tsx` beside `ForYouProvider`. It
  loads `GET /api/usage`, replaces the state on each `usage.updated` event, and loads again when the stream
  reconnects.
- **`components/UsageMeter.tsx`** — in `Header.tsx`, between the version and `NewIdea`. It's a `NavLink` to `/usage`,
  so it carries `aria-current` there. It's laid out inline as in the mockup, with both windows on one row. On `ok` it
  shows the `session` and `weekly_all` windows as "Session" and "Week", each a `UsageBar` and its %, with
  `data-severity` on each window. It shows only the ones the server sent, never a made-up 0%. When neither is there,
  it shows the plain note "Usage", still a link to the page. Its `aria-label` is "Usage: session 16% used, week 2%
  used", and its `title` gives both reset times and "Updated N min ago". Otherwise it shows a note instead: "Reading usage…", "No plan limits", or
  "Usage unavailable" in the stopped tone, with a title that explains.
- **`pages/Usage.tsx`** at `/usage`, laid out as `usage.html`:
  - a subtitle that says the numbers are read from Claude Code's `/usage`, and how long ago;
  - **Plan limits:** one row per window, with its label, "N% used", a `UsageBar`, and "Resets today at 11:00 · in
    4 h 41 min" in local time. `reading` shows a spinner line. `no-limits` shows the message. `failed` shows an alert
    line with the error and when the hive tries again (from `nextReadAt`), then the last windows greyed
    (`data-stale`) under "Last read at 05:38, 41 min ago. These may be out of date.";
  - **What's contributing to your usage?:** `UsageInfo.tips`, shown at once. Only while the status is `reading` does
    it show a spinner line and skeleton blocks. The two periods sit side by side, each with its name, request and
    session counts, its tips (share, title, detail) and its top lists as chips. A `raw` result shows the text in a
    monospace block. When the status is `failed`, the last tips stay, greyed like the windows.
- **Relative times** ("2 min ago", "in 4 h 41 min") re-render every 30 s while shown.
- **Tokens:** the mockup's `--color-usage-*`, `--usage-bar-height`, `--usage-meter-bar-width`,
  `--usage-meter-bar-height`, `--usage-page-width` and `--usage-share-col` move into `styles/tokens.css` as they are.

### Docs

The same change brings the source-of-truth docs up to date:

- **ARCHITECTURE.md:** `usage/` in Project Structure, the Usage page in the page list, and "every window and the
  tips" in `GET /api/usage`'s line. Risk 1 now notes that the meter exists and that pacing is still open.
- **CONCEPT.md:** Usage joins The Page. In Feasibility Notes, "Your plan's usage" moves from untested to tested on
  2026-11-29, through `/usage` and its `usage_report`.

## Open questions

- **Q:** The mockup offers the header meter Inline or Stacked. Which one? **Default:** Inline, the mockup's default,
  with both windows on one row.
- **Q:** Does a read every 5 minutes cost too much, since each `/usage` run also scans the last 7 days of local
  transcripts for the tips? **Default:** keep 5 minutes. The run measured about 4 s, mostly startup. If it shows up as
  load, the meter's reads can move to the experimental control request's `skipBehaviors` once that API is stable.

## Alternatives considered

- **Spawning `claude -p "/usage" --output-format json`** (the brief's command). Same data, but it depends on the
  `claude` found on PATH, whose version can differ from the SDK's. Rejected for the SDK query.
- **The SDK's experimental `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET()` control request.** It has
  structured tips (`behaviors`), and with `skipBehaviors` a read without the transcript scan. But it has no
  `severity`, so the hive would have to grade colours itself, and the SDK says not to rely on it. Rejected for now.
  Once it's stable, its `behaviors` would replace the text parser.
- **`rate_limit_event` messages from running sessions.** They're free, but they arrive only for the window that
  changed, and carry neither the server's severity nor the per-model rows. Rejected as the source. They could later
  trigger a read early.
- **A fresh read for the tips each time the Usage page opens** (the brief's wording). That meant a ~5 s wait, an
  error state and Try again, for tips the last read already had. Rejected: the held tips are at most minutes old.
- **Keeping the last read in SQLite.** That would show numbers right after a restart, but they could be hours old.
  Rejected: a read takes seconds, and "Reading usage…" is honest.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead first settles the shared types (`UsageInfo`, `UsageTips`,
  `usage.updated`). Then it builds the backend: `packages/backend/src/usage/` (service, SDK source, tips parser, runner
  wrapper), the route, `server.ts`, and the doc updates. In parallel, a subagent builds the frontend against those
  types and the mockup: `components/usage.tsx`, `UsageMeter`, `UsageBar`, `pages/Usage.tsx`, their CSS modules, the
  tokens, the route and the header slot.
- **Opus 5.5 lead, Sonnet 5.5 for the frontend.** The backend carries the `(new)` read, classify and throttle
  decisions and the SDK calls. The frontend copies a finished mockup onto settled types.
