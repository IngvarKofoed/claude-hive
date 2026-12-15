# Project chat reads a card

A project chat gets one more of the hive's tools, `read_card`, so when the talk turns to a card it can read what the
card holds instead of guessing: its idea, brief, the spec's full text, the plan, Check's last round, the spec issues
with their verdicts, and the decisions made for you, plus the commit a landed card became and when. `list_cards` now
lists Done cards too, so the chat can find a card that's already on main. Reading changes nothing, so the chat reads
whenever the talk needs it, without asking and without leaving a line in the chat.

## Outcome

**What you get:**

- In a project chat, you can ask about any card of the project, in progress or on main ("what did the font-size spec
  settle about printers?", "what did Check find on the bin card?"). The chat answers from the card itself. A card too
  long to read whole comes with a summary of its spec instead of its full text, and the read names the file to read
  for detail.
- For a landed card the chat also names the commit it landed as and when, and can look at the change with `git show`.
- The chat reads cards on its own whenever the talk needs one, without asking you first. A read leaves no line in the
  chat.
- Role prompts lists `read_card` for the project chat, and `list_cards` no longer says it leaves Done out.

**How to verify:**

- Pick a card whose last Check round sent bugs back to Build. Ask a project chat what its spec settled and what Check
  found. While it works, the activity line shows "reading a card…". Its answer quotes the spec and the brief, and names
  that round's bugs and small bugs and the spec issues with the keeper's verdicts. No line is added to the chat for
  the read.
- Ask about a card in Done. The answer names its commit (short hash and subject) and the day it landed, and the chat
  can show the change when you ask for it.
- Ask about a card whose read is over the size limit (a long spec plus many issues). The chat says its spec came as a
  summary and names the file, while the issues and Check's round are still exact.
- Open Role prompts, then the project chat. `read_card` is listed with its description and its one input, `card`.

## Key decisions

- **One `read_card` tool, for the project chat only** (extends). It joins `HIVE_TOOLS` in `sessions/hiveTools.ts`. It
  is wired through `HiveTools` and `sdkRunner.ts` like `list_cards`, bound to the chat in `Hive.chatTools(chatId)`, and
  listed in `ROLE_TURNS["project-chat"]`, so Role prompts shows it. No other role gets it.
- **It reads the rows the card page reads** (reuses). The brief and plan come from the card row. The issues come from
  `issuesFor` and the decisions from `decisionsFor`. The spec comes from `readSpec` in the worktree, or from the landed
  commit through `readLandedSpec` and `landedSpec`, as `cardForPage` does. Nothing new is stored, and nothing about the
  card page changes.
- **Check's last round comes from the `check` events, not `card.check`** (reuses). `card.check` is cleared whenever a
  card goes back to Build, which is exactly when "what did Check find" matters. The read takes the newest `check`
  event, as `history()` builds Check's rounds for the page.
- **The current start only** (reuses). Rows from before a Park belong to an earlier start, as on the card page. A
  parked card reads as its idea, plus one line naming the branch its last start is kept on and that start's spec path,
  so the chat can `git show` it.
- **Plain text, with the spec last** (new). The result is text in a fixed section order. The spec's full text comes
  last, and its path and where to read the file come first.
- **A read too long to send whole gets a summary of its spec** (new). Claude Code caps an MCP tool's result
  (`MAX_MCP_OUTPUT_TOKENS`), and nothing has checked what it does past the cap. So the hive keeps every read under its
  own limit, `READ_LIMIT`. When the full read would pass it, the spec's text is swapped for a summary, and the rest of
  the read stays exact.
- **The summary is a one-off Claude call, not a role** (extends). `SpecSummary` sits behind an interface in
  `sessions/specSummary.ts`, as `SdkTrustProbe` does: a throwaway Haiku `query()` with no tools and no session kept,
  given the spec and a fixed prompt. If the call fails or times out, the read gives only the spec's path and how to
  read the file.
- **No note and no asking** (diverges). The idea tools each leave a line in the chat and act only when asked. Reading
  changes nothing, so `read_card` writes no note, and its description doesn't end with `ONLY_WHEN_ASKED`. The role
  file tells the chat to read a card whenever the talk turns to one.
- **`list_cards` lists Done** (diverges). This revisits `docs/changelog/2026-12-14-project-chat-idea-tools.md`, which
  settled by default that it doesn't. Done cards come last, in board order, each with the day it landed. Waits for
  still refuses a Done card through `waitPickRefusal`'s "on main" refusal, and `start_idea` and `edit_idea` still
  refuse anything past Ideas, so listing Done opens no new action.

## Goals

- Let the chat answer questions about a card from what the card holds, not from memory or guesses.
- Make a landed card as easy to talk about as one in progress, down to its commit.
- Keep reads free: no question first, and no clutter in the chat.

## Non-goals

- Your Try it feedback rounds and amendment records. The spec's own `## Amendments` section is part of its text, so it
  is still read.
- The lane chats (product owner, designer, spec writer) and session transcripts.
- The images pasted into a card. A marker in the idea's text reads as "(image)", through `imagesAsWords`.
- `read_card` for any role but the project chat.
- Reading cards of other projects, or cards in the bin.
- Any new way to change, start or move a card.

## Design

### The tool

| Tool | Input | What it does |
| --- | --- | --- |
| `read_card` | `card`: a card's id, from `list_cards` or an earlier result | Returns one card of this project as text (below). A card that doesn't exist, belongs to another project or is in the bin is answered with "Not done: there's no card <id> in this project." |

Its description: "Read one of the project's cards, in any lane, Done included: its idea, brief, spec, plan, Check's
last round, spec issues and the decisions made for you, and for a landed card the commit it landed as. Reading changes
nothing: read a card whenever the talk turns to it." `describeTool` gives it the activity line "reading a card…".

It runs inside `chatTools`' existing `answer` wrapper, so a call from a turn that outlived its chat's delete is answered
"Not done: the chat is being deleted.", and an unexpected error is answered as "Not done: …" text rather than failing.
`HiveTools` gets `readCard?(input: { card: string }): Promise<string>`, and `hiveToolNames` adds
`mcp__hive__read_card` to `allowedTools`, so a read never reaches the chat's `canUseTool`.

### What a read returns

A new `Hive.chatReadCard(chatId, cardId)` builds the text in this order. A section with nothing in it says so in one
line ("No plan yet."), so the chat can tell "not reached" from "left out".

| Section | From |
| --- | --- |
| Head: id, title, lane, state (working, needs you, stopped), branch and worktree path while it has one, what it waits for and which cards wait for it | the card row, `waitingChain` |
| Landed: the commit, its subject, what it landed on, and when | `card.landed`, and the newest `landed` event's time |
| Parked: the lane it was parked from, the branch that start is kept on, and that start's spec path (only for a parked card) | the newest `park` event |
| Idea: its title and text | `ideaTitle`, `ideaText`, images as "(image)" |
| Brief: every section | `card.brief` |
| Plan: steps with their chunk and check, chunks with what they own and their model, tests | `card.plan` |
| Check, round n: the reviewer's summary, bugs and small bugs, and the tester's outcome, summary, each bullet's result and evidence, and what the mockup comparison found | the newest `check` event of the current start |
| Spec issues: where they were found, the spec's section, the problem, what was built, status, the keeper's verdict, level and reason, and your answer | `issuesFor(cardId)` |
| Decisions made for you: lane, who decided, what, and the alternative | `decisionsFor(cardId)` |
| Spec: its path, where it stands, where to read the file, then its full text | see below |

### Where the spec comes from

- **A card with a worktree:** `readSpec(worktreePath, specPath).text`. The read names the file by its absolute path,
  which is under the chat's own checkout in `.claude/worktrees/`. A spec not yet written reads "Not written yet."
- **A landed card:** `await this.readLandedSpec(cardId)`, then `landedSpec(card)`: the file at the landed commit,
  cached as the card page caches it. The read says `git show <commit>:<specPath>` reads the same file. If git can't
  read it, the read says why and gives the same command.
- **A card that hasn't reached Spec** (no `specPath`): "No spec yet."

The Spec section's head says where the text stands, so the chat never answers from a draft as if it were settled. It
is worked out from what the card already holds: its lane, its open amendment, and the current start's `spec` events,
which are written at each sign-off.

- **In Spec, never signed off:** "A draft: not signed off yet."
- **In Spec under an open amendment:** "Signed off, now being amended (Amendment n): this text may hold changes not
  signed off yet."
- **In Spec after an earlier sign-off, with no amendment open** (Back to Spec): "Signed off before, now back in Spec:
  this text may hold changes not signed off yet."
- **In Plan through Ship:** "Signed off." The spec keeper's later changes are part of the text, each with a line in its
  `## Amendments`.
- **In Done:** "Landed, as it is at the landed commit."

### A read too long to send whole

`READ_LIMIT` is 60,000 characters, roughly 15,000 tokens. That leaves room under Claude Code's default cap of 25,000
tokens, and covers every spec in this repo today (the longest is about 27,000 characters) with a full plan and Check
round beside it. So the summary is rare.

- **When the full read passes `READ_LIMIT`,** the hive asks `SpecSummary.summarize(specText)` for a summary, and puts
  it where the spec's text would go. The Spec section's head says so: "Too long to read here in full: this is a
  summary made for this read. The full text is at <path>", or the `git show` command for a landed card. The idea,
  brief, plan, Check's round, issues and decisions stay exact, since they're what the chat is most likely to quote.
- **The call:** `SdkSpecSummary`, a one-off `query()` on Haiku with `tools: []` and `persistSession: false`, and no
  hooks or MCP servers, as the trust probe and the `/usage` read run. Its prompt asks for a summary under 12,000
  characters that keeps the summary paragraph, the Outcome, every Key decision, the Non-goals, the Open questions and
  the `## Amendments` lines, and shortens the Design. The chat's turn waits for it, up to 90 seconds.
- **Kept in memory** by card and the spec's hash, so reading the same spec again calls no model. A landed spec's
  summary is kept until the hive restarts.
- **If the summary can't be made** (the call fails, times out, or the plan's usage limit holds), the read gives the
  spec's path and how to read the file, with one line saying why there's no summary. A failed call doesn't set the
  limit hold; the chat's own next call meets the limit if it's there. The summary's tokens aren't counted on any
  page, as the trust probe's aren't.
- **If the read is still over the limit without the spec,** for example with a very long list of issues, it's sent
  as it is. That shouldn't happen in practice.

Tests use a fake `SpecSummary` from `testing.ts`, as they use the fake trust probe.

### `list_cards`

`chatCardList` stops leaving out `lane === "done"`. Cards are still sorted in board lane order, oldest first within a
lane, so Done comes last. Each Done line adds `landed <YYYY-MM-DD>`, from its `landed` event. The header says Done
cards are on main, so they can't be waited for, and that `read_card` reads any card on the list. The tool's description
drops "that aren't in Done". With no cards at all, it answers "The project has no cards."

Each line is about 30 tokens, so even a project with hundreds of landed cards stays well under Claude Code's cap. The
list never gets a summary.

### The role

In `roles/project-chat.md`, the tools paragraph splits into reading and changing:

- `list_cards` and `read_card` read the board and change nothing. When the talk turns to a card, or the person asks
  about one, find it with `list_cards` and read it with `read_card` before answering, without asking first. For a
  landed card, `git show` on its commit shows the change.
- The rules for `make_idea`, `make_phases`, `start_idea` and `edit_idea` stay word for word, and apply to those four
  only.

The `description:` becomes "Talks a project over with you, reading your checkout and its cards, and makes ideas when
you ask, changing nothing in the repo."

### Docs updated in the same change

- `docs/CONCEPT.md`, Project chat: the chat also reads any card of its project, Done included, and its commit once
  landed.
- `docs/ARCHITECTURE.md`: the Project chats part and the `project-chat` row of the Roles table name `read_card`.
- `docs/changelog/2026-12-14-project-chat-reads-cards.md`, citing `2026-12-14-project-chat-idea-tools` for the Done
  default it reverses.

## Open questions

- **Q:** Should the read also point at the card's mockup folder, so the chat can open its pages? **Default:** no; the
  brief's list didn't include it, and a kept mockup is on main under `docs/mockups/<card>/` anyway.
- **Q:** Should the summary run on Sonnet instead of Haiku, for a summary that keeps more of the Design? **Default:**
  Haiku. The summary is rare, the chat's turn waits for it, and the full file is named for detail.

## Alternatives considered

- **A `parts` input, or one tool per part** (`read_spec`, `read_plan`). This would make smaller reads, but means more
  calls and more names for the chat to choose between. Only the spec is ever large, and it goes last. Rejected.
- **The spec by path only, with no text in the read.** The read would be smaller, but the chat would always need a
  second step. In Refine you chose the full text.
- **`list_cards` with an `includeDone` flag.** In Refine you chose to always list Done.
- **The hive's REST API (`GET /api/cards/:id`) through `curl`.** Rejected for the same reasons as in
  `2026-12-14-project-chat-makes-ideas-through-a-tool.md`: it has no chat or project binding, and it would put the
  hive's port in a session with full access.
- **Past the limit, leave the spec's text out and give only its path.** Rejected in review: you chose a summary made
  by a Claude call, so the chat still gets the gist without a second step. A path alone remains the fallback when the
  summary can't be made.
- **Check what Claude Code does with an over-size result first, then decide.** Rejected in review: a summary keeps
  the read under the cap whatever Claude Code does.
- **Keep the spec last and accept that a very large card may fail to read.** Rejected in review, for the same reason.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Every change is on one path that `list_cards` already laid down:
  `sessions/hiveTools.ts`, `sessions/types.ts`, `sessions/sdkRunner.ts`, `hive.ts` (`chatTools`, `chatCardList`, the
  new `chatReadCard`), the new `sessions/specSummary.ts` with its fake in `testing.ts` and its dep in `server.ts`,
  `roles/project-chat.md`, the three doc edits, and tests beside `chatTools.test.ts` and `sdkRunner.test.ts`. Every
  read reuses an existing query, and the summary call copies `SdkTrustProbe`'s shape. The builder checks its
  `query()` options against the installed SDK's types, as the backend's CLAUDE.md asks. Delegating the docs would cost
  more in briefing than it saves.
