# Project sorting order

Projects are listed in the order they were added: `HiveDb.listProjects()` sorts by `created_at`, and that "board
order" is what Home, the Board, the Projects selector, New idea, the Projects page and Settings all show. Nothing lets
you change it. This change lets you set the order on Home by dragging a project's heading in the In progress column,
with the mouse or the keyboard. The order is stored in the hive as a `position` on each project row, so
`listProjects()` and every list built on it follow. A move is sent as the shown projects in their new order. The
server fits them into the places those projects held, so a project the Projects filter hides keeps its place. One
`projects.reordered` event brings every open page along.

## Outcome

**What you get:**

- On Home, hovering a project's heading in In progress shows a grip left of its dot. Drag it, or Tab to it and use
  Space and the arrow keys, to move the project up or down. While you move it, every project folds to its heading.
- Home's headings, the Board's rows (By lane) and panels (By project), the header's Projects selector, New idea's
  project list, the Projects page and Settings' per-project switches all list projects in that order. It's the same
  in every browser and after a restart.
- Other open pages follow a move without a reload. A project you add goes to the end. A project the filter hides
  keeps its place.
- A save that fails puts the projects back in the order the hive holds and says so in the In progress column.

**How to verify:**

- With projects A, B and C, drag C's grip above A on Home and let go. The column reads C, A, B, and so do the Board
  in both layouts, the Projects selector, New idea's list, the Projects page and Settings. Restart the hive and
  reload: still C, A, B.
- Open Home in two tabs and move a project in one. The other tab's column and Projects selector follow within a
  second, without a reload.
- With A, B, C, hide B with the filter and drag C above A: Home shows C, A. Show B again: the order is C, B, A, so B
  is still second. Add a project D: it shows last everywhere.
- Tab to a grip, press Space, ↓, Space: the project moved one place down and stays there after a reload. Press Esc
  instead of the second Space: it goes back, and nothing is saved.
- Stop the backend and drag a project. It goes back where it was, and the column says "Couldn't save the order: …".

## Key decisions

- **A `position` column on the project row** (extends). `projects.position INTEGER` joins `ADDED_COLUMNS`, and
  `listProjects()` orders by `position, created_at, rowid`. "Board order" keeps its name and now means the order you
  set, so every caller of `listProjects()` follows: `board()`, `projects()` and the lists built on them. It is
  stored on the project, like its color and `notify`, not in the Setting table or the browser.
- **The page sends the shown order, the server fills the slots** (new). `PUT /api/projects/order { projectIds }`
  names the projects Home shows, in their new order. The server puts them into the places those projects hold in
  the stored order, so hidden projects keep their own places. Ids it doesn't know are skipped, and projects not
  named stay where they are. One pure function, `fillSlots(order, shown)` in `packages/shared/src/projectOrder.ts`,
  does this for both the server and Home's own update.
- **One event carries the whole order** (new). `projects.reordered { projectIds }` lists every project's id in the
  new order. It isn't a `project.updated` per moved project, which would mean several events and a `position` field
  every list has to sort by.
- **One list helper for the five project lists** (extends). `applyProjectEvent(list, event)` in
  `components/projectList.ts` handles `project.updated`, `project.deleted` and the new `projects.reordered`. It
  replaces the private `upsert` and filter in `cardsInProgress.ts`, `projectFilterContext.tsx`, `pages/Board.tsx`,
  `pages/Projects.tsx` and `pages/Settings.tsx`, so none of them can miss the reorder.
- **Pointer events and keys, with no library** (new). The Board's idea-to-Refine drag uses the browser's own drag and
  drop, which gives no live reflow of the other headings, no control of the dragged image, and no keyboard. This
  drag is built on pointer events with a lifted copy of the heading, and a grip `<button>` for the keyboard. No drag
  and drop package is added for one short list.
- **Drag positions as custom properties** (extends). DESIGN-PRINCIPLES allows a length that CSS can't know to be set
  as a custom property with `style.setProperty`. The lifted copy's place (`--lifted-top`, `--lifted-left`) and each
  project's slide offset (`--slide-from`) are set the same way, never through a `style` prop.
  DESIGN-PRINCIPLES gets the line.
- **Shown at once, one save at a time, put back on failure** (new). Home shows the new order as you drop. A drop made
  while a save runs waits, and only the latest waiting drop is sent. A failed save shows the order the hive last
  confirmed (from a load, an event or a save's answer), not a snapshot from before the drop, and an error line in
  the column.

## Goals

- Put the projects that matter most at the top, set by hand, and keep that order everywhere projects are listed.
- Keep the order in the hive: the same in every browser and tab, and after a restart, and live on every open page.

## Non-goals

- Reordering anywhere but Home's In progress column. The Board, the Projects page and the other lists only show the
  order.
- Reordering on a narrow window, where the column is hidden.
- The order of Home's waiting entries, which stay oldest first across all projects.
- Automatic sorts (by name, by recent activity), and ordering cards or lanes.

## Design

### Storage

- **The column.** `position INTEGER` on `projects`, added through `ADDED_COLUMNS`. A backfill in the constructor,
  next to `backfillProjectColors()`, gives every row without a position one in `created_at, rowid` order, after the
  highest position already stored. It's idempotent, so every startup runs it, and the first one keeps today's order.
- **A new project** gets `COALESCE(MAX(position), -1) + 1` in `insertProject`'s own `INSERT`, so it goes last even
  when two are added at once.
- **A reorder** rewrites every row's position as 0…n−1 in one transaction (`HiveDb.setProjectOrder(ids)`). With a
  handful of projects, rewriting all rows is simpler than fractional positions.
- `backfillProjectColors()` keeps its own `created_at` order: which color an old row gets doesn't depend on where you
  moved it.

### The route

`PUT /api/projects/order { projectIds: string[] }`, handled by `Hive.reorderProjects(shown)`:

1. 400 unless `projectIds` is an array of distinct strings.
2. `fillSlots(stored, shown)`: drop the ids that aren't projects, then walk the stored order and fill each place that
   holds a named project with the next named id. Every other project stays at its index.
3. When the order changed, store it and emit `projects.reordered { projectIds }` with the whole new order.
4. Answer `ProjectsResponse`, every project in the new order, as `GET /api/projects` does.

The route is registered before the `r.use("/projects/:id", …)` guard in `routes/api.ts`, which would otherwise read
`order` as a project id. A project being removed still counts as present until its row goes. Its `project.deleted`
then takes it out of every list.

### The page's lists

- **`applyProjectEvent(list, event)`** returns the list unchanged for any other event. `project.updated` replaces the
  project in place or appends a new one, so a new project goes last, as the server put it. `project.deleted` filters
  it out. `projects.reordered` sorts by the ids' order, and a project missing from the ids keeps its relative place
  at the end.
- **Who uses it:** Home's `useCardsInProgress`, `ProjectFilterProvider` (the header's selector), the Board, the
  Projects page and Settings. Each still reloads on `useStreamOpen`, which reads the stored order.
- **New idea** reads `api.board()` when the form opens, as it does today, so its list has the order as of that
  moment. It doesn't follow a move made while the form is open.
- **`forYou.tsx`** doesn't reload on `projects.reordered`: Home's entries don't depend on the order.

### Home: the grip

- `HomeProjectHeading` gains a grip `<button>` showing six dots, with `aria-label` "Move <name>" and the title "Drag to
  change the order of projects". It sits left of the project's dot, in the column's left gutter: the column's padding
  grows into the page's gutter and its margin takes the same back, so the names stay in line with the tiles and the
  column's title. Nothing else on the heading moves.
- It shows while the pointer is over the heading, while it has the keyboard's focus, and while its project is
  lifted. Otherwise it's transparent but still in the tab order.
- There's no grip while the column shows fewer than two projects.

### Home: moving a project

The column keeps a **preview order** of the shown projects while a move is under way, renders from it, and drops it
when the move ends.

- **Pointer.** A press on the grip starts a drag once the pointer has moved 4px, so a click alone does nothing. The
  column folds (`data-folded`): every project shows only its heading, and tiles and "Nothing in progress." hide, so a
  short drag reaches any place. A lifted copy of the heading follows the pointer. The project's own place becomes an
  empty slot the size of its heading, with a dashed outline. The project goes before the first other heading whose
  middle is below the lifted copy's middle, and the others slide out of the way. Near the column's top or bottom
  edge, the column scrolls. On release, the lifted copy settles into its slot, the column unfolds and the order is
  saved. Esc or `pointercancel` puts the project back and saves nothing.
- **Keyboard.** On a focused grip, Space or Enter picks the project up: the column folds, and the project is outlined
  and raised in place. ↑ and ↓ move it one place, by moving the neighbour around it, so the focused grip never
  leaves the page. Space or Enter drops it and saves. Esc puts it back. Focus leaving the picked-up project's grip
  drops it and saves, whether it goes to a Chat or Ideas link in the column or out of the column: only the grip's
  keys can carry the move on. A grip that blurs only because the projects were rearranged gets its focus back first,
  and doesn't drop.
- **Spoken.** Each grip's `aria-describedby` points at a visually hidden line: "Press Space to pick the project up,
  the up and down arrows to move it, Space to drop it, and Escape to put it back." An `aria-live` region says
  "Picked up flux, position 2 of 4.", "flux, position 3 of 4.", "Dropped flux at position 3 of 4." or "flux is back
  at position 2 of 4."
- **Esc.** While a project is dragged or picked up, the column carries `data-takes-escape`, as menus and dialogs do.
- **Motion.** The slides and the settle use a new `--reorder-slide` token (160ms). They are FLIP: each moved section's
  old offset is set as `--slide-from`, and a `data-sliding` transition takes it to 0. Under Reduce motion the column
  carries `data-still`: projects jump to their places, and the lifted copy still follows the pointer.
- **Live events during a move.** A renamed or recoloured project changes in place. A project added or shown goes to
  the end of the preview, and one removed or hidden leaves it. If the moved project itself leaves, the move ends as
  if Esc was pressed. A `projects.reordered` from another tab updates the confirmed order (see Saving) but not the preview. The drop
  sends the preview, and the server fills it into the latest order.

### Home: saving

The hook keeps two orders. The **confirmed order** is the last one the hive is known to hold: from the last load, the
last `projects.reordered`, or the last save's answer. The **shown order** is the one the column draws. While no save
runs or waits, the two are the same.

- **A drop** that changed the preview shows `fillSlots(shownIds, preview)` at once. A drop that changed nothing sends
  nothing.
- **One save at a time.** With no save running, the drop calls `api.reorderProjects(preview)`. A drop made while a
  save runs is shown at once and waits. When the running save settles, whether it worked or not, the latest waiting
  drop is sent, and any earlier waiting drop is discarded. Each save names every shown project, so the latest one
  replaces the ones before it, and an earlier failure that a later save covers needs no word.
- **Events while a save runs or waits.** `projects.reordered`, the tab's own included, updates the confirmed order but
  not the shown one, so a first drop's own event can't pull the column back while a second drop is shown.
  `project.updated` and `project.deleted` change both. A save's answer updates the confirmed order only when no
  `projects.reordered` has arrived since it was sent, since that event is as new or newer.
- **When the last save settles,** the column shows the confirmed order. After a success, that's your order, or a newer
  one from another tab. After a failure, it's the order the hive holds, which keeps another tab's move that arrived
  meanwhile. A failure also shows a `role="alert"` line under the column's title, in the stopped colors: "Couldn't
  save the order: <the server's message>. The projects are back where they were." The next save that works clears it.
- The header's selector in the same tab follows when the event arrives, as in every other tab.

### Docs

- **CONCEPT.md:** Project gets "Projects are listed in an order you set on Home, by dragging a project's heading in
  In progress. It's kept in the hive, and a new project goes last." The Page's Home paragraph names the grip.
- **ARCHITECTURE.md:** the Project row's `position`, the route in the API table, `projects.reordered` beside the
  other SSE events, and `shared/projectOrder.ts` in Project Structure.
- **DESIGN-PRINCIPLES.md:** the measured-length exception also covers a dragged element's place and a slide's offset.

## Open questions

- **Q:** Should focus leaving the picked-up project's grip drop it (and save) or put it back?
  **Default:** drop it, as the mockup does. Tabbing away reads as "done".
- **Q:** Should New idea's project list follow a move made while the form is open? **Default:** no. It reads the order
  as it opens, as it reads the projects, and a form open during a move in another tab is rare.
- **Q:** Should the Projects page say where the order is set? **Default:** no. The brief keeps it a plain list, and
  CONCEPT.md says it.

## Alternatives considered

- **`position` on `ProjectSummary`, with a `project.updated` per moved project.** Every list would have to sort, and
  one move would arrive as several events, with in-between orders. Rejected for one event with the whole order.
- **The page sends every project's id, with a 409 when it's stale.** A project added in another tab would make the next
  drop fail, and the hidden-keeps-its-place rule would live in the page. Rejected for server-side slot filling.
- **A drag and drop library** (such as dnd-kit). It's a new dependency for one list of a few headings, and the
  keyboard model and the slide are small. Rejected.
- **The browser's own drag and drop**, as the Board's idea drag uses. It has no keyboard, can't fold the column or
  slide the headings live, and its drag image can't be styled. Rejected.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead first settles the contract in `packages/shared`: `fillSlots`, the
  `projects.reordered` event and the route's body. Then two subagents run in parallel. One builds the backend:
  `db/index.ts`'s column, backfill and `setProjectOrder`, `Hive.reorderProjects`, the route, and its tests. The other
  builds `components/projectList.ts` and moves the five lists onto it, with tests. Meanwhile the lead builds the grip,
  the drag, the keyboard and the save in `HomeProjectHeading.tsx`, `InProgressColumn.tsx`, `cardsInProgress.ts` and a
  new reorder hook. It ends with the docs and an integration pass in the browser.
- **Opus 5.5 lead, Sonnet 5.5 for both chunks.** The drag is the (new) interaction and carries the design risk. The
  backend and the list sweep are settled by the contract and need care but no design calls.

## Amendments

- 2026-12-02: A project picked up with the keys is dropped when focus leaves its grip, not only when it leaves the
  column. Focus on a Chat or Ideas link in the column can't carry the move on, so waiting for it to leave the column
  could leave the move stuck.
