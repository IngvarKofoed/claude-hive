# A read of another account lifts the limit hold

Switching account now carries waiting cards on within a minute, even after they hit the same limit twice. A usage read
whose window resets more than a minute from the hold's (another account, or a new week) lifts the hold although
`readLifts` is off, once per window. Before, only the first account's reset or Retry all lifted it.

## Detail
- **How it was found:** a Ship card hit one account's weekly limit, a read lifted the hold, and the committer hit the
  same limit and reset 4 s later, so `readLifts` turned off. The switch to another account, whose week had just reset
  to 0%, was then ignored, and the card would have waited for the first account's reset two days later. `/usage`
  itself read fine.
- **The once-per-reset rule stays** for a read of the hold's own window, against a 99% that rounds down. The guard
  against a loop moves to the window: `readLift.window` keeps the reset of the window a read lift showed, and that
  window doesn't lift the same hold again. A loop needs reads and turns that see different accounts.
- **An account at its own limit is lifted to as well:** the next turn hits that account's limit, which sets a new hold
  with its own reset and timer. One failed hands-off turn, and a limit notification, is the cost of not tracking
  accounts in the hold.
- **Rejected keying the hold by organization:** the hold is set from a turn's failure, which doesn't name the account,
  and the window's reset already tells accounts apart.
- **A stored `readLift` from before has no `window`,** which counts as no window used, so the first read of another
  window lifts the hold.
- **Not verified live:** checked with unit tests, including the stored state in the shape the hive held; no hive ran
  with a real switch of account.
