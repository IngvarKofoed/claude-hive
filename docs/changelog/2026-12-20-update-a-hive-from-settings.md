# Update a hive from Settings

A hive started with `npm run hive` can be updated from Settings → Hives on any device that lists it. Each row shows
the version it runs, how far behind origin's main it is and its last update. Update asks first, naming the turns it
cuts off, then the backend exits with 75, and `scripts/run-hive.mjs` fast-forwards to origin's main, runs `npm ci`
when the lockfile changed, builds the page and starts the hive again. The page reloads once its own hive is back.

## Detail

- **An exit code is the whole handshake.** The script restarts only on 75 (`UPDATE_EXIT_CODE`); any other exit, a
  crash or Ctrl+C included, ends it with the hive's code. It starts the backend with `tsx` directly, not through npm;
  the scratch run confirmed 75 reaches it unchanged through tsx.
- **"Behind" counts from `APP_COMMIT`,** the sha `gen-version.mjs` now bakes beside `APP_VERSION`, never from `HEAD`,
  which Ship fast-forwards under a running hive. The fetch is Ship's `mainBase`, at most once a minute for
  `GET /api/update`, afresh for the POST.
- **`HIVE_RUN_SCRIPT` and `HIVE_LAST_UPDATE` are taken out of `process.env`** by `server.ts` before anything starts, so
  a claude-hive card's Try it app, a session or a setup never inherits them and offers an Update nobody restarts.
- **The turn count is a runner wrapper** (`countRunningTurns` in `update.ts`), so it counts every card, chat, setup,
  manager, review and committer turn, not only cards. Landings come from `Hive.landingCount()`.
- **Rejected rolling back a failed install or build** (reset to the pre-merge commit and start the old version):
  decided in Refine. A failed update stays down, with the step's output in the terminal and in `logs/run-hive.log`
  beside the database.
- **Rejected the review's "reload only when nothing is typed, else a Reload line":** the page reloads by itself, and
  text typed but not sent on that page is lost.
- **Rejected the backend pulling and building before it exits:** `npm ci` would replace `node_modules` under the
  running process, and a failed build would leave a half step.
- **A refused update leaves the checkout untouched** (no merge, no reset) and starts the hive again with the reason,
  which the row shows. It still builds the page when `HEAD` moved since the last build (Ship, or a commit made in the
  checkout), since the backend runs whatever the checkout holds.
- **The script hands over to itself** when the merge changed `scripts/run-hive.mjs`: it runs the new one with
  `--continue <state>` and exits with its code. Covered by `runHive.test.ts` only; no scratch run changed the script.
- **A row doesn't follow pushes while it's on screen:** `UpdateInfo` is read when the page loads and when the hive's
  stream opens, and Update's press reads it again before asking.
- **Up to date says it once:** its refusal, "Already runs origin's main.", is only Update's tooltip; every other
  refusal is shown in the row too.
- **Docs:** the four loaded docs were 168 characters under their limit after this card's lines, so ARCHITECTURE's
  Versioning moved to `docs/architecture/versioning.md`. `docs/mac-setup.md` is new.
- **Verified in a scratch setup** (a bare clone of this branch, hives on the card's ports 5202 and 5203): 1 commit
  behind with Update; Update with nothing running, its question, Updating…, the reload, then the new version, Up to
  date and the last-update line; greyed for a dirty tracked file (an untracked one didn't count) and for a hive
  started with `npm start`; a pushed commit that breaks the page's tsc left the hive down, with the error in the
  terminal and the log. **Not run:** Update cutting off a real card turn (it spends Claude tokens), the `npm ci` path,
  and one machine updating another (Mac and Linux PC); those rest on the tests.
