# No hive name in the phone header's usage meter

With more than one hive, the phone header's usage meter (the `stacked` layout) no longer shows the machine's name,
so it stays two lines, level with the logo, and the limit note reads "Weekly limit hit" over "resets …". The spoken
label, the tooltip, ☰'s sheet and the Mac's header still name the machine. Revisits
`2026-12-06-usage-meter-in-the-phone-header`.

## Detail
- The name is left out at the three render sites (`Note`, the bar meter in `meterFor`, `LimitNote`), not by passing
  `machine = null` for `stacked`: that would also have stripped it from the `aria-label` and the tooltip.
- Rejected hiding the stacked `.machine` with CSS only: `LimitNote`'s "studio: " prefix isn't in a `.machine` span,
  and a hidden element would stay in the DOM. The `.meter[data-layout="stacked"] .machine` rule is gone.
- Rejected an abbreviated or shortened machine name in place of leaving it out.
- A narrow Mac window (under 40rem) gets the stacked layout and follows the phone: the name shows only on hover.
- Which hive the meter shows is unchanged; the phone header just no longer says which, ☰'s sheet does.
