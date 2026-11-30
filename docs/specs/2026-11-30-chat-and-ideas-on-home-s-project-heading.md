# Chat and Ideas on Home's project headings

Home is the main page now, but a project's chats and its ideas are only reachable from the Board. This gives every
project the Projects filter shows a heading in Home's In progress column, even one with nothing in progress, with a
**Chat** link that works like the Board's Chat button (● while a chat asks) and an **Ideas** link to a new page for that
project's ideas. On the Ideas page, Start, Edit and Delete work in place, and the Board's "Add an idea" field adds new
ones. The column's headings come from the board data Home already loads; the Ideas page reads one new route,
`GET /api/projects/:id/ideas`, and keeps itself current from the events the hive already sends. The look is the
approved mockup, `docs/mockups/chat-and-ideas-on-home-s-project-heading-c3416a/index.html`.

## Outcome

**What you get:**

- Home's In progress column has a heading for every project the Projects filter shows, in board order. A project with
  no card in progress gets its heading and "Nothing in progress." under it.
- Each heading has **Chat**, which turns into **Chat ●** while one of the project's chats asks, and **Ideas** with the
  project's number of ideas ("Ideas 3"), or just "Ideas" with none.
- A new **Ideas page** per project, at `/projects/<id>/ideas`, lists its ideas with their title, text and the chat
  each came from. Start, Edit and Delete work on the page, and "Add an idea" opens New idea for that project.
- Headings, counts, ● and the Ideas page follow changes live, without a reload.

**How to verify:**

- With two projects, one with cards in progress and one with none but two ideas, open Home in a window at least
  960 px wide. Both projects have a heading in board order; the second says "Nothing in progress." and its link reads
  "Ideas 2". A project with no ideas reads "Ideas".
- Have one of a project's chats ask a question. Without a reload, its heading's Chat shows ●, while Home's entries and
  the header's count stay the same. Click Chat: the chat page opens on the chat that asks. Answer it: the ● goes, and
  Chat now opens a new chat in that project.
- Click Ideas. Each idea shows its title, its full text and "From the chat …" when it came from one. Edit one, change
  its text and press Enter: it saves. Delete another: "Delete this idea?", then Delete, and it's gone. Start a third:
  you stay on the page, the idea leaves the list, a line says it's in Refine with a link to the card, and Home's column
  shows it in Refine.
- On the Ideas page, type a title into "Add an idea" and press Enter: New idea opens with the project chosen and the
  title filled in. Add it: it appears on the Ideas page, and Home's count follows, without a reload.

## Key decisions

- **The headings come from the column's own board data** (extends). `useCardsInProgress()` in
  `components/cardsInProgress.ts` already loads `GET /api/board`, which carries every project, card and chat. It now
  keeps every shown project, not only those with cards, and gives each its idea count and chats, applying
  `projectChat.updated` and `projectChat.deleted` as `pages/Board.tsx` does. No backend change for Home.
- **Home's heading is a new component made of links, not `ProjectHeading`** (new). `ProjectHeading` carries the path
  and the trust warning, and Board's Chat is a `Button` that calls `navigate`. Home's Chat and Ideas are React Router
  `Link`s, so Cmd-click opens a new tab, as the mini tiles below them do. Chat's target is `ProjectHeading.tsx`'s
  `chatPath()`, and its asking label is the same "Chat, a question waits", now exported. The Board doesn't change.
- **The Ideas page reads a new route, `GET /api/projects/:id/ideas`** (new). `CardSummary` has neither an idea's text
  nor the chat it came from. Adding them there would send every card's idea text, Done cards' too, with every board
  load and every `card.updated`; one route for the one page that needs them is narrower. The page refetches it on the
  events that can change it, below.
- **Start, Edit and Delete are today's calls** (reuses). Start is `POST /api/cards/:id/move { lane: "refine" }`, the
  Board's Start; Edit is `PATCH /api/cards/:id`, the card page's Save; Delete is `DELETE /api/cards/:id` with
  `deleteQuestion()`'s "Delete this idea?". The server's guards and errors are unchanged.
- **New ideas go through New idea, which keeps its preset project** (extends). The page shows the Board's `AddIdea`
  field, which opens the header's New idea with the project chosen and the title filled. There's still one form and
  one Add. `NewIdea.tsx` today drops a preset project that the Projects filter hides, so on a hidden project's Ideas
  page the field would add to another project. Now the preset project stays in the list and chosen even while hidden.
  The Board's field gets the same behaviour in that edge case.
- **An idea on the page is its own component, not `CardTile`** (new). The page shows the whole text, the chat link and
  an inline editor, none of which a tile has, and needs none of a tile's drag, badge or compact form. It keeps a tile's
  stripe, frame and quiet Delete at the far right.
- **The heading's look is "Line between projects"** (new). From the mockup's two looks: the name at `--text-base`,
  semibold, in the text color, Chat and Ideas as small bordered links, and a hairline above every project but the first.
  It uses existing tokens only.

## Goals

- Reach a project's chats and ideas from Home, without switching to the Board.
- See at a glance on Home which project has a chat asking and how many ideas each holds.

## Non-goals

- Ideas on the Board's project headings.
- Changes to the chat page: it keeps listing one project's chats.
- Narrow windows: below 60rem the column, and so its headings, stay hidden.
- Chat questions as Home entries or in Home's count.
- A Chats link in the page's top header.
- Lane actions other than Start, or drag, on the Ideas page.

## Design

### Home's column

`components/InProgressColumn.tsx` renders a `section` for every group `useCardsInProgress()` returns, labelled with the
project's name, in board order. Each starts with the new heading; under it, the mini tiles as today, or "Nothing in
progress." in muted `--text-sm` when the project has none. The column's own heading and its count of tiles are
unchanged. "No cards in progress." remains only for a hive with no projects; the filter never hides every project.

`useCardsInProgress()` changes:

- It also holds the board's `chats`, applying `projectChat.updated` (upsert) and `projectChat.deleted` (drop) as
  `Board.tsx` does. `project.deleted` drops the project's chats with its cards.
- `groups` keeps every shown project. Each group is `{ project, cards, ideas, chats }`: `ideas` is the number of the
  project's cards in Ideas, `chats` the project's chats. `count` stays the number of tiles.

### The heading

`components/HomeProjectHeading.tsx` and its `.module.css`, copying the mockup's `.progress-project-head` and
`.head-link` rules from `docs/mockups/chat-and-ideas-on-home-s-project-heading-c3416a/app.css` ("New in this card"):

- **Name:** an `h3` with `ProjectDot` at `--project-dot-size` and the name, `--text-base`, semibold, `--color-text`,
  taking the row's free width and wrapping when it's long.
- **Chat:** a `Link` to `chatPath(project.id, chats)`, styled as a small bordered button on `--color-surface`. While a
  chat asks it reads "Chat ●" in the needs-you colors (`--color-needs-you-bg`, `--color-needs-you-text` and its
  border), with `aria-label` and `title` "Chat, a question waits"; the ● is `aria-hidden`.
- **Ideas:** a `Link` to `/projects/<id>/ideas` in the same style, reading "Ideas" and, when there are any, the count
  in a small pill (`--text-xs`, tabular figures), with `aria-label` "Ideas, 3".
- **Between projects:** in `InProgressColumn.module.css`, every project section but the first gets
  `padding-top: var(--space-6)` and a `--color-border-strong` hairline on top.

### The Ideas page

`pages/Ideas.tsx`, routed at `/projects/:projectId/ideas` in `main.tsx` beside the chat routes, under the usual
`Header`. Its look is the mockup's `.ideas-*` and `.idea*` rules: a column at `--for-you-width`, centred.

- **Head:** the project's dot and name, small and in its color, then an `h1` "Ideas" with the count in muted text,
  left out at 0.
- **Add an idea:** `AddIdea` for the project, unchanged.
- **The list:** the project's ideas in board order, oldest first, or "No ideas yet." when there are none. A project
  the filter hides, unticked while you're on its page or reached from a link, still has a working page, its field
  included.
- **New idea and a hidden project:** the project of the latest `openNewIdea` preset is added to New idea's list
  when the filter hides it, and stays chosen. A project you chose by hand in the form and the filter hides since is
  still dropped, as today. `NewIdea.test.tsx`'s "drops a preset project that is hidden" becomes a test that keeps it.
- **After Start:** a line above the list, "“*title*” is in Refine now. Open the card", the link going to
  `/cards/<id>`. The next Start replaces it, and it's gone when you leave the page.
- **Loading and errors:** nothing but the head's frame before the first load. A failed load shows its message in the
  stopped colors in place of the list, for example "No such project." for an unknown id or a removed project.

**One idea** (`components/IdeaItem.tsx`): an `li` with the project's stripe, the tile's strong border, `--radius-md`
and `--shadow-tile`.

- The **title** is a `Link` to the card's page, `--text-lg`, semibold, link-colored.
- The **text** is shown whole, keeping its line breaks (`white-space: pre-wrap`).
- **"From the chat *title*"** links to `/projects/<id>/chat/<chatId>`, while that chat exists.
- **Start** (primary), **Edit**, and **Delete** as a quiet text button at the far right. Start is greyed while its
  call runs. A failed Start shows its error on the idea, and so does a stored `moveError`.
- **Edit** swaps the idea for a form: a Title field and an Idea `TextBox` (`rows={4}`), then Save and Cancel. Save
  is greyed until a field changed and both are filled, using `ideaFilled()` and `ideaChanged()` from
  `IdeaPanel.tsx`, whose parameter widens to `{ ideaTitle, ideaText }`. Enter in the box presses Save, per the Keys
  rules. A failed Save keeps the form and shows its error.
- **Delete** swaps the buttons for "Delete this idea?" with Delete and Cancel, as a tile's question does, with
  "Deleting…" while it runs and its error under it.
- One idea at a time is open for Edit or Delete; opening another closes the first. Escape closes it with nothing done.

### The route

`GET /api/projects/:id/ideas` in `routes/api.ts`, answered by `Hive.projectIdeas(projectId)`. It answers
`ProjectIdeas { project: ProjectSummary; ideas: ProjectIdea[] }`, with
`ProjectIdea { card: CardSummary; text: string; fromChat: { id: string; title: string } | null }`, both in
`packages/shared`. `ideas` is the project's cards in Ideas in `listCards()` order (oldest first, the Board's), `text`
is the card's `ideaText`, and `fromChat` comes from the existing private `fromChat(card)`. An unknown project, or one
being removed, is a 404 "No such project.". The API client gets `projectIdeas(id)`.

### Staying current

The Ideas page refetches the route when it mounts, when the event stream reopens, and on:

- `card.updated` for a card of this project that is in Ideas or is on the list: a new idea, an edit made anywhere, a
  started idea leaving, a failed move's `moveError`;
- `card.deleted` for a listed card, which it also drops at once;
- `projectChat.deleted` for a chat a listed idea links to;
- `project.updated` and `project.deleted` for this project.

A load overtaken by a newer one is dropped, with a counter as in `useCardsInProgress()`. An open editor keeps what you
typed across refetches. Home's headings need nothing extra: the column already follows `card.updated`, and the chats
now follow their events.

### Docs

- **CONCEPT.md:** The Page's Home paragraph says the column has a heading for every project shown, with Chat and
  Ideas. A new Ideas bullet describes the page. Project chat says a chat's question puts a ● on the project's Chat on
  the Board and on Home's heading, and still never becomes a Home entry or counts in Home's count. The last paragraph
  adds the Ideas page's field as a way to start an idea.
- **ARCHITECTURE.md:** `pages/` lists Ideas, the API lists the new route, and the project-chat bullet of Questions
  and Permissions gets the same ● wording.
- **A changelog entry,** `docs/changelog/2026-11-30-home-project-headings.md`.

## Open questions

- **Q:** Should the header's New idea choose the project by itself while you're on its Ideas page, as the mockup's
  did? **Default:** no. The header stays the same on every page, and the page's "Add an idea" field already opens New
  idea with the project chosen.

## Alternatives considered

- **The heading on a band in the project's color,** the mockup's other look: a tint of the project's color behind the
  heading, with the tiles' stripe. You picked the line between projects.

- **Idea text and chat on `CardSummary`.** The Ideas page could then read the board like Home's column and follow
  `card.updated` with no refetch. Rejected: every board load and card event would carry every card's idea text, for
  one page.
- **Reuse `ProjectHeading` on Home.** It brings the path and the trust warning, which a 272 px column has no room for,
  and a Chat button that can't open a new tab.
- **Ideas on the Board's headings too.** The Board already has its Ideas cell; left out by the brief.
- **A hidden project's Ideas page without its field, or without its list,** saying the filter hides the project. You
  chose to have New idea keep the preset project, so the page works the same whatever the filter says.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead (Opus 5.5) adds `ProjectIdeas` and `ProjectIdea` to
  `packages/shared`, `Hive.projectIdeas` and its route with backend tests, then builds Home's side:
  `cardsInProgress.ts`, `InProgressColumn`, `HomeProjectHeading`. Once the shared types exist, one Sonnet 5.5
  subagent builds the Ideas page (`pages/Ideas.tsx`, `components/IdeaItem.tsx`, the route in `main.tsx`, the client
  call, the widened `ideaChanged`, New idea keeping its preset project) against the mockup and the Outcome bullets. The lead integrates, writes the docs and
  the changelog entry, and runs the checks.
