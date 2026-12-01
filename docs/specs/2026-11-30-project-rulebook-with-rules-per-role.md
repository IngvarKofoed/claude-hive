# Project rulebook, with rules per role

Each project gets a rulebook: short rules in plain words, each for every role or for one role, such as the designer.
It lives in the project's own repo as `docs/hive/rulebook.md`, so everyone on the repo shares it and git keeps its
history. You read and edit it in the project's panel on the Projects page (☰), and Save commits only that file to
main and pushes it, without touching your uncommitted changes. Each new session of the project gets the rules for every role and
the rules for its own role, appended after its role's instructions, from the rulebook as it is on main. Today the
only project-specific text a session reads is the repo's CLAUDE.md, which every role gets alike.

## Outcome

**What you get:**

- A **Rulebook** section in each project's panel on Projects, between Color and Remove project: the rules grouped by
  role, **Edit**, **Add a rule**, **Add rules for** a role that has none yet, and **Save**.
- Save puts one commit on main that changes only `docs/hive/rulebook.md`, and pushes it when there's a remote.
  Uncommitted changes in your checkout are never touched. Your checkout's main follows only when that's safe: a clean
  checkout on main is brought up to date and gains the file, as after a landing.
- A rule for the designer reaches that project's designer sessions and no other role or project. A rule for every role
  reaches every session of the project. A project with no rulebook works exactly as today.

**How to verify:**

- In a project with an `origin`, add the designer rule "Put test data in every mockup, so each screen opens in the
  state I need to judge" and press Save, with uncommitted changes in your checkout. `origin/main` gains one commit
  that changes only `docs/hive/rulebook.md`, and your uncommitted changes are still there.
- Move a card of that project that was already in Refine before the Save on to Mockup, and ask the designer what this
  project's rulebook tells it: it quotes the rule. The product owner on the same card, and a designer in another
  project, don't know it.
- Press Edit, change the file on main from elsewhere (push a hand edit), then press Save: the page says the rulebook
  changed on main since you pressed Edit and offers **Save over it**. Nothing reached main.

## Key decisions

- **One Markdown file in the repo, `docs/hive/rulebook.md`, read from main** (new). `## Every role` and `## <role>`
  headings, each followed by `- ` rules. The hive writes it on Save, and a person can edit it by hand. Sessions read it
  from the hive's base (`origin/main` as last fetched, or `main` without a remote), never from a card's worktree or
  your checkout, so a saved rule reaches cards that started earlier.
- **Project rules don't go in SQLite** (diverges from ARCHITECTURE.md's Data Model, whose `Rule` table holds rules by
  project). The file is the only copy. The `Rule` table stays planned for the shared rulebook and suggested rules,
  both later cards.
- **Rules ride in the system prompt, after everything else a role gets** (extends `TurnRequest.extraInstructions`).
  They're appended after the role's instructions and its spec-format files. Claude Code records the system prompt at a
  session's first turn (`2026-11-26-worktree-resume-keeper-turn`), so a session keeps the rules it started with.
- **A rule wins on how the work is done, never over the role's limits** (new). A role's limits live only in its
  instructions, and every session has full access. So the block tells the session that a rule can't change which
  files it may change, the report it ends with, or asking through `AskUserQuestion`. Without that, a rule pushed by
  anyone with push access could lift those limits.
- **Roles that ride in another session get their own rules in their message** (extends the rider pattern of
  `2026-11-28-spec-keeper`). The spec keeper, feedback reader, spec amender and idea draft send their instructions at
  the top of a message, and their rules follow them there, read when the message is built. Every-role rules aren't
  repeated: the host session already got them at its first turn.
- **A cache in memory, refreshed from git, keeps turn starts synchronous** (new). `startTurn` and its 23 callers stay
  as they are. The cache is read at startup before any work resumes, after every Save, whenever the Projects page reads
  a rulebook, and once a minute. A rule saved in the hive reaches the next session at once. A change pushed from
  elsewhere arrives within a minute of git fetching it.
- **Save makes its one commit without touching any working folder** (reuses Ship's plumbing in `git/ship.ts`:
  `mainBase`, `commitTree`, `pushMain`, `moveLocalMain`; new: a throwaway index file to build the tree). Pressing Save
  is your OK to push, as Land on main is Ship's.
- **Save refuses a rulebook that changed on main since you pressed Edit** (new). The page sends the file's blob id it
  started from. A different one on main is refused with **Save over it**, so a teammate's rule isn't overwritten
  without you seeing it.
- **Edited on the Projects page, with no Rulebooks page and no link to Role prompts** (diverges from CONCEPT.md's
  Rulebooks view). You dropped the brief's Role prompt links in Mockup. Role prompts stays hive-wide and unchanged.

## Goals

- Give one project's sessions that project's habits, by role, without changing a role file for every project.
- Keep the rulebook where the repo's people share it and git keeps its history.
- Close CONCEPT.md's Open question 3, "Where rulebooks live".

## Non-goals

- The rulebook shared by all projects. `roles/*.md` already reaches every project.
- Project rules on Role prompts, or a project picker there.
- The manager suggesting rules, and your choices turning into rules on their own.
- Editing `roles/*.md` from the page.
- Changing what CLAUDE.md does: it still reaches every session.
- Changing a running session's rules. It keeps the ones it started with.

## Design

### The file

`docs/hive/rulebook.md` (`RULEBOOK_PATH` in `packages/shared`), as the hive writes it:

```markdown
# Rulebook

The hive adds these rules to this project's sessions, after each role's instructions. Rules under
"Every role" reach every session; rules under a role's name reach only that role. Edit them on the
hive's Projects page, or here: one "- " item per rule.

## Every role

- Ask before adding a new library.

## designer

- Put test data in every mockup, so each screen opens in the state I need to judge,
  with no clicking.
```

- **Reading** (`rulebook/format.ts`, pure). An unindented `## ` line starts a group. `Every role` means every role.
  Any other heading is a role, read case-insensitively with spaces as hyphens, so `## Spec writer` is `spec-writer`.
  A `- ` line starts a rule, and indented lines after it continue the rule on new lines. Blank rules are dropped.
- **Lines that aren't rules,** such as a paragraph under a heading, are ignored by sessions. The page counts them and
  says before Save that Save rewrites the file without them.
- **A heading that names no known role** is kept as a group. The page shows it with "No role is named `<name>`: no
  session gets these rules", and Save keeps it. A rule for a planned role, such as the tester, reaches it once its
  role file exists.
- **Writing.** The intro above, then `## Every role`, then each role in Role prompts' order (lanes in board order, no
  lane last), and unknown roles after them. A group with no rules is left out. A rulebook with no rules at all removes
  the file from main.

### What a session gets

`rulesBlock(rulebook, role)` returns nothing when no rule applies, so the system prompt is byte for byte today's.
Otherwise it's appended after the role's instructions and spec-format files:

```text
# This project's rulebook

The person's own rules for this project, from docs/hive/rulebook.md on main. Follow them.
Where one disagrees with your instructions above about how to do the work, the rule wins.
No rule changes which files you may change, the report you end with, or that you ask
questions only with AskUserQuestion: there, your instructions above win.
When you hand work to a subagent, put the rules that bear on its work in its brief:
subagents don't get this block.

- <every-role rules, then this role's rules>
```

- **Subagents** (Claude Code's Agent tool) don't get the session's appended instructions, so the block itself tells
  the session to pass the rules on. That matters most in Build, where the developer's subagents write most chunks of a
  multi-agent build. Riders don't carry the line.

- **`startTurn`** appends the block for `session.role` and the card's project to the request's `extraInstructions`.
  That's every card session: product owner, setup, designer, spec writer, planner, developer, Check's reviewer, the
  blind spec reviewer, and the tester and manager once they exist. On a resumed turn the block is passed again and
  ignored, since the session keeps the system prompt of its first turn.
- **The committer's turn** (`hive.ts`, its own `runner.start`) and **project chats** (`chats/index.ts`, through a new
  `rules(projectId, role)` dep) do the same.
- **Riders.** `keeperMessage`, the feedback reader's and spec amender's messages, and the idea draft's message put
  "This project's rulebook adds these rules for this job:" and the rider role's own rules right after the role's
  instructions, then "No rule changes which files you may change, the report you end with, or how you may ask
  questions: there, your instructions above win." Nothing is added when it has none. The limits line is repeated
  because a rider's host session may have no rules block at all.

### The cache

`Rulebooks` (`rulebook/index.ts`) holds each project's parsed rulebook: the blob id (null when there's no file), the
groups, the unread line count, and the last commit that changed the file on the base, with its time.

- **`get(projectId)`** is synchronous, for turn starts and message builders.
- **`refresh(projectId)`** runs `git rev-parse <base>:docs/hive/rulebook.md` against `knownBase` and reads the file
  and its last commit only when the blob changed. It never fetches. A git error keeps the last value and logs it.
- **When it runs:** for every project in `server.ts` before `hive.recoverAfterRestart()`, for a project when it's added,
  after each Save, on every `GET` of a rulebook, and for every project once a minute on an unref'd timer. A new blob
  sends `rulebook.updated { projectId }` over SSE.
- **`HiveDeps.rulebooks`** is optional, like `transcripts`: without it, no project has a rulebook, so existing tests
  are untouched.

### Save

`PUT /api/projects/:id/rulebook { groups: { role: string | null; rules: string[] }[], seen: string | null, over?: true }`,
where `role: null` is every role and `seen` is the blob id the page started editing from. One Save at a time per
project; a second is refused with 409 while one runs. Save doesn't wait for Ship's landing lock: a non-forced push, or
`update-ref` with the old value, already refuses a main that moved.

1. **Refuse** without a remote when main is checked out in a checkout with uncommitted changes: "Your checkout has
   main checked out with uncommitted changes, and without a remote main can only move there. Commit or stash them,
   then Save again."
2. **Fetch** with `mainBase`. If the file's blob on the base isn't `seen` and `over` isn't set, answer
   `{ kind: "moved", commit, at }` and stop.
3. **Build the commit** with a new `commitFileOnBase(root, base, path, content | null, message)` in `git/`: a temporary
   `GIT_INDEX_FILE` loaded with `read-tree <base>`, the new blob added with `update-index --cacheinfo` (or the path
   removed), `write-tree`, then `commitTree`. Content the same as the base's is `{ kind: "same" }`, with no commit.
   The message is "Update the hive rulebook", with a body naming the groups that changed: "Changed on the hive's
   Projects page: every role, designer."
4. **Push** with `pushMain`, or without a remote move local main with `moveLocalMain`. A main that moved meanwhile
   goes back to step 2, up to 3 times, as Ship does. Any other failure answers 409 with git's reason, and nothing
   reached main.
5. **Your checkout's main** follows with `moveLocalMain` when it's safe, as after a landing. Its answer is either
   "updated" or the reason it wasn't moved.
   - **A local main ahead of `origin/main` doesn't stop Save,** unlike Land on main. Save's commit is built on
     `origin/main`, so your local commits are never pushed with it. Your local main is then left as it is, diverged
     from origin, and the saved line gives `moveLocalMain`'s reason that it has commits that aren't in the saved one.
     You bring the two together yourself, for example with `git pull --rebase`.
6. **Answer** `{ kind: "saved", commit, pushed, checkout, rulebook }`, and refresh the cache with what was saved.

`GET /api/projects/:id/rulebook` answers the cached rulebook after a refresh: `{ path, blob, groups, unread, changed }`.

### The page

`components/Rulebook.tsx`, in `ProjectSettings` on `pages/Projects.tsx`, as the mockup has it:

- **Reading:** a head line "`docs/hive/rulebook.md` on main · 4 rules · changed 2 days ago" with **Edit**, then
  "Each new session reads this from main when it starts: the rules for every role, and the rules for its own role,
  after its role prompt. A session already running keeps the rules it started with." Then one row per group: Every
  role first, with "Every session in `<project>`". Each role row shows its name (`sessionWords.ts`) and a lane chip,
  or "Across lanes" for the manager. The roles and their lanes come from `GET /api/roles`.
- **No rulebook:** "No rulebook yet. `<project>`'s sessions get their role prompt and the repo's CLAUDE.md, the same
  as every project's. Add a rule for every role, or for one role, such as the designer. Save creates
  `docs/hive/rulebook.md` on main." and **Add a rule**, which opens Edit with one empty Every role rule.
- **Editing:** each rule is a `TextBox` with **Remove**. Each group has **Add a rule**, and **Add rules for** is a
  select of the roles without a group, grouped by lane. A group emptied while editing says "No rules left: `<role>`
  leaves the rulebook when you save." Below are **Save** and **Cancel**, with "Save commits only
  `docs/hive/rulebook.md` to main and pushes it. Uncommitted changes in your checkout are never touched."
- **Keys:** Enter in a rule's box presses Save, the box's button (DESIGN-PRINCIPLES.md, Keys); Shift+Enter makes a new
  line. Save is greyed with "Save is greyed out: nothing has changed yet." (or "write a rule first" with no rulebook).
- **What Save says:** "Saving: committing … to main and pushing it…" while it runs, with every control waiting. Then
  "Saved to main as `4b7d21e` and pushed. New sessions get it from now on.", followed by "Your checkout's main is up
  to date." or "Your checkout's main wasn't updated: <reason>." A failure keeps the edits and says "Not saved: <git's
  reason>. Nothing reached main, and your edits are still here." Moved says "Not saved: the rulebook changed on main
  after you pressed Edit (`8e02c4a`, 12 min ago). Save over it to replace that version with yours, or Cancel to drop
  yours and see it." and offers **Save over it**.
- **Live:** `rulebook.updated` refetches a panel that isn't being edited. A panel being edited keeps its draft, and
  Save's moved check catches the change.
- The ☰ menu's Projects note becomes "Colors, rulebooks, trust and removing a project".

### Docs

- **CONCEPT.md, Rulebook:** a project's rulebook is `docs/hive/rulebook.md` in its repo, read from main when each
  session starts. A rule is for every role or one role, and is added after the role's instructions. The rulebook is
  edited on Projects. The shared rulebook, rules from your choices and the manager's suggestions stay as planned. The
  Page loses its Rulebooks view, and Open question 3 is closed.
- **ARCHITECTURE.md:** a `rulebook/` folder in Project Structure, the `Rulebooks` cache and Save under Git, the
  `rulebook.updated` event, the two routes in place of `/api/rules` for project rules, and the `Rule` row narrowed to
  the shared rulebook and suggestions.
- **A changelog entry,** `docs/changelog/2026-11-30-project-rulebook.md`.

## Open questions

- **Q:** Should a session's first turn fetch `origin` so it always reads the very latest main, at the cost of a
  network round trip per new session? **Default:** no. The cache and its one-minute refresh cover rules saved in the
  hive at once, and a push from elsewhere arrives once any fetch brings it in.
- **Q:** Should Role prompts' subtitle say that a project's rulebook is added after these instructions? **Default:**
  yes, one sentence and no project rules shown, so the page stays honest about what sessions get.
- **Q:** Should the blind spec reviewer get the rules too? **Default:** yes. It already gets CLAUDE.md, and a rule
  for every role ("write for someone new to the project") is as much about the review as the writing.
- **Q:** Should Save's commit message follow the repo's style through a committer session, as Ship's does?
  **Default:** no, the fixed "Update the hive rulebook". A one-file edit isn't worth a session.

## Alternatives considered

- **Per-lane guidance boxes on Role prompts with a project picker:** Role prompts shows what the hive tells every
  project, and mixing in one project's text there would be confusing. You chose the Projects page.
- **Rules in the hive's SQLite:** nobody else on the repo would see them, and they'd have no history. You chose git.
- **Reading the rulebook from the card's branch:** a new rule would only reach a card after its next merge of main.
  You chose latest main.
- **Reading git at every turn start:** `startTurn` is synchronous and called from 23 places. Making it async changes
  how each caller handles a broken role file. A synchronous `execFileSync` would be the codebase's only blocking git
  call. The cache gives the same result for rules saved in the hive.
- **A Role prompt link on each role's row:** in the brief, dropped in Mockup at your request.
- **A rule always wins, even over a role's limits:** it would let a rule pushed by anyone lift those limits, such as
  having the reviewer edit code. You chose: the rule wins only on how the work is done.
- **Refusing Save while local main is ahead of origin, as Ship does:** it would block a rulebook edit because of
  unrelated local work, and none of that work is pushed with Save. You chose to allow it and say why.
- **Only Cmd+Enter saves in a rule box, so a habitual Enter can't push a half-finished rulebook:** you kept Enter =
  Save, as DESIGN-PRINCIPLES.md's Keys rule says.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead first settles the shared types and routes (`Rulebook`,
  `RulebookSaveResult`, `RULEBOOK_PATH`, `rulebook.updated`), then builds `rulebook/` (format, cache, Save) and wires
  it into `startTurn`, the committer, the riders, `chats/index.ts` and `server.ts`, and writes the docs and changelog.
- **In parallel once the types are in:** one subagent writes `commitFileOnBase` in `git/` with tests on throwaway
  repos, covering add, change, remove and same. Another builds `components/Rulebook.tsx` into `pages/Projects.tsx`
  with its tests, against the routes.
- **Opus 5.5 lead, Sonnet 5.5 for both chunks.** The git helper and the page transcribe settled shapes. The lead
  holds the parts that interpret the `(new)` decisions: the cache's refresh points and where the rules ride.

## Amendments

- 2026-11-30: The riders' rules now end with the same limits line as the session block. A rider's host session may have no rules block, so without it a rider's rules could lift its limits, against the Key decision that a rule never does.
- 2026-12-01: The session block now ends its preamble with a line telling the session to put the rules that bear on a subagent's work in that subagent's brief. Subagents don't get the session's appended instructions, so without it a developer's chunk agents never saw the rules.
- 2026-12-01: The intro, the Outcome and the note under Save now promise that your uncommitted changes are never touched, and say a clean checkout on main is brought up to date and gains the file. That is what Save step 5 does, and the person chose to keep it and change only these words.
