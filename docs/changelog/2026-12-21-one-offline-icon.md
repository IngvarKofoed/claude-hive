# One offline icon in the header, and trimmer hive rows

One grey offline icon replaces the header's per-hive "studio offline" chips, however many hives are down, on every width.
Its label names them all and it opens Settings → Hives. There an unreachable hive's row says "Can't be reached" with
**Open it** and a **Why?** toggle for the long reason, and on the phone each row reads at full width with its buttons
in a row under it.

## Detail
- Revisits `offline-chip-in-the-header`, which drew a chip per hive; the phone's chips were cut-off and crowded the usage
  meter.
- Hive names now live only in the icon's `title` and `aria-label` ("Can't reach Mac and studio. Open Settings → Hives"),
  in text hidden inside it that the status region announces, and in Settings' rows.
- Home's In progress "studio offline" heading and the other pages' "Can't reach …" lines are unchanged.
- `listWords` moved from `addressLookup.tsx` to `backendScope.tsx`, shared by both.
- The icon is a `--target-min` (44px) square on the Mac too: there is no smaller header control size, and ☰ is 44px.
- Phone rows: `grid-row: 1 / -1` spans only explicit tracks, so the row has `grid-template-rows: repeat(4, auto)` with
  no row gap; an empty track is 0 high, and children space themselves with a top margin instead.
- Layout check, in Chrome over the hive's Tailscale address with two hives listed that don't answer: at 390px the
  header stays one row (78px, as before), the icon sits between the meter and Home with ☰ at the right edge, and a tap
  opens Settings → Hives; at 1400px the icon sits just left of the meter in a 53px header, its title naming both, and
  with no other hive listed there's no icon. The Hives rows read at full width with buttons under them on the phone,
  Why? opens and closes the reason, the rename form gets no empty line, and the localhost page's one row has no
  grip column; on the Mac the buttons stay beside the text.
- Not measured: the header while the usage limit's red lines show, the dark theme, and a real iPhone.
