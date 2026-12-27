# Commit them and land for any uncommitted files

Commit them and land is offered beside Discard them and land whenever a Try it or Ship card's worktree has uncommitted
files, not only when Ship's re-run setup left them: in Ship's lane bar, in Home's confirm rows, and on Try it's card
page, where Accept & land on main now asks first, with the files read at the press. Files that belong in git, such as
Godot's `.gd.uid`, can land with the card instead of being discarded and written again.

## Detail
- Extends `2026-12-13-discard-them-and-land-from-try-it` and `2026-12-24-prepare-again-in-ship`. `accept` gains
  `commit` (only with `land`, never with `discard`); `land { commit }` no longer needs Ship's line to offer it, and with
  nothing uncommitted it lands as Land on main.
- The server commits everything present at the press, not the list the page showed: a file the app writes as it stops
  goes too, as with Discard them and land. Rejected committing only the listed files (refusing when they differ), and
  picking files or committing only new ones: the question's warning that the list can include what the app and its test
  data wrote was chosen instead. Ship's tests on the squash are the safeguard, not Check.
- One commit message, "Uncommitted files, committed before landing", and one Ship note, for the setup's case too; the
  commit is squashed away on landing.
- Commit them and land is the main button only on Ship's setup line; otherwise neither choice is.
- Known gap, unchanged: tests cut short can leave files that turn Prepare again & land into its discarding form.
