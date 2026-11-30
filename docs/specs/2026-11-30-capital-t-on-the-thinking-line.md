# Capital T on the "Thinking…" line

While a turn runs and nothing else shows, the activity line at the end of a chat and of a Sessions feed reads
"thinking…" in lower case. Next to the Sessions feed's own "Thinking" entries and project chat's "Drafting…", it looks
unfinished. This card changes the word to "Thinking…" in both places, from one shared constant, and leaves the tool
lines ("reading src/x.ts…") as they are. The look is the approved mockup in `docs/mockups/thinking-should-be-cap-44c7a8/`
(`card.html`, with `chat.html` and `sessions.html` beside it).

## Outcome

**What you get:**

- The line under a card's chat and a project chat reads "Thinking…" while a turn runs and nothing else shows.
- The line at the end of a running session's feed on the Sessions page reads "Thinking…" too.
- Tool lines keep their lower case: "reading src/x.ts…", "running npm test…".

**How to verify:**

- Send a message in a card's chat (Refine, say): until text streams or a tool runs, the line under the log reads
  "Thinking…". When a tool runs, its line still starts in lower case.
- Send a message in a project chat: the same "Thinking…" line shows.
- Open a running session on the card's Sessions page: while it's neither writing text nor running a tool, the feed ends
  with "Thinking…", below any "Thinking" entries.
- Search `packages/` for `thinking…` with a lower-case t: nothing left in code or tests.

## Key decisions

- **One constant for both lines** (extends). `WORKING` in `components/ChatLog.tsx` becomes `"Thinking…"` and is
  exported; `activityLine` in `components/SessionFeed.tsx` uses it in place of its own literal. Two copies of the word
  are how the two places could drift apart again.
- **Only the idle word changes** (reuses). The tool lines come from the backend's activity text and stay lower case, as
  the brief settled. When the line shows is untouched: same `turnRunning` / `streaming` / `pending` rule in `ChatLog`,
  same `running` / `streaming` rule in `activityLine`.
- **Tests match the new word exactly** (extends). Every test that looks for the line, including the ones that check
  it's *absent*, looks for "Thinking…" (or the constant). A check for absence on the old lower-case string would pass
  whether or not the line shows.

## Goals

- The idle activity line reads "Thinking…" everywhere it appears.
- One place to change the word next time.

## Non-goals

- Tool activity lines' wording or case.
- When the line shows, or anything it says besides the capital letter.
- The Sessions feed's "Thinking" entries, which already read that way.
- Earlier specs and changelog entries that quote "thinking…": they record what was true then and stay as written.

## Design

**`ChatLog.tsx`.** `const WORKING = "thinking…"` becomes `export const WORKING = "Thinking…"`, with its doc comment
kept. `ChatLog` already renders it for card chats (`Chat.tsx`) and project chats (`ProjectChatPane.tsx`), so both get
the capital from this one line.

**`SessionFeed.tsx`.** `activityLine` returns `activity ?? (streaming ? null : WORKING)`, importing `WORKING` from
`./ChatLog`. Its doc comment drops the quoted lower-case word. `ChatLog` doesn't import `SessionFeed`, so no cycle.

**Tests.** These look for the line and move to "Thinking…":

- `components/Chat.test.tsx`: the activity-line cases, the shown/not-shown cases and the rejected-send case.
- `components/SessionFeed.test.tsx`: the running-feed case.
- `pages/Sessions.test.tsx`: the ▶ turn running case.
- `pages/ProjectChat.test.tsx`: the drafting case's `queryByText(/thinking/)`, which is case-sensitive and would stop
  catching the line. It becomes case-insensitive, so it still proves the draft turn shows no line.

**Changelog.** A new entry, `docs/changelog/2026-11-30-thinking-line-capital-t.md`, citing
`2026-11-28-thinking-line` (which named the label and kept "working…" as a fallback) and this spec.

## Open questions

- **Q:** Should the constant move to a small module of its own (say `components/activityWords.ts`) instead of being
  exported from `ChatLog.tsx`? **Default:** no. Two readers and one word don't earn a file; `SessionFeed` importing
  from `ChatLog` is enough.

## Alternatives considered

- **Change the two literals and leave them separate.** Smallest diff, but the word lives in two places that must
  agree, which is the kind of drift this card fixes.
- **Capitalize with CSS (`::first-letter`).** Would also capitalize tool lines, which the brief keeps lower case, and
  the text in the DOM and in tests would still say "thinking…".

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5 (the hive's developer, working alone).** Two source lines, four test files and a changelog
  entry on one thread; the work would clear Haiku 5.5, but briefing a subagent would cost more than doing it.
