# A backend runs on Ubuntu or Debian x86_64

A backend now runs on Linux as on the Mac, set up as `docs/linux-setup.md` says. The root check reads OpenSSL 3's
printout too, so the hive's own root is no longer made again on every start there. A refused `tailscale cert` names
`sudo tailscale set --operator=$USER` and runs again every minute. Startup logs one `Missing: …` line per thing the
backend needs and can't find. The backend's own machine is named by its Tailscale label on Linux, never "this Mac".

## Detail
- The root-check bug: the old regex took every indented line after `Permitted:`. LibreSSL ends that block with a blank
  line, but OpenSSL 3 and 4 go straight on to `    Signature Algorithm:`, so the signature lines joined the block, the
  check failed, and the root and server certificate were made again on every start, which would have broken the
  phone's trust each restart. `constraintsAreOurs` (`tls/index.ts`) now ends the block where the indentation does,
  refuses any line that isn't one `DNS:`, `IP:<addr>/<mask>` or `email:` entry, and compares the entries as a set by
  value against `nameConstraints()`, IPs normalised. `PRINTED_CONSTRAINTS` is gone. The Mac's existing root passes.
- `HIVE_TEST_OPENSSL` points the tls tests at another openssl: `HIVE_TEST_OPENSSL=/opt/homebrew/opt/openssl@3/bin/openssl
  npm test -w packages/backend -- tls/index`, and the same with `openssl@4`. Both pass; before the fix, the OpenSSL 3
  run failed "keeps the root it made across a second start". The pure parser tests need no Homebrew.
- The refusal is recognised by `/access denied/i` in `tailscale cert`'s stderr. Its retry is one unref'd 60 s timer
  (`REFUSED_RETRY_MS`), cleared by any settle that isn't a refusal: success, another failure, no name, certificates
  off. Other failures still wait for a set change or the 12-hour run.
- `needs.ts` looks for files only and runs nothing: git and lsof on PATH with an executable check, openssl at
  `/usr/bin/openssl`, Tailscale through `TAILSCALE_PATHS`, Chrome at `/opt/google/chrome/chrome` (macOS: the .app's
  binary), and the spec format as both `format.md` and `review.md`. It never refuses to start. Hints the spec didn't
  word: on macOS, Tailscale says "Install the Tailscale app from tailscale.com/download", and the spec format "Put its
  format.md and review.md in <dir>", since copying from the Mac makes no sense there.
- `machineWords(os, label)` (shared) gives "this Mac"/"the Mac" on macOS and the label or "this machine" on Linux.
  `hostOs()` reads `process.platform` (`darwin` is macOS, anything else linux) and `ownLabel()` the Tailscale name's
  first label, the notifier's `label` included. `GET /api/devices` carries `os`; a page reads a backend without it as
  macOS.
- Rejected: lsof replaced by `/proc` or `ss -ltnp` on Linux (a second ports path the Mac can't test); making
  certificates with `node:crypto` or a package (Node can't sign X.509); refusing to start while something's missing;
  testing in a Linux container; a `HIVE_OS=linux` switch to show the Linux words on the Mac; showing missing needs in
  Settings or on the card.
- Left at the spec's default: the PC's own page at `http://localhost:4317`, opened on the PC, still says "this Mac" in
  Settings' This device and Backend, which are about the browser's device, not the backend's.
- Not verified, since nothing ran on the PC: the apt packages, a real tailscaled's refusal wording, Chrome at
  `/opt/google/chrome/chrome` for Check's tester, lsof's output on Linux, and a card from Refine to Ship there. They're
  checked on the PC once this is on main.
