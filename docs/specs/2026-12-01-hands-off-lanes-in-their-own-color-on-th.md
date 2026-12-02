# Hands-off lanes in their own color on the lane strip

The thin lane strip on Home's In progress mini tiles and the Board's By project tiles draws every lane in the same
greys, so you can't tell at a glance which part of a card's journey runs without you, or whether the card is in one of
those lanes now. Plan, Build, Check and Ship get their own color on that strip: blue in the light theme, from the
▶ working badge's family, and violet in the dark theme, as picked in Mockup. The lanes come from `LANES`' `withYou`,
the colors from three new tokens, and the change lives entirely in `LaneSteps`' compact strip and `tokens.css`.

## Outcome

**What you get:**

- On Home's mini tiles and the Board's By project tiles, the Plan, Build, Check and Ship segments of the strip are
  blue in the light theme and violet in the dark theme, both for lanes still to come and for lanes already passed.
- A card in one of those lanes has its taller current segment in the color's strongest shade, so it still reads as the
  card's own lane.
- Ideas, Refine, Mockup, Spec, Try it and Done look exactly as they do today, in both themes.

**How to verify:**

- Light theme, a card in Build: on its Home mini tile, Ideas to Spec are dark grey, Plan is mid blue, Build is the
  tall dark-blue segment, Check and Ship are pale blue, and Try it and Done are light grey.
- Switch Settings' Theme to Dark: the same tile shows violet where it showed blue (dim for Check and Ship, mid for
  Plan, light and tall for Build), and every other segment is as before.
- A card in Spec or Try it: its tall current segment is near-black in light and soft white in dark, as today, while
  the hands-off segments around it carry the color.
- The Board's By project tiles show the same strip. By lane's bands and headers and the card page's named lane pills
  look as they do today.

## Key decisions

- **Which lanes take the color** (extends). A lane is hands off on the strip when `!lane.withYou && lane.id !== "done"`,
  read from `LANES` in `@hive/shared`. Done is `withYou: false` too, but stays grey, as picked in Mockup: it's the end
  of the journey, not work the hive does. No new list, and no new field on `LaneInfo`.
- **The check lives in `LaneSteps`' compact branch** (extends). Each segment gets `data-hands-off` beside its existing
  `data-status`, the same attribute name the Board's cells and lane headers already carry. The named pills (`.step`) on
  the card's band don't get it.
- **Three new tokens, a light and a dark value each** (extends). `--color-lane-hands-off-past`, `-current` and
  `-future` sit next to today's `--color-lane-past`, `-current` and `-future`, with raw values like that trio. They're
  named by role, so a restyle changes values only.
- **Light is the working badge's blue family** (reuses). The current shade is `#1849a9`, the badge's own text blue;
  past and future are a mid and a pale step of the same hue. The values are written out, not
  `var(--color-working-text)`, since past and future have no existing token to point at and the trio reads as one set.
- **Dark is violet** (new). `#bca5fa`, `#8169c0` and `#372d50`: a hue no badge uses, picked from four versions on real
  tiles (the hive's orange, honey, violet, teal). It's the first violet in the dark palette apart from the purple
  project color, which only ever shows as a tile's left stripe or a dot, away from the strip.
- **The current lane stands out by height and shade** (reuses). The current segment keeps today's taller
  `--lane-strip-height-current`; in a hands-off lane it takes the set's strongest shade instead of
  `--color-lane-current`.

## Goals

- See at a glance which lanes on a card's journey run without you, and whether the card is in one now.
- Keep the strip's existing meaning (passed, current, to come) readable inside the hands-off color.
- Keep the change inside the design-token rules: role-named tokens in `tokens.css`, a dark value for each light one.

## Non-goals

- Changing which lanes are hands off.
- The Board By lane's phase bands and lane headers, which already mark hands-off lanes.
- The card page's named lane pills on the card's top band.
- The strip's shape, sizes or the tiles' layout.
- Changing any existing color in either theme.

## Design

### Which lanes

`LaneSteps.tsx` adds one module-level predicate next to `MARKER`:

```ts
/** Plan, Build, Check and Ship: the lanes that run without you. Done is withYou: false too, but stays grey. */
const handsOff = (lane: LaneInfo) => !lane.withYou && lane.id !== "done";
```

It's local to the strip on purpose. The Board's `data-hands-off={!lane.withYou}` on By lane's cells and headers covers
Done too, which gives Done's column the hands-off surface; that stays as it is, so a shared helper would have to carry
two meanings or change the Board, which is out of scope.

### The strip

The compact branch's segment becomes:

```tsx
<li key={lane.id} className={styles.segment} data-status={…as today…} data-hands-off={handsOff(lane) || undefined} />
```

`LaneSteps.module.css` adds three rules after the existing `.segment` ones. Each is at least as specific as the rule it
replaces and comes later, so it wins in both themes; the current segment keeps its height from
`.segment[data-status="current"]`:

```css
.segment[data-hands-off] { background: var(--color-lane-hands-off-future); }
.segment[data-hands-off][data-status="past"] { background: var(--color-lane-hands-off-past); }
.segment[data-hands-off][data-status="current"] { background: var(--color-lane-hands-off-current); }
```

The strip stays `aria-hidden`: the lane's name beside it on both tiles already says where the card is, so the color
needs no words. `MiniTile` and `CardTile` need no change; both render `<LaneSteps current={card.lane} compact />`.

### Tokens

In `tokens.css`, after `--color-lane-future` in the light `:root` and after the dark block's `--color-lane-future`,
with a comment naming the lanes:

| Token | Light | Dark |
| --- | --- | --- |
| `--color-lane-hands-off-future` | `#d0ddf6` | `#372d50` |
| `--color-lane-hands-off-past` | `#5f84cf` | `#8169c0` |
| `--color-lane-hands-off-current` | `#1849a9` | `#bca5fa` |

The dark block defines only names the light block has, so `styles/rules.test.ts` keeps passing. The existing comment
"The lane strip on a By project card" becomes "The thin lane strip on Home's mini tiles and By project's tiles", since
it has served both since the In progress column landed.

## Open questions

- **Q:** Should `CONCEPT.md` or `DESIGN-PRINCIPLES.md` mention the strip's hands-off color? **Default:** no. Neither
  describes the strip's colors today, and this is a visual detail of one component, not a page-wide rule; the
  changelog entry records it.

## Alternatives considered

- **A shared `isHandsOff()` in `@hive/shared`, or a `handsOff` field on `LaneInfo`.** Rejected: the brief reads
  `withYou`, and By lane's cells use plain `!withYou` with Done included, so one shared name would mean two things.
- **Done in the hands-off color.** Compared in Mockup and rejected: Done stays grey.
- **The hive's orange, honey or teal in dark.** Compared side by side on real tiles in Mockup; orange was picked first,
  then violet replaced it.
- **The working badge's dark-theme blue (`#7cc0ff`) in dark.** Not offered: the person wanted the dark theme's strip
  without blue.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Three files on one code path (`LaneSteps.tsx`, `LaneSteps.module.css`, `tokens.css`)
  plus a test and the changelog entry, with every value settled here. There's no chunk to hand off and no design call
  left to interpret, so Opus would only cost more.
