# Probe: Electron notifications on macOS 26

Before anyone builds the hive as a Mac app (the card "Claude Hive as a Mac app, with native notifications", which
waits for this one), find out whether an Electron app built and signed on this Mac, with no Apple developer account,
gets what that app needs on macOS 26: notification permission, a notification under its own name and icon, and the
click. terminal-notifier failed at exactly that step (`docs/changelog/2026-11-29-macos-notifications.md`). A throwaway
probe app is built twice, ad-hoc signed and signed with a self-signed certificate, and it also answers what Electron
says to a Web Push subscribe, whether its Dock badge shows, and what `powerMonitor` reports for idle time and screen
lock. The developer runs everything that needs no human. You do the hand steps in Try it and press Send back, and the
same developer writes your answers into one results file. Only that file, a changelog entry and this spec land on
main.

## Outcome

**What you get:**

- `docs/probes/electron-notifications-macos-26.md` on main: for each signing, whether macOS asks for notification
  permission, whether a notification shows under the probe's own name and icon, whether the click reaches the app, and
  whether the permission survives a rebuild. It also has Electron's exact answer to a Web Push subscribe, the Dock
  badge, `powerMonitor`'s idle time and lock events, and the macOS, Electron and signing details, with your hand-test
  answers in it.
- While the card runs, a probe you build, sign and open with one command, whose window shows each check as passed,
  failed with its error, or not tried yet. It never lands.

**How to verify:**

- In the first Try it, `.probe/probe.sh open adhoc` in the card's worktree opens "Hive Probe Ad-hoc" with the hive's
  tile and a badge in the Dock. Its window lists every check, and the ones that need no human are already passed or
  failed with their error. Web Push shows Electron's exact answer.
- Press **Send in 5 s** and switch to another app: macOS asks to allow notifications for Hive Probe Ad-hoc. After
  Allow, the notification shows under that name and tile, and a click on it brings the probe forward, with its Click
  row passed. After `.probe/probe.sh rebuild adhoc` the probe shows a new build number, and its Rebuild rows record
  whether a new send showed without a new prompt.
- The same with `selfsigned`, after `.probe/probe.sh cert`, which says when it needs your password. Locking the screen
  and unlocking it fills the Lock row, and `.probe/probe.sh remove` then takes the certificate out of the login
  keychain.
- In the Try it after your Send back, the results file has every check for both signings with your answers in it, and
  the branch's change against main is that file, one changelog entry and this spec, with no probe source.

## Key decisions

- **The probe lives in an ignored folder of the worktree** (reuses). It goes in `.probe/` at the worktree's root,
  with a `.gitignore` of `*`, as the hive does for `.hive-data/` (`packages/backend/src/git/index.ts`). It's never
  committed, so nothing of it is in Ship's squash. Ship's uncommitted-work check skips ignored files
  (`packages/backend/src/git/ship.ts`), so the probe doesn't block Land on main, and Ship's worktree removal deletes
  it. Check's reviewer reads it in the worktree, not in the diff.
- **Your hand answers come back through Send back, to the same developer** (reuses). This settles the brief's open
  point: nothing commits in Try it. The probe saves every row, your Yes and No answers too, to
  `.probe/results-<signing>.json`. Your Send back names the gap as a `bug`: the spec asks for your answers in the
  results file, and the file doesn't hold them yet. The card goes to Build, the developer writes them in, Check runs
  again, and in the next Try it you press Accept & land on main. It costs one extra trip through Build and Check. If
  the card comes back to Try it without a Build, you press Back to Build.
- **One bundle id per signing** (new). `local.claude-hive.probe.adhoc` is named "Hive Probe Ad-hoc", and
  `local.claude-hive.probe.selfsigned` "Hive Probe Self-signed". They're built side by side, so a permission given to
  one can never answer for the other. `open <signing> --fresh` adds a suffix to the bundle id, so you get a first
  prompt again after one went wrong.
- **The first prompt is yours** (new). The developer's runs use bundle ids of their own, with an `.auto` suffix
  (`local.claude-hive.probe.adhoc.auto`, `local.claude-hive.probe.selfsigned.auto`), and show no notification. So the
  ids you test are first launched by you, in Try it, and a prompt Electron sets off at launch, at the badge or at the
  Web Push subscribe in Build can't use up yours. The Build and Signature rows are recorded again at your first
  `open`. In the developer's run, a step that may wait on a prompt (the keychain, a password) runs with a timeout that
  kills it and everything it started, and is recorded as needing your hand. A timeout alone doesn't keep a keychain
  prompt off the screen on macOS 26: SecurityAgent's window stays up after `codesign` is killed. So `auto` never signs
  with the self-signed key until `probe.sh cert` has signed with it once, with you there. Until then the self-signed
  `.auto` rows wait for Try it, with that reason.
- **Electron, packaged and signed by the script** (new). The probe uses the latest stable Electron at build time,
  pinned exactly in `.probe/package.json`. `@electron/packager` makes the `.app` with its name, bundle id, version and
  icon. The script calls `/usr/bin/codesign` itself, inside-out (frameworks and helpers before the app), without the
  hardened runtime, so the exact commands go in the results file. It never uses `electron .`, which runs under
  Electron's own bundle and would show Electron's name. Nothing is added to the hive's own packages.
- **A rebuild is a real update** (new). `rebuild` bumps `CFBundleVersion` and a stamp in the app's code, re-signs,
  and opens the app at the same path under the same bundle id, so the signature changes as phase 2's updates would.
  That's why both signings are tried: an ad-hoc signature's identity is its own hash, which every build changes, while
  a certificate's identity stays the same.
- **The self-signed certificate is made with `/usr/bin/openssl`** (extends). The hive's own certificate authority is
  made the same way (`packages/backend/src/tls/`). The script makes a key and a certificate with
  `extendedKeyUsage=codeSigning`, named "Hive Probe Local Signing", and imports it into the login keychain with
  `security import … -T /usr/bin/codesign`. It's trusted for code signing (`security add-trusted-cert -p codeSign`,
  which asks for your password) only if `codesign` refuses it untrusted, which it didn't on this Mac: `codesign` signs
  with it while `security find-identity` lists it as `CSSMERR_TP_NOT_TRUSTED`. The hand step is a keychain prompt on
  `codesign`'s first use of the key instead, where you enter the login keychain password and press Always Allow.
  `probe.sh remove` deletes it.
- **A throwaway key for Web Push** (new). The probe makes its own P-256 key pair with WebCrypto at each launch and
  subscribes with its public key. It never contacts the hive. Whether Electron supports `subscribe` doesn't depend on
  which valid key it's given, and the only route for the hive's key, `GET /api/push/key`, returns its private key too.

## Goals

- For a locally built Electron app on macOS 26 with no Apple developer account, and for each signing, answer: does
  macOS ask for permission, does the notification show under the app's own name and icon, does the click reach the
  app, and does the permission survive a rebuild.
- Record Electron's exact Web Push answer, whether the Dock badge shows, and `powerMonitor`'s idle time and lock events.
- Leave main with the answers, one changelog entry and this spec, and nothing of the probe.

## Non-goals

- Everything the brief puts out of scope: the Mac app itself, a login item, a click on a notification left from
  before the app quit, Xcode's personal team, the paid program, notarization, another Mac, Windows and Linux, push
  shims, and phase 2's decision on the Web Push spec's "no native app" non-goal.
- Any change to the hive's code, `CONCEPT.md` or `ARCHITECTURE.md`.
- The window's own web `new Notification()`. The probe shows its notifications from Electron's main process, as a
  desktop app would.
- Trying signing variations beyond the two (the hardened runtime, a certificate made in Keychain Access). The results
  file names what wasn't tried.

## Design

### The probe folder

```
.probe/                   git-ignored by its own .gitignore (*)
├── probe.sh              the one script
├── package.json          electron and @electron/packager, exact versions
├── main.js               the app: window, checks, notifications, badge, powerMonitor
├── index.html, sw.js     the window's page and its service worker
├── icon.icns             from packages/frontend/public/app-icon-512.png, by sips and iconutil
├── out/                  Hive Probe Ad-hoc.app, Hive Probe Self-signed.app; auto/ for the developer's .auto builds
├── data-<signing>/       Electron's userData, pointed here before the app is ready
└── results-<signing>.json
```

The probe is its own npm project, not a workspace of the hive's. Its icon is the hive's tile, so a notification
under the probe's own icon is easy to tell from Electron's atom and from Chrome's.

### The script

| Command | What it does |
| --- | --- |
| `probe.sh cert` | Makes and imports the self-signed certificate once, or says it's already there. Then it signs a test file with it, first saying that macOS may ask for the login keychain password and that you press Always Allow. It trusts the certificate for code signing, with your password, only if `codesign` refuses it as untrusted. |
| `probe.sh open <adhoc\|selfsigned> [--fresh]` | Builds the app if it's missing, signs it, and opens it. |
| `probe.sh rebuild <adhoc\|selfsigned>` | Quits the app, bumps its build number, then builds, signs and opens it in place. |
| `probe.sh auto` | The developer's run. It builds and signs both apps under their `.auto` bundle ids, in `out/auto/`, opens each in a mode that runs only the checks that need no human, saves to `results-<signing>.auto.json`, and quits. |
| `probe.sh remove` | Deletes the certificate and its key from the login keychain, and the probe's files outside the worktree (below). |

Every command prints what it ran and what comes next. Every signing prints its `codesign` lines, which go into the
results file as they are.

### The checks

Each check is a row per signing. **Auto** means the probe fills it in on every launch. **You** means a Yes or No button
in the window, next to the step it asks for.

| Check | Who | What is recorded |
| --- | --- | --- |
| Build | auto | Name, bundle id, version and icon, read back from the app's `Info.plist` |
| Signature | auto | `codesign --verify --strict` passes; the signature's kind and authority from `codesign -dv`; `spctl --assess`'s verdict, recorded only |
| Web Push | auto | Whether `PushManager` exists, its `permissionState`, and `subscribe({ userVisibleOnly: true, applicationServerKey })`'s exact answer, with the throwaway key: the error's name and message, or the endpoint's origin, after which it unsubscribes |
| Idle time | auto | `powerMonitor.getSystemIdleTime()` and `getSystemIdleState(60)`, shown live |
| Badge before | auto, you | `app.dock.setBadge("3")` at launch, before any notification, read back with `getBadge()`; you: seen in the Dock |
| Permission | you | Whether macOS asked, and whether you pressed Allow |
| Shown | auto, you | Every event Electron's `Notification` emits, a `failed` one with its error, and any permission status this Electron version exposes; you: you saw it |
| Name and icon | you | It showed as "Hive Probe Ad-hoc" (or Self-signed) with the hive's tile, and System Settings › Notifications lists it the same way |
| Click | auto, you | The `click` event, and whether the window came forward and has focus; you: you clicked it |
| Badge after | auto, you | `setBadge("4")` after Allow; you: seen in the Dock |
| Rebuild | auto, you | After `rebuild`: the new build number and signature hash, the events of a new send; you: whether macOS asked again |
| Lock | you lock, auto records | `lock-screen` and `unlock-screen` events with their times, and `getSystemIdleState` while locked |
| Other prompts | you | No prompt at launch, at the lock or at the badge, other than the notification one, or which prompt and when |

**Web Push** runs in a secure context: the window's page is served by the probe's main process on
`http://127.0.0.1:<a free port>`, and it registers `sw.js` there before it subscribes. That way the answer is about
push, not about a missing service worker. The call is the one the hive's page makes
(`packages/frontend/src/components/push.ts`).

### The window

The top of the window shows the signing, bundle id, version and build, the app's path, Electron's version and macOS's.
Below that, one line per check shows: passed, failed with the error, or not tried yet, and when. Next to it are the hand
step and its Yes and No buttons, in the order the steps are done. A **Send in 5 s** button sends the notification after
a pause long enough to switch to another app, and a log lists every event with its time. Each change is saved to
`results-<signing>.json`, and the file is read back at launch. So a relaunch or a rebuild keeps the earlier rows.

### Two passes, and where your answers go

1. **First Build.** The developer writes the probe, runs `probe.sh auto`, and writes the results file. The auto rows
   are filled in from the `.auto` apps, and every hand row reads "Not tried yet: waits for Try it", which at this point is what this spec
   asks for. If the self-signed signing needs your password, its auto rows read the same, and they fill in when you
   open it in Try it. The developer also writes the changelog entry.
2. **Check.** The reviewer reads the results file in the diff and the probe in `.probe/`. The tester has no human and
   no Mac app to open: it reads the results file and marks every hand bullet `cant-verify`. **Test data: none.** The
   bullets start from the probe, not from the hive's data, so the seeder makes none.
3. **Try it.** The app the hive runs there is the hive itself and plays no part. You run the commands, do the hand
   steps the window asks for, then run `probe.sh remove`. You press Send back with words that name the gap as a bug,
   such as "The results file doesn't have my hand answers yet. They're in `.probe/results-adhoc.json` and
   `.probe/results-selfsigned.json`.", plus anything the window can't hold, such as a screenshot of the notification.
4. **Second Build.** The feedback reader reads your Send back as a `bug`: the spec covers it and the file doesn't hold
   it yet. If it reads it as `spec` instead, the amendment has nothing to change and the card comes straight back to
   Try it with no Build: then you press Back to Build. The developer reads both JSON files and your words, writes your
   answers into the results file, describes any screenshot in words, and updates the changelog entry.
5. **Check, then Try it,** where you read the results file and press Accept & land on main.

**A failed check is an answer, not a bug.** A refusal from macOS or an error from Electron is written in as it is.
The probe not doing what this spec says, such as a button that does nothing or a row that never updates, is a bug in
the probe. The developer fixes it in the second Build, and that step is tried again in the next Try it.

### The results file

`docs/probes/electron-notifications-macos-26.md`, in a new `docs/probes/` folder:

- **What was run.** macOS's version and build, the Mac's chip, Node's version, Electron's exact version, and the macOS
  notification API that version uses (Electron moved from `NSUserNotification` to the User Notifications framework in
  PR #47817), as its release notes say. Also the exact `codesign`, `openssl` and `security` commands, the certificate's
  subject and extensions, where the apps ran from, and the Electron calls each check made. That's enough to rebuild the
  probe from the file, but not its source.
- **The answers.** One table per signing, a row per check, each passed or failed, with the error or what you saw.
- **What it means for phase 2.** A few plain lines, such as which signing keeps the permission across a rebuild, and
  whether the badge and lock events need anything. It doesn't decide phase 2.
- **What's left on the Mac.** See below.

### What's left on the Mac

The probe keeps its data in the worktree where it can, and `probe.sh remove` deletes the rest that it knows of: the
certificate and its key, `~/Library/Preferences/local.claude-hive.probe.*.plist`, `~/Library/Saved Application
State/local.claude-hive.probe.*` and `~/Library/Caches/local.claude-hive.probe.*`. It also unregisters the apps from
Launch Services. It leaves `.probe/` alone, so the results files are still there for the second Build. System Settings › Notifications may keep the probe's entries after the apps are gone. The results
file says whether they stayed, and that they can be turned off there.

## Open questions

- **Q:** Should the apps run from the worktree, or be copied to `~/Applications` as an install would be? **Default:**
  the worktree. A locally built app carries no quarantine, so where it runs from shouldn't change what macOS allows,
  and the worktree is cleaned up by itself. The results file says where they ran.
- **Q:** Should the self-signed certificate be removed after the hand steps, or kept for phase 2? **Default:** removed.
  Making one is a single command, and a code-signing certificate shouldn't outlive what it was made for.
- **Q:** If a signing gets no permission at all, should the developer try a variation, such as the hardened runtime?
  **Default:** no. The results file records the failure and names the untried variations, so phase 2 can decide
  whether they're worth a probe of their own.

## Alternatives considered

- **Hand steps as the developer's questions during Build,** answered through the manager. That's one pass instead of
  two, but the manager may settle a question on its own, a question held for hours is untested (Risk 8), and the
  brief puts the hand steps in Try it.
- **The probe writing the tracked results file during Try it.** Ship refuses to land uncommitted work, and Discard
  them and land would throw your answers away.
- **Committing the probe and deleting it in a later commit.** The squash would land nothing of it either, but the
  probe would be gone for a retry, and the reviewer would read code nobody keeps.
- **One bundle id for both signings.** A permission given under one signing would decide the other's answer.
- **The developer's runs on the bundle ids you test,** with the permission status recorded and `--fresh` as the way
  out. Dropped in the review for `.auto` ids of their own: Electron may not expose the status, and a used-up prompt
  would still cost you a rebuild.
- **The hive's own push key,** as the brief had it. Dropped in the review: it means fetching the hive's private key,
  and tests nothing a throwaway key doesn't.
- **Electron Forge or electron-builder.** Both sign for you and hide the flags the results file needs.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** It's one small probe (a main file, a page, a service worker, one script) and one results
  file, built in a loop of build, sign, run and read the error on this Mac. No chunk could be handed off without the
  rest. The second pass, writing in your answers, is the same developer session by design.

## Amendments

- 2026-12-20: "The first prompt is yours" now says the timeout kills the whole process tree and that `auto` never signs with the self-signed key until `probe.sh cert` has signed with it once, with the self-signed `.auto` rows waiting for Try it until then. On macOS 26 a keychain prompt stays on screen after `codesign` is killed, so a timeout alone would leave it for whoever comes back.
- 2026-12-20: `probe.sh cert` test-signs with the certificate even when it's already there, saying first that macOS may ask for the login keychain password and that you press Always Allow; the certificate Key decision now says `codesign` signs with the untrusted certificate, so the hand step is that keychain prompt, and `add-trusted-cert` stays only for a refusal. `codesign` didn't refuse the certificate on this Mac, and a `cert` that did nothing would have left the prompt to `open selfsigned`, unexplained.
