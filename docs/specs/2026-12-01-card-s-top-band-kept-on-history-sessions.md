# Card's top band kept on History, Sessions and Tokens

When you open History, Sessions or Tokens from a card's ☰, today the card's top band gives way to a small "← title"
link and a big page heading, so you lose sight of where the card stands. This change keeps the band on all three pages:
project, title, live badge, lane strip and ☰, in the same place as on the card page. The card's four pages become
children of one route frame that renders the header and the band and stays mounted while you move between them. The
title stops copying the worktree path and opens the card on its current lane instead. The open ☰ marks the page you're
on. On History, Sessions and Tokens the band sticks to the top of the window while the page scrolls.

## Outcome

**What you get:**

- History, Sessions and Tokens open under the card page's own band (project, title, badge, lane strip, ☰), at the same
  place and size. The "← title" link, the big heading and the subtitle are gone.
- The card's title opens the card on its current lane, chat left and lane right, from all three pages and from a
  look-back. It no longer copies the worktree path. The hover card still shows the project, branch and path.
- The band's lane strip and ☰ work there as on the card page, Delete card included. The open ☰ marks the page you're
  on.
- On a wide window, the band stays at the top while History, Sessions or Tokens scrolls.

**How to verify:**

- Open a card in Build and go to its card page, then History, Sessions and Tokens through ☰. The band doesn't move,
  resize or blink at any switch. Start a turn on the card while History is open: the badge turns ▶ working without a
  reload.
- On Sessions, click the title: the card opens on Build. Look back at Spec, then click the title: Build again. On
  Tokens, click ✓ Spec in the strip: the Spec look-back opens. On History, click ● Build: the card page opens.
- Click the title, then paste somewhere: the clipboard holds what it held before. Hover the title: the hover card shows
  the project, branch and path, with no "Click to copy the path" line.
- On History, open ☰: History is marked and nothing else is, and the ☰ button looks as it always does. Scroll a long
  History: the band stays on top with a line under it, and the visit list stays in view just below the band.

## Key decisions

- **One route frame for a card's pages** (new). In `main.tsx`, `/cards/:id` becomes a parent route whose element,
  `CardFrame`, renders `Header`, holds `useCardLive(id)` and draws the band. Card, History, Sessions and Tokens render
  below it through `<Outlet>` and read the card from the outlet context. The band and its live state survive a switch
  between them, so nothing is fetched again and nothing blinks. This is the app's first nested route.
- **`CardBand` lifted out of the card page** (reuses). The card page's `.top` block moves unchanged into
  `components/CardBand.tsx`, with its CSS: the project dot and name, `CardTitle`, the badge rule with "Queued · 2nd",
  `LaneSteps`, `CardMenu` and `DeleteCard`.
- **The title is a link to the lane view** (diverges). The title becomes a `<Link to="/cards/:id">` on every page,
  the card page's own lane view included. This reverses the click-to-copy from `2026-11-28-card-page-top-band`, as
  settled in Refine. The hover card stays, without its copy status line.
- **The lane strip links to the card's own URL** (extends). `LaneSteps` links went to `?lane=` relative to the current
  URL. They now go to `/cards/:id?lane=<lane>` and `/cards/:id`, and the current lane is a link whenever the frame
  isn't showing the lane view: from a look-back, as today, and now from History, Sessions and Tokens too.
- **Only the open ☰ marks the page** (diverges). `CardMenu` gets the page it's on and gives that item
  `aria-current="page"`, drawn with `HeaderMenu`'s current-item look and a bold name. The ☰ button isn't marked,
  unlike the header's ☰, whose button looks current while one of its pages is open. Settled in Refine.
- **The band sticks, and code tells CSS its height** (diverges). On History, Sessions and Tokens the band is
  `position: sticky` at the window's top. History's and Sessions' own sticky lists must stick under it, and the band's
  height changes as it wraps. So `CardFrame` measures the band with a `ResizeObserver` and sets one custom property,
  `--card-band-height`, on its root. `DESIGN-PRINCIPLES.md` forbids inline styles. The build adds the exception in the
  same place the canvas rule sits: a measured length that CSS can't know may be set by code, as one custom property.
- **The frame remembers "opened from Home"** (extends). `2026-11-28-back-to-for-you-after-a-lane-action` keeps this
  memory in the location state. `CardFrame` now reads `cameFromForYou(location.state)` when it mounts or its card
  changes, and keeps the answer while it stays mounted. It hands the answer to `Card` through the outlet context. A
  card opened from Home still goes back to Home after a lane action when you've detoured through History, Sessions
  or Tokens, with no redirect or body link threading the state. A reload while on History, Sessions or Tokens forgets
  it.

## Goals

- Keep the card's state and its way back in view on every page of the card.
- Reach any ☰ page from any other in one step.
- One band, one component, one live card read for all four pages.

## Non-goals

- Changing what History, Sessions or Tokens show below the band, or how their bodies scroll.
- A new place to copy the worktree path.
- The main header, and pages that aren't a card's (Board, Ideas, Projects, project chats).
- New items in the card's ☰.
- Unifying the band's badge rule with `cardBadge()` (which marks a ready idea ● needs you). The band keeps the card
  page's rule as it is.

## Design

### The frame

`pages/CardFrame.tsx` is the element of a `/cards/:id` parent route. Its children are the index route (`Card`),
`history`, `history/:visitId`, `sessions`, `sessions/:sessionId` and `tokens`, which replace today's six flat
routes. The frame renders the page shell (`Header`, then `main`). It calls `useCardLive(id)` once, and shows
"Loading the card…" or the read's error in the band's place, as `Card` does today. Once the card is read, it draws
`CardBand` and the `<Outlet>`. The outlet context carries `{ live, reload, gone }` and two more values:

- `viewing`, the lane being looked back at, which the frame works out from `?lane=` with `lookBackLanes` as `Card`
  does now;
- `fromForYou`, which the frame sets from `cameFromForYou(location.state)` when it mounts or `id` changes, and doesn't
  change while it stays mounted. That's why the redirects History and Sessions make, and their visit and session
  links, which carry no state, don't lose it.

The frame knows which page it shows from the matched child route: `lane` for the index route, otherwise `history`,
`sessions` or `tokens`. That one value sets three things:

- the shell: the lane view fits the window and its columns scroll, as `Card.module.css`'s `.page` and `.main` do
  today, including the full-height layout dropping away below 60rem; the other three scroll the window, as their
  modules' `.page` and `.main` do;
- `CardMenu`'s marked item;
- whether the strip's current lane is a link.

The shell CSS moves into `CardFrame.module.css`. Every child renders a fragment, so its parts stay flex items of the
frame's `main` with the same `--space-6` gap, and the band sits at the same coordinates on all four pages.

`Card` keeps everything below the band: `WaitsLine`, the look-back line with its "Back to Build" link, `LaneView` and
`PastLaneView`, `laneActionDone`, the lane views. It drops `Header`, its shell, its own `useCardLive` and the band.
`laneActionDone` reads `fromForYou` from the context instead of the location state.
History drops its `useOneAtATime(id, api.card)` and uses the context's `live.detail`. It needs only the summary fields
(title, lane, landed, the badge's fields), which `useCardLive` keeps current. Sessions and Tokens drop their one-off
`api.card` reads, which were there only for the back link.

### The band

`CardBand` takes the card's detail, `gone`, `reload` (for Delete card's refresh after a refused delete), the page,
`viewing` and the page's location state. The title and the strip pass that state on, as the strip does on the card
page today, so a reload of the card page or a look-back still knows it came from Home. It owns the Delete card confirm state that `Card` holds today. The badge
rule moves as it is: none in Ideas or Done, ▶ working with "Queued · 2nd" when queued, otherwise ● needs you.

**Title.** `CardTitle` loses the copy: no button, no clipboard, no "Click to copy the path" / "Copied" / "Couldn't copy
the path" line, no `data-copied`. The `<h1>` holds a `<Link>` that looks like the heading, still one line cut with
"…", and underlines on hover as the strip's links do. The hover card keeps its title, project, branch and path, its
0.3 s hover delay and its instant show on keyboard focus (the link is the focusable thing now). It still stays open
while the pointer crosses onto it, so the path can be selected by hand.

**Lane strip.** `LaneSteps` gets the card's path for its links. Past lanes link to `/cards/:id?lane=<lane>`. The
current lane links to `/cards/:id` unless the page is the lane view with no look-back. The lane being looked back at
stays an unlinked `aria-current="page"` span. Tiles' compact and non-navigable strips are unchanged.

**☰.** `CardMenu` gets `current: "history" | "sessions" | "tokens" | null`. The current item keeps its place, gets
`aria-current="page"` and closes the menu when pressed without navigating, so the open visit or session stays. Its
links carry no state: the frame remembers. Delete card opens the band's confirm row on any of the four
pages. A clean delete, or the card deleted in another tab, goes to the board as it does from the card page today. The
session count and the Tokens figure are read as today, and keep their state across page switches because the band
stays mounted.

### The band on History, Sessions and Tokens

Above 60rem the band is `position: sticky; top: 0` on these three pages, never on the lane view, whose window doesn't
scroll. It has the page's own background, stretched over `main`'s side padding so nothing shows beside it. While the
window is scrolled, `data-stuck` on the band draws a `--color-border` line under it. Below 60rem it scrolls with the
page, as the card page's band does there. The band's hover card, ☰ list and Delete card's confirm draw over whatever
scrolls under it.

`--card-band-height` is the band's measured height in pixels, set on the frame's root while one of these pages shows.
What sticks under the band offsets by it:

- History's visit list (`History.module.css` `.visits`) and the session list (`SessionList.module.css` `.list`): `top`
  becomes the band's height plus today's `--space-6`, and `max-height` loses the band's height. Their 60rem rule is
  unchanged.
- Tokens' round anchors (`id="<lane>-<n>"`, the target of History's links) get a `scroll-margin-top` of the same
  amount, so a linked round lands below the band, not under it.

Sessions' feed keeps following the window's bottom (`SessionFeed`'s `window.scrollTo`), which a sticky band doesn't
change.

### Docs

The build updates the source-of-truth docs:

- `CONCEPT.md`'s ☰, History, Sessions and Tokens bullets: they show the card's band, the title opens the card's
  current lane, and the open ☰ marks the page.
- `ARCHITECTURE.md`'s Frontend section: the card frame route.
- `DESIGN-PRINCIPLES.md`: the measured-length exception.

Its changelog entry cites `2026-11-28-card-page-top-band`, whose click-to-copy this reverses.

## Open questions

- **Q:** Below 60rem, should the band stick on History, Sessions and Tokens too? **Default:** no. It scrolls with the
  page, as the card page's band does at that width, where a wrapped band would take too much of a small window.
- **Q:** On the card's own lane view, is the title still a link (to the page you're on)? **Default:** yes. It looks and
  behaves the same everywhere. Pressing it there replaces the history entry and changes nothing.

## Alternatives considered

- **A band in each page, each with its own `useCardLive`.** Smaller routing change. But the band disappears while each
  page fetches the card again, and the ☰ count resets at every switch, so it blinks exactly where the brief says it
  mustn't.
- **The card page's frame on all four pages** (header and band fixed, the body scrolling in its own area). This needs
  no measured height. But Sessions' feed follows the window's scroll, and History's pane would become its own scroll
  column. That changes how the bodies scroll, which is out of scope.
- **The band scrolls away with the page.** Rejected in Mockup: you chose that it stays at the top.
- **Keep copying the path, or move the copy into the hover card.** Rejected in Refine.
- **Mark the ☰ button too, as the header's ☰ does.** Rejected in Refine: only the open ☰ marks the page.
- **Thread "opened from Home" through every link**: the ☰ items, History's and Sessions' redirects, and the visit and
  session lists. A reload would keep it everywhere, but there'd be more places to keep in step. You chose the frame's
  memory instead.
- **Drop the promise**, so that a detour through History, Sessions or Tokens ends "opened from Home". You chose to
  keep it.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk, in sequence.** The lead builds the `(new)` frame route in `main.tsx` and
  `pages/CardFrame.tsx`, plus `CardBand`, and the `CardTitle`, `CardMenu` and `LaneSteps` changes. It moves `Card.tsx`
  onto the frame and adds the sticky band with `--card-band-height`, which settles the outlet context's shape. Then one
  subagent moves `History.tsx`, `Sessions.tsx` and `Tokens.tsx` onto the frame: it removes the back link, heading,
  subtitle and own card reads, adds the sticky offsets in `History.module.css`, `SessionList.module.css` and
  `Tokens.module.css`, and updates those pages' tests. The lead then does the docs and the browser check against the
  Outcome.
- **Opus 5.5 lead, Sonnet 5.5 for the three pages.** The frame and the band carry the `(new)` and `(diverges)` calls.
  The page moves transcribe a settled context.
