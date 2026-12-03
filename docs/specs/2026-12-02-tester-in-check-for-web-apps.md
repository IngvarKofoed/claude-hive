# Tester in Check for web apps

Check gets the tester the docs have planned since the Check slice. In every round, after the reviewer, a new Sonnet
tester session opens the card's app in a headless browser and checks each of the spec's How-to-verify bullets, marking
it `pass`, `fail` or `cant-verify` with evidence in words. A kept mockup's pages are opened in the same browser and
compared. The hive starts the app for the tester's turn with Try it's runner and stops it when the turn ends, and it
sets the worktree's local data aside before the turn and puts it back after, so Try it starts on the data the build
left. A `fail`, or an app that won't start, is a bug in the same list as the reviewer's: one round, one trip to Build.
Try it's test guide then says which bullets the tester passed and which are yours to try. It runs only for cards whose
setup has a page to open; native apps, libraries and command-line tools get the reviewer alone, as today.

## Outcome

**What you get:**

- **A tester in every Check round** of a card whose setup has a page to open: it checks each How-to-verify bullet in a
  browser on the card's own ports, and compares a kept mockup's pages. Check's panel shows its result per bullet
  beside the reviewer's.
- **One trip to Build:** a failed bullet, or an app that won't start, goes back to the developer with the reviewer's
  bugs. A bullet that can't be carried out as written, and a difference from the kept mockup, are spec issues for the
  spec keeper.
- **A test guide that says what's left:** Try it lists the bullets the tester didn't pass under "Yours to try", with
  its reason, and the ones it passed below them. What it changed in a shared server database is listed too.
- **Try it starts where the build left off:** no app runs in Check outside the tester's turn, and the worktree's local
  data is put back once the turn ends, a restart included.

**How to verify:**

- **A passing card:** let a small web-app card with a git-ignored local database through Build. In Check, after the
  reviewer, the chat says the app is starting for the tester, and the Tester's results appear per bullet in Check's
  panel. In Try it, the guide shows the passed bullets under "The tester passed N" and any others under "Yours to
  try", and the local database's checksum matches the one taken before Check, though the tester saved data in the app.
- **A failing bullet:** press Stop during the reviewer, commit by hand a change that breaks one bullet, then Retry. The
  tester marks that bullet Fail, and the card goes back to Build with it under "Check found".
- **A restart mid-test:** restart the hive while the tester runs. On startup nothing listens on the card's ports from
  its worktree, the local data matches what it was before the tester's turn, and the tester carries on once, with the
  app started again.
- **No page to open:** a card whose setup has no start entry with an address gets the reviewer alone, with a note
  saying so, and Try it lists every bullet as yours to try.

## Key decisions

- **A tester session per round, after the reviewer** (extends `2026-11-27-check-lane-reviewer`). New role
  `roles/tester.md`: `model: sonnet`, `kind: work`, lane `check`. It runs in every round, even after the reviewer
  found bugs, so one trip to Build carries both. The reviewer's `done` report waits on the card as `Card.checkRun`
  until the tester's part is in, and the whole round then lands in one transaction, as today. Sonnet because the work
  is following written steps in a browser, and it runs every round.
- **Only for a page to open** (new). The tester runs when the setup is `done` and has an entry to open (`openStart`
  from `board/forYou.ts`). With no such entry the round is the reviewer alone. A failed setup starts no session: every
  bullet is `cant-verify` with the setup's reason. The choice is `testerPlan()` in `board/moves.ts`.
- **The hive runs the app for the tester's turn** (diverges from `2026-11-27-try-it-runs-the-app`: "Only Try it runs
  the app"). It uses the same `AppRunner` and the same checks as Try it (`appEntries`, the port sweep). The app runs
  exactly while a tester turn runs: every path that starts or resumes one begins the run first, and every path that
  ends or parks one ends it. Try it still starts its own app afresh.
- **The local data is set aside and put back** (new). "Local data" is the worktree's git-ignored entries, junk left
  out, as `listLocalFiles` lists them for setup. They're cloned into `~/.claude-hive/set-aside/<card>/` before the app
  starts. Once the app is stopped they're put back, and git-ignored entries that appeared meanwhile are removed. The
  folder on disk is the record, so a restart puts the data back too.
- **Its own headless browser** (new dependency; diverges from `ARCHITECTURE.md` Risks 6, "your own settings reach
  every session"). `@playwright/mcp`, pinned to an exact version in `packages/backend`, runs as a stdio MCP server named
  `browser`, `--headless --isolated`, with its output folder outside the worktree. The tester's turns set
  `strictMcpConfig`, so no MCP server from your settings reaches it, a Playwright server of your own included. The
  browser's tools are in `allowedTools`, as the hive's own tools are.
- **Results by number, fails as bugs** (extends the role-report rules). The hive reads the bullets from the spec,
  numbers them in the tester's message and keeps their text. The report names each bullet by its number. A `fail`, and
  an app process that didn't come up, become bugs through `roundBugs()` in `board/moves.ts`, so `laneAfterCheck` is
  unchanged and counts them with the reviewer's. A bullet the report leaves out counts as `cant-verify`.
- **The tester asks no questions** (diverges from `ARCHITECTURE.md`, Questions, where the reviewer's reach you).
  `canUseTool` refuses its `AskUserQuestion`, as it refuses the setup's: an app running with nobody watching shouldn't
  wait on a person, and whatever it would ask is a `cant-verify` or a spec issue.
- **Try it's guide matches the spec's bullets by text** (extends `TestGuide`). It's built from the current spec's
  How-to-verify bullets, each matched to the last round's result by its text. A bullet the spec keeper reworded after
  the round has no result, so it's listed as yours to try.

## Goals

- Run every How-to-verify bullet a browser can check before the card reaches you.
- Send a failing bullet back to the developer without you, in the same trip as the reviewer's bugs.
- Tell you in Try it exactly what's left to try by hand.
- Leave Try it as it was: the data the build left, and the app started by Try it itself.

## Non-goals

- Native apps (iOS, macOS, Android, Windows), and any card with no page to open, such as libraries and command-line
  tools.
- Keeping or showing the tester's screenshots: its evidence is words.
- Comparing against a mockup you didn't keep, which sign-off deletes, or a Claude Design mockup, which has no pages to
  open. A screenshot of the mockup taken at Good, and pixel diffs.
- Keeping the app running from Check into Try it.
- Resetting a server database (Postgres, Docker) beyond what the tester undoes itself. Tracked files the app changes
  while the tester runs aren't put back: they show as uncommitted work, as a test run's output does today.
- Changing `CHECK_ROUNDS` or how the spec keeper judges issues.
- A live count of bullets while the tester works (see Open questions).

## Design

### A round

1. **The reviewer** runs as today. Its `done` report is stored as `Card.checkRun = { round, reviewer: { summary, bugs,
   issues } }`, with a note: "Round 2: the reviewer found no bugs." Nothing moves yet. A stopped, failed, blocked or
   missing reviewer is handled as today.
2. **`testerPlan()`** picks one, in this order, once any running setup has ended: the tester's start waits for a
   setup that's still running, as Build does, and the setup's end starts it.
   - `setup-failed`: the setup failed or never ran. No session. Every bullet is `cant-verify` with the setup's reason.
   - `no-page`: no entry to open. No session, and the round's `tester` records why.
   - `nothing-to-check`: the spec has no How-to-verify bullets and the card has no kept mockup with pages.
   - `run`: everything else.
3. **The run begins** (below). If the entry to open doesn't come up, no session starts: every bullet is `cant-verify`
   with "The app didn't start", and the process is a bug.
4. **The tester's turn** runs, and **the run ends** when the turn ends, however it ends.
5. **The round lands** in one transaction, as `onReviewerEnded` lands it today. The reviewer's and the tester's
   issues are stored with `foundIn: "check"`. `Card.check = { round, summary, bugs, tester }` and a `check` event are
   written: the event's own `issues` are the reviewer's, and the tester's ride in `tester.issues`, so the page can
   show each under its own part. `checkRun` is cleared, and the move follows from
   `laneAfterCheck("done", roundBugs(check).length, round, shipAfterCheck, openIssues)`. The note counts both:
   "Round 1 found 3 bugs, 1 from the tester. Back to the developer." or "Round 2: no bugs. The tester passed 4 bullets
   and couldn't verify 1."

Prepare it again is refused in Check while a reviewer turn runs or the tester's run is under way, so a setup never
starts beside the tester's app.

### The tester's run: the app and the local data

`beginTesterRun(cardId)`:

1. Sweep the card's ports from inside its worktree (`stopListeners`), so the reviewer's leftovers or a hand-started copy
   can't pass for the app.
2. Set the local data aside. Only once that's complete does the app start.
3. Start the app with `apps.start(cardId, appEntries(card), …)`, and wait for `apps.settled(cardId)`, a new
   `AppRunner` method that resolves once no entry is `starting`. The runner's 2-minute limit bounds the wait.
4. Note it: "The worktree's local data is set aside, and the app is starting on port 5213 for the tester." Then: "The
   tester is checking the spec's 5 How-to-verify bullets in a browser, and the kept mockup's 2 pages."

An entry other than the one to open that doesn't come up is a bug too, and the tester still runs. A refused entry
(port outside the block, folder outside the worktree) is a setup problem, not a bug: if it's the entry to open, the
bullets are `cant-verify` with the refusal and "Prepare it again".

`endTesterRun(cardId)`: `apps.clear(cardId)`, the port sweep again, then put the local data back, with the note "The
tester is done. The app is stopped, and the worktree's local data is back as the build left it."

**The run counts as the tester working,** from the start of `beginTesterRun` to the end of `endTesterRun`, turn or no
turn, as a setup Build waits for counts as running:

- the card is ▶ working, and Stop is offered. Stop during the begin aborts it and ends the run;
- Prepare it again is refused, and Delete aborts a set-aside under way or waits for a put back to finish;
- `endTesterRun` finishes before the round lands, so `startApp` in Try it and `startDeveloper` in Build only run once
  the data is back.

**Every path keeps to this:**

- the first start and Retry begin the run;
- the turn's end, Stop, and a turn that starts waiting for Claude's API (limit or passing failure) end it;
- a carry-on after a wait, and the cut-off resume at startup, begin it again before the same session's turn runs, and
  tell the tester the app was started again and the data put back;
- Delete stops the app and drops the set-aside copy without putting it back, since the worktree goes.

The hive has no Park yet (only Ideas → Refine is a move you make). When Park is built, it must treat the tester's run
as Delete does: abort a set-aside under way or wait for a put back, stop the app, and drop the copy.

### Setting the local data aside

A new `packages/backend/src/preview/localData.ts`, with `setAside(worktree, folder)` and `putBack(worktree, folder)`:

- **Set aside:** list with `listLocalFiles(worktree)`, the same junk rules setup uses, so `node_modules` and build
  output are never copied. Each entry is cloned (`COPYFILE_FICLONE`, falling back to a copy) into `<folder>/files/`.
  Then `<folder>/entries.json` is written last.
- **Put back:** with `entries.json`, list the worktree again with `listLocalFiles`, and remove each candidate (junk
  left out) that isn't in `entries.json` or inside a listed entry. Then replace each listed entry with its copy, and
  delete the folder. Junk, such as `node_modules`, `dist` or `.next`, is never removed or replaced. Without
  `entries.json` the setting aside was cut short before the app started, so only the folder is deleted.
- **Guards, as `copyOne`'s:** relative paths only, never `..`, `.git` or `.claude/worktrees`, never a tracked path,
  only git-ignored ones, resolved inside the worktree. The checkout is never read or written.
- **The folder** is `<data dir>/set-aside/<cardId>/`, beside `hive.db`. `HiveDeps` gains the data folder; tests pass a
  temporary one.
- **A put back that fails** leaves a note: "Putting the local data back failed: … The copy is kept at <path>." The
  round still lands. The next round's set-aside for the card replaces the kept copy, and the next startup tries
  putting it back again.
- **At startup,** before the cut-off resume, every folder under `set-aside/` is handled. For a card that still has a
  worktree, its ports are swept from inside it and the data is put back. Any other folder is deleted.

### The browser

`TurnRequest` gains `mcp` (stdio servers to add) and `strictMcp`. `ROLE_TURNS.tester` gets `browser: true`, which
`turnOptions` turns into:

```ts
mcp: { browser: { type: "stdio", command: process.execPath,
  args: [playwrightMcpCli, "--headless", "--isolated", "--output-dir", tmpFolder] } },
strictMcp: true,  // → strictMcpConfig; allowedTools gains "mcp__browser"
```

Started with the hive's own Node and the installed package's `cli.js`, with no `npx`, so nothing is fetched at run
time. The output folder is a temporary folder per run, removed when the run ends, so no screenshots land in the
worktree. The Role prompts page shows "A headless browser (Playwright), and none of your MCP servers" (`RoleInfo`
gains `browser`).

### The tester's message

- The round, the spec's path, and the bullets, numbered as the hive read them. A shared `howToVerify(specText)` in
  `specChapters.ts` reads them, next to `whatYouGet`: the top-level bullets under the Outcome's `**How to verify:**`
  label, each with its continuation lines and sub-bullets. The texts are stored in `checkRun.bullets`.
- The app: each process with its address, which one to open, and that the hive started it and stops it when the turn
  ends. The tester doesn't start, stop or restart it.
- A kept mockup with pages: each `.html` file as a link on the hive's mockup route
  (`<hive address>/api/cards/<id>/mockup/<file>`, `HiveDeps.hiveUrl` from `server.ts`), and that where the spec's
  words differ from the mockup, the words win.
- What the setup reports as shared with your checkout. The tester undoes what it creates there where it can, and
  lists every change it made, with whether it was undone.
- The spec issues already on the card, the reviewer's of this round included, so it doesn't report them again, and
  what you asked for in Try it (`askedInTryIt`), as the reviewer gets it.

### The tester's report

`TESTER_SCHEMA` in `spec/reports.ts`, blockable like every report:

- `summary`;
- `bullets[]`: `n`, `result` (`pass`, `fail` or `cant-verify`), `evidence`: what it did and saw, in words;
- `mockup`: what comparing the kept mockup's pages found, empty without one;
- `issues[]`: the developer's issue shape. A bullet that can't be carried out as written, and each difference from the
  kept mockup, go here and never into a `fail`;
- `shared[]`: `what`, `undone`.

The hive joins `bullets` to `checkRun.bullets` by `n`. An unknown `n` is dropped, a repeated one keeps its first
entry, and a missing one is `cant-verify` with "The tester didn't report on this bullet."

### Check's way on

`roundBugs(check)` returns the reviewer's bugs, then one bug per `fail` (`where`: "How to verify 3", `problem`: the
bullet and the tester's evidence), then one per app process that didn't come up (`where`: "The app: <what>",
`problem`: its reason and last 20 output lines). Everything downstream uses it: the round-limit line, Back to Build,
`startDeveloper`'s message from Check, and the next reviewer's "check that each one is fixed". The developer's message
adds that the tester checked these in a browser on the app started from the setup's commands, so it can reproduce
them.

| Tester's end | What follows |
| --- | --- |
| `done` | The round lands. |
| Stopped, or failed | "The tester was stopped." or "The tester failed: …", with Retry. |
| `blocked` or no report | "The tester couldn't check the bullets: …" or "The tester didn't return a report.", with Retry and Move on. |

- **Retry** in Check starts a new tester for the same round when `checkRun.reviewer` is set, without running the
  reviewer again. Otherwise it starts a new reviewer, as today.
- **Move on** past a tester that didn't finish first lands the round as it stands. The tester's outcome is
  `didnt-finish`, with every bullet `cant-verify` and the line's reason. Then Move on does what it does today: it
  judges open issues as built, or goes to Try it.
- **After a restart,** a Check card with `checkRun.reviewer` set and nothing running gets "The tester hasn't started
  yet." with Retry. A cut-off tester turn is resumed once (`RESUMED.tester`: "Finish checking the bullets, then
  report"), through `beginTesterRun` first, which is async, so it doesn't run inside `recoverAfterRestart`'s loop.
- **Claude's API:** the tester's turns are hands-off. `waitsOnApi` includes the tester, and `ROLE_WORDS` gains
  "tester".
- **`checkRun` is cleared** when the round lands, and whenever the card leaves Check.

### Data and API

- **Shared types:**
  - `TesterRound { outcome: "checked" | "no-page" | "setup-failed" | "app-failed" | "didnt-finish" |
    "nothing-to-check"; reason; summary; bullets: BulletResult[]; mockup: string | null; app: { what, reason,
    output }[]; shared: { what, undone }[]; issues: ReportedIssue[] }`, where `issues` are the spec issues the
    tester reported, and a part stored without them reads as none;
  - `BulletResult { n, text, result, evidence }`;
  - `CheckRound.tester: TesterRound | null`, null on rounds from before the tester;
  - `CheckRun { round, reviewer: { summary, bugs, issues } | null, bullets: string[] | null, url: string | null }`, and
    `CardDetail.checkRun`;
  - `ChatAuthor` gains `tester`.
- **Database:** `cards.check_run` (JSON). `check_round` keeps its JSON, now with `tester`.
- **Events:** `check.updated` also carries `checkRun`, and is sent when the reviewer's part is stored too.
- **API:** no new endpoint. Retry and Move on cover the new lines.

### The page

- **Check's chat** is headed "Reviewer and tester", and the tester's messages are labelled "Tester".
- **`CheckView`** shows the round in two parts:
  - **Reviewer:** as today.
  - **Tester**, one of:
    - "Checking" with its address and the bullets as "To check", from `checkRun`;
    - the counts ("4 passed · 1 can't verify") and each bullet with Pass, Fail or Can't verify and its evidence;
    - "The app didn't start", with the process's output;
    - "Didn't run", with why.

    Then a "The kept mockup" line, the spec issues the tester reported, and a "Shared with your checkout" list of
    what it changed there, each marked undone or still changed.
- **Build's "Check found"** uses the same view, so a failed bullet and the app's output are there for the developer's
  round.
- **Try it's test guide** keeps What you get. Under How to verify it groups the current spec's bullets:
  - **Yours to try:** each with the tester's reason, or none when it didn't run;
  - **The tester passed N, in Check round R.**

  A round without a tester says why, and lists every bullet as yours to try. Check's panel in Try it then says "Each
  bullet's result is in the test guide above." When the card enters Try it from a tester round, a note says how many
  bullets the tester passed and how many are yours.
- **"Shared with your checkout"** in Try it lists the setup's items, then each change the tester reported, marked
  undone or still changed, and shows even when the setup lists nothing. The tester's changes are its own words, with no
  link to a setup item, so they follow the items rather than sitting under one.

### The role

`roles/tester.md`, besides the job, the message and the report above:

- **Read-only on the code:** no file changed, created or deleted, no commit. It uses the app as a person would; what it
  saves there is put back. A bullet checked by reading a file or a read-only command may be checked that way.
- **Text first:** pages are read with the browser's snapshot, and a screenshot is taken only when a bullet, or the
  mockup, is about looks.
- **`fail`** only when the app does something other than the bullet says. A bullet that can't be carried out as
  written is `cant-verify` plus a spec issue; one that needs what the tester lacks (a real printer, a hive restart) is
  `cant-verify` with why. An issue only if the spec keeper would change the spec or the code over it.
- **No questions,** and `blocked` only if no bullet can be checked at all, such as a login with no user to log in with.

### Docs that change

- **`CONCEPT.md`:** the Check row (the tester runs for web apps and opens a kept mockup's pages); Spec Issues During
  the Build (a failing How-to-verify check is a bug, one that can't be carried out is an issue); Mockups; the
  hands-off turns under The plan's usage limit gain the tester's.
- **`ARCHITECTURE.md`:** the tester's Roles row (Sonnet, "Work, new for each round", its own headless browser, its
  questions refused) and `ROLE_TURNS.browser`; Role reports; the Check rows of Card Moves; Preview Service (the app runs
  for the tester's turn too, and the screenshots line goes); Restarts; `set-aside/<card>/` under runtime data;
  `Card.checkRun` and `CheckRound.tester`; `@playwright/mcp` in the Tech stack; Risks item 3.
- **`roles/reviewer.md`:** a tester checks the How-to-verify bullets in a browser after it, so it doesn't start the app
  to do so itself.
- **The changelog entry** `tester-in-check` cites `2026-11-27-try-it-runs-the-app` (only Try it ran the app) and
  `2026-11-27-check-lane-reviewer` (the tester was left for later).

## Open questions

- **Q:** Which browser does the tester's Playwright open? **Default:** Playwright MCP's default, the installed Google
  Chrome. On a Mac without it, the tester reports `blocked` with the reason, and Retry or Move on follow. Bundling
  Playwright's own Chromium would add a download step to installing the hive.
- **Q:** Should Check's panel count bullets live while the tester works ("1 of 5 so far")? **Default:** no. The results
  arrive with the report, and the tester's messages stream in Check's chat meanwhile. A live count needs a hive tool
  the tester calls per bullet.
- **Q:** Should a tester turn have a time limit, like setup's 10 minutes? **Default:** no, like the reviewer's. Stop
  ends it, and the run ends with it.

## Alternatives considered

- **The tester starts the app itself:** a session's processes outlive nothing the hive can see, can't be stopped after
  a restart, and could land on the wrong ports. The hive already runs apps for Try it.
- **The tester only after a clean review:** a bug the reviewer found would mean a second trip to Build for the bullets
  it breaks. Every round keeps it to one trip, as the brief asks.
- **Using the browser MCP from your settings:** it may be headed, missing, or shared with your own sessions.
- **Only the setup's copied files as the local data:** misses a database the app created during Build.
- **Stopping the round on a failed put back, or marking the kept copy failed so nothing applies it again:** you chose
  to let the round land with a note, a later set-aside replacing the copy and a restart trying again.
- **A second worktree for the tester:** a second setup and install per round, where cloning the local data is cheap.
- **The tester copies each bullet's text into its report:** fragile to match. Numbers the hive hands out are exact.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: an Opus 5.5 lead plus 3 Sonnet 5.5 chunks.** The lead first settles the shared types, `TESTER_SCHEMA`,
  `testerPlan` and `roundBugs` in `board/moves.ts`, and the `setAside` / `putBack` and `howToVerify` signatures. It
  then builds the core itself: `hive.ts` (the round split, begin and end of the run on every path, waits, restarts),
  `AppRunner.settled`, the runner's `mcp` / `strictMcp` options, `roles/tester.md`, the docs and the changelog.
- **In parallel from the start:** one chunk builds `preview/localData.ts` with tests on a throwaway repo; another
  builds `howToVerify()` in `shared/src/specChapters.ts` with tests. Both have a settled signature, their own files and
  a clear check for done.
- **Once the types are in:** a third chunk builds the page: `CheckView`, Build's "Check found", Try it's `TestGuide`
  and shared list, the chat's "Tester" label and the Role prompts line, with their tests.

## Amendments

- 2026-12-02: `TesterRound` gains `issues`, the spec issues the tester reported, and the `check` event's own `issues` are the reviewer's alone. The page shows the tester's issues under its own part, which needed them kept apart; both still go on the card as Check's issues.
- 2026-12-02: Try it's "Shared with your checkout" lists the tester's changes after the setup's items, not under each one, and Check's Tester part shows the same list. The tester reports its changes in its own words, with nothing that ties one to a setup item.
- 2026-12-02: The tester's run names only Delete, and says what Park must do once it exists. The hive has no Park yet, so nothing could be built for it.
