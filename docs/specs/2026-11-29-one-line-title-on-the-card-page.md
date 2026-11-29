# One-line title on the card page

On a card's own page the title sits in the top band beside the lane strip, and it gets only what's left after the
project label, the badge, the strip and Delete card. At 1440 wide that's about 28 characters, so most titles wrap
onto a second or third line. That makes the band taller and pushes the chat and the lane's panel down. This change
keeps the title on one line at its 24px size and cuts a title that doesn't fit with "…". The full title becomes the
first line of the hover card that already opens on the title. The band's wrapping rule stays as it is: only the
title's own wrapping goes.

## Outcome

**What you get:**

- The card page's title always takes one line, at the same size, so the band stays one row tall and the columns
  start at the same height whatever the title's length.
- A title too long for its space ends in "…", with the badge right after it.
- The whole title on hover or keyboard focus, as the first line of the box that shows the project, branch and path.

**How to verify:**

- Open a card with a long title (60 characters or more) at 1440×820. The title is one line ending in "…", at the
  same size as before, with the badge right after it. The columns start at the same height as on a card with a
  short title. A short title shows whole, with no "…".
- Hover the title: after a moment the box's first line is the whole title, above the project, the branch and the
  path. Tab to the title: the same box shows at once.
- Click the title: the box says "Copied", and pasting gives the worktree path.
- Narrow the window to 1100px: the lane strip and Delete card move to a second row, as before, and the title gets the
  first row to itself, still on one line.

## Key decisions

- **The title is cut, not wrapped** (diverges from `2026-11-28-card-page-top-band`, whose rule was "the title wraps
  and is never cut off"). One line, `white-space: nowrap` and `text-overflow: ellipsis`, still `--text-3xl`. The
  changelog entry cites that slug.
- **The cut sits on the element that holds the text** (extends `components/CardTitle.module.css`). That's the
  `<button>` when the card has a worktree, and the `h1` when it hasn't. The `h1` around the button never clips, so
  the focus ring drawn outside the button stays whole, and `.wrap` keeps `overflow: visible`, since the hover card
  hangs out of it.
- **The band's flex rules stay as they are** (reuses `.top`, `.titleGroup` and `.project` in `pages/Card.module.css`).
  Where the band wraps is decided by `.titleGroup`'s 320px basis (`--card-title-min-width`), not by the title's
  length, so `Card.module.css` doesn't change. The project label still gives way first, down to its dot, before the
  title is cut.
- **The full title is the hover card's first line, always** (extends the hover card from
  `2026-11-28-card-page-top-band`). It shows on every card, not only when the title is cut: no JavaScript measures
  the title, and the box keeps one shape as the window is resized.
- **The title line is hidden from screen readers** (new, small). The cut is visual only, so the button's (or the
  `h1`'s) accessible name is already the whole title. The box's title line has `aria-hidden="true"`, and the title's
  description stays the project, branch, path and copy line, as today.

## Goals

- Keep the band one row tall on a wide window, so the columns get the height a long title takes today.
- Lose nothing: the whole title stays one hover or one Tab away, and the copy works as before.

## Non-goals

- Titles on the board's tiles, For you entries and lane history.
- A smaller title font.
- Editing the title, or a length limit on titles when they're typed.
- Moving the lane strip, the badge or Delete card out of the band.

## Design

### The title on one line

Only `CardTitle`'s stylesheet changes the title's shape:

- **`.wrap`** gets `min-width: 0`. It's a flex item in `.titleGroup`, and with unwrapped text its automatic minimum
  would be the whole title's width, so it could never shrink. It keeps `width: fit-content` and `max-width: 100%`:
  a short title takes only its own width, so the badge still sits right after it.
- **The text** is clipped by a shared rule on the element that holds it: `display: block`, `max-width: 100%`,
  `overflow: hidden`, `white-space: nowrap`, `text-overflow: ellipsis`. With a worktree that's the button, which
  keeps `cursor: copy` and the global focus ring; without one, the `h1` itself. `overflow-wrap: anywhere` leaves the
  `h1`, which no longer wraps.
- **The badge and the queue label** keep their whole width. Both are `white-space: nowrap`, so their automatic
  minimum already stops them shrinking, and the title takes the shortfall.

In a tight band the shrinking goes in this order, all from today's rules: the project label to its dot (shrink ratio
1000000), then the title, until `.titleGroup` would fall below 320px, when the strip and Delete card wrap onto their
own row. The title's row is then the full width, and a title that still doesn't fit is cut there. Below 60rem the
page scrolls as today (`2026-11-28-card-columns-scroll`), and the title is still one line.

A one-line title is 24px × `--leading-tight` (1.3), about 31px, under Delete card's 34px compact button, so the band's
height on a wide window is that button's, as today with a short title.

### The hover card

`CardTitle` already takes `title`. The box (`role="tooltip"`) gets it as a new first line, above the project's name:

- `--weight-semibold` at the box's `--text-sm`, in the box's text color, so it reads as the box's heading;
- wrapping with `overflow-wrap: anywhere`, inside the box's existing `--popover-width` (420px) maximum;
- `aria-hidden="true"`, as above.

Nothing else in the box changes: the project, the branch and the path when the card has them, the "Click to copy
the path" line, the 0.3s delay on pointer hover, at once on keyboard focus, and "Copied" or "Couldn't copy the path"
for two seconds after a click. A card without a worktree (Ideas, Done) shows the title line too, above the project.

### Docs

A changelog entry, `docs/changelog/2026-11-29-card-title-on-one-line.md`, says the title is now cut and why, and
cites `2026-11-28-card-page-top-band` as the rule it reverses. `CardTitle`'s doc comment cites this spec next to the
earlier one. CONCEPT.md and ARCHITECTURE.md don't describe the title's wrapping, so neither changes.

## Open questions

- **Q:** Should the earlier spec, `2026-11-28-more-room-for-the-card-page-s-columns.md`, get a note that its "never
  cut off" rule is reversed? **Default:** no. Specs record the design as it was signed off, and the changelog entry
  is where the reversal is found.
- **Q:** Should the hover card's title line be set apart more, for example a rule under it? **Default:** no.
  Semibold is enough at the box's size, and it matches how the box already separates lines, by spacing alone.

## Alternatives considered

- **The title line in the hover card only when the title is cut.** It avoids repeating a short title, but needs
  JavaScript to measure the title and watch the window's width, and the box would change shape as the window is
  resized. The brief asks for it always.
- **Clamping to two lines instead of one.** Still adds a line to the band for most titles, which is what the brief
  set out to stop.
- **The native `title` attribute for the full title.** Rejected for the hover card in
  `2026-11-28-card-page-top-band` for the same reasons: it shows late, unstyled, and never on keyboard focus.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Three files on one component, `CardTitle.tsx`, its stylesheet and its test, plus the
  changelog entry. Every choice is settled here, and nothing could be handed off without the rest.
- **Check the layout in a real browser** at 1440×820 and 1100px wide, with a short and a long title. jsdom has no
  layout, so the unit test can only cover the hover card's new line.
