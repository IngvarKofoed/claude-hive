# Chat and Ideas on Home's project headings

Home's In progress column has a heading for every project the Projects filter shows, with Chat (● while a chat asks)
and Ideas with the project's number of ideas, so a project's chats and ideas are reachable without the Board. Ideas
opens a new page per project, `/projects/<id>/ideas`, where Start, Edit and Delete work in place and Add an idea opens
New idea. Follows `2026-11-30-home-is-the-main-page`.

## Detail
- The headings come from the board data the column already loads (`useCardsInProgress`), which now also follows
  `projectChat.updated` and `projectChat.deleted`. A project with nothing in progress keeps its heading and says
  "Nothing in progress."; "No cards in progress." is left for a hive with no projects.
- The Ideas page reads its own route, `GET /api/projects/:id/ideas`, and refetches on the card, chat and project events
  that can change it. Rejected: idea text and the chat on `CardSummary`, which would have sent every card's idea text,
  Done cards' too, with every board load and `card.updated`.
- Home's heading is `HomeProjectHeading`, made of links so Cmd-click opens a new tab; the Board's `ProjectHeading` is
  unchanged, and only its `ASKING_LABEL` is now exported and shared.
- New idea keeps a preset project the Projects filter hides, in the list and chosen, so a hidden project's Ideas page
  adds to its own project. The Board's Ideas field behaves the same now in that edge case. A project you chose by hand
  that the filter hides since is still dropped, and a plain open of New idea leaves hidden projects out.
- The header's New idea doesn't choose the project by itself on its Ideas page (the spec's open question, kept at its
  default): the page's own Add an idea field does.
- After Start and after Delete the page drops the idea at once and refetches, rather than waiting for the next load.
- Verified in the built page on a scratch database with three throwaway repos: headings in board order, "Nothing in
  progress." and "Ideas 2", Chat ● appearing without a reload from a real project chat's question while Home's count
  stayed 1, Chat ● opening the asking chat and the ● leaving after the answer; on the Ideas page the text with its line
  breaks, "From the chat …", Edit + Enter, Delete, Start with its line and Home showing the card in Refine, Add an idea
  for a shown and for a hidden project, an unknown project's "No such project.", and both pages in Dark.
- Not driven in the browser: a failed Start, a stored `moveError`, a failed Save or Delete, and Escape on the item's
  Edit and Delete; `IdeaItem.test.tsx` and `Ideas.test.tsx` cover them.
