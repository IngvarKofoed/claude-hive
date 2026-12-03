# Orange hands-off lanes on the dark lane strip

In the dark theme, Plan, Build, Check and Ship on the thin lane strip are now orange in place of violet, which didn't
read: the card's own lane is the logo's orange, lanes passed the accent, lanes still to come the comb's orange cell.
The light theme's blue is unchanged.
Spec: `docs/specs/2026-12-03-orange-hands-off-lanes-on-the-dark-lane.md`.

## Detail
- **Reverses the dark violet** picked in `2026-12-01-hands-off-lane-strip-color`. Its Detail records violet being chosen
  over the hive's orange, honey and teal, so this reversal is deliberate.
- **Orange now shares meanings in the dark theme.** The ● needs you badge is orange too, and the current shade is the
  orange project color's exact value. A card of an orange project that needs you in Plan shows an orange stripe, badge
  and strip together. Accepted in Refine.
- **Copied as hex, not `var()`.** The three sources (`--color-logo-accent`, `--color-accent`, `--color-comb-accent-new`)
  each do another job, so a restyle of any of them won't recolor the strip.
- **The phone's kept mockup** `docs/mockups/mobile-version-255764/tokens.css` keeps the violet values on purpose, as a
  record of what was approved.
- **Contrast:** the dark current shade is a little less contrasty than violet's (6.5:1 against 7.8:1 on `#1f1f1f`), and
  the past shade (3.2:1) is darker than the grey passed segments (3.8:1). The gain is in hue.
- **jsdom can't check the painted color,** so it was checked in Chrome on a scratch hive, with cards in Spec, Build
  and Ship: Home's mini tiles, By project's tiles and the phone band paint the three oranges in Dark, and Light keeps
  its blue. By lane's bands and the card band's named pills weren't looked at: their CSS didn't change.
