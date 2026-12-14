# Project chat makes ideas through a tool

A project chat gets five of the hive's own tools, so you can say "make that an idea" and it does, in the same turn:
it adds ideas and phases to the project's Ideas, sets what an idea waits for, starts an idea, and changes an idea made
from this chat while it's still in Ideas. The tools run through the same `Hive` paths as Make it an idea, Make it phases,
Start and an idea's Edit, so every check, refusal and "Made an idea" line is the one you know. The chat acts only when
you ask in words, or after you say yes to its own "Make this an idea?" question. The two buttons stay as they are.

## Outcome

**What you get:**

- In a project chat, asking in your own words ("make that an idea", "make it three phases") adds the ideas to the
  project's Ideas in the same turn, each with its usual "Made an idea" or "Made phase n of m" line linking to the card,
  and a copy of the chat on the card for the product owner, brought up to date when the idea starts, however you start
  it.
- Asked to, the chat makes an idea wait for another card of the project, starts an idea, or changes the title, text or
  Waits for of an idea made from this chat while it's in Ideas, with the board's own refusals and a "Started an idea"
  or "Changed an idea" line. A change's line keeps what it replaced, so a wrong change can be put back.
- Once the talk has clearly settled an idea, the chat may ask "Make this an idea?" as a question; it makes nothing
  unless you say yes.
- Make it an idea and Make it phases work as before, and Role prompts lists the chat's new tools.

**How to verify:**

- Talk a small change through in a project chat, then write "make that an idea": a "Made an idea: …" line links to a
  new card in the project's Ideas, whose page shows the chat up to your request. Write "make it three phases": three
  ideas appear, each waiting for the one before, in the chat's order.
- Ask the chat to start the second phase: it says it can't, with "Start waits until “…” is on main.", and the card stays
  in Ideas. Ask it to start the first: that card moves to Refine. Talk on, then press Start yourself on the idea from the
  first bullet (the one made with "make that an idea"): its look-back at Ideas shows the chat including the talk after
  the add.
- Talk on, then ask it to rename an idea it made: the Ideas page shows the new title, the chat shows "Changed an idea:
  …" with the old title and text under it, and the card's copy of the chat now holds the talk since. Ask it to change
  an idea you typed on the Ideas page: it says it can't.
- With a Make it an idea form open and edited, ask the chat to make a different idea: the new card appears, and the
  form is still open with your edits.

## Key decisions

- **Tools, not a fixed-format turn** (diverges). Revisits `docs/changelog/2026-11-28-project-chat.md`, which rejected a
  `draft_idea` tool because the session would choose when to call it, and told the chat never to propose ideas. Here
  that choice is the point: you ask in words, and the chat acts. The buttons keep their fixed-format draft turns.
- **Five tools on the hive's server** (extends). `list_cards`, `make_idea`, `make_phases`, `start_idea` and `edit_idea`
  join `HIVE_TOOLS` in `sessions/hiveTools.ts`, are wired through `HiveTools` and `sdkRunner.ts` like `write_brief`, and
  are listed in `ROLE_TURNS["project-chat"]`, so Role prompts shows them. Chat turns get them; draft turns never do.
- **The hive does the work, on the buttons' own paths** (reuses). A new `Hive.chatTools(chatId)` binds the tools to the
  chat, as `hiveToolsFor` binds a card's, and calls `createCard`, `createAndStart`, `createPhases`, `updateIdea` and
  `moveCard`. Waits for's rules, Start's refusal while an idea waits and the chat's notes all come from the same code.
  `ProjectChats` gets the tools through a lazy dep from `server.ts`, as `Rulebooks` reads `hiveRef`.
- **A tool's add leaves the chat's form alone** (extends). The buttons' adds close the chat's draft form, or set it to
  `start-failed`, and refuse while a form waits on a card (`START_OR_CLOSE`). A tool's add skips both, so a form you
  have open keeps its edits and isn't closed by an idea it didn't make.
- **Only ideas from this chat can be started or changed** (new). `start_idea` and `edit_idea` act on a card whose
  `chatId` is this chat, made by a tool or a button, and only while it's in Ideas and not in the bin. Anything else is
  refused in a sentence. Waits for may name any card of the project, by the picker's rules.
- **A repeated add is refused** (new). A message can reach the chat twice (sent again when the plan's limit lifts, or
  put back by Esc and sent), after its tools already acted. `make_idea` and `make_phases` refuse an idea whose title and
  text match one this chat already made, with "Not done: that idea was already added." The form's add has its
  page-chosen card id for the same job; a tool's add has nothing like it.
- **Asking first lives in the role file** (reuses). Nothing enforces "only when asked", as for every role's limits
  (CONCEPT, Role). The chat asks "Make this an idea?" with `AskUserQuestion`, which already puts the ● on the project's
  Chat. A misread change can be put back from its note (below); an unwanted add or start is undone with Delete or Park.
- **The card's copy catches up on a change and on every start** (extends). After `edit_idea`, and in `enterRefine` on
  every move to Refine of a card from a chat that still exists (Start, the drag, Add & start, Home, `start_idea`), the
  chat's messages since the copy's newest one are added to the card's Ideas chat, images cloned, as `writeIdea` copies
  them at the add. The product owner reads the whole talk, whoever started the idea.
- **Every tool action leaves a note** (extends). Adds write "Made an idea…" and "Made phase n of m…" as today; a start
  writes "Started an idea: <title>." and a change "Changed an idea: <title>.", each linking to the card. A change's note
  also keeps the title, text and Waits for it replaced. What the chat did shows in the chat whatever its reply says.

## Goals

- Turn a settled talk into ideas without leaving the conversation.
- Keep one set of rules for ideas: whatever the chat does, the page would allow, with the same words when it wouldn't.
- Keep you in charge: nothing is made, started or changed unless you asked for it or said yes, and a change the chat
  got wrong can be put back from its line in the chat.

## Non-goals

- Changing or removing Make it an idea, Make it phases or their forms.
- Starting, changing or deleting ideas that didn't come from this chat, and deleting ideas at all.
- Ideas in another project, and an idea's own text carrying images: the chat's images reach the card through its copy.
- The chat changing code or anything else in the repo, and any change to Refine or the product owner beyond the copy
  of the chat it reads being up to date.
- The hive coming up with work on its own (CONCEPT, Out of Scope for Now).

## Design

### The tools

All five answer in text, never by failing: a refusal is "Not done: <reason>", in the words the page shows for the same
refusal. Every result that names a card gives its id, which the chat uses in later calls.

| Tool | Input | What it does |
| --- | --- | --- |
| `list_cards` | none | The project's cards that aren't in Done or the bin, in board lane order: id, title, lane, whether it came from this chat, and the card it waits for. An idea from this chat still in Ideas comes with its text as it is now, so an edit starts from your own changes on the Ideas page. |
| `make_idea` | `title`, `text`, optional `waitsFor` (a card's id), optional `start` | Adds one idea, as Make it an idea's Add does, or Add & start with `start`. Start with `waitsFor` is refused before anything is added. A start that fails leaves the card in Ideas, and the result says why. Refused as a repeat when this chat already made the same idea (below). |
| `make_phases` | `phases: [{ title, text }]` (one or more), optional `waitsFor`, optional `start` | Adds the chain, as Make it phases does: phase 1 waits for `waitsFor`, each later phase for the one before; `start` starts phase 1. When any phase repeats an idea this chat already made, nothing is added, and the result names it. |
| `start_idea` | `card` | Starts an idea from this chat that's in Ideas, as Start does. Refused while it waits ("Start waits until “…” is on main."), when it's already past Ideas, or when it's from elsewhere. |
| `edit_idea` | `card`, optional `title`, `text`, `waitsFor` (an id, or null to clear) | Changes an idea from this chat while it's in Ideas, as Edit does; a field left out keeps its value. Then the card's copy of the chat catches up. The result names what the change replaced, so the chat can put it back when you ask. |

The descriptions tell the session what the role file says (below) in one line each: act only when asked, ids come from
`list_cards` or an earlier result. Each gets an activity line in `describeTool` ("making an idea…", "starting an
idea…" and so on), which the chat page already shows.

### Where the work happens

- **`Hive.chatTools(chatId): HiveTools`** builds the five functions. Each first answers "Not done: the chat is being
  deleted." when the chat is gone or `deps.chats.isDeleting(chatId)` says so (added to the `chats` dep, which
  `ProjectChats` already has).
- **The add paths take an origin.** `insertIdea`, `checkIdeaAdd`, `createAndStart` and `createPhases` get `"form"`
  (today's behaviour) or `"tool"`. With `"tool"` they write nothing to `chats.draft`, skip the `START_OR_CLOSE` check,
  and never call `ideaStartFailed`, which belongs to the form. Everything else (title and text checks, `checkWaitPick`,
  `refuseStartWithWait`, the copy of the chat, `ideaMade` and `phaseMade`) runs as it does for the buttons.
- **Start and edit** check that the card exists, isn't hidden, and has this `chatId`, then call `moveCard(id, "refine")`
  or `updateIdea`, whose own guards (in Ideas, not moving, Waits for's pick) answer the rest. `edit_idea` fills a left-out
  title or text from the card before calling `updateIdea`, which needs both.
- **`ProjectChats`** gets `tools?: (chatId) => HiveTools` in its deps; `server.ts` passes `(id) => hiveRef!.chatTools(id)`.
  `startTurn` puts them on the `TurnRequest` for a chat turn, and leaves them off a draft turn, whose instructions say to
  change nothing. The hive's tools are in `allowedTools`, so they never reach the chat's `canUseTool`, which keeps
  denying everything but `AskUserQuestion`.

### Notes in the chat

`ideaMade` and `phaseMade` write the notes of an add, unchanged. A new `ProjectChats.ideaNote(chatId, said, title,
cardId, replaced?)` writes "Started an idea: <title>." after a tool's start and "Changed an idea: <title>." after a
tool's change, with the title as it is after the change. A change's note goes on, below that line, with what it
replaced, only the fields that changed: "Was:" with the old title, the old text, and "Waited for: <card>" (or
"nothing"). That's where you copy the old words back from on the Ideas page, or ask the chat to put them back.

`ChatLog` links a note that has a `cardId`; it now links only the note's first line and shows the lines below it as
plain text. Every note written so far is one line, so they look as before. A note lands between the chat's words
before the call and its reply after, by time. Notes are the hive's, so a card's copy of the chat never includes them,
as today.

### The card's copy catching up

A new `Hive.catchUpChatCopy(cardId)` copies the chat's messages from you and from the chat whose time is later than
the newest message in the card's Ideas chat, into that chat, with images cloned for the card, as `writeIdea` does. Each
copy keeps its original's time, so "later" is a plain time comparison. Each copied line goes out as the card's
`chat.message`, which `useCardLive` already applies. A card whose chat was deleted, or that came from no chat, is left
as it is.

It runs in two places:

- **After a tool's change,** in the same transaction as the edit. The messages of the running turn written before the
  call are in, your request among them.
- **On every start,** in `enterRefine`, once the worktree is made and right before the lane changes, so
  `refineFirstMessage` reads the copy as it is then. That covers Start on the Ideas page, Home and the card, the drag,
  Add & start, Make it phases' start, `make_idea` and `make_phases` with `start`, and `start_idea`. For an idea just
  added, nothing is new and nothing is copied. A parked card started again catches up the same way.

### The role

`roles/project-chat.md` replaces its last paragraph ("Don't propose ideas or cards on your own…") with:

- You have the hive's tools for ideas. Use them only when the person asks in words, or after they say yes to your
  question. When the talk has clearly settled an idea, you may ask "Make this an idea?" with `AskUserQuestion`, once per
  idea, and make nothing until they say yes.
- An idea is a short title and a few sentences in the person's words: the problem and what to do about it, not a brief
  or a spec. The product owner works it out in Refine, and reads this chat first.
- Phases go in the chat's order. Before you set Waits for or start or change an idea, read `list_cards`, and start or
  change only ideas from this chat.
- Say in your reply what you made, started or changed, and what was refused and why. "That idea was already added"
  means an earlier turn made it: say so, and don't reword it to add it again.
- "Never change anything" stays, with one exception named: these tools change the hive's board, never the repo.

Its `description:` becomes "Talks a project over with you and makes ideas when you ask, reading your checkout and
changing nothing in it." The `ROLE_TURNS` comment that says the chat gets nothing beyond its file goes.

### Restarts, Stop and delete

Whatever a tool finished stays done. Stop interrupts the turn, not a move under way: a start goes on, and its note is
written when it ends. A restart that cuts off a tool's make-and-start loses only the chat's note, since `createAndStart`
writes it after the move; the card is where Start's own recovery leaves it. A deleted chat's late call is answered as
above, and its late notes are dropped as `ideaMade` drops them today.

**A message that comes again.** A chat turn that hit the plan's limit is sent again with the same message when the
limit lifts, and a message Esc put back can be sent again, after the tools already acted on it. Before adding, a tool's
add compares each idea's title and text, trimmed, with every card this chat made that isn't in the bin, whatever lane
it's in, since a make-and-start's card has left Ideas by then. A match refuses the whole call before anything is added
or started: "Not done: that idea was already added." A retried "start the first phase" then finds it already past
Ideas, and is refused as `start_idea` refuses it. A reworded repeat isn't caught; the role file tells the chat what the
refusal means, and you delete a duplicate as any other.

### Docs updated in the same change

- `docs/CONCEPT.md`: Project chat says the chat makes, starts and changes ideas when you ask, may ask "Make this an
  idea?", and changes nothing in the repo, and that a card's copy of the chat catches up when the chat changes the idea
  and whenever the idea starts; Worktrees' line on a chat changing nothing says "nothing in the repo".
- `docs/ARCHITECTURE.md`: the Project chats part and the `project-chat` row of the Roles table name the tools.
- `docs/changelog/2026-12-14-project-chat-idea-tools.md`, citing `2026-11-28-project-chat` for the two decisions it
  reverses.

## Open questions

- **Q:** A rule written for `idea-draft` (say, "write ideas in Danish") doesn't reach the chat's own ideas. Should the
  chat's turns carry `idea-draft`'s rules too? **Default:** no; a rule meant for both goes under Every role or
  `project-chat`.
- **Q:** Should `list_cards` include Done cards? **Default:** no: an idea can't wait for a card on main, and starting or
  changing needs Ideas.

## Alternatives considered

- **Fill the Make it an idea form instead of adding.** The tool would draft and you'd still press Add. You chose
  straight into Ideas in Refine; the form stays for when you want that step.
- **One `make_ideas` tool with a chain flag.** Fewer tools, but the two kinds read like the two buttons and give
  different notes; two names are harder to mix up.
- **The chat calling the hive's REST API with `curl`.** No card checks it couldn't bypass, no chat id, and it would put
  the hive's port in a session with full access. Rejected.
- **The hive asks you before a start or a change goes through.** Rejected in review: you chose the chat acting in the
  same turn, with a change's note keeping what it replaced.
- **Leave Start to you, and drop `start_idea` and `start`.** Rejected in review: starting from the chat stays, as the
  brief has it.
- **Never catch the copy up,** so it's always the chat as it was at the add. Rejected in review: the product owner
  should read the whole talk.
- **Tell the chat to read `list_cards` before acting on a message that comes again.** Rejected in review: the hive
  refuses a repeated add itself.
- **Don't send a message again once its turn's tools acted,** with a line saying what was already done. Rejected in
  review for the same reason.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds the tools end to end (`sessions/hiveTools.ts`,
  `sessions/types.ts`, `sessions/sdkRunner.ts`, `hive.ts`, `chats/index.ts`, `server.ts`), `roles/project-chat.md` and
  the first-line link in `frontend/src/components/ChatLog.tsx`, with their tests; the origin and catch-up changes in
  `hive.ts` depend on each other. In parallel, one subagent writes
  the CONCEPT and ARCHITECTURE edits and the changelog entry from this spec.
- **Opus 5.5 lead, Sonnet 5.5 for the docs.** The lead interprets the `(diverges)` and `(new)` decisions and writes the
  role's wording; the docs transcribe settled behaviour.
