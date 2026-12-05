# Phone header under the status bar, sheets on the keyboard

On the phone the header pads its top by the status bar's inset, and a strip in its color stays behind the status bar
once a page that scrolls the window has moved the header away. The visible screen is measured once, on `<html>`, for
every page, so every sheet ends on the keyboard with its top below the status bar, New idea, Make it an idea and Make
it phases keep their buttons pinned above their scrolling fields, and the focused field stays in view.

## Detail
- Spec: `docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md`. Revisits
  `2026-12-02-mobile-portrait-version`: `useViewportHeight(ref)` on the card's and chat's shells is gone, replaced by
  one root writer, `<VisibleScreen />` in `main.tsx`, which also writes `--viewport-top` and follows the visual
  viewport's `scroll`. That's why New idea opened from Home, the Board or Ideas used to keep its full height under the
  keyboard.
- A sheet is placed by its top, `--viewport-top + --viewport-height`, pulled up by `translate: 0 -100%`, so the layout
  viewport's height, which WebKit reports unreliably with the keyboard up, is never read. Rejected: lifting the sheet
  by `innerHeight − visualViewport.height`. The slide-up keeps animating `transform`, which composes with `translate`.
- The strip reads the inset from a zero-width hidden probe in the header (`getPropertyValue` doesn't resolve `env()`),
  never from a fixed full-width element, since Safari 26 tints its status bar from one. Hidden means not in the DOM.
  Its z-index, 5, sits over the pages' sticky layers (up to 3) and under the popovers (10).
- The fields' box pads by twice `--focus-width` and pays it back with a negative margin, so a field's focus ring isn't
  clipped by the box's scroll; the layout is otherwise as it was.
- Add project's path field and open folder list are scrolled into view together on the phone (list first, then the
  field, both `nearest`), when the list opens, when its folders change, and a frame after the visible screen settles
  (`VISIBLE_SCREEN_SETTLE_MS`, 100 ms, shared with the sheet's own scroll of its focused field, which runs first).
- Unverified: `env(safe-area-inset-top)` on the user's iPhone in Safari. Some iOS 26 builds are reported to give 0
  there while still drawing under the status bar, which leaves today's look. Nothing was run on a device during the
  build: the real keyboard, Safari's status-bar tint, the installed home-screen app, landscape and the iPad weren't
  checked.
- The spec's two open questions kept their defaults: the shells don't follow `--viewport-top`, and there's no shadow
  over the pinned buttons.
- Checked in a browser at 390×844 beside the person's hive, with the visual viewport's height overridden to 480, 420
  and 360: New idea, ☰, Add project with its folder list, Make it an idea and Make it phases end at the forced bottom
  edge with their buttons in view, ☰ shrinks and scrolls inside, and the chat's shell follows from `<html>`. The strip
  was checked with the probe's height forced to 47px. The Board at 390 and New idea's popover and the chat's draft
  form at 1400 matched main's build pixel for pixel, apart from a relative time and anti-aliased corners.
