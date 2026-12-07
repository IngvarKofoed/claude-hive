# Phone header pinned at the top

On the phone layout the header now stays pinned at the top of every page, with a solid fill, and pages that scroll the
window slide under it. On empty Home it's solid in the page's own color with no line, and the comb starts below it.
iOS 26 and later take the top's color from an element pinned to the top edge, which is meant to end the blur under the
clock in the home-screen app.

## Detail
- Spec: `docs/specs/2026-12-07-pin-the-iphone-header-to-the-top-as-cat.md`. Revisits
  `2026-12-07-iphone-status-bar-drawn-by-ios`, which gave iOS the status bar back but left the top blurred on iOS 27.
  Its head (theme-color, status bar style `default`, no `viewport-fit=cover`) is unchanged.
- Sticky, not fixed: the header keeps its place in the flow, so no page pads for it. It's on the shells too (the card's
  lane view and a project chat), where the window doesn't scroll and nothing you'd see changes.
- z-index 5, the value the removed `StatusBarStrip` used: above the pages' sticky layers (3 at most) and below the
  popovers (10). Everything that opens from the header on the phone is a `Sheet` in the top layer.
  `styles/phone.test.ts` fails on any other z-index between 4 and 9.
- Departs from Home's see-through header (`docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md`) on the phone only:
  `.header[data-clear="true"]` fills with `--color-page`. The comb's box starts at `--header-height`, so its four-edge
  fade begins at the header's edge; left at `inset: 0`, the cells would come out nearly full strength there. Rejected:
  a translucent header with a backdrop blur, as Cat Door's is.
- `Header` measures its border box into `--header-height` on `<html>` at every width; only the phone's rules read it.
  `global.css`'s phone block sets `:root { scroll-padding-top: var(--header-height, 0px) }`, which moves Tokens' linked
  round, History's open visit and the browser's scroll to a focused field below the header. Rejected: per-page offsets.
- Whether iOS stops blurring the top is checked only on the device. If the blur stays, that's a new card, and these
  changes stay: a header that stays in view is wanted for itself.
- Not checked by tests or the headless browser: the header staying put on the shells while the iOS keyboard is up, and
  the dock sitting on the keyboard as before.
- Both open questions kept their defaults: the card's band doesn't stick under the header on History, Sessions and
  Tokens on the phone, and the header's line is always shown, not only once the page has scrolled.
- `pages/Board.test.tsx`'s ResizeObserver stub now counts only the panels' observes, since the Board's header observes
  itself too.
