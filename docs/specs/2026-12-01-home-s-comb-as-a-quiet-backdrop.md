# Home's comb as a quiet backdrop

The comb (`docs/specs/2026-11-30-empty-home-animation.md`) sits today in Home's list column, under the empty line, and
its newest cells are drawn in the text color, so it reads as content. This spec makes it Home's backdrop: fixed to the
window behind the header, the In progress column and the line, taking no layout space, in faint greys that get fainter
with age, and fading into the page at all four edges of the window. Home's header is see-through while it shows and
fills back in as it fades out. Clicks on bare background still wake cells. It still shows only while nothing waits, and
everything else about it (the rules, speed, cell size, switch, Reduce motion, stall reseed) stays as it is. Its CPU
stays at a few percent too, which at the window's size takes a cheaper way of drawing. The
look is the approved mockup, `docs/mockups/home-animation-0d38f8/index.html`, in its default settings: greys **Faint**,
header **Clear**. Its corner panel is the mockup's own and not part of the app.

## Outcome

**What you get:**

- With nothing waiting, the comb fills the whole window behind everything on Home, in faint greys, fading into the page
  at all four window edges. It stays put when the page scrolls, and Home's header has no fill and no bottom line over it.
- A click on bare background wakes a small cluster there; a click on a tile, link or heading does what it does today.
- When an entry arrives, it takes the top at once while the comb fades out and the header fills back in, so Home with
  entries looks as it does today. Every other page's header is unchanged.

**How to verify:**

- Open Home with nothing waiting, in Light and in Dark: the comb runs behind the header, the In progress column and the
  line, out to the window's edges, where it fades out. A newborn cell is lighter than today's oldest cell (fainter, in
  Dark), cells fade toward the empty comb as they age, and the line, headings, tiles, header links and usage meter read
  easily on top. Make the window short enough to scroll: the comb doesn't move.
- Click bare background beside or below the line, or between the In progress sections: a cluster grows in under the
  pointer. Click a mini tile, a project's Chat or Ideas, or a heading: it does what it does today, with no new cells.
  Select the line's text with a drag: no cells. The pointer stays the default arrow everywhere off links and buttons.
- Make a card need you: its entry is at the top at once, the comb fades out over about 0.3 s while the header fills
  back to solid with its bottom line. Answer it: the header clears and a new comb grows in. The Board's header looks
  exactly as before.
- The Animation switch, Reduce motion's still picture and the reseed after a stall behave as the earlier spec's checks
  say. With the comb running in a 2560 × 1440 window on a Retina display, Chrome's Task manager shows the tab at a few
  percent CPU, and near 0 while the tab is hidden.

## Key decisions

- **Fixed to the window, under Home's content** (extends). The comb's box is `position: fixed; inset: 0` inside Home's
  page root, painted under Home's content (`z-index: -1` in a stacking context on `.page`), with no layout space. It
  replaces the in-list slot, the hidden copy of the line that held a leaving comb in place, the list's stretch, and
  `--comb-min-height`. It stays a child of `pages/ForYou.tsx`, not of a layout above the routes, since only Home has it.
- **Clicks reach it from Home's `<main>`** (diverges). Today the comb's host listens for its own clicks. Now its box
  takes no pointer events, so everything above it works as before, and a native click listener on `<main>` hands the
  controller window coordinates through a new `click(x, y)`, only for a click on bare background (see Design). The
  header is outside `<main>`, so clicks there, and in its popovers, never wake cells.
- **No pointer cursor** (diverges). The earlier spec made the cursor a pointer over a moving comb. Over the whole window
  that would make the page look like one big link, so the cursor stays the default, as the mockup has it.
- **Faint greys are new values for the same three tokens** (extends). `--color-comb-cell`, `--color-comb-new` and
  `--color-comb-old` keep their names and get new values in the light and dark blocks of `tokens.css`. `--color-comb-new`
  stops pointing at `--color-text` and gets a dark value of its own. In Dark, "lighter with age" is read as "fainter
  with age", toward the page, as the approved mockup shows.
- **Home's header clears through a prop** (new). `Header` takes an optional `clear` prop and sets `data-clear` only
  when it's given, so only Home's header changes and transitions. Home's stylesheet can't reach into Header's module
  class, and a page-level override would give every page's header the transition.
- **The edge fade is the same mask, at the window's edges** (reuses). The two intersected gradients and `--comb-fade`
  move from the column's box to the fixed box, so the fade now follows the window.
- **A cheaper drawing for the window's size** (diverges). The window holds about 8,000 cells at 2560 × 1440, against
  about 1,500 in the column today, so the earlier spec's drawing changes in three ways to keep CPU at a few percent: the
  canvases' backing size is 1 pixel per CSS pixel, not times `devicePixelRatio`, a frame repaints only the cells still
  changing, not every living cell, and cells are traced without `closePath()`.
- **Rules and the leave logic are unchanged** (reuses). `combLife.ts` isn't touched. `createComb`'s timers, frame cap,
  stall, resize and recolor stay; Home's want/leave state (`combId`, `hasComb`, `wanted`, the `--comb-leave` timer,
  Reduce motion going at once) stays, with the fade moving from the slot to the fixed box.

## Goals

- Make the comb a backdrop the eye passes over, not a thing in the list.
- Keep Home with entries looking exactly as it does today.
- Keep every promise of the earlier spec: off with the switch, still under Reduce motion, cheap at the window's size
  too, never stuck.

## Non-goals

- Showing the comb while cards wait, or on any page but Home.
- Changing the Game of Life rules, speed or cell size.
- A new setting, such as an intensity slider. The Animation switch stays the only control.
- Animations on the Board, the card page or Home's entries.
- Any other page's header.

## Design

### Where it sits

`ForYou` renders the comb's box as the first child of its `.page`, before the `Header`. The box is fixed to the window
(`inset: 0`), takes `pointer-events: none`, carries the edge mask, and paints under everything else on Home: `.page`
gets `isolation: isolate`, and the box `z-index: -1`, so it sits over the body's page color and under the header, the
In progress column and the list. Nothing between it and the body may set `transform`, `filter`, `backdrop-filter` or
`contain`, which would pin a fixed box to that element instead of the window. The canvases fill the box as today, and
the `ResizeObserver` on the host now follows the window's size.

`.page` keeps `min-height: 100dvh` and `.main` its `flex: 1`, now so that `<main>` reaches the window's bottom and a
click anywhere below the header lands in it. The list goes back to an ordinary column: `.list[data-comb]`, its
`position: relative` and `isolation`, `.combSlot`'s flex sizing and `.lineCopy` go, and so does `--comb-min-height`
from `tokens.css`. `Comb.module.css`'s `.comb` drops `flex` and `min-height`, and its `[data-moving="true"]` cursor rule.

### Showing, leaving and coming back

When it shows and when it goes is unchanged: `loaded && !error && items.length === 0` with the switch on. A comb that
should go gets `data-leaving` on its box and fades to transparent over `--comb-leave`, then unmounts; under Reduce
motion it unmounts at once. Being fixed, it never held the list's space, so an entry or the error line takes the top in
the same frame with nothing to hold in place. A list that empties again mounts a new comb under a new key, whose cells
grow in from an empty comb. Clicks are ignored while it leaves, as resizes already are.

### Clicks

`createComb` stops listening on its host and gains `click(clientX, clientY)` on its controller: window coordinates,
turned into the nearest cell against the host's box, and ignored by a still or leaving comb. The `Comb` component
takes the element whose clicks it hears (Home passes its `<main>`) and adds one native `click` listener there,
removed with the controller. A click counts as bare background when:

- its target isn't inside a link, a button, a form control, a `label`, a `summary`, a heading (`h1`–`h6`) or an element
  with a `role`, which covers the mini tiles (links), the In progress heading, and the project headings with their
  Chat and Ideas links;
- and it doesn't end a text selection (the selection is collapsed).

The empty line's text and the gaps between the In progress sections count as background, as in the mockup. The check
is a small pure function next to the controller, so it can be tested without a canvas.

### Colors

The **Faint** greys from the mockup. A newborn cell is no stronger than today's oldest; a cell fades toward the empty
comb as it ages; the empty comb is a shade closer to the page than today's.

| Token | Light today | Light now | Dark today | Dark now |
| --- | --- | --- | --- | --- |
| `--color-comb-cell`: an empty cell | `#edece6` | `#efeee9` | `#212121` | `#1d1d1d` |
| `--color-comb-new`: a cell just born | `var(--color-text)` | `#d4d3cc` | the dark `--color-text` | `#353535` |
| `--color-comb-old`: a cell 5 generations old | `#cfcdc5` | `#e6e5df` | `#3a3a3a` | `#262626` |

The page is `#f6f6f3` in Light and `#181818` in Dark. A cell's look doesn't change: the same 16-step ramp from new to
old over a cell's first 5 generations, the same grow and fade, the same `recolor()` on a theme change.

### Drawing at the window's size

The full window is about five times the cells of the column, on two window-sized canvases under a mask, and today's
`drawLive` clears the whole live layer and repaints every living cell on each frame, up to 30 times a second for 70% of
every generation. Three changes keep the tab at a few percent CPU:

- **1 pixel per CSS pixel.** `sizeCanvases` sets the backing size to the box's CSS size and ignores
  `devicePixelRatio`, so the resize check no longer watches the ratio. On a Retina display that's a quarter of the
  pixels to fill and composite. The comb is faint, masked and behind everything, so its softer edges don't show.
- **Repaint only what changes.** Between frames the live layer keeps what it shows. A frame clears and redraws only
  the cells whose presence or shade is still on its way, each within its own full-size hexagon, which the gaps between
  cells keep clear of every neighbour; a cell that finished on the last frame gets its final draw and drops out. A
  whole repaint stays for a new size, a `recolor()` and a tab that comes back. A click needs none: it only starts
  changes in the cells it wakes.
- **No `closePath()` per cell.** Chrome's `closePath()` measures the whole path on each call, so tracing thousands of
  cells into one path that way is quadratic: with only the two changes above, a new comb took 75–84% of the main thread
  for its first ~8 s at 2560 × 1440. A cell's outline starts and ends on the same edge and `fill()` closes it, its
  corners come from offsets worked out once, and an erased tile is traced with straight lines.

The frame cap of 33 ms, frames stopping between fades and during a stall, and everything stopping in a hidden tab stay
as they are. The empty layer is still drawn once per size and theme.

### The header

`Header({ clear })` renders `data-clear="true"` or `"false"` when `clear` is given and no attribute otherwise. In
`Header.module.css`, `.header[data-clear]` transitions `background-color` and `border-color` over `--comb-leave`, and
`.header[data-clear="true"]` makes both transparent. Home passes `clear` true while a comb shows and isn't leaving, so
the header clears as a comb arrives and fills back in over the same 300 ms the comb fades out. Its contents keep their
own styles: the Home link's pressed fill, the filter button, the meter and New idea look as today. The header sits in
the comb's top fade (`--comb-fade`, 64 px), so cells behind it are faint twice over.

### Docs

- `CONCEPT.md`, The Page, Home: the comb fills the window behind everything on Home while nothing waits, in faint
  greys, fading at the window's edges, with Home's header see-through over it; a click on bare background wakes cells;
  an arriving entry takes the top while the comb fades out and the header fills back in.
- `ARCHITECTURE.md`, Frontend, The comb: the box fixed to the window under Home's content with no pointer events;
  clicks from `<main>` through `click(x, y)` and the bare-background check; `Header`'s `clear`; the "Home places it"
  bullet rewritten without the slot and the hidden line copy. Cite this spec.
- `DESIGN-PRINCIPLES.md`, Look: the canvas bullet calls the comb Home's backdrop, and gains that a backdrop takes no
  clicks itself: the page hands it only clicks on bare background.
- A changelog entry, `docs/changelog/2026-12-01-home-comb-backdrop.md`, citing `empty-home-comb`.

## Open questions

- **Q:** Should a click on the header's bare gaps wake cells too? **Default:** no. The header is outside `<main>`, its
  popovers live in it, and cells there sit in the top fade where they'd barely show.
- **Q:** Under Reduce motion the comb goes at once; should the header snap back too, instead of its 300 ms color fade?
  **Default:** keep the fade. It's a color change, not movement, and the earlier spec's rule is about things that move.
- **Q:** A click between the In progress sections wakes cells that are partly hidden behind the tiles. Fine?
  **Default:** yes, it's bare background, as in the mockup.

## Alternatives considered

- **The mockup's other greys:** Fainter (lighter still) and Today's (the current colors, now behind everything). The
  mockup's Faint was approved.
- **A veiled header:** the page's color at 70% with a 6 px blur behind the header while the comb shows. The mockup's
  Clear was approved; a veil would also add a `backdrop-filter`, which pins fixed descendants to the header.
- **The comb in a layout above the routes,** shared by every page. Only Home shows it, so it stays Home's child.
- **A looser CPU check, or measuring first** (the review's other options): restating "a few percent" for the full
  window, or changing the drawing only past a measured figure. The person kept "a few percent" with the cheaper drawing.
- **Hit-testing the canvas itself,** with `pointer-events` on and clicks passed through. A canvas over or under the page
  that takes clicks would steal them from tiles and links; filtering clicks that reach `<main>` keeps every control as
  it is.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** About eight files on one path (`Comb.tsx` and its CSS, `ForYou.tsx` and its CSS,
  `Header.tsx` and its CSS, `tokens.css`, their tests, the three docs and the changelog), and each edit feeds the next:
  the controller's `click(x, y)` and the header's `clear` are what Home wires up. No chunk stands alone. The care
  goes into `drawLive`'s repaint of only the changing cells.

## Amendments

- 2026-12-01: Drawing at the window's size names a third change, tracing cells without `closePath()`, and the Key decision says three changes. Measured in the build, the two the spec named still took 75–84% of the main thread for a new comb's first seconds at 2560 × 1440; with the third it's about 4%, then 1%.
