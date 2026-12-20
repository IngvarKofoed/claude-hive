# Claude Hive as a Mac app, with native notifications

The Mac app is an Electron app in `packages/desktop/`. It opens the hive's page at the Mac's Tailscale address in a
window of its own. It runs as a login item that stays in the menu bar, and its Dock icon shows Home's count as a badge.
The probe found that Web Push doesn't work inside Electron (`docs/changelog/2026-12-20-electron-notifications-on-macos-26.md`),
so the app is a new kind of device. Each backend reaches it over the page's own event stream, and its main process shows
the notification. It sits in the same device list as the iPhone and Chrome, so the device switches, project switches,
texts, Stay quiet and Send a test notification all work for it. Stay quiet reads idle time and screen lock from
`powerMonitor`, so there's no Allow prompt. One command builds the app, signs it with a self-signed certificate it makes
the first time, and installs it.

## Outcome

**What you get:**

- `npm run mac-app` builds "Claude Hive.app", signs it and installs it in `~/Applications`. It opens Home at this Mac's
  Tailscale address, starts at login, and stays in the menu bar and the Dock when its window is closed.
  `npm run mac-app -- --remove` removes all of it again: the app, its login item, its data, and the signing
  certificate and key.
- Notifications show in Notification Center as Claude Hive, with the hive's tile and the subtitle on its own line. A
  click opens the card or chat in the app's window.
- The Dock icon's badge shows the same number as the header's Home count, and follows it as entries come and go.
- The app is a device in Settings: "Mac app" under Your devices, with its own column under What to notify about. Stay
  quiet counts it in front while its window has the focus and you're using the Mac, with no Allow.

**How to verify:**

The first bullet is checked in Try it, with the Try it build. The other three need a hive that runs this card's code,
so they're checked after landing (see Trying it before it lands).

- Run `npm run mac-app` for the first time. macOS asks for your keychain password once, and the app opens on Home. Run it
  again: there's no keychain prompt, and the app restarts as the new build.
- **After landing:** in the app's Settings › This device, press Turn on notifications. macOS asks for permission once, and a test
  notification shows under Claude Hive's name and tile. Close the window and make a card need you: a notification
  shows, and clicking it opens that card in the app's window. The badge then matches Home's count, and goes down when
  you answer.
- **After landing:** run `npm run mac-app` again, then make another card need you. The notification shows with no second permission
  prompt.
- **After landing:** turn Stay quiet off, quit the app, make a card need you, then open the app: its notification shows once. A card
  that stopped waiting before you opened the app shows nothing. With Stay quiet on, opening the app by hand shows none
  of them, because your focused window counts as in front. With Stay quiet on and the app's window focused while you
  type, a new wait notifies no device.

## Key decisions

- **A native app after all** (diverges). This goes against the Web Push spec's non-goal "a native app"
  (`docs/specs/2026-12-19-notifications-from-every-backend-over-we.md`). The probe showed that Electron's `subscribe()`
  throws "push service not available", so the app shows notifications from its main process. Web Push stays as it is
  for the iPhone and for Chrome. Nobody has yet seen a self-signed app show a notification on macOS 26, or keep its
  permission after a rebuild. That's first checked by hand after landing. If it fails, a new card fixes it, and Chrome
  keeps notifying meanwhile.
- **Delivery over the page's own streams** (extends). The app's page already keeps one `EventSource` per backend in its
  list. A backend sends `notification.show`, which names the device, on that stream. The page hands the notification to
  the main process through a preload bridge and reports back what happened. The main process keeps no streams of its
  own and doesn't need to know the backend list.
- **A second kind of device in the same list** (extends). `pushDevices` takes `kind: "app"` rows beside the Web Push
  rows. They share the id that's the same on every backend, `removed`, the switches, the projects' `notifyOff`, the gate
  and Send a test notification. An app row has no subscription, so adopting another key doesn't end it.
- **Acknowledged, else held until the next connection** (new). A notification to the app counts as sent only once the
  page reports it shown. Until then it waits in the backend's memory. It goes out again each time the app's page
  reports in on that backend, as long as its wait still stands and the gate still passes. It's dropped after 12 hours,
  as long as Web Push's `TTL_S`. This covers a Mac asleep behind a half-open stream as well as an app that was quit.
  Stay quiet still applies to a held note. Opening the app by hand puts its window in front, so with Stay quiet on that
  drops every held note. Home lists them anyway.
- **Stay quiet from `powerMonitor`** (extends). In the app, `idle.ts` takes its answer from the main process instead of
  Chrome's `IdleDetector`. The main process reads `powerMonitor.getSystemIdleState(<the minutes in seconds>)`, so "in
  front" means the window is visible and focused and that read says `active`. Presence, its 30 s beat and its freshness
  windows stay as they are.
- **Electron 45.8.2 and `@electron/packager` 20.3.1, pinned exactly** (new). These are the versions the probe ran.
  `packages/desktop` is an npm workspace, but its tests and typecheck never need the Electron binary. Only
  `npm run mac-app` downloads it, so Linux backends install and test as before.
- **One self-signed certificate, made once** (new). "Claude Hive Local Signing" goes in the login keychain, made with
  `/usr/bin/openssl` the way the probe made its certificate, but valid for 10 years. Every build is signed with it, so
  the app's designated requirement, which is the bundle id plus the certificate's leaf, never changes. macOS keeps the
  notification permission across rebuilds.
- **The address is fixed when the app is built** (new). The install command asks this Mac's running hive for its
  Tailscale address (`GET /api/devices`) and for its root's fingerprint, and writes both into the app. It also writes in
  the root itself (`GET /api/certificate`), but only when its SHA-256 matches that fingerprint. `--url` overrides the
  address. The window shows that origin and nothing else.

## Goals

- The hive's notifications on the Mac come under its own name and icon, without Chrome running.
- A Dock icon that shows Home's count at a glance.
- Every backend in the app's list reaches the app, with the same switches, texts and Stay quiet as every other device.
- One identity across rebuilds, with no Apple developer account.

## Non-goals

- An Apple developer account, notarization, the App Store and the hardened runtime.
- Updating the app itself. It's a shell around the page, so the hive's own updates need no rebuild.
- Notifications while the app isn't running, beyond what the 12-hour hold shows once it starts.
- A click on a notification shown before the app last quit opening its card. It opens the app.
- Switching Chrome's device off or removing it when the app registers. You switch it off yourself.
- Windows and Linux apps, Web Push inside Electron, and any change for the iPhone or for Chrome on another computer.
- Remembering the window's size and place, and more than one window.

## Design

### The app (`packages/desktop/`)

The main process is TypeScript compiled with `tsc` to `dist/`. The preload is one CommonJS script, as a sandboxed
preload must be.

- **The window** is one `BrowserWindow` that loads the configured URL, with `contextIsolation`, `sandbox`, no
  `nodeIntegration`, and `backgroundThrottling: false`. The last setting matters because the page keeps working while
  the window is hidden: its streams, the badge and the acknowledgements.
  - **Closing the window hides it.** The page, its streams and its presence keep running.
  - **Quitting really quits.** Cmd+Q, the menu bar's Quit and the Dock's Quit all end the app.
  - **A second launch** shows the existing window (`requestSingleInstanceLock`).
  - **The Dock icon** (`activate`) shows the window.
  - **The menu bar** is Electron's default app menu, which also brings Cmd+C and Cmd+V.
- **Links** that open a new window, and any navigation away from the configured origin, go to the default browser
  (`setWindowOpenHandler`, `will-navigate`). That covers Try it's app links, mockups opened in a tab and outside links.
  `/on/<machine>/…` addresses are on the page's own origin, so they stay in the window.
- **The menu bar icon** is a template image, `assets/trayTemplate.png` and `@2x`, drawn in black from the hive's mark.
  Clicking it shows a menu with "Open Claude Hive" and "Quit Claude Hive".
- **The login item** is set with `app.setLoginItemSettings({ openAtLogin: true })`, once, on the app's first launch.
  A flag in `userData` records that, so turning it off in System Settings › General › Login Items stays off.
  - **At login** the app starts with its window hidden, in the Dock with its badge and in the menu bar.
  - **Opened by hand,** it shows its window.
  - **Which launch it was** is read through `getLoginItemSettings()`. Check what Electron 45's types offer before you
    write it. If Electron can't tell a login launch from a launch by hand, the window shows at login too.
- **Certificates.** The app trusts whatever macOS trusts, which includes Tailscale's Let's Encrypt certificate. It also
  trusts a chain that ends at this Mac's hive root. The hive's TLS sends only its leaf, so the root comes with the app:
  the DER written in at build time, kept only when its SHA-256 is the fingerprint written in beside it. The leaf must
  be signed by that root, be within its dates and name the host. A server that sends a root along has it matched by
  the fingerprint the same way. That check lives in `session.setCertificateVerifyProc`, which goes on to Chromium's own
  verdict for everything else. Another machine's own root isn't trusted, the same as in Chrome. The hive's TLS doesn't
  change, so no other device gets anything new.
- **Notifications** are `new Notification({ title, subtitle, body })` with no `icon`, so macOS shows the bundle's
  icon.
  - **Each one is kept** in a set until it closes, so it isn't garbage-collected.
  - **The same tag replaces the older one,** with Electron's notification id or group where its types allow, or by
    closing the earlier one first.
  - **When `notify` answers:**
    - Electron's `show` event answers `{ ok: true }`.
    - A `failed` event answers `{ ok: false, message }`.
    - With neither within 8 s, it answers `{ ok: false }` too, with "macOS didn't show it. Answer its prompt, or allow
      Claude Hive in System Settings › Notifications." A `failed` message says the same about System Settings.
  - **The last 200 note ids** stay in memory with their answers. A repeat shows nothing and answers what the first one
    answered. If the first hasn't answered yet, the repeat waits for it.
  - **A click** shows and focuses the window, then sends the note's path to the page.
- **Activity.** The page gives the main process Stay quiet's minutes. The main process reads `getSystemIdleState` every
  5 s, and on `lock-screen` and `unlock-screen`, and sends `active` to the page each time it changes.

### The bridge

The preload exposes `window.hiveDesktop`. Its type, `HiveDesktopBridge`, lives in `packages/shared/src/desktop.ts`,
because the page and the app both use it:

```ts
interface HiveDesktopBridge {
  notify(note: AppNote): Promise<{ ok: true } | { ok: false; message: string }>;
  setBadge(count: number): void;          // 0 clears it
  setIdleMinutes(minutes: number): void;
  onActivity(listener: (active: boolean) => void): () => void;
  onOpen(listener: (path: string) => void): () => void;
}
```

Every IPC handler in the main process checks that `event.senderFrame` is on the configured origin, and does nothing
otherwise.

### Building and installing: `npm run mac-app`

This is a root script that runs `packages/desktop`'s `install-app`. It's for macOS only, and refuses anywhere else with
one line. It runs in your terminal, and every step prints one line:

1. **The address.** Read `http://localhost:${HIVE_PORT:-4317}/api/devices`: the first address's `url`, and
   `certificate.fingerprint`. Then read the root from `/api/certificate`, and keep it only when its SHA-256 is that
   fingerprint. With `--url`, only the fingerprint and the root are read, and the step goes on without them if those
   reads fail. With no hive answering and no `--url`, the command stops: "Start the hive on this Mac first, or pass
   --url."
2. **Compile,** then fetch Electron's binary with its own `install.js`, into Electron's default cache.
3. **The icon.** Make `icon.icns` from `packages/frontend/public/app-icon-512.png` with `sips` and `iconutil`.
4. **Package** with `@electron/packager`, with `config.json` (the URL, the fingerprint and the root) inside it:
   - name "Claude Hive";
   - bundle id `local.claude-hive.app`;
   - the version from `APP_VERSION`.
5. **The certificate.** When `security find-certificate -c 'Claude Hive Local Signing'` finds none, make it:
   - an RSA 2048 key for code signing only (`CA:FALSE`, Key Usage Digital Signature, Extended Key Usage Code Signing,
     each critical), valid for 3650 days, made through a `-config` file, since LibreSSL has no `-addext`;
   - imported with `-T /usr/bin/codesign` through a `.p12` that is deleted at once, together with the PEM key.
6. **Sign** inside out with `--timestamp=none`, with no `--deep`, no hardened runtime and no entitlements, as in the
   probe's commands. Then run `codesign --verify --strict`.
   - The first signing with a new key opens macOS's keychain prompt. The command says so first ("macOS asks for your
     login keychain password once: choose Always Allow") and waits, with no timeout.
7. **Install.** Quit a running Claude Hive by its bundle id, `ditto` the bundle into `~/Applications/Claude Hive.app`,
   and `open` it.

The output goes to `packages/desktop/out/`, which git ignores.

**`npm run mac-app -- --remove`** undoes everything the command and the app left outside the repo, one line per step:

1. It starts the app with `--remove-login-item`, which turns its login item off and quits.
2. It quits a running Claude Hive.
3. It deletes `~/Applications/Claude Hive.app` and the app's data, `~/Library/Application Support/Claude Hive`.
4. It deletes the certificate and its key with `security delete-identity -c 'Claude Hive Local Signing'`.

macOS may keep the app's entry in System Settings › Notifications. The command says so, as the probe found.

### The app as a device

`StoredDevice` becomes a union on `kind`. A row without `kind` reads as `"push"`, so nothing needs upgrading.

- **The app's row** is `{ kind: "app", id, name, opens: "card", since }`, with no endpoint, keys or origin.
- **In `DeviceStatus`,** `kind` is added, and `service` becomes `PushService | null`, null for the app.
- **`PUT /api/push/devices`** also takes `{ id?, name, kind: "app" }`. It answers `{ id, settings }` as for Web Push:
  - without an `id`, a new id;
  - 410 for an id in `removed`;
  - no key check and no https check.
- **Adopting a key** (`adoptKey`) ends only `kind: "push"` rows.
- **The name** is "Mac app", numbered like any other ("Mac app 2").

A backend still on an older version refuses the body, so Your devices shows the app as not registered there until that
backend is updated.

### Sending to the app

`Notifier.deliver(wait)` sends each app device's notification through `toApp(wait, device)`, behind the same `gate()`.
The `ended` check never applies to an app.

- **What goes out.** `toApp` keeps `{ noteId, wait, firstAt }` in `pending`, a `Map<deviceId, Map<waitKey, …>>`. Then
  it emits `notification.show { device, note }` on the hub. `AppNote` is `{ id, title, subtitle, body, path, tag }`,
  filled from the shared texts when it's sent, with `pathFor()`'s named path.
  - **The subtitle stays a field of its own.** It's merged into the body only for Web Push.
  - **The event** is broadcast like every other event: each page ignores it unless it's that device. It joins
    `QUIET_EVENTS`.
- **The acknowledgement.** `POST /api/push/devices/:id/shown { note, ok, message? }` is the page's report:
  - `ok`: the note leaves `pending`, and the device's `lastSentAt` is set;
  - not `ok`: it leaves `pending` too, and `lastFailure` takes the message, as a failed Web Push send's does;
  - an unknown note is ignored.
- **Sent again on the next report.** `Presence` gets `onReport(listener)`, called with the device id on every
  `POST /api/presence` that carries one. A page reports on every stream (re)connect, so this fires once the app is back
  on that backend. The notifier then sends every pending note of that device again, under its same note id, when:
  - its wait is still in `current()`;
  - the gate still passes, Stay quiet included;
  - it's under 12 h old.

  Any other note is dropped, with a log line that says why. Each send, the first included, goes out only when Presence
  has an open stream for that device. The main process's id memory makes a repeat harmless.

  Opening the app by hand puts its window in front, and its first report says so. With Stay quiet on, that report drops
  every held note, the same as any other wait. So held notes show when the app starts hidden at login, or when Stay
  quiet is off.
- **What drops pending notes.** Removing the device, a shared set that removes it, and `close()`. A restart loses them
  too, since every wait standing at startup is seeded as seen already.
- **The test.** Send a test notification to an app emits a note that isn't kept in `pending`. It waits up to 10 s for
  the acknowledgement, which the app sends within its own 8 s, so its words reach Settings. Without an open stream it
  answers "The Mac app isn't connected to <machine>.", and without any answer, "The Mac app didn't answer within
  10 s."

### On the page

- **`components/desktop.ts`** reads `window.hiveDesktop`. `DesktopStartup`, mounted beside `PushStartup` inside
  `ForYouProvider`, renders nothing and does nothing outside the app. In the app it:
  - sets the badge to `useForYou().items.length`, the header's count;
  - hands each `notification.show` for this device, from every backend (`subscribeEvery`), to `notify`, and posts the
    answer to that backend's `/shown`;
  - follows `onOpen` with `navigate(path)`, as `PushStartup` does with the worker's `hive-open`.
- **`idle.ts`** in the app never starts `IdleDetector`. `startIdle(minutes)` calls `setIdleMinutes` instead, and
  `idleActive()` returns the bridge's last `active`, whose changes reach `onIdleChange`.
- **`api/events.ts`** gets `reportPresence()`. It posts presence to every open stream under the device id the page has
  now, and resolves once each post has answered. `postTo` returns that post's promise for it.
- **`usePush()`** gets the browser kind `desktop`. The state is `ask` until a reachable backend holds this device, and
  `on` after that. Turn on notifications:
  1. registers `{ kind: "app" }` with every reachable backend, the page's own first, as `registerDevice` does with no
     key sync;
  2. calls `reportPresence()`, so each backend knows the app's stream under its new id. A backend sends the app's
     notes only over such a stream, so without this the first test always answered "isn't connected";
  3. then asks the page's own backend for a test notification, which is when macOS asks for permission. If that test
     doesn't come back shown, This device says: "Answer macOS's prompt, then press Send a test notification."

  Remove forgets the id, as on any device.
- **Settings' words:**
  - **This device,** in the app, says notifications come from this app, under Claude Hive in System Settings ›
    Notifications. It adds that Chrome on this Mac is a device of its own, to switch off under What to notify about so
    nothing comes twice.
  - **Stay quiet** shows "This app reads idle time and screen lock from macOS." in place of Allow.
  - **The Mac's `localhost` page** names the Mac app before Chrome as the way notifications reach this Mac.

### Trying it before it lands

The notification checks need a hive that runs this card's code, and in Try it there's none the app can reach. The
card's app at its phone address (port + 1000) comes through the Try it proxy, and the guard refuses requests that proxy
forwards. So the hand checks are split in two:

- **In Try it,** `npm run mac-app -- --try` builds "Claude Hive Try", with bundle id `local.claude-hive.try`, against
  your own hive. Its `config.json` marks it as a Try it build, so it never sets the login item. It checks the shell:
  - the build, and the signing with its one keychain prompt;
  - the window and the page;
  - the menu bar icon, the Dock, and links opening in the browser.

  `npm run mac-app -- --remove --try` removes it again, and leaves the certificate for the real app.
- **After landing, once your hive has restarted on the new main,** `npm run mac-app` builds the real app. The
  How-to-verify bullets marked "After landing" are run then: permission, notifications, the click, the badge, the hold,
  and the rebuild that keeps the permission.
- **If one of them fails,** a new card fixes it, for example macOS never showing a self-signed app's notification, or
  asking again after a rebuild. Nothing is undone meanwhile: an app that never registered gets nothing, and Chrome keeps
  notifying.

### Docs

- **CONCEPT:** the Mac app under The Page and Hands Off, Settings' This device and Stay quiet, and the device list.
- **ARCHITECTURE:**
  - the Notifier row: app devices, `notification.show` and the hold;
  - Project Structure: `packages/desktop`;
  - Tech Stack: Electron and `@electron/packager`;
  - `docs/architecture/api.md`: the new body and `/shown`.
- **The changelog entry** `docs/changelog/2026-12-20-mac-app.md` says the app reverses the Web Push spec's "no native
  app" non-goal, and cites `electron-notifications-on-macos-26`. It says the probe's open rows on permission, showing,
  the click and the rebuild are checked by hand after landing.

## Open questions

- **Q:** What should the device be called in Settings? **Default:** "Mac app", beside "iPhone" and "Mac · Chrome".
- **Q:** When the app starts hidden at login after it was quit, or starts with Stay quiet off, should waits that began
  meanwhile notify, if they still stand and are under 12 h old? **Default:** yes. It's the same rule as the sleep case,
  and Chrome's push service keeps a notification for 12 h too. Opened by hand with Stay quiet on, the app is in front,
  so they're dropped.
- **Q:** Where does the app go? **Default:** `~/Applications`, which needs no administrator password.

## Alternatives considered

- **The main process holds its own stream to each backend.** That would deliver even with a broken page, but it would
  copy the backend list out of the page's `localStorage` and repeat the stream and reconnect code in a second place.
  The page already does all of it, and keeps running while the window is hidden.
- **A route aimed at one tab instead of a broadcast event.** That would need the hub to know each stream's device. Every
  page already sees every card, so the broadcast costs nothing in privacy, and the acknowledgement is what tells the
  backend the app got it.
- **Ask the hive for the address at every launch.** That would follow a renamed Mac, but the app couldn't open while
  this Mac's hive is down. Then it couldn't use the page's saved copy at all.
- **An ad-hoc signature.** It needs no certificate, but the probe showed it's a new identity on every build, so macOS
  would ask for permission again after each rebuild.
- **Skip Stay quiet when the only device in front is the app itself,** so opening it shows what you missed. Rejected:
  it's a second rule for Stay quiet, and Home lists what waits anyway.
- **No hold for a quit app, only for a send the app didn't confirm on an open stream.** Rejected for keeping the 12 h
  hold, which also covers a hidden login launch.
- **Run the probe's hand checks before sign-off.** Rejected: the probe's source is gone, and checking by hand after
  landing was chosen instead.
- **Split the card:** a minimal signed app first, then the device kind and the hold. Rejected for one card, checked by
  hand after landing.
- **Run the card's hive on its own Tailscale HTTPS port in Try it,** and build the app against that. Rejected for the
  checks after landing.
- **Change the guard so a hive behind the Try it proxy accepts what the proxy forwards.** Rejected: a security rule
  change for a hand check.
- **A Try it build that opens the card's app at `http://localhost:<card port>`,** so every check runs before landing.
  Rejected for the checks after landing.
- **`notify` answers "shown" as soon as `show()` is called,** and a later `failed` corrects it. Rejected: a refused
  permission would leave a wrong "last sent" in Settings.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead first settles `AppNote`, `HiveDesktopBridge` and the device union
  in `packages/shared`. Then it builds the backend: the device kind, `toApp`, the hold, `/shown`, `Presence.onReport`,
  plus the docs and the changelog. In parallel, one subagent builds `packages/desktop`: the main process, the preload,
  the tray assets and `install-app`, with the signing steps copied from the probe's results. Another builds the page
  side: `desktop.ts`, `DesktopStartup`, `idle.ts`, `usePush` and Settings' words.
- **Opus 5.5 lead, Sonnet 5.5 for both chunks.** The hold and the gate are where the `(new)` decisions get read. The
  app and the page build against a settled bridge and a settled event.

## Amendments

- 2026-12-20: The installer also writes the hive's root into the app, kept only when it matches the fingerprint, and the app checks the leaf against it. The hive's TLS sends only its leaf, so a fingerprint alone could never validate the chain.
- 2026-12-20: `api/events.ts` gets `reportPresence()`, and Turn on calls it between registering and the test. A backend sends to the app only over a stream that reported under its id, so without it the first test always answered "isn't connected".
