# A Sessions page on every card, with each session's whole transcript

Every card now has a Sessions page. It lists every session the card ran, beside the picked one's feed, read from
Claude Code's own transcripts through the Agent SDK: prompts, text, thinking, every tool call with its result, and
subagents nested under their Agent call. It grows live while the turn runs. The hive now records every turn it runs
in a `turns` table, with who started it, the role it rides as, and how it ended. The spec reviewer and the committer
are kept on disk, so they have feeds too.
Spec: `docs/specs/2026-11-29-see-a-card-s-full-session-feed.md`.

## Detail
- **Spec reviewer and committer transcripts are now kept.** Both dropped `persist: false`. They stay one-off: never
  resumed, and the committer isn't one of the card's running turns, so Stop and Retry in Ship work as before. At
  startup a running committer row is only cleared, before the generic `needs-you` update, so the landing's own
  "Landing was cut off" recovery still sees the Ship card working. Spec reviews from before this change show as
  "transcript gone".
- **The copied command forks:** `cd <cwd> && claude --resume <id> --fork-session`. A plain resume would add what you
  do in the terminal to the session the hive resumes later: the spec keeper's, or the developer's after a Send back.
  Verified live: the fork made a new `.jsonl`, and the original's `shasum` was unchanged.
- **Sessions from before this change have no turn rows.** Their feed has no turn lines, and the list shows no turn
  count. An old session that gets new turns afterwards numbers them from 1 at the first recorded turn, below its
  unnumbered older messages.
- **A prompt no recorded turn covers is yours only if you wrote it in the card's chat.** That's every prompt of an old
  session, and those before its first recorded turn. `buildFeed` takes your chat messages (`chat` events from you,
  which `deliver()` sends unchanged) and labels such a prompt You when it matches one, or several joined by a blank
  line as a follow-up turn joins them, and Hive otherwise. Before this, every prompt after the first read as yours, and
  this card's own developer feed credited you with the hive's Check and landing messages. A late answer to a question
  is written to the chat as a summary, not as the message the session got, so in an old session it reads as Hive.
- **`session.updated` waits half a second after a message** (`HiveDeps.sessionSettleMs`). Claude Code writes a message
  to its transcript file a moment after the SDK streams it. Sent at once, the refetch missed the message. A session
  that then waited on a question sent nothing more, so the page stayed stale until the next message. Seen live with the
  product owner's `AskUserQuestion`. A message that comes in while a send already waits, too late to settle, gets one
  more send a second later. The once-a-second cap still holds.
- **Compaction:** `getSessionMessages` doesn't pass a system line's subtype through. Its mapping copies only `message`,
  `timestamp`, `is_meta` and `isCompactSummary`. So the feed also takes the compaction summary's `isCompactSummary`
  flag as a "Context compacted" line. No session compacted during verification. It's still unknown whether the SDK
  returns the messages before a compaction: it rebuilds the chain from the leaf through `parentUuid` links. If they're
  missing, the feed starts at the compaction, and parsing the file ourselves was rejected (see the spec).
- **The streaming bubble stays until a refetch holds its block.** Claude Code writes a message for each content block,
  so a finished thinking block or tool result brings a refetch while the next text block is still streaming. Clearing
  the bubble on every refetch cut that block off mid-sentence. Now a refetch removes only the text of the new text
  entries it brings: the whole block when the bubble starts with it, or its end (at least 20 characters) when the page
  joined partway through. The next block's deltas stay. A refetch that says the turn is over clears the bubble.
- The notifier (`2026-11-29-macos-notifications`) counts `session.updated`, `session.delta` and `session.activity` as
  quiet events, as it does `chat.delta`. They come many times a turn and never change For you, so they don't make it
  read For you again.
- The SDK already drops Claude Code's meta messages (`keepMeta: false`). The feed also drops any that carry `is_meta`.
  Claude Code's own synthetic assistant lines, such as "No response requested." after a resumed cut-off turn, are
  in the transcript and shown as written.
- **Claude Code's `<task-notification>` messages are notices, not prompts.** Claude Code adds them to a running turn
  when a background task or subagent ends, as plain user text. The rule that every later prompt in a turn is yours
  would have credited them to you. They're a `notice` entry ("Claude Code · Background task finished: <summary>", the
  text on demand), and they don't count when the turn's first prompt takes the turn's origin.
- An AskUserQuestion shows its questions with the answer picked, and its result too when no answer could be read from
  it or the call errored. That covers your Chat about this words and the hive's refusals ("nobody to ask", a withdrawn
  question).
- A subagent's call with no result is `running` while its Agent call waits for a result, or, for a background Agent
  call (`run_in_background`), while the turn it was started in runs. A background call gets its "launched" result at
  once, so going by the result alone showed a working subagent's calls as "no result".
- A result block with no text of its own shows as one short line, `[tool: <name>]` for ToolSearch's tool references
  or `[<type>]` otherwise, never as an empty result. A result that is only images shows `[image]`.
- **Transcript state:** a session whose reader finds its file is `there`, even before `existsYet` is set. A running
  session whose first turn hasn't written anything yet is `there` with an empty feed, not "never written". Otherwise
  it's `never-written` until its first turn creates it, then `gone`. A session Claude Code wrote with no title (no
  summary) is still `there` when its messages read back.
- Turn origins: `you` from `deliver()` (your chat message, or an answer whose turn is gone), from the `followUps`
  restart, and from Retry of a turn that was yours. `hive` everywhere else, including the resumed turns after a
  restart. A Retry after a role file failed to load copies the origin of the turn before, since no row was made.
- The card page's Sessions link takes the band's push to the right, and Delete card follows it
  (`[data-sessions-link] + .open` in `DeleteCard.module.css`). Besides `turn.started`, it re-reads the count when an
  unknown session sends `session.updated`, since background setup starts no turn on the card.
- Verified live on a scratch hive, on the card's own ports, with a real product owner and setup:
  - the link and its count;
  - the list with titles, `▶ running` and turn counts;
  - the feed growing without a reload across two questions, and `▶ turn running` going at the turn's end;
  - Input, Show all 10 lines and Copy;
  - a restart ending the open turn as `cut off`, and the answer starting Turn 2 as yours;
  - "transcript gone" after deleting setup's `.jsonl`.

  Not run live: a card in Check, a developer with subagents, and a landed card's committer. Tests cover those, and the
  SDK reader was checked by hand against a real session with a subagent: its messages came back with the Agent call's
  `parent_tool_use_id`.
