# Refine, Mockup and Spec sessions make ideas

The product owner, designer and spec writer can now add ideas to their card's project with `make_idea` and
`make_phases`, in a card's variant of the tools, when you ask. Each idea may wait for this card, ends with a line naming
it, and leaves a linked "Made an idea" note in the card's chat. A split keeps the card as phase 1
(`docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md`).

## Detail
- Offered per turn by `ideasOffered(card, session)`: Refine, Mockup or Spec, the session's own lane, no `judging`, no
  `amendment`. The spec keeper, feedback reader and amender ride in the spec writer's session and never get them;
  applying a review does. The call checks again at run time, plus Park and the bin.
- Rejected a `madeBy` column on Card: the repeat guard is its only reader, so the guard reads the card's `chat` events'
  new optional `cardId` instead (`refuseCardRepeat`), across all starts and lanes, bin left out.
- Rejected reusing the project chat's tool shapes and refusing `start` and `images` at run time: the descriptions would
  speak of "this chat" and a scratch folder. `HIVE_TOOLS.make_idea.card` / `.make_phases.card` hold the card's own.
- The origin line ("Came up while shaping “<title>”: /hive:read <id>.") is appended by code and stripped again before
  comparing, so a card retitled by `write_brief` still catches a repeat.
- `createPhases` now delegates to `addPhases(projectId, chatId | null, …)`; with no chat it touches no chat or draft.
- Card chat lines with a `cardId` drop it when that card is gone or in the bin (`resolveWait`), as project chats do.
- Sessions already running keep the role file of their first turn, so they get the tools but not the new role
  paragraph; the tool descriptions carry the "only when asked" rule themselves.
- Not checked against a live session: only the fake runner drives the tools in tests.
- ARCHITECTURE.md's Project Structure moved, unchanged, to `docs/architecture/project-structure.md`: CLAUDE.md and its
  loaded docs were already past 150k chars on main, and this change's doc lines added more.
