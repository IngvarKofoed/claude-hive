# Orange hands-off lanes on the dark lane strip

Plan, Build, Check and Ship got their own color on the thin lane strip on 2026-12-01: blue in the light theme, violet
in the dark theme. In the dark theme the violet doesn't read. At a glance you can't tell which part of a card's journey
runs without you, or that a card is in one of those lanes now. The hue is the problem, not the strip's size. This
change gives the dark theme's hands-off segments the oranges the dark theme already uses: the logo's orange for the
card's own lane, the accent for lanes passed, and the comb's orange cell for lanes still to come. It's three token
values in `tokens.css`. Every place the thin strip shows already draws from those tokens, so nothing else changes.

## Outcome

**What you get:**

- In the dark theme, Plan, Build, Check and Ship on the thin lane strip are orange: bright orange for the lane the card
  is in, a deep burnt orange for lanes it has passed, and a dim brown-orange for lanes still to come.
- A card in a hands-off lane stands out by its tall bright-orange segment.
- It shows everywhere the thin strip shows: Home's In progress mini tiles, the Board's By project tiles, and the strip
  under a card's title on the phone.
- The light theme's blue strip, the grey lanes in both themes, and every other dark color look as they do today.

**How to verify:**

- Dark theme, a card in Build: on its Home mini tile, Ideas to Spec are mid grey, Plan is deep orange, Build is the tall
  bright-orange segment, Check and Ship are dim brown-orange, and Try it and Done are dark grey.
- The same card's tile on the Board's By project view, and its card page on a phone held upright (or a window narrower
  than 40rem), show the same strip under the title.
- Dark theme, a card in Spec or Try it: its tall current segment is soft white, as today, while the hands-off segments
  around it are orange.
- Switch Settings' Theme to Light: the same tiles show today's blue. By lane's phase bands and lane headers, and the
  named lane pills on the card page's top band, look as they do today in both themes.

## Key decisions

- **Only the dark values of the strip's three hands-off tokens change** (reuses). `--color-lane-hands-off-current`,
  `-past` and `-future` in `tokens.css`'s `:root[data-theme="dark"]` block. `LaneSteps`' compact branch already paints
  every hands-off segment from them, and all three places render that branch: `MiniTile`, `CardTile` and `CardBand`'s
  `PhoneBand`. So no component, CSS module or lane list changes, and the phone gets the orange with no code of its own.
- **The oranges the dark theme already uses** (reuses). Current `#f0883e`, the logo's orange (`--color-logo-accent`,
  also `--color-project-orange`); past `#c2410c`, the accent (`--color-accent`); future `#573720`, the comb's orange
  cell (`--color-comb-accent-new`). The order keeps the strip's meaning: the card's own lane brightest, lanes passed in
  the middle, lanes to come dim.
- **Written out as hex values, not `var()` to their sources** (reuses). The strip's other two trios, the greys and the
  light blues, are raw values too. The three sources each do another job (the header icon, the accent, a comb cell):
  pointed at with `var()`, a later restyle of any one of them would recolor the strip without anyone deciding it.
- **Orange shares meanings in the dark theme, on purpose** (diverges). The 2026-12-01 spec picked violet as "a hue no
  badge uses". This reverses that: the ● needs you badge is orange too, and the current shade is the orange project
  color's exact value. So a card of an orange project that needs you in Plan shows an orange left stripe, an orange
  badge and an orange strip together. You accepted this in Refine: being seen matters more than a hue of its own, and
  the badge is a labelled pill while the strip is a thin bar beside the lane's name.
- **The light theme is untouched** (reuses). Its blue was never the problem, and the brief keeps it.

## Goals

- Make the hands-off part of a card's journey, and a card that's in it now, stand out at a glance in the dark theme.
- Keep passed, current and to come readable inside the new color.

## Non-goals

- The light theme's colors.
- Which lanes count as hands off: Done stays grey.
- The card page's named lane pills on its top band.
- The Board By lane's phase bands and lane headers.
- The strip's height, gaps or layout on the tiles.
- Any other dark color: the ● needs you badge, the accent, the logo, the comb and the project palette keep their values.

## Design

### Tokens

In the dark block of `packages/frontend/src/styles/tokens.css`, the three values that follow `--color-lane-future`:

| Token | Today (dark) | New (dark) | Taken from |
| --- | --- | --- | --- |
| `--color-lane-hands-off-current` | `#bca5fa` | `#f0883e` | the logo's orange, `--color-logo-accent` |
| `--color-lane-hands-off-past` | `#8169c0` | `#c2410c` | the accent, `--color-accent` |
| `--color-lane-hands-off-future` | `#372d50` | `#573720` | the comb's orange cell, `--color-comb-accent-new` |

Their comment, "The hands-off lanes in violet", becomes one that names the oranges and where each comes from, so the
next reader sees they're borrowed on purpose. The light `:root` block, its blues and every grey stay as they are.
`styles/rules.test.ts` keeps passing: no name is added, so the dark block still defines only names the light one has.

### Why orange reads where violet didn't

The gain is in hue, not in lightness. Against a tile's `#1f1f1f`, the new current shade is a little less bright than
violet's (6.5:1 against 7.8:1), and the passed shade `#c2410c` (3.2:1) is darker than the grey passed segments beside
it (`#7a7a7a`, 3.8:1). Violet's shades were pale and close to the neutral greys around them. The oranges are saturated
and warm on a theme that is otherwise grey, so they separate from the grey lanes by hue alone. That's what the mockup
showed on real tiles.

### What stays as it is

`LaneSteps.tsx` and its `handsOff` predicate (Plan, Build, Check and Ship; Done stays grey), `LaneSteps.module.css`'s
three `data-hands-off` rules and their order after the plain status rules, the current segment's height, and
`MiniTile`, `CardTile` and `CardBand`. The strip stays `aria-hidden`, since the lane's name beside it says where the
card is.

### What else moves with it

- `styles/laneStrip.test.ts` pins the token values in both themes. Its dark expectations and its title ("blue in Light
  and violet in Dark") follow the new values. `LaneSteps.test.tsx`, which pins which segments carry `data-hands-off`,
  doesn't change.
- `CONCEPT.md`, `ARCHITECTURE.md` and `DESIGN-PRINCIPLES.md` don't name the strip's colors, so they don't change.
- The changelog entry cites `2026-12-01-hands-off-lane-strip-color`, whose Detail records violet being picked over
  orange in that card's Mockup, so the reversal can be found from there.

## Open questions

- **Q:** The phone's kept mockup, `docs/mockups/mobile-version-255764/tokens.css`, still holds the violet values.
  Should it change too? **Default:** no. It's the reference for the phone's layout and a record of what was approved
  then, and no Check round compares against it any more.

## Alternatives considered

- **Point the tokens at their sources with `var()`.** Rejected: it ties the strip to the logo, the accent and the comb,
  which can each be restyled for their own reasons (see Key decisions).
- **A brighter violet, or a taller strip.** Not taken: the brief says the hue is the problem, not the strip's size.
- **Orange in the light theme too, for one hands-off color in both themes.** Out of scope: the light theme's blue reads,
  and the brief keeps it.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Haiku 5.5.** Three hex values and a comment in `tokens.css`, the matching expectations in
  `styles/laneStrip.test.ts`, and the changelog entry. Every value is settled here and no design call is left, so it's a
  mechanical change with nothing to hand off.
