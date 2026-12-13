# Discard them and land from Try it on Home

Home's confirm row for Accept & land on main now offers Discard them and land when the card's worktree has
uncommitted work, as Land on main's row does in Ship. One press accepts the card, throws the work away and lands it.
Before, the row greyed the button and sent you to press Accept, then Discard them and land in Ship. Revisits
`2026-12-08-accept-and-land-on-main`, whose spec had refused uncommitted work in Try it as a default nobody chose.

## Detail
- **One request, `accept { land: true, discard: true }`,** like `land { discard }`. `discard` without `land` is a 400.
  The discard runs after every landing check passes and once the app has stopped, so a file the app writes as it stops
  is thrown away too, and Ship's later check doesn't refuse it. A refused check discards nothing, and the card stays in
  Try it with its app running. A git failure in the discard itself leaves the card in Try it with its app stopped.
  Ship's chat says "Discarded the uncommitted work in the card's worktree." after "Accepted in Try it with Accept &
  land on main."
- **Home only.** The card page's Accept & land on main goes ahead without asking and never reads the ship plan, so it
  has no place to show the files a discard throws away. Its refusal still says "Press Accept, then Discard them and
  land in Ship, or send the card back."
- **Same label as Ship's, "Discard them and land",** not a new name for the same action. The row's heading already says
  it accepts.
- **What prompted it:** a tester's `browser_take_screenshot` with a `filename` (`painted2.png`) writes into the card's
  worktree, not Playwright's `--output-dir`. Those untracked files block Accept & land on main, and the run's put-back
  doesn't remove them because it only handles git-ignored entries. That gap is still open.
