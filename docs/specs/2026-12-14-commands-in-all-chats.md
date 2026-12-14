# Commands in all chats

Typing `/` at the start of a message, in every box where you write to a session, opens a list of commands, as in
Claude Code and in the same way the @ file list works. The list holds three kinds, each marked. **Hive** entries are
the place's own lane actions, each named `hive:<name>`; picking one presses its button. **Yours** and **Claude Code**
are the commands Claude Code itself reports for the card's worktree or the project's checkout, read with
`initializationResult()` on a Claude Code process that's given no message, so no model is called. A Claude command
goes to the session as a message of its own, and the session runs it. That holds for a project chat's first message
and for Chat about this too, which today wrap your words so the command is never seen as one.

## Outcome

**What you get:**

- Typing `/` at the start of a message opens a list of commands, best match first. It opens in a card's reply box
  (Refine, Mockup, Spec), Chat about this (on a card page, on Home, in a project chat), a project chat's reply box and
  Try it's feedback. Each entry shows its kind (Hive, Yours or Claude Code), its description and its argument hint.
  On the phone the list sits above the dock's box.
- The `hive:` entries are the buttons that place offers (Good, Review, Sign off, Accept & land on main, and so on),
  plus `/hive:idea` and `/hive:phases` in a project chat. Picking one presses that button, with the same
  confirmation, and the entry is greyed for the same reason the button would be. Try it's feedback lists only these.
- Your skills and commands, and Claude Code's built-ins that work in a hive turn (`/compact`, `/context`, `/usage`
  and the rest), run in the session. A built-in's output shows in the chat.
- Commands that would break the card's session (`/clear`, `/model`, `/resume` and a few more) aren't listed, and the
  hive refuses them if you type them anyway.

**How to verify:**

- In a Refine card's reply box, type `/con`. `/context` is listed first, marked Claude Code, with its description, and
  `/comp` lists `/compact` first. Pick `/context` and press Enter: the chat shows the session's context usage table as the product
  owner's reply. A new project chat whose first message is `/context` shows the same table, and not a reply to the
  word "/context".
- In the same box, while the product owner says it's waiting, type `/good`. `/hive:good` comes first, marked Hive,
  with "Good · on to Mockup". Enter opens the same confirm row the Good button opens. In Spec before any review,
  `/hive:sign-off` is greyed with Sign off's reason, and Enter on it does nothing.
- With a product owner's question open, send `/context` in Chat about this. The question stays open, and your
  `/context` line shows in the chat. Answer the question: once the product owner's turn ends, the context table shows
  in the chat. If the product owner said "Brief ready" before, Home still says so afterwards.
- In Try it's feedback box, `/acc` lists `/hive:accept-and-land` and `/hive:accept`, both enabled, and nothing marked
  Yours or Claude Code. Back in a talk lane, `/clear` isn't in the list, and sending it typed out is refused with a
  line saying why.

## Key decisions

- **The command list is Claude Code's own, read without a turn** (new). `CommandLists` (`sessions/commands.ts`)
  starts `query()` in the folder with the sessions' `settingSources`, never pushes a message, awaits
  `initializationResult().commands`, and then ends the input. It runs with `persistSession: false`,
  `strictMcpConfig: true`, `tools: []` and `settings: { disableAllHooks: true }`. This was checked on 2026-12-14
  against this worktree: 87 commands came back in 0.6 s, with no message, no model call and nothing written. So the
  list is the same set the session itself loads (user, project and plugin skills, custom commands, built-ins),
  with no hand-kept copy.
- **The page filters the whole list itself** (diverges). The @ list searches on the backend for each keystroke, because
  a repo's file list runs to megabytes. A command list is about 100 entries and a few KB, and each read starts a
  Claude Code process. So the page fetches the list once each time it opens, and matches locally as you type. The
  backend keeps each folder's list for 60 s and reads it again in the background after that.
- **One shared list of hidden commands** (new). `HIDDEN_COMMANDS` in `shared/commands.ts` names each command the list
  leaves out, with the reason. Some are `refused`: they end, reset or switch the session, or change settings outside
  the card, so the server refuses a message that starts with one. The others are only hidden: they're
  terminal-only, or they set something that ends when the turn's Claude Code process exits.
- **Hive entries are the place's existing lane-action list** (reuses). Each place already computes its list:
  `laneActionsFor` next to Send and Send back, a Home entry's `actions`, Make it an idea's `block`. The `/` list shows
  that list minus Stop, renamed through `HIVE_COMMAND_NAME`, and presses through the same `useLaneActionPress` or `run`.
  So confirm rows, greyed reasons and errors come from one place. Picking an entry presses it and never sends text,
  and the server refuses any message that starts with `/hive:`.
- **`TextBox` gains `commands` beside `files`** (extends). One `keyDown` runs the open list's keys first, so Enter's
  meaning still lives in one place. The `/` list follows only the first word of the box. The @ list follows an @ word
  anywhere else. So at most one list is open at a time.
- **A Claude command is a message of its own** (new). It's never wrapped: a project chat's first message goes as
  typed. It never joins a running turn: it waits for that turn to end and then runs as a turn of its own, since only a
  message that starts a turn is certain to run as a command. It's refused while a hands-off turn runs on the session,
  while a retry waits for the plan's limit, and when it carries images.
- **A command while a question is open** (extends). A command doesn't talk the question over. Sent from the reply box
  or from Chat about this, it leaves the question open and is queued behind it. It runs when the turn ends, after you
  answer. This works only where Chat about this talks (`ChatWording` `talk`: Refine, Mockup, Spec and project chats).
  In Plan, Build, Check and an amendment's own turn, a turn must end with its report. So Claude commands aren't
  offered in Plan, Build and Check. An amendment's own turn is in Spec, and the page can't tell it apart from an
  ordinary Spec turn, so its Chat about this lists them. The server refuses one sent there, with the reason.
- **A command turn keeps the lane's ready or waiting** (diverges). Today `startTurn` clears `Card.turnStatus` when a
  talk turn starts. A turn whose message is a command doesn't. Only a `set_status` call during the turn replaces it.
  So a skill that makes the session work still updates it, and a built-in that calls no model leaves "Brief ready" or
  "Waiting for your reply" on Home, with Good, Review and Sign off still asking first.
- **A built-in's output reaches the chat** (extends). `/context` answers with a `<synthetic>` assistant message with
  no `error` (checked), which the runner already hands to `onTextBlock`. The runner now also hands a `system`
  `local_command_output` message's `content` to `onTextBlock`, so output that comes that way shows too.

## Goals

- Use your own skills and Claude Code's commands in the hive's chats as in a terminal, without remembering names.
- Move a card on from the keyboard, with the same checks as the buttons.
- Make a command typed in any chat box run as a command, wherever it's typed.

## Non-goals

- Commands that reset or end the session (`/clear`, `/exit`, `/resume`, `/model`) and terminal-only ones.
- Park and Delete card as commands, Stop as a command, and new hive actions.
- Lanes with no reply box (Plan, Build, Check, Ship), title fields, the Rulebook editor and other one-line fields.
- Enforcing a role's limits when a command asks it to do more, such as a skill that writes code in Refine.
- MCP servers' prompts in the list. The read starts no MCP server, but you can still type one.
- A `/` word anywhere but at the start of the message.

## Design

### The `/` word

`commandAt(value, caret)` in `components/ui/commandWord.ts` is pure, like `mentionAt`. The `/` word is the box's
first word, when that word starts with `/` and the cursor is inside it. Leading whitespace is allowed before it. The
query is what lies between the `/` and the cursor. The list is open while the box has focus, the cursor is in the
`/` word, the box isn't disabled, and Esc hasn't closed it for that word.

On the server, `commandWord(text)` in `shared/commands.ts` reads a message the same way. A message is a command when
it starts with `/`, then a name made of letters, digits, `-`, `_`, `.` and `:`, then whitespace or the end. So
`/Users/me/x` is not a command. `/tmp is full` is read as one, as Claude Code reads it.

### The list (frontend)

`TextBox`'s new optional prop:

```ts
commands?: {
  hive: HiveCommand[];               // { name, label, enabled, reason, press }, in the place's order
  claude: CommandSource | null;      // { cardId } | { projectId }; null: hive entries only (Try it)
  place: "above" | "below" | "dock"; // as `files`
}
```

`useCommands` fetches `api.commands(claude)` each time the list opens. It keeps the answer while the list stays
open, and drops stale answers with a ticket counter, as `useFileMentions` does. Until the answer arrives, the hive
entries show with a "Looking…" row under them. A failed read is an empty list: no error, only hive entries.
`CommandList` shares the @ list's panel, placement for each `place`, and phone sizing. Only the rows differ.

- **Each row:** `/name` with its matched letters in bold, the argument hint muted after it, and a kind chip: Hive,
  Yours (`builtin` false), or Claude Code (`builtin` true). Then the description on one line, cut, with the full text
  as the row's `title`. A greyed hive entry shows its reason in place of its description. The key line reads
  "↑ ↓ to move · Enter or Tab to pick · Esc to close · Commands for this card's worktree", or "for <project>".
- **Matching**, case-insensitive. A hive entry also matches on its name without `hive:`, so `/good` finds
  `/hive:good`, and aliases count as names. The order is: name equals the query, name starts with it, a part after
  `-` or `:` starts with it, name contains it, description contains it. Ties go Hive, then Yours, then Claude Code,
  then the shorter name, then alphabetically. A bare `/` lists the hive entries first, then everything else
  alphabetically. An entry that matches nothing is left out. A list with no entries closes, and the `/` word is then
  plain text.
- **A hidden command typed out.** While the `/` word exactly names a hidden command or one of its aliases (`/clear`,
  `/reset`, `/effort`), the list stays closed, even when other entries' descriptions hold the word. So Enter sends the
  message as typed, and the server refuses a refused command with its reason, instead of Enter picking an unrelated
  skill.
- **Keys:** the same as the @ list. ↑ and ↓ move. Enter (without Shift) or Tab picks. Esc closes the list for that
  word, through `data-takes-escape`, so it stops no reply. On touch, Return makes a new line and a tap picks. While
  the list is looking, Enter and Tab pick a highlighted hive entry, and otherwise do nothing, so they never send.
- **Picking a Claude command** replaces the `/` word with `/<name> ` through `insertText`, so Cmd+Z undoes it, and
  closes the list. Enter then sends the message as usual.
- **Picking a hive entry** removes the `/` word from the box, and keeps the rest of the box. It then calls the entry's
  `press`, which is the place's own. A greyed entry can't be picked.
- **Accessibility:** the same combobox and `listbox` pattern as the @ list, with the list labelled "Commands".

**Hidden from the Try it hasFeedback check.** A box whose whole text is the `/` word counts as empty wherever the
page reads its text for a lane action. So `/acc` in Try it's feedback box doesn't grey Accept & land on main as
"your feedback box has words".

### Where `commands` is passed

| Box | `hive` | `claude` |
| --- | --- | --- |
| Card reply box (`Chat.tsx`): Refine, Mockup, Spec | The Send row's list (`useSendRow`'s `row`, Stop left out), pressed through its `press` | `{ cardId }` |
| Chat about this on a card page (`PendingCard` in `ChatLog`) | The lane's list minus Stop, pressed through a `useLaneActionPress` of its own, with its confirm row and error under the box | `{ cardId }` in Refine, Mockup and Spec; otherwise null |
| Chat about this on Home (`ForYouEntry`) | The entry's `actions` minus Stop, pressed as the entry's buttons press, so Land on main asks in the same row | `{ cardId }` for a Refine, Mockup or Spec entry; otherwise null |
| Project chat reply box and its Chat about this (`ProjectChatPane`) | `/hive:idea` and `/hive:phases`, enabled and greyed as Make it an idea and Make it phases are (`block`, no chat yet) | `{ projectId }` |
| Try it's feedback (`TryItFeedback`) | The list next to Send back, minus Send back and Stop | null |

`HIVE_COMMAND_NAME` maps every `LaneActionId` except Start, Send back, Stop and Park to a name: `hive:good`, `hive:skip-mockup`, `hive:keep`,
`hive:dont-keep`, `hive:review`, `hive:review-sign-off`, `hive:sign-off`, `hive:resume`, `hive:retry`,
`hive:back-to-spec`, `hive:back-to-build`, `hive:move-on`, `hive:accept-and-land`, `hive:accept`, `hive:land`,
`hive:discard-and-land`, `hive:leave-queue`, `hive:back-to-try-it`. Its label is the button's (`LANE_ACTION_LABEL`).

### The list read (backend)

- **`CommandLists`** sits behind an interface, so tests use a fake from `testing.ts`. It keeps one list per folder.
  A request answers the kept list at once. When that list is older than 60 s, it also starts a read in the
  background. The first request for a folder waits for the read. One read per folder runs at a time, shared by
  concurrent requests. A read that fails or takes longer than 15 s answers `[]`, as `ProjectFiles` does.
- **What it answers:** `ClaudeCommand { name, description, argumentHint, aliases, builtin }`, from Claude Code's
  `SlashCommand`. It leaves out every name, or alias, in `HIDDEN_COMMANDS`, and every name starting with `__`.
- **Routes**, behind the existing guard and the card and project removal guards, both answering
  `{ commands: ClaudeCommand[] }`. `GET /api/cards/:id/commands` reads the card's worktree, and answers `[]` with no
  worktree. `GET /api/projects/:id/commands` reads the project's checkout, which is where its chats run.

`HIDDEN_COMMANDS`, as of the Claude Code version the hive runs on 2026-12-14:

- **Refused:** `clear` (`reset`, `new`), `model`, `resume`, `continue`, `exit`, `quit`, `login`, `logout`, `config`
  (`settings`). These end, reset or switch the session, or change your settings for every session.
- **Terminal-only**, by Claude Code's own `terminal_slash_commands` in the init message: `doctor` (`checkup`),
  `color`, `focus`, `reload-plugins`.
- **Ends with the turn's process:** `effort`, `fast`, `advisor`, `output-style`, `autocompact`, `rename` (`name`),
  `loop` (`proactive`), `goal`, `mcp`, `heapdump`, `workflow-launch-exec`. A hive turn is a process of its own, so
  what these set is gone at the next turn.

### A command as a message (backend)

The rules sit where your words reach a session: `Hive.sendMessage`, `chatAbout` and `deliver`, and
`ProjectChats.create`, `send` and `answerQuestion`. Each refusal is a 400 or a 409 that the box shows as its error,
the same way a refused message shows today.

- **`/hive:` never reaches a session.** A message that starts with `/hive:` is refused ("/hive:good is one of the
  hive's actions: pick it from the list / opens."). This includes Send back.
- **A refused command** is refused with its reason, such as "/clear would end the product owner's session, which the
  card keeps for the whole lane."
- **Not wrapped.** `ProjectChats.create` sends a command first message as typed, without "A chat about the project
  …". The session reads the project from its folder.
- **A turn of its own.** While the session's turn runs, a command is queued in the follow-ups and never `push`ed into
  the turn. At a turn's end, the follow-ups run in order: the words between commands are joined into one message as
  today, and each command runs alone. Each one starts the next turn when the one before it ends. This applies in both
  `Hive` and `ProjectChats`.
- **Refused while a hands-off turn runs** on the session, which is what `waitsOnApi` says: the spec keeper judging, an
  amendment's own turn you haven't taken over, or a review being applied. The refusal reads "Wait for the spec writer
  to finish the amendment, then run /compact."
- **Refused while a retry waits for the limit** (`retryOnLift` with the hold standing). A command can't be appended to
  the held message. The refusal reads "The 5-hour limit holds, and the product owner carries on when it lifts. Run
  /usage after that."
- **Refused with images.** A message that starts with a command and holds `[[image:…]]` markers is refused ("A command
  goes without images. Send them in a message of their own."). The page greys Send with the same words.
- **A question stays open.** A command never talks a question over. `sendMessage`, `ProjectChats.send` and Chat about
  this (`chatAbout`, `answerQuestion` with `{ chat }`) all check for a command before they would close the question.
  They leave the question open: no `canUseTool` result, and no "Not answered" note. The command goes to the
  follow-ups as above, so it runs when the turn ends, after you answer. When the turn that asked is gone, after a
  restart, the command starts a turn alone at once, and the question still waits for your answer. Where the wording
  is `ask-again`, a command is refused ("The developer has to finish its turn with a report: chat in words, or
  answer."). That includes a question asked in an amendment's own turn, whose Chat about this lists the commands.
- **Otherwise it's a message.** It shows in the chat as your line. It takes an amendment over, as writing in the Spec
  chat does. It is the turn's `lastMessage`, so Retry runs it again.
- **Its turn keeps the lane's ready or waiting.** `startTurn` doesn't clear `Card.turnStatus` for a turn whose message
  is a command. Only a `set_status` call during the turn replaces it. Like any turn, a command turn that fails or is
  stopped still clears it.

### Output in the chat

The runner's loop gets one more branch. A `system` `local_command_output` message's `content`, when it isn't blank,
goes to `onTextBlock`, so it shows as the session's line in a card's chat and in a project chat. `<synthetic>`
assistant text with no `error`, which is how `/context` answers, already goes there. Neither counts tokens.

## Open questions

- **Q:** Should a message that starts with a command carry the box's images? **Default:** no, it's refused. Whether
  Claude Code reads a command from a message whose content is image and text blocks is unchecked. A command is short
  to send again, followed by the images.
- **Q:** Should `/hive:stop` be offered? **Default:** no. The brief lists the buttons next to Send, and those leave
  Stop out. Esc and the Stop button beside Send already stop a reply from the keyboard.
- **Q:** Should `HIDDEN_COMMANDS`' terminal-only part come live from each turn's init message
  (`terminal_slash_commands`) instead of a fixed list? **Default:** no. The init message comes only with a turn, so
  a new project chat would have no list. The SDK's list already leaves out most terminal commands (`/exit`, `/help`,
  `/statusline` weren't in it). The fixed list is checked again when Claude Code is upgraded.

## Alternatives considered

- **Search on the backend for each keystroke, as the @ list does:** this would start a Claude Code process, or hit a
  cache, on every key, for a list of about 100 entries the page can match itself.
- **Read the list from the session's own init message:** it arrives only with a turn, so a new project chat, and a
  card before its first turn, would have none.
- **Push a command into the running turn like any message:** it's unchecked whether Claude Code runs a queued `/word`
  as a command or passes it to the model as words. A turn of its own is certain.
- **An allowlist of built-ins:** `SlashCommand` doesn't say which built-ins are local commands and which are bundled
  skills. So `/code-review`, `/simplify` and the rest would each need adding by hand.
- **Typing `/hive:good` as text that the server routes:** the page already owns each action's confirmation, greyed
  reason and error, and the server would duplicate them.
- **A command turn clears ready or waiting like any turn, or clears it only for non-built-ins:** you chose to keep the
  status. The first drops "Brief ready" after a look at `/context`. The second leaves bundled skills such as
  `/code-review` with a stale status.
- **A command closes the open question (as first written, optionally with a hive follow-up asking it again), or is
  refused while a question is open:** you chose to queue it behind the question. Closing it left the question owed
  with nothing saying so. Refusing it gave up commands while a question waits.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead first writes `shared/commands.ts` (`ClaudeCommand`,
  `CommandSource`, `commandWord`, `HIDDEN_COMMANDS`, `HIVE_COMMAND_NAME`) and `api.commands`. It then builds the
  `(new)` message rules in `hive.ts` and `chats/index.ts`: follow-ups, refusals, a command while a question is open, and a command turn keeping ready or waiting.
  In parallel with that, one subagent builds `sessions/commands.ts` (`CommandLists` and its fake), the two routes,
  the runner's `local_command_output` branch, and their tests. A second subagent builds `ui/commandWord.ts`,
  `useCommands` and `CommandList`, the `TextBox` prop, and the call sites in the table, with the @ list as its
  template. The lead integrates and walks the Outcome.
- **Opus 5.5 lead, Sonnet 5.5 for both chunks.** The list read and the `/` list follow settled patterns: the usage
  read and the @ list. The queueing and Chat about this rules interpret the new decision.

## Amendments

- 2026-12-14: The list stays closed while the `/` word exactly names a hidden command or alias. Without it, `/clear` matched skills by description, and Enter picked one of them instead of sending `/clear` to be refused.
- 2026-12-14: In an amendment's own turn, Chat about this lists Yours and Claude Code commands, and the server refuses one sent there with its reason. The page can't tell that turn from an ordinary Spec turn, and the spec's table and Key decision disagreed on it.
- 2026-12-14: How to verify's first bullet expects `/context` first for `/con` and `/compact` first for `/comp`. `/compact` doesn't match `/con` by name, so the old bullet didn't follow the spec's own matching rules.
