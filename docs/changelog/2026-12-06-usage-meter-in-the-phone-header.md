# Usage meter in the phone's header

On a phone held upright every page's header shows the plan's usage where "Claude Hive" was: session over week, each
with a slim bar, its percentage and its countdown. While the limit holds it's a short red note that opens ☰'s sheet.
New idea is a + there to make room. ☰'s sheet keeps its rows and Retry all, and now names the signed-in
subscription in words. A test hive with `fixed-usage.json` beside its database shows that usage instead of `/usage`.

## Detail
- Revisits `2026-12-02-mobile-portrait-version`, which moved the meter into ☰ to keep the phone's row to the mark and
  name, Home, New idea and ☰. The name gives way now; the link to Home keeps the mark and is still named "Claude Hive".
- One `UsageMeter` in three layouts (`line`, `rows`, `stacked`); `data-layout` replaces `data-rows`. A separate phone
  meter was rejected: it would copy the state branches and clock and could drift from the sheet's.
- The red note opens ☰'s sheet, not the Usage page, because only the sheet has the cards-waiting count and Retry all.
  Its spoken name is the Mac's full line; the note itself says only the limit's name with "hit" and "resets" with a
  short time (`limitResetShort`: the clock today, the weekday and clock on another day). `Header` holds the phone
  sheet's open state for this; the Mac's ☰ keeps its own.
- The meter is the one item on the phone's row that may shrink: its bars give way between `--usage-phone-bar-min`
  and `--usage-phone-bar-max`, then it clips its own end (`overflow: hidden`). At 390px the widest numbers (both
  windows at 100%, a session reset under an hour, a week 6–7 days away) with 12 waiting fit with nothing clipped and
  the bars at 17px. At 375px (iPhone SE, 13 mini) that worst case clips the meter's end, and the red note's first
  line ends in an ellipsis; Home, + and ☰ keep their place and 44px size. 375px was not a target.
- jsdom has no layout, so the fit was checked in Chrome at 390px, 375px and 720px on a scratch hive with
  `fixed-usage.json`, in light and dark; the component tests pin the markup and the CSS rules only.
- The fixed file never touches the limit hold: a `limit` in it is only shown, so no turn waits and no Usage limit
  notification goes out. Fixed mode is decided once at startup; a file that appears later changes nothing, and one
  deleted meanwhile shows as a failed read rather than falling back to real reads. It isn't meant for the real hive.
- Above 40rem nothing changed: every CSS change sits in a 40rem block or under the new stacked selectors. Seen at
  720px, the Mac header is cramped (the nav and version wrap, the meter runs off the edge), which this card leaves
  as it was.
