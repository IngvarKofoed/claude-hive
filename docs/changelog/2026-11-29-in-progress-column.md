# In progress column beside For you

For you now has an **In progress** column on its left: a mini tile for every card from Refine through Ship in the
projects shown, grouped by project and in lane order, live from the board's events. A tile is one link that opens the
card as from For you. Below 60rem the column is hidden and For you is its single list again.
Spec: `docs/specs/2026-11-29-cards-in-progress-beside-for-you.md`.

## Detail
- **The column's data is `GET /api/board`**, loaded by `useCardsInProgress()` (`components/cardsInProgress.ts`) while
  For you is mounted, again when the stream reopens, and kept current from `card.updated`, `card.deleted`,
  `project.updated` and `project.deleted`. Those four cases are copied from `pages/Board.tsx`, with a local `upsert`,
  and Board is left alone. Rejected: a shared `useBoard()` hook, since Board also applies whole board responses from
  Add project and keeps chats and drag state. A load that a newer one overtook is dropped on success and on failure,
  with a counter as in `ProjectFilterProvider`.
- **The column keeps loading while a narrow window hides it** (`display: none` only), so widening the window shows a
  current column at once. For you now reads the board twice on mount: once for the Projects filter, once for the
  column.
- **The lane sort moved into `byLane()`** in `components/cardBadge.ts`. By project's `ProjectPanel` uses it too, so the
  two can't drift apart. It returns a new array, since its callers pass React state.
- **`.tile .badge` in `MiniTile.module.css` is two classes on purpose,** so it beats `Badge.module.css`'s `.badge`
  whichever stylesheet loads first. `.projectName .dot` does the same against `ProjectDot.module.css`. The tile sets
  `color: inherit; text-decoration: none` on itself and on hover, so global.css's `a:hover` doesn't recolor it. The
  global `:focus-visible` ring shows on the link as it is, so it has no focus rule of its own.
- **The two 60rem media queries must agree:** `InProgressColumn.module.css` hides the column, and `ForYou.module.css`
  drops the grid to the list's one track. Without the second, the list falls into the column's 272px track.
- **The new tokens `--progress-col-width` and `--mini-tile-title-lines` aren't listed in `docs/mockups/README.md`,**
  like the other recent tokens.
- **A tile opened in a new tab doesn't go back to For you** after a lane action: the new tab has no location state, as
  with the entry's links (`2026-11-28-back-to-for-you`, `2026-11-29-open-card-from-title-and-tile`).
- **`Card.test.tsx` now stubs `api.board`** in its `open()` helper. Three of its tests render the real For you page,
  whose column would otherwise call `fetch`.
- **Verified in the browser** on a scratch database, with the real Hive, API and built page on the fake session runner
  from `packages/backend/src/testing.ts`, so no Claude session ran. It ran on the card's ports (5210, plus a small admin
  endpoint on 5212 that changed a card in the database and emitted `card.updated` as the hive does). Three throwaway
  repos, with cards placed straight in their lanes. All four How-to-verify bullets were driven:
  - lane order, colored headings, and no Ideas or Done tiles at 1280px;
  - clicking a needs-you tile on its lane name opened the card on Refine, and Good · skip to Spec came back to For you;
  - an idea started through the API, and a lane change, needs-you, a landing and "Queued · 1st", each without a
    reload;
  - the Projects filter down to one project, then to a project with none in progress;
  - 1000px and 900px.
  Also checked: the focus ring on Tab, the hover title color and shadow, Enter opening a tile, and the column
  scrolling on its own in a 500px-high window. Screenshots at 1280px matched the mockup's column, tiles and spacing.
  Not covered in the browser: a real Cmd-click or middle click into a new tab (jsdom checks that the click isn't
  prevented), a failed board load ("Couldn't load the cards in progress.", unit-tested only), and a real Land on main
  queue, which was faked through the admin endpoint.
