# Prepare again & land also clears files the cut-short tests left

When the worktree has uncommitted files, Prepare again & land no longer greys: it reads **Discard them, prepare again &
land**, lists the files, and asks before it discards them. Before, tests that were cut short and left files had no way on
in the page.

## Detail
- **Closes a known gap of `2026-12-24-prepare-again-in-ship`.** Rejected having Discard them and land prepare again too:
  it lands with the setup as it is everywhere else, and would then mean two things.
- **Only a confirmed press discards.** Files that turn up after the page last read the worktree are refused by the
  server, as Land on main's are. Files added while the question is open go with the others, as with Discard them and land.
- **Home's row doesn't ask twice:** it already lists the files, and the button is named for it.
