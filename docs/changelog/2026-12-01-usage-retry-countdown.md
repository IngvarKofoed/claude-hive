# Usage retry countdown

While a usage read has failed, the Usage page and the header's "Usage unavailable" tooltip count
"Tries again in 4m 59s." down every second, in the reset countdowns' form, then say "Trying again…" until the
read's answer arrives.
Spec: `docs/specs/2026-12-01-usage-retry-counts-down.md`.

## Detail
- The retry time joins the shared clock: `useCountdownNow(resetsAt, retryIso)` takes it as a second argument, so a retry
  up to 5 minutes out makes both views tick every second, in phase with the reset countdowns. A new retry time reads
  `Date.now()` before paint (state adjusted while rendering). The reset countdowns keep their catch-up tick
  (`2026-11-29-two-unit-reset-countdowns`).
- The countdown sits outside `role="alert"`: the alert holds only the error sentence, so a screen reader hears the error
  once, not every second.
- `nextReadText` is deleted, and the tooltip lost "The hive tries again".
- What the page can't see: `UsageService.afterTurn` pulls a read forward without sending `usage.updated`, so the page
  counts to the old time until the answer arrives. A read can take 30 s, during which "Trying again…" stands. With the
  event stream down at zero, "Trying again…" stays until reconnect.
- Open question, default kept: the title tooltip doesn't redraw while it's open; hovering again shows the current count.
- The page and the meter each read `Date.now()` in their own render when a new retry arrives. If those two reads
  straddle a whole second, they show numbers one apart for under a second, until their shared next tick.
- Verification: unit and page tests with fake timers, and a browser run against the worktree's app, with `/api/usage`
  routed and `usage.updated` sent through a stand-in `EventSource`. Seen: the countdown moving every second with no
  window under an hour, and on the same DOM update as a 12-minute reset; "Trying again…" holding for 35 s past zero; a
  new failure on the 30 s tick reading "5m 00s" at once; the tooltip's number smaller on a second read; a good read
  clearing the line and the greying; the accessibility tree's alert holding only the error sentence. Not covered: a
  real failed read (network off), VoiceOver, and browsers other than Playwright's Chromium.
