# An amendment with nothing to build goes straight back to Try it

A planner that finds nothing left to build for an amendment, as after Try it feedback that was only a question, now
sends the card straight back to Try it, with no Build and no Check. Before, the hive read a plan with no steps as no
plan at all, and the card stopped in Plan with "The planner didn't return a plan." and nothing that could move it on.

## Detail
- The shortcut holds only while nothing would reach the developer. All three must be true: every point the feedback
  reader found is `spec` (none is `bug`, and there is at least one); no keeper fixes are held; and no tracked file but the spec
  changed since the amendment's `base`, committed or not (`git.changedSince`). The last check covers a Build that ran
  inside the amendment before a Back to Spec: that code still needs its Check. A git error counts as changed.
- When any of them fails, the empty plan goes to Build like any plan, and the developer's message says the plan has no
  steps, so it works from your feedback and the held fixes, then Check runs.
- `Card.plan` and `Card.check` stay as Check passed them, so Try it shows the last real plan and round. No `plan` event is
  written for the empty plan: the Plan visit's chat has the planner's reply and the hive's note. `Card.feedback` is
  cleared, keeping its rule that it's set only from Send back until the developer's next `done`.
- Outside an amendment, a plan with no steps still stops the card, now with "The planner returned a plan with no
  steps." The check moved from `parsePlanReport` into `laneAfterEmptyPlan` in `board/moves.ts`, which `onPlannerEnded`
  calls knowing whether an amendment is open.
- The amendment planner's message now says to report `done` with no steps when the branch already builds the amended
  spec, so it doesn't invent a step or report blocked.
- Known gap: a hive restart while the git diff runs (after the planner's turn has ended) leaves the card in Plan with no
  line and nothing running. No restart sweep covers it yet.
- Rejected: Build and Check as usual for an empty plan. Nothing in the code changed, so those runs would only have spent
  sessions and waiting time.
- Not covered: feedback you send to Spec yourself after the feedback reader failed has no points, so it always goes
  through Build. Whether your words held a bug can't be told without a reading.
