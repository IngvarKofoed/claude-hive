# Refine, Mockup and Spec can make ideas

While you shape a card, the talk often turns up work that belongs on a card of its own: something moved out of scope,
a card too big that should be split into phases, or a follow-up for after it lands. Today the product owner, designer
and spec writer can't add it, so you leave the card and type the idea yourself, or it's lost in an Out of scope list.
This gives those three sessions `make_idea` and `make_phases`, as a project chat has them, in a card's version: ideas
go into the card's own project's Ideas, each may wait for this card, a line in the card's chat links to each one, and
the session never starts or changes an idea. A split keeps this card as phase 1: the tools make the later phases, and
the card's own scope narrows to phase 1. The tools are offered only on the turns you take part in, in Refine,
Mockup and Spec, and never on the spec keeper's or an amendment's.

## Outcome

**What you get:**

- In Refine, Mockup and Spec you can say "make that an idea" or "split this into three phases", or say yes to the
  session's "Make this an idea?", and the ideas appear in the project's Ideas without you leaving the card.
- Each idea it makes leaves a line in the card's chat, "Made an idea: <title>.", linking to the new card and saying
  what it waits for; a follow-up or a later phase waits for this card, an out-of-scope piece usually doesn't.
- Splitting the card makes this card phase 1: the later phases become ideas, the first of them waiting for this card,
  and the product owner or spec writer narrows the brief or spec to phase 1 in the same turn.
- Each new idea's text ends with a line naming this card, so its own product owner reads this card before it writes
  the brief.
- The same idea asked for twice is added once.

**How to verify:**

- In a card's Refine chat, ask the product owner to make an out-of-scope point an idea: it appears in the project's
  Ideas, waiting for nothing, and the card's chat shows "Made an idea: …" linking to it.
- Ask for a follow-up "for after this lands": the new idea says "Waits for <this card>", and Start on it is greyed.
- Ask the spec writer to split the card into three phases: two ideas appear, phases 2 and 3, phase 2 waiting for this
  card and phase 3 for phase 2, with one chat line per phase, and the spec now covers only phase 1.
- Ask again for the same idea in the same words: nothing new appears, and the session says it was already added.
- During an amendment in Spec, the spec writer can't make an idea: asked, it answers that it can't, no idea appears,
  and no "Made an idea" line is written. Reaching an amendment takes a full run through Try it and a Send back, so
  this one, like the spec keeper's case, is checked by backend tests of `ideasOffered` and the bound tools rather than
  in Check's browser; you can try it by hand on a card that's in an amendment.

## Key decisions

- **A card's own variant of the two tools** (extends). `make_idea` and `make_phases` keep their names, but a card
  session gets a card-shaped description and input: `title`, `text` and `waitsForThisCard` (phases: `phases` alone,
  with no wait flag: the first phase it makes always waits for this card). No `start`, no `images` (a card has no scratch folder), no free `waitsFor`. In
  `hiveTools.ts` each of the two entries gains a `card: { description, shape }`, which `sdkRunner.ts` and
  `describeHiveTool` pick when the bound tools say they're a card's. Reusing the chat's shape and refusing `start` and
  `images` at run time would leave descriptions that talk about "this chat" and a scratch folder.
- **Offered per turn, not per session** (extends). `hiveToolsFor` already runs on every `startTurn`. It now takes the
  card and offers the two idea tools only when the session's lane is the card's lane, that lane is Refine, Mockup or
  Spec, `card.judging` is null and `card.amendment` is null. So the spec keeper's turns (in the spec writer's session),
  the feedback reader, the amender and every spec writer turn during an amendment don't get them. Applying a review in
  Spec does: you're in that conversation.
- **The call checks again when it runs** (extends). Same conditions, plus Park's existing `parked()` check and a card
  that's going to the bin: a refusal answers "Not done: <reason>", as every hive tool does.
- **Ideas are plain ideas, made through `createCard` and `createPhases`** (reuses). No chat, no copied conversation:
  `chatId` stays null, so nothing about the card's chat is copied into the idea, and the board, Ideas page and Home
  update as for any add. `createPhases` learns to make phases from a project id with no chat.
- **What this card made is read from its chat notes, with no new column** (new). A card's chat event gains an optional
  `cardId` in its data, as a project chat's `ChatEvent` already has. The repeat guard compares the call's ideas with
  the cards this card's notes link to, across all its starts and every lane, bin left out, as `refuseRepeat` does for
  a chat. A `madeBy` column on Card was considered; nothing but the guard would read it.
- **Card chat lines link to their card** (extends). The card's chat readers (`chatsOf`, `lastChatItem` and the current
  lane's chat) carry `cardId` into `ChatItem`, and drop it when that card doesn't exist or is in the bin, as
  `ProjectChats.detail` does, so the line reads as plain text. `ChatLog` already renders a `cardId` message as a link
  on its first line: no frontend change.
- **The hive appends the origin line** (extends). The text ends with a line written by code, not by the session:
  "Came up while shaping “<card title>”: /hive:read <card id>." The product owner of the new idea already reads every
  card an idea names after `/hive:read`, so it reads this card's brief and spec without a new mechanism.

## Goals

- Work found while shaping a card gets its own card without you leaving the conversation.
- Follow-ups and later phases wait for this card; out-of-scope pieces stand alone unless the session sees a reason.
- Nothing is made that you didn't ask for or agree to.

## Non-goals

- `start_idea` and `edit_idea` for card sessions: they never start or change an idea, nor this card's own idea.
- Hands-off lanes (Plan, Build, Check, Try it), the spec keeper, feedback reader and amender.
- Ideas for unrelated things a session notices while reading the repo, and ideas in another project.
- Images on an idea made this way.
- Copying the card's chat into the new idea, as a project chat's copy does.

## Design

### The tools a card turn gets

`ROLE_TURNS` lists `make_idea` and `make_phases` for `product-owner`, `designer` and `spec-writer`. The Role prompts
page reads `ROLE_TURNS` and `describeHiveTool`, so it shows them with the card's description at once.

`hiveToolsFor(roleName, cardId, sessionId)` gets the card row from `startTurn` (which already holds it, and already
knows `keeper`). It binds `makeIdea` and `makePhases` only when `ideasOffered(card, session)`:

```ts
const ideasOffered = (card: CardRow, session: SessionRow) =>
  ["refine", "mockup", "spec"].includes(card.lane) && session.lane === card.lane &&
  !card.judging && !card.amendment;
```

The bound object carries `ideasFor: "card"`, which `hiveServer` reads to pick `HIVE_TOOLS.make_idea.card` over the
chat's description and shape. `chatTools` sets nothing, so a chat stays as it is.

The card's inputs:

- `make_idea`: `title`, `text` ("a few sentences: the problem and what to do about it, with enough of this talk that
  someone who wasn't in it understands"), `waitsForThisCard?: boolean`.
- `make_phases`: `phases: { title, text }[]` (min 1): the phases after this one, since this card is phase 1. The first
  of them always waits for this card, and each later one for the one before, as Make it phases does. The description
  says so, and that the session narrows this card's brief (product owner) or spec (spec writer) to phase 1 in the same
  turn; the designer, who can't change the brief, narrows its mockup and says in its reply that the brief still holds
  the whole scope.

### A call

`cardMakeIdea(cardId, sessionId, input)` and `cardMakePhases(…)`, beside `chatMakeIdea`:

1. Refuse unless the card is still there, not parked away from this session, not going to the bin, and
   `ideasOffered` still holds for the session's lane: "Not done: the card has moved on." or Park's wording.
2. `refuseCardRepeat(cardId, ideas, phases)`, on the session's own title and text, before the origin line is added:
   the cards linked from this card's chat events (`eventsOf(cardId, ["chat"], { all: true })` with a `cardId`), bin
   left out, each compared with its stored `ideaText` with the origin line stripped. The same trimmed title and text,
   image markers left out, refuses the whole call with the chat's words ("that idea was already added." / "…(phase n,
   “title”). Nothing was added."). So a retitled card (`write_brief` renames it) still catches a repeat.
3. Append the origin line to each text.
4. `createCard(projectId, title, text, null, undefined, waitsFor, "tool")`, with `waitsFor` this card's id when asked;
   or `createPhases` from the project, the first phase made waiting for this card. Every add check stays (`checkIdeaAdd`,
   `checkWaitPick`): waiting for a card in Refine, Mockup or Spec is allowed today.
5. A note in the card's chat, in the session's lane, author `hive`, with the new card's id:
   - "Made an idea: <title>. It waits for this card." or "Made an idea: <title>. It waits for nothing."
   - per phase, numbered with this card as phase 1: "Made phase 2 of 3: <title>. It waits for this card." and "Made
     phase 3 of 3: <title>. It waits for phase 2."
6. Answer the session: "Made the idea “<title>”, id <id>, in Ideas. It waits for this card." or the phases' list,
   as the chat's answers read.

`addChat` gets an optional `cardId`, stored in the event's data and sent in the `chat.message` item.

### What waiting for this card means

An idea that waits for this card turns ready on Home when this card lands, as any waiting idea does. If this card is
parked, the idea keeps waiting. If this card is deleted, the idea goes to the bin with it, as Delete already does for
the ideas that wait for a card, and its question names it first. The role instructions say a follow-up waits, and a split's later phases always do; an
out-of-scope piece doesn't, unless it really can't start before this card lands.

### Role instructions

`product-owner.md`, `designer.md` and `spec-writer.md` each get one short paragraph, the same in all three, modelled
on `project-chat.md`'s:

- You may add ideas to this project's Ideas with `make_idea` and `make_phases`: for work that's out of this card's
  scope, a card too big that should be phases, or a follow-up. Not for things you noticed in the code on your own.
- Only when the person asks in words, or says yes to "Make this an idea?" asked with `AskUserQuestion`, once per idea.
- Choose per idea whether it waits for this card: a follow-up does; an out-of-scope piece usually doesn't.
- A split keeps this card as phase 1: make only the later phases with `make_phases`, and narrow this card to phase 1 in
  the same turn (the brief, the spec, or for the designer the mockup, saying the brief still holds the rest).
- Write the text so someone who wasn't in this talk understands it. Say in your reply what you made, and what was
  refused; "already added" means an earlier turn made it, so don't reword it to add it again.
- The product owner and spec writer also drop what became an idea from the brief's Out of scope or the spec's
  Non-goals, or say there it's now its own idea.

A running session keeps the instructions of its first turn, so cards already in a talk lane get the tools but not the
paragraph; the tool descriptions carry the "only when asked" rule on their own.

### Docs

CONCEPT.md: the Refine, Mockup and Spec rows (or Where You Come In), Role, and Ideas that wait (an idea a card's
session made, waiting for that card). `docs/architecture/roles.md`: the three roles' rows and the `ROLE_TURNS` note.
A changelog entry.

## Open questions

- **Q:** Should the origin line be there for every idea, or only for one that doesn't wait for this card (a waiting
  idea's product owner already reads the card it waits for)? **Default:** every idea: one rule, and an out-of-scope
  idea that waits for nothing needs it most.
- **Q:** Should a card's Ideas tile show where it came from, as a chat-made idea shows its chat? **Default:** no; the
  origin line in its text is enough for now.

## Alternatives considered

- **Reuse the chat's exact tools and refuse `start` and `images`.** Fewer lines, but the descriptions would speak of a
  chat and a scratch folder to a session that has neither.
- **A `madeBy` column on Card.** Clearer to query, but a migration for one guard, when the chat notes already hold the
  link.
- **Offer the tools for the whole session and tell the keeper not to call them,** as `set_status` is handled.
  Rejected: a keeper turn is hands-off, and an idea it makes would be made without you.

- **The phases replace this card,** none waiting for it, and the session tells you to Park or Delete it. Rejected
  for keeping this card as phase 1, so nothing is built twice and no phase waits on a card you're told to delete.
- **Leave the split's shape to the session,** as long as it says which it did. Rejected for one fixed rule.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** The work is one backend thread (`hiveTools.ts`, `sdkRunner.ts`, `types.ts`, `hive.ts`'s
  `hiveToolsFor`, the two make functions, `addChat` and the chat readers in `db/index.ts`), plus three role
  paragraphs and the docs, each step leaning on the one before; there's no chunk a subagent could take without
  re-reading most of it.

## Amendments

- 2026-12-30: How to verify's amendment bullet now says it's checked by backend tests, not in Check's browser. Reaching an amendment needs a full run and a Send back, which a tester's turn can't set up.
