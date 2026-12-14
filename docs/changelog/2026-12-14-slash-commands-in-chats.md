# Slash commands in every chat box

Typing `/` at the start of a message, in every box where you write to a session, lists commands, each marked. Hive
entries are the place's own buttons, `/hive:<name>`, which a pick presses. Yours and Claude Code are what Claude Code
reports for the card's worktree or the project's checkout, read without a turn. A command goes to the session as its
own message and turn, never wrapped and never joined to a running turn, so it runs as a command. `/clear` and the
other commands that would break the session are left out and refused.

## Detail
- **The list is Claude Code's own:** `SdkCommandLists` (`sessions/commands.ts`) runs `query()` in the folder with no
  message, `persistSession: false`, `strictMcpConfig`, `tools: []` and hooks off, and takes
  `initializationResult().commands`. On 2026-12-14 this worktree answered 67 commands in 0.7 s, after the hidden ones
  were left out. Each folder's list is kept 60 s, then answered at once and read again in the background. A read that
  fails or passes 15 s answers what was kept, or [], and a failure is never kept as fresh.
- **When two rows share a name, the built-in row wins,** as Claude Code runs that one (`SlashCommand.builtin`'s own
  doc). A row whose alias is hidden is dropped whole.
- **Words sent after a command queue behind it, and stay in order.** Once anything waits in a session's follow-ups,
  later words wait too, instead of joining the running turn. At each turn's end `takeFollowUp` takes one group: the
  words up to the next command, joined as before, or the command alone. So `[words, /cmd, words]` runs as three turns.
- **Delete keeps only the first group:** a card going to the bin keeps the next group for Retry (`holdFollowUp`). Its
  line counts the messages after that group ("The 2 messages after it weren't sent either: send them again once Retry's
  turn has ended."), since a command can't be joined to the words around it. Found in Check: at first those were
  dropped without a word.
- **Send back refuses only `/hive:`.** Any other command typed there is feedback, since the feedback reader reads your
  words and never runs them as a command.
- **The key line's project name is a `from` label** that the page passes. `GET …/commands` answers only `{ commands }`,
  unlike the @ list's `projectName`.
- **A word that names a hidden command closes the list.** This was found in the walk: `/clear` matched
  `/implementer-role` by its description ("…until the context is cleared"), so Enter would have picked that skill
  instead of sending `/clear` to be refused.
- **Refusal order:** first `/hive:`, then a refused command, then images, then ask-again, then a hands-off turn running,
  then the limit. Ask-again comes before the hands-off check so that a planner's question says "has to finish its turn
  with a report", not "wait for the planner".
- **`/compact` for `/con` matches on its description** ("Free up context…"), so it's listed below every name match.
  "compact" doesn't contain "con".
- **The walk ran real sessions** on a scratch repo and database on ports 5220–5229:
  - `/context` from a Refine reply box, from Chat about this behind an open question, and as a new project chat's first
    message all showed Claude Code's context table as the session's reply.
  - "Brief ready" stayed on Home after each `/context` turn.
  - `/hive:good` and `/hive:skip-mockup` opened the waiting confirm row, and the card moved to Spec.
  - `/hive:sign-off` was greyed with "Run the review first", and Enter did nothing.
  - `/clear` was refused on a Spec card and in a project chat.
- **What the walk didn't cover:**
  - Try it's `/acc` was checked on a scratch card whose lane was set to Try it in the scratch database, not one built
    through Plan, Build and Check.
  - Home's Chat about this, the phone dock on a card page, a `local_command_output` message from a live session, and
    the limit and hands-off refusals were checked only by tests.
