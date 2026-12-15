# /hive:list and /hive:read in every chat

Two new entries in the `/` list of every box where you write to a session: `/hive:list` and `/hive:read`. Picking
`/hive:read` opens a second list of the project's cards, and a pick writes the card's id after it. Both go into your
message as words, and the session reads them as a request to call `list_cards` or `read_card`. Six roles get those two
tools for their card's project: the product owner, the designer, the spec writer (with the roles that ride in its
session), the planner, the developer and the reviewer. To the hive the two words are plain words, not commands or
buttons. The runner makes sure Claude Code never sees one as a message's first word, and the tools' descriptions say
what the words mean.

## Outcome

**What you get:**

- `/hive:list` and `/hive:read`, marked Hive, are in the `/` list of these boxes, after the place's own actions:
  Refine, Mockup and Spec's reply boxes, Chat about this on a card page in every lane and on Home, a project chat's
  reply box and its Chat about this, and Try it's feedback.
- Picking `/hive:read` writes it into the box and opens a list of the project's cards, Done included, matched on their
  titles as you type. A pick writes the card's id after `/hive:read`. Esc closes the list, so you can name the card in
  your own words instead.
- What you send shows in the chat as you typed it. The session lists the cards or reads the card, then answers the rest
  of your message. This works in Plan, Build and Check's Chat about this too. Try it's feedback takes the two words as
  part of your feedback and sends them on, where a `/hive:` word is refused today.
- Role prompts lists `list_cards` and `read_card` for the product owner, designer, spec writer, planner, developer and
  reviewer, and their descriptions say what `/hive:list` and `/hive:read` ask for.

**How to verify:**

- Start an idea, so its card is in Refine with its product owner running; a card put in Refine without a session
  refuses every message. In its reply box, type `/read`. `/hive:read` comes first, marked Hive, with "Read one of the
  project's cards". Press Enter. The box holds `/hive:read ` and a list of the project's cards opens. Type one word of
  another card's title, and that card comes first; the list follows only that one word, and a second word closes it.
  Press Enter, then add "what did it settle?" and send. The activity line shows
  "reading a card…", the product owner's reply draws on that card, and your line in the chat shows the id as you sent
  it.
- In the same box, pick `/hive:read`, press Esc on the card list, type "the bin card" and send. The product owner lists
  the cards ("reading the board…") and then reads the card you named.
- In Try it's feedback, on a card that came through Spec so its spec writer reads the feedback, send `/hive:list`
  followed by a sentence of feedback. It isn't refused, and the card goes on to Build or Spec as with any feedback. On a
  card with no spec writer the send fails for that reason, never as "one of the hive's actions".
- Chat about this on a question in Plan, Build or Check takes `/hive:list` and `/hive:read <a card>` like any words,
  where any other command is refused. A test of `chatAbout` checks this. `/clear` and `/hive:good` typed out are still
  refused as before.
- On Role prompts, the planner lists `list_cards` and `read_card`. The tester, the seeder, the setup and the spec
  reviewer don't.

## Key decisions

- **The two are words, not commands** (diverges). `commandWord` in `shared/commands.ts` returns null for a message
  whose first word is `/hive:list` or `/hive:read` (named by a new `readWord`), and `hiveWordRefusal` lets them through.
  So every rule for words applies to them: they talk a question over, join a running turn, clear ready or waiting, may
  carry images, and are allowed where Chat about this asks again (Plan, Build, Check) and in Send back. This revisits
  `docs/changelog/2026-12-14-slash-commands-in-chats.md`, where every `/hive:` word was a button and refused as text.
- **Claude Code never sees one as a message's first word** (new). Claude Code reads a prompt that starts with a `/`
  word as a command, so `/hive:read …` would come back as an unknown one. The runner's `InputQueue.push` puts one line
  before any message whose first word is one of the two, saying what it asks for. Only the runner does this, as only
  the runner turns image markers into images. The stored message, your chat line, Retry and follow-ups keep your words
  as typed.
- **The meaning lives in the tool descriptions** (extends). `list_cards` and `read_card` each say what `/hive:list` or
  `/hive:read` in the person's words asks for. Every session that has the tools reads that, wherever your words reach
  it: a turn's message, Chat about this's tool result, or Try it feedback inside the feedback reader's message. No role
  file changes.
- **Six roles get the two tools** (extends). `ROLE_TURNS` adds `list_cards` and `read_card` to `product-owner`,
  `designer`, `spec-writer`, `planner`, `developer` and `reviewer`. `hiveToolsFor` binds them to the card's project, as
  `chatTools` binds them to the chat's. The spec keeper, feedback reader and spec amender run in the spec writer's
  session and get its tools, as they get `set_status` today. Their own Role prompts rows stay without tools.
- **One list and one read, for chats and cards** (extends). `chatCardList` and `chatReadCard` become
  `cardList(projectId, from)` and `readCardText(projectId, id)`, which return the same text as today. The only
  difference for a card's session is the marker: its own card is marked "this card", where a chat marks its ideas
  "from this chat". `list_cards`' description says which parts are a project chat's alone.
- **A second list for the card after `/hive:read`** (new). `useCardPicks` in a new `ui/CardPicks.tsx` follows the
  box's second word while the first word is `/hive:read`. It uses the @ list's panel and keys, and fetches once each
  time it opens, then matches on the page, as the `/` list does. `TextBoxCommands` gains `cards: CommandSource`. When
  `cards` is set, `useCommands` adds the two entries after the place's own.
- **A hive entry can write text instead of pressing** (extends). `HiveCommand` gets `insert` as an alternative to
  `press`. A pick writes `/hive:list ` or `/hive:read ` over the `/` word, as a Claude command's pick does, and never
  sends.
- **A route for the cards a box may read** (new). `GET /api/cards/:id/readable-cards` and
  `GET /api/projects/:id/readable-cards` answer `{ cards: { id, title, lane }[] }`. They give `list_cards`' cards in
  its order, without the asking card. `wait-options` isn't reused, since it leaves Done out and flags loops.

## Goals

- Let you point any role you talk to at another card of the project, from the keyboard, without knowing its id.
- Keep one meaning for the two words, the same in every box and every lane.

## Non-goals

- `/hive:read` in an idea's text, so the product owner starts by reading a card. That's another card.
- Any change to how the `/` list works in general. It still follows only a message's first word.
- `make_idea`, `make_phases`, `start_idea` and `edit_idea` for card roles.
- Reading cards of other projects or in the bin, and any change to what `list_cards` and `read_card` return.
- Setup, the tester, the seeder, the committer, the spec reviewer and the manager, which your words never reach.
- A question's own-words fields, which have no `/` list today.

## Design

### The two words

In `shared/commands.ts`:

- `HIVE_LIST_COMMAND = "hive:list"` and `HIVE_READ_COMMAND = "hive:read"`.
- `readWord(text)` returns `"hive:list"` or `"hive:read"` when a message's first word is one of them, in any case,
  followed by whitespace or the end, matched the way `commandWord` reads a word. It returns the name in lower case, so
  `/Hive:Read` is `"hive:read"`, the same word the page's card list opens for. It returns null for anything else, so
  `/hive:readme` is no match.
- `commandWord(text)` returns null when `readWord(text)` matches. Its doc says that to the hive the two are words. Every
  existing caller then treats them as words with no change of its own: `takeFollowUp`, `Hive.sendMessage`,
  `chatAbout`, `refuseCommand`, `startTurn`'s status keep, `ProjectChats.create`, `send` and `answer`, and the page's
  `commandWithImages` and `PendingCard`'s `isCommand`.
- `hiveWordRefusal` in `hive.ts` returns null when `readWord` matches. Send back and `commandRefusal` both go through it,
  so neither refuses the two. Every other `/hive:` word is refused as today.

A project chat's first message that starts with `/hive:read` is wrapped like any words ("A chat about the project …
The person's message: …").

### What the session gets

**The runner's lead line.** `InputQueue.push` in `sdkRunner.ts` puts `READ_WORDS_LEAD` and a blank line before a
message when `readWord(message)` matches. This covers a turn's first message, a message that joins a running turn,
Retry and a retry after the limit. The constant sits in `sessions/hiveTools.ts`:

> The person's message starts with /hive:list or /hive:read. These are the hive's words, not a command. /hive:list asks
> you to call list_cards. /hive:read <card> asks you to call read_card on that card: by its id, or, when it's named in
> words, after finding it with list_cards. Do that first, then answer the rest of the message.

**The tool descriptions.** `HIVE_TOOLS` changes two descriptions:

- `list_cards`: the parts only a project chat gets move into one sentence ("In a project chat, it also says which cards
  came from this chat, and gives an idea from this chat still in Ideas with its text as it is now: read it before you
  set Waits for, or start or change an idea."). One sentence is added: "/hive:list in the person's words asks you to
  call this."
- `read_card` adds: "/hive:read <card> in the person's words asks you to call this on that card: by its id, or, when
  it's named in words, after finding it with list_cards."

These descriptions reach every session that has the tools, so the meaning holds where no lead line goes: Chat about
this answering a waiting turn (a tool result), and feedback quoted inside a keeper or amendment message. Where your
words arrive quoted like that, as Try it's feedback does in the feedback reader's, amender's and developer's messages,
any of those sessions may read the card. Nothing makes one of them do it.

### The tools for card roles

- **`ROLE_TURNS`** gets `["write_brief", "set_status", "list_cards", "read_card"]` for the product owner,
  `[…, "list_cards", "read_card"]` for the designer and spec writer, and `tools: ["list_cards", "read_card"]` for the
  planner, developer and reviewer. Role prompts reads the table, so their rows list the two.
- **`hiveToolsFor`** adds `listCards` and `readCard` when the role's names include them. They're bound to the card's
  `projectId` and the card's own id, and run in the same `answer` wrapper `chatTools` uses, so a failure is "Not done:
  …" text. A read writes nothing, so it answers even for a turn Park stopped, unlike the write tools' "Not saved: the
  card was parked." A card deleted for good answers "Not done: this card is gone."
- **The shared read.** `chatCardList(chatId)` becomes `cardList(projectId, from: { chatId } | { cardId })`, and
  `chatReadCard(chatId, id)` becomes `readCardText(projectId, id)`. Both keep their current order, sections, limits and
  summary. With `{ cardId }`, the session's own card is marked "this card", the header names that marker in place of
  "from this chat", and no idea's text is added. `chatTools` calls them with `{ chatId }`, so a project chat's results
  are unchanged.
- **MCP.** Planner, developer and reviewer turns now get the `hive` MCP server, where they had none, and the two names
  join `allowedTools` through `hiveToolNames`, so neither waits on `canUseTool`. `outputFormat` and the developer's task
  tools are unaffected.

### The `/` list's entries

`HiveCommand` becomes `{ name, label, enabled, reason } & ({ press: () => void } | { insert: true; argumentHint?:
string })`. In `useCommands`, a pick of an `insert` entry writes `/<name> ` over the `/` word through `pickedText`, as a
Claude command's pick does, and presses nothing. The row shows the argument hint, as Claude commands' rows do.

When `commands.cards` is set, `useCommands` adds two entries after `commands.hive`, both always enabled:

| Entry | Description | Hint |
| --- | --- | --- |
| `/hive:list` | List the project's cards | |
| `/hive:read` | Read one of the project's cards | `<card>` |

Matching is unchanged: `/read` and `/list` find them by the part after `hive:`, and a bare `/` lists the place's
actions, then these two, then everything else. A whole box that is just `/hive:list` still counts as empty for Try it's
`hasFeedback`, as any lone `/` word does. `/hive:read <id>` counts as feedback.

`cards` is passed at every place that passes `commands`:

| Box | `cards` |
| --- | --- |
| Card reply box (`Chat.tsx`), both places | `{ cardId }` |
| Chat about this on a card page (`useChatAboutCommands`, then `PendingCard`) | `{ cardId }`, in every lane |
| Chat about this on Home (`ForYouEntry`) | `{ cardId: item.card.id }` |
| Project chat reply box and its Chat about this (`ProjectChatPane`) | `{ projectId }` |
| Try it's feedback (`TryItFeedback`) | `{ cardId }` |

`PendingCard` passes `cards` through to its `TextBox` with the rest of `commands`.

### The card list

`cardWordAt(value, caret)` in `ui/commandWord.ts` is pure, like `commandAt`. When the box's first word is exactly
`/hive:read` (case-insensitive), followed by whitespace, and the cursor is in the next word, it returns that word's
`start`, `end` and `query`. The cursor may sit right after the space, where the word is still empty. A third word is
no match, and a second word that starts with `@` is left to the @ list. So at most one list is open at a time.

`useCardPicks(cards, …)` in `ui/CardPicks.tsx`, run by `TextBox` when `commands.cards` is set:

- **Active** while the box has focus, isn't disabled, `cardWordAt` matches, and Esc hasn't closed it for that word (by
  its start, as the `/` list does). It fetches `api.readableCards(cards)` once each time it becomes active, keeps the
  answer while it stays active, and drops a late answer with a ticket counter. Until the answer comes, it shows a
  "Looking…" row, and Enter and Tab do nothing. A failed read closes the list, so the word is plain text.
- **Matching**, case-insensitive. An empty query lists every card in `list_cards`' order. Otherwise the tiers are: the
  title starts with the query, a word of the title starts with it, the title contains it, then the id starts with it.
  Ties keep `list_cards`' order. A card that matches nothing is left out. When nothing matches, the list closes.
- **Each row:** the title with its matched letters in bold, then the lane as the board names it, then the first 8
  characters of the id, muted. The key line reads "↑ ↓ to move · Enter or Tab to pick · Esc to name it in your words".
- **Keys and place:** the same as the @ list. ↑ and ↓ move, and Enter (without Shift) or Tab picks. Esc closes it for
  that word, through `data-takes-escape`. On touch, a tap picks. It opens where `commands.place` says, on the @ list's
  panel (`FileMentions.module.css`), with the same phone sizing.
- **A pick** writes `<id> ` over the word through `insertPick`, so Cmd+Z undoes it, and the list closes.
- **Accessibility:** the @ list's combobox and `listbox` pattern, labelled "Cards".

`TextBox.keyDown` gives the open list its keys in this order: the `/` list, the card list, then the @ list.

### The route

`Hive.readableCards(source)` takes the same cards and order as `cardList` (one selection function serves both): the
project's cards, the bin left out, Done included. It leaves out the card the source names, and answers
`ReadableCards { cards: { id, title, lane }[] }`, a new type in `shared/commands.ts`.
`GET /api/cards/:id/readable-cards` and `GET /api/projects/:id/readable-cards` sit behind the existing guard and the
card and project removal guards, like the two `…/commands` routes, and answer 404 for an unknown id.

### Docs updated in the same change

- `docs/CONCEPT.md`. In The Page's Card bullet, the `/` list also offers `/hive:list` and `/hive:read`, which go into
  your message and ask the session to list or read the project's cards, and `/hive:read` opens a list of cards. In Key
  Concepts' Role, every role your words reach can list and read the project's cards.
- `docs/ARCHITECTURE.md`. The Roles section says which six roles get `list_cards` and `read_card`, and the riders get
  them through the spec writer's session.
- `docs/architecture/sessions.md` (Commands): the two words aren't commands, and the runner adds the lead line.
  `docs/architecture/frontend.md` (`/` list): `cards`, the insert entries and the card list. `docs/architecture/api.md`:
  the two routes.
- `docs/DESIGN-PRINCIPLES.md` (Keys): the card list takes its keys first, as the @ list does.
- `docs/changelog/2026-12-15-hive-list-and-hive-read.md`, citing `2026-12-14-slash-commands-in-chats` for the `/hive:`
  refusal it narrows.

## Open questions

- **Q:** Should your line in the chat show the card's title in place of the id after `/hive:read`? **Default:** no. It
  shows as you typed it, and the session's reply names the card.
- **Q:** Should the card list include the card you're on? **Default:** no. Its session works on that card already, and
  a project chat has no card of its own to leave out.
- **Q:** Should the spec keeper, feedback reader and spec amender rows on Role prompts show the tools of the spec
  writer's session they ride in? **Default:** no. They don't show `set_status` today either, and the spec writer's row
  lists the tools.

## Alternatives considered

- **The hive reads the card and puts its text into your message.** Rejected: the idea is that both words tell Claude to
  use the tools. Doing the read for the session would also send a large card twice whenever the session reads it again.
- **Rewrite `/hive:read <id>` into a sentence in the stored message.** Rejected: the chat, Esc's put-back and Retry
  would carry words you didn't type. A lead line added by the runner leaves your words as typed.
- **Teach the two words in every role file.** Rejected: that's six files to keep in step. The tool descriptions reach
  exactly the sessions that have the tools.
- **Reuse `wait-options` for the card list.** Rejected: it leaves Done out and flags loops. **Take the cards from
  `api.board()`.** Rejected: every box would fetch the whole board.
- **Tools only: the six roles get `list_cards` and `read_card`, and you ask in words.** Raised in review. You chose to
  keep the design: the brief asks for both words in the `/` list and a card picker, so you don't have to remember
  that a role can read cards, or know the card's exact title.
- **The two `/` entries and the lead line, but no card list or routes.** Raised in review. Rejected, for the same
  reason.
- **Add the lead line to the feedback reader's, amender's and developer's messages when your feedback holds one of
  the two words, and name the session that acts.** Raised in review. Rejected: you chose to keep the design and check
  only that Send back isn't refused.
- **Leave Try it's feedback out, keeping the two words refused in Send back.** Raised in review. Rejected: the brief
  lists Try it's feedback.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead first settles `shared/commands.ts` (`readWord`, the
  `commandWord` change, `ReadableCards`) and `api.readableCards`. It then builds the backend: `hiveWordRefusal`, the
  runner's lead line, `ROLE_TURNS`, `hiveToolsFor`, the `cardList` and `readCardText` refactor, the routes and the
  tests. It writes the docs and the changelog last.
- In parallel, one subagent builds the page: `HiveCommand`'s `insert`, the two entries in `useCommands`, `cardWordAt`,
  `ui/CardPicks.tsx`, `TextBox`'s key order and the five call sites, with the @ list and `CommandList` as its template.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The `(diverges)` words-not-commands change touches every message path
  and has to be checked against each of them. The card list copies two settled lists.

## Amendments

- 2026-12-15: How to verify's first three bullets now say they need a card whose session is running: an idea you start, so its product owner runs, and a Try it card that came through Spec, so its spec writer reads the feedback. Check's seeded cards had no sessions, so every send was refused for that, not for anything this card changed.
- 2026-12-15: How to verify's first bullet types one word of a card's title after `/hive:read`, not a part of it. The card list follows only the word after `/hive:read`, as the Design's card list already says, so a second word closes it.
