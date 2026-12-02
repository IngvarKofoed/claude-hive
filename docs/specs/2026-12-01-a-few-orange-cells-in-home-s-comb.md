# A few orange cells in Home's comb

Home's comb, the Game of Life behind the page, is all faint grey. This adds a handful of faint orange cells to it,
which ties the backdrop to the logo's orange top cell without making it loud. Orange is a flag on each live cell, kept
beside its age in `combLife.ts`. A new comb starts with 12 orange cells. Each new cell takes the color of one of its
4 parents, picked at random, so the orange travels with the pattern while the pattern moves, and settles when it
settles. A few random "sparks" top it up when it runs low,
and a cap stops it at 15. The Game of Life itself (`step`, `seed`, clicks, the stall check) doesn't change. `Comb.tsx`
draws orange cells on a second color ramp, from two new tokens beside the comb's greys, in Light and in Dark.

## Outcome

**What you get:**

- A handful of faint orange cells in Home's comb, among the grey ones: usually 5 to 15 visible, and it can briefly dip
  lower. They're born at random, and they live, move, age and die by the same rules as the grey cells, so the orange
  travels with the pattern while it moves. Once the comb settles into shapes that barely change (about 10 s on a big
  window), its orange cells stay where they are at their faintest shade, as the grey ones do.
- The orange is as faint as the greys and fades with age toward the empty comb the same way, in Light and in Dark. A
  theme change recolors it. Reduce motion's still picture has a few orange cells too, and Animation Off still shows
  no comb.

**How to verify:**

- Open Home with nothing waiting, or with Animation set to Always, and watch for a minute. A handful of faint orange
  cells show among the grey, usually 5 to 15, and it can briefly dip lower. Each one fades with age like a grey cell.
  In the first seconds, while the pattern moves, new orange cells appear next to orange cells that were there. Once
  the comb settles, its orange cells stay put at their faintest shade. A click on bare background wakes only grey
  cells; one next to orange cells can get the orange moving again.
- With Home open, switch Settings' Theme between Light and Dark. The same cells stay, the orange takes the theme's
  shade, and Home's headings, the In progress column and the entries still read easily on top.
- Turn on macOS Reduce motion and reload Home. The still picture has a few orange cells.
- Measure Home on main and on this change side by side, the way the comb's earlier change was measured: main-thread
  time over the first 10 s and the next 10 s, at 2560 × 1440, each run in a fresh browser. This change costs about
  what main does, within the spread between runs. Compare with main measured the same day, never with figures from an
  earlier change, since the absolute numbers move with how busy the machine is.

## Key decisions

- **Orange is a flag beside each cell's age** (extends). `Grid.accent: Uint8Array` in `combLife.ts`: 1 for a live
  orange cell, 0 otherwise. It's set only when a cell is born and cleared when it dies. `step()`, `seed()`,
  `clickAt()`, `liveHash()` and `stalled()` stay exactly as they are. Orange is a layer over the Game of Life and
  never changes which cells live, so the rules, the speed and the stall check are untouched, as the brief asks.
- **Orange is inherited from parents, topped up by sparks below 8, and capped at 15** (new). A new comb starts with
  12 orange cells. A new cell is orange with a chance of (its orange parents) / 4, until 15 live. While fewer than 8
  live, up to 2 of a generation's grey new cells turn orange at random. These are the mockup's numbers; they gave 10
  to 14 in its runs. 8 is the threshold for the top-up and 15 is the cap, both counted over the whole grid. They
  aren't a guaranteed range: there's no hard floor, the sparks add at most 2 per generation, and none during a
  stall's 4 s. Fewer show on screen than the grid holds, because of the 2-cell margin outside the window, the edge
  fade and Home's entries. So the count on screen is usually 5 to 15 and can briefly dip lower. Orange moves only
  through births. A large comb settles within about 10 s into still lifes and slow oscillators that the stall check
  doesn't count as stuck, and then its orange settles too, usually resting at 8, where no spark fires. It moves again
  after a click near orange cells or a stall's reseed. Keeping it moving on a settled comb would take a rule that
  treats orange differently from grey, or a change to the stall check, and the brief rules out both.
- **The count is a fixed number, not a share of the cells** (new). The cap and the threshold count cells over the
  whole grid, so a 2560-wide window shows the same handful as a small one. The brief asks for a handful across the
  window, not a density.
- **Clicks wake grey cells only** (new). Orange means nothing, so a click can't ask for it. `clickAt()` is unchanged,
  and since dead cells always have their flag cleared, what it wakes is grey.
- **A second color ramp in `Comb.tsx`** (extends). Each cell has a `tone`: which ramp it's drawn on. A dying cell
  keeps its tone while it fades, as it already keeps its shade. Whole cells are still filled in one path per color,
  now with up to 2 × `RAMP_STEPS` groups. `recolor()` reads both ramps.
- **The tokens are named by role: `--color-comb-accent-new` and `--color-comb-accent-old`** (reuses). They sit next
  to `--color-comb-new` and `--color-comb-old` in the light `:root` and the dark block, and follow the logo's own
  `--color-logo-accent`. Missing or unreadable accent tokens draw orange cells on the grey ramp, so the pattern never
  has holes.
- **The still picture always has orange** (extends). `stillPattern()` runs the same orange rules as the moving comb,
  then tops the result up to 8 orange cells among its live cells, so Reduce motion never shows an all-grey picture.
- **Random draws stay injected** (reuses). The new functions take the caller's `random`, like `seed()` and
  `clickAt()`, so the rules module stays free of the DOM and of timers, and tests stay deterministic.

## Goals

- A handful of faint orange cells in Home's comb that move with the pattern: usually 5 to 15 visible, and it can
  briefly dip lower.
- As faint as the greys and fading the same way, in both themes, with nothing that reads as a ● needs you badge, even
  behind entries under Always.
- No more CPU than the comb uses today.

## Non-goals

- Changing the Game of Life rules, speed or cell size.
- Other colors, or a color per project.
- A setting to turn the orange on or off.
- Orange as a signal: it isn't tied to cards, projects or anything waiting for you.
- Orange anywhere but Home's comb: the activity line, the logo and other pages stay as they are.

## Design

### The rules (`components/combLife.ts`)

`Grid` gains `accent: Uint8Array`, allocated in `createGrid()`. The module keeps one invariant: `accent[i]` is 1 only
where `ages[i] > 0`. New constants sit with the others: `ACCENT_START = 12`, `ACCENT_LOW = 8`, `ACCENT_MAX = 15` and
`ACCENT_SPARKS = 2`.

There are two new pure functions:

- **`spark(grid, cells, upTo, most, random)`** turns up to `most` of `cells` orange, skipping cells that are already
  orange, and picks them at random from the pool. It stops once `upTo` orange cells live in the whole grid. It returns
  the cells it turned.
- **`tintBirths(grid, result, random)`** runs right after `step()`, using its `StepResult`. In order:
  1. It counts each birth's orange parents from `accent`, which `step()` didn't touch, so it still holds the last
     generation's colors. A birth has exactly 4 live parents, so the count is 0 to 4.
  2. It clears `accent` for every death.
  3. It takes the births that have at least one orange parent, in random order, so the cap doesn't favor the top of
     the window. Each one turns orange with a chance of (orange parents) / 4, until `ACCENT_MAX` live.
  4. It calls `spark(grid, births, ACCENT_LOW, ACCENT_SPARKS, random)`.

Where the existing functions meet it:

- **Every `seed()`** is followed by `spark(grid, births, ACCENT_START, ACCENT_START, random)`: the first seeding, and
  the reseed after a stall. So a reseeded comb tops back up to 12 orange cells, counting any that survived the stall.
- **`resizeGrid()`** copies `accent` along with `ages`. Orange cells that fall off a smaller grid are gone, and the
  sparks bring the count back up within a few generations.
- **`clickAt()`** is unchanged. It only wakes cells with age 0, and those always have a cleared flag.
- **`stillPattern()`** runs the same rules: `seed` then `spark`, and `step` then `tintBirths` on each generation. At
  the end it calls `spark` over its live cells, up to `ACCENT_LOW`. A still life has no births to inherit from, so
  without that last step its picture could show no orange at all.

### Drawing (`components/Comb.tsx`)

- **`readTokens()`** builds a second ramp, `accentRamp`, with `colorRamp()` from `--color-comb-accent-new` and
  `--color-comb-accent-old`. If either token is missing or unreadable, it falls back to the grey ramp.
- **A per-cell `tone`** (`Uint8Array`, 0 for grey and 1 for orange) sits next to `fromShade` and `toShade`. `settle()`
  sets it from `grid.accent`. `retarget()` sets it whenever it starts a change for a live cell, and leaves a dying
  cell's tone alone, so the cell fades out in its own color.
- **`groups()`** returns 2 × `RAMP_STEPS` lists, grey first and then orange. `paintCell()` and `paintWhole()` pick
  each cell's ramp by its tone. A partial cell is still drawn one by one.
- **`onGeneration()`** calls `tintBirths` right after `step`. The first seeding and the stall's reseed call `spark`
  after `seed`. `recolor()` takes `accentRamp` along with `cell` and `ramp`.

A cell that dies orange and is born grey again while it's still fading out switches ramps at its rebirth, so its
color jumps mid-fade. At this faintness the jump doesn't show, and blending between two ramps isn't worth the code.

### Tokens (`styles/tokens.css`)

Two new tokens go in the comb's block, with a comment that says what they are: an orange cell just born, and one 5
generations old, as faint as the greys and fading the same way. The values were approved in Mockup:

| Token | Light | Dark |
| --- | --- | --- |
| `--color-comb-accent-new` | `#f0c6a6` | `#573720` |
| `--color-comb-accent-old` | `#eddccd` | `#33281f` |

Both names are defined in the light `:root`, so `styles/rules.test.ts` accepts the dark block's values.

### Cost

Per generation, the work added is `tintBirths`: about 6 reads for each birth, plus one scan of the flags to count
them. That's small beside `step()`'s 6 reads for every cell. Per frame, it adds at most a couple of `fill()` calls for
the few orange groups that aren't empty. The empty comb, the frame loop and the repaint of only the changing cells
work as they do today.

### Docs

- **CONCEPT.md**, The Page, Home: the comb is "a honeycomb of faint grey cells, a few of them orange".
- **ARCHITECTURE.md**, The comb: the rules bullet gains the orange flag, its numbers, and the fact that clicks wake
  grey cells. The drawing bullet gains the second ramp.
- **A changelog entry**, `docs/changelog/2026-12-01-home-comb-orange-cells.md`. It cites
  `docs/specs/2026-11-30-empty-home-animation.md` and `docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md` for
  the comb it builds on.

## Open questions

- **Q:** Should the number of orange cells grow with the window, say one per so many cells? **Default:** no, a fixed
  top-up threshold of 8 and cap of 15. The brief asks for a handful across the window, and a big window with 40 orange cells would start to read
  as a pattern of its own.
- **Q:** Should a resize that drops orange cells off the grid top the count up at once? **Default:** no. The next
  generations' sparks bring it back above 8 within a few seconds, and a resize already rebuilds the picture.

## Alternatives considered

- **Orange stays where it's born, and nothing inherits it** (the mockup's "Stays put"). Rejected in Mockup: you
  picked With the pattern.
- **Fainter or stronger shades.** The mockup offered both. You picked Faint, the values above.
- **Orange as a share of the live cells.** The count would swing with the window's size and the population, while
  the brief asks for a steady handful.
- **The mockup's token names, `--color-comb-orange-new` and `--color-comb-orange-old`.** Rejected, because
  DESIGN-PRINCIPLES names tokens by role, not by look. The project palette is its one exception, and the comb isn't
  part of it. "Accent" is already the logo's word for its orange.
- **Folding the orange into `step()` and `seed()`, as the mockup's script did.** That would change the Game of Life's
  own functions and their tests. A separate layer leaves them as they are and keeps the rules out of scope.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Three source files on one code path (`combLife.ts`, `Comb.tsx`, `tokens.css`), plus
  their tests and the docs. Every number and rule is settled here, and the drawing change follows the existing ramp
  code. A second agent would only need the first one's context.

## Amendments

- 2026-12-01: The CPU check in How to verify compares this change with main measured side by side, and no longer names 4% and 1%. Those were the earlier change's figures, and main itself measures 7–8% and 1.4–2.7% on the same machine today.
- 2026-12-02: The summary, What you get, the first How-to-verify bullet and the inheritance Key decision now say the orange travels with the pattern only while it moves, and settles at its faintest shade once the comb settles. The build showed a big comb settling within about 10 s with no stall reseed, and the person chose to keep it as built.
