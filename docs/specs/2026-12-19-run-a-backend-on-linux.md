# Run a backend on Linux

The always-on PC runs Ubuntu or Debian on x86_64 and should be the second backend, the one that keeps projects
moving while the Mac sleeps. Notifications are already Web Push, so what's left is small. On Linux the hive's own root
certificate is made again on every start. `tailscale cert` is refused without operator rights, and nothing says what
to do about it. lsof and Google Chrome may simply be missing. And the PC's words say "this Mac". This card fixes the
root check so it reads OpenSSL 3 as well as LibreSSL. It names the operator command, and checks once at startup for
what the backend needs. It words the backend's own machine by its name. It also adds a short Linux setup doc. Nothing
changes on the Mac.

## Outcome

**What you get:**

- `npm install` and `npm start` on the Ubuntu/Debian PC start a backend. The Mac's page adds it by Tailscale name, and
  it runs a card from Refine to Ship, with Check's tester in Chrome and Try it's app open from the Mac and the iPhone.
- When `tailscale cert` is refused, the problem line names `sudo tailscale set --operator=$USER`, and Tailscale's
  certificate comes within a minute of running it, with no restart.
- The hive's own root certificate is made once on the PC and kept across restarts.
- At startup, one line for each thing the backend needs and can't find, with how to install it.
- The PC's own name, never "this Mac", in its part of Settings' Other devices, its Try it proxy reason and its
  startup log. `docs/linux-setup.md` says what to install and how to start it.

**How to verify** (on the real PC, from the Mac's page):

- With HTTPS Certificates on for the tailnet, follow `docs/linux-setup.md`, but leave out Google Chrome and
  `sudo tailscale set --operator=$USER`, then `npm start`. The log has a "Missing: Google Chrome" line. The Other devices line says Tailscale refused the
  certificate, and names the command. Run the command. Within a minute, with no restart, the PC's part of Settings →
  Other devices says "Tailscale's certificate, from Let's Encrypt, valid until …".
- Stop and start the PC's backend twice. "Made the hive's root certificate." appears only in the very first start's
  log, and `~/.claude-hive/tls/ca.crt` keeps its date.
- Add the PC in Settings → Backend. Home lists its projects. Its Other devices part names the PC where the Mac's part
  says "this Mac", and has no macOS firewall line.
- Install Google Chrome. The backend needs no restart, since the check only reports. Take a card in a project on the
  PC from Refine to Ship. Check's tester opens the app in Chrome, and Try it's app
  opens from the Mac and the iPhone. Once the card leaves Try it, `lsof -nP -iTCP -sTCP:LISTEN` on the PC shows
  nothing on the card's ports. The card lands on main as one commit.
- On the Mac, the hive starts and runs as before, its root kept. Its Other devices part still says "this Mac" and has
  the firewall line.

**Nothing to try:**
Every change shows only on a Linux backend, and the card's app in Try it runs on the Mac, where nothing changes, so you
check it on the PC once it's on main.

## Key decisions

- **The root check reads the constraints by their form, and compares them by value** (extends). `rootIsOurs` in
  `tls/index.ts` takes every indented line after `Permitted:`. LibreSSL ends that block with a blank line, but OpenSSL 3
  and later go straight on to the signature. So the check fails, and the root and server certificate are made again
  on every start, which breaks the phone's trust each restart. Run on this Mac with Homebrew's OpenSSL 4.1, the second
  start logged "isn't one this hive made: making a new one". The block now ends where the indentation does. Any line
  in it that isn't a `DNS:`, `IP:` or `email:` entry fails the check, and IPs are compared after normalising them.
- **`/usr/bin/openssl` stays the one openssl** (reuses). Ubuntu and Debian put OpenSSL 3 there. The `-config` and
  `-extfile` files written for LibreSSL work unchanged: the same run made the root and server certificate without
  error.
- **The tls tests take another openssl from `HIVE_TEST_OPENSSL`** (extends). Run once with Homebrew's OpenSSL, they
  cover the OpenSSL family from the Mac, with no Linux container.
- **A refused `tailscale cert` names the operator command and is tried every minute** (extends). `TailscaleCert`
  recognises "Access denied" in the CLI's output. Until a run isn't refused, it runs again each minute by itself, so
  the problem line clears once you've fixed it.
- **lsof stays, on both machines** (reuses). `preview/ports.ts` keeps its lsof calls, whose flags and output are the
  same on Linux. Debian doesn't always install lsof, so the startup check names it.
- **One startup check of what the backend needs** (new). A new `packages/backend/src/needs.ts` looks for git,
  openssl, lsof, Tailscale, Google Chrome and the spec format by their files, and runs no commands. `server.ts` logs one
  line for each missing need, with how to install it. It only reports and never refuses to start.
- **The tester's Chrome is where Playwright finds it** (reuses). `browserServer()` is unchanged. Playwright's `chrome`
  channel looks in `/opt/google/chrome/chrome` on Linux, and the startup check looks there too.
- **Words for the backend's own machine come from one helper** (new). `machineWords(os, label)` in
  `packages/shared` gives "this Mac" and "the Mac" on macOS, as today. On Linux it gives the machine's Tailscale label,
  or "this machine" when it has none. The page learns the backend's OS from a new field, `DevicesInfo.os`.

## Goals

- The backend runs on Ubuntu/Debian x86_64 as it runs on the Mac, and never quietly goes without something it needs.
- The certificates, Tailscale's included, work on Linux and survive restarts.
- Nothing that works on the Mac today changes.

## Non-goals

- Windows, ARM Linux, other distros: they may work, but nobody checks them.
- A systemd unit, or any other way of keeping the backend running.
- One usage-limit hold shared across backends, refusing a repo already on another backend, packages and images.
- Notification and Stay quiet changes: Web Push and the pages' reports already work from any backend.
- Internal names: `kind: "mac"` for the loopback page, and code comments about the Mac, stay as they are.

## Design

### Certificates

The certificates are made in `tls/index.ts`. In `rootIsOurs`, after `Name Constraints: critical` and `Permitted:`,
the block is every line indented deeper than `Permitted:`. It ends at LibreSSL's blank line, and at OpenSSL 3's
less-indented `Signature Algorithm:`. The check fails when any line in the block isn't one `DNS:…`, `IP:…/…` or
`email:…` entry, so a root with an extra entry of another type (`URI:`, `othername:`) is still refused, as today.
Each IP entry's address and mask go through
`normalName`, so `FD7A:115C:A1E0:0:0:0:0:0` and `fd7a:115c:a1e0::` are equal. The block is compared as a set against
the list `nameConstraints()` writes, built from `PERMITTED_RANGES`, and `PRINTED_CONSTRAINTS` goes. The
`CA:TRUE, pathlen:0` and `Excluded:` checks stay: both printers write them alike. Every root LibreSSL made on a Mac
still passes, so the Mac's root, and the phone's trust in it, stay.

The header comment's "LibreSSL 3.3.6" becomes "LibreSSL on macOS, OpenSSL 3 on Linux". A missing `/usr/bin/openssl`
keeps today's `problem()`, "The hive couldn't make its certificate: …", and the startup check names it as well.

### Tailscale on Linux

On Linux, `tailscale` is on PATH, as `/usr/bin/tailscale` from Tailscale's apt package, and `TAILSCALE_PATHS` already
tries PATH first. `tailscale status --json` needs no rights. `tailscale cert` needs root or Tailscale's operator: as a
plain user it fails with "Access denied: cert access denied", and today the problem line repeats those words.

`TailscaleCert.fetch` (`tls/tailscaleCert.ts`) treats a failed run whose stderr matches `/access denied/i` as a
refusal. While the problem is a refusal, it reads:

> Tailscale refused this user its certificate. Run `sudo tailscale set --operator=$USER` once on <machine>, and the
> hive picks it up within a minute.

While the last run was refused, `TailscaleCert` keeps an unref'd 60 s timer that calls `ensure` with the latest
snapshot. The timer is cleared as soon as a run isn't refused. Set changes and the 12-hour timer go on as today. The
line reaches Settings through `tailscaleCertificateProblem` and the startup log through its Other devices line. On the
Mac, the CLI talks to the app with the user's own rights, so it's never refused and nothing there changes.

### Card ports and the tester's browser

`preview/ports.ts` stays as it is. On Linux, lsof run as a plain user sees only that user's processes, as on macOS,
and a card's apps are the user's. Without lsof, `listeners()` reads every port as free, as it does today, so the
startup line is the word that it's missing.

`browserServer()` (`hive.ts`) stays as it is. Headless Chrome needs no display, so a PC with no desktop runs the
tester.

### What the backend needs, at startup

`needs.ts` exports the table and `missingNeeds({ os, specFormatDir })`. Each need is found by looking for its file:
on PATH, with an executable check, or at a fixed path. `server.ts` calls it once, after the "Claude Hive … on" line,
and logs each missing need on one line:

```
Missing: lsof, which finds free card ports and stops what a card's app leaves on them. Install it with: sudo apt install lsof
```

| Need | Looked for | What it's for | Install on Linux |
| --- | --- | --- | --- |
| git | `git` on PATH | every worktree, checkpoint and landing | `sudo apt install git` |
| openssl | `/usr/bin/openssl` | the hive's own certificate for other devices | `sudo apt install openssl` |
| lsof | `lsof` on PATH | free card ports, and stopping what's left on them | `sudo apt install lsof` |
| Tailscale | `TAILSCALE_PATHS` | other devices, and other hives' pages | see `docs/linux-setup.md` |
| Google Chrome | `/opt/google/chrome/chrome`; on macOS `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` | Check's tester | the `.deb` from google.com/chrome |
| The spec format | `format.md` and `review.md` in `specFormatDir` | the spec writer, planner and spec review | copy `~/.claude/skills/spec-format/` from the Mac |

On macOS the install column has the Mac's own hints: `xcode-select --install` for git, and "install Google Chrome".
openssl and lsof come with macOS. A Mac that has everything gets no new line. The startup log is the only place a
missing need shows: neither Settings nor the card names it.

### Words for the backend's own machine

`machineWords(os: "macos" | "linux", label: string | null)` lives in `packages/shared`. The backend reads its OS
from `process.platform`: `darwin` is macOS, and anything else is linux. It reads its label from the address set's
Tailscale name, through one function shared with the notifier's `label`, which reads it the same way today.

- `server.ts`: "Tailscale isn't running, so the hive answers only this machine." With no Tailscale there's no label.
- `net/addresses.ts`: "Couldn't read this machine's network interfaces".
- `preview/proxy.ts`: "Can't open from other devices: port 6213 is taken on pc."
- `GET /api/devices` adds `os`. `DevicesPanel` takes the label from `useBackend()`, or "this machine" when it has
  none, for the Tailscale-not-running line, the line about the machine's own page, and "Made … on …". It shows the
  macOS firewall note only for `os: "macos"`. Where the name would start a sentence, the sentence is reworded
  ("On pc, its own page stays on …").

### Docs

- **`docs/linux-setup.md`** (new, short):
  - Ubuntu 22.04+ or Debian 12+ on x86_64.
  - Node 26, and `sudo apt install git openssl lsof`. `build-essential` and `python3` only if `npm install` has to
    build better-sqlite3.
  - Tailscale on the Mac's tailnet, with `sudo tailscale set --operator=$USER`. If ufw is on,
    `sudo ufw allow in on tailscale0`.
  - Google Chrome's `.deb`.
  - Claude Code installed and logged in to the subscription, with the folder above the repos trusted once.
  - The spec format copied from the Mac.
  - A git identity and push access for the repos it lands.
  - Clone the hive, `npm install`, `npm start` on the default port 4317, since other hives' pages are only let in on
    the same port. Keep it running yourself.
  - Add the PC in the Mac's Settings → Backend. Clone each repo on the PC before Add project with On set to the PC.
- **CONCEPT.md**, Backend: the "Planned, its own card" bullet goes. A bullet says a backend runs on macOS or on Linux
  (Ubuntu or Debian, x86_64), set up as `docs/linux-setup.md` says.
- **ARCHITECTURE.md**: the Backends "Planned" bullet goes. Tech Stack's Hosting row says a backend runs on macOS or
  Linux. The TLS row says `/usr/bin/openssl`: LibreSSL on macOS and OpenSSL 3 on Linux.
- **`docs/architecture/api.md`**, Certificates, says the same about openssl. **`preview-service.md`**'s "taken on the
  Mac" names the machine.

## Open questions

- **Q:** The PC's own page at `http://localhost:4317`, opened on the PC, still says "this Mac" in Settings' This device
  and Backend. Reword those too? **Default:** no. You reach the PC from the Mac's page and the iPhone, and those lines
  are about the browser's device, not the backend's.
- **Q:** On Linux, name the machine by its Tailscale label or call it "this machine"? **Default:** the label (`pc`), and
  "this machine" only when it has none. Read on the Mac, "this machine" would sound like the Mac.

## Alternatives considered

- **Read ports from `/proc`, or with `ss -ltnp`, on Linux.** That needs no install, but it's a second code path for
  ports that can't be tested from the Mac. One `apt install lsof` is cheaper.
- **Make the certificates with `node:crypto` or a package.** Node can't sign X.509 on its own, and a package is a
  dependency for something openssl already does on both machines.
- **Refuse to start while something's missing.** Without Chrome or Tailscale, most cards still run, so a line is
  enough.
- **Retry a refused `tailscale cert` only at the next start or on the 12-hour timer.** The problem line would stay up
  long after you'd fixed it.
- **Test in a Linux container on the Mac.** You ruled that out. Homebrew's OpenSSL covers the certificates, and the
  PC covers the rest.
- **Go through Try it for the Mac's part, or add a `HIVE_OS=linux` switch so Check and Try it can show the Linux
  words on the Mac.** You kept Nothing to try: the first real check is on the PC after landing, and a miss is a
  follow-up card.
- **Show missing needs in Settings' Other devices or the header's backend line, or on the card where lsof or Chrome
  is missed.** You kept the startup log only.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk, in parallel.** The lead builds the code: the root check in `tls/index.ts` and
  its `HIVE_TEST_OPENSSL` run against Homebrew's OpenSSL, the refusal in `tls/tailscaleCert.ts`, `needs.ts` and its
  call in `server.ts`, `machineWords`, `DevicesInfo.os` and `DevicesPanel`. A subagent writes `docs/linux-setup.md` and
  the CONCEPT, ARCHITECTURE, `api.md` and `preview-service.md` edits from this spec. Those files are the subagent's
  own, and the spec settles everything they say.
- **Opus 5.5 lead, Sonnet 5.5 for the docs.** The root check and the refusal need judgment about output that can't be
  seen from the Mac. The docs only transcribe settled decisions.
