# A machine that's down is a grey chip in the header, not a row

A hive that can't be reached shows as a small grey "studio offline" chip in the header's bar, linking to Settings → Hives,
instead of a full-width orange row under it; the header is no taller with a machine down. The reasons and Open it moved
to that hive's row in Settings, and Home's In progress column reads "studio offline" on the machine's heading.

## Detail
- Revisits the row-per-problem shape of 2026-12-19-several-backends-in-one-page for this one problem: the version and
  Updating rows stay under the header, since they're rare and need action.
- Rejected: nothing in the header (a down machine must stay visible), a dimmed one-line row (still takes a row), and
  the reasons only in the chip's tooltip (no hover on the phone).
- The phone's stacked usage meter now has `min-width: 6.5rem`, and the auto margin that pushed Home, + and ☰ right moved
  from the meter to the phone's `.nav`, so the layout is as before with no chips and the chips give way before the meter.
- Board, the Projects selector, New idea, Projects, Bin and Settings keep their "Can't reach … yet." lines.
- The chips take only the room the bar has left (`flex: 1 1 0`, up to `max-content`), and cut their names down to the
  hollow dot (1.5rem) before anything else gives way, on the Mac too. The spec's 3rem minimum didn't fit: two chips at
  3rem beside the meter's 6.5rem pushed ☰ to 416px on a 390px bar, and at full width they wrapped the Mac's nav at
  1400px. The name stays in the title and the link's label.
- On the Mac the first chip takes the bar's auto margin and the meter's own is dropped while chips show
  (`.chips:has(.chip) + *`), so the chips sit just left of the meter.
  On the phone the element after the chips is the nav, which keeps its auto margin there, so Home, + and ☰ stay at
  the bar's end on a wider phone too.
- Measured in Chrome over Tailscale with two unreachable hives: 390, 430 and 600px wide with one or two chips, ☰ ends 8px from the right edge and the header stays 78px;
  1400px stays one 53px row. Not measured with the usage limit's two red lines, which take the meter's place at the
  same 6.5rem minimum.
