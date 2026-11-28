# Project colors, on a new Projects page

With several projects on the board, cards from different repos look alike: on For you, on the card page and in a busy
board, you have to read the project name to tell them apart. Each project now gets a color from a fixed palette of 8,
picked automatically and shown wherever its cards appear. A new **Projects** page, behind the header's ☰ menu, is
where a project's settings live: its color, its trust warning, and a way to remove it from the hive. Removing a
project deletes each of its cards the way Delete card does, then the project. The repo folder is left as it is.

## Outcome

**What you get:**

- **Every project has a color**, existing projects included, picked from an 8-color palette with no setup. It shows as
  a stripe on its card tiles in both board layouts and on each For you entry, as a dot by its name in the board's
  project headings, and as a dot with the project's name in the card page's top band.
- **A Projects page** (☰ → Projects) lists each project's name, path, color and trust warning, with Check again.
  Clicking another swatch changes the color, and every open page follows without a reload.
- **Remove project** on that page. An inline confirm says how many cards go, how many of them have work that isn't
  on main, and how many of the project's chats go with them. Then the cards are deleted as Delete card does, then the
  chats, and the project leaves the board. The repo's folder, its
  main and your checkout are left as they are.

**How to verify:**

- Start the hive on a database that has two projects from before this change. Each project has a different color at
  once, shown on its tiles, its heading, its For you entries and its card pages.
- With the board open in a second tab, change a project's color on the Projects page. The tiles and the heading in the
  other tab change without a reload.
- With all 8 colors in use, add a ninth project. It gets the color the fewest projects use, and blue if several are
  tied.
- Remove a project that has an idea, a card in Build with commits, and a landed card. The confirm says 3 cards go, 1
  of them with work that isn't on main. After Remove, `git worktree list` and `git branch --list 'hive/*'` show none
  of its cards, and the project is gone from every open tab. The repo's main and your checkout haven't changed.
- Remove a project that has 2 chats and no cards. The confirm says "It has no cards. Its 2 chats are deleted.", and
  after Remove the chats are gone with the project.
- While one of its cards is landing on main, Remove is refused with "A card of this project is landing on main. Wait
  for it to finish."

## Key decisions

- **The color is a palette key on the project row** (extends). A `color` column is added to `projects` through
  `ADDED_COLUMNS`, holding one of the keys in shared `PROJECT_COLORS` (`"blue"`, `"orange"`, …), never a hex value.
  Projects that have no color yet get one when the database opens, the same way `idea_title` was backfilled.
- **The palette's tokens are named by hue** (diverges from ARCHITECTURE's "tokens named by role, not by look"):
  `--color-project-blue` … `--color-project-slate`. The picker names each color to you, so the name has to describe
  it. A restyle or a dark theme still changes only the values: the shade changes, and blue stays blue.
- **One data attribute turns a key into a color** (new). In `global.css`, a rule such as
  `[data-project-color="blue"] { --project-color: var(--color-project-blue); }` exists for each key. A component sets
  `data-project-color` on its root and styles with `var(--project-color)`. That keeps the no-inline-styles rule, and
  the 8 mappings live in one place, not in every module that shows a color.
- **The color lives on the project only** (extends). `ProjectSummary` gains `color`. `CardDetail` and `ForYouItem`
  gain `projectColor` next to the `projectName` they already carry. `CardSummary` is unchanged, so a color change is a
  single `project.updated` event, not one event per card.
- **Picked automatically** (new). A new project gets the first palette color that no project uses. Once all 8 are
  taken, it gets the least-used color, and on a tie the one earliest in palette order. Removing a project frees its
  color. You can pick any color on the Projects page, including one already in use.
- **Removing a project reuses Delete card** (reuses). `Hive.removeProject` runs the existing delete steps for each
  card, one card at a time, then deletes the project row. The one change is that every card's running turns are
  interrupted up front, when the cards are marked as going. It's refused while one of its cards is landing on main or
  has a move in flight, as the brief says. It's also refused while one of its cards is already being deleted (new): the
  project row can't go while a card row still points at it.
- **The confirm counts unlanded work with git** (new). A card has work that isn't on main when its branch tip isn't
  on the base Ship uses, or when its worktree has uncommitted changes. Counting doesn't fetch: it compares with
  `origin/main` as last fetched, or `main` when there's no remote. A card that git can't answer for counts as having
  work.
- **The card page's top band shows the project name again** (diverges from `2026-11-28-card-page-top-band`, which
  moved it into the title's hover card). The brief asks for a visible name next to the color. The label is capped
  at a new `--card-project-label-max-width` token (160px), and a longer name is cut short with an ellipsis. That
  way a long repo name doesn't make the band wrap sooner, and the column height that change won is kept. The full
  name stays in the title's hover card.

## Goals

- Tell a card's project at a glance, on every screen that shows cards.
- Give project settings a page, and a clean way to take a project off the hive.

## Non-goals

- A free color picker or custom hex values; colors per card, lane or state; a dark theme.
- Renaming a project, rulebooks on the Projects page, and moving Add project off the Board toolbar.
- Touching the repo itself. Removing a project removes only the hive's own worktrees and `hive/*` branches of its
  cards, as Delete card does. The folder, its main, your checkout and `.git/info/exclude` stay as they are.
- Colors in the New idea form's project picker.

## Design

### Palette

The palette is `PROJECT_COLORS` in `packages/shared/src/index.ts`, in assignment order: `{ id, name }` pairs with the
type `ProjectColor`. The values live in `tokens.css`:

| Key | Token | Value |
| --- | --- | --- |
| blue | `--color-project-blue` | `#2563eb` |
| orange | `--color-project-orange` | `#c2570c` |
| green | `--color-project-green` | `#15803d` |
| purple | `--color-project-purple` | `#7c3aed` |
| pink | `--color-project-pink` | `#db2777` |
| teal | `--color-project-teal` | `#0f766e` |
| amber | `--color-project-amber` | `#a16207` |
| slate | `--color-project-slate` | `#475569` |

- **Readable:** each value is at least 3.9:1 against `--color-surface`, `--color-page` and `--color-surface-muted`,
  above the 3:1 that WCAG asks of a graphic. The order puts the most distinct hues first.
- **Never the only cue.** The project's name is always next to its color, except on a tile. A tile sits in its
  project's row or panel, which names the project.
- **New size tokens:** `--project-stripe-width` (4px), `--project-dot-size` (10px) and `--project-swatch-size` (28px,
  inside a 44px target).
- **Tokens and `global.css`:** each `--color-project-*` token goes in `tokens.css`. The 8 `[data-project-color]`
  mappings go in `global.css`, since they're selectors, not tokens.

### Backend

- **Database:**
  - The `color` column, and `ProjectRow.color`.
  - `insertProject` takes a color. `setProjectColor(id, color)` and `deleteProject(id)` are new.
  - On open, every project whose color is missing, or isn't a palette key, gets one in `created_at` order. Each
    project counts the colors assigned before it.
- **Picking:** `nextProjectColor(taken: ProjectColor[])` is a pure function in the backend, used by `addProject` and
  the backfill. `addProject` calls it just before the insert.
- **Changing the color:** `PATCH /api/projects/:id { color }` (`UpdateProjectBody`) checks the key and stores it. It
  emits `project.updated` and returns the `ProjectSummary`.
  - An unknown key gets 400 "Pick one of the palette's colors.".
  - An unknown project, or one being removed, gets 404 "No such project.".
- **Listing:** `GET /api/projects` returns `{ projects: ProjectSummary[] }` in board order. It's already listed in
  ARCHITECTURE.
- **The removal preview:** `GET /api/projects/:id/removal` returns `{ cards, unlanded, chats }` (`ProjectRemoval`).
  - `cards` is the number of the project's cards, and `chats` the number of its project chats.
  - `unlanded` counts the cards that have work that isn't on main, under the git rule in Key decisions. Ideas and Done
    cards never count, and they're skipped by lane before git is asked. An idea has no branch yet. A landed card's
    branch was deleted when it landed, though its row still names it. Once Park is built, a parked card goes back to
    Ideas and keeps its branch, so Park's slice has to make such a card count.
  - It needs a git read that doesn't fetch: is the branch tip on the base (`isOn`), and is the worktree dirty
    (`worktreeStatus`).
- **Removing:** `DELETE /api/projects/:id` → `Hive.removeProject(id): Promise<{ left: string[] }>`:
  1. **Refusals, all checked before anything changes,** each answered with 409:
     - a card of the project is landing (`landingProjects`): "A card of this project is landing on main. Wait for it
       to finish.";
     - a card is in `moving`: "A card of this project is moving. Try again in a moment.";
     - a card is in `deleting`: "A card of this project is being deleted. Try again in a moment.".
  2. **The project, and every one of its cards, is marked as going,** in the same tick as the checks. Routes then
     answer 404 for the project and its cards: the existing `r.use("/cards/:id")` check, plus a matching
     `r.use("/projects/:id")`. `createCard` refuses the project, and background work stands down through `gone()`.
     In the same step, **every running turn of every card of the project is interrupted.** Each one is recorded as
     that card's interrupted turn, as Delete card's own interrupt step does, so its late end stands down. Without
     this, a later card's sessions would keep running, and writing in a worktree that's about to go, until the loop
     reached that card.
  3. **Each card goes through the existing delete steps,** one after another, so git never runs two worktree removals
     in one repo at once. `deleteCard` is split into its public refusals and a private `deleteCardNow(card)`, which
     both paths share. A turn already interrupted in step 2 isn't interrupted again. Each `left` line is prefixed with
     the card's title.
  4. **The project's chats go next,** since their rows reference the project. Each goes through the project chats' own
     delete, which stops a running chat turn and sends `projectChat.deleted`.
  5. **`deleteProject`** removes the row. `project.deleted` is sent, and the marks are cleared.

  If an unexpected error stops it partway, the cards already deleted stay deleted. The project and its remaining
  cards are unmarked, and the error goes back to the page. A remaining card may have had a turn interrupted in step
  2, or a background start that stood down. Its turn end stored no report and no chat, so the card would be left
  "working" with nothing running. Each such card is put back the way a cut-off turn is: its session is marked not
  running, and the card gets the usual cut-off error line in its lane, with Retry.
- **The trust probe stands down:** `checkTrust` reads the project again after the probe answers. If the project is gone
  or going, it writes nothing and sends no event. Otherwise a late `project.updated` would bring the project back onto
  open boards.
- **Events:** `project.updated` now carries `color`. A new `{ type: "project.deleted"; projectId }` follows the
  `card.deleted` event of each of its cards.

### Where the color shows

A small shared building block, `components/ui/ProjectDot.tsx`, renders `<span data-project-color={color}
aria-hidden="true">`, a circle of `--project-dot-size`.

- **Card tiles (`CardTile`), both layouts and Compact:** the tile's left border becomes a `--project-stripe-width`
  stripe in `var(--project-color)`. `ProjectRow` and `ProjectPanel` pass their project's color as a new `projectColor`
  prop.
- **The board's project headings (`ProjectHeading`):** a dot before the name, in both layouts.
- **The card page's top band:** a label at the start of the title group, before the title: the dot and the project
  name, in `--text-md` muted text. The label is no wider than `--card-project-label-max-width` (160px): a longer
  name ends in an ellipsis on one line, and never wraps or pushes the title. When the band wraps, the label stays
  with the title. The title's hover card is unchanged, and it shows the full name.
- **For you (`ForYouEntry`):** the entry's left border becomes a `--project-stripe-width` stripe in
  `var(--project-color)`, as on a tile, set through `data-project-color` on the entry. The project name stays in the
  entry's title line, with no dot.

### Live updates

- **The board** already upserts on `project.updated`. On `project.deleted` it drops the project and any of its cards.
- **For you** also reloads on `project.updated` and `project.deleted`.
- **The card page:** `applyCardEvent` patches `projectColor` and `projectName` on a `project.updated` for the card's
  project. A removal reaches the page as its card's `card.deleted`, which already sends it back to the board.

### The Projects page

- **Where:** `/projects`, `pages/Projects.tsx`. The ☰ menu gains **Projects** ("Colors, trust and removing a
  project"), above Role prompts. The ☰ button looks current on `/projects` too.
- **What it loads:** it calls `GET /api/projects` when it opens and again when the stream reconnects. It upserts on
  `project.updated` and drops a project on `project.deleted`.
- **Its look:** a page title and a subtitle ("Every repo on the board. Add one from the Board."), then a `Panel` per
  project, styled like the Role prompts page. Each panel holds:
  - **the heading:** the dot, the name and the path in mono;
  - **the trust warning with Check again.** It moves out of `ProjectHeading` into a shared `TrustWarning` component,
    so the board and this page show the same thing;
  - **Color:** a radio group of 8 swatches. Each is a native radio with the color's name as its label (visually
    hidden, and also the `title`). The current one has a ring. Picking a swatch saves at once with `PATCH`. A failure
    shows an error line, and the swatch goes back to the stored color;
  - **Remove project:** a quiet button at the panel's end.
- **The confirm:** pressing Remove project puts a confirm row in the panel, in Delete card's warning style. It fetches
  the preview and shows "Counting the cards…" until the numbers arrive. Then it says, for example:
  - "Remove claude-hive? Its 7 cards are deleted with their worktrees, branches and history. 3 of them have work that
    isn't on main, which is lost. The folder and its main stay as they are."
  - With no unlanded work, the second sentence becomes "None has work that isn't on main."
  - With no cards: "Remove claude-hive? It has no cards. The folder stays as it is."
  - When the project has chats, a sentence names them: "Its 2 chats are deleted too." after the card sentences, or
    "Its 2 chats are deleted." with no cards ("Its 1 chat is …" for one). Without chats the wording is as above.
  - If the count fails, its reason shows in place of the numbers, and Remove stays available.

  **Remove** and **Cancel** follow. Escape cancels. While removing, the row says "Removing…". A refusal shows in the
  row.
- **After a removal:** a clean one drops the panel. One that left something in git puts a note at the top of the page,
  "claude-hive was removed. Left behind: …". The note lists each line and stays until you leave the page.
- **With no projects:** "No projects yet. Add one on the Board.", with a link to the Board.

### Docs that change

- **`CONCEPT.md`:**
  - **The Page:** a **Projects** bullet behind the ☰ menu: each project's color, trust warning and Remove.
  - **Key Concepts, Project:** a project has a color, picked for it and changeable on the Projects page. Removing a
    project deletes its cards as Delete card does, and never touches the folder.
- **`ARCHITECTURE.md`:**
  - **Data Model:** `Project` gains `color`.
  - **API:** `PATCH /api/projects/:id` with `{ color }`, `GET /api/projects/:id/removal` and `DELETE /api/projects/:id`.
  - **Card Moves:** a row "any | Its project is removed | Gone, as when you delete it".
  - **Frontend:** the project palette is named by hue, and `[data-project-color]` maps a key to its token.
- **A changelog entry,** `project-colors`, that cites `delete-a-card` and `card-page-top-band`.

## Open questions

- **Q:** Should the picker mark colors that other projects already use? **Default:** no. Repeats are allowed, and
  with more than 8 projects they can't be avoided.
- **Q:** Should the board's tile Delete gain the "left behind" notice that a project removal shows (the known gap in
  `delete-a-card`)? **Default:** no, that's a separate card.

## Alternatives considered

- **Putting the color on `CardSummary`:** every color change would need an event for each card, and a missed event
  would leave a stale color.
- **Tokens named by slot (`--color-project-1`):** names that are neutral about the look, but the picker would have to
  say "Color 3" to you and to a screen reader.
- **Counting unlanded work by lane** (every card from Refine to Ship): no git needed, but a fresh Refine card would
  count as having work. The brief asks for real work.
- **Fetching origin before counting:** opening the confirm could take up to a minute, for a count that's only a
  warning.
- **Waiting for a card's delete that's already running, instead of refusing:** more code, for a race that's seconds
  long and that you can simply retry.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead and 1 chunk.** The lead does the shared types (`PROJECT_COLORS`, `ProjectColor`,
  `ProjectRemoval`, `UpdateProjectBody`, `project.deleted`), the backend (column and backfill, picking,
  `removeProject` with the `deleteCardNow` split, the endpoints, the trust-probe stand-down, and their tests) and the
  docs. Once the API is settled, one subagent builds the whole frontend: tokens and the `global.css` mapping,
  `ProjectDot`, the four surfaces, live updates, the Projects page and the menu entry. The lead then integrates and
  checks the result in the browser against the How-to-verify bullets.
- **Opus 5.5 lead, Sonnet 5.5 for the frontend.** The removal's refusals, marks and stand-downs are where the risk is.
  The frontend follows a settled API and existing patterns (Delete card's confirm, the Role prompts page).

## Amendments

- 2026-11-28: The removal preview now says Ideas and Done cards are skipped by lane, and that Park's slice must make a parked card with a branch count. The old reason, "they have no branch", was wrong for a landed card, whose row still names its deleted branch, and won't hold for parked cards.
- 2026-11-28: For you entries show the project's color as a stripe on their left border, as tiles do, not as a dot before the name; the Outcome and Design say so. You asked for the board's colored line on For you in Try it.
- 2026-11-28: Removing a project deletes its chats after its cards and before the project row, the preview returns `{ cards, unlanded, chats }`, and the confirm names the chats; the Outcome, How to verify and Design say so. Project chats arrived on main after the spec was written, and your Change the code answer asked for the confirm to name them.
