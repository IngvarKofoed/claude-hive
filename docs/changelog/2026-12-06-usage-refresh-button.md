# Usage page Refresh button

The Usage page has a Refresh button beside "updated N ago" that reads `/usage` at once, after any read already under
way, so one press after an account switch or a failed read shows the current state. It's the Try again now that
`2026-12-01-usage-retry-countdown` left out, and reverses that non-goal.
Spec: `docs/specs/2026-12-06-refresh-usage-now.md`.

## Detail
- Joining a read in flight was rejected for wait-then-read (`UsageService.refresh()`, presses share one follow-up): a
  read that began before an account switch must never answer a press made after it.
- Only the pressing page shows "Reading…": no event says a read started. Another page shows Refresh, and a press there
  waits for that read, then reads again. `status: "reading"` greys the button everywhere during the startup read.
- The header meter's tooltip keeps counting to the old retry time during a refresh; only the page says "Trying again…".
- A refresh that fails right after a failed read puts the next try at the 5-minute tick, not 30 s.
- The request can last up to about 60 s (30 s deadline for the read in flight, then 30 s for its own).
- Not covered: the real `/logout` and `/login` switch, and a real network-off failure; the tests use a fake source.
