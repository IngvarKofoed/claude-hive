# Sign off & pause holds a card before the planner

Spec now offers **Sign off & pause** beside Sign off. It signs off as usual, but the card waits in Plan with the
planner not started, so no usage is spent until you press Resume. Signing off used to start the planner at once, and
the only ways to hold a card were Park, which throws the worktree away, or not signing off. A paused card keeps its
worktree, spec and sessions, and is a Home entry, "Plan · paused", that sends no notification.

## Detail
Spec: `docs/specs/2026-12-03-pause-before-build.md`.

- **Rejected the pause as an error line with a `paused` field,** like the plan's wait: every reader of an error line
  (Retry, Back to Spec's guard, Home's `stuck` kind) would see a stuck card and have to leave it out. It's a card
  field, `Card.paused`, because a pause is your choice, not a turn's outcome.
- **Rejected staying in Spec, signed off:** the review gate and the spec keeper read a card in Spec as not yet signed off.
- **Rejected a Settings switch for paused cards,** and a paused card apart on Home or off Home: it's an entry like any
  other, and only its notification is left out.
- **Rejected running the planner and pausing before Build:** the point is to save the planner's usage.
- **Rejected Resume only,** with Stop then Back to Spec as the way to rethink the spec: a pause can last days, which
  is when you rethink it, and that route spends planner usage first.
- **Back to Spec from a pause starts no spec writer turn,** unlike Back to Spec from a blocked plan: only you know
  what to change, and the pause exists to save usage. Your first message resumes the writer.
- **A running setup and a setup's pending retry carry on while paused.** It's the worktree's own Sonnet session, and
  Build waits for it anyway.
- **The auto sign-off paths never pause:** Review & sign off, Send & sign off and an amendment signing off on its own.
- **Not checked on a real Mac:** that a paused entry sends no notification is covered by the notifications test
  (`NOTIFY_KIND_OF` null for `paused`), not by watching a Mac or an iPhone.
