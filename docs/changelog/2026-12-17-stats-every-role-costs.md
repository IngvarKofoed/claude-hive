# Stats shows what every role costs

Stats now opens with Where the money goes: every role's turns, time, tokens, ≈ dollars and share of the hive's spend,
then each role's ≈ dollars by week or by project. The spec keeper, feedback reader, spec amender and Applying the
review count as their own roles, split from the spec writer by the label each turn already carries. The rows add up to
the hive's spend exactly, the figure Cost against catches' share already used.

## Detail

- Spec: `docs/specs/2026-12-17-stats-what-every-role-costs.md`. Builds on `2026-12-17-stats-page-for-the-check-roles`:
  the same cell, fetch and `sumCells` carry `roles`, so there's no new route, table, cache or event, and the check
  roles' figures are unchanged. A test holds each check role's own cost equal to its row in `roles`.
- **Review findings is split from the spec writer here but not on Tokens.** `rideOf` on the Tokens page counts a
  "Review findings" turn as the spec writer's own work; `spendRoleOf` gives it the Applying the review row, so Stats'
  spec writer reads lower than the Tokens pages'. The fold says so. Spec writer plus Applying the review equal the
  Tokens pages' spec writer rows.
- **The labels are matched as `turnLabel` stores them,** " · resumed after a restart" stripped, by a rider's whole name
  or the name followed by " · ". `statsView.test.ts` pins them written out by hand, so renaming one in `turnLabel` still
  has to read the old rows.
- **A spec writer session from before turns were recorded can't be split:** it has no turn labels, so it counts as one
  unrecorded turn of the spec writer, though it may have carried keeper work.
- **A role outside `SPEND_ROLES` gets its own row** after Committer, under its raw role name, so a new role (such as the
  planned manager) never drops out of the sum.
- **Shading is ten steps of a `data-share` attribute,** not a continuous mix from a per-cell custom property, which
  would need a `style` prop. The steps lay their mix over the cell's own fill as a background image, so the Total row
  keeps its tint.
- Verified in a browser on a scratch hive at desktop and phone width, light and dark, with the Projects filter on one
  project: the Developer, Spec keeper and Spec writer + Applying the review rows matched that project's Tokens pages
  token for token.
