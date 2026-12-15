# /hive:read card list newest first, with dates, wide enough for titles

The card list after `/hive:read` is newest first across lanes: a Done card by its last landing on main, any other card
by when it was made. Each row shows the title, the lane and a short time ("Yesterday 09:10") in place of the id. Above
40rem the list may grow past its box, up to 640px and inside the window, so New idea's long titles show whole.

## Detail
- **Revisits `hive-list-and-hive-read`:** that entry's row showed the id's first 8 characters. The id is off the row now,
  but typing an id's start still finds the card, and a pick still writes the whole id.
- **The route orders, the page doesn't:** `Hive.readableCards` adds `at` (`CardRow.createdAt`, new, read from
  `cards.created_at`, or the last `landed` event for a Done card, falling back to `createdAt`) and sorts with a stable
  sort, so equal times keep board order. `matchCards` keeps the input order among equal matches. `list_cards` and
  `projectCards` keep board order. Rejected: sorting in the page, which would make two places decide the order.
- **Rejected: dating a card in work by its last lane move or its last start.** Cards would jump as they move. The time
  says when the card was made and never changes under you; a parked card keeps its first `created_at`.
- **The panel's width:** `--card-list-room` and `--card-list-shift`, set by a layout effect in `useCardPicks` as the
  list opens and on every window resize, never as the rows change, so the list doesn't jump as you type. Rejected: a
  fixed or portalled panel that breaks out of every scrolling column (it would have to follow scrolling and the phone's
  keyboard by hand, and would lose the reveal that scrolls a list below a box into view), and CSS anchor positioning
  (nothing in the page uses it, and support on the Mac's and iPhone's browsers isn't settled).
- **Known gap:** in a box inside a column that scrolls on its own (an idea on its card page in Ideas, a phase in Make it
  phases), the list widens only to that column, since the column would clip it.
- **`components/when.ts`** now holds `hm`, `dayShort` and `sameDay`, moved unchanged from `pages/History.tsx`, beside
  `shortWhen` and `fullWhen`. Yesterday steps the local date back one day, not 24 hours, so a daylight-saving change
  doesn't move it.
- **Verified** in Chrome on a scratch database: New idea at 1440px (the list 640px, ending 24px from the window's edge,
  growing left of the form), a card's chat at 1100px (growing right over the other column), a resize while open, and the
  phone at 390px, in the dock and in New idea's sheet. **Not covered:** Safari and a real iPhone, `-webkit-line-clamp`
  on iOS, and a window narrower than the box plus the gutters.
