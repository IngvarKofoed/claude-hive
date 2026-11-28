# Project colors, and a Projects page that can remove a project

Every project now has a color from a palette of 8, existing projects included. It shows as a stripe on its tiles and
For you entries, a dot in the board's headings, and a dot with the name in the card page's band. The Projects page (☰ →
Projects) changes the color, shows the trust warning, and removes a project: its cards are deleted as Delete card
does, then the project, and the repo itself is never touched. Spec: `docs/specs/2026-11-28-project-colors-on-a-new-projects-page.md`.

## Detail
- **For you entries carry the tiles' stripe, not a dot,** after feedback in Try it: the color reads the same way
  on the board and on For you. The spec had a dot before the project name in the entry's title line.
- **A removed project's chats go too,** after its cards and before the project row, through the project chats'
  own delete: a running chat turn is interrupted and each chat sends `projectChat.deleted`. Their rows reference the
  project, so the row couldn't go otherwise. The confirm says how many chats go ("Its 2 chats are deleted too."), and
  names them even for a project with no cards, so no chat history goes unannounced.
- **Builds on `2026-11-27-delete-a-card`.** `deleteCard` is split into its refusals and a private `deleteCardNow`,
  which the removal runs for one card at a time, so git never removes two worktrees in one repo at once. The removal
  marks every card as being deleted, and interrupts all their running turns, before its first await, not when the
  loop reaches each card.
- **Diverges from `2026-11-28-card-page-top-band`:** the project's name is back in the band, before the title, capped
  at `--card-project-label-max-width` (160px) with an ellipsis.
  - In a tight band the name gives way first, down to the dot alone, before the title wraps. Its `flex-shrink` is
    1000000: at 1000 the title still took a fraction of a pixel of the shortfall, enough to wrap a title that fitted
    exactly. The name is a label, not a promise: the full name stays in the title's hover card and the label's `title`.
  - Measured in Chromium with a 58-character name and a short one, on a card titled "Retry button for uploads", at
    page widths from 1300px to 700px: both put the title on the same number of lines, gave the band the same height,
    and wrapped the band at the same width (1100px). Between 1175px and 1125px both labels are down to the dot, and
    the title wraps as it would with no label; once the band wraps, the title's row is wide enough to show the name.
- **The project palette is named by hue,** the one exception to ARCHITECTURE's "tokens named by role". Rejected slot
  names (`--color-project-1`): the picker would have to say "Color 3".
- **The color lives on the project only,** not on `CardSummary`, so a recolor is one `project.updated`.
- **The backfill reading:** projects without a valid key get one in `created_at` order, counting every valid key
  already stored plus the ones assigned earlier in the same pass. Read that way, the backfill never repeats a color
  that an all-valid table would have avoided.
- **Unlanded work is counted with git, by lane first.** Ideas and Done cards never count: a Done card's row still
  names a branch that Ship deleted. Every other card with a branch counts when its tip isn't on the base, or its
  worktree has uncommitted changes, or git can't answer. The base is `origin/main` as last fetched, or `main`
  (`knownBase`): nothing fetches, so the confirm opens at once and the count is a warning, not a promise. A parked
  card in Ideas would keep a branch with work and not count; Park isn't built yet.
- **A removal that fails partway** keeps the cards already deleted. The project and the remaining cards are unmarked.
  A remaining card whose turn was interrupted, or whose background start stood down, is put back as a cut-off turn:
  its session isn't running, it needs you, and its lane gets an error line with Retry. A turn still running keeps
  its Stop mark, so its end reads as a Stop.
- **The trust probe stands down** when its project was removed while it ran, and its `project.updated` carries the
  project as it is when the probe answers, so a recolor made meanwhile isn't undone on open pages.
- **Singular wording in the confirm:** "Its 1 card is deleted with its worktree, branch and history. It has work
  that isn't on main, which is lost." A failed count reads "Remove <name>? Couldn't count its cards: <reason>".
- **Remove waits for the count.** It's disabled while the row says "Counting the cards…", and enabled once the numbers
  arrive or the count fails, so the warning about lost work is always shown before anything can go. Before this, a
  quick click removed a project with no count shown, and a late count could overwrite the row while it said Removing….
- **Checked in Chromium** on the card's own ports, with the backend serving the built page on a scratch database
  whose two projects had no color column. Checked: distinct colors on tiles in both layouts, in Compact and the
  landed strip, on headings, For you and the card band; a recolor reaching a second board tab and a card page with
  no reload; the ninth project getting blue with all 8 used once; Remove with the 3-card, 1-unlanded confirm, after
  which `git worktree list`, `git branch --list 'hive/*'`, main's SHA, `git status --porcelain` and
  `.git/info/exclude` were as before, and the project was gone from every tab.
- **Not checked in the browser:** the landing refusal, since `landingProjects` lives in memory and can't be set from
  outside (`projects.test.ts` covers it); the "left behind" note and a failed count (unit tests only).
- **Ship's conflict test now has a 20s limit.** It runs a whole Build, Check and Ship round of real git, and went
  over vitest's 5s when the new git-heavy `projects.test.ts` ran beside it.
