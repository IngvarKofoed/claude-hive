# Add & start in New idea

Starting a fresh idea takes two steps today: Add in the idea form, then finding the card in Ideas and pressing Start
or dragging it to Refine. When you already mean to refine it now, the second step is busywork. The header's New idea
form and a project chat's Make it an idea form get an **Add & start** button beside Add. One request to the server
adds the idea and makes the same move Start makes, so the worktree, ports, setup and the product owner's first turn are
Start's own. You stay where you are. If the add works and the start doesn't, the idea stays in Ideas with the reason,
and the form stays open to try the start again without adding the idea twice.

## Outcome

**What you get:**

- **Add & start beside Add** in the header's New idea form, including when a project's Add an idea field opens it from
  the Board or the Ideas page, and in a project chat's Make it an idea form.
- **One press adds the idea and moves it to Refine,** as Start does. The header's form closes with no extra line, and a
  project chat's note says "Made an idea and started it", linking to the card.
- **A start that fails leaves the idea in Ideas with the reason.** The form stays open, saying the idea was added and
  why it didn't start, with **Start** to try again and **Close**.

**How to verify:**

- Fill in New idea and press Add & start. The form closes. The card shows in Refine with ▶ working on the Board and in
  Home's In progress column, never in Ideas, and the product owner opens with a draft brief.
- In a project chat, press Make it an idea, then Add & start. The chat's note reads "Made an idea and started it:
  <title>." and links to the card, which is in Refine.
- In a project with no remote, rename its `main` branch for a moment, then press Add & start in either form. The form stays open with
  "Added to Ideas, but it didn't start: …", and the idea is in Ideas with that reason. Rename `main` back and press
  Start in the form: it closes, the card is in Refine, and the project has one card for it, not two.
- Plain Add, and Enter in the Idea box, still add the idea to Ideas without starting it.

## Key decisions

- **One request: `POST /api/cards { …, start: true }`** (extends). The server adds the card, then runs
  `Hive.moveCard(id, "refine")`, the move Start and the drag already make. The page doesn't make two calls: a project
  chat's note has to know whether the idea started, and a page closed between two calls would leave an idea that never
  started.
- **A failed start still answers 200 with the card** (new). The answer is the card as it now stands: in Refine when it
  started, in Ideas with its `moveError` when it didn't. The page tells the two apart by `lane`, and keeps the card's
  id for Start. An error status would hide that the add worked, and lose the id.
- **Start in a failed form is today's move** (reuses). It calls `POST /api/cards/:id/move { lane: "refine" }` on the
  card already added, so trying again can never add a second idea.
- **A project chat's failed start lives on the draft** (extends). `IdeaDraft` gets a fourth status, `start-failed`,
  with the card's id, written when the idea is added, so the form waits on that card from then on. The chat's draft is
  already server state, so the form survives a refetch, a reload and a restart, and its Add can't add the idea twice.
  Close clears it through today's `DELETE /api/chats/:id/draft`, and the card entering Refine from anywhere clears it
  too.
- **The header form's failed start is held in the form** (reuses). New idea's state is already the page's own. Leaving
  the page closes it, as today, and the idea stays in Ideas with its reason.
- **A lost answer is looked up, never added again** (new). The header form's Add & start sends a card id it chose
  itself, `NewCardBody.id`, a UUID. When no answer comes back, the form asks for that card instead of guessing, and a
  card that already has the id is refused with 409, so the idea can't be added twice.
- **Quiet until the start ends** (new). With `start`, the add sends no `card.updated` and writes no chat note until the
  move has ended, so the idea doesn't flash into the Board's Ideas cell and the Ideas page while its worktree is made.
- **Add stays the main button** (reuses). Add keeps the primary look, and Enter in the Idea box still presses it.
  Add & start is a plain button, enabled under exactly Add's conditions.
- **Not a lane action** (reuses). Add & start is a form button like Add, so `LANE_ACTIONS` and Ideas' lane actions
  don't change.

## Goals

- Add and start a new idea in one press, from every place an idea is made: the header, a project's Add an idea field
  (which opens the header's form), and a project chat.
- Make exactly the move Start makes, with nothing of its own about worktrees, setup or Refine.
- Never add an idea twice because its start failed.

## Non-goals

- Changing Start, the drag to Refine, or Refine itself.
- Opening the card page, or showing a line linking to the card, after Add & start.
- Skipping Refine, for example straight to Spec.
- Starting several ideas at once.
- Fixing Start's existing gap: a start that fails after the worktree was made (a broken product-owner role file)
  leaves the worktree behind, so the next Start fails on the branch that already exists. Add & start inherits it.

## Design

### The server

`NewCardBody` gets `start?: boolean`. The route checks it as `good` checks `skipMockup`: anything but `true`, `false`
or absent is a 400, "start must be true or false.". Without `start`, nothing changes. With it, the route calls a new
async `Hive.createAndStart(projectId, title, text, chatId, id)`, so `createCard` stays synchronous for its many
callers.

`NewCardBody` also gets `id?: string`, the card's id as the page chose it. Both kinds of add check it before the
insert: anything but a UUID is a 400, "id must be a UUID.", and an id a card already has is a 409, "That idea was
already added.", adding and moving nothing. Without it the hive picks the id, as today. Plain Add sends none.

`createAndStart` runs `createCard`'s checks and insert, with two changes:

- **Quiet:** no `emitCard` and no `ideaMade` note. The first thing the page hears is the move's own event:
  `setState(…, "working")` once the card is in Refine, or the `moveError` update when it isn't.
- **The draft waits on the card:** for a card made from a project chat, the insert transaction writes the chat's
  draft, where `createCard` clears it, as `{ status: "start-failed", title, text, reason: "", cardId }`, without
  emitting. An empty `reason` means the start is still under way.
- **Then the move:** `moveCard(id, "refine")`, in the same tick as the insert, so nothing can move or delete the card
  in between. If the move throws, the error is caught. A card still in Ideas with no `moveError` gets the error's
  message stored as its `moveError` and emitted, so the reason always shows on the idea. Today `enterRefine` already
  stores it for git and role-file failures.

It answers with `summary(id)`, either way. For a card made from a project chat, once the move has ended:

- **Started:** `ideaStarted` has cleared the draft, and the note reads "Made an idea and started it: <title>.",
  linking to the card.
- **Not started:** the note reads "Made an idea: <title>.", as after Add. The draft's `reason` becomes the card's
  `moveError`, and the chat is emitted.

`ProjectChats.ideaMade` takes a `started` flag for the note's wording. A new `ProjectChats.ideaStarted(chatId, cardId)`
clears a `start-failed` draft that waits on that card, and `enterRefine` calls it for a card with a `chatId`, so a
Start from the Ideas page, the Board, the card page or a drag closes the chat's form too. A later Start leaves the
note as it was written: "Made an idea".

`IdeaDraft.cardId?: string` is set only on `start-failed`. At startup nothing is moving, so `recoverAfterRestart`
gives a `start-failed` draft with an empty `reason` the reason "The hive stopped before it started.": the restart cut
its start off, and the chat shows Start and Close on the card already added. One with a reason is left alone. Make it
an idea stays greyed while it's open, and `ideaDraftBlock` gets a reason of its own
for it, "Start or close the idea first", since the form then offers Start and Close, not Add and Cancel.
`IdeaDraftInput` gets `startFailed: boolean`, read in place of the `draftOpen` check when true.

### The header's New idea form

`NewIdea.tsx`'s buttons become **Add** (primary, submit, as today), **Add & start** (plain) and **Cancel**. Add & start
is enabled by the same `canAdd`, and shows "Starting…" while its request runs. Meanwhile the form can't close, as
during an Add. It calls `api.newCard({ projectId, title, text, start: true, id })`, with an id from
`crypto.randomUUID()`:

- **In Refine:** the fields clear and the form hides, as after Add.
- **In Ideas:** the form holds `startFailed: { cardId, reason }`. The Project, Title and Idea fields are disabled and
  keep what was added. An alert reads "Added to Ideas, but it didn't start: <reason>". The buttons become **Start**
  (primary) and **Close**.
- **A refusal** (a 4xx) means nothing was added. It shows as Add's error does today, and the form stays editable.
- **No answer** (a failed request or a 5xx) may have come after the add, for example when the hive stops during a
  start that waits up to 60 s while main is fetched. The form holds `noAnswer: { cardId, reason }`: the fields are
  disabled and keep what was sent, an alert reads "The hive didn't answer, so the idea may be added already:
  <reason>", a line under it says "Add & start looks for it first, so it's never added twice.", and the buttons
  become **Add & start** (primary) and **Close**.

In the no-answer state, Add & start looks the card up by its id (`GET /api/cards/:id`) and shows "Starting…". A 404
sends the add again with the same id, and a card in its answer is read as the first answer's card was. Found in
Ideas, it makes Start's move: the form closes, or holds the failed state with the move's reason. Found in a later
lane, it was started already, and the form closes. A lookup or a second add that fails in any way keeps the no-answer
state with the new reason. That includes a refusal: a 409 "That idea was already added." means the card exists, so
the form never becomes editable again from this state. Close clears the fields and hides the form, as in the failed
state.

In the failed state, Start calls `api.moveCard(cardId, { lane: "refine" })` and shows "Starting…". If it works, the
form clears and hides. If not, the alert shows the new reason. Close, Escape and the header's New idea button clear the
fields and hide the form, so reopening it can't add the same idea again. Enter does nothing there, since the Idea box
is disabled. A new preset from an Add an idea field ends the failed state as Close would, then fills the form afresh.

While it holds `startFailed` or `noAnswer`, the form listens to the hive's events as the Ideas page does. A
`card.updated` for that card in a lane other than Ideas, or a `card.deleted` for it, clears the fields and hides the
form as Close does. A card started from the Board or the Ideas page, or deleted, can't leave the form claiming it
didn't start. A `card.updated` that brings the card's `moveError` puts the form in the failed state with that reason.

From the Ideas page, a started idea never joins the list, and no "is in Refine now" line shows. That line stays
Start's, on an idea already listed. A failed one joins the list with its reason, through the page's existing
`card.updated` handling.

### A project chat's Make it an idea form

`IdeaDraftForm.tsx` gets the same three buttons in the same order. Add & start calls
`api.newCard({ projectId, title, text, chatId, start: true })`, shows "Starting…", then `onChanged()`, which
refetches the chat. The server has by then either cleared the draft, so the form goes, or given the `start-failed`
draft its reason. While its own request runs, the form keeps showing "Starting…", whatever a refetch says.

A `start-failed` draft with an empty `reason`, seen in another tab while the start is under way, renders its fields
and buttons greyed with "Starting…". One with a reason renders the form with Title and Idea disabled and filled from the draft, the alert "Added to
Ideas, but it didn't start: <reason>", and **Start** (primary) and **Close**. Start calls
`api.moveCard(draft.cardId, { lane: "refine" })`, then `onChanged()`: the server's `ideaStarted` has cleared the draft.
A failed Start shows its own error in place of the draft's reason. Close calls `api.closeDraft(chatId)`, as Cancel
does. `ProjectChatPane` passes `startFailed` to `ideaDraftBlock`.

### Docs

CONCEPT.md's Ideas row ("Moves on when") and its Project chat section name Add & start. ARCHITECTURE.md's Card Moves
Ideas row, the `POST /api/cards` line and the Chat table's `draft` get the same.

## Open questions

- **Q:** Should deleting a card clear a chat form that waits to start it? **Default:** no. Start then says "No such
  card.", and Close closes the form.

## Alternatives considered

- **Two calls from the page,** `newCard` then `moveCard`. Rejected: the add clears the chat's draft and writes
  "Made an idea" before anyone knows whether the start works. A page closed between the calls would also leave an idea
  that never started.
- **A 409 for a failed start.** Rejected: the add did happen, and the page would lose the card's id for Start.
- **Holding the chat's failed form in page state.** Rejected: the refetch after the add would close it, since the
  server had cleared the draft, and a reload would lose it. The draft is already the server's.
- **Closing the chat's form when the idea is added,** reopening it only on a failed start. Rejected: after a restart
  the idea sits in Ideas with no form and no note in the chat.
- **Accepting a second Add after a restart.** Rejected: with a remote the window is up to 60 s, while `mainBase`
  fetches main, and the goal is never to add an idea twice.
- **Finding a lost answer's idea by its title and text** in the project's Ideas. Rejected: it could find an older idea
  with the same words. The page-chosen id finds exactly the card the request added.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead first settles the shared types (`NewCardBody.start`, the
  `start-failed` draft, `ideaDraftBlock`'s `startFailed`), then builds the server (`hive.ts` `createAndStart` and the
  `enterRefine` hook, the route, `chats/index.ts`), its tests and the docs. In parallel, once the types are in, one
  subagent builds both forms (`NewIdea.tsx`, `IdeaDraftForm.tsx`, `ProjectChatPane.tsx`) and their tests against the
  contract in this spec.
- **Opus 5.5 lead, Sonnet 5.5 for the forms.** The quiet add and the failed-start answer are the `(new)` parts and sit
  on the server. The forms transcribe a settled contract.

## Amendments

- 2026-11-30: The header form's Add & start sends a page-chosen card id, and a lost answer (a failed request or a 5xx) holds the form in a no-answer state whose Add & start looks the card up before adding; only a 4xx means nothing was added. The code was changed this way at the person's "Change the code" answer, so an idea is never added twice, and the spec still said a network error meant nothing was added.
- 2026-11-30: The no-answer state's second add keeps that state on any failure, a refusal included, and only a card in its answer is read as the first answer's card was. "Read as the first one's" could be taken to mean a 4xx unlocks the form, while a 409 there means the card already exists.
