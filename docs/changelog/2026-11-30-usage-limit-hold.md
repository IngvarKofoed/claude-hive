# Turns that hit the plan's usage limit wait instead of failing

A hands-off turn that hits the 5-hour or weekly limit no longer stops its card. The card waits, ▶ working and off Home,
and carries on by itself when one hive-wide limit hold lifts: at the reset, on a usage read that shows the limit lifted,
or on Retry all in the header. While the hold stands, new hands-off turns wait too. A passing API failure gets three
more tries before the card stops. Ship no longer lands a card with a fallback message because its committer hit the
API. Spec: `docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md`.

## Detail
- **Revisits `2026-11-27-ship-lane`:** the committer's limit, passing and other API failures stop the landing before
  anything is pushed. A missing report, a broken role file and the 3-minute limit still fall back to the card's message.
- **What sent the second Retry request:** the card chat's error-line buttons ran their call with no busy guard and
  never greyed. `useLaneActionPress` checked only React state, so a second click before the re-render also went
  through. Both now check a ref as well. On the server, `retry()` answers 200 with nothing started once a turn runs
  and the lane's last line no longer offers Retry. A Retry that adds no line of its own (Refine, Plan) still answers
  409 to a true second request. Only the page's guard prevents that one.
- **Carried-on landings press Land on main one at a time,** in the order they waited (`Hive.landingCarryOn`). A press
  awaits git before it claims the project's lock, so two landings carried on together could land out of order. The Ship
  test caught this.
- **A waiting Try it Send back pick offers nothing.** Try it lists no Stop, so a pick held back by the limit can only
  wait for it to lift.
- **The committer's retry activity line is static** ("Trying the committer again in 2 min"), not the spec's ticking
  "in 24 s": the landing's wait isn't on `Card.waiting`, so the page has no `at` to count down from.
- **The card page keeps Stop in the chat's footer,** where it is for any running turn. The wait line sits where
  "Thinking…" does. The mockup draws Stop inline beside the line.
- **A per-model weekly limit is matched to its `/usage` window by the window's label** ("Current week (Sonnet)"):
  `UsageWindow` carries no scope, and the label is built from the server's `scope.model.display_name`.
- **The failed message's own `apiErrorParams.rate_limit_info`** is read when no `rate_limit_event` came. The SDK's type
  doesn't declare it, but Claude Code's transcripts carry it on every limit failure.
- **A hold with no reset known** is lifted by a read when every window is below 100%, at most every 15 minutes.
- **A retry that runs is an ordinary running turn,** not a wait (`Hive.isWaiting`): messages, a reply-box answer and
  taking an amendment over reach it, and a turn that stops being hands-off ends its wait. A blind review's retries keep
  their count on the card across its new sessions, and give up after the third. A restart ends a running retry it
  doesn't resume. Check round 1 found all three.
- **Not verified:** no real limit or overload was hit in a live stream. The runner is tested with scripted SDK messages,
  and the field names come from the SDK's types and from real transcripts. The screens were checked in the worktree's
  app on a seeded database (a standing hold, waiting cards in Plan, Build, Check and Ship, and an API wait) against the
  mockup in light and dark. Retry all, the reset and a read lift were checked only in tests, since carrying on would
  start real sessions.
