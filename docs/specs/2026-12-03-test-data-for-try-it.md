# Test data for Try it

Try it opens on an empty app when a project has no local data: setup only copies what your checkout already has, at
Refine, before the feature exists, and no role makes test data. This adds the **seeder**, a Sonnet role listed under
Try it, that runs the first time a card enters Try it, before the app starts. It puts the app's data in the state the
spec's How-to-verify bullets start from, following the project's rules for it, and only inside the card's worktree:
setup now points an app's own data at `.hive-data/`, a folder in the worktree that git ignores, and anything the data
points at is a throwaway made there too. A seeder that fails never holds Try it back. The same card gives every role a
one-line description, kept in its role file and shown in the rulebook's role picker and on Role prompts.

## Outcome

**What you get:**

- **Try it opens on test data** the first time a card gets there: the seeder prepares it while the card shows ▶ working,
  and Try it's new **Test data** section says what it made and where, or why it made none.
- **Kept inside the worktree:** the app's data lives in the worktree's `.hive-data/`, and the seeder is told to make
  anything the data points at a throwaway there and to leave your own data, repos and services alone. In claude-hive, a
  card's app gets a hive database of its own there, not `/tmp`.
- **Fresh data when you want it:** Prepare test data again, in the Test data section, runs the seeder again on any
  visit.
- **A seeder that doesn't finish never holds you up:** the app starts on the data as it was left, with a line and Retry.
- **Every role says what it does** in one line: in the rulebook's Add rules for list and beside each group of rules, and
  at the top of each role on Role prompts.

**How to verify:**

- **The rule reaches the seeder:** in claude-hive's rulebook on Projects, Add rules for lists Seeder under Try it with
  its line. Move "Add cards in all lanes" to it and Save.
- **A first visit:** take a small claude-hive card to Try it. While the seeder works, the card is ▶ working, Send back
  and Accept are greyed, and The app says it starts once the seeder is done. Then the app opens on a board with cards in
  every lane, Test data lists what was made in `.hive-data/`, `git status` in the worktree shows nothing, and your own
  hive's board has no new project or card.
- **Stop:** on another card, press Stop while the seeder works. The app starts on the data as it was left, with "The
  seeder was stopped." and Retry. Retry stops the app, runs the seeder again, and starts the app after.
- **A later visit:** Send back a bug and let the card return to Try it. No seeder runs, the app opens on the data you
  left, and a note says so. Prepare test data again then stops the app, runs the seeder, and starts the app after.
- **No data inside:** a card whose setup reports its data outside the worktree (a Postgres server, say) enters Try it
  with the app starting at once and "No test data: …" giving the reason.

## Key decisions

- **A seeder role in Try it** (new). `roles/seeder.md`: `lane: tryit`, `model: sonnet`, `kind: work`. It's hands-off:
  nobody chats with it and its questions are refused, as the setup's and the tester's are. Its session is filed under
  Try it, labelled "Test data", and its messages show in Try it's chat as "Seeder". Sonnet, because the work is
  following written state and rules into data, as the setup and the tester do.
- **The app starts after the seeder** (diverges from `2026-12-02-tester-in-check-for-web-apps`, where the hive runs the
  app during the tester's turn; follows setup's own precedent). The hive doesn't run the app while the seeder works. The
  seeder writes the data with the app's own seed commands, by writing its data files, or by starting the app briefly
  with setup's commands on the card's ports, stopping everything it started, as setup checks its commands. Then the
  hive sweeps the card's ports from inside the worktree and starts Try it's app, so data written to files shows.
- **Once per start by itself, again on request, decided in code** (extends `testerPlan`). `seederPlan()` in
  `board/moves.ts` picks `run` or why not. It runs by itself only when the card enters Try it with `Card.seed` null on
  the first Try it visit since its last start, and again whenever you press **Prepare test data again** in the Test
  data section. The outcome is stored as `Card.seed`, so later visits, a restart and Park all know.
- **It never holds the card back** (diverges from CONCEPT's "The plan's usage limit doesn't stop a card"). The seeder
  isn't in `waitsOnApi` and gets no pending retry: a limit, an API failure, Stop, `blocked`, no report, its 10 minutes
  running out and a restart all end it, and the app starts at once, with a line and Retry. A pending retry would stop
  the app under you once the limit lifted.
- **Stop joins Try it's lane actions, only while the seeder runs** (extends `LANE_ACTIONS`). Send back and Accept are
  greyed meanwhile with one reason. The feedback reader's pick keeps no Stop, as today, so Stop on the lane bar never
  sits beside The app's own Stop meaning something else.
- **`.hive-data/`, ignored by its own `.gitignore`** (new). The hive makes `<worktree>/.hive-data/` holding a
  `.gitignore` of `*` at every setup start, so the folder is git-ignored in any project without touching a tracked file
  or `.git/info/exclude`. Being git-ignored, it's covered as it stands by the tester's set-aside, Park and Delete, and
  never lands.
- **Setup reports where the data lives** (extends `SETUP_SCHEMA`). Setup points the app's data into `.hive-data/` where
  an environment variable or flag allows, and reports `data`: in the worktree, outside it, or none. Plain code reads
  that field; the seeder never runs for data outside, or for a setup from before the field.
- **One line per role, in its file** (extends the role front matter). A `description:` line in each `roles/*.md`, read
  by `parseRole` into `RoleInfo.description`. Add rules for becomes a list of buttons, each with the role's name and
  line (diverges from the native `<select>`, whose options can't hold a second line).

## Goals

- Try it opens on data that lets you check the spec's bullets without making it yourself.
- Rules like "Add cards in all lanes" have a role that acts on them.
- The data, and everything it points at, stays inside the card's worktree.
- Make it plain which role a rule is for.

## Non-goals

- Seeding for the tester in Check, or again by itself on a later Try it visit.
- Changing what setup copies from your checkout, or when it runs.
- Cards with no page to open (native apps, libraries, command-line tools).
- Enforcing the worktree boundary in code: like every role's limits, it lives in the role's instructions, and the
  seeder gets your MCP servers as every role but the tester does.
- Moving claude-hive's rule from feedback-reader to the seeder: you do that on Projects.

## Design

### When the seeder runs

Every path that enters Try it (a passing Check round, Move on, the keeper's answers, a batch with nothing to ask)
today calls `startApp`. They call `openTryIt(cardId)` instead, which runs `seederPlan(card)` when the seeder is due and
`startApp` otherwise. Back to Try it from Ship and a startup restart are later visits, and only start the app.

`seederPlan()` picks one, first match winning, checking the setup's status first as `testerPlan` does:

| Plan | When | What you see |
| --- | --- | --- |
| `setup-failed` | setup failed or never ran | "No test data: the worktree's setup didn't finish." |
| `no-page` | setup has no entry to open (`openStart`) | nothing in the chat; Test data: "None prepared: the app has no page to open." |
| `outside` | `setup.data.kind` is `outside` | "No test data: <project> keeps its data in <where>, outside the worktree, so the seeder didn't run." |
| `no-data` | `setup.data.kind` is `none` | "No test data: the app keeps no data." |
| `data-unknown` | `setup.data` is null: a setup from before the field | "No test data: this worktree was set up before the hive tracked where the app keeps its data. Prepare it again, then Prepare test data again." |
| `run` | otherwise | the seeder starts |

Every plan but `run` stores `Card.seed = { state: "none", reason }` and starts the app at once. A setup still running
when the card enters Try it is waited for: its end opens Try it, running `seederPlan()` then, instead of only starting
the app. Meanwhile the card needs you as Try it did before, not ▶ working, and nothing more is refused. The wait is
kept in memory: a restart before the setup ends marks the setup failed, as it does today, and the card stays without a
seed until you press Prepare it again, then Prepare test data again. A later visit with a seed that ran adds the note "The test data is as you left it: the seeder runs only the first time a
card enters Try it."

### The seeder's turn

`startSeeder(cardId)` makes sure `.hive-data/` exists, stores `seed = { state: "running", rules, startedAt }`, where
`rules` are the project's rules for the seeder as `Rulebooks` holds them now, and notes "The seeder is putting test
data in the app, so the How-to-verify checks start where they should. The app starts when it's done." While the limit
hold stands it doesn't start: the run ends as "The seeder didn't run: the 5-hour limit holds. It resets at 15:50. Retry
then."

Its message gives:

- the spec's path, its What you get and its How-to-verify bullets (`whatYouGet`, `howToVerify`);
- where the app keeps its data (`setup.data`), the data folder's absolute path, the card's ports, and setup's start
  commands with their folders and ports;
- what setup reports as shared with your checkout, which it must not touch;
- on Retry and Prepare test data again, that the data may already hold what the last run made, or what you changed
  while trying, to bring to the state rather than repeat.

The project's rules arrive as for every session, in `rulesBlock()` for the role `seeder`.

**`roles/seeder.md`** tells it:

- **Inside the worktree only:** write only the app's data in the worktree, the data folder or a git-ignored data file
  setup copied. Anything the data points at (a repo, a folder, an upload) is a throwaway it makes inside the data
  folder. Never your checkout, your home folder, `/tmp`, or anything listed as shared.
- **At rest:** nothing that makes the app act beyond the worktree when it starts: no queued jobs, nothing marked as
  running, no real addresses, mail, payments or paid services.
- **How:** the app's own seed or admin commands where it has them; or writing its data files; or starting the app
  briefly with setup's commands on the card's ports to use its API, stopping everything it started. Never an app on
  any other port, the person's own copy included.
- **No code:** no tracked file changed, no commit; `git status` shows nothing new when it's done.
- **No questions,** and `blocked` only when the state can't be reached, saying what it made first.

**It ends however it ends** in the same steps: `seed` is written, the card's ports are swept from inside the worktree
(`stopCardServers`), `git status --porcelain` is read and any change it shows is noted as uncommitted work in the
worktree, then `startApp` runs unless you stopped the app, and the card needs you.

| Seeder's end | `seed.state` | The chat |
| --- | --- | --- |
| `done` | `ready`, with `made` and `where` | the seeder's messages, then "The test data is ready. The app is starting at <url>." |
| `blocked` | `didnt-finish`, with its reason and `made` | "The seeder couldn't finish the test data: <reason> Try it opened anyway, on the data as it left it." |
| No report | `didnt-finish` | "The seeder didn't return a report. Try it opened anyway, …" |
| Stop | `didnt-finish` | "The seeder was stopped." |
| Its 10 minutes | `didnt-finish` | "The seeder ran longer than 10 minutes and was stopped." |
| Failed | `didnt-finish` | "The seeder failed: …", or the plain limit line (`plainLimitLine`) |
| A restart | `didnt-finish` | "The seeder was cut off by a restart." |

Every `didnt-finish` line carries Retry. The 10 minutes are setup's limit (`setupLimitMs`), shared. A limit hit sets
the hold quietly (`hit({ quiet: true })`), as a talk turn's does, so hands-off turns wait for it, but leaves no
`retryOnLift`.

**Retry** stops Try it's app (`apps.clear`), and runs the seeder again in the same session with its last message,
through `startSeeder`, so the hold is checked again. The app starts at its end as above.

**Prepare test data again** (`POST /api/cards/:id/seed`) is the same run on request, on any visit: it runs
`seederPlan()` again, so a setup made good by Prepare it again now seeds, and a plan that still isn't `run` only
stores its new reason. For `run` it stops the app and goes through `startSeeder` as Retry does, resuming the seeder's
session when there is one. It's refused with a 409 outside Try it, while the seeder or another turn runs, while the
setup runs, and while the card moves.

### While it runs

- **The card is ▶ working** and off Home. It joins Home, and notifies, once the seeder ends and the app starts.
- **Lane actions:** `LaneActionInput` gains `seeding` (from `CardDetail.seed.state === "running"`). Stop is offered in
  Try it only while `seeding`. Send back and Accept are greyed with "The seeder is preparing the test data. Wait for
  it, or Stop it to try the app as it is." Park works as everywhere.
- **Server guards,** with 409s: Accept and Send back with the same line; the app's Start and Restart with "The app
  starts once the seeder is done."; Prepare it again with "The seeder is preparing the test data. Prepare it again once
  it's done." `startApp` itself does nothing while `seed.state` is `running`, so a setup's end can't start the app
  mid-seed.
- **Park and Delete** stop the seeder as they stop any turn. Park's reset adds `seed: null`, so a new start seeds
  afresh. `git worktree remove --force` takes `.hive-data/` and the throwaway repos in it with the worktree.
- **At startup,** a Try it card whose `seed.state` is `running` with no live turn ends as cut off (above) before the
  startup start of Try it apps, which then starts its app as today. The seeder isn't resumed.

### The data folder and setup

`ensureDataFolder(worktree)` in `git/index.ts` makes `.hive-data/` with a `.gitignore` of `*`, without touching
anything already there. It runs at every setup start and every seeder start. `listLocalFiles` then lists the folder as
one git-ignored entry, so the tester's `setAside` / `putBack` carry it with no change.

Setup's message names the folder by its absolute path. `roles/setup.md` gains:

- **The app's own data:** where the app keeps its data (a database, uploads, a state folder) outside the worktree and
  an environment variable or flag can move it, point it into the data folder, by its absolute path, never `/tmp` or a
  folder in the person's home. A git-ignored data file copied from the checkout stays where it is.
- **Report `data`:** `kind` `worktree` (in the data folder, or a copied file), `outside` (a server database, a
  container, a fixed path outside), or `none`; and `where`, relative to the worktree, or the place outside.

`SETUP_SCHEMA` gains `data: { kind, where }`, and `SetupReport.data: SetupData | null`, null for a setup from before.
Setup's note in the chat adds "The app's data: <where>."

### The report, data and API

- **`SEEDER_SCHEMA`** in `spec/reports.ts`, blockable like every report: `summary`; `made: string[]`, one line per
  thing it made (what a `blocked` run made before it stopped); `where`, the data's place relative to the worktree.
  `ROLE_TURNS.seeder = { report: SEEDER_SCHEMA }`: no hive tools, no browser.
- **Shared types:** `SeedRun { state: "running" | "ready" | "didnt-finish" | "none"; reason; summary; made; where;
  rules; startedAt; endedAt }`. `CardDetail.seed: (SeedRun & { laterVisit: boolean }) | null`, where `laterVisit` is
  true once the card has entered Try it again since the run. `ChatAuthor` gains `seeder`. `SetupData { kind, where }`.
  `RoleInfo.description: string | null`.
- **Database:** `cards.seed` (JSON).
- **Events:** `seed.updated { cardId, seed }`, sent whenever `seed` is written, as `setup.updated` is.
- **Backend words:** `ROLE_WORDS.seeder` "seeder", `AUTHOR.seeder`, a `canUseTool` refusal like the setup's.
- **API:** `POST /api/cards/:id/seed`, Prepare test data again. Retry and Stop cover the new lines.

### Try it's Test data section

Between The app and the Test guide, a **Test data** section (`components/TestData.tsx`), shown whenever `seed` is set:

- **Preparing:** ▶ Preparing, when it started, "The seeder puts the app's data in the state the How-to-verify checks
  start from. It runs once, the first time the card enters Try it.", and the rules it follows.
- **Ready:** ✓ Ready, when it was prepared, the `made` list, "In `<where>` in the worktree, which git ignores. The app
  reads its data from there, and the seeder is told to leave your own data, repos and services alone.", and the rules
  it followed. With `laterVisit`: "The app opens on the data as it is now, with anything you changed while trying it."
- **Didn't finish:** its reason, "What it made before it stopped" with the list, and the where line.
- **None prepared:** the reason.

Every state but Preparing ends with **Prepare test data again** and the line "Stops the app, runs the seeder on the
data as it is now, and starts the app after." It isn't a lane action: like Prepare it again, it stays with what it acts
on. The rules show as a quote under "Following <project>'s rule for the seeder", one per rule, and not at all when there
are none. The app section says "Starts once the seeder is done." in place of its buttons while seeding.

### One line per role

- **Front matter:** each role file gains `description:`, one line. `parseRole` reads it into `Role.description`; a
  file without one still loads, and a backend test fails on any file in `roles/` without one, so new roles can't skip
  it. `PLANNED_ROLES` entries carry theirs.
- **Role prompts:** the line sits at the top of each role, before its model and instructions.
- **Rulebook, reading and editing:** each role's group head shows the line under its name and lane chip.
- **Add rules for** (`components/RolePicker.tsx`): a "Choose… ▾" button opens a list of the roles without a group:
  Every role first ("Every session in <project>, whatever its role."), then a heading per lane in board order with its
  roles, then Across lanes. Each option is a button with the role's name and line. A pick adds the group as today and
  closes the list, as do Esc (`data-takes-escape`) and a click outside. On the phone (`usePhone()`) the list opens in a
  `Sheet`.

The lines:

| Role | Line |
| --- | --- |
| project-chat | Talks a project over with you before any idea exists, reading your checkout and changing nothing. |
| idea-draft | Drafts an idea's title and text from a project chat, for Make it an idea. |
| phases-draft | Turns the phases a project chat settled into a list of ideas, for Make it phases. |
| product-owner | Writes the card's brief with you: the problem, who it's for, what done looks like. |
| setup | Sets up the card's worktree in the background: local files, dependencies, where the app keeps its data, and how to start it. |
| designer | Makes a clickable mockup with you, as HTML pages in the card's own folder. |
| spec-writer | Writes the spec from the chats and the mockup, and applies the review's fixes. |
| spec-reviewer | Reads the spec blind and reports what to fix and what you should decide. |
| spec-keeper | Judges spec issues found in Build and Check: is the spec wrong, the code, or neither. |
| spec-amender | Changes a signed-off spec for your Try it feedback, and only what that needs. |
| planner | Writes the build plan: the steps, who builds each part, the tests, and how each step is checked. |
| developer | Builds the card to the plan in its worktree, and fixes what Check sends back. |
| reviewer | Reads the whole branch against main and the spec, and reports bugs and spec issues. |
| tester | Checks the spec's How-to-verify bullets in a browser on the card's running app. |
| feedback-reader | Reads your Send back feedback and decides whether each point is a bug or a spec change. |
| seeder | Puts test data in the card's app before Try it opens, in the state the How-to-verify checks start from. |
| committer | Writes the commit message a card lands on main with. |
| manager (planned) | Answers a hands-off session's question from what's settled, or brings it to you with a recommendation. |

### Docs that change

- **`CONCEPT.md`:** the Try it row of The Board (the seeder, then you); Try it's bullets under Where You Come In (the
  test data, what Test data says, and Prepare test data again); Lane Actions (Stop in Try it while the seeder runs); The plan's usage limit (the
  seeder doesn't wait); Worktrees (setup points the app's data into `.hive-data/`); Role (the one line per role).
- **`ARCHITECTURE.md`:** the seeder's Roles row and `ROLE_TURNS`; Role reports; the Card Moves rows into Try it and the
  seeder's ends; Questions (its questions refused); Restarts; Preview Service (the app starts after the seeder);
  `Card.seed` and `SetupReport.data` in the Data Model; the `description` front matter under Roles.
- **`DESIGN-PRINCIPLES.md`:** the Card page table's Try it row gains the test data.
- **The changelog entry** `seeder-test-data-for-try-it` cites `2026-12-02-tester-in-check-for-web-apps` (the hive ran
  the app for a role's turn; the seeder runs without it) and `2026-11-27-worktree-setup-and-try-it` (setup copies only
  what the checkout has).

## Open questions

- **Q:** Should the seeder get the tester's headless browser, for apps whose data can only be made through their
  pages? **Default:** no. Commands, data files and the app's API cover the apps we know, and a browser makes the
  seeder slower and its turns costlier.
- **Q:** Is setup's 10-minute limit right for the seeder? **Default:** yes. It holds Try it's app back the whole time,
  and Stop is there sooner.
- **Q:** Should Retry start a new seeder session rather than resume the last one? **Default:** resume it, as Retry does
  for other roles: it knows what it already made.

## Alternatives considered

- **The hive runs the app during the seeder's turn, as for the tester:** The app section would show an app about to
  be restarted, and data written to files would need that restart anyway.
- **Setup makes the test data at Refine:** the feature doesn't exist yet, so neither does the state its bullets start
  from.
- **Waiting for the plan's limit like other hands-off turns:** would keep Try it closed for hours over data that's
  only a help.
- **`.git/info/exclude` for the data folder:** shared by every worktree and your checkout, so it changes your repo's
  settings.
- **The role's line in a `title` on the native `<select>`:** hover only, never on touch, and it only shows one option
  at a time.
- **Seeding again by itself** after a setup made good, or on an amendment's first Try it visit: you chose the button
  alone, so automatic runs stay first-time only, as the brief has it.
- **Running the seeder without your MCP servers, or checking after its turn** (nothing listens outside the card's
  ports, your real hive.db unchanged): you chose instructions only, as for every other role's limits.
- **A new setup, or the seeder anyway, for a setup from before `data`:** you chose to skip it with a note pointing at
  Prepare it again, then Prepare test data again.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: an Opus 5.5 lead plus 2 Sonnet 5.5 chunks.** The lead first settles the shared types (`SeedRun`,
  `CardDetail.seed`, `SetupData`, `RoleInfo.description`, `LaneActionInput.seeding`) and `seederPlan`'s signature, then
  builds the core itself: `hive.ts` (`openTryIt`, the seeder's turn and every end, Prepare test data again and its
  route, guards, restart, Park's reset, the limit handling), `ensureDataFolder`, `SETUP_SCHEMA` and `SEEDER_SCHEMA`, `roles/seeder.md`, `roles/setup.md`, the
  docs and the changelog.
- **In parallel once the types are in:** one chunk does the role lines: `parseRole`, the `description:` line in every
  role file and `PLANNED_ROLES`, the Role prompts line, the rulebook's group lines and `RolePicker.tsx`, with tests.
  Another builds Try it's page: `TestData.tsx` with its Prepare test data again button, The app's "Starts once the seeder is done.", Stop and the reason in
  `laneActions.ts`, and the Seeder chat label, with tests.

## Amendments

- 2026-12-03: A setup still running when the card enters Try it is waited for with the card needing you, not ▶ working, and its end opens Try it; a restart meanwhile leaves the card without a seed. "As Check's tester waits" could be read two ways, and the build kept Try it as it was while a setup runs.
