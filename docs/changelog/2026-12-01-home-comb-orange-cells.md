# A few orange cells in Home's comb

Home's comb now has a handful of faint orange cells among the grey, tying the backdrop to the logo's orange top cell.
They travel with the pattern (a new cell inherits orange from its parents) and fade with age like the greys, in Light
and Dark, and Reduce motion's still picture has some too. The Game of Life itself is unchanged. Builds on
`home-comb-backdrop` (`docs/specs/2026-11-30-empty-home-animation.md`, `docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md`).

## Detail
- Rejected: orange that stays where it is born ("Stays put"); orange as a share of the live cells (the count would
  swing with window size); the mockup's `--color-comb-orange-*` token names (tokens are named by role, so
  `--color-comb-accent-new` and `-old`); folding orange into `step()` and `seed()` (it stays a separate layer, so the
  Game of Life and its tests are untouched).
- 5 to 15 is not a guaranteed range: there is no hard floor, sparks add at most 2 a generation and none during a
  stall's 4 s, and some cells sit in the margin, the edge fade or behind entries.
- A cell that dies orange and is reborn grey while still fading switches ramps at its rebirth, so its color jumps
  mid-fade. At this faintness it doesn't show.
- A resize that shrinks the grid drops the orange cells that fall off it; later sparks top the count back up.
- `tintBirths` counts a birth's orange parents from the flags alone, with no copy of the old ages: `step()` leaves the
  flags as the generation before had them, set only on cells alive then, so an orange neighbour of a birth is a parent
  (one that died this generation included) and a cell born now is never orange yet. Code that sets a flag on a dead
  cell would break that count.
- Observed in the 300-generation simulation test (2560 x 1440 grid, three seeds, reseeds included): seed 21 min 10,
  300/300 generations at 5 or more; seed 22 min 7, 300/300; seed 23 min 10, 300/300. The test asserts at least 85%.
- The still picture's last top-up (to 8 among its live cells) matters mostly on small grids: on 8 × 8, seeds 3 and 4
  end their runs with 7 orange; the test covers them.
- Once the comb settles (about 10 s at 2560 × 1440), its orange sits still. Most of the pattern is then still lifes
  and slow oscillators (about 25 of 2,000 visible cells change in 5 s). The orange cells sit in those still lifes at
  their oldest shade, and the count rests at 8, the spark threshold, so no spark or inheritance adds more. In the
  browser: 8 to 9 whole orange cells on screen over two minutes, and no new ones apart from one oscillator's cell
  blinking. New orange cells next to orange ones were seen in the first seconds. By the rules they can also come
  after a click near orange cells or a stall's reseed, which wasn't watched for. Making it move all the time would need a rule the spec doesn't have, such as sparks that
  don't wait for the count to drop.
- At age 5, an orange cell in Light (`#eddccd` on the empty comb's `#efeee9`) is barely there. Reduce motion's still
  picture is mostly old cells, so its orange (6 on screen in the browser check) is the faintest of all.
- CPU, measured as `home-comb-backdrop` did: headless Chrome 158 at 2560 × 1440, `deviceScaleFactor` 2, CDP
  `TaskDuration` over wall time. Each run used a fresh browser context, alternating between this change and the build
  before it, both served by the same backend. Before: 8.29 / 2.60, 7.99 / 1.39 and 7.05 / 2.72% over the first and
  next 10 s. With orange: 8.37 / 2.66, 7.97 / 2.62 and 8.30 / 2.50%. The difference is within the spread between
  runs. Both builds measured above the 4.05 / 1.04% recorded earlier, on the same machine at a busier moment. A page
  that had read its canvas back with `getImageData` measured higher still (Chrome moves such a canvas off the GPU),
  so a measurement needs a context that hasn't done that.
- Not covered by verification: the real macOS Reduce motion switch (emulated with `prefers-reduced-motion`), orange
  behind Home's entries under Always (the scratch hive had nothing waiting), and Chrome's Task manager figure on a
  Retina display.
