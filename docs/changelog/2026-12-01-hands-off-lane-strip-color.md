# Hands-off lanes in their own color on the lane strip

Plan, Build, Check and Ship are now blue (light) or violet (dark) on the thin lane strip on Home's mini tiles and By
project's tiles. The card's own lane is the strongest shade and still the taller segment, so you can see which part of
a card's journey runs without you.
Spec: `docs/specs/2026-12-01-hands-off-lanes-in-their-own-color-on-th.md`.

## Detail
- **Done is `withYou: false` but stays grey:** it's the end of the journey (picked in Mockup). So the strip's predicate,
  `handsOff` in `LaneSteps.tsx`, is local and differs from the Board By lane's `data-hands-off={!lane.withYou}`, which
  includes Done. Rejected a shared `isHandsOff()` or `LaneInfo.handsOff` for that reason.
- **Dark violet** was picked in Mockup over the hive's orange, honey and teal, compared on real tiles. The working
  badge's dark blue (`#7cc0ff`) wasn't offered: the dark strip was to have no blue.
- **No CONCEPT.md, ARCHITECTURE.md or DESIGN-PRINCIPLES.md change:** none of them describes the strip's colors, and
  this is one component's look, not a page-wide rule.
- **Unchanged:** By lane's bands and headers, and the card band's named pills (the non-compact `LaneSteps`). The greys
  of the strip come from `2026-11-27-board-by-project`; the mini tiles from `2026-11-29-in-progress-column`.
- **jsdom has no cascade,** so the colors are pinned in two halves: `LaneSteps`, `MiniTile` and `CardTile` tests check
  which segments carry `data-hands-off`, and `styles/laneStrip.test.ts` checks the token values and CSS rules,
  including that the hands-off rules come after the plain status rules they tie with in specificity.
