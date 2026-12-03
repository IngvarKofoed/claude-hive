# Plan waits for code that isn't in its worktree

The planner can now report `waiting`, with what's missing and, when one card brings it, that card's id. The card stays
in Plan with an orange wait line that offers Park first, then Retry and Back to Spec. Park sends the idea back to Ideas
waiting for the named card. Before, such a plan could only report `blocked`, and Retry and Back to Spec went round
Spec, review and sign-off and blocked again. Built to `docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md`.

## Detail
- **Builds on** `2026-12-03-park-a-card`: Park is the way out, and a plan's wait now points to it.
- **Rejected:** a new `ChatItem` kind for the wait (every reader of a lane's last line would learn it, so it is an
  error line with a `wait` field); Park's route taking `waitsFor` from the page (the server already has the line);
  numbers for the listed cards, as the tester's bullets have (Retry sends the stored message again, so the mapping
  would need storing); Retry merging main first, and a notice when the named card lands (cut in Refine; Park and Start
  begin from the latest main); the planner reading main, or the hive merging main before each planner turn; keeping
  "isn't on main" in the words and accepting a false wait, so the words say "isn't in this card's worktree".
- **Known gaps:** no notice when the named card lands while the card still sits in Plan. One card only, in the same
  project: a wait on several is told in words and Park sets no Waits for. A stale card list is harmless, since the
  report's `waitsFor` is checked when it arrives.
- **Constraint:** Park sets Waits for only from Plan, with a wait as the newest line and no planner turn running. Park
  from Spec after Back to Spec sets nothing.
- **Not covered:** a wait reported by the developer, reviewer or tester, and an earlier lane catching the wait.
- **Verification didn't cover** a live planner: whether it tells `waiting` from `blocked`, and names the right card,
  rests on `roles/planner.md` and was only driven through the fake runner. The page was checked in a browser on a
  scratch database with seeded wait lines, not after a real planner turn.
- **The Plan panel** says "The planner is writing the plan…" while a Retry runs, ahead of its wait line.
- **Park in the card's ☰** (`2026-12-03-park-in-the-card-menu`) landed while this was built and took Park out of the
  lane actions. The wait line is now the one place Park is a lane action: Plan lists `park` first, and like Retry it's
  offered only on a line that carries it, so no other Plan card shows it. ☰'s Park asks the same question on a wait,
  through `parkWaitCard` and `parkQuestion` in `shared/park.ts`, since the server sets Waits for whichever button
  parks the card. Rejected: leaving Park only in ☰ and pointing to it from the line's advice, which loses the
  signed-off "Park first, as the main button" on the line, the lane bar, the dock and Home.
