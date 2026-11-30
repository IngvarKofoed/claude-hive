# Empty Home fills with a Game of Life comb

With nothing waiting for you, Home's line now has the comb under it: a Game of Life on a honeycomb of grey cells that
plays on its own, fills the list's column to the window's bottom and fades into the page at its edges. A click adds a
small cluster, and a dead or stuck pattern is reseeded after 4 s. Settings has an Animation switch, kept in this
browser, and macOS Reduce motion turns the comb into one still picture.

## Detail
- Rejected SVG or DOM cells with CSS transitions: about 1,500 nodes restyled each generation, against "little CPU".
  The page's first canvas instead, and only while something moves: frames run during a fade (70% of a generation, at
  most 30 a second) and stop between fades, during a stall and in a hidden tab.
- Rejected a single canvas: it would redraw every empty cell on every frame. The empty comb is its own layer, drawn
  once per size and theme.
- The switch is `localStorage` `hive.animation`, not a row in the hive's Setting table: the brief puts it in the
  browser, like `hive.theme`. Another browser keeps its own.
- No provider holds the switch, since Home and Settings are never on screen together. So a choice storage refuses
  (blocked site data, some private windows) is kept in `animation.ts`'s module state for the rest of the visit, where
  every page's `useAnimation()` reads it; per-hook state alone lost it between Settings and Home.
- A comb that should go (an entry arrives, a load fails, another tab turns it off) leaves the flow at once and fades
  out under the list over `--comb-leave`. Rejected rendering it after the entries in flow, leaving with no fade, and
  fading in place with the entry jumping up after the fade: the person chose the out-of-flow fade in Mockup.
- The leaving comb keeps its place without measuring: its slot holds a `visibility: hidden`, aria-hidden copy of the
  empty line ahead of it, with the list's gap, so no inline `top` is needed and DESIGN-PRINCIPLES' "no inline styles"
  holds. A null placeholder keeps the comb at the same child index, so React never remounts it mid-fade.
- Cell transitions are per cell, from wherever the cell is on screen, so a click during a fade continues the fade
  instead of snapping a cell on or off.
- The edge fade is two intersected mask gradients. Their `transparent` and `black` stops get no token, since a mask
  reads only alpha.
- `ForYou` now needs a `ThemeProvider` above it, as `main.tsx` has: the Home tests in `pages/ForYou.test.tsx` and
  `pages/Card.test.tsx` gained one.
- The comb's colors are hex or `rgb()` tokens; the canvas parses only those, and an empty or other token draws nothing.
- Not verified by any test: the CPU figure (a few percent while it runs, near 0 in a hidden tab, in Chrome's Task
  manager) and the real macOS Reduce motion switch. Both are hand checks; the browser check emulated reduced motion.
