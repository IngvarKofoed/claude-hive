# / list in an idea's text

Typing `/` as the first word of an idea's text opens the `/` list that chat boxes already have, with only
`/hive:list` and `/hive:read` in it. Picking `/hive:read` opens the project's cards, and a pick writes the card's id
after it, so an idea can point the product owner at a related card without you knowing its id. Every idea text box gets
it: New idea, an idea's Edit on the Ideas page, its card page, Make it an idea and each phase in Make it phases. The
list, the card list and their keys are the ones `TextBox` already runs; each box only passes `commands` with no place
actions and no Claude Code list. The text is saved as typed, and the product owner's first message adds one sentence
when the idea starts with one of the two words, so it reads the card before it writes the brief.

## Outcome

**What you get:**

- Typing `/` as the first word of an idea's text opens the `/` list with `/hive:list` and `/hive:read`, marked Hive,
  and nothing else. It works in New idea, Edit on the Ideas page, an idea's card page, Make it an idea, and each phase
  in Make it phases.
- Picking `/hive:read` opens the project's cards, Done included and the idea's own card left out, and a pick writes the
  card's id after it. In New idea, they're the cards of the project you chose.
- While a list is open, Enter and Tab pick from it and never add, save or start the idea. Esc closes the list and leaves
  the form open.
- When the idea starts, the product owner reads the named card, or lists the cards, before it writes its first brief.

**How to verify:**

- Open New idea, choose a project, and type `/` in the Idea box: the list holds `/hive:list` and `/hive:read`, both
  marked Hive, and no Claude Code command. Type `read` and press Enter: the box holds `/hive:read `, a list of the
  project's cards opens, and the form is still open with nothing added. Type one word of a card's title and press
  Enter: that card's id follows `/hive:read`.
- Still in New idea, choose another project, then put the cursor back right after `/hive:read `: the card list shows
  the new project's cards.
- On the Ideas page, Edit an idea and pick `/hive:read`: the card list leaves out the idea you're editing. Press Esc:
  the list closes and Edit stays open; a second Esc closes Edit without saving. In Make it an idea and in a phase of
  Make it phases, `/` opens the same two entries, and in every one of these boxes a `/` after other words opens nothing.
- Add & start an idea whose text is `/hive:read <a card's id>` and a sentence: in Refine the activity line shows
  "reading a card…" before the first brief arrives, and the brief draws on that card. The idea's text on the card page
  shows the id as you typed it.

## Key decisions

- **The idea boxes reuse the chat boxes' lists** (reuses). Each passes `TextBox` a `commands` with `hive: []`,
  `claude: null`, `cards` and `place: "below"`. `useCommands`, `useCardPicks`, `TextBox`'s key order and the
  `readable-cards` routes don't change. Try it's feedback already passes `claude: null`.
- **Only the two card entries** (diverges). A chat box's `/` list opens with the place's own buttons and lists Claude
  Code's commands; an idea box lists neither. An idea's text never runs as a command: it reaches the product owner as
  words inside a longer message. The form's buttons as `/hive:` entries are out of scope.
- **Whose cards** (reuses). Where the idea already has a card (Edit on the Ideas page, its card page) the source is
  `{ cardId }`, so the route's existing rule leaves the asking card out. Where it has none yet (New idea, Make it an
  idea, each phase) it's `{ projectId }`.
- **New idea follows the chosen project** (reuses). `cards` comes from the form's `projectId`, and is unset until a
  project is chosen, so `/` opens nothing then, as the @ list finds nothing with its source null. A change of project
  makes the card list read again, since `useCardPicks` keys its read on the source.
- **The product owner's first message names the word** (extends). `refineFirstMessage` adds one sentence after
  `The idea: …` when `readWord(idea)` matches, telling it to call `read_card` or `list_cards` before `write_brief`. The
  runner's lead line never fires here, since the message starts with "A new idea for the project", and `read_card`'s
  description alone doesn't put the read before the brief.
- **Saved and shown as typed** (reuses). The idea's text keeps `/hive:read <id>` as written, everywhere it shows. The
  backend takes idea text as words today: `newCard` and Edit never check for a command.

## Goals

- Let you point an idea's product owner at another card of the project from the keyboard, without knowing its id.
- Keep one `/hive:list` and `/hive:read`, with the same list, keys and meaning as in chat boxes.

## Non-goals

- Claude Code commands and your skills in an idea's text, which would reach the product owner as words and never run.
- The forms' own buttons (Add, Add & start, Save, Start) as `/hive:` entries.
- A `/` word anywhere but the start of the text, and title fields or other one-line fields.
- Setting Waits for from `/hive:read`: a read doesn't hold Start.
- Any change to what `list_cards` and `read_card` return, or to which roles get them.
- Telling the project chat to write `/hive:read` into the ideas it makes or changes. `make_idea` and `edit_idea` don't
  change.

## Design

### The boxes

A helper in `components/ui/CommandList.tsx`:

```ts
/** An idea text box's `commands`: `/hive:list` and `/hive:read` alone, about these cards; none without a source. */
export function ideaCommands(cards: CommandSource | null): TextBoxCommands | undefined
```

It returns `{ hive: EMPTY_HIVE, claude: null, cards, place: "below" }`, with the module's one empty list so
`useCommands`' memo holds across renders, or `undefined` for null. Each idea box passes it beside its existing `files`:

| Box | File | `ideaCommands(…)` |
| --- | --- | --- |
| New idea | `components/NewIdea.tsx` | `projectId ? { projectId } : null` |
| Edit on the Ideas page | `components/IdeaItem.tsx` | `{ cardId: card.id }` |
| An idea's card page | `components/IdeaPanel.tsx` | `{ cardId: detail.id }` |
| Make it an idea | `components/IdeaDraftForm.tsx` | `{ projectId }` |
| Each phase in Make it phases | `components/PhaseListForm.tsx` (the phase's `TextBox`) | `{ projectId }` |

Every one of these boxes already passes `files`, so `TextBox` already draws its wrapper; adding `commands` mounts
nothing new, and New idea's choosing a project doesn't remount the box.

### What the list does there

Everything below is how the list already behaves, with no place actions and no Claude list:

- **A bare `/`** lists `/hive:list` ("List the project's cards") and `/hive:read` ("Read one of the project's cards",
  hint `<card>`). `/r` or `/read` finds `/hive:read` by the part after `hive:`. A word that matches neither closes the
  list, and the word stays plain text. No Looking… row shows, since there's no Claude list to wait for, and the key line
  reads "↑ ↓ to move · Enter or Tab to pick · Esc to close", with no "Commands for …".
- **A `/` word Claude Code would hide**, such as `/clear`, opens nothing (`hiddenCommand`), and is saved as words.
- **Picking** writes `/hive:list ` or `/hive:read ` over the word and presses nothing. After `/hive:read `, the card
  list opens on the second word, matches as you type, and a pick writes `<id> `. Esc on the card list closes it for that
  word, so you can name the card in your own words.
- **Keys.** The box's Enter is Add (New idea, Make it an idea, a phase) or Save (Edit, the card page). While a list is
  open, `TextBox` gives it Enter and Tab first, so they pick and `onSend` isn't called; while the card list is still
  looking, they do nothing. Esc closes the open list with `stopPropagation`, so New idea's own Esc handler on its
  wrapper, `IdeaItem`'s Escape listener on the window and a phone sheet's handler don't see it. That's how the @ list
  in these boxes already keeps the form open.
- **A disabled box**, as Make it an idea while it drafts, runs no list.
- **On the phone**, the list opens under the box and is kept above the keyboard by `useRevealAboveKeyboard`, as the @
  list in these boxes is.

The text that's saved is what's in the box, with the images' markers after it as today (`joinImages`). A text that is
only `/hive:list`, or `/hive:read <id>`, counts as text for Add and Save like any words.

### Into Refine

`refineFirstMessage` in `packages/backend/src/hive.ts` gets one paragraph right after `The idea: …`, before the
project chat's copy and the earlier card's paragraph, when `readWord(idea)` matches:

- `hive:read`: "The idea starts with /hive:read: the person asks you to read that card with read_card, by its id or,
  when it's named in words, after finding it with list_cards. Do that before you write the brief."
- `hive:list`: "The idea starts with /hive:list: the person asks you to list the project's cards with list_cards. Do
  that before you write the brief."

The sentence goes by the idea's text alone, whichever way the idea was made: typed in a box, made by Make it an idea or
Make it phases, or made or changed by a project chat's `make_idea` or `edit_idea`. Nothing checks where it came from.

The product owner already has `list_cards` and `read_card` for its card's project. The designer's and spec writer's
first messages also quote the idea's text and get no such line: by then the brief carries what the read settled, and
the tools' descriptions still make the words a request if they're read that way.

### Docs updated in the same change

- `docs/CONCEPT.md`, The Page's Card bullet: typing `/` at the start of an idea's text, in New idea, an idea's Edit
  and card page, Make it an idea and Make it phases, lists `/hive:list` and `/hive:read` alone, and the product owner
  reads the card before it writes the brief.
- `docs/architecture/frontend.md`, The / list: the idea boxes pass `ideaCommands`, and whose cards each one names.
- `docs/changelog/2026-12-15-hive-read-in-an-idea-s-text.md`, citing `hive-list-and-hive-read`, whose spec left this
  out as another card.

## Open questions

- **Q:** Should New idea offer `/hive:list` before a project is chosen? **Default:** no. There's no project's cards to
  list, and the @ list in the same box finds nothing then either.
- **Q:** Should the designer's and spec writer's first messages get the same sentence when the idea starts with one of
  the words? **Default:** no. The product owner has read the card by then, and the brief carries what it settled.
- **Q:** Should the idea's tile or card page show the card's title in place of the id after `/hive:read`?
  **Default:** no. It shows as typed, as your chat lines do.

## Alternatives considered

- **Rely on `read_card`'s description alone, with no backend change.** Rejected: the description makes the words a
  request, but nothing puts the read before the first brief, which What done looks like asks for. One sentence does.
- **Open the list for a `/hive:read` anywhere in the text.** Rejected in Refine: first word only, as in chat boxes.
- **Offer Claude Code's commands too.** Rejected: they'd reach the product owner as words and never run.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One helper, five call sites that each add a prop beside `files`, one paragraph in
  `refineFirstMessage`, their tests and three docs. Every decision reuses a settled list; nothing here needs a design
  call, and no chunk is big enough to hand off.
