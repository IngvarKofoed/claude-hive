# File references with @

Typing `@` in a box where you write to a session or an idea (a card's reply box, Chat about this, a project chat, Try
it's feedback, every idea's text) lists the repo's files and folders that match, best first. A file pick writes its path
in backticks, without the @, so the session reads the file itself; a folder pick goes into the folder. The backend
searches per keystroke: a card's worktree, a project chat's checkout, or an idea's project main as last fetched.

## Detail
- **Two `ls-files` runs, not one:** the spec's `git ls-files --cached --others --exclude-standard --deduplicate` is
  run as `--cached --format=%(objectmode)%x09%(path)` and `--others --exclude-standard`, started together and merged
  through a map. Git 2.54 refuses `--format` with `--others` or `--deduplicate`, and only the mode (160000) shows a
  submodule, which is listed as a folder; a nested repo git won't enter comes from `--others` ending in "/". Main is
  `git ls-tree -r -z --format=%(objecttype)%x09%(path)`, type `commit` a folder. Every run passes
  `core.quotepath=off` and answers [] on any failure.
- **The path goes without @:** Claude Code attaches the whole file to a message that names it as `@path` (checked on
  2026-12-14 with an SDK turn in streaming input, as the hive sends), and nothing once the @ is gone. Backticks are how
  the hive's docs and chats write a path. An @ word left unpicked goes as typed.
- **Not checked here:** that a real session's message carries no attachment and that it reads the file with Read. The
  browser walk ran no session turn: sends were answered in the browser. It's left to Check's tester and Sessions page.
- **What's listed follows the project's own ignores:** `.env` is listed in a repo whose `.gitignore` doesn't name it,
  this one included.
- **Chat about this in a chat's history opens its list below its box** (`PendingCard`'s `inHistory`, from `ChatLog`, on
  a card page and in a project chat), and the log scrolls the list and then the box into view on every width
  (`files.reveal`). Above, the log's top edge cut off the best matches whenever the question sat near the top, as on a
  short chat: found in the first build, and the spec keeper's fix. On Home it stays above.
- **The list follows the pointer's moves, not its hover:** a row takes the highlight on `mousemove`, since Chrome sends
  `mouseenter`, but no `mousemove`, when the log scrolls the list under a resting mouse, which took the highlight off
  the best match.
- **On the phone a form's list (`"below"`) is in the flow,** not over what follows: a sheet's fields box is sized to
  what it holds, so an absolute list was clipped in Make it an idea's sheet with room to spare below.
- **The search's last rung, letters in order, is broad:** `conc` puts `docs/CONCEPT.md` first, then folders such as
  `components/` whose path holds c-o-n-c in order, with "and 584 more" in this repo.
- **Kept lists are dropped after 10 s**, on the next request, so a big repo's list isn't held once its box is done.
- **The highlighted row stays in view** as ↑ and ↓ move it past the list's eight rows (found in Check). Only the list
  scrolls, not the chat log, sheet or page around it, which `scrollIntoView` would have moved too. Add project's folder
  list has the same gap, left for another card.
- **New idea's Idea box keeps its wrapper before a project is chosen** (`source: null`), so choosing one doesn't mount
  the box again and lose its focus and undo history.
