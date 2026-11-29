# Open a card from its title in For you, and from anywhere on its board tile

Two places where getting into a card means aiming for one small target. In a For you entry, the card's title looks
like a heading but does nothing; the only way in is the "Open the card" link at the end of the button row, which turns
secondary as soon as the entry has lane actions or a question. On the board, only a tile's title opens the card. This
change makes the For you title a real link (same target and same "opened from For you" memory as the existing link),
and makes a click anywhere on a board tile that isn't a control open the card. It's a page-only change in two
components, `ForYouEntry` and `CardTile`; no route, event or server guard moves.

## Outcome

**What you get:**

- In a For you entry, the card's title is a link: a click opens the card page on the lane the card is in, and
  Cmd-click or middle-click opens it in a new tab. Opened from the title, the card still takes you back to For you
  after a lane action.
- On the board, a click on any part of a tile that isn't a control opens the card, in By lane, Compact, the landed
  cards and By project. A tile shows on hover that it opens.
- Everything else behaves as today: For you's "Open the card" / "Open the chat" / "Try it" link, its lane actions,
  question and reply box, and the tile's Start, Delete, delete question and drag to Refine.

**How to verify:**

- In For you, click a card's title in an entry that has lane actions. The card page opens on the card's lane; press
  one of its lane actions (not Stop) and you're back on For you.
- Cmd-click, then middle-click, the same title. Each opens the card in a new tab, and the For you tab stays put.
- In For you, click an entry's tag, its text line, and a question's option. None of them opens the card.
- On the board, click a tile beside its badge, in By lane, in Compact, in Compact's opened landed strip and in By
  project. Each opens the card page. Hovering a tile shows the pointer and a lifted shadow, except a draggable idea
  tile in By lane, which keeps the grab cursor and gets only the shadow.
- Click a tile's Start, its Delete, the delete question's text and its Cancel, and drag an idea onto Refine. The page
  stays on the board each time, and the idea moves to Refine.

## Key decisions

- **The For you title is a React Router `Link`** (reuses). It points at `/cards/<id>` with `state={FROM_FOR_YOU}`,
  exactly as the "Open the card" link does, so the card page's back-to-For-you rule
  (`docs/specs/2026-11-28-back-to-for-you-after-a-lane-action.md`) applies unchanged. A real `<a href>` gives
  Cmd-click and middle-click for free: React Router's `Link` lets modified and non-left clicks through to the browser.
- **Only the card's title is the link** (new). The line reads "*project* · *title*"; the project name stays plain text,
  as a board tile links only the card's title. See Open questions.
- **The title looks like a link, not a heading** (extends). It keeps the entry's bold weight and takes the global `a`
  colors (`--color-link`, `--color-link-hover` on hover), with no underline, matching the board tile's title.
- **One click handler on the tile's `<article>`** (new). It calls `onOpen` unless the click started inside a control
  (`button`, `a`, `input`, `textarea`, `select`) or inside the delete question, found with
  `event.target.closest(...)`. One place decides, so a control added to the tile later is left alone by default.
  Rejected: `stopPropagation()` on every control, which a new control would have to remember.
- **The title button stays the tile's one keyboard way in** (reuses). The article gets no `role`, `tabIndex` or key
  handler: it holds buttons of its own, and a `role="button"` around buttons is invalid. Tab still lands on the title,
  and Enter opens the card as today. The whole-tile click is a larger mouse target for what the title already does.
- **Dragging needs no guard** (reuses). The browser fires no `click` after a native drag, so dragging an idea onto
  Refine never reaches the handler. A click that ends a text selection, such as copying a tile's error line, doesn't
  open the card either.
- **Hover: pointer cursor and a lifted shadow** (extends). A new token, `--shadow-tile-hover`, in `tokens.css`. A
  draggable idea tile keeps its `grab` cursor, since that's the only sign it drags; it still gets the shadow. A tile
  given no `onOpen` gets neither.
- **Tiles stay buttons, not links** (reuses). The tile keeps calling `onOpen` and the board keeps navigating in the
  same tab, as the brief puts Cmd-click on tiles out of scope. It also keeps `CardTile` renderable outside a router,
  as its tests do.

## Goals

- Open a card from For you without aiming for the link at the end of the button row.
- Open a card from the board without aiming for the tile's title.

## Non-goals

- Making the rest of a For you entry open the card: only its title does.
- Changing what For you lists, or which lane actions an entry offers.
- Making board tiles real links, so Cmd-click on a tile doesn't open a new tab.
- Changing the board's drag and drop, the delete flow, or the tile's layout.

## Design

### For you entry

In `components/ForYouEntry.tsx`, the `.title` span keeps its text but wraps the card's title in a `Link` with the
entry's card path and `FROM_FOR_YOU`. The entry already builds that target for its "Open the card" link; both links
use the same one. The project name and " · " stay outside the link. The tag, the time, the text line, `PendingCard`,
the error, the lane actions and the existing link are untouched, and none of them gets a click handler.

`ForYouEntry.module.css` gets a class for the title link: `color` and `text-decoration` as above, inheriting the
span's size and weight. The global `:focus-visible` ring applies as to any link.

A card opened in a new tab has no location state, so after a lane action it stays on the card page instead of going
to For you. That's the rule `fromForYou.ts` already states for any address that isn't a click on the entry's link:
the new tab didn't come from For you. The existing "Open the card" link behaves the same way today.

### Board tile

In `components/CardTile.tsx` the `<article>` gets an `onClick` that:

1. returns when no `onOpen` was given;
2. returns when `(event.target as Element).closest("button, a, input, textarea, select, [data-tile-keep]")` finds
   something inside the tile. The delete question's container (the `.confirm` group) carries `data-tile-keep`, so its
   text and buttons never open the card. The title is a `button`, so its own `onClick` opens the card and the tile's
   handler steps aside, with no double navigation;
3. returns when the click ended a text selection on this tile: `window.getSelection()` is non-collapsed and
   `event.currentTarget.contains(selection.anchorNode)`. Text selected elsewhere on the page never blocks a click on
   the tile;
4. otherwise calls `onOpen(card)`.

Everything else on the tile opens the card: the empty space, the badge and its "Queued · 2nd" label, the By project
lane line (its `LaneSteps` has no links on a tile), and the move error line. While the delete question shows, the
rest of the tile (its title included) still opens the card, as the title does today.

`CardTile.module.css` adds, for a tile that opens (a `data-opens` attribute set when `onOpen` is given):
`cursor: pointer`, and on `:hover` `box-shadow: var(--shadow-tile-hover)`. The existing `.tile[data-draggable]`
rule keeps `cursor: grab`, and is placed after the new rule so it still wins. The delete question's group
(`[data-tile-keep]`) resets to `cursor: default`, so its text doesn't promise a click that does nothing next to
Delete; its buttons keep their own cursor. Delete's show-on-hover is unchanged.

Since every board layout renders `CardTile` (`ProjectRow` for By lane, Compact and Compact's landed strip;
`ProjectPanel` for By project and its landed list), the one change covers all of them. The "N landed" toggles and
`AddIdea` sit outside the tiles and are untouched.

### Docs

`docs/CONCEPT.md`, The Page: the For you bullet gains that an entry's card title opens the card, and the Board bullet
that a click on a tile opens it. `docs/ARCHITECTURE.md`, Lane Actions: "set by the For you entry's link" becomes
"set by the For you entry's links (its title and its Open link)".

## Open questions

- **Q:** Should the project name in a For you entry's title line be part of the link too, for a bigger target?
  **Default:** no. The link is the card's title only, as on a board tile, and the project name stays plain context.
- **Q:** Should a draggable idea tile in By lane show the pointer cursor instead of `grab`? **Default:** keep `grab`:
  it's the only sign the tile drags, and the shadow already says it opens.
- **Q:** Should a click on a tile's move error line open the card? **Default:** yes, like the rest of the tile; a
  click that selects its text to copy doesn't.

## Alternatives considered

- **Stretched link** (the title's `::after` covering the whole tile, controls raised above it with `z-index`). No
  JavaScript, but it covers the error line so its text can't be selected, every control needs raising, and a press
  on a button inside a draggable tile doesn't start a drag in every browser. Rejected.
- **The whole tile as an `<a>`.** Gives Cmd-click, which the brief puts out of scope, and buttons inside an anchor
  are invalid HTML.
- **The whole For you entry clickable.** Settled in Refine: only the title, so a missed click near a lane action or a
  question's option never leaves the page.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Two small components and their CSS, one token, their tests and two doc lines. The
  For you and tile halves are independent but each is a few lines, so a subagent would cost more in briefing than it
  saves, and nothing here needs Opus-level interpretation: the one `(new)` handler is pinned down in Design.
