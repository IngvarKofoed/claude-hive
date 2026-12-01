# The card's band on History, Sessions and Tokens

History, Sessions and Tokens now open under the card page's own band (project, title, live badge, lane strip, ☰), at
the same place and size, and on a wide window the band sticks to the top while they scroll. The title opens the card on
its current lane instead of copying the worktree path, and the open ☰ marks the page you're on.
Spec: `docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md`.

## Detail
- Reverses the click-to-copy of `2026-11-28-card-page-top-band`. The hover card keeps the project, branch and path, so
  the path can still be selected by hand; there's no other place to copy it.
- Keeps the "opened from Home" memory of `2026-11-28-back-to-for-you`, but in the frame, not the location state alone:
  `CardFrame` reads it when it mounts or its card changes and keeps it while you detour through History, Sessions and
  Tokens. A reload while on one of them, or on the card page after such a detour, forgets it. The ☰ links,
  History's and Sessions' redirects and their own links carry no state.
- The app's first nested route: `/cards/:id` is `pages/CardFrame.tsx`, written in `pages/cardRoutes.tsx` and mounted
  in `main.tsx`, so the page tests mount the same tree. The page comes from `useMatch`, since `useMatches` needs a
  data router and the app is on `BrowserRouter`.
- `--card-band-height` is the first length set by code (`style.setProperty` from a `ResizeObserver`), added to
  DESIGN-PRINCIPLES as the measured-length exception. The stuck band's line is a `box-shadow`, so the band never
  changes height when it shows.
- `styles/pageWidth.test.ts` now caps five stylesheets, not eight: the card's four pages share CardFrame's `.main`.
- Rejected: a band in each page with its own `useCardLive` (it blinks and the ☰ count resets at every switch); the
  card page's fixed frame on all four pages (Sessions' feed follows the window's scroll, and History's pane would
  scroll on its own); a band that scrolls away (rejected in Mockup); keeping the copy, or moving it into the hover
  card; marking the ☰ button as the header's ☰ does; threading "opened from Home" through every link.
- Below 60rem the band scrolls with the page, as the lane view's does (the spec's open question, default kept). On the
  lane view the title still links to the page you're on, which replaces the history entry.
- Checked in Chromium through Playwright at 1440×900 on a seeded Build card: the band's box (24, 69, 1392 × 44) is the
  same on the card page, History, Sessions and Tokens, it's the same DOM node, and switching sends no new card read; a
  faked `card.updated` turns History's badge ▶ working; the title, strip and ☰ links; no clipboard write; History
  marked in its ☰; a scrolled History keeps the band at 0 with its line and the visit list 16px below it; a History
  round link lands Tokens' round 16px below the band; at 900px the band scrolls away. At the very bottom of History
  the visit list rides up to 8px under that mark, which sticky does at the end of its container, as before.
- Not checked: Safari and Firefox, the dark theme in the browser, a real turn starting (a faked event stood in), and
  "opened from Home" after a detour, which only `pages/CardFrame.test.tsx` covers.
