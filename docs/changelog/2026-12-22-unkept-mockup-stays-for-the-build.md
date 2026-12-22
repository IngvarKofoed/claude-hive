# An unkept mockup stays in the worktree for the build

A mockup you don't keep is no longer deleted at sign-off. It stays in the card's worktree until the card lands or is
parked, ignored by git, so it never reaches main. The spec can have the build made from a file there, such as a
generated image or the code that draws it. Before, a card whose spec rendered its app icon from the mockup's `icon.js`
stopped in Plan, since sign-off had just deleted the file.

## Detail
- **Revisits `2026-11-28-mockup-lane-and-designer-role`,** which deleted the folder so Build's checkpoint
  (`git add -A`) couldn't commit it. Sign-off now writes a `.gitignore` of `*` into the folder, as `.hive-data/` has,
  after the lines of one the designer made. A failed write refuses sign-off. Discard them and land leaves ignored files
  alone.
- **Sign-off unstages the folder first:** a Keep that a commit hook refused leaves it staged, and `.gitignore` doesn't
  touch staged files, so Build's checkpoint would have committed it.
- **Keep it after all** takes the hive's lines out of that `.gitignore` before it commits, so it works after Back to
  Spec too.
- **The spec writer** was told the spec mustn't point at an unkept mockup, yet offered "Render icon.js, don't commit"
  while applying a review. It's now told the files stay, and that the spec names one only as a build source, saying it
  isn't committed. The planner, developer and reviewer are told where the folder is, while it has files.
- Rejected warning against such specs, or pasting the source into the spec: neither carries a binary, such as a
  generated PNG, and pasted code lands on main.
- Known gap: the spec on main can name a file that isn't there once the card has landed.
- Known gap: Ship runs its tests in the card's worktree, where the ignored folder still is, so code that wrongly reads
  from it passes there and breaks on a fresh checkout of main. Only the note to the planner, developer and reviewer
  guards against it. Moving the folder aside while they run needs its own handling of a restart partway.
- Known gap: parking the card after sign-off removes the pages with the worktree. Parked from Spec before a sign-off,
  they're committed on the kept branch, as before.
- Known gap: a session that committed the mockup itself, against its instructions, isn't undone: `.gitignore` doesn't
  touch tracked files.
- Cards signed off before this have lost their pages already. Nothing brings them back.
- The tester still compares only a kept mockup.
