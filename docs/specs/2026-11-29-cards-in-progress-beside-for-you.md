# Cards in progress beside For you

For you lists only what waits for you, so seeing how the rest of the hive is getting on means leaving it for the
Board. This adds an **In progress** column on the left of For you: a mini tile for every card from Refine through
Ship, grouped by project and in lane order like the Board's By project panels, with the For you list unchanged to its
right. The page loads the board it already serves (`GET /api/board`) and keeps it live from the card events the Board
uses, so no route, event or server code changes. The look is the approved mockup,
`docs/mockups/mini-tile-progress-in-for-you-5672f2/index.html`.

## Outcome

**What you get:**

- For you has an **In progress** column on its left, headed with a count. Every card from Refine through Ship gets a
  mini tile, waiting or working, under a small heading per project in the project's color, each project's cards in
  lane order. The For you list sits to its right, with today's entries, up to 760 px wide as in the mockup.
- A mini tile shows the card's title (up to two lines), its project's stripe, its lane's name with the thin lane strip,
  its badge (▶ working or ● needs you) and, for a card waiting to land, "Queued · 2nd". A click anywhere on it opens the
  card as if opened from For you.
- The column follows the Projects filter and stays live. It says "No cards in progress." when there are none, and it's
  hidden when the window is narrower than 960 px.

**How to verify:**

- With cards in several lanes of two projects, open For you in a window at least 960 px wide. The column lists each
  project under its colored heading, cards in lane order from Refine to Ship, and none from Ideas or Done. A card that
  waits for you shows both as a ● needs you tile and as its For you entry.
- Click the mini tile of a card that waits for you, away from its title. The card page opens on its lane. Press one of
  its lane actions other than Stop, and you're back on For you.
- Leave For you open while a card changes lane, another starts needing you, one lands and one joins the Land on main
  queue. Each tile updates without a reload: the lane and strip change, the badge changes, the landed card leaves the
  column, and the queued one shows "Queued · 1st". An idea that's started gets a tile in Refine.
- Tick a single project in the Projects filter: only its cards remain in the column, and the count follows. Pick a
  project with no cards in progress: the column says "No cards in progress." Narrow the window below 960 px: the column
  is gone and For you is a single list, with today's entries.

## Key decisions

- **The column's data is `GET /api/board`, loaded by the For you page** (reuses). A new hook,
  `useCardsInProgress()` in `components/cardsInProgress.ts`, loads it when For you mounts, again when the event stream
  reopens, and keeps it current from `card.updated`, `card.deleted`, `project.updated` and `project.deleted`, the way
  `pages/Board.tsx` does. No new route, no new event, no change to `ForYouProvider`. The board response carries every
  card, Done ones included, which is what the Board already loads. Like Board's, the hook lives in the page, not in a
  provider in `main.tsx`, so the board is loaded only while For you is open.
- **A mini tile is a new component, `MiniTile`, and the whole tile is one link** (new). It's a React Router `Link` to
  `/cards/<id>` with `state={FROM_FOR_YOU}`. `CardTile` isn't reused: it carries Delete, Start, the delete question,
  drag and the move error, none of which the brief wants here. With no controls inside, the tile can be a real link,
  unlike the Board's tiles (`docs/specs/2026-11-29-open-a-card-from-its-title-in-for-you-an.md`). It's then one Tab
  stop, opens with Enter, and opens in a new tab with Cmd-click or a middle click.
- **Opening is the For you entry's** (reuses). `FROM_FOR_YOU` is the location state the entry's title and Open link
  already pass, so the card page's rule from `docs/specs/2026-11-28-back-to-for-you-after-a-lane-action.md` (back to
  For you after any lane action but Stop) applies unchanged. As with the entry's links, a card opened in a new tab
  doesn't go back.
- **Grouping and order are By project's** (extends). Projects come in the board's order, and a project with no card in
  progress gets no heading. Within a project, cards are stably sorted by lane, so cards in one lane keep the board's
  order (oldest first). That sort moves out of `ProjectPanel.tsx` into a `byLane(cards)` helper beside `inProgress()`
  in `components/cardBadge.ts`, and both use it. A card moves in the column only when it changes lane, never when it
  starts or stops needing you.
- **The badge and queue words are the Board's** (reuses). `cardBadge(card).label` and `queueLabel(card)` from
  `components/cardBadge.ts`, in the shared `Badge`, and `LaneSteps compact` for the strip.
- **Two columns on wide windows, one below 60rem** (extends). `ForYou.module.css`'s `.main` becomes a grid of the
  column and today's list, centred together. The column is hidden below `@media (max-width: 60rem)`, the narrow-window
  width `Card.module.css` and `ProjectChat.module.css` already use. The data still loads when it's hidden, so widening
  the window shows a current column at once.
- **Two new tokens** (new). `--progress-col-width: 272px` and `--mini-tile-title-lines: 2` in `styles/tokens.css`, as
  the mockup has them.

## Goals

- See every card in progress from For you, without leaving it for the Board.
- Get from any card in progress to its page in one click, with For you still the place you come back to.

## Non-goals

- Ideas and Done cards in the column.
- Lane actions, Delete or Start on a mini tile. Actions stay on the For you entries and the card page.
- Jumping from a mini tile to its For you entry, or highlighting the entry.
- Changing the For you entries, their order, or the header's count.
- Dragging cards from For you.
- A switch to show or hide the column, or a remembered width.

## Design

### The page

`pages/ForYou.tsx` renders `<InProgressColumn />` and then a `div` holding exactly what `main` holds today: the title,
the subtitle, the error, the empty line and the entries. Nothing in that list changes but its width, below.

`ForYou.module.css`, from the mockup's "New: In progress column" section in
`docs/mockups/mini-tile-progress-in-for-you-5672f2/app.css`:

- `.main` is a grid, `grid-template-columns: var(--progress-col-width) minmax(0, var(--for-you-width))`, with
  `justify-content: center`, `align-items: start`, a `--space-8` gap and today's `--space-8` padding. It drops its
  `max-width` and auto margins, since the grid centres itself. The list keeps its `--space-5` gap.
- **The list is up to `--for-you-width` (760 px) wide,** 48 px wider than today's 712 px, which was 760 px less the
  padding. The padding now sits outside the track. This is the mockup's width, kept on purpose.
- Below `60rem`, the grid is the list's single column, still up to 760 px, and the column is `display: none`. Between
  960 px and about 1130 px the list gives up width first, down to about 590 px at 960 px.

### The column

`components/InProgressColumn.tsx` and its `.module.css`. It's an `<aside>` labelled by its heading:

- **Heading:** "In progress" (an `h2`, `--text-lg`, semibold), then the count of tiles shown in muted text. The count
  is left out at 0. The heading's minimum height matches the For you title's line, so the two line up.
- **Projects:** a `section` per project, labelled with the project's name. Its heading (`h3`, `--text-sm`, semibold, in
  `var(--project-color)` through `data-project-color`) is the shared `ProjectDot` and the name. Under it, a list of
  mini tiles with a `--space-2` gap.
- **Empty:** once loaded with no tile to show, the single line "No cards in progress." in muted text. Before the first
  load, only the heading shows.
- **A failed load** shows one muted line, "Couldn't load the cards in progress.", in place of the projects. The next
  successful load, for example when the stream reopens, replaces it. The For you list is unaffected either way.
- **Scrolling:** the column is `position: sticky` at `top: var(--space-6)`, so it stays in view while the page
  scrolls the list. With `max-height: calc(100vh - 2 * var(--space-6))` and `overflow-y: auto`, it scrolls on its own
  when it's longer than the window. A `--space-1` inset keeps the tiles' focus ring and hover shadow inside the scroll
  box, as in the mockup. The header doesn't stick, so nothing covers the column.

### The data

`useCardsInProgress()` returns `{ groups, count, loaded, error }`, where `groups` is `{ project, cards }[]`:

- It holds the board's `projects` and `cards` and applies events as `Board.tsx` does. `card.updated` upserts the card,
  so a card started from Ideas arrives, and one that lands moves to Done and leaves the column. `card.deleted` drops
  it. `project.updated` upserts the project, which carries a recolor or a new name to the heading and the stripes.
  `project.deleted` drops the project and its cards. Chats in the response are ignored.
- **Queue places stay current** because the backend sends `card.updated` for every queued card of a project whenever
  that project's queue changes (`hive.ts`, where the queued cards are re-emitted). Nothing extra is needed for "Queued ·
  1st" to follow.
- A load that a newer load overtakes is ignored, with a counter as in `ProjectFilterProvider`.
- `groups` keeps only shown projects (`useProjectFilter().isShown`) and cards that are `inProgress()`, sorted with
  `byLane()`, and drops projects left with no cards. `count` is the number of tiles in `groups`.

### The mini tile

`components/MiniTile.tsx` and its `.module.css`, copying the mockup's `.mini` rules:

- The `Link` is the tile: `data-project-color` for the `--project-stripe-width` stripe down its left edge, the surface
  and strong border of a Board tile, `--radius-md`, `--shadow-tile`, and `--shadow-tile-hover` with a pointer on hover.
  It has a visible focus ring.
- **Title:** link-colored, `--text-md`, medium weight, clamped to `--mini-tile-title-lines` lines, with the full title
  in its `title` attribute. It turns `--color-link-hover` while the tile is hovered.
- **Meta row:** the lane's name (`--text-xs`, semibold, secondary color), `LaneSteps current={card.lane} compact`, then
  the badge at `--text-xs`.
- **Queued:** `queueLabel(card)` on a line of its own below the meta row, muted, `--text-xs`, only when it's set.
- **Accessible name:** the link's `aria-label` reads "*title*, *lane*, *working | needs you*" and, when queued,
  ", queued *2nd*", so a screen reader hears the tile as one sentence. The strip is already `aria-hidden`.
- **No move error line,** unlike a Board tile. `moveError` is set only when a move into Refine fails, which leaves the
  card in Ideas, and it's cleared when the move succeeds (`Hive.enterRefine`), so a card in progress never has one.

### Docs

The build updates the source-of-truth docs to match:

- `docs/CONCEPT.md`, The Page, For you: a column on the left shows every card in progress in the projects shown, by
  project and in lane order, as mini tiles that open the card as from For you. It's hidden on a narrow window.
- `docs/ARCHITECTURE.md`, Lane Actions: the location state is set by the For you entry's links and by the mini tiles of
  its In progress column.

## Open questions

- **Q:** Should the column's count say what it counts, such as "12 cards"? **Default:** no, just the number beside "In
  progress", as in the mockup.
- **Q:** When the Projects filter hides every project that has cards in progress, should the column say they're
  hidden? **Default:** no, "No cards in progress." as for an empty hive. Hidden means hidden, as settled for For you
  in `2026-11-28-project-filter`.

## Alternatives considered

- **Extract a shared `useBoard()` hook from `Board.tsx`.** Rejected for now: Board also applies whole board responses
  from Add project, and keeps chats and drag state. The new hook copies the four event cases instead, and Board is left
  alone.
- **Add `CardSummary`s to `GET /api/for-you`, or a new endpoint.** Rejected: it would change the server and the
  notifier's reader of `Hive.forYou()` to serve data the board endpoint already has.
- **`CardTile` with a `mini` prop.** Rejected: the props it'd have to switch off (Delete, Start, drag, the delete
  question, the move error) outnumber what it would share, and its `article` with a button inside can't be one link.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** One page's thread in the frontend: a hook, two components, the For you layout, two
  tokens, the `byLane` move and two doc lines. Each piece builds on the last, and the mockup settles the look, so no
  chunk would stand alone without the rest of the brief.

## Amendments

- 2026-11-29: The Outcome, a verify bullet and Design › The page now say the list is up to 760 px wide, 48 px wider than today's 712 px, where they said it stays "as it is today". The grid the spec gives and the approved mockup both put the padding outside the 760 px track, and that's what was built.
