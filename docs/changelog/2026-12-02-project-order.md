# Projects follow an order you set by dragging on Home

Projects are no longer listed in the order they were added. A grip on each project's heading in Home's In progress
column moves the project, with the pointer or with Space and the arrow keys, and the order is kept in the hive as a
`position` on the project row. Home, the Board in both layouts, the Projects selector, New idea, the Projects page and
Settings all list projects in it, in every browser and after a restart.

## Detail
- **Hidden projects keep their place.** The page sends only the projects it shows, in their new order
  (`PUT /api/projects/order`); `fillSlots` in `shared/projectOrder.ts` fits them into the places those projects hold
  in the stored order and leaves every other project at its index. Unknown ids are skipped. Home runs the same function
  for the order it shows at once.
- **One event with the whole order:** `projects.reordered { projectIds }`. Rejected: a `position` on `ProjectSummary`
  with a `project.updated` per moved project, which makes every list sort and turns one move into several events with
  in-between orders.
- **Rejected: sending every project's id with a 409 when it's stale.** A project added in another tab would fail the
  next drop, and the hidden-keeps-its-place rule would live in the page.
- **Rejected: a drag and drop library** (dnd-kit and the like) for one short list, and **the browser's own drag and
  drop**, which the Board's idea drag uses: no keyboard, no live reflow of the other headings, no styled drag image.
  The move is pointer events plus a grip `<button>` for the keys.
- **One save at a time.** A drop made while a save runs waits, and only the latest waiting drop is sent. A failed save
  shows the order the hive last confirmed (a load, a `projects.reordered`, or a save's answer), so another tab's move
  that arrived meanwhile is kept, with "Couldn't save the order: …" in the column until a save works. With the backend
  stopped the words are the browser's own ("Failed to fetch").
- **A drag anchors the lifted copy to its folded place.** The column folds as the drag starts, so the copy glides from
  where the heading was pressed to its place in the folded column and then moves by as much as the pointer does. A
  short drag reaches any place, and folding never moves the project by itself.
- **Focus leaving the picked-up project's grip drops it**, whether it goes inside the column or out of it. A grip React
  moves while rearranging gets its focus back before the check runs.
- **New idea reads the order only as it opens**, as it reads the projects; it doesn't follow a move made while it's open.
- `projects.reordered` is in the notifier's `QUIET_EVENTS`: Home's waits don't depend on the order.
- `backfillProjectColors()` still goes by `created_at`: which color an old row gets doesn't depend on where you moved it.
- **Verification didn't cover** the column scrolling near its edges during a drag (the test hive's folded column never
  overflowed the window), touch input, or Safari and Firefox: the browser pass ran in Playwright's Chromium.
