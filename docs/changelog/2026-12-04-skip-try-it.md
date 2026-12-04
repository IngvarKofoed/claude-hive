# Cards with nothing to try go from Check straight to Ship

A spec can end its Outcome with a `**Nothing to try:**` line and a reason. Such a card goes from Check straight to
Ship, with no app, no seeder and no Accept, so Land on main is the person's one press. Ship, the lane strip
("– Try it") and Home say Try it was skipped and why. Back to Try it opens Try it as a first visit, seeder included.
Spec: `docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md`.

## Detail

- **Read at the move, from disk.** `pastCheck()` in `board/moves.ts` decides from `nothingToTry()` on the spec in the
  worktree and the card's lane visits. It's used by all four ways out of Check: a passing round, a judged batch with
  nothing to ask, the answers, and Move on. `Card.skippedTryIt` records what happened, so the page and Home never
  read the spec again.
- **Rejected: a hive tool the spec writer calls.** The call would live outside the text the person signs off on.
- **Rejected: a `## Try it` chapter.** The Spec page doesn't show it open, and it belongs with How to verify.
- **Rejected: stamping the call at sign-off.** The spec keeper's edits and a revision through Back to Spec would be
  ignored.
- **Once tried, always tried.** A card with a `tryit` lane visit after `parkedAt` never skips again. So after Back to
  Try it and a Send back bug, the fix comes back to Try it, and an amendment (only Send back opens one) never meets a
  skip.
- **Move on diverges for a skipping card.** It goes to "Ship as built" instead of "Try it as built". The line it was
  pressed on is kept in `Card.movedOn` and copied into `skippedTryIt.movedOn`, so Ship and Home say Check didn't
  pass. Move on still clears `shipAfterCheck` first.
- **A card Ship sent back keeps its skip.** The re-entry says "Back to Ship." and writes no Ship notes. It keeps the
  earlier reason when the spec's line has gone, and takes a new reason when the spec gives one.
- **No seeder before Check's tester for a card headed for Ship.** This builds on
  `docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md`. A card that skips Try it gets no Check seed, and
  neither does a skipped card Ship sent back. Its seed stays null, so no "Test data" session appears, and Back to Try
  it seeds it as a first visit. Check says "No test data before the tester: the card goes on to Ship, not Try it."
  Rejected: seeding in Check anyway. The tester would get its data, but the skip spec's "no Test data session" check
  would fail, and so would its "Back to Try it runs the seeder first" check.
- **`~/.claude/skills/spec-format/format.md` is left alone.** It's shared with the `/spec` skill, which has no Try it.
  The rule lives in `roles/spec-writer.md`. `roles/spec-reviewer.md` tells the blind review the line is the hive's
  own, and to raise it as a decision when the Design changes something the person would see.
- **`whatYouGet` and `howToVerify` stop at the label,** even when its reason sits on the label's own line. Without
  this, the reason would join the last How-to-verify bullet, which the tester numbers.
- **Not covered:** a spec with the line but no What you get. Its Home entry says "Nothing under What you get yet" and
  doesn't show the reason. Check's panel in Ship keeps CheckView's "Each bullet's result is in the test guide above."
  line, which there points at the Try it skipped section.
