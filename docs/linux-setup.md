# Run a backend on Linux

A backend runs on Ubuntu 22.04+ or Debian 12+ on x86_64. Set it up once:

1. **Node 26**, then the tools the hive calls:
   ```
   sudo apt install git openssl lsof
   ```
   Add `build-essential python3` only if `npm install` has to build better-sqlite3.
2. **Tailscale**, on the Mac's tailnet (follow Tailscale's own Linux install instructions). Then, once, so the hive can fetch Tailscale's certificate as a plain user:
   ```
   sudo tailscale set --operator=$USER
   ```
   If ufw is on: `sudo ufw allow in on tailscale0`.
3. **Google Chrome**: the `.deb` from google.com/chrome. Check's tester opens `/opt/google/chrome/chrome`, headless, so no desktop is needed.
4. **Claude Code**, installed and logged in to the subscription. Trust the folder above your repos once: run `claude` there and accept the trust prompt.
5. **The spec format**: copy `format.md` and `review.md` from the Mac's `~/.claude/skills/spec-format/` into the same path on this machine.
6. **Git**: an identity, and push access for the repos it lands:
   ```
   git config --global user.name "Your Name"
   git config --global user.email "you@example.com"
   ```
7. **The hive**: clone it, then, in a terminal or tmux:
   ```
   npm install
   npm run hive
   ```
   `npm run hive` builds the page and runs the hive as `npm start` does, and starts it again each time Update in Settings → Hives makes it exit to update: it brings in origin's main, runs `npm ci` when `package-lock.json` changed, and builds the page. A SIGTERM to the hive alone (another session's `pkill`, say) starts it again at once, without fetching or building; from the third such kill within a minute on, it waits first, 30 s and then longer, up to 5 min. A SIGTERM or SIGHUP to `npm run hive` itself, Ctrl+C (during a wait too) and any other exit, a crash included, end it. Its own lines go to `~/.claude-hive/logs/run-hive.log` too (beside `HIVE_DB` when it's set). Keep the default port 4317: other hives' pages are only let in on the same port. Keeping it running (a terminal, tmux, or your own unit) is up to you: the hive ships no systemd unit.

At startup the log has one `Missing: …` line for anything the backend needs and can't find, with how to install it. The hive never refuses to start over it.

## Add it to the page

In the Mac's Settings → Backend, add the PC by its Tailscale name. Clone each repo on the PC before Add project, and set On to the PC.
