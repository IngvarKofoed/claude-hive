# Home's comb is a quiet backdrop behind the whole window

With nothing waiting, the comb now fills the window behind everything on Home, fixed while the page scrolls, in faint
greys that fade with age, and fades out at the window's four edges. Home's header is see-through over it and fills back
in as the comb fades out under an arriving entry. Clicks on bare background still wake cells. Revisits
`empty-home-comb`, which put the comb in the list's column under the line.

## Detail
- The box is `.page`'s first child, `position: fixed; inset: 0; z-index: -1; pointer-events: none`, painted under
  Home's content by `isolation: isolate` on `.page`. A `transform`, `filter`, `backdrop-filter` or `contain` on `.page`
  or the body would pin it to that element instead of the window; `styles/combBackdrop.test.ts` guards that.
- Gone with the slot: the hidden copy of the empty line that held a leaving comb in place, `.list[data-comb]`'s stretch,
  and `--comb-min-height`. A leaving comb now only fades its box, since it never held the list's space.
- Clicks come from Home's `<main>` through the controller's `click(x, y)`, filtered by `bareBackground()`: not inside
  a link, control, label, summary, heading or `[role]`, and not the end of a text selection. The header is outside
  `<main>`, so clicks there and in its popovers never wake cells. The pointer cursor over the comb is gone, since over
  the whole window it would make the page read as one big link.
- `Header({ clear })` sets `data-clear` only when given. Home always gives it (`"false"` while solid), so only Home's
  header carries the 300 ms background and border transition; every other page renders no attribute.
- Rejected: a veiled header (the page's color at 70% with a blur), since the mockup's Clear was approved and a
  `backdrop-filter` would pin fixed descendants to the header; the comb in a layout above the routes, since only Home
  shows it; hit-testing the canvas with pointer events on, which would steal clicks from tiles and links.
- Cheaper drawing for about 8,000 cells at 2560 × 1440, against about 1,500 in the column: the canvases hold 1 pixel
  per CSS pixel whatever `devicePixelRatio` says, and a frame repaints only the cells still changing, each erased as
  its full-size tile with `destination-out` (the gaps keep a tile clear of every neighbour) and drawn again. A new
  size, `recolor()` and a tab coming back repaint it whole.
- Chrome's `closePath()` measures the whole path each call, so tracing thousands of cells into one path was quadratic:
  the busy first seconds after the comb starts ran at about 80% main-thread time. Cells are now traced without it
  (`fill()` closes each one) and from corner offsets worked out once; that brought the busy start to about 6%. The
  plan's fallback, batching growing and fading cells by quantised opacity, wasn't needed.
- Measured CPU proxy: headless Chrome at 2560 × 1440 with `deviceScaleFactor` 2, CDP `Performance.getMetrics`
  `TaskDuration` over wall time. 4.05% over the first 10 s after the comb appears (the start, when 38% of cells are
  seeded, is the busiest), 1.04% over the next 10 s, 0.05% over 10 s hidden.
- Not covered by verification: Chrome's own Task manager figure on a Retina display (GPU raster and compositing are
  outside `TaskDuration`), and the real macOS Reduce motion switch (the browser check emulated reduced motion).
- The repaint of only the changing cells was checked in the browser against a whole repaint: after 2.5 to 12 s of
  running, with and without clicks, the first readback of the live layer matched a whole repaint pixel for pixel on 8
  loads. Repeated `getImageData` readbacks in one page sometimes broke that match on the next generation; Chrome warns
  and moves a canvas that is read often off the GPU, and the app never reads its canvas back. A test that reads the
  layer more than once per page should expect that.
