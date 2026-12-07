# The iPhone's status bar drawn by iOS, as in Cat Door

In the hive's home-screen app on the iPhone, the top is blurry and the header starts lower than in other apps. The page
runs edge to edge (`viewport-fit=cover`) with no status bar style, so iOS keeps its own band behind the clock, and the
header pads by the status bar's height on top of that. Cat Door (`~/private/cat-automation`, its
`compute/api/web/user/index.html`) has none of this: no `viewport-fit=cover`, `apple-mobile-web-app-capable`,
`apple-mobile-web-app-status-bar-style` set to `default`, and `theme-color` in its app bar's color. The hive does the same: iOS draws the status bar in the
header's color, the page starts under it, and everything that existed only for drawing under the status bar goes. The
dock and the bottom sheets keep their room for the home bar, with a fixed minimum in the installed app in case iOS stops
giving the page the home bar's height.

## Outcome

**What you get:**

- In the app, the header's mark, usage meter, Home, + and ☰ sit right under the clock, on a band iOS draws in the
  header's color, in Light and Dark, with no blur and no extra gap. Safari on the iPhone gets the same head.
- The band is in the right color from the first frame, following the hive's own Theme choice: a Dark page no longer
  opens under a white band.
- On Home with nothing waiting, the band is in the page's color, so it meets the comb with no seam; it turns back to the
  header's color when an entry arrives. This holds only if iOS follows a changed `theme-color` in the app; if it reads
  it only at launch, a seam on empty Home is accepted.
- The dock and the bottom sheets keep their buttons clear of the home bar, and sit right on the keyboard while you type.

**How to verify:**

- Remove the app from the home screen, add it again from Safari and open it, in Light and in Dark: the clock sits on a
  band in the header's color, the header's controls start right under it, nothing is blurred, and scrolling Home or the
  Board slides the page under the band's edge. Removing the app deletes its data, so press Turn on notifications in
  Settings' Your iPhone again, and pick the Theme again.
- Pick Dark in Settings while the iPhone is in Light, close the app and open it again: the band is dark from the first
  frame. On Home with nothing waiting, the band matches the page around the comb; when a card joins Home it turns to the
  header's color. If instead the band stays in the header's color on empty Home, iOS reads `theme-color` only at launch,
  and that seam is accepted.
- On a card and in a project chat, the dock's last row is clear of the home bar; tap the reply box and the dock sits on
  the keyboard with no empty band. ☰'s sheet and New idea do the same, with and without the keyboard.
- In Safari on the iPhone, Home and the Board look right at the top, in Light and Dark, also after scrolling. On the
  Mac every page looks as before.

## Key decisions

- **The head is Cat Door's** (diverges). `index.html`'s viewport drops `viewport-fit=cover`, and two new tags join it,
  in the app and in Safari alike: `<meta name="apple-mobile-web-app-capable" content="yes">`, which Cat Door becomes an
  app through, beside the manifest the hive already has, and
  `<meta name="apple-mobile-web-app-status-bar-style" content="default">`. This
  reverses the edge-to-edge page of `docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md` (changelog
  `2026-12-05-phone-status-bar-and-keyboard-sheets`): iOS owns the status bar's band again.
- **Everything for drawing under the status bar goes** (diverges). The phone header's `env(safe-area-inset-top)`
  padding, `components/StatusBarStrip.tsx` with its probe and stylesheet, and the sheet's inset-based `--top-gap`. With
  the page starting under iOS's band, the inset is 0 and each of them would only be dead weight or a second gap.
- **`theme-color` follows the hive's Theme from the first paint** (extends). One `<meta name="theme-color">`, moved
  above the pre-paint script, which sets it to the resolved theme's `--color-surface` before anything draws, and
  `components/theme.tsx` keeps rewriting it from the token as today. Not Cat Door's two `media`-tagged metas: they follow
  the iPhone's appearance, and the hive's Light and Dark override it.
- **Two raw colors in `index.html`, pinned by a test** (diverges). The pre-paint script runs before any stylesheet, so
  it holds the light and dark `--color-surface` values as hex, as the icon files and the manifest hold theirs. A test
  reads both values from `tokens.css` and fails when the script's differ.
- **The manifest drops `theme_color`** (diverges). A manifest has one color for both themes, and white is wrong in Dark;
  the meta, which follows the theme, decides alone. `background_color`, the tile's orange, stays.
- **The band is in the page's color while Home's header is clear, on the phone** (new). `theme.tsx` holds which token
  the meta follows, `--color-surface` unless told otherwise; `Header` sets `--color-page` while it's clear and the
  layout is the phone's, and sets it back otherwise. The Mac's tab bar tint stays as today. It holds only if iOS
  follows a changed `theme-color` in the app; if not, a seam on empty Home is accepted.
- **One home-bar inset for the dock and sheets** (new). `global.css` defines `--home-bar-inset`: `env(safe-area-inset-
  bottom)` in a browser, and at least a new token, `--home-bar-height` (34px), in the installed app. `Dock` and `Sheet`
  pad by it in place of `env()`, and both drop it while a text field in them has focus; the sheet already does, the dock
  is new.

## Goals

- The app's top looks as other apps' do: iOS's opaque status bar in the header's color, the header right under it.
- The right color at launch, in Light and Dark, from the hive's own Theme choice.
- No regression at the bottom: the dock and sheets stay clear of the home bar and sit on the keyboard.
- `docs/DESIGN-PRINCIPLES.md` says how the status bar works now.

## Non-goals

- Landscape and the iPad.
- Phone layout changes that aren't about the status bar or the home bar.
- The card's own app opened from the phone in Try it.
- Home's comb behind the clock: with iOS drawing the band, the comb stops at its edge.
- Keeping `viewport-fit=cover` and fixing the top another way.

## Design

### The head

`packages/frontend/index.html` today has `viewport-fit=cover` and a `theme-color` of `#ffffff` after the pre-paint
script. It becomes:

- `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`.
- `<meta name="apple-mobile-web-app-capable" content="yes" />`, as Cat Door has, so the hive's head matches the one
  that's known to work, and doesn't rest on the manifest alone.
- `<meta name="apple-mobile-web-app-status-bar-style" content="default" />`, beside `apple-mobile-web-app-title`. iOS
  reads it when the app is added to the home screen, which is why the app has to be removed and added again. Removing
  it deletes the app's own data: its Web Push subscription, so the iPhone's notifications stop until Turn on
  notifications in Settings' Your iPhone is pressed again, and the Theme kept in its storage. The changelog entry's
  Detail says so.
- `<meta name="theme-color" content="#ffffff" />` moves above the pre-paint script. The script, which already resolves
  the theme, sets the meta's `content` to the dark `--color-surface` (`#1f1f1f`) when it resolves dark. Its comment
  already names `theme.tsx` as its twin; it adds that the two hex values are `tokens.css`'s `--color-surface`.

`public/manifest.webmanifest` loses `theme_color`. `pwa.test.ts` gains the head's checks: no `viewport-fit`, the status
bar style `default`, `apple-mobile-web-app-capable` set to `yes`, the theme-color before the script, the script's two values equal to `tokens.css`'s light and dark
`--color-surface`, and no `theme_color` in the manifest.

### The band's color

`theme.tsx`'s `applyThemeColor()` today always reads `--color-surface`. It reads a module-level token instead,
`--color-surface` by default, and a new export sets the token and applies it at once. Because `ThemeProvider` reads the
same token when the theme changes, the order React runs the effects in doesn't matter.

`Header` already gets `clear` from Home (`pages/ForYou.tsx`: the comb is showing, not leaving, and nothing waits) and
knows `usePhone()`. In a layout effect it sets the token to `--color-page` while `phone && clear === true`, and to
`--color-surface` otherwise and when it unmounts. The band switches at once when an entry arrives, while the header's
own fill-in still runs over `--comb-leave`; a band can't fade, and the header's transition is short.

This holds only if the installed app follows a changed `theme-color`. If it reads it only at launch, a theme change
shows after reopening the app and empty Home's band stays in the header's color, a seam above the clear header: that's
accepted, with no workaround, and the changelog entry's Detail says so.

At launch on an empty Home the first frame's band is the header's color, and turns to the page's color once Home renders
clear. That's the comb's own start, and isn't worth a second raw value in the pre-paint script.

### The header

On the phone, `Header.module.css`'s padding becomes `var(--space-1) var(--space-3) var(--space-1) var(--phone-gutter)`,
the same as without the inset. `StatusBarStrip.tsx` and `StatusBarStrip.module.css` are deleted, `Header` stops
rendering the strip and drops the ref only the strip used, and the header's doc comment and stylesheet comment lose
their status-bar paragraphs. The tests that pinned the strip, the probe and the inset padding go with them.

### The home bar

Today the dock (`ui/Dock.module.css`) and a sheet's `.inner` (`ui/Sheet.module.css`) pad their bottom by
`env(safe-area-inset-bottom)`. Without `viewport-fit=cover` iOS may report that inset as 0 while the page still runs
behind the home bar in the app, which would put Send on the home bar. Nobody can tell which until it runs on the phone,
so the CSS covers both:

```css
/* global.css */
:root { --home-bar-inset: env(safe-area-inset-bottom, 0px); }
@media (display-mode: standalone), (display-mode: fullscreen) {
  :root { --home-bar-inset: max(env(safe-area-inset-bottom, 0px), var(--home-bar-height)); }
}
```

`--home-bar-height: 34px` goes in `tokens.css`, the room iOS keeps for the home bar in portrait. If iOS still gives
the inset, the app looks as today; if it gives 0, the fixed room stands in. Both display modes are listed because WebKit
has been reported to answer `fullscreen` for an installed app. In Safari, its own toolbar sits below the page, and the
inset alone stays as today. The query keys on how the page runs, not its width, so the phone test's breakpoint rule is
untouched, and the sheet's stylesheet stays free of media queries.

- **The dock** pads by `calc(var(--space-5) + var(--home-bar-inset))`, and by `var(--space-5)` while its text box has
  focus (`.dock:has(textarea:focus)`): the keyboard covers the home bar, and the fixed room would otherwise leave an
  empty band above it.
- **A sheet's `.inner`** pads by `calc(var(--space-6) + var(--home-bar-inset))`; its focused-field rule, which pads by
  `var(--space-6)`, stays.
- **A sheet's top gap** becomes `--top-gap: var(--space-6)`. The visible screen now starts under iOS's band, so the gap
  is measured from the status bar's edge, and the scrim stops there: the band above it stays in the header's color.

### Docs

`docs/DESIGN-PRINCIPLES.md`:

- **Look, the icon files bullet:** the manifest keeps one color, `background_color`; `index.html` holds the light and
  dark `--color-surface` in its pre-paint script, pinned to `tokens.css` by a test; `theme.tsx` rewrites the meta from
  `--color-surface`, or from `--color-page` while Home's header is clear on the phone.
- **Phone, the status bar bullet,** rewritten: iOS draws the status bar (`apple-mobile-web-app-capable`,
  `apple-mobile-web-app-status-bar-style` `default`, no `viewport-fit=cover`), in `theme-color`'s color, and the page starts under it. No page pads for it or
  draws behind it.
- **Phone, the sheets and dock bullets:** they pad by `--home-bar-inset`, the home bar's inset with a fixed minimum in
  the installed app, and drop it while a text field in them has focus.

## Open questions

- **Q:** In Safari, Safari 26 may show the page blurred under the clock after you scroll, as it does on every site. Does
  that count as looking right? **Default:** yes. It's Safari's own look, and the strip that fought it is what this card
  removes; the card adds nothing for Safari beyond the shared head.
- **Q:** On an iPhone with a Home button, the app's fixed room adds 34px under the dock and sheets. Narrow it?
  **Default:** no; the hive's iPhone has a home bar, and the room is harmless elsewhere.

## Alternatives considered

- **`black-translucent` with `viewport-fit=cover` kept.** Ruled out by the brief: it keeps the page under the status
  bar, and its forced white text is unreadable over the light header.
- **Two `media`-tagged `theme-color` metas, as Cat Door has.** They follow the iPhone's appearance, not the hive's
  Theme; with Dark picked on a Light iPhone the band would be white.
- **Those two metas, or the manifest's `theme_color`, kept as a fixed fallback under the script.** Suggested by the
  review, in case iOS ignores a script-set color; you chose the app tag alone.
- **Settling the home-bar room on the phone during the build.** The developer and tester can't run the installed app;
  `max()` is right whichever way iOS answers, at worst a little extra room.
- **`navigator.standalone` from the pre-paint script, as a `data-` attribute.** Works only on iOS and needs a script;
  the display-mode query is the standard and needs neither.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** A dozen small edits on one thread (the head, `theme.tsx`, the header, the dock and sheet
  styles, their tests and `DESIGN-PRINCIPLES.md`), each a sentence of judgment at most; a subagent would spend more on
  its brief than on the work.
