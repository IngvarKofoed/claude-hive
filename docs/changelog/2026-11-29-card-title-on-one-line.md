# Card page's title kept to one line, cut with "…"

The card page's title is one line at 24px, cut with "…", so the band stays one row and the columns start at the same
height whatever the title. The whole title is the first line of the title's hover card, on every card. Reverses the
"the title wraps and is never cut off" rule from `2026-11-28-card-page-top-band`.
Spec: `docs/specs/2026-11-29-one-line-title-on-the-card-page.md`.

## Detail
- Rejected: the title line in the hover card only when the title is cut (needs JavaScript to measure it, and the box
  changes shape as the window is resized); a two-line clamp (still adds a line for most titles); the native `title`
  attribute (shows late, unstyled, never on keyboard focus).
- `.wrap` needs `min-width: 0`: unwrapped text otherwise sets the flex item's automatic minimum to the whole title,
  and it could never shrink.
- The cut (`.line`: block, nowrap, ellipsis, overflow hidden) sits on the button, not the `h1`, so the focus ring drawn
  outside the button isn't clipped. Without a worktree (Ideas, Done) it sits on the `h1`, which has no button.
- The hover card's title line is `aria-hidden`, so the title's accessible name and description are unchanged.
- `pages/Card.module.css` is untouched: where the band wraps is still decided by `.titleGroup`'s 320px basis.
- Measured in Chromium at 1440×820, Plan cards with a worktree and an Ideas card:
  - a 73-character title: button 322px wide showing 834px of text, `nowrap`, `ellipsis`, 24px; `h1` 31.2px tall
    (one line); descenders not clipped;
  - "Bigger font": 124px, scrollWidth equal to clientWidth, whole;
  - the badge starts 12px (`--space-5`) after the title, on the same row, on both;
  - the columns' top is 118.5px on both, and the band is 33.5px tall;
  - hover: hidden at once, visible after 450ms, first line the whole title (semibold, wrapping inside the 420px box)
    above the project, branch, path and copy line; the Ideas card shows the title line above the project, with no copy
    line;
  - Tab: visible at once; the 2px focus ring at 2px offset is whole, and no ancestor of the button clips;
  - click: "Copied", the clipboard holds the worktree path, and the line resets after 2s;
  - console: no errors or warnings.
- At 1100px wide: the strip and Delete card move to a second row (its top 110px, the title group's bottom 100px), the
  title group takes the full 1052px, and a 131-character title is cut there on one line (923px of 1462px), with the
  badge at the row's end. A 73-character title fits whole on that row.
- Not checked: Safari, Firefox, a real screen reader.
