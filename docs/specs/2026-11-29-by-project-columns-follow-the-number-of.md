# By project: columns follow the number of projects

By project lays its panels out on a fixed grid, `repeat(auto-fill, minmax(min(400px, 100%), 1fr))` in
`Board.module.css`, whatever the number of projects. With fewer projects than the window fits, the panels stay
narrow and the rest of the width is empty; with one more than fits, the extra panel sits alone on a second row. And a
panel always shows its cards in two columns, however wide it is. This works the number of panel columns out from the
number of projects and the width the board has: the panels share the full width when they all fit, and the rows are
balanced when they don't. Inside a panel, cards spread over as many columns as fit, never fewer than two. Panel
columns are counted in a small hook and reach the CSS as a `data-cols` attribute; card columns are pure CSS. By lane
and Compact don't change. The look is the approved mockup, `docs/mockups/by-project-number-of-columns-0455f1/index.html`
with Layout set to New.

## Outcome

**What you get:**

- **Panels that fill the width:** one project fills the board, two get half each, and so on up to as many as fit.
  No empty columns at the right.
- **Balanced rows when they don't all fit:** as few rows as the width allows, then as few columns as fill them. Where
  3 fit, 4 projects show as 2 + 2, 5 as 3 + 2 and 7 as 3 + 3 + 1, every panel the same width, edges lined up.
- **Cards that use a wide panel:** as many card columns as fit, never fewer than two and never narrower than today's
  tiles. Ideas and opened landed cards sit in the same columns as the cards in progress.

**How to verify:**

- On a scratch board, open By project in a 1470px-wide window (a 13" Air). With 1 project the panel spans the board
  and its cards sit in 7 columns; with 2 projects each panel takes half and shows 3 card columns; with 3, a row of 3
  with 2 card columns each.
- At the same width add a 4th and then a 5th project: the panels re-flow at once to 2 + 2, then 3 + 2, with the
  second row's panels exactly under the first row's. Remove one: back to 2 + 2 without a reload.
- Narrow the window to 600px: one panel per row, cards in 2 columns, no sideways scroll. Widen it back: the panels
  re-flow as you drag.
- Switch to By lane, with Compact off and on: both look exactly as they do today.

## Key decisions

- **Panel columns are counted in JavaScript** (new). The count depends on two things at once, the projects and the
  width, and no CSS rule can combine them, so a hook in a new `components/panelColumns.ts` measures the `.panels`
  element and works the count out. It watches with a `ResizeObserver`, guarded the way `ChatLog` guards its own for
  jsdom. It's the first layout the page computes rather than leaves to CSS.
- **The count reaches CSS as `data-cols`** (extends). The panels' `<div>` renders `data-cols={cols}`, and
  `Board.module.css` maps each value to `--panel-cols`, which `grid-template-columns: repeat(var(--panel-cols),
  minmax(0, 1fr))` reads. This follows the Frontend rule that a state changing the look is a `data-` attribute, never
  a style object in TSX. The mockup set `--panel-cols` from script; the build doesn't.
- **The hook keeps "how many fit", not the width** (new). Its state is the number of 400px panels that fit across,
  which changes only at a threshold, so dragging the window re-renders the Board only when the layout really changes.
  The column count is worked out in render from that and the number of panels shown (`shownProjects.length`, after
  the header's Projects filter), so a project added, removed, shown or hidden re-flows with no measuring.
- **The 400px stays a token** (reuses). The hook reads `--board-panel-min-width` and the grid's `column-gap` from
  `getComputedStyle` on the `.panels` element, so `tokens.css` is still the only place the value lives.
- **Card columns are pure CSS, `auto-fill`** (extends). `ProjectPanel.module.css`'s `.cards` goes from
  `repeat(2, minmax(0, 1fr))` to `repeat(auto-fill, minmax(min(var(--tile-min-width), calc((100% - var(--space-3)) /
  2)), 1fr))`. `auto-fill` keeps empty tracks, so the in-progress, Ideas and landed grids, all as wide as the panel,
  get the same columns, and a lone card stays tile-sized at the left instead of stretching.
- **A new `--tile-min-width` token** (new). In the Layout block of `tokens.css`, derived rather than typed: half of a
  `--board-panel-min-width` panel's inside, `calc((var(--board-panel-min-width) - 2 * var(--space-6) - 2 *
  var(--border-width) - var(--space-3)) / 2)`, 179px today. "Never narrower than today's tile" then holds by
  construction.
- **By lane and Compact are untouched** (reuses). Only the `.panels` rule, `ProjectPanel`'s `.cards` rule, the new
  hook and the new token change.

## Goals

- Use the whole width in By project, whatever the number of projects.
- Keep the panels a regular grid: one width, edges lined up from row to row.
- Balance the rows when the projects don't all fit across: as few rows as the width allows, then as few columns as
  fill them, so no panel sits alone on a short last row when the rows could be evened out.
- Let a wide panel show more of its cards side by side.

## Non-goals

- By lane's layout and the Compact switch.
- Hiding, filtering or reordering projects. Panels stay in the board's project order.
- A cap on how wide a panel may grow, or panels of different widths in different rows.
- What a panel shows (heading, cards in progress, Ideas, landed count) and how a tile looks.

## Design

### The rule

`panelColumns.ts` holds two pure functions and the hook.

- **`panelsFit(width, minWidth, gap)`:** how many panels of `minWidth` fit across `width` with `gap` between them,
  `floor((width + gap) / (minWidth + gap))`, kept between 1 and `MAX_PANEL_COLUMNS` (12). A width or token that
  can't be read (`NaN`, as in jsdom) gives 1.
- **`panelColumns(count, fit)`:** with `count <= fit`, `count` (at least 1, so an empty board has a valid value);
  otherwise `ceil(count / ceil(count / fit))`. The inner `ceil` is the fewest rows the width allows; dividing by it
  and rounding up is the fewest columns that fill those rows. Where 3 fit: 4 → 2, 5 → 3, 6 → 3, 7 → 3, 8 → 3.

The last row holds whatever is left, from the left, with empty spots after it. A board narrower than 400px still
gets a fit of 1: one panel per row, as wide as the board, under the minimum. That's today's behaviour
(`min(var(--board-panel-min-width), 100%)`) and the brief keeps it.

### The hook

`usePanelsFit()` returns a callback ref and the current fit. The ref is a callback because `.panels` only exists
while By project is shown: switching layouts mounts and unmounts it, and the hook starts and stops observing with it.

- **Measured before the first paint.** On attach it reads the element's width and the two CSS values and sets the
  fit in a layout effect, so the board never paints one frame in the wrong layout.
- **Then on every resize.** The `ResizeObserver` callback recomputes the fit and sets state only when it changed.
  It observes the `.panels` element, not the window, so the page's padding and a classic scrollbar are already taken
  off.

`Board` computes `cols = panelColumns(shownProjects.length, fit)` in render and puts it on the panels' `<div>` as
`data-cols`. It counts the panels the Projects filter leaves on the board, not every project: counting hidden ones
would leave empty columns at the right.

### The CSS

- **`Board.module.css`, `.panels`:** `grid-template-columns: repeat(var(--panel-cols), minmax(0, 1fr))`, with
  `--panel-cols: 1` on `.panels` and one rule per count from 2 to 12, `.panels[data-cols="2"] { --panel-cols: 2; }`
  and so on. `minmax(0, 1fr)` gives every panel the same width whatever its content, so no tile or long path can push
  a column wider or cause a sideways scroll. `gap` and `align-items: start` stay: panels keep their own height.
- **`ProjectPanel.module.css`, `.cards`:** the `auto-fill` template above. The `min(…, (100% − gap) / 2)` keeps two
  columns in a panel squeezed under 400px on a narrow window, where a 179px minimum would otherwise drop to one.
- **`tokens.css`:** `--tile-min-width` beside `--board-panel-min-width`.

Twelve columns cover any window under 5,440px (thirteen 400px panels, their gaps and the page's padding). A wider
window still shows twelve, each a little wider, and balances its rows as if twelve were all that fit.

### Docs

`CONCEPT.md`, The Page, the By project bullet: "as many side by side as the screen fits" becomes the panels sharing
the width, in balanced rows of equal panels, as many across as the projects and the screen allow. The changelog entry
cites `2026-11-27-board-by-project`, whose "Panels fill the width" decision this revisits.

## Open questions

- **Q:** Is a cap of 12 panel columns acceptable? **Default:** yes. It's only reached in a window 5,440px wide or
  more, and the cap keeps the CSS a short fixed list of rules.
- **Q:** Should a single card in a wide panel stretch to fill the row? **Default:** no, it stays tile-sized at the
  left, as in the approved mockup, so ideas and landed cards line up with the cards in progress.

## Alternatives considered

- **`auto-fit` in place of `auto-fill` in today's `.panels` rule.** Pure CSS: empty tracks collapse, so 1 project
  fills the board and 2 get half each, with no hook, no `data-cols` and no cap. But it fills each row before starting
  the next: where 3 fit, 4 projects show as 3 + 1, not 2 + 2 (and where 4 fit, 5 as 4 + 1 and 6 as 4 + 2). Rejected
  because balanced rows were chosen in Refine, and only the hook can give them.
- **Set `--panel-cols` as an inline custom property**, as the mockup does. One line and no cap, but it's a style
  object in TSX, which the Frontend rules forbid. Rejected for `data-cols` and a fixed list of rules.
- **Pure CSS: container queries plus a count attribute** (or `:has()` quantity queries). The column count depends on
  the fit and the count together, so the rules multiply with every pair. Rejected.
- **`attr(data-cols type(<integer>))`** read straight into `repeat()`. No cap and no list, but only recent Chromium
  supports it, and the hive may be open in Safari. Rejected.
- **Keep the width in state and compute everything in render.** Simpler, but it re-renders the whole Board on every
  pixel of a window drag. Rejected for keeping the fit.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** One code path: a new hook file and its tests, `Board.tsx`, two CSS modules, one token,
  the CONCEPT line and the changelog. The real work is checking the layout in a browser at several widths and
  counts, which doesn't split off from writing it.

## Amendments

- 2026-11-29: The panel column count uses the projects shown (`shownProjects.length`), not `projects.length`. The
  header's Projects filter reached main during the build, and counting hidden projects would leave empty columns.
