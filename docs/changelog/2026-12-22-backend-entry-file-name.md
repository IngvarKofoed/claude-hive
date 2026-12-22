# The backend's entry file is claude-hive.ts, and npm run hive survives a stray SIGTERM

The backend starts from `packages/backend/src/claude-hive.ts`, no longer `src/server.ts`, so another session's
`pkill -f "src/server.ts"` for its own app can't match the hive, as it did twice in one day. Please don't rename it
back to anything with "server" in it. `npm run hive` now also starts the hive again when it exits 143 from a SIGTERM
the script itself wasn't sent.

## Detail
- **The kill-restart** extends the update loop (`2026-12-20-update-a-hive-from-settings`): a 143 goes straight back to
  `startHive` with no `update()`, no `npm ci` and no build, and keeps `HIVE_LAST_UPDATE` as it was. Only 143 restarts;
  a crash, SIGKILL (137), Ctrl+C (130) and every other code still end the script.
- **Told to stop:** `runHive` listens for SIGTERM and SIGHUP on `signals` (default `process`) only while `startHive`
  runs. A signal there means the script was told to stop and passed it on, so that run's 143 ends the script. Between
  runs (a build, an update) nothing listens, so a SIGTERM then kills the script by Node's default, as before.
- **Back-off, no give-up:** kills whose run lasted under `KILL_BURST_MS` (60 s) form a burst. The first
  `KILL_FREE_RESTARTS` (2) restart at once; from the third on it waits `KILL_BACKOFF_MS` (30 s), doubling, at most
  `KILL_BACKOFF_MAX_MS` (5 min). A run of 60 s or more starts a new burst. There is no give-up because only 143 counts,
  which a crash loop can't produce; a first draft that gave up after 3 kills would have left the hive down. A SIGINT,
  SIGTERM or SIGHUP during a wait ends the script with 130, 143 or 129 ("Told to stop while waiting."), since
  `main()` otherwise ignores SIGINT.
- **Cards in flight checked:** on 2026-12-22 the live hive's database (read-only) held two claude-hive cards not in
  Done, this card and "Home's count as a badge on the iPhone app"; both start the backend with
  `npm start -w packages/backend`, and neither stored command names `src/server.ts` (this card's setup notes mention it
  only in prose). So no shim.
- **Rejected:** `process.title`, since `pkill -f` matches the full argument list, which it doesn't reliably replace on
  Linux or macOS; and a one-line `src/server.ts` shim for cards in flight, which would have kept the matching name.
- **Checked by hand** on Linux with a throwaway `HIVE_DB` on port 5230: no process of the copy carried
  `src/server.ts`; a `kill` of tsx, and separately of its child node, each reached the script as 143 and restarted with
  no "Building the page"; the third kill within a minute waited 30 s and came back, the fourth straight after waited
  60 s; SIGINT to the script during that wait ended it at once with no hive; SIGTERM to `node scripts/run-hive.mjs`
  ended both with code 143, and SIGINT to the process group (Ctrl+C) with 130. Not checked on macOS.
- **Known gap, this card's saved start command:** Check runs this card's app with the start command setup saved
  for it in the hive's database, outside the branch. That command, `npx vite build --root packages/frontend`, fails
  with vite 8.4, whose `build` takes the root as a positional argument (`vite build [root]`), so it fails the same way
  on main and nothing on the branch can fix it. With the root passed positionally, the branch's app builds and
  answers. The way past it is Move on in Check, which takes this nothing-to-try card to Ship as built.
- Old changelog entries and specs keep `server.ts`: they describe the file as it was named then.
