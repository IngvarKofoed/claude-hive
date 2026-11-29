# By project's panels share the width in balanced rows

By project's panels now share the full width: one project fills the board, two get half each, and projects that
don't fit across are spread over balanced rows of equal panels (where 3 fit, 4 show as 2 + 2 and 5 as 3 + 2). A wide
panel shows as many card columns as fit, never fewer than two. This revisits the "Panels fill the width" decision
under `2026-11-27-board-by-project`. Spec: `docs/specs/2026-11-29-by-project-columns-follow-the-number-of.md`.

## Detail
- **The first layout the page computes in JavaScript.** `usePanelsFit` in `components/panelColumns.ts` measures the
  panels' element and reads `--board-panel-min-width` and the grid's `column-gap` from it. Its state is how many
  panels fit, not the width, so a window drag re-renders the Board only at a threshold. Board turns that and the
  number of panels shown into `data-cols`, and `Board.module.css` maps each value to `--panel-cols`.
- **The count is of the panels shown, not every project.** The spec said `projects.length`, but the Projects filter
  landed on main after it was written. With a filter on, the panels on screen are the shown ones, so those are what
  `panelColumns` counts.
- **Capped at 12 panel columns** (`MAX_PANEL_COLUMNS`), one CSS rule per count. Twelve only binds in a window over
  about 5,440px. A wider one shows twelve, each a little wider. Raising the cap means adding rules to
  `Board.module.css`, and its test checks every count up to the constant.
- **Card columns are pure CSS:** `auto-fill` over `--tile-min-width`, a new token derived from
  `--board-panel-min-width` (179px today). It keeps empty tracks, so the in-progress, Ideas and landed grids line up
  and a lone card stays tile-sized. `min(…, (100% − gap) / 2)` keeps two columns in a panel squeezed under 400px.
- **Rejected:** `auto-fit` in the old rule (pure CSS, but fills rows unevenly: 4 projects as 3 + 1); an inline
  `--panel-cols` as the mockup has (breaks the no-inline-styles rule that `styles/rules.test.ts` checks); container or
  `:has()` quantity queries (the rules multiply with every count and width pair); `attr(data-cols type(<integer>))`
  (Chromium only, and the hive may be open in Safari); keeping the width in state (a re-render on every pixel of a
  drag).
- **Verified in Chromium** through Playwright, on a scratch database beside the running hive. At 1470px, 1, 2 and 3
  projects gave panel tracks of 1422px, 2 × 703px and 3 × 463.328px, with 7, 3 and 2 card tracks: the mockup's
  numbers with Layout set to New. 4 and 5 projects gave 2 + 2 and 3 + 2, with the second row's left edges equal to
  the first row's. A removal through the API went back to 2 + 2 without a reload. At 600px: one track, 2 card
  tracks, no sideways scroll. By lane looked unchanged with Compact off and on. **Not covered:** Safari and Firefox,
  and a real classic-scrollbar setup (the panels are measured inside any scrollbar, so it should only shift the
  thresholds).
