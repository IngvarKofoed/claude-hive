# Usage meter shows the top hive

With several hives, the header's usage meter now shows the first hive in Settings → Hives' order that can be
reached, instead of whichever is closest to a limit, so it stays on one hive you can read at a glance. A reachable
hive whose usage limit holds still takes the meter over with its red line and Retry all.

## Detail
- Revisits the meter rule of `2026-12-19-several-backends-in-one-page` (Merging, Usage), which picked the fullest
  session or all-models week; that comparison is gone from `meterBackend`.
- `BackendUsage` now carries `reach`, filled from each backend slice, so the pick reads reach and usage from one list
  in display order. A drag in Settings → Hives or a hive going down switches the meter with nothing new.
- "checking" counts as answering, so the meter doesn't flick to a second hive while the top one is checked at startup.
  Only "unreachable" skips a hive, and the switch comes when the header's offline icon appears.
- A held limit on an unreachable hive is skipped with the hive: its data is a stale last read and Retry all on it
  would fail. The Usage page still shows it.
- With every hive unreachable, the meter shows the top hive with its last read, never an empty meter.
- Rejected: a separate per-hive "show in header" choice (a second order to keep in sync), and keeping the fullest hive
  as the fallback when the top one is down (less predictable than the next in your order).
