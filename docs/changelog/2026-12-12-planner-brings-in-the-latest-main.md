# Planner brings in the latest main before every turn

Every planner turn outside an amendment, at sign-off, Resume and Retry, first merges the latest main into the card's
branch, as Build does. A plan that waited for code that has landed since goes on with Retry and keeps its brief, mockup
and spec; before, the only way on was Park, and Start then began again from the idea. A card the wait names that landed
during the planner's turn is kept on the line, which then says it's on main, with Retry as the main button.

## Detail
- **Revisits `2026-12-03-plan-waits-for-code-on-main`,** which cut "Retry merging main first" and "the hive merging main
  before each planner turn". Taken now after a card's planner waited for a card that had landed two minutes before the
  report arrived: the line named no card, said "Park the card until that code is on main", and Park would have meant
  doing Refine, Mockup and Spec again. The notice when the named card lands is still cut: Home's entry text changes
  and Retry becomes its main button, but nothing is sent.
- **`addWait` keeps a named card in Done** (`parkWaitTarget`, not `waitPickRefusal`). It used to read as null when the
  report arrived. The words, Home's text (`planWaitNow`, built from the card as it is now), the Plan panel and the main
  button all follow `landed`.
- **An amendment's planner brings nothing in.** Its empty plan's way back to Try it
  (`2026-12-05-amendment-with-nothing-to-build`) rests on nothing outside the spec changing since the amendment's
  base, and Build brings main in anyway.
- **A conflict is aborted, not left in the worktree:** the planner changes no files, and Build's merge meets the
  conflict again and gives it to the developer. An unfinished merge already in the worktree is left alone. A conflict
  whose abort fails stays unfinished in the worktree for Build, and the Plan note and the planner's paragraph say so.
- **Retry replaces the message's opening paragraph,** the one starting "Before this turn, the hive" (`withoutMainLine`),
  and the list of the project's cards that aren't on main at its end (`withFreshCardList`), and sends the rest as
  before, in the same session. Revisits `2026-12-03-plan-waits-for-code-on-main`'s "Retry sends it as it was": the old
  list still named the card the plan waited for as under way after it landed, next to a paragraph saying main was in.
  A planner with no last message, one a restart cut off before its turn, starts afresh. Git's reason for a failed
  merge goes into the paragraph as one paragraph, so Retry's cut at the first blank line removes all of it.
- **"The planner couldn't start: …" offers Retry and Back to Spec.** It replaces a wait line's Park, Retry and Back to
  Spec when a Retry fails before the turn. Park stays in the card's ☰.
- **Sign off and Resume answer once main is in and the planner's turn has started,** so they wait for the fetch, up to
  its 60 s timeout. Rejected: starting the planner in the background, as Build's developer is. That would drop the move
  lock over the merge, and it broke 387 tests that drive a card through sign-off. Retry runs under `starting`, as
  Build's start does: Stop and Park are refused with "The planner is bringing in main first. … once it runs."
- **A restart during a planner's start** leaves the card ● needs you: a Retry keeps its own line, and any other start
  gets "The planner hasn't started yet: the hive stopped first." with Retry (`offerPlanWayOn`). A planner whose turn
  ended with a report in this visit, cut off before the card moved on (an amendment's, while its changed files are
  read), gets "The planner reported, but the hive stopped before the card moved on. Retry runs the planner again."
- **Known gap:** a spec written against older code may not fit the main the planner now reads. It reports `blocked`,
  and Back to Spec follows, as for any spec that doesn't fit.
- **Verification didn't cover** a live planner after a real merge, a fetch from a real remote (the tests' repos have
  no origin), or the page in a browser. The words and the main button were checked through the shared, frontend and
  backend tests only.
