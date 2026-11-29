# Countdowns to each reset in the header's usage meter

The header meter now shows how long until each window resets, after its percentage: `· 4h 41m`, `· 6d`. It does so on
every view, from the same arithmetic as the Usage page, so the two can't disagree. Below 1,408px the countdowns drop
out and the meter is as it was.
Builds on `usage-meter`. Spec: `docs/specs/2026-11-29-reset-times-in-the-header-s-usage-meter.md`.

## Detail
- Rejected a ResizeObserver that measures the header: it's a new layout pattern in this code base, and it needs a guard
  against a hide-fit-show loop.
- Rejected a container query on a meter slot: it needs inline-size containment and a written-out minimum width for the
  meter, which depends on font rendering and so is fragile.
- The 88rem (1,408px) figure comes from measuring the header: its content is 1,105px today, about 1,236px with
  `23h 59m` shown twice, and about 1,400px with a filter label at its 200px cap, a `-dirty` version and a two-digit
  For you count. 85rem would cover the countdowns and a capped label, but not all three.
- The breakpoint follows the window's width, not Board's Compact switch: the header doesn't know Compact, so a
  full-width 13" window still shows the countdowns.
- A reset that has passed shows `now` until the next read, up to 5 minutes later.
- The countdown is visual only: the `aria-label` and the tooltip are unchanged.
- Verified in a browser at 1440px, 1409px and 1400px against the real `/usage` read and a mocked one: the numbers
  match the Usage page, the countdown ticks down without a reload, and the header stays one row (53px). Not
  covered: a header with a filter label at its cap, a two-digit For you count and a `-dirty` version together, at
  1409px, so the 1,400px estimate in this entry is calculated, not seen. Other browsers weren't tried.
