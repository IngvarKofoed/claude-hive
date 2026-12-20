# Update a hive from Settings

A hive started with a new script, `npm run hive`, can be updated from Settings → Hives on any device that lists it. Each
row shows the version the hive runs and how many commits origin's main is ahead of it, with **Update**. Update asks
first, naming the turns it cuts off. The hive then exits with an update code. The script brings in origin's main
(fast-forward only), installs when the lockfile changed, builds the page and starts the hive again. Cut-off work
carries on as after any restart, and the page reloads once its own hive answers on the new version.

## Outcome

**What you get:**

- `npm run hive`, run in a terminal or tmux on macOS or Linux, runs the hive as `npm start` does, and starts it again
  each time the hive exits to update.
- Every row in Settings → Hives shows the version that hive runs and how far behind origin's main it is, with Update.
  The Mac's page can update the Linux PC's hive, and the reverse.
- Update asks first, naming how many turns are running there and that they'll be cut off, then restarts at once. The
  row reads Updating… until the hive is back, and a page whose own hive updated reloads itself.
- Update is greyed when it can't work, saying why: the hive wasn't started with the script, its checkout has
  uncommitted changes, isn't on main, or its main has diverged.

**How to verify:**

Every bullet but the third runs in a scratch setup, never against the real origin. Make a bare repo from the hive's
repo (`git clone --bare`), clone that into a scratch folder, so the clone's `origin` is the bare repo, and run
`npm install` there. Start it with `HIVE_PORT=4337 HIVE_DB=<scratch>/data/hive.db npm run hive` and open
`http://localhost:4337`. Every push below goes from a second clone of the bare repo to the bare repo.

- Push a commit to the bare repo's main. The scratch hive's row in Settings shows its version and "1 commit behind
  origin's main", with Update.
- With a card's turn running in Plan or Build on the scratch hive, press Update. The question says one turn is running
  and will be cut off. Confirm: the row reads Updating…, the page reloads once the hive is back, and the row then shows
  the new version and "Up to date". The card's turn carries on by itself.
- On a hive started with `npm start`, or whose checkout has an uncommitted change to a tracked file, Update is greyed
  and the row says why.
- Push a commit to the bare repo that breaks the page's build, then Update. The hive stays down, and the script's
  terminal and `<scratch>/data/logs/run-hive.log` show the build error.

**Left for you:** the card's own app in Check and Try it is started from setup's commands, not `npm run hive`, so
there Update is always greyed. The tester can check only the third bullet in it. The scratch-setup bullets are yours
to try.

## Key decisions

- **An exit code is the whole handshake** (new). After Update, the backend exits with code 75 (`UPDATE_EXIT_CODE`,
  in `shared`). The script updates and restarts only on 75. Any other exit, a crash or Ctrl+C included, ends the
  script with the hive's own code. That's what keeps "no restart after a crash" true without extra state.
- **The script does the git work, install, build and start** (new). `scripts/run-hive.mjs` is plain Node with no
  dependencies, like `gen-version.mjs`, and `npm run hive` runs it. It starts the backend the way its `start` script
  does (gen-version, then `tsx src/server.ts` in `packages/backend`), but directly rather than through npm, so code 75
  arrives unchanged and npm prints no failure block. The backend never pulls or builds itself: it can't replace the
  code it's running.
- **"Started by the script" is an environment variable the backend takes and removes** (new). The script sets
  `HIVE_RUN_SCRIPT=1` and `HIVE_LAST_UPDATE` (the last update's outcome, as JSON). `server.ts` reads both and deletes
  them from `process.env` before anything starts, so no session, setup or Try it app inherits them. Otherwise a
  claude-hive card's Try it app would offer an Update that nobody restarts.
- **The running commit is baked in with the version** (extends Versioning). `gen-version.mjs` also writes
  `APP_COMMIT`, the full `HEAD` sha, or null. "Behind" is `APP_COMMIT..origin/main`, never `HEAD..origin/main`: Ship
  fast-forwards the checkout's main under a running hive, so `HEAD` can be newer than the code that runs. The version
  stays baked. Only the update check asks git, through `mainBase` (`git/ship.ts`), the same fetch Ship uses.
- **Ship's rule for your checkout decides when Update may run** (reuses). Update needs the checkout on `main` with no
  uncommitted tracked changes, as Ship's checkout update does (`git/ship.ts`, where main is checked out and whether
  it's dirty), and a fast-forward to origin's main. The backend greys Update and refuses `POST /api/update` with that
  reason, so a refusal cuts nothing off. The script checks again, since things can change in between.
- **Running turns are counted by a runner wrapper** (extends). `countRunningTurns(runner)` wraps the session runner the
  way `refreshUsageAfterTurns` does: plus one at `start`, minus one when `done` settles. Every card, chat, setup,
  manager, review and committer turn goes through it, so the count is what an exit cuts off. Landings come from
  `Hive.landingCount()` (`landingProjects.size`).
- **The exit is the one Ctrl+C already takes** (reuses). `process.exit(75)` runs `server.ts`' `exit` handler (Try it
  apps, landing test runs, the database claim), and the Agent SDK SIGTERMs its own Claude Code children on `exit`.
  At startup `recoverAfterRestart` handles everything as after any restart. Nothing new is stored.
- **The page's updating state is a module store fed by an event and a poll** (new). The backend sends
  `hive.updating` (a quiet event) before it exits. `components/hiveUpdates.ts` marks that hive updating, from the press
  or the event, and polls `GET /api/health` until it answers with a new `startedAt`, for up to 5 minutes. The page's
  own hive coming back reloads the page.

## Goals

- Put any hive on the latest origin main with one press, from any device that lists it.
- Keep a failed or refused update from damaging anything: no half-merged checkout, no lost work, no code run that
  wasn't on origin's main or already in the checkout.

## Non-goals

- Showing an available update anywhere but Settings → Hives: no ☰ mark, no header line before the press, no
  notification.
- Updating without a press, or waiting for running turns to end first.
- Rolling back when the new version won't build or start.
- Restarting the hive after a crash, or any exit that isn't an update.
- A login service (launchd, systemd), or the Mac app running the backend.
- Picking a branch, tag or older version. Updating Claude Code, Node or the Mac app.

## Design

### The script: `npm run hive`

`scripts/run-hive.mjs` runs from the repo root and works on a loop:

1. **First start.** Build the page (`npm run build -w packages/frontend`), remember `HEAD` as `builtFrom`, and start
   the backend with `HIVE_RUN_SCRIPT=1`. The backend inherits stdio, so the terminal shows the hive's log as it does
   under `npm start`.
2. **The hive exits.** On any code but 75, log "The hive exited with code N." and exit with N.
3. **On 75, update.** Run `git fetch origin main`. Then check that the checkout is on `main`, has no uncommitted
   tracked changes (`git status --porcelain --untracked-files=no`), and that `HEAD` is an ancestor of `origin/main`
   or the reverse. Then `git merge --ff-only origin/main`. If the fetch or a check fails, or git refuses the merge,
   the outcome is **refused**, with the reason in words. The checkout is left as it was, and the script goes on to
   start the hive.
4. **Install and build when needed.** If `package-lock.json` differs between `builtFrom` and `HEAD`, run `npm ci`.
   If `HEAD` differs from `builtFrom`, build the page. A failed install or build logs the step's output and exits 1:
   the hive stays down.
5. **Start again**, with `HIVE_LAST_UPDATE={ at, outcome: "updated" | "refused", from, reason? }`, where `from` is the
   version that ran before. Back to step 2.

- **Its own log.** The script prints its lines with a `[run-hive]` prefix and appends them, with a failed step's
  output, to `logs/run-hive.log` beside the database (`~/.claude-hive/`, or `dirname(HIVE_DB)`). The hive's own output
  stays in the terminal, as today.
- **Signals.** The script ignores SIGINT, since Ctrl+C reaches the whole process group and the hive's 130 then ends
  the script. SIGTERM and SIGHUP sent to the script alone are passed on to the hive.
- **A new script.** When the merge changed `scripts/run-hive.mjs` itself, the script hands over to the new one: it
  runs it with `--continue <state>` (`builtFrom`, the outcome), inherits stdio, and exits with its code. This keeps a
  fix to the script from needing a trip to the terminal.

### The backend

**At start.** `server.ts` takes `HIVE_RUN_SCRIPT` and `HIVE_LAST_UPDATE` out of `process.env` and stamps `startedAt`.
`HealthResponse` gains `startedAt`. A new `HiveUpdate` (`packages/backend/src/update.ts`) holds these, with the hive's
checkout root (`packages/backend/src/../../..`), `APP_COMMIT`, `countRunningTurns`' count, `hive.landingCount()`, the
hub and an `exit` function (tests pass a fake).

**`GET /api/update`** answers `UpdateInfo`:

```ts
interface UpdateInfo {
  version: string;            // APP_VERSION
  startedAt: string;
  behind: number | null;      // commits on origin/main the running commit lacks; null when it can't tell
  refusal: string | null;     // why Update is greyed, in words; null when it may run
  running: { turns: number; landings: number };
  last: { at: string; outcome: "updated" | "refused"; from: string; reason?: string } | null;
}
```

It runs `mainBase(root)` at most once a minute, with concurrent reads sharing one fetch, then counts with `git
rev-list --count`. `refusal` is the first that holds, from shared words:

1. Not started by the script: "Start this hive with `npm run hive` to update it from here."
2. No origin: "The hive's checkout has no origin to update from."
3. The fetch failed: "Couldn't fetch origin's main: …"
4. Not on main: "The hive's checkout is on <branch>, not main."
5. Dirty: "The hive's checkout has uncommitted changes."
6. Diverged: "The checkout's main and origin's main have both moved on. Bring them together in its terminal."
7. Nothing new: "Already runs origin's main."

`behind` is filled in whatever the refusal, so a greyed row still says how far behind the hive is.

**`POST /api/update`** runs the same check with a fresh fetch. On a refusal it answers 409 with the words. Otherwise it
sends `hive.updating { startedAt }`, answers 202, and calls `exit(75)` half a second later, so the answer and the event
leave the socket first. A second press while it's exiting gets 409, "Already updating." `hive.updating` joins the
notifier's `QUIET_EVENTS`.

### The page

**Settings → Hives.** Both panels, Hives on this page and the `localhost` page's This page's hive, read each hive's
`UpdateInfo` through `useEveryBackend` (refetched on stream open), and each `HiveRow` gets:

- a second muted line: the version, then "N commits behind origin's main" or "Up to date" (nothing while it loads,
  and "Can't tell how far behind" when `behind` is null);
- a line with the last update when `last` is set: "Updated at 14:02, from v0.1.0-8-gab12cd3." or "Update at 14:02
  refused: …";
- **Update** beside Rename. It's greyed with the `refusal` as its reason. It's also greyed while the hive can't be
  reached (`cantReachWords`), while it's updating ("Updating…"), and on a hive whose `GET /api/update` answers 404:
  "<label> runs a version from before Update. Update it from its terminal once."

**The question.** Update reads `UpdateInfo` again for the latest counts, then opens a confirm row under the hive's row
(`data-takes-escape`, as Delete's and Park's do), with **Update** and **Cancel**:

> Update studio? 2 turns are running there, and updating cuts them off. Most hands-off turns carry on by themselves
> once it's back. A few stop with Retry, and a chat reply ends with a line saying it was cut off. A card landing on
> main is undone, for you to Retry.

The "few" are what recovery doesn't resume (`docs/architecture/restarts-and-long-waits.md`):
- a turn a restart, or an earlier Update, already cut off once stops its card, since a cut-off turn is resumed only
  once;
- a blind review, a review's apply turn and Try it's seeder end with their cut-off line and Retry;
- a setup ends failed, with "The hive stopped before it finished." (`recoverAfterRestart`).

The count doesn't split them out: it's every turn the runner holds.

The landing sentence shows only when `landings > 0`. With nothing running: "Update studio? Nothing is running there.
It's back in a minute or so." A 409 from the POST shows its words in the row and opens nothing.

**Updating.** `components/hiveUpdates.ts` is a module store like `backendReach.ts`: per backend, `{ since, startedAt
}`. The press's 202 or a `hive.updating` event from any backend sets it. While set, it polls that backend's `GET
/api/health` every 2 s (2 s abort), and clears once the hive answers with a `startedAt` other than the one it held.
After 5 minutes (`UPDATE_WAIT_MS`) it clears anyway, and the hive shows as reach says, can't be reached as today. While
a hive is updating:

- its row reads "Updating…", with Update and Rename greyed;
- `BackendLine` shows "Updating studio. It's back in a minute or so." in place of "Can't reach studio." It does this
  whatever the number of backends, so a single-hive page shows "Updating this hive. The page reloads once it's back.";
- when it's the page's own hive (`ownBackend()`) and it answers with a new `startedAt`, the page runs
  `location.reload()`. At a Tailscale name the service worker goes to the network first, so the new page loads. This
  happens on every device that heard `hive.updating`, and text typed but not sent on that page (a reply, New idea,
  Send back) is lost. You chose that over a Reload line.

### Docs

`docs/linux-setup.md` step 7 becomes `npm install`, then `npm run hive` in a terminal or tmux. A short
`docs/mac-setup.md` says the same for the Mac, since no Mac setup doc exists yet. The CONCEPT Backend section gains a
bullet on Update. ARCHITECTURE's Versioning gains `APP_COMMIT`, `api.md` gains the two routes, and
`restarts-and-long-waits.md` gains a bullet: an update is a restart. Plus a changelog entry.

## Open questions

- **Q:** `npm ci` or `npm install` when the lockfile changed? **Default:** `npm ci`. It installs exactly what the
  lockfile says and never rewrites it. `npm install` can reformat `package-lock.json`, which would leave the checkout
  dirty and grey every later Update. The cost is a full reinstall, only when the lockfile changed.
- **Q:** How long should the page wait before an updating hive counts as can't be reached? **Default:** 5 minutes, to
  cover `npm ci` and a build on the Linux PC. A build that fails fast still reads Updating… until then.
- **Q:** Should the confirm also name the Try it apps that restart? **Default:** no. They start again by themselves
  at startup, so nothing is lost.

## Alternatives considered

- **The backend pulls and builds before it exits.** That shortens the downtime, but a failed build would still leave
  a dirty half-step, and `npm ci` would replace `node_modules` under the running process. Rejected: the script owns
  everything done while the hive is down.
- **A bash loop calling a Node "one round" script.** Changes to the round script would take effect by themselves, but
  it splits the logic across two languages. Handing over to the new script after a merge gets the same result in one
  file.
- **Restarting on any exit.** Out of scope per the brief. It would also hide a crash loop behind a page that keeps
  coming back.
- **Comparing `HEAD` to origin/main.** That's wrong on the Mac, where Ship moves `HEAD` under a running hive.
- **Reload only when nothing is typed, else a Reload line.** Suggested by the review to keep unsent text. Rejected:
  you chose the automatic reload, accepting that unsent text is lost.
- **Rolling back a failed install or build.** Suggested by the review (reset to the pre-merge commit, start the old
  version). Rejected in Refine: a failed update stays down and is logged.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead (Opus 5.5) settles the contract first: `UPDATE_EXIT_CODE`,
  `UpdateInfo`, `HealthResponse.startedAt`, the `HIVE_*` variables and the refusal words in `shared`. It then builds
  the backend (`update.ts`, `routes/update.ts`, `countRunningTurns`, `server.ts`, `gen-version.mjs`'s `APP_COMMIT`)
  and the docs, and does the integration pass.
- **In parallel once the contract is in:** one subagent (Sonnet 5.5) writes `scripts/run-hive.mjs` and its tests
  against the contract alone. Another (Sonnet 5.5) builds the page: `hiveUpdates.ts`, `BackendPanel.tsx`'s rows and
  confirm, `BackendLine.tsx` and the reload. Neither touches the other's files.
