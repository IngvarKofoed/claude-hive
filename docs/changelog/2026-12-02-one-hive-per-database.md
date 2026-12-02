# One hive per database

A hive now claims its database before it opens it, and a second hive on the same database exits before it touches
anything. A hive whose port is taken exits too, and a landing's test run ends with the hive. Before this, one card's
broken start command started hive after hive on your real database, each running the startup recovery meant for a
restart against the live cards.

## Detail
- **What happened on 2 Dec:** the setup of a hive card saved `HIVE_PORT=… HIVE_DB=… npm run build … && cd
  packages/backend && npx tsx src/server.ts`. The variables reached only the build, so the card's app was a hive on
  port 4317 and `~/.claude-hive/hive.db`. It never listened, so the app showed "starting…". Its startup recovery found
  the Try it card and started its app again, about 36 processes in a chain within 3 minutes. Each copy:
  - wrote "Landing was cut off. Nothing reached main." on Ship cards that were landing, and switched a flux worktree
    back to its branch while `dotnet test` ran on the squash;
  - wrote "The last reply was cut off" on a designer and a spec writer that were still working, and marked a turn
    `cut off`;
  - finished an already-landed card's landing again, so its history has the Landed line three extra times.
  The false lines stay in those cards' histories.
- **The claim is a SQLite lock, not a pid file.** `claimDatabase` (`db/lock.ts`) opens `<db>.lock` and holds `BEGIN
  EXCLUSIVE` on it for the life of the process. The system releases it however the process ends, a SIGKILL included,
  so no stale pid is ever left to judge. Rejected locking `hive.db` itself: exclusive locking mode would also shut out
  `sqlite3` reads while the hive runs.
- **The lock module keeps its own connections.** A first try returned the claim to `server.ts`, which dropped it, and
  garbage collection closed the connection and the lock with it: a second hive got the database. A dropped claim now
  stays held.
- **It waits 5 s before refusing,** so a `tsx watch` reload whose old process is still exiting gets the claim.
- **A taken port:** Express 5's `listen` hands the error to its callback and doesn't throw it. Ours ignored it and
  printed "Claude Hive … on http://127.0.0.1:4317", so every copy ran on with no port. `server.ts` now tries the port
  with a throwaway `net` server right after the claim and exits before the database is opened, so a taken port never
  runs the startup recovery: its resumed turns would die with the process and spend the one resume each cut-off turn
  gets. The listen callback still exits on a port taken between the probe and `listen`.
- **Test runs end with the hive:** `runToEnd` tracks its process groups, and the exit handler SIGKILLs them with
  `killRunsToEnd()`, beside the card apps' `killAll()`. They run in a group of their own, which a Ctrl+C in the hive's
  terminal never reached.
- **The setup role** is told to run the very command it reports, and that a variable in front of a command reaches only
  that command. Its check had used a different command from the one it saved.
- **Verified** on throwaway databases on ports 4327 and 4328, beside your own hive:
  - a second hive on the same database printed "Another hive is already using …" and exited;
  - a hive with its own database on a taken port printed "couldn't listen … EADDRINUSE" and exited, and the first
    stayed up;
  - once the first stopped, a new hive got the database.
  `db/lock.test.ts` covers a claim held in this process and one held by another process killed with SIGKILL.
- **Not explained:** under vitest, a SIGKILL to a run's group sometimes ended its `sleep` while `sh` lived on long
  enough to report it and exit 0, about one run in three; a plain script never did. So `apps.test.ts` checks that
  nothing of the group runs on, not the run's reason.
- **Known gaps:**
  - `killAll` and Stop skip a card app's group once its top `sh` has exited, even if something in the group still runs,
    such as a command that starts a server in the background.
  - An app that is itself a hive with a database of its own still starts a second hive. That's fine, since it can't
    reach yours.
