# Empty Home animation

When nothing waits for you, Home shows one grey line and an empty column. This spec fills the space under the line
with **the comb**: a Game of Life on hexagonal cells, drawn on two canvases, that plays on its own while the hive works.
Live cells grow and fade in and out between generations, a click brings a small cluster to life, and a pattern that
dies out or stops changing is reseeded after a few seconds. It shows only while Home's list is loaded and empty.
Settings gets an Animation switch, kept in this browser like the Theme, and macOS Reduce motion turns it into a still
picture.

## Outcome

**What you get:**

- With nothing waiting, Home shows its line and, under it, a honeycomb of grey cells that fills the list's column to
  the bottom of the window and fades into the page at all four edges. Cells come and go by the rules, growing and
  fading smoothly, and new cells fade in after a few seconds whenever the pattern dies out or stops changing.
- A click on the comb brings the cell under the pointer and a few around it to life.
- Settings has an **Animation** panel under Theme with one switch, on by default and kept in this browser.
- With macOS Reduce motion on, the comb is one still picture. In Dark, it takes the dark theme's greys.

**How to verify:**

- Open Home with nothing waiting: the comb fills the space under the line, a new generation arrives about every
  1.4 s, and no cell ever blinks on or off. Click it: a small cluster grows in where you clicked.
- Leave it running for a few minutes: it is never blank or frozen for more than about 5 s before new cells fade in.
- Make a card need you: the entry appears at the top of the list at once, and the comb fades out under it. Answer
  it: the comb grows back in from an empty comb. While Home is still loading, or when loading fails, there is no comb.
- Turn Animation off in Settings: Home shows only the line, also after a reload. Another browser still shows the comb.
- Turn on Reduce motion (System Settings › Accessibility › Display): Home shows a still pattern and clicks do nothing,
  and the note under Settings' switch says so. Switch the Theme to Dark: the comb recolors without starting over.
- In Chrome's Task manager the tab stays at a few percent CPU while the comb runs, and near 0 while the tab is hidden.

## Key decisions

- **Canvas, not DOM cells** (new). Two `<canvas>` layers: the empty comb, drawn once per size and theme, and the live
  cells over it. The page has no canvas yet; about 1,500 cells changing every generation would cost far more as SVG
  or DOM nodes with CSS transitions.
- **The rules are a pure module** (new). `components/combLife.ts` holds the grid, its neighbours, a generation step,
  seeding and the stall check, with no DOM and an injectable random source, so the rules can be tested in jsdom. The
  canvas, timers and clicks live in `components/Comb.tsx`, in one imperative controller that a single effect creates
  and destroys; React never re-renders per generation.
- **Draws only while something moves** (new). A frame loop on `requestAnimationFrame`, capped at 30 frames a second,
  runs only while cells are still fading, and stops between fades. Generation timer and frame loop both stop while the
  tab is hidden. This is what "little CPU" rests on.
- **Colors and sizes are tokens the canvas reads** (extends). New role tokens in `tokens.css`, light and dark; the
  canvas reads them with `getComputedStyle` on its host and re-reads them when `useTheme().resolved` changes, so the
  theme rule ("a component never gets dark styles of its own") holds for a canvas too.
- **The switch is `localStorage` `hive.animation`** (reuses). The same per-browser pattern as `hive.theme` and
  `hive.boardLayout`: on unless it reads `"off"`, and other tabs follow through the `storage` event, as the Theme does.
  Not in the hive's Setting table; the brief rules that out.
- **Reduce motion is followed live** (new). The page's first `prefers-reduced-motion` query, through `matchMedia`, with
  a change listener; jsdom has no `matchMedia`, so it reads as off there.
- **Home fills the window** (reuses). Home gets the `.page` wrapper Sessions and Tokens already use
  (`display: flex; flex-direction: column; min-height: 100dvh`), so the list's column can reach the window's bottom and
  the comb takes what the line leaves.
- **The edge fade is a CSS mask** (new). Two linear gradients on the comb's host, intersected. Their stops are the
  keywords `transparent` and `black`: a mask reads only alpha, so this is not a color you see and gets no token.

## Goals

- Make the empty Home look alive while the hive works on its own, without asking anything of you.
- Keep it cheap: idle between fades, stopped in a hidden tab.
- Let anyone turn it off, and respect Reduce motion without being asked.

## Non-goals

- Showing the hive's real state (cards, sessions) in the comb.
- Other rule sets, or changing the rules, speed or size from the page.
- Hover effects; keyboard or screen-reader use of the comb, which is decoration (the line stays the text).
- Animations on the Board, the card page, or Home's entries arriving and leaving.
- Saving the switch in the hive or syncing it between browsers.

## Design

### When it shows

`pages/ForYou.tsx` shows the comb when `loaded && !error && items.length === 0` and the switch is on: the same
condition as the empty line, plus the switch. With the Projects filter on, an empty list means nothing waits in the
projects shown, as the line already does. The comb sits in `.list` after the line, so the line stays first and stays
the only text. While the comb shows, `.list` stretches to its grid row (`align-self: stretch`), and the comb takes the
rest of it (`flex: 1`, at least `--comb-min-height`). The In progress column keeps its own sticky height.

When the comb should go (the first entry arrives, a load fails, another tab turns the switch off), it leaves the flow
at once and fades out behind the list: it keeps the place and size it had, positioned absolutely in `.list` (which
becomes `position: relative` and `isolation: isolate`) and painted under the entries and the error line
(`z-index: -1`). So an entry or the error takes its final place at the top at once while the comb fades under it, and
the controller sees no resize. After `--comb-leave` it unmounts; under Reduce motion it goes at once. Both the CSS
transition and the unmount timer read that one token. When the list empties again, a new comb starts from an empty comb and its cells grow in.

### The rules (`combLife.ts`)

- **Cells** are pointy-top hexes in offset rows, like the hive's icon. The grid covers the comb's box plus a margin
  of two cells, has an even number of rows, and wraps at all four edges, so every cell has 6 neighbours.
- **A generation:** a live cell stays alive with 2 to 4 live neighbours; an empty cell comes alive with exactly 4.
  Each live cell counts its age in generations, up to 5.
- **Start:** about 38% of cells, picked at random, come alive.
- **Stall:** after each generation the live set is hashed. When nothing lives, or the hash matches one of the last 12
  generations (a still life or a short repeat), a stall starts; after 4 s of stall, about 20% of the empty cells come
  alive and the history is cleared.
- **A click** brings the cell under the pointer to life, each of its 6 neighbours with a 60% chance, and each cell of
  the ring beyond with 12%. It clears the stall and history, and the next generation waits a whole interval, so the new
  cells finish growing in first.
- **Still:** seed as at start, run up to 80 generations off screen until the pattern dies, repeats or runs out, reseed
  if it died, and draw that once.

### Drawing (`Comb.tsx`)

The look the person settled in Mockup ("Ink, medium, normal speed, soft edges, square"):

| | Light | Dark |
| --- | --- | --- |
| `--color-comb-cell`: an empty cell, barely off the page | `#edece6` | `#212121` |
| `--color-comb-new`: a cell just born | `var(--color-text)` | not redefined: the dark `--color-text` |
| `--color-comb-old`: a cell 5 generations old | `#cfcdc5` | `#3a3a3a` |

Plus `--comb-cell-size: 13px` (centre to corner), `--comb-generation: 1400ms`, `--comb-fade: 64px`,
`--comb-min-height: 360px` and `--comb-leave: 300ms`, in the light block only.

- **Cells** are drawn at 80% of the cell size, with a rounded outline of 18% of it, so the comb has gaps like the icon.
- **A cell coming alive** grows from 40% to full size while its opacity rises, on a smoothstep curve, over 70% of a
  generation; a dying cell does the reverse. Its color moves from new to old over its first 5 generations, in 16 steps,
  so new life stands out from old.
- **The edges:** the host is masked by one gradient across and one down, each transparent at its edge and opaque from
  `--comb-fade` in; the comb shows where both are opaque, so the corners fade too.
- **Resize:** a `ResizeObserver`, settled for 120 ms, rebuilds the grid at the new size and keeps the live cells where
  they still fit, centred, so dragging the window doesn't restart it. Canvases are sized by `devicePixelRatio`.
- **Clicks** pick the nearest cell centre. The cursor is a pointer over a moving comb, and the default over a still one.
  Nothing happens on hover.
- **Reduce motion** turned on or off while Home is open starts the comb over, still or moving. A theme change only
  recolors: same cells, new tokens.
- **Both canvases are `aria-hidden`.** Where there is no `ResizeObserver` or no 2D context (jsdom), the comb draws
  nothing and throws nothing, so Home's existing tests keep passing.

### The switch (`components/animation.ts`)

`ANIMATION_KEY = "hive.animation"`, with `readAnimation()` and `storeAnimation()` shaped like `theme.tsx`'s (storage
that's missing or refuses counts as on, and a change is then kept for the visit). Two hooks:

- `useAnimation(): [on: boolean, setOn: (on: boolean) => void]`, following `storage` events for its key.
- `useReducedMotion(): boolean`, following `(prefers-reduced-motion: reduce)`.

No provider: Home and Settings are never on screen together.

### Settings

A new **Animation** panel right under Theme, outside the notification body, so it shows while the notification settings
load or fail. It holds one `Switch`:

- Label: "Animate Home while nothing waits for you".
- Description: "A Game of Life on a honeycomb fills the empty list. Click it to add cells."
- Note under it: "macOS Reduce motion is on, so Home shows it as a still picture." while the switch is on and Reduce
  motion is on; otherwise "Kept in this browser, like the theme."

### Docs

- `CONCEPT.md`, The Page: Home's bullet gains the comb when nothing waits; Settings' bullet gains the Animation switch.
- `ARCHITECTURE.md`, Frontend: a short paragraph on the comb (`Comb.tsx`, `combLife.ts`, the `hive.animation` key,
  Reduce motion), next to the theme's.
- `DESIGN-PRINCIPLES.md`, Look: a canvas reads its colors and sizes from tokens with `getComputedStyle` on its host and
  re-reads them on a theme change; a mask's `transparent` and `black` stops need no token, since a mask reads only
  alpha; motion follows macOS Reduce motion, with a still form when it's on.

## Open questions

- **Q:** Should the Animation switch also cover animations added later, given the panel's general title? **Default:**
  no, it governs only the comb, as its label says; a later animation decides for itself.
- **Q:** The brief says hovering does nothing; is a pointer cursor over the moving comb fine? **Default:** yes, it only
  says the comb can be clicked, and nothing on the comb changes.

## Alternatives considered

- **SVG or DOM cells with CSS transitions.** Simpler to style, but ~1,500 nodes restyled each generation; rejected
  for "little CPU".
- **One canvas.** Redraws every empty cell on every frame; two layers draw the empty comb once per size and theme.
- **An oval or round fade.** The Mockup had an oval vignette first; the person asked for a square with faded edges.
- **The other looks the Mockup offered** (other colors, cell sizes, speeds and hard edges). The person picked Ink,
  medium cells, normal speed and soft edges.
- **The switch in the hive's Setting table.** The brief puts it in the browser, like the Theme.
- **Other ways for the comb to leave:** rendered after the entries, no fade at all, or the fade in place with the
  entry jumping up after 0.3 s. The person chose the out-of-flow fade under the entry.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk, in parallel.** The lead builds `combLife.ts`, `Comb.tsx` and its CSS, the
  tokens, and Home's integration (`ForYou.tsx`, `ForYou.module.css`), then the docs and changelog. One subagent builds
  `components/animation.ts` with the two hook signatures above and the Settings panel, with their tests.
- **Opus 5.5 lead, Sonnet 5.5 for the chunk.** The canvas controller is where the timing, CPU and theme decisions have
  to be interpreted; the switch and the panel transcribe settled words and an existing storage pattern.
