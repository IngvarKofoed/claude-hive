# Ship prepares the worktree again when CLAUDE.md changed, and offers it when the tests were cut short

Land on main now runs the worktree's setup again before the tests when a `CLAUDE.md` changed since that setup, so a card
already in Ship no longer keeps an old test command. When a time limit or a kill cut the tests short, Ship's line offers
**Prepare again & land**. Files the setup leaves stop the landing, for you to commit or discard.

## Detail
- **Closes a gap of `2026-12-24-setup-follows-claude-md`,** which checked only at the end of Build. Checked on the squash
  commit, not the branch, so a `CLAUDE.md` that only main changed counts too.
- **Prepare again & land isn't on an ordinary test failure:** there it would only repeat the failure, minutes later. It's
  for what the check can't see, such as a timeout named in a README or a script.
- **Never committed by itself:** a setup's files can be a tool's own (Godot's `.uid` files, which belong in git) or junk,
  and nothing tells the hive which. Discard them and land is `2026-12-13-discard-them-and-land-from-try-it`'s action.
- **An automatic re-run that doesn't finish doesn't stop the landing,** as at the end of Build: the earlier setup stays,
  and the next landing tries again. One you asked for stops, since the tests would be cut short the same way.
- **One that doesn't finish but leaves files stops for them too,** and isn't run again by itself at the next press: it
  could leave them each time, and the card would never land. One the plan's limit stopped asks about its files at once,
  since the landing would be refused over them when the limit lifts.
- **Files can keep the worktree on the landing's commit:** git won't leave it when a file the setup changed differs on the
  card's branch, such as a lockfile main changed too. Commit them and land is then refused, and points to Discard them
  and land. Back to Try it is refused too: Build would commit off the card's branch, and the next landing would miss it.
- **One that hits the plan's limit waits with the landing** and frees the project's queue. The setup's own retry is
  cleared: it would run beside the landing's.
- **The card's ports are swept after that setup,** before the tests: one cut off can leave a server there. A restart
  during it leaves the setup to finish on the card's branch, so its fingerprint is dropped and the next landing runs it
  again on what lands.
- **Land on main is refused while a setup runs:** the card has no test command then, and would land untested.
- **Known gaps:** Stop isn't offered while that setup runs in Ship; its 10-minute limit ends it. After a restart during
  it, the setup finishes outside the landing, so files it leaves can only be discarded there, or committed by hand.
  Tests cut short that leave files themselves grey Prepare again & land over uncommitted work, and Discard them and land
  lands without preparing: the files have to be cleared by hand in the worktree first. Not decided how to close it.
  The other gap of `2026-12-24-setup-follows-claude-md`, a re-run at the end of Build that hits the plan's limit, no
  longer reaches Ship with the old command, but Check's tester still runs with it.
