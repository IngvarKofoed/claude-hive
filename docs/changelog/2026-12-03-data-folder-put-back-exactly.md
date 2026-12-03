# The data folder is put back exactly after the tester

The tester's set-aside now takes `.hive-data/` as one entry and puts it back exactly, junk-named folders inside it
included. Before, a `.claude/` the tester's run made inside the data was kept, because junk is never removed: a card's
hive under test put back its database and its demo repo's `.git`, but kept the demo cards' worktree folders, so every
Start on a Retry failed with "already exists".

## Detail
- Revisits `2026-12-02-tester-in-check`: "Junk, such as `node_modules`, `dist` or `.next`, is never removed or
  replaced" (`docs/specs/2026-12-02-tester-in-check-for-web-apps.md`) still holds everywhere but inside `.hive-data/`.
- Two holes, both closed: a junk-named folder that appeared during the run was kept by `replaceFolder`, and one already
  there when the data was set aside made `listLocalFiles` split `.hive-data/` up, so the junk was never copied or put back.
- The data folder goes whole only when it's a real folder and passes the guard (git-ignored, untracked). Otherwise the
  listing is used as before, so nothing in it is skipped.
- A run that deleted `.hive-data/` or its `.gitignore` made the guard refuse the data folder at put back, and the copy
  was then deleted unused. Put back now makes the folder and its `.gitignore` of `*` again first, as
  `ensureDataFolder` does, unless a symlink or a file stands in its place.
- A kept copy from a failed put back made before this change may list `.hive-data/`'s children one by one. Each listed
  folder is still put back exactly, but junk that appeared directly in `.hive-data/`, beside them, is kept.
- Not fixed: the tester's run that started this was cut off by "Not logged in · Please run /login", which hit two cards'
  testers within 3 s. It's Claude Code's login dropping for the whole hive, and it's classed as an ordinary failure, not
  a passing one, so the card stops with Retry.
