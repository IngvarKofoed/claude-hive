# Open a card from its For you title, and from anywhere on its board tile

A For you entry's card title is now a link to the card. Like the entry's Open link, it remembers For you, so a lane
action on the card takes you back (`2026-11-28-back-to-for-you`). On the board, a click anywhere on a tile that isn't
one of its controls opens the card, in By lane, Compact, the landed cards and By project. Spec:
`docs/specs/2026-11-29-open-a-card-from-its-title-in-for-you-an.md`.

## Detail
- **One click handler on the tile's `<article>`** decides, with `closest("button, a, input, textarea, select,
  [data-tile-keep]")`. A control added to the tile later is left alone by default. The delete question's group carries
  `data-tile-keep`, so its text doesn't open the card either. The title button still opens the card itself, and the
  tile's handler steps aside for it, so it navigates only once.
- **Rejected:** a stretched link (the title's `::after` over the whole tile), which covers the error line's text and
  needs every control raised above it. Also `stopPropagation()` on every control, which a new control would have to
  remember, and the tile as an `<a>`, which would put buttons inside an anchor.
- **Tiles still navigate in the same tab,** through `onOpen`. Cmd-click or middle-click on a tile doesn't open a new
  tab. Only the For you title, a real `<a href>`, does.
- **The article has no `role`, `tabIndex` or key handler.** The title button is still the tile's one keyboard way in.
- **No drag guard:** the browser fires no `click` after a native drag, so dragging an idea onto Refine never reaches
  the handler.
- **The selection guard covers only a selection inside the tile** that the click ends, such as drag-selecting the
  error line to copy it. Text selected elsewhere on the page never blocks a click on a tile. A double-click to select
  a word opens the card on its first click, since nothing is selected yet when that click lands.
- **Hover:** `cursor: pointer` and the new `--shadow-tile-hover` on `.tile[data-opens]`. `data-opens` is set only when
  `onOpen` is given. `.tile[data-draggable]` comes after the rule in the CSS, so a draggable idea in By lane keeps
  `grab` and still gets the shadow. The token isn't listed in `docs/mockups/README.md`.
- **A card opened in a new tab doesn't go back to For you** after a lane action: the new tab has no location state.
  The existing Open link already behaved that way.
- **`ship.test.ts`'s Ship lane tests now have 30 s each,** like `queue.test.ts`. Ship's test run on this card's
  squash failed: the backend suite took about 2 minutes instead of under 1, and its landings (3–4 s on a quiet
  machine) outran vitest's default 5 s. Running three backend suites at once reproduced those timeouts, and the new
  limit clears them. The preview tests also fail when two backend suites run at once, because they listen on fixed
  ports (5971–5976). One suite beside other load passes.
- **Verified in the browser** on a scratch database, with the real Hive and API on the fake session runner from
  `packages/backend/src/testing.ts`, so no Claude session ran. The Ship, question, move-error and Done cards were placed
  straight in their lanes in the scratch database. All five How-to-verify bullets were driven. For bullet 1 it pressed
  Back to Try it. A drag-selection of the error line was checked too. Not covered in the browser: keyboard focus on the
  new title link, and the hover look of a tile without `onOpen`. No board renders one, and `CardTile.test.tsx` only checks that it
  has no `data-opens`.
