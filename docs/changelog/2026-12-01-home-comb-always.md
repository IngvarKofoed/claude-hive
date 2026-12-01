# Home's comb can play behind the entries too

Settings' Animation is now three buttons, like the Theme's: Off, When nothing waits for you (the default, the old
switch's On) and Always. Always keeps one comb running behind Home while entries come and go; the header stays solid
while entries are listed and turns see-through only while Home is empty. Builds on `home-comb-backdrop`.

## Detail
- `hive.animation` holds `off`, `empty` or `always`. The old switch's `on`, a missing key, an unknown value and an
  unreadable storage read as `empty`, so a browser that had On gets When nothing waits for you and one that had Off
  keeps Off. Going back to an older build loses nothing: it reads anything but `off` as on.
- Home's rule is `want = choice === "always" || (choice === "empty" && empty)`, and `Header`'s `clear` is
  `hasComb && !leaving && empty`. The mount-and-leave logic is unchanged, so under Always `want` never turns false and
  the comb never leaves or remounts while you're on Home.
- `article`, the root of every Home entry, joined `bareBackground()`'s own clicks: an entry has a solid panel, so a
  click on its text or padding would otherwise wake cells hidden behind it that then spread out from under it. Gaps
  between entries and the In progress column's blank space stay bare background.
- Under Always the comb also shows while the list first loads and behind a failed load's error line, with the header
  solid in both, since Home isn't known to be empty.
- Under Always the comb runs whenever Home is open and in front, at the same cost per second as before.
- Rejected: a second switch ("Also while cards wait"), which allows a meaningless off-but-also; keeping `on` as the
  stored name for When nothing waits for you, which would name a value after a switch that's gone; a see-through
  header with entries listed, settled in Refine as solid; fading or restarting the comb when entries arrive under
  Always.
