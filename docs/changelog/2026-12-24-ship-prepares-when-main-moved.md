# Ship prepares the worktree again when main moved, and offers it on any failed test run

Land on main now runs the worktree's setup again before the tests when main has commits that setup never saw, so tests
no longer run on dependencies, imports or generated files from before them. **Prepare again & land** shows on every
failed test run, not only one cut short. A setup that runs again is told the code changed, so it doesn't skip a step
because its result is already there.

## Detail
- **Found on a Godot card that couldn't land:** another card had put three `class_name` scripts on main after this
  card's setup. Ship tested the squash on the old `.godot` class cache, 1185 of 1424 tests failed with "Nonexistent
  function 'new' in base 'GDScript'", and Retry repeated it. An npm project would fail the same way on a new dependency.
- **Revisits `2026-12-24-prepare-again-in-ship`,** which kept the button off an ordinary test failure because "it would
  only repeat the failure". It doesn't when the worktree is what's out of date, and nothing tells the two apart.
- **Behind is judged by commit:** a setup stores the worktree's `head` as it starts (`SetupReport.head`), and it's behind
  when the squash's base isn't an ancestor of it (`setupIsBehind`). The landing's own setup runs on the squash, so a
  second landing on the same main doesn't run it again.
- **A setup from before `head` never counts as behind:** every card in flight would otherwise run one at its next
  landing. Such a card gets the button on its failure line instead.
- **The re-run's message, not the role file, says the code changed:** the earlier setup session on this card skipped
  Godot's import because "`game/.godot/` was already in the worktree". It's the setup's own judgment what to run again;
  nothing checks that it did.
- **Known gaps:** only Ship checks for commits the setup lacks. Check's tester and Try it still run on the setup as it
  was after Build brought main in, unless a `CLAUDE.md` changed. Prepare again & land is the main button on a failed
  run even when the automatic prepare just ran, where Back to Build is the likelier way on.
