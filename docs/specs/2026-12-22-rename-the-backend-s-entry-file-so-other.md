# The backend's entry file is `claude-hive.ts`, and `npm run hive` survives a stray SIGTERM

The hive's backend runs as `tsx src/server.ts`, a command line many apps share. A Claude session in another project
stopped its own test server with `pkill -f "tsx src/server.ts"` and `pkill -f "src/server.ts"`, which matched the
hive too and killed it twice in one day (exit 143), leaving it down until someone restarted it by hand. This card does
two things. It renames the entry file to `packages/backend/src/claude-hive.ts`, so no command line of the hive's
contains "server". And `npm run hive` (`scripts/run-hive.mjs`) starts the hive again when it exits with 143 and the
script itself wasn't told to stop. It never gives up on such kills: from the third in a quick burst on, it waits
before starting the hive again, 30 s and then longer, so a burst of kills costs a delay and never an outage.

## Outcome

**What you get:**

- The backend's entry file is `packages/backend/src/claude-hive.ts`. `npm run hive`, `npm start` and `npm run dev` in
  `packages/backend` start it under that name, and `pkill -f "src/server.ts"` no longer matches a running hive.
- When something else sends the hive SIGTERM, `npm run hive` writes a line saying so in its log and starts the hive
  again at once, without fetching main or rebuilding.
- Kills in a quick burst never leave the hive down: from the third kill within a minute on, `npm run hive` says it
  waits, then starts the hive again after 30 s, then 60 s, 120 s, and at most 5 min.
- A SIGTERM or SIGHUP to `npm run hive` itself, Ctrl+C (during a wait too), and every other exit code still end it.

**How to verify:**

Kill nothing by pattern: never run `pkill -f` on a machine with a live hive, since it would match that hive too. Every
signal below goes to a PID of the copy under test, found with `pgrep -af` and its own folder.

- Start the copy under test with `npm run hive`. `pgrep -af "src/server.ts"` lists none of its processes, and
  `pgrep -af "src/claude-hive.ts"` lists its hive's, under its own folder.
- Send that hive process SIGTERM (`kill <pid>`). `run-hive.log` gets the "killed by a signal" line, the hive is back
  within seconds, and nothing was fetched or built.
- Do that three times within a minute, each time to the new hive's PID. The third time, the log says it waits 30 s,
  and the hive is back after that wait. A fourth kill straight after it is met with a 60 s wait.
- Press Ctrl+C during a wait. `npm run hive` ends at once, without starting the hive.
- Send `npm run hive`'s own process SIGTERM (`kill <pid>` of its `node scripts/run-hive.mjs`), or press Ctrl+C. The
  hive and the script both end, with no restart.

**Nothing to try:**
The change is in how the backend is started and restarted, with nothing new to see or click in the page.

## Key decisions

- **The name `claude-hive.ts`** (diverges). Every Node backend in the repo's history started from `server.ts`, and
  most apps do too. That is the problem: a pattern another session writes for its own app matches ours. The new name
  holds the product's name and not "server", so only a pattern aimed at the hive matches it.
- **Restart on 143 only, in `runHive`'s loop** (extends). The loop already restarts on 75, the update exit. A 143 now
  loops too, but goes straight back to `startHive` with no `update()` and no `buildFrom()`, since the checkout hasn't
  changed. Every other code still ends the script, crashes included.
- **"Told to stop" is a flag `runHive` sets while the hive runs** (new). `runHive` listens for SIGTERM and SIGHUP on
  a `signals` emitter (default `process`) only for the length of each `startHive` call, beside `runInherited`'s own
  pass-on listeners. If either signal arrives, that run's 143 ends the script as before. Tests pass a plain
  `EventEmitter`. The listeners go away between runs, so a SIGTERM during a build or an update still kills the script
  by Node's default, as it does today.
- **A burst of kills backs off, and never gives up** (new). The script counts the kills in a burst: kills whose run
  lasted under 60 s. The first two restart at once. From the third on it waits before starting the hive again,
  30 s for the third, doubling for each later one, at most 5 min, and says so in its log. A run that lasts 60 s
  before its kill starts a new burst. A crash loop can't reach this, since only 143 counts, so there is nothing a
  give-up would protect against. The clock and the wait are injectable (`now`, `wait`) so tests don't wait.
  Constants in `run-hive.mjs`: `KILL_EXIT_CODE = 143`, `KILL_BURST_MS = 60_000`, `KILL_FREE_RESTARTS = 2`,
  `KILL_BACKOFF_MS = 30_000`, `KILL_BACKOFF_MAX_MS = 300_000`.
- **`last` carries over a kill-restart** (reuses). The restarted hive gets the same `HIVE_LAST_UPDATE` the killed one
  got, so Settings' last-update line survives the restart. It's still the last update.
- **Old changelog entries and specs keep `server.ts`** (reuses). The CLAUDE.md rule is never to rewrite an entry, and
  they describe the file as it was named then.

## Goals

- No ordinary `pkill -f` pattern for a `server.ts` app reaches the hive.
- A stray SIGTERM to the hive, whatever its pattern, costs a restart, not an outage.

## Non-goals

- Restarting after a crash, SIGKILL (137) or any exit other than 143.
- Patterns that still match on purpose or by breadth: `pkill -f tsx`, `pkill node`, `pkill -f claude-hive`, a kill by
  PID.
- Restarts for `npm start` or `npm run dev`, which run the backend without the script.
- Other projects' habits, such as a rule to stop servers by PID.
- Rewriting old changelog entries and specs.

## Design

### The rename

`git mv packages/backend/src/server.ts packages/backend/src/claude-hive.ts`, with no change to its content. Then
everything that starts it or names it today:

- `packages/backend/package.json`: `"dev": "tsx watch src/claude-hive.ts"`, `"start": "tsx src/claude-hive.ts"`.
- `scripts/run-hive.mjs`, `defaultSteps().startHive`: `["src/claude-hive.ts"]`.
- Cards in flight: setup stores each card's start commands as literal `sh -c` lines in `Card.setup`. The builder
  checks that every claude-hive card's stored commands start the backend through `npm start` or `npm run dev`, never
  `src/server.ts` by name, so no card in flight is affected when it brings in main. Should one name it, that's a
  finding to report, not a file to keep.
- This card's own stored start command is outside the branch too. Check runs the app with the command setup saved for
  this card in the hive's database. A saved command that fails before the repo's code runs, as
  `npx vite build --root packages/frontend` does with vite 8.4 (whose `build` takes the root as a positional argument),
  fails the same way on main, and nothing on the branch can fix it.
- `packages/backend/src/strayRejections.test.ts`: the `describe("server.ts")` block reads `./claude-hive.ts` and is
  named after it.
- Comments that name `server.ts` as the file that wires something: `needs.ts`, `update.ts`, `routes/api.ts`,
  `hive.ts` (8 comments), `rulebook/index.ts`, `chats/index.ts`, `chats.test.ts`, `chatTools.test.ts`.
- Current docs: ARCHITECTURE.md's project tree (`claude-hive.ts # The backend's entry: Express app, REST, SSE, serves
  the built page`), `docs/architecture/backends.md` and `docs/architecture/restarts-and-long-waits.md` (four
  mentions).

A grep for `server\.ts` outside `docs/changelog/` and `docs/specs/` comes back empty afterwards. tsx starts a child
`node` whose arguments hold the entry path. Both processes now carry `src/claude-hive.ts` and neither carries "server",
as long as the checkout's own path doesn't.

### The kill-restart in `runHive`

In the loop's `if (!pending)` branch:

```js
const stop = { asked: false };
const ask = () => { stop.asked = true; };
signals.on("SIGTERM", ask); signals.on("SIGHUP", ask);
const code = await s.startHive(startEnv(last));
signals.off("SIGTERM", ask); signals.off("SIGHUP", ask);
if (code === KILL_EXIT_CODE && !stop.asked) {
  burst = now() - startedAt < KILL_BURST_MS ? burst + 1 : 1;
  say("The hive was killed by a signal (exit 143) that wasn't sent to npm run hive: starting it again.");
  if (burst > KILL_FREE_RESTARTS) {
    const ms = Math.min(KILL_BACKOFF_MS * 2 ** (burst - KILL_FREE_RESTARTS - 1), KILL_BACKOFF_MAX_MS);
    say(`Killed ${burst} times in a row: waiting ${ms / 1000} s first.`);
    const ended = await waitOrSignal(ms); // SIGTERM, SIGHUP or SIGINT on `signals` ends the wait
    if (ended) { say(`Told to stop while waiting.`); return ended; } // 143, 129 or 130
  }
  continue; // pending stays false, builtFrom unchanged
}
```

`run-hive.mjs`'s own SIGTERM and SIGHUP still pass on to the hive through `runInherited`, so the hive exits 143. The
flag tells that exit apart from a stray one. A signal sent to the whole process group, such as a terminal closing,
reaches the script too, so it ends. Ctrl+C makes the hive exit 130, which ends the script as before. During a wait no
hive runs, and `main()` ignores SIGINT, so the wait listens for SIGTERM, SIGHUP and SIGINT itself and ends the script
with the signal's code. `runHive`'s options gain `signals`, `now` and `wait`, and `scripts/run-hive.d.mts` declares
them as optional.

### Docs and changelog

`docs/mac-setup.md` and `docs/linux-setup.md` say, where they list what ends `npm run hive`, that a SIGTERM to the
hive alone starts it again, while one to `npm run hive` ends both, and that from the third kill within a minute on it
waits first, 30 s and then longer, up to 5 min. A new entry,
`docs/changelog/2026-12-22-backend-entry-file-name.md`, says the entry is `claude-hive.ts` so that other sessions'
`pkill -f "src/server.ts"` can't match it, and asks that nobody rename it back. Its Detail records the kill-restart and
its back-off, and that a card in flight was checked to start through the npm scripts. CONCEPT.md says nothing about the file or the script's restarts, and stays as it is.

## Open questions

- **Q:** Should a kill-restart write anything the page can show, such as a line in Settings → Hives?
  **Default:** no, only `run-hive.log` and the terminal. The page already shows a backend that's down and comes back.

## Alternatives considered

- **A wrapper process name via `process.title`.** `pkill -f` matches the full argument list, which `process.title`
  doesn't reliably replace on Linux or macOS. Rejected.
- **Restarting on any non-zero exit.** That would loop on a crash at startup, such as a taken port or a held database
  lock. The brief scoped it to 143.
- **Telling the kill apart by who sent it** (`siginfo` sender PID). Node doesn't expose it. The told-to-stop flag
  answers the same question.

- **Giving up after 3 kills within 60 s**, as the first draft had it. It left the hive down after a session's two
  `pkill` lines and one retry, and a crash loop can't produce 143. Rejected for the back-off.
- **A rollout note, or a one-line `src/server.ts` shim, for cards in flight.** Rejected for checking that stored
  start commands go through the npm scripts.

- **Spelling out a setup-again route, or a separate card for running setup from Build or Check,** for the broken saved
  start command. Rejected: Move on in Check takes this nothing-to-try card to Ship as built.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** A rename with a known list of call sites and comments, plus about 30 lines in one
  loop with tests for the restart, the passed-on SIGTERM, the back-off and a signal during the wait beside the existing ones in `runHive.test.ts`. Nothing in it needs Opus's judgment, and
  nothing would split off cleanly.

## Amendments

- 2026-12-22: Design, The rename, says this card's stored start command lives outside the branch, where nothing on the branch can fix it. Check failed four rounds on a saved `vite build --root` command; the way past it is Move on in Check, which takes this nothing-to-try card to Ship as built.
