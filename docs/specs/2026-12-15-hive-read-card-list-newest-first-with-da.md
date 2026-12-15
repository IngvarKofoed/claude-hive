# /hive:read card list: newest first, with dates, room for titles

The card list that opens after `/hive:read` lists cards in board order (by lane, oldest first, Done last), shows no
dates, and is exactly as wide as its box, so in New idea (420px) long titles end in "…". This change lists the cards
newest first whatever their lane, a Done card by when it landed on main and any other card by when it was made, and
shows that time on each row in place of the id. Above the phone width, the list may grow past its box's edges, up to
640px and inside the window, so long titles show whole. The server sends each card's time and the new order; the page
formats the time and widens the panel from a measured room.

## Outcome

**What you get:**

- The card list after `/hive:read` is newest first: Done cards by when they landed, every other card by when it was
  made, mixed together.
- Each row shows the title, the lane and a short time ("14:32", "Yesterday 09:10", "12 Dec 16:05", "28 Nov 2025 16:05").
  The id is no longer shown, and a pick still writes it.
- In New idea, and any box narrower than 640px, the list sticks out past the box, up to 640px, and stays inside the
  window, so long titles show whole.
- On the phone, each title gets its own line (up to two), with the lane and time under it.

**How to verify:**

- Open New idea, pick a project with cards, and type `/hive:read ` in the idea: the list is wider than the form, grows
  to the left of it, stays inside the window, and shows long titles whole, with no id on any row.
- Its first row is the newest card: one made today shows only its clock time, a card that landed yesterday shows
  "Yesterday" and the time, and a Done card and an Ideas card sit by date between each other, not by lane.
- Type a word several titles start with: those come first, newest first among them. Pick one: the card's id is written
  after `/hive:read`, as before.
- In a card's chat on a window about 1100px wide, the list grows past the reply box to 640px. On a window narrower than
  40rem (or an iPhone), the list is as wide as the box, and each title wraps under itself with the lane and time below.

## Key decisions

- **The server orders the list** (extends). `Hive.readableCards` sorts the cards newest first by a new `at` field and
  answers in that order. The page's `matchCards` already keeps the input order between equal matches, so "newest first
  among equal matches" needs no page change. `projectCards`, and so `list_cards`, keep board order.
- **When a card is from** (extends). A Done card's `at` is the time of its last `landed` event; every other card's is
  `cards.created_at`, which every card already has and nothing ever changes (Park keeps it). It reaches the code as a
  new `CardRow.createdAt`. A Done card with no `landed` event falls back to `createdAt`. Sent as an ISO time; the page
  formats it in local time.
- **The time reads like History's** (reuses). The same 24-hour clock and "12 Dec" day as `pages/History.tsx`'s `hm` and
  `dayShort`. Those helpers move, unchanged, into `components/when.ts`, beside the new `shortWhen`, and History imports
  them from there.
- **The id leaves the row, not the match** (diverges). It reverses the earlier spec's "first 8 characters of the id,
  muted" (`2026-12-15-hive-list-and-hive-read-in-every-chat`). Typing an id's start still finds the card, and a pick
  still writes the whole id.
- **The panel widens from a measured room** (extends). Only the card list, and only above 40rem. Its width is
  `max(box width, min(--card-list-max-width, room))`, and code sets the room and a left shift as two custom properties
  with `style.setProperty`, as the lifted copy on Home does. The panel stays absolute in the box's wrapper, so opening
  above or below, the reveal and scrolling are unchanged. The @ list and the `/` list keep their width.
- **The width doesn't follow the rows** (new). The list is as wide as the room allows from the moment it opens, so it
  doesn't jump as you type and the matches change.
- **Phone rows wrap** (new). Under 40rem a row puts the title on its own line, up to two lines, and the lane and time
  under it. Nothing is measured on the phone.

## Goals

- Find a recent card at the top of the list without typing.
- See when each card is from, at a glance.
- Read long titles whole in every box above the phone width.

## Non-goals

- `list_cards`' order and text, as sessions see them.
- Making New idea or any other box wider.
- The `/` list and the @ list.
- How a typed word matches a card, beyond the order of equal matches.
- Cards from other projects or the bin.

## Design

### The route

`ReadableCards` in `shared/commands.ts` becomes `{ cards: { id, title, lane, at }[] }`, `at` an ISO time.
`Hive.readableCards(source)` keeps its selection (`projectCards`, without the asking card), adds `at` to each card as
above, and sorts newest first by it. The sort is stable, so equal times keep board order. The two
`…/readable-cards` routes are unchanged otherwise.

`CardRow` gains `createdAt: string`, read in `toCard` from `created_at`. `insertCard` leaves it out of its input, as it
does `waitingSince`, since it writes the column itself.

### Each row

`CardList` in `components/ui/CardPicks.tsx` draws, left to right:

- **The title**, its matched letters in bold as today, taking what's left. The row carries the whole title as its
  `title`, for one still cut at 640px.
- **The lane**, as today.
- **The time**, a `<time dateTime={at}>`, muted, right-aligned in a column at least `--card-list-time-width` wide, so
  the lanes line up. Its `title` is the full date: "Landed on main 12 Dec 2026, 16:05" for a Done card, "Made 12 Dec
  2026, 16:05" for any other.

The id span goes. `shortWhen(at, now)` in `components/when.ts` is pure:

| When | Shows |
| --- | --- |
| Today | `14:32` |
| Yesterday | `Yesterday 09:10` |
| Earlier this year | `12 Dec 16:05` |
| Another year | `28 Nov 2025 16:05` |

Today and yesterday are local calendar days, and `now` is read when the list draws.

### The width

Above 40rem the card list's panel gets a `data-wide` attribute, styled in `CardPicks.module.css`:

```css
.panel[data-wide] {
  right: auto;
  left: calc(-1 * var(--card-list-shift, 0px));
  width: max(100%, min(var(--card-list-max-width), var(--card-list-room, 100%)));
}
```

`100%` is the box's wrapper, so a box wider than 640px keeps its width. When the list opens, and on window resizes
while it's open, a layout effect in `useCardPicks`:

1. finds the room: the window less `--space-8` on each side, narrowed to the nearest ancestor of the box whose overflow
   isn't `visible`, since that ancestor would clip the panel. It sets the room's width as `--card-list-room`.
2. measures the panel and sets `--card-list-shift`: how far it must move left to end inside the room, never so far that
   it starts before the room's left edge.

In New idea, which sits at the header's right edge, this grows the list to the left of the form. In a card's chat the
list grows right, over the gap and the right column. In a box inside a column that scrolls on its own (an idea on its
card page in Ideas, a phase in Make it phases), the list widens only as far as that column.

New tokens in `tokens.css`: `--card-list-max-width: 640px` and `--card-list-time-width`, wide enough for "Yesterday
09:10" in `--text-xs`.

### The phone

Under 40rem nothing is measured and `data-wide` isn't set, so the panel keeps today's place: in the flow under the box,
or across the dock. A row becomes a two-row grid: the title across the top, up to two lines and then "…", and the lane
and time under it, the time left-aligned. The list's phone height grows so about four such rows show before it scrolls.

### Docs updated in the same change

- `docs/CONCEPT.md`, The Page's Card bullet: `/hive:read`'s list is newest first, each card with when it was made or
  landed.
- `docs/architecture/frontend.md`, the card list bullet: the order comes from the route, a row is title, lane and time,
  and the panel's wide mode. `docs/architecture/api.md`: the two routes' answer gains `at`, newest first.
- `docs/DESIGN-PRINCIPLES.md`, Look, the measured-length bullet: the card list's `--card-list-room` and
  `--card-list-shift`.
- `docs/changelog/2026-12-15-hive-read-card-list-newest-first.md`, citing `hive-list-and-hive-read` for the id it
  takes off the row.

## Open questions

- **Q:** In a box inside a column that scrolls on its own (an idea on its card page in Ideas, Make it phases), should
  the list break out of the column too? **Default:** no. Breaking out means placing the list over the whole window by
  hand, following every scroll and the keyboard, for a case that only shows on narrower windows.
- **Q:** A card that was parked and started again: is it from when it was first made, or when it started again?
  **Default:** when it was first made. It's the same card, and `created_at` already says so.

## Alternatives considered

- **Dating a card in work by its last lane move, or by when it last started.** Cards in work would rise, but the
  person chose "Landed, else made" in Refine: the time says when the card was made and never changes under you.
- **Sorting in the page.** Just as short, but the route has always answered in the list's order, and one place
  deciding it keeps `matchCards` a plain filter.
- **A fixed or portalled panel**, so the list breaks out of any scrolling column. Rejected: it would have to follow
  scrolling and the phone keyboard by hand, and would lose the reveal that scrolls a list below a box into view.
- **CSS anchor positioning.** Rejected: nothing in the page uses it yet, and support across the Mac's and iPhone's
  browsers isn't settled.
- **Widening New idea.** Out of scope: the person wanted the form to stay as it is.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead first adds `at` to `ReadableCards`. Then, in parallel: a subagent
  does the backend (`CardRow.createdAt`, `readableCards`' `at` and order, its tests in `hive`'s test suite, and the
  `api.md` lines), while the lead builds the page side (`components/when.ts`, `CardPicks.tsx` and its CSS, the tokens,
  the tests) and the other docs.
- **Opus 5.5 lead, Sonnet 5.5 for the backend.** The backend is settled by the spec. The measured room and shift are
  where judgment is needed.
