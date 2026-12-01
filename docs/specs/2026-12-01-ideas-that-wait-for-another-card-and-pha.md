# Ideas that wait for another card, and phase lists

An idea started before the work it builds on is on main gets built on the wrong code. This is most visible when a new
project's plan comes out as phases. Today nothing says that phase 2 waits for phase 1. With this change, an idea can
**wait for one card** of its project that isn't on main yet. The link is one id on the card. While that card isn't on
main, Start and the drag to Refine are refused. When it lands, the idea joins Home as ready, with Start and a
notification. A project chat gets **Make it phases** beside Make it an idea. It turns the phases the chat settled into
a list you edit and add as ideas in order, each waiting for the one before it. Deleting a card that isn't on main
deletes the ideas waiting for it too, and the confirmation names each one first.

## Outcome

**What you get:**

- **A Waits for picker** in New idea (and so in every Add an idea field), in a chat's Make it an idea form, and in an
  idea's Edit on the Ideas page and on its card page. A waiting idea says what it waits for on its tile, on the Ideas
  page and on its card page, and Start and the drag stay refused until that card is on main.
- **Make it phases** in a project chat turns the phases the chat settled into a list: one idea per phase, in the
  chat's order. You can edit, reorder, add or remove phases. Add makes them ideas that each wait for the one before.
  Add & start does the same and starts the first.
- **When a card lands,** every idea that waits for it turns ● needs you and joins Home: "“<card>” is on main. Start it
  when you're ready.", with Start and a macOS notification. Its product owner opens Refine having read the earlier
  card's spec and your Try it feedback.
- **Delete takes the waiting ideas with it** for a card that isn't on main, and the question names each of them. A
  card's page shows what it waits for, or waited for, and which ideas wait for it.

**How to verify:**

- In a project chat that planned three phases, press Make it phases, swap two phases with ↑ and ↓, and press Add. The
  project's Ideas shows three ideas in that order. The second and third say "Waits for …". Their Start is greyed with
  "Start waits until “…” is on main.", and dragging one to Refine leaves it in Ideas.
- Take the first phase through to Done. The second turns up on Home as "Ideas · ready" with Start, and a notification
  arrives. Its tile shows ● needs you. After Start, the product owner's first reply mentions what the first phase's
  spec or your Try it feedback changes for this one.
- Open Delete on a card in Build that two ideas wait for, one through the other. The question names both, and after
  Delete all three are gone. Delete a Done card that an idea waited for, and the idea stays.
- Edit an idea A, where idea B already waits for A. In A's picker, B is greyed with "· waits for this idea". A
  request that makes A wait for B anyway is refused with a 409.
- In a chat that planned no phases, Make it phases shows the session's reason above an empty one-phase list.

## Key decisions

- **The link is one nullable column, `cards.waits_for`** (new). It holds the id of the card the idea waits for, and
  it's kept after Start so a card's page can say what it waited for. An idea *still waits* while that card exists
  and isn't in Done. Nothing is stored at landing, so a readiness flag can't drift from the card it describes. A card
  deleted from Done leaves its waiting ideas ready. Only a card on main can go without its waiting ideas, so a
  missing card always means one that landed.
- **Start is refused in `moveCard`** (extends). Start on the tile, the Ideas page, the lane bar and Home, the drag,
  and Add & start all go through `Hive.moveCard`. It refuses with 409 and `startWaitReason(title)`. The page's
  greyed Start reads the same shared words through `laneActions`' `start` rule, which gets a `waitsFor` input.
- **The server decides which picks are allowed** (new). `GET /api/projects/:id/wait-options?for=<cardId>` lists the
  cards an idea may wait for, and greys the ones that would make a loop. It uses the same function the add and the
  edit refuse with, so the picker and the 409 can't disagree. The Ideas page and the card page don't hold the board,
  so the page can't work this out on its own.
- **Ready ideas join Home as kind `ready`** (extends). `waitsForYou` takes in an idea in Ideas whose link no longer
  waits. It arrives under the existing Ready for you notification switch, with Start as its action, and
  `waiting_since` is set when the card it waited for lands. The Notifier reads `forYou()`, so it needs no change.
- **Delete takes the chain, and only the chain it named** (new). `deleteCard` deletes every idea that waits for the
  card, directly or through other ideas, unless the card is in Done. The card's rows and the ideas' rows go in one
  transaction. The page sends the ids its question named, and
  a chain that differs by the time you press is refused with 409, so Delete never removes an idea you weren't shown.
- **Make it phases is a second kind of the chat's draft** (extends). `IdeaDraft` gets `kind` and `phases`. A new
  `phases-draft` role, with its report schema, rides in the chat's session as `idea-draft` does. The button only
  reads the chat and plans nothing.
- **A list is added in one request and one transaction** (new). `POST /api/chats/:id/phases` inserts every phase and
  its link together, so a page closed halfway can't leave half a chain. Add & start then makes Start's move on the
  first phase, as `createAndStart` does.
- **The product owner reads the earlier card from its first message** (extends). `refineFirstMessage` gets a
  paragraph with the card the idea waited for, its spec path and your Try it feedback. The role file doesn't change.

## Goals

- Make the order of dependent ideas something the hive enforces, not something you have to remember.
- Make a chat's phased plan into a chain of ideas in one step, and try each phase before the next one starts.
- Never build an idea on a main that lacks the work it was planned on top of.

## Non-goals

- Waiting for more than one card, or for a card in another project.
- Changing what a card waits for once it has started.
- Starting an idea by itself when the card it waits for lands, or the hive rewriting a waiting idea's text.
- The phase button planning anything of its own.
- Drop and Park, neither of which is built. The docs state their rule (below), and they follow it once they're built.
- Setup running again after a build has changed what runs, and Try it's "Nothing to run" line, which are split off as
  their own idea.

## Design

### The link

`CardRow.waitsFor: string | null` is a new column, `waits_for`, added by the existing column migration and null for
every card already stored. A shared module, `packages/shared/src/waits.ts`, holds what both sides read:

- **`WaitLink`** `{ id, title: string | null, lane: Lane | null }`. It's built from the named card as it is now. Title
  and lane are null once that card is deleted.
- **`stillWaits(link)`** is true when the card exists and isn't in Done.
- **`startWaitReason(title)`** is "Start waits until “<title>” is on main."
- **`waitingChain(cardId, cards)`** lists every idea waiting for the card, directly or through other ideas. Each comes
  with the idea it waits *through*, or null for a direct one. It returns nothing for a card in Done. Only ideas can be
  in a chain: Start is refused while an idea still waits, and Done is final.

`CardSummary.waitsFor: WaitLink | null` carries the link on every summary. `CardDetail.waitedBy` carries the card's
chain. `emitCard(id)` also emits each card whose link names `id`, so a waiting idea's lane chip and Start follow the
card it waits for. Any add, edit or delete that makes, changes or removes a link also emits the cards at both ends.
The card page refetches when an event concerns a card in its `waitedBy`, and when an idea in Ideas is updated to wait
for this card or for a card in its `waitedBy`, since it has then joined the chain. Once the card's own `card.deleted`
has arrived, the page ignores every later event.

### Choosing what an idea waits for

`NewCardBody.waitsFor?: string` and `UpdateIdeaBody.waitsFor?: string | null` set the link. On an edit, null clears
it and leaving it out keeps it as it is. Edits stay allowed only in Ideas. A backend function in `board/waits.ts`
checks a pick, first match winning:

- the card doesn't exist or is being deleted: 409 "That card is gone.";
- it's in another project: 409 "An idea can only wait for a card of its own project.";
- it's in Done: 409 "That card is on main already.";
- it's the idea itself, or it's in the idea's chain (it waits for the idea, directly or through other ideas): 409
  "That would make the ideas wait for each other."

An edit that names the idea's current card is never refused, so a ready idea can be saved as it is. `start: true`
together with `waitsFor` is refused with Start's reason before anything is added.

`GET /api/projects/:id/wait-options?for=<cardId>` lists the project's cards not in Done and not being deleted, in
board lane order and oldest first within a lane, without the `for` card. Each comes with `loop: boolean`, from the
same check. The idea's current card stays in the list even once it's in Done. A new `WaitsForPicker` component
fetches the list when it opens. It's a `<select>` with an optgroup per lane: "Nothing" comes first, and a loop option is
disabled and labelled "<title> · waits for this idea". Under it, a note reads "Pick a card this idea builds on, and Start waits until it's on main.", or
"Start waits until “X” is on main. It's in Build now." The picker sits under Idea:

- **in New idea,** disabled with "Choose a project first." until a project is chosen. A change of project clears the
  pick;
- **in a chat's Make it an idea form;**
- **in Edit on the Ideas page** (`IdeaItem`);
- **in the card page's Idea panel.** The Ideas view holds the pick together with the title and text, Save saves all
  three, and the lane bar's Start saves them first, as it does today. Start's greyed reason reads the pick.

Wherever a form has Add & start, the button is greyed while the pick names a card, with "Add & start is greyed until
then." under the buttons.

### Where a waiting idea shows it

- **Tile** (`CardTile`), on the Board in both layouts: a line under the title. While the idea waits it reads "Waits
  for <title>" with the card's lane as a chip. Once ready it reads "✓ <title> is on main". The title links to the
  card. Start is greyed with the reason as its tooltip, and the tile can't be dragged. A ready idea's badge is
  ● needs you: `cardBadge` gives one to an idea whose link no longer waits, so the board summary counts it.
- **Ideas page** (`IdeaItem`): the same line under the title, the ● needs you badge once ready, and the reason under
  the actions while Start is greyed.
- **Card page:** a quiet line under the title.
  - In Ideas, the line is the tile's.
  - After Start it reads "Waited for <title>", with ✓ on main or the card's lane.
  - While the card isn't on main and ideas wait for it, it reads "Waiting for this card: A, B · 2 more after them",
    linking each direct idea.
  - A deleted card's line is left out, and a ready idea whose card is gone reads "✓ The card it waited for is on main".

### Ready, on Home

`waitsForYou` also takes in a card in Ideas whose link is set and no longer waits. In `whatItWants`, the lane `ideas`
gives `ready` with "“<title>” is on main. Start it when you're ready.", or "The card it waited for is on main. Start
it when you're ready." when that card is gone. `ENTRY_ACTIONS` gains `start`. `ForYouItem.idea: string | null` carries
the idea's text, which the entry shows in a panel labelled "The idea". On an idea entry, the link reads "Open the
card", not "Open the chat". `finishLanding` sets `waiting_since` to now on each idea whose link names the card, through
a new `HiveDb.restartWaiting(ids)`, since `updateCard` never writes it. Home then sorts these ideas by when they became
ready, and the card's `emitCard` brings them in. Ready for you's description gains "an idea whose card is on main".
A ready idea stays on Home until you Start it, delete it, or set its Waits for to Nothing. A phase only becomes ready
after you've tried and accepted the one before it, and that's usually when you want to start it.

### Delete

`deleteCard` reads the card's chain before anything changes. It refuses with 409 "The ideas that wait for this card
changed. Look again before you delete." unless the request's `also`, a comma-separated query parameter, names exactly
that chain. A request without `also` names none. Then:

- every idea in the chain is marked deleting in the same tick as the card, so Home and the Ideas page drop them at once;
- the card's app, ports, worktree and branch are cleared as today;
- one transaction deletes the rows of the card and of every idea in the chain. Ideas have no worktree, branch or app
  to clear, so nothing of theirs waits outside it. A stop or a throw can't leave an idea naming a card that never
  landed, and a missing card still always means one that landed;
- then comes the in-memory clean-up, with a `card.deleted` event for each card;
- the card that the deleted card waited for, if there is one, is emitted.

Project removal is unchanged: it already deletes every card. `deleteQuestion` in `deleteText.ts` takes the chain, and
the tile, the Ideas page and the card page's Delete card all add a line under their question. It reads "This idea
waits for it, and is deleted too:" or "These 3 ideas wait for it, and are deleted too:", then lists the ideas, each
marked "(waits for <title>)" when it waits through another idea. The Board and the Ideas page work out the chain from
their own summaries with `waitingChain`. The card page reads `waitedBy`, and refetches the card after any refused
Delete, so the question names the chain as it is now.

### Make it phases

**The draft.** `IdeaDraft` gets `kind: "idea" | "phases"`, and a stored draft without it reads as `idea`. It also gets
`phases: { title, text }[]`, empty for an idea. `POST /api/chats/:id/draft` takes `{ kind? }`, which defaults to
`idea`. `ideaDraftBlock` takes the open draft's kind, so both buttons grey together with "Add or cancel the phases
first" or the idea's line. While phases are drafted, the reply box's hint, and the 409 a message gets, read
`PHASES_DRAFTING`: "Claude is drafting the phases". The `phases` draft turn sends `roles/phases-draft.md` at the top of its message, then its
rider rules and the ideas already made from the chat, and ends with `PHASES_DRAFT_SCHEMA`
`{ status, reason, phases: [{ title, text }] }`. It has an entry in `ROLE_TURNS`, so the Role prompts page shows it. The
role tells the session to:

- take the phases the chat settled, in the chat's order;
- give each a title of a few words with no number, and a text of a few sentences in your words;
- not plan, split or merge phases itself;
- report `blocked` with a reason when the chat settled none.

`parsePhasesDraftReport` accepts a `done` report with at least one phase that has both a title and a text.

**The form.** A new `PhaseListForm` takes the idea form's place under the chat log. Its header reads "Phases · 3"
over "Added as 3 ideas in this order, each waiting for the one before it to be on main." Each numbered phase has:

- Title and Idea fields;
- ↑ and ↓, greyed at either end;
- Remove, greyed when only one phase is left.

Phase 1 also has the Waits for picker, without its note. Every later phase says "Waits for phase N". Then come
**+ Add a phase**, **Add**, **Add & start** and **Cancel**. Add and Add & start are greyed until every phase has a
title and an idea. The list's edits stay in the form, as the idea form's fields do today. A `failed` draft shows its
reason above a list of one empty phase, as Make it an idea opens an empty form.

**Adding.** `POST /api/chats/:id/phases { phases, waitsFor?, start? }` calls a new `Hive.createPhases`. It runs the
idea checks on every phase, so each needs a title and a text and there must be at least one. It checks `waitsFor` for
the first phase and refuses while the chat's form waits on a card. `start: true` together with `waitsFor` is refused
with Start's reason before anything is inserted, as `POST /api/cards` refuses it. Then one transaction inserts every phase as
`insertIdea` does, each with the chat's copy. Phase n + 1 waits for phase n, and phase 1 waits for `waitsFor`. The
same transaction closes the draft. With `start`, it instead writes the idea form's `start-failed` draft on phase 1,
with no reason yet, and the request then runs Start's move on phase 1, quietly, as `createAndStart` does. When the
start fails, the form shows phase 1's Start and Close. Each phase gets a chat note linking to its card: "Made phase 1
of 3 and started it: <title>." or "Made phase 2 of 3: <title>.". The answer is `{ cards: CardSummary[] }`, in order.

### The product owner reads the earlier card

When an idea with a link enters Refine and the card it names still exists, `refineFirstMessage` gets a paragraph. It
says the idea waited for “<title>”, which is now on main, and that its spec is at `<specPath>` in the worktree, which
was branched from that main. It then lists your Try it feedback on that card, from its `feedback` events, oldest first,
or "(You accepted it without feedback.)". It ends: "Read them before you write the brief: what the person learned
trying it may change this idea." When the card is gone, the message is as today.

### Docs

- **CONCEPT.md:** the Ideas row and Lane Actions (Start greyed while waiting); Project chat (Make it phases); Card
  (what it waits for); Home (ready ideas); and Delete under Worktrees. The rule for Drop and Park also goes in: Drop
  takes the waiting ideas with it, and Park doesn't, since a parked card isn't on main and its ideas go on waiting.
  "Cards that depend on each other" under Out of scope narrows to "Waiting for several cards, or for a card in another
  project."
- **ARCHITECTURE.md:** `Card.waitsFor`; the `phases-draft` row in Roles; the new routes and bodies; Card Moves rows
  for the refused Start and drag, the move to ready at landing, and Delete's chain.
- **A changelog entry,** `docs/changelog/2026-12-01-ideas-that-wait-for-another-card.md`.

## Open questions

- **Q:** Should a ready idea's Home entry show the idea's text? The designer added it beyond the brief. **Default:**
  yes, in a panel labelled "The idea", since the entry is where you decide to Start.
- **Q:** Should a phase list have a largest size? **Default:** no cap. The list is what the chat planned, and you see
  every phase before you add it.
- **Q:** Should a picked card that lands between opening the form and pressing Add be refused? **Default:** yes,
  with "That card is on main already.", as the brief says an idea waits only for a card not yet on main. You then
  pick Nothing.

## Alternatives considered

- **A `readySince` flag written at landing.** Rejected. Readiness follows from the named card's lane, and
  `waiting_since` already gives Home's order. A flag is one more thing to keep true through edits and deletes.
- **Working out the picker's options on the page from the board.** Rejected. Only New idea holds the board, and
  greying loops on the page would be a second copy of the server's refusal.
- **Adding a phase list as one `POST /api/cards` per phase from the page.** Rejected. A page closed halfway would
  leave half a chain, with nothing to tie the rest on to.
- **A Not now action on a ready idea's Home entry**, which would take it off Home and keep the link. Rejected: a
  ready idea stays on Home until Start, Delete or a cleared link.
- **Notify once, and show a ready idea only on its tile and the Ideas page, never on Home.** Rejected for the same
  reason.
- **Delete without the `also` check.** Rejected. Another tab can make an idea wait for the card after the question
  was drawn, and Delete would then erase an idea it never named.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead and 2 chunks.** The lead (Opus 5.5) builds the core: `shared/waits.ts` and the type changes,
  the column, the pick check and `wait-options`, the refusal in `moveCard`, Delete's chain, readiness on Home, the
  Refine paragraph, and the `WaitsForPicker` component. That settles every interface. Then, in parallel:
  - **Sonnet 5.5, the waiting UI:** `CardTile`, `IdeaItem` and the Ideas page, the card page's lines and Idea panel,
    `ForYouEntry`, New idea, and the Delete questions.
  - **Sonnet 5.5, Make it phases end to end:** the role file and schema, the draft kind in `chats/index.ts`,
    `createPhases` and its route, `PhaseListForm`, and the picker in `IdeaDraftForm`.
- The lead finishes with the integration pass, the docs and the changelog. The two chunks share no files.

## Amendments

- 2026-12-01: The card page also refetches when an idea newly waits for the card or for an idea in its chain, ignores events once the card is deleted, and refetches after a refused Delete. The narrower rule left Delete card stuck on a stale chain after a 409 until a reload.
