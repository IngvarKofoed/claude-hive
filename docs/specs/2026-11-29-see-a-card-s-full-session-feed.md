# See a card's full session feed

The card page shows only a session's finished text blocks and your messages. Tool calls, their results, thinking and
subagents are never shown, and no session id is visible. So when a lane's result looks wrong, you can't see what the
session did, or open it yourself. This adds a **Sessions** page to every card: the list of every session the card ran,
beside the picked one's whole transcript, read from Claude Code's own transcript files through the Agent SDK, live
while its turn runs. The hive starts recording each turn it runs, so the feed can say which turns were the hive's,
which were yours, and which were the spec keeper's riding in the spec writer's session. The spec reviewer and the
committer are now kept on disk so they have feeds too. The look is the approved mockup,
`docs/mockups/option-to-see-full-session-feed-aa3929/card.html` and `sessions.html`.

## Outcome

**What you get:**

- A **Sessions** link on the card page, with a count, on any card that has run a session. It opens a page that lists
  every session the card ran, oldest first, each named by role, lane and round (`Reviewer · Check · round 2`), beside
  the picked session's feed.
- Each feed starts with Claude Code's own title for the session, its id and a
  `cd <worktree> && claude --resume <id> --fork-session` command, both with a Copy button. The command opens a copy of
  the session in your terminal, so the hive's own session is never touched. Below that comes the whole transcript:
  your messages and the hive's, the session's text, thinking, every tool call with its input and result, and
  subagents' steps nested under the Agent call that started them. Turn lines mark each turn, and the spec keeper's
  turns are named in the spec writer's feed.
- A running session's feed grows as it works, with no reload.
- Spec reviews and commit messages are kept and listed with feeds like every other session.

**How to verify:**

- On a card in Check, press Sessions. The list shows the product owner, setup, spec writer, each spec review, planner,
  developer and each Check round's reviewer, in the order they started. The running session is open, or else the
  newest.
- Pick the developer. Its tool calls show their input on demand, a result over 8 lines is collapsed behind "Show all N
  lines", and a subagent's steps sit under its Agent call. Copy the resume command into a terminal: Claude Code opens a
  copy of that session, and the original's `.jsonl` file under `~/.claude/projects/` is unchanged afterwards.
- Open the feed of a session whose turn is running. New tool calls and text appear without a reload, and the
  `▶ turn running` badge goes when the turn ends.
- Land a card, then open Sessions on the Done card. The committer is listed with its feed, and the resume command is
  greyed with a note that the worktree is gone. Delete a session's `.jsonl` file under `~/.claude/projects/`: its
  entry says "transcript gone", and its feed says so instead of showing an empty feed.

## Key decisions

- **Transcripts are the feed's only source** (new). The feed is read on request from Claude Code's own files through
  the SDK's `getSessionMessages`, `listSubagents`, `getSubagentMessages` and `getSessionInfo`. The hive stores no
  copy. The card's chat still reads from the hive's `events`, unchanged.
- **The hive records every turn it runs** (new). A new `turns` table holds each turn's number, start and end, who
  started it (you or the hive), a label for a turn that rides in another role's session, and how it ended. A
  transcript alone can't say whether a message was yours or the hive's, or that a spec writer turn was really the
  spec keeper's.
- **Sessions gain `cwd` and `label`** (extends). `cwd` is the folder the first turn ran in, where Claude Code files the
  transcript, so the feed can still be read after the worktree is gone. `label` is the round or review a session
  belongs to (`round 2`, `review 1`).
- **The spec reviewer and the committer are kept on disk** (diverges). Both drop `persist: false`, and the committer
  gets a session row and turn rows. They stay one-off: the hive never starts a second turn in either. This goes against
  `ARCHITECTURE.md`'s "a one-off Fable session that isn't kept", which this change updates.
- **The feed is built on the server** (new). A pure `buildFeed()` in `packages/backend/src/sessions/feed.ts` pairs each
  tool call with its result, nests subagent messages under their Agent call by `parent_tool_use_id`, and places turn
  lines by the messages' timestamps. The page only renders the entries.
- **Live means refetching on a signal, not too often** (extends). The runner reports each message it sees. The hive
  turns these into a `session.updated` SSE event, at most once a second per session, and the open feed refetches: at
  most once a second, or every 3 s once the feed has over 500 entries. Between refetches, a new `session.delta` event
  streams the text being written, as `chat.delta` does for the card's chat. A new `session.activity` event carries
  the activity line.
- **The copied command forks** (new). Copy gives `claude --resume <id> --fork-session`, so the terminal works on a copy.
  The spec writer is also the spec keeper, and the developer is resumed after every Send back. A plain resume would
  add whatever you do in the terminal to what those roles remember, without their instructions, and nothing undoes
  that.
- **Transcripts are read behind an interface** (reuses). A `TranscriptReader` in `sessions/types.ts`, with the SDK one
  in `sessions/sdkTranscripts.ts` and a fake in `testing.ts`. This is the same pattern as the session runner and the
  trust probe, so tests never read `~/.claude/projects/`.
- **Its own page, with the list beside the feed** (new). `/cards/:id/sessions/:sessionId`, styled from the mockup's
  `app.css`. The mockup uses only tokens that `tokens.css` already has.

## Goals

- See everything a card's sessions did, in order, without leaving the hive.
- Find a session's id and resume it in a terminal.
- Watch a hands-off session work while its turn runs.

## Non-goals

- Changing the card's chat, which keeps reading from the hive's own events.
- Writing to a session, or resuming it from the page.
- Project chat sessions, the trust probe and usage reads.
- Archiving transcripts at Done (`CONCEPT.md`, History and Done). A transcript Claude Code has deleted stays gone.
- Searching inside feeds, or across sessions.

## Design

### What the hive records

- **`sessions.cwd`**: set to the card's worktree path when the row is inserted. Existing rows are backfilled on open
  from the card's worktree path, which is always `<repo>/.claude/worktrees/<card>`.
- **`sessions.label`**: set by the caller that knows it. `startReviewer` writes `round <n>`. `review()` writes
  `review <n>`, counting the card's spec reviewer sessions, or `Amendment <n> review` during an amendment. Every other
  session has none.
- **`turns`**: `(id, session_id, n, started_at, ended_at, origin, label, outcome)`.
  - `startTurn` inserts the row before it calls the runner, and ends it in the same `.then` that handles the turn's end.
  - `origin` is a parameter of `startTurn`, never guessed from the message:
    - `you` from `deliver()`, which only ever carries your chat message or your answer;
    - `you` from the `followUps` restart in the turn's end handler, which starts the messages you sent after the
      running turn's input closed;
    - for Retry, the origin of the turn it re-sends, copied from that session's last turn row;
    - `hive` otherwise.
  - `label` is worked out in `startTurn` from what it already reads:
    - `Spec keeper · batch`, `· as built`, `· blocked build` or `· your answers` while `card.judging` is set;
    - `Feedback reader · Send back` for a `send-back` turn;
    - `Spec amender · Amendment <n>` for an amendment's turn;
    - `Review findings` while `reviewApplying` is set;
    - `Resumed after a restart` for a cut-off turn the hive resumes at startup.
  - `outcome` is a short line: `report: done`, `report: blocked`, `no report`, `stopped`, `failed: <message>`, or
    `ended` for a role with no report. At startup, a row with no end whose session has no live turn is ended as
    `cut off`.
  - Delete card removes a card's `turns` rows before its `sessions` rows.
- **The committer** gets `insertSession({ lane: "ship", role: "committer", … })` and turn rows in `commitMessage`, which
  calls the runner itself rather than `startTurn`. So `commitMessage` keeps its row the way `startTurn` does:
  - `onSessionCreated` sets `existsYet`, so a written transcript doesn't read as "never written";
  - `turnRunning` is set before the runner starts and cleared when `turn.done` settles, however it ends.
  - At startup, a committer row left running is only cleared, and its turn row ended as `cut off`. It is never
    resumed: the landing's own recovery already handles the card.

### Keeping the spec reviewer and committer

`turnOptions()` drops `persist: false` for `spec-reviewer`, and `commitMessage` drops it for the committer. Nothing
else about them changes. Review always starts a new session, a cut-off review is still ended rather than resumed, and
neither session can ask you anything. Reading was checked on 2026-11-29: `getSessionMessages` and `getSessionInfo`
still return a session whose worktree folder has been removed, so the committer's feed outlives the landing.

### Reading a transcript

`TranscriptReader` has two methods. `info(sessionId, cwd)` returns Claude Code's title (`SDKSessionInfo.summary`), or
`null` when the file isn't there. `messages(sessionId, cwd)` returns the session's messages with
`includeSystemMessages: true`, plus each subagent's messages from `listSubagents` and `getSubagentMessages`. The SDK
sets each subagent message's `parent_tool_use_id` to the Agent call that started it, checked on 2026-11-29.

A session's transcript is in one of three states, and the page words each one:

- **There:** the reader finds the file, or the session's turn is running. A first turn that hasn't written anything
  yet shows an empty feed, since `existsYet` is only set at its first assistant message.
- **Never written:** neither, and `existsYet` is false, because the first turn failed before Claude Code wrote
  anything.
- **Gone:** neither, and `existsYet` is true. Claude Code deletes old transcripts after a while. A spec reviewer
  session from before this change shows this state too, since it was never kept.

### Building the feed

`buildFeed(messages, turns)` returns a flat list of entries, with Agent entries holding their own children. Each entry
carries a stable `id` that is the same on every refetch:

- the `tool_use_id` for a tool or Agent call;
- the turn row's id for a turn line or its end line;
- the message `uuid` plus the block's index for anything else.

The page keys each entry, and what you opened in it, on that `id`. So a refetch keeps an opened input, a "Show all N
lines", a hidden Agent subtree and your scroll position.

- **Turn line**, before each turn's first message: `Turn <n> · <time>`, and its label. A message belongs to the last
  turn that started at or before its `timestamp`. Each turn closes with an end line: `Turn <n> ended after <duration> ·
  <outcome>`.
- **Prompt**, a user message with text: labelled `Hive` or `You` by the turn's `origin`. Any later text message in the
  same turn is labelled `You`, since only your messages join a running turn.
- **Text** and **thinking** from assistant messages. Thinking with no text, which Claude Code can store empty, is left
  out.
- **Tool call**: name, a one-line argument (the path, command or pattern), the input as JSON, and the result paired by
  `tool_use_id`, with `error` from `is_error`. A call with no result yet is `running` while the session's turn runs.
  `Edit` shows its change as − / + lines. `AskUserQuestion` shows its questions and options, with the answer from its
  result.
- **Agent call**: subagent type and description, the subagent's prompt and steps as children (built the same way, and
  nested again for a subagent's own subagents), and its result.
- **Compaction**: a `Context compacted` line at each compact boundary: a system message with the subtype
  `compact_boundary`, where the SDK passes the subtype on, or the user message flagged `isCompactSummary`. Two of
  these in a row make one line.
- **Left out**: meta messages Claude Code adds itself, and tool results that are only images, which show as
  `[image]`.

Text over 500 lines in a tool result, and any string over 20,000 characters in a tool's input, is cut on the server.
The entry keeps the full line count, so a running session's feed stays small enough to refetch. The model shown in the
heading is `message.model` from the session's newest assistant message.

`SessionMessage.timestamp` is there at runtime in SDK 0.3.332, but the type doesn't declare it. `buildFeed` reads it as
optional. Without it, the feed has no turn lines and is otherwise whole.

### API and live updates

- `GET /api/cards/:id/sessions` returns `SessionSummary[]`, oldest first. Each has the id, role, lane, `label`, kind,
  `startedAt`, `running` (`turnRunning`), `title`, the transcript's state, the turn count, and how many of those turns
  rode in it (keeper, amender, feedback reader).
- `GET /api/cards/:id/sessions/:sessionId` returns `SessionFeed`: the summary, `cwd`, `model`, `resumable`, and the
  entries. `resumable` is false when the transcript isn't there or `cwd` no longer exists, with the reason.
- `CardDetail` gains `sessionCount`, for the link.
- **`session.updated { cardId, sessionId }`.** `TurnHandlers` gains `onMessage()`, which `SdkRunner` calls for every
  assistant or user message, the subagents' included. `startTurn` and `commitMessage` emit the event from it, at most
  once a second per session with a trailing emit, and also when the turn starts and ends. Each emit from a message
  waits 500 ms after it (`HiveDeps.sessionSettleMs`), because Claude Code writes the message to the transcript file a
  moment after the SDK streams it. A message that arrives while an emit waits gets one more emit. The page refetches
  the feed it shows, at most once a second, or every 3 s once the feed has over 500 entries. A pending refetch still
  runs when the turn ends.
- **The list** is refetched on `turn.started` and `turn.ended`, and on `session.updated` from a session it doesn't
  know yet or shows as running. Setup and the committer start no turn on the card and send no `turn.ended`, so only
  their own `session.updated` at the turn's end can clear their `▶ running`. While any session runs, this means a list
  refetch at most about once a second. Each refetch reads every session's title with `getSessionInfo`, which reads only
  the file's head and tail. It reads the messages only when there's no title, in practice a transcript that's gone or
  not written yet. A refetch that's asked for while one is in flight runs once after it.
- **`session.delta { cardId, sessionId, text }`** from `onTextDelta`, for every session, quiet ones included. The page
  shows the text in a streaming bubble at the end of the feed, and drops the bubble when the next refetch lands.
- **`session.activity { cardId, sessionId, text }`** from `onActivity`, for every session, background ones included.
  It's the same `describeTool` line the card's `chat.activity` carries, but per session.

### The page

- **The link.** `Sessions <count>` in the card page's top band, between the lane steps and Delete card, as in
  `card.html`. Hidden while `sessionCount` is 0.
- **Routes.** `/cards/:id/sessions/:sessionId`. `/cards/:id/sessions` replaces itself with the running session, or the
  newest. A back link at the top, `← ● <card title>`, goes to the card page.
- **The list**, beside the feed: name (`<Role> · <Lane> · <label>`), `▶ running` while its turn runs, Claude Code's
  title on one line, then `<started> · <n> turns` (plus `, 1 spec keeper turn` and the like), or
  `<started> · transcript gone`.
- **The heading**: the same name, `▶ turn running` while it runs, Claude Code's title, chips for model, kind, start and
  turns, then `Session id` and `Resume a copy`, each with Copy. The resume line is
  `cd <cwd> && claude --resume <id> --fork-session`. Forking writes a new session and leaves this one as it was, so
  it's safe while the hive's turn runs, or before the hive starts another. When `resumable` is false, the resume line is
  greyed, its Copy disabled, and a note says why: the transcript is gone, or the worktree is gone and Claude Code files
  a session under the folder it ran in.
- **The feed** as `sessions.html` draws it:
  - prompts over 5 lines are clamped behind Show all;
  - thinking starts open;
  - a tool's input opens on demand;
  - results over 8 lines are collapsed behind "Show all N lines", with "of M lines" when the server cut them;
  - an Agent call's steps can be hidden.
- **Following.** A feed opens at its top, even while its turn runs. New entries scroll into view only when you're at
  the bottom already. Otherwise a `↓ New activity` button appears. While the turn runs, the last line is the activity
  line from `session.activity`, or `thinking…` when it's cleared.
- **Code.** `pages/Sessions.tsx` with its components in `components/` and one `.module.css` each, from the "New"
  sections of the mockup's `app.css`, mapped to existing tokens.

### Docs

`ARCHITECTURE.md` changes in the same change:

- the Sessions table's One-off row, and the Roles table for `spec-reviewer` and `committer`;
- the review gate's "a one-off Fable session that isn't kept";
- the Data Model (`Session.cwd`, `Session.label`, a `Turn` table);
- the API (two routes);
- the SSE paragraph (`session.updated`, `session.delta`, `session.activity`);
- the pages list.

`CONCEPT.md`'s The Page gains a **Sessions** bullet. A changelog entry records the turn table and the kept sessions.

## Open questions

- **Q:** Is 500 lines the right cut for a tool result sent to the page? **Default:** yes. The page collapses anything
  over 8 lines anyway, and 500 keeps each refetch of a long developer session small.
- **Q:** What do sessions from before this change show, since they have no turn rows? **Default:** their transcript
  with no turn lines. The list shows their start time without a turn count.
- **Q:** Does `getSessionMessages` return what came before a compaction? **Default:** show what it returns, with the
  `Context compacted` line. If earlier messages are missing, record it as a known gap in the changelog rather than
  parsing the file directly.

## Alternatives considered

- **Push each SDK message over SSE instead of refetching.** No file re-reads. But the stream doesn't echo the prompt,
  deduplicating against the transcript needs the stream's uuids to match the file's, and a missed event leaves a gap.
  Refetching keeps one source of truth.
- **Copy transcripts into the hive's `events`.** This would double every transcript in SQLite, and the brief keeps the
  card's chat and the feed apart. Archiving at Done is its own card.
- **Parse the JSONL files directly.** This ties the hive to Claude Code's private file format, while the SDK already
  rebuilds the message chain and finds subagent files.
- **A list page, then a feed page.** The brief's first shape. The mockup settled on the list beside the feed.
- **Copy a plain `claude --resume <id>`.** Rejected: whatever you do in the terminal would become part of the session
  the hive resumes later, and nothing undoes that.
- **Fetch only the feed's tail and append it.** Less data each time, but the page and the server would have to keep
  track of where each transcript and subagent file left off. Rejected for whole-feed refetches at a slower pace.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead first pins the shared types: `SessionSummary`, `SessionFeed`, the
  feed entries, the three SSE events and `sessionCount`. It then builds the backend: `turns`, `cwd` and `label`, the kept
  reviewer and committer, `TranscriptReader` and its fake, `buildFeed`, the routes and the throttled events. It also
  does the docs.
- **In parallel, once the types are pinned,** a subagent builds `pages/Sessions.tsx` and its components, the route,
  the card page's link and the styles from the mockup. It tests them against the Outcome bullets with a mocked API.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The lead carries the `(new)` turn table and feed builder. The page
  transcribes a settled API and an approved mockup.

## Amendments

- 2026-11-29: A compaction line now comes from a `compact_boundary` system message or an `isCompactSummary` user message, never two in a row. The SDK may not pass a system message's subtype on.
- 2026-11-29: Each `session.updated` from a message now waits 500 ms after it. Sent at once, the refetch read the transcript before Claude Code had written the message.
- 2026-11-29: A session whose turn is running now counts as having its transcript. `existsYet` is only set at the first assistant message, so a new session read as "never written" while it started.
- 2026-11-29: The list is now also refetched on `session.updated` from a session it doesn't know or shows as running, and the cost of that is described. Setup and the committer send no `turn.ended`, so their `▶ running` stayed stuck.
