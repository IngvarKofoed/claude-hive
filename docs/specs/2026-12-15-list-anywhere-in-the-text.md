# / list anywhere in the text

Today the `/` list opens only when `/` starts a box's first word, so you can't point at a card with `/hive:read`, use
a skill or press a button partway through a sentence. This card opens it at the start of any word, in every box that
has one: chat boxes, Chat about this, Try it's feedback and the five idea boxes. Partway through, the list offers the
same entries as at the start of that box, and the card list follows every `/hive:read`. Partway through, nothing is
highlighted until you press ↑ or ↓, so Enter still sends a message that ends in a path; Tab or a click picks. The change
is two pure functions on the page, `commandAt` and `cardWordAt`, the partway highlight in `useCommands`, and one
paragraph in the product owner's first message. The server keeps reading a command only from a message's first word,
so a Claude Code command picked partway reaches the session as words.

## Outcome

**What you get:**

- Typing `/` at the start of any word opens the `/` list, in every box that has one. It lists the same entries as at the
  start of that box: in a chat box, the place's buttons, `/hive:list`, `/hive:read` and Claude Code's commands; in an
  idea box, `/hive:list` and `/hive:read` alone.
- Partway through, the list highlights nothing until you press ↑ or ↓, so Enter sends, adds or saves as usual. Tab
  picks the best match, and a click picks any entry. At the start of a box's text, Enter picks as it does today.
- If you pick a hive button partway through, it's pressed and its word is removed, as at the start. The other words
  stay in the box, unsent, and they're gone if the card changes lane. A Claude Code command or skill picked partway
  through is written into the text and reaches the session as words.
- After each `/hive:read` in the text, the next word opens the card list.
- An idea with `/hive:read` or `/hive:list` anywhere in its text has the product owner read each named card, or list
  the cards, before it writes the brief.

**How to verify:**

- In the reply box of a Refine card whose product owner has already replied (a card with no conversation yet refuses
  every message, so the sends below need one), type `Compare this with /`: the list opens with the place's buttons, `/hive:list`,
  `/hive:read` and Claude Code's commands, with no entry highlighted. Type `rea` and press Tab: the box reads
  `Compare this with /hive:read `, the card list opens, and nothing is sent. Pick a card, type ` and /hive:read `, and pick a second card: both ids
  are in the text.
- Type `see src/foo, and/or https://x.dk`: no list opens at any point. Type ` /Users/me`: the list closes at the
  second `/`. Clear the box, type `the route is /docs` and press Enter: the message is sent as typed.
- In the same box, type `Looks good /go` and press Tab: Good is pressed (its confirm row while the session waits,
  else the move), and the box reads `Looks good`, unsent. Once the card is in Mockup, its reply box is empty. On another
  card in Refine, Mockup or Spec whose session has already replied, type `please run /cont`, press ↓ and Enter to pick `/context`, then send: the message shows in the chat as your
  words, with no context table.
- In New idea, type `Builds on /hive:read `, pick a card, and press Add & start. In Refine the activity line shows
  "reading a card…" before the first brief. In any idea box, with the `/` list open partway through the text, Enter
  adds or saves the idea as typed; at the start of the text, Enter picks. Esc closes only the list.

## Key decisions

- **A `/` word starts at the start of the text or right after whitespace** (extends). `commandAt` follows the `/` word
  the cursor is in, wherever it is, in place of only the box's first word. No openers like `(` or `"` before it, unlike
  the @ list's `mentionAt`: the server reads these words by whitespace, and so does the backend's check in an idea's
  text. So `src/foo`, `and/or` and a URL's `//` open nothing.
- **The query holds only characters a command name can hold** (extends). These are letters, digits, `-`, `_`, `.` and
  `:`, the same set `commandWord` reads a command by. A query with any other character opens nothing, at the start of
  the text too, so `/Users/me` closes at its second `/`.
- **The card list follows the word after any `/hive:read`** (extends). `cardWordAt` checks that the word before the
  cursor's word is `/hive:read`, in place of checking that it's the box's first word. If that next word starts with `/`
  it's left to the `/` list, as one that starts with `@` is left to the @ list, so at most one list is open.
- **Same entries and order everywhere in a box** (reuses). `useCardPicks`, `matchCommands`, the places' `commands`
  props and `TextBox`'s key order don't change. Which entries show doesn't depend on where the word is.
- **Partway through, nothing is highlighted until ↑ or ↓** (diverges). Today Enter and Tab pick whenever the list is
  open. For a `/` word with other text before it, `useCommands` starts with no highlight, so Enter falls through to the
  box's own Enter (Send, Add, Save), and a message that ends in `/docs` or `/accept` is sent as typed. Tab picks the
  best match, a click picks any entry, and ↑ or ↓ highlights one for Enter to pick. At the start of the text, keys stay
  as today. Chosen in the review, over stricter matching and an Enter that never presses a button.
- **The server reads commands only from a message's first word, as before** (reuses). `commandWord`,
  `hiveWordRefusal`, `takeFollowUp` and the runner's `READ_WORDS_LEAD` don't change, so a command partway through is
  words. Claude Code itself runs a command only from the start of a message. `list_cards`' and `read_card`'s
  descriptions already say what the two words ask for wherever they appear.
- **The idea's paragraph goes by a word anywhere** (extends). A new `readWordsIn(text)` in the backend finds
  `/hive:list` and `/hive:read` anywhere in the text, and `refineFirstMessage` uses it in place of `readWord`. The paragraph is
  reworded to ask for a read of each card named after a `/hive:read`.

## Goals

- Point a session at a card, use a skill or press a button from the middle of a sentence, in a chat message or an
  idea's text.
- Keep one `/` list with the same entries and meaning wherever the word sits, without Enter turning a message that
  ends in a path into a pick.

## Non-goals

- Running Claude Code's built-ins (`/context`, `/compact`) from partway through a message. They're listed, but land as
  words.
- Claude Code's commands, or the forms' buttons, in the idea boxes.
- Title fields and other one-line fields.
- Any change to what `list_cards` and `read_card` return, or to which roles get them.
- Refusing a `/hive:<action>` typed out partway through. Only a message that starts with one is refused, as today.

## Design

### The `/` word

`commandAt(value, caret, selectionEnd)` in `components/ui/commandWord.ts` stays pure. It answers the `/` word the
cursor is in:

- the word is the run of non-whitespace around the cursor, and it starts with `/` at the start of the text or right
  after whitespace;
- the cursor is after the `/`, up to the word's end;
- what lies between the `/` and the cursor (the query) is only letters, digits, `-`, `_`, `.` and `:`;
- the selection is empty.

Otherwise it's null. `CommandWord { start, end, query }` keeps its shape. `useCommands` tells from its `start` whether
the word is partway (Keys partway, below). Esc still closes the list for one word by its `start`, so after an Esc in one `/` word, a later `/` word
in the same message opens the list again.

The @ list needs nothing: `mentionAt` only follows a word that starts with `@`, or with an opener and `@`, so an `@`
inside a `/` word is never its word.

### The card word

`cardWordAt(value, caret, selectionEnd)` answers the word the cursor is in, when the word before it is exactly
`/hive:read`, in any case:

- The word before it must start at the start of the text or after whitespace, as every `/` word does.
- As today, the cursor right after the whitespace that follows `/hive:read` counts, with an empty query, so the card
  list opens as soon as the pick writes `/hive:read `.
- A word that starts with `@` or `/` is none.

So each `/hive:read` in a message has its own card list, and a pick writes `<id> ` over that word through
`insertPick`, as today.

### Picking partway

- **A Claude Code command, your skill, or `/hive:list` and `/hive:read`** write `/<name> ` over the word, as today
  (`pickedText`), and the cursor goes after it.
- **A hive button** (`press`) removes its word, then presses. The word goes with the whitespace after it, as today.
  When nothing but whitespace follows the word, the whitespace before it goes too, so `Looks good /hive:good` leaves
  `Looks good`, not `Looks good `. The cursor lands where the word started. A greyed entry still can't be picked,
  and its reason shows in place of its description. In Try it, the words before the `/` already count as feedback,
  so Accept & land on main stays greyed, as it would be with those words alone.
- **The other words stay in the box, unsent,** as the rest of the box does today when a button is picked at the start.
  Nothing sends them. If the press moves the card to another lane, they're gone: each lane's chat mounts afresh with an
  empty box (`Chat` is keyed by lane), and a card opened from Home goes back to Home after the press. To have the
  session read them first, send them, then pick the button at the start of a message of its own.

### Keys partway

A `/` word is partway when anything but whitespace comes before its `start`. For such a word, `useCommands`:

- starts with no entry highlighted, and goes back to none on a new query or when Claude Code's list arrives, where at
  the start it goes to the best match;
- with nothing highlighted, answers Enter with false, so `TextBox` goes on to the box's own Enter: Send, Add or Save
  (the card list and the @ list aren't open, since at most one list is);
- with an entry highlighted, picks it on Enter, as at the start;
- picks on Tab the highlighted entry, or the best match when none is. While Claude Code's list is on its way, Tab picks
  only a hive entry, as today;
- highlights the first entry on ↓ and the last on ↑, then moves as today;
- leaves `aria-activedescendant` unset and no row selected while nothing is highlighted.

Esc, a click and touch work as today; on touch, Return makes a new line anyway. The card list keeps today's keys
partway, Enter included: it opens only after a `/hive:read` you wrote or picked, so a stray path can't open it.

### What reaches the session

Nothing changes on the server for a chat message. A message that starts with words and holds `/context` later is
words, by `commandWord`: it joins a running turn, talks a question over, clears ready or waiting, and may carry images.
Claude Code won't run `/context` from there. A skill named partway through may still be used by the session through
its own Skill tool, as any words naming it may, but nothing makes it.

`/hive:read <id>` partway through reaches the session as typed, with no lead line. The lead line's job is to keep
Claude Code from reading a message that starts with `/hive:read` as an unknown command, and partway through it doesn't.
`read_card`'s description, "/hive:read <card> in the person's words asks you to call this", applies wherever the words
are. A `/hive:<action>` you type out partway through, without picking it, is words too. The server refuses one only at
the start, where you'd expect it to press.

### Into Refine

`packages/backend/src/hive.ts` gets, beside `refineFirstMessage` (only the backend uses it, so it isn't shared):

```ts
/**
 * Which of `/hive:list` and `/hive:read` a text holds as words, anywhere: each at the start of the text or after
 * whitespace, then whitespace or the end, in any case.
 */
export function readWordsIn(text: string): { list: boolean; read: boolean }
```

`readWord` in `shared/commands.ts` stays for a message's first word, where `commandWord`, `hiveWordRefusal` and the
runner use it. `refineFirstMessage` uses `readWordsIn(idea)`. It puts in one paragraph for each
word found, the list one first, right after `The idea: …`, where today's paragraph goes:

- `list`: "The idea's text has /hive:list in it: the person asks you to list the project's cards with list_cards. Do
  that before you write the brief."
- `read`: "The idea's text has /hive:read in it: the person asks you to read each card named after a /hive:read with
  read_card, by its id or, when it's named in words, after finding it with list_cards. Do that before you write the
  brief."

The ids aren't copied out: the idea's text sits right above. A word in a code span, such as `` `/hive:read` ``, starts
with a backtick and doesn't count, so an idea about the words themselves can quote them without triggering a read.

### Docs updated in the same change

- `docs/CONCEPT.md`, The Page's Card bullet: typing `/` at the start of any word, in a box where you write to a session
  or in an idea's text, opens the list; a Claude Code command picked partway goes as words; the product owner reads each
  card an idea names after `/hive:read`.
- `docs/DESIGN-PRINCIPLES.md`, Keys: the `/` list follows the `/` word the cursor is in, and partway through it
  highlights nothing until ↑ or ↓, so Enter goes to the box and Tab picks the best match. The card list follows the
  word after any `/hive:read`, leaving a `/` or `@` word to the other lists.
- `docs/architecture/frontend.md`, The / list: `commandAt`'s and `cardWordAt`'s new rules, the partway highlight, the
  press pick's whitespace and the words it leaves, and `readWordsIn` in `refineFirstMessage`.
- `docs/changelog/2026-12-15-slash-list-at-any-word.md`, citing `slash-commands-in-chats`, `hive-list-and-hive-read`
  and `hive-read-in-an-idea-s-text`, whose specs kept the list to the first word.

## Open questions

- **Q:** Should a `/` word also open the list right after an opener, as `(/hive:read` or `"/review`, the way the @ list
  allows `(@`? **Default:** no. Whitespace alone, so the page and the backend's `readWordsIn` agree on what a word
  is.
- **Q:** Should the runner's lead line also go before a message that holds `/hive:read` or `/hive:list` partway
  through? **Default:** no. The tools' descriptions carry the meaning wherever the words are. A lead line on every
  message that mentions them would push reads in chats that only talk about the words.
- **Q:** Should the list say, partway through, that Claude Code's commands go as words? **Default:** no. The brief asks
  for the same entries as at the start, and the session still sees the command's name in your words.

## Alternatives considered

- **Only `/hive:list` and `/hive:read` partway through, or the buttons greyed while other words are in the box.**
  Rejected in Refine and again in the review: the person asked for everything, as at the start.
- **Enter and Tab pick wherever the `/` word is, with Esc to send.** Rejected in the review: a message that ends in a
  path or route would be rewritten, or press a button, on Enter.
- **Stricter matching partway** (a name's start only, the whole word in name characters). Rejected in the review:
  `/accept` and `/good` still match a button by its name.
- **Enter partway picks commands but never presses a button.** Rejected in the review: `/docs` would still become a
  skill's name.
- **Send the other words as a message first, then press the button.** Rejected in the review: the words stay in the
  box, unsent, as written.
- **Send a Claude Code command picked partway as a message of its own, ahead of the words.** Rejected: it would reorder
  what you wrote, and the brief settles that it goes as words.
- **Pull the ids after each `/hive:read` into the product owner's paragraph.** Rejected: the word after `/hive:read`
  can be a title in words, and the idea's text is already in the message.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Two pure functions in `commandWord.ts`, the partway highlight and the press pick in
  `CommandList.tsx`, one helper and one paragraph in `refineFirstMessage`, their tests, and four docs. The one
  `(diverges)` decision is pinned down key by key in Keys partway, so it's transcribed, not interpreted. Everything is on
  one code path, and no chunk is big enough to hand off.

## Amendments

- 2026-12-15: How to verify's first and third bullets now say the card must already have a conversation (its session has replied). A card with no conversation refuses every message, as it did before this card, so the sends couldn't be carried out on seeded cards without one.
