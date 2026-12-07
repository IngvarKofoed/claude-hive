# iPhone status bar drawn by iOS, in the header's color

In the hive's home-screen app, iOS now draws the status bar on an opaque band in the header's color, and the header
sits right under it, as Cat Door's app does: no blur and no gap under the clock. The band follows the hive's own Theme
from the first frame, and takes the page's color while Home's header is clear on the phone.

## Detail
- Spec: `docs/specs/2026-12-07-iphone-app-s-status-bar-like-cat-door-s.md`. Revisits
  `2026-12-05-phone-status-bar-and-keyboard-sheets` and `docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md`:
  `viewport-fit=cover`, the header's `env(safe-area-inset-top)` padding, `StatusBarStrip` with its probe, and the
  sheet's inset-based `--top-gap` are gone. The visible screen measurement (`<VisibleScreen />`), the sheet's placement
  by its top and the pinned form buttons stay.
- The head now has `apple-mobile-web-app-capable` `yes` and `apple-mobile-web-app-status-bar-style` `default`. iOS reads
  them when the app is added to the home screen, so the app has to be removed and added again. Removing it deletes its
  own data: its Web Push subscription, so the iPhone gets no notifications until Turn on notifications in Settings' Your
  iPhone is pressed again, and the Theme kept in its storage.
- The pre-paint script sets `theme-color` to the resolved theme's `--color-surface`, as two hex values a test pins to
  `tokens.css`. Rejected: Cat Door's two `media`-tagged metas, which follow the iPhone's appearance, not the hive's
  Theme. The manifest's `theme_color` was dropped: one color for both themes is wrong in Dark, and a fixed fallback
  under the script was turned down in the spec.
- `setThemeColorToken` in `components/theme.tsx` says which token the meta follows; `Header` points it at
  `--color-page` while it's clear on the phone. If iOS reads `theme-color` only at launch, a Theme change shows only
  after reopening the app, and the band over empty Home stays in the header's color: that seam is accepted, with no
  workaround. On a launch into empty Home the first frame's band is the header's color, as the comb starts.
- `--home-bar-inset` (`global.css`): `env(safe-area-inset-bottom)` in a browser, and in the installed app at least
  `--home-bar-height` (34px), through `max()`, since without `viewport-fit=cover` iOS may report the inset as 0 while
  the app still runs behind the home bar. `(display-mode: standalone), (display-mode: fullscreen)` are both listed
  because WebKit has been reported to answer `fullscreen` for an installed app. The dock now drops it while its text box
  has focus, as a sheet already did.
- Both open questions kept their defaults: Safari 26 blurring the page under the clock after a scroll counts as looking
  right, and an iPhone with a Home button keeps the 34px room under the dock and sheets.
- Not checked on a device: the installed app, iOS's band and whether it follows a changed `theme-color`, the real
  keyboard, the home bar's room, and Safari 26's blur. Chrome can't emulate the display-mode branch or anything iOS
  draws; the CSS is pinned as text in `styles/phone.test.ts`.
