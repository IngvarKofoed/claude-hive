# No empty space above projects on the phone's Home

On the phone, Home's `<main>` fills the window's height, and its grid hands the spare height out between its two rows,
the list of entries and In progress. With nothing waiting, In progress starts about halfway down the screen, and with
a few entries a big gap opens under the last one. This change packs the grid's rows at the top on the phone and lets
an empty list take no row at all, so In progress sits right under the entries, or right under the header when nothing
waits. The fix is two rules in the phone block of `packages/frontend/src/pages/ForYou.module.css`. Nothing else moves.

## Outcome

**What you get:**

- On the phone, with nothing waiting, In progress starts right under the header, after only the page's 12px top
  padding. The empty list leaves no space and no gap.
- With entries waiting, In progress follows the last entry with the usual 16px gap, however few entries there are.
- An error line, or the "No projects yet" line, still sits above In progress with the same 16px gap.
- The comb still fills the window behind Home, and a click on bare background below In progress still wakes it.
  Windows wider than 40rem look and behave as they do today.

**How to verify:**

- Open Home on the iPhone, or in a window 40rem (640px) wide or less, with nothing waiting: the "In progress" heading
  sits 12px under the header, not halfway down.
- With one card waiting for you: the gap between the entry's bottom edge and the "In progress" heading is 16px.
- On a hive with no projects: "No projects yet. Add a git repository…" shows first, and In progress's "No cards in
  progress." follows 16px below it.
- With nothing waiting and Animation on When nothing waits for you, click the empty background below In progress:
  cells come to life there.
- Widen the window past 60rem: In progress is the column on the left of the list, placed as before.

## Key decisions

- **Pack the rows at the top** (extends). `align-content: start` on `.main`, in the phone block. `.main` keeps
  `flex: 1`, so it still reaches the window's bottom: the rows stop stretching, but the space under In progress is
  still `<main>`'s own background, where the comb hears clicks.
- **An empty list takes no row** (reuses). `.list:empty { display: none; }`, the same way `.specHead:empty`
  (`Card.module.css`), `.footer:empty` (`Chat.module.css`) and `.dockSlot:empty` (`CardFrame.module.css`) drop a box
  and the gap it would leave. With no row, the grid's 16px gap above In progress goes too, as the brief asks.
- **CSS only, not a JSX condition** (reuses). The list's `<div>` stays in the DOM whatever it holds, so `ForYou.tsx`
  is untouched, and so are `ForYou.test.tsx`'s `main > div:last-child` reads of the list and the way `<main>` passes
  clicks to the comb.
- **Phone only** (reuses). Both rules go inside the existing `@media (max-width: 40rem)` block, written exactly so
  for `styles/phone.test.ts`. On a wide window the grid has one row, list and In progress side by side at its top, and
  between 40rem and 60rem In progress is hidden, so neither has a gap to close. Leaving them out keeps the sticky
  column's grid area exactly as it is today.

## Goals

- In progress always sits right under whatever is above it on the phone: the entries, an error or "No projects yet"
  line, or the header.
- No visible change on wider windows.

## Non-goals

- The 40rem to 60rem range, where In progress stays hidden.
- Wider windows, where the list and In progress sit side by side.
- Any other change to the phone's Home: entries, project headings, mini tiles, spacing between them.

## Design

**Why the gap is there.** `.page` is a column flexbox at `min-height: 100dvh`, and `.main` has `flex: 1`, so `.main`
is as tall as the window under the header. `.main` is a grid whose rows are implicit and `auto`. Its `align-content`
is the default, `normal`, which behaves as `stretch`: when the content is shorter than the grid, the `auto` rows grow
to share the spare height. `align-items: start` keeps each item at the top of its row, so the list and In progress
don't stretch, but the row they sit in does. On the phone (one column, the list first by `order: -1`) that makes two
rows, and In progress begins where the list's stretched row ends: about halfway down an empty Home, or well below a
short list.

**The change**, in the existing phone block of `ForYou.module.css`:

```css
@media (max-width: 40rem) {
  .main {
    /* …as today… */
    align-content: start;
  }

  .list:empty {
    display: none;
  }
}
```

- **`align-content: start`** packs the rows at the grid's top, each as tall as its content. The grid itself keeps
  its full height, so nothing about where `<main>` ends changes.
- **`.list:empty`** matches while the list renders nothing: no entries, no error, no "No projects yet" line. React
  puts no text or whitespace nodes in it then, since every child is a `null` or an empty `items.map`, so `:empty`
  holds. Once anything is listed, the list is back as the first row, with the grid's `--space-6` (16px) gap before
  In progress.
- **The top** is `.main`'s phone padding, `var(--space-5)` (12px), unchanged. With the list gone, In progress is the
  first row and starts there.
- **The comb.** Its box is fixed to the window and takes no space, so the layout change doesn't touch it. `<main>`
  still reaches the window's bottom, and `bareBackground()` still sees a click below In progress as landing on
  `<main>`, not on a list item.
- **While Home loads,** the list is empty, so In progress shows at the top. When entries arrive the list takes the
  first row and pushes In progress down. Today In progress moves at that moment too, from halfway down to under the
  entries, so this is no new jump.

The phone block's comment above `.main` gets a line saying the rows pack at the top and an empty list takes no row,
so the next reader sees why.

## Alternatives considered

- **Render the list only when it holds something** (a condition in `ForYou.tsx`). It would do the same on the phone,
  but it changes the DOM on every width, breaks `ForYou.test.tsx`'s `main > div:last-child` reads of the list, and puts
  a layout concern in the component. Rejected.
- **Drop `flex: 1` from `.main` on the phone.** The rows would stop stretching, but `<main>` would end under In
  progress, and a click on the background below it would miss `<main>` and never wake the comb. Rejected.
- **Keep the empty list's 16px gap.** It would leave In progress 28px under the header with nothing waiting. The
  person chose to remove it in Refine.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Two CSS rules and a comment in one module, plus the changelog entry; every decision
  is settled here, and the only real work is checking the result at phone width in a browser against How to verify.
