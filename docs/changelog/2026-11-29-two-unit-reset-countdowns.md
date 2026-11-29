# Two units in every reset countdown, ticking by the second under an hour

Every reset countdown, in the header and on the Usage page, now shows its two largest units, floored, with the second
padded: `1d 23h`, `4h 00m`, `12m 05s`, `45s`. The page uses the header's form after "in ", from the same formatter, so
the two always match. Under an hour both tick every second, on the wall clock's second, and together.
Replaces `usage-meter-countdowns`' whole days, `<1m` and dropped minutes on the hour (`4h`).
Spec: `docs/specs/2026-11-29-two-units-in-every-reset-countdown.md`.

## Detail
- `docs/specs/2026-11-29-usage-status.md` says relative times re-render every 30 s while shown. That no longer holds
  while a countdown is under 61 minutes: the Usage page's one clock then also moves "updated N min ago" and "Tries
  again in 30 s" by the second. The older spec isn't edited, since specs stay as written.
- Reset times are rounded to the whole second before the time left is worked out, so a server time like
  `09:59:59.731Z` changes the countdown exactly on a whole second. Under a second left reads as passed (`now`,
  "Resetting now"), so a floored `0s` never shows.
- Above 61 minutes the clock still ticks every 30 s, so a countdown there can lag the true time by up to 30 s. The
  header and the page lag together, because their two clocks get the same input: every window's reset, in every
  status. A Fable week under an hour, which the header doesn't show, ticks the header too. So does a failed read,
  which keeps the last windows: the meter's note shows no countdown, but its clock stays in phase with the page's.
  Given only the session and the week, or nothing in `failed`, the meter's clock switched modes at other moments, and
  after the next good read its 30 s ticks fell out of phase with the page's, a minute apart on each minute change
  for up to 30 s. Both clocks also start in the same render, since the Usage page renders the header. In Chrome their
  30 s timers fired 0.2–0.3 ms apart with the same `Date.now()`.
- A live tick is timed from the rendered `now`, not from when the effect runs: it lands 5 ms after the whole second
  that follows that `now` (`floor((now - 5) / 1000) * 1000 + 1005`). A `now` already past that moment ticks at
  once. That covers a render that commits in a later second, a clock going live with a `now` up to 30 s old (the
  first read after mount, a new read, or a Fable week dropping under an hour), and a `now` exactly on a whole second.
  Timed from `Date.now()` at the effect, as the spec's first sketch had it, each of these skipped a second.
- Rejected: a decimal (`1.9d`); ticking every second all day; one shared module-level clock (it keeps the views in
  step but still skips a second now and then); timeouts set to the next unit boundary (exact, but more code to get
  right).
- Fake-timer tests must advance one second per `act()`: React renders a tick's new state only when `act` returns,
  and that render schedules the next timeout. One `advanceTimersByTime(60_000)` fires a single tick.
- The Usage page's reset line has no `tabular-nums` (the spec's open question, default kept), so its last characters
  can shift slightly as seconds tick. The header's `.reset` already has it.
- Verified in Chrome on a scratch hive at 5240 with `/api/usage` mocked: the week 47½ h out read `1d 23h` in both
  views and every window's page text matched the header; a session 12 min out counted down for 21 s with the two
  equal in all 1,262 frames, each change a 1-second step landing 20–21 ms past the whole second; 4 h 30 s out read
  `4h 00m`; a reset 20.5 s out went `20s` … `1s`, then `now` / "Resetting now"; at 1,409px with `59m 59s` and
  `23h 59m` the header was one 53px row on the board and the Usage page, and at 1,408px the countdowns were
  `display: none`. With only the Fable week under an hour, the header's session went from `3h 00m` to `2h 59m` in
  the same frame as the page, on the second (0 of 1,801 frames apart). With nothing under an hour, the two matched
  in all 5,702 frames over 95 s. With the event stream mocked too, the keeper's case ran through: a failed read 3.6 s
  after load with the session under 10 s out, the session passing, then a good read with nothing under an hour.
  The minute change after it showed in the header and the page in the same frame (0 of 4,494 frames apart). In
  three fresh loads the first countdown was `12m 05s` and each later one a second less, with no skip at mount.
  No console errors. Not covered in the browser: a real `/usage` read, the switch
  from 30 s to second ticks as a countdown crosses 61 minutes, a commit that lands in a later second (both unit tests
  only), a header with a capped filter label at 1,409px, and other browsers.
