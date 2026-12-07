# Pin the iPhone header to the top, as Cat Door does

In the hive's home-screen app on the iPhone (iOS 27.2.1), iOS still blurs the top of every page into the header's first
row, even after `docs/specs/2026-12-07-iphone-app-s-status-bar-like-cat-door-s.md` gave iOS the status bar back. iOS 26
and later ignore `theme-color` and the status bar style there, and take the top's color from an element pinned to the
top edge. Cat Door's top bar (`.appbar`) is `position: sticky; top: 0` with `z-index: 20`. Its fill is not solid: it's
its surface at 88% (`color-mix(in srgb, var(--surface) 88%, transparent)`) with `backdrop-filter: saturate(1.2)
blur(10px)`. Its top shows no blur. The hive's header is `position: relative`. On the phone layout the header becomes
sticky at the top, as Cat Door's is, on every page. Its fill stays solid: that's the hive's own choice, not Cat Door's.
On Home with nothing waiting, the header is solid in the page's own color and the comb starts below it. Wider windows
don't change.

## Outcome

**What you get:**

- On the phone layout (40rem and below), the header stays pinned at the top of every page with a solid background.
  Pages that scroll the window slide under it, as Cat Door's does.
- On Home with nothing waiting, the phone's header is solid in the page's own color with no line under it. The comb
  fades in just below it, so the top blends into the page with no seam.
- In the home-screen app, the top is sharp on every page, in Light and Dark, if iOS reads the pinned header as the idea
  says. If the blur stays, this card's changes stay anyway: a header that stays in view is worth having for its own
  sake. The blur then becomes a new card.
- A window wider than 40rem looks and behaves as today, with Home's see-through header over the comb.

**How to verify:**

- On the iPhone, close the hive's home-screen app and open it again. In Light and in Dark, open Home, the Board, Ideas, a
  card's lane view, History, Sessions and Tokens, a project chat, Projects, Settings, Usage and Role prompts: the top
  under the clock isn't blurred. Scroll the Board, Settings and History: the header stays in place and the page slides
  under it.
- On the phone with nothing waiting (Animation: When nothing waits for you): the header is in the page's color with no
  line, and the comb fades in below it with no seam. When a card joins Home, the header fills in to its own color with
  its line, as today.
- On a card's History, open a visit's Tokens link: the round's heading lands below the header, not under it.
- On a card and in a project chat, tap the reply box: the header stays at the top and the dock sits on the keyboard as
  before. ☰'s sheet and New idea open over the header as before. On the Mac at full width, every page looks as before.

## Key decisions

- **Sticky, as Cat Door's** (new). In `Header.module.css`'s 40rem block, `.header` gets `position: sticky; top: 0;
  z-index: 5`. Not `fixed`: a sticky header keeps its place in the page's flow, so no page pads for it. Every page renders
  the one `Header`, so one rule covers them all. Nothing pins to the window's top on the phone today.
- **Pinned on the shells too** (new). The card's lane view and a project chat fit the visible screen and don't scroll
  the window, so the pin changes nothing you'd see there. It's still on, since iOS takes the top's color on every page
  and the blur shows on these too.
- **Solid on empty Home, in the page's color** (diverges). On the phone, `.header[data-clear="true"]` fills with
  `--color-page` where it's `transparent` today. The line stays off, and the fill-in transition to `--color-surface`
  stays. This departs from Home's see-through header (`docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md`) only
  on the phone. `theme-color` already follows `--color-page` while the header is clear on the phone, so both now agree.
- **The header's height is measured** (extends). `Header` measures itself with a `ResizeObserver` and writes
  `--header-height` on `<html>` with `style.setProperty`, as `CardFrame` writes `--card-band-height` and
  `<VisibleScreen />` writes `--viewport-height`. Only phone rules read it. Its height isn't a sum of tokens: the stacked
  usage meter and the limit's two red lines decide it.
- **The comb starts below the header on the phone** (extends). `ForYou.module.css`'s `.combBox` gets
  `top: var(--header-height, 0px)` in its phone block, so the comb's top fade begins at the header's edge. This applies
  under Always too.
- **One scroll padding for the window** (new). `global.css`'s phone block sets `:root { scroll-padding-top:
  var(--header-height, 0px) }`. Tokens' round links, History's scroll to the open visit and the browser's own scroll to
  a focused field then stop below the header, and no page has to know about it.
- **No other sticky offset changes** (reuses). Below 60rem the card's band, History's and Sessions' lists and In
  progress are already static. The card's tabs stick inside the lane view's own scroller, under the header. None of
  them meets the pinned header.

## Goals

- Give iOS an element pinned to the top edge on every page of the phone layout, as Cat Door's sticky bar is. Its fill
  is solid, the hive's own choice: Cat Door's is translucent with a backdrop blur.
- Keep the header in view on pages that scroll the window.
- Keep empty Home seamless on the phone, now that its header can't be see-through.
- Keep the dock, the sheets, the keyboard and every wider window as they are.

## Non-goals

- The header's content and layout on the phone: the mark, usage meter, Home, + and ☰ stay as they are.
- Undoing yesterday's status bar change (theme-color, status bar style `default`, no `viewport-fit=cover`).
- Safari's own fade at the top in the browser, as opposed to the home-screen app.
- Any further fix if the blur stays once the header is pinned: that becomes a new card. The pin, empty Home's solid
  header and the comb's offset stay either way.
- Making the card's band stick on the phone (see Open questions).

## Design

### The header

`components/Header.module.css`'s 40rem block adds to `.header`:

```css
position: sticky;
top: 0;
z-index: 5;
```

and gains a phone rule for Home's clear state:

```css
.header[data-clear="true"] {
  background-color: var(--color-page);
}
```

The top-level `.header` keeps `position: relative` and `.header[data-clear="true"]` keeps `transparent`, so a wider
window is unchanged. `background` is already the opaque `--color-surface`, so the pinned header is solid on every page.
The line under it stays as today: always there, except on clear Home.

**Stacking.** z-index 5 is the value the removed `StatusBarStrip` used: above the pages' sticky layers (up to 3) and
below the popovers (10). On the phone, everything that opens from the header (☰, New idea, the limit lines that open ☰)
is a `Sheet` in the top layer, so the header's stacking context traps nothing. The other z-10 popovers (the card's ☰,
Role picker, the project path's folder list) are sheets on the phone too, and the card title's hover card needs hover.

**Where it sticks.** The header is a direct child of `#root`, or of a page root that spans the document (Home's `.page`,
`CardFrame`'s `.page`), with no `overflow` between them and the window. So it sticks for the whole scroll. On the shells
(`CardFrame`'s lane view and `ProjectChat`, `height: var(--viewport-height)`), the document is as tall as the visible
screen, so the window has nothing to scroll and the header sits where it does today.

A Mac window narrowed to 40rem or less pins the header too, as it gets the rest of the phone layout. Safari on the
iPhone gets the same sticky header; whatever Safari draws at its own top is left to it.

### The header's height

In a layout effect, `Header` writes its border-box height to `document.documentElement` as `--header-height`, and again
from a `ResizeObserver` whenever the height changes (for example when the meter turns into the limit's two lines). The
cleanup removes the property. Each page mounts its own `Header`, and React runs the old header's cleanup before the new
header's layout effect in the same commit, so the value is handed over with no frame missing it. Without
`ResizeObserver` (jsdom), the first measurement stands, as in `CardFrame`.

It's written at every width, since measuring is cheap and a single code path is simpler. Only the phone blocks read it.

### Home

`pages/ForYou.module.css`'s 40rem block adds `.combBox { top: var(--header-height, 0px); }`. The box keeps
`position: fixed`, `z-index: -1` and its other insets. The comb's own `ResizeObserver` follows the shorter host, and its
four-edge fade (`--comb-fade`, 64px) now starts at the header's bottom edge, which is in the page's color with no line.
If the comb ran on under the header instead, its cells would come out at about four fifths of their strength right at
the header's edge (53px of a 64px fade), and that cut would show.

When an entry arrives, the header's background moves from `--color-page` to `--color-surface` over `--comb-leave` and its
line fades in, as on a wide window today. `Header`'s `setThemeColorToken` logic is unchanged.

### The window's scroll padding

`styles/global.css` already has a 40rem block. It gains:

```css
:root {
  scroll-padding-top: var(--header-height, 0px);
}
```

On the phone, this one rule moves every scroll that targets the window to below the header:

- Tokens' `scrollIntoView({ block: "start" })` to a linked round, which keeps its own `scroll-margin-top`.
- History's `scrollIntoView({ block: "nearest" })` to the open visit. The visit list is static on the phone, so this
  scrolls the window.
- The browser's own scroll to a focused field, wherever iOS honours it.

The sheets scroll inside themselves and aren't affected.

### Docs

- `docs/DESIGN-PRINCIPLES.md`, Phone: a new bullet after the status bar's. The header is pinned at the top on the
  phone, sticky with a solid fill, on every page, shells included, since iOS 26 and later take the top's color from it.
  On empty Home it's in the page's color and the comb starts below it. `--header-height` and the root's
  `scroll-padding-top` keep scrolls clear of it.
- `docs/DESIGN-PRINCIPLES.md`, Look, the measured-length bullet: `Header`'s `--header-height` on `<html>` joins the
  examples.
- `docs/CONCEPT.md`, The Page, Home: "Home's header is see-through over it only while Home is empty" gains "on a wider
  window; on a phone it's solid in the page's color, and the comb starts below it". From your phone: the header stays at
  the top of every page on the phone.
- `docs/architecture/frontend.md`, the comb's paragraph: on the phone, `data-clear` fills the header with
  `--color-page`, and the comb's box starts at `--header-height`.
- `Header.tsx`'s doc comment gains a paragraph on the pin and the measured height.

## Open questions

- **Q:** On History, Sessions and Tokens on the phone, should the card's band stick under the pinned header, as it
  sticks to the top on a wide window? **Default:** no. It scrolls away under the header, as it scrolls away under the
  window's edge today. A second pinned row would take a lot of a phone's height, and the brief doesn't ask for it.
- **Q:** Should the header's line on the phone show only once the page has scrolled, as the card band's does on a wide
  window? **Default:** no. It's always there, as today, and the brief keeps the header's look.

## Alternatives considered

- **`position: fixed` with a top padding on every page.** Every page and both shells would have to pad by the header's
  height. Sticky keeps the header in the flow, as Cat Door's is.
- **Pinning only on the pages that scroll the window.** iOS takes the top's color on every page and the blur shows on
  the shells too. There, the pin costs nothing.
- **Leaving empty Home's header see-through on the phone, only pinned,** with no comb offset. The review suggested
  this, since Cat Door's own bar is translucent. You'd already chosen solid in the page's color in Refine.
- **Proving the cause first,** by building only the sticky rule and the rest once the blur is gone on the device.
  Rejected: you chose to build everything and keep it whatever the blur does.
- **Backing the whole change out if the blur stays.** Rejected for the same reason: the header staying in view is
  wanted for itself.
- **Trying Cat Door's other differences in this card** (its two `media`-tagged `theme-color` metas and
  `mobile-web-app-capable`). Rejected: the brief leaves yesterday's head alone, and any further fix becomes a new card.
- **Letting the solid header cover the comb's top, with the comb's box left at `inset: 0`.** The cells would come out
  nearly full strength at the header's edge.
- **Per-page offsets** (Tokens' `scroll-margin-top`, History's scroll). These are scattered across pages and miss the
  browser's own scrolls. One root `scroll-padding-top` covers them all.
- **A fixed header height as a token.** The stacked meter and the limit's two lines change the header's height.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** A few CSS rules, one measuring effect in `Header.tsx`, their text pins in
  `styles/phone.test.ts`, and three source-of-truth docs. The edits are small and depend on one another, the docs'
  wording needs care, and a subagent's brief would cost more than the work.
