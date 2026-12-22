# Run the hive on a Mac

1. **Node 26**, **git**, **Google Chrome** (Check's tester opens it, headless) and **Claude Code**, installed and logged in to the subscription. Trust the folder above your repos once: run `claude` there and accept the trust prompt.
2. **The spec format**: `format.md` and `review.md` in `~/.claude/skills/spec-format/`.
3. **Tailscale**, for your phone and your other hives.
4. **The hive**: clone it, then, in a terminal or tmux:
   ```
   npm install
   npm run hive
   ```
   `npm run hive` builds the page and runs the hive as `npm start` does, and starts it again each time Update in Settings → Hives makes it exit to update: it brings in origin's main, runs `npm ci` when `package-lock.json` changed, and builds the page. A SIGTERM to the hive alone (another session's `pkill`, say) starts it again at once, without fetching or building; from the third such kill within a minute on, it waits first, 30 s and then longer, up to 5 min. A SIGTERM or SIGHUP to `npm run hive` itself, Ctrl+C (during a wait too) and any other exit, a crash included, end it. Its own lines go to `~/.claude-hive/logs/run-hive.log` too (beside `HIVE_DB` when it's set). A hive started with `npm start` runs as before, with Update greyed.

The page is at `http://localhost:4317`. The Mac app (`npm run mac-app`) opens it in a window of its own; it doesn't run the hive.
