# Probe: Electron notifications on macOS 26

What a locally built Electron app gets on macOS 26 with no Apple developer account. The app is built twice: once
ad-hoc signed and once signed with a self-signed certificate. The questions are whether macOS asks for notification
permission, whether a notification shows under the app's own name and icon, whether the click reaches the app, and
whether the permission survives a rebuild. The probe also records Electron's answer to a Web Push subscribe, the Dock
badge, and what `powerMonitor` reports for idle time and screen lock. Spec:
`docs/specs/2026-12-20-probe-electron-notifications-on-macos-26.md`.

**First pass.** This file holds the rows the developer's runs fill in by themselves. Every hand row reads "Not tried
yet: waits for Try it" until you run the probe in Try it. Your answers go in at the second Build.

## What was run

| | |
| --- | --- |
| macOS | 26.7.3 (25G342) |
| Mac | Apple M5, arm64 |
| Node | v26.10.0 (runs `probe.sh`'s helpers and `@electron/packager`) |
| Electron | 45.8.2 (Chrome 156.0.8078.159), pinned exactly in `.probe/package.json`, with `@electron/packager` 20.3.1 |
| Notification API | The User Notifications framework (`UNUserNotificationCenter`). Electron 42.0.0 replaced the deprecated `NSUserNotification` with it in PR #47817, "feat: replace deprecated NSUserNotifications with User Notifications", merged 5 March 2026. Its release notes read "Replaced deprecated NSUserNotification with User Notifications". Electron 42's notes add that the framework's `requestAuthorizationWithOptions` needs a code-signed caller: an app that isn't signed gets a `failed` event on its `Notification`. |
| Where the apps ran | From the worktree: `.probe/out/` for your apps, and `.probe/out/auto/` for the developer's `.auto` apps. Nothing was copied to `~/Applications`, and a locally built app carries no quarantine. |

**The apps.** `@electron/packager` built each app with its name, bundle id, version `0.1.0`, a build number, and the
hive's tile as `icon.icns`, with `asar: false` and `prune: false`. It was given no `osxSign` and no `osxNotarize`.
`sips` and `iconutil` made the tile from `packages/frontend/public/app-icon-512.png`.

| Signing | Name | Your bundle id | The developer's bundle id |
| --- | --- | --- | --- |
| Ad-hoc | Hive Probe Ad-hoc | `local.claude-hive.probe.adhoc` | `local.claude-hive.probe.adhoc.auto` |
| Self-signed | Hive Probe Self-signed | `local.claude-hive.probe.selfsigned` | `local.claude-hive.probe.selfsigned.auto` |

The developer's runs never launched your bundle ids, so the first prompt under them is yours. `lsregister -dump`
lists only `local.claude-hive.probe.adhoc.auto` after the last run.

### Signing commands

Every command runs from `.probe/`, so the paths are relative to it. Signing goes inside out, with no hardened runtime,
no `--deep` when signing and no entitlements. The ad-hoc app's last build, build 6, from `out/adhoc.auto.commands.txt`:

```
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Helpers/app_shim_loader'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Helpers/chrome_crashpad_handler'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libffmpeg.dylib'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libvk_swiftshader.dylib'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Squirrel.framework/Versions/A/Resources/ShipIt'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Electron Framework.framework'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Mantle.framework'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/ReactiveObjC.framework'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Squirrel.framework'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Hive Probe Ad-hoc Helper (GPU).app'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Hive Probe Ad-hoc Helper (Plugin).app'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Hive Probe Ad-hoc Helper (Renderer).app'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app/Contents/Frameworks/Hive Probe Ad-hoc Helper.app'
/usr/bin/codesign --force --sign - --timestamp=none 'out/auto/Hive Probe Ad-hoc.app'
/usr/bin/codesign --verify --strict --deep --verbose=2 'out/auto/Hive Probe Ad-hoc.app'
```

The self-signed app's last build, build 2, from `out/selfsigned.auto.commands.txt`:

```
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Helpers/app_shim_loader'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Helpers/chrome_crashpad_handler'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libffmpeg.dylib'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libvk_swiftshader.dylib'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Squirrel.framework/Versions/A/Resources/ShipIt'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Electron Framework.framework'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Mantle.framework'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/ReactiveObjC.framework'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Squirrel.framework'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Hive Probe Self-signed Helper (GPU).app'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Hive Probe Self-signed Helper (Plugin).app'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Hive Probe Self-signed Helper (Renderer).app'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app/Contents/Frameworks/Hive Probe Self-signed Helper.app'
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none 'out/auto/Hive Probe Self-signed.app'
/usr/bin/codesign --verify --strict --deep --verbose=2 'out/auto/Hive Probe Self-signed.app'
```

### The certificate

`probe.sh` made it with LibreSSL 3.3.6 (`/usr/bin/openssl`), through a `-config` file, since LibreSSL has no
`-addext`, and imported it into the login keychain. From `out/cert.commands.txt`:

```
/usr/bin/security find-certificate -c 'Hive Probe Local Signing' ~/Library/Keychains/login.keychain-db
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 30 -config out/cert/openssl.cnf -keyout out/cert/key.pem -out out/cert/cert.pem
/usr/bin/openssl pkcs12 -export -inkey out/cert/key.pem -in out/cert/cert.pem -name 'Hive Probe Local Signing' -passout pass:hive-probe-throwaway -out out/cert/cert.p12
/usr/bin/security import out/cert/cert.p12 -k ~/Library/Keychains/login.keychain-db -T /usr/bin/codesign -P hive-probe-throwaway
/usr/bin/openssl x509 -in out/cert/cert.pem -noout -text
/usr/bin/codesign --force --sign 'Hive Probe Local Signing' --timestamp=none out/cert-test-true
```

`pass:hive-probe-throwaway` protects the `.p12` file only for the moment of its import. The script deletes the file
and the PEM key straight after the import. `remove` ran:

```
/usr/bin/security delete-identity -c 'Hive Probe Local Signing' ~/Library/Keychains/login.keychain-db
```

The certificate, from `out/cert.txt`:

- **Subject and issuer:** `CN=Hive Probe Local Signing`, self-signed.
- **Key:** RSA 2048, signed with sha256WithRSAEncryption, valid for 30 days.
- **X509v3 Basic Constraints:** critical, `CA:FALSE`.
- **X509v3 Key Usage:** critical, Digital Signature.
- **X509v3 Extended Key Usage:** critical, Code Signing.
- **X509v3 Subject Key Identifier:** set.

**What the keychain did:**

- `security import` asked nothing.
- `security find-identity -p codesigning` lists the identity as `CSSMERR_TP_NOT_TRUSTED`. `codesign` signs with it
  all the same, so `add-trusted-cert` was never needed in the developer's runs.
- **Codesign's first use of a newly imported key opens a keychain prompt,** even with `-T /usr/bin/codesign`. It's a
  SecurityAgent window. Nobody read its words: macOS's usual prompt here asks for the login keychain password, with
  Allow, Always Allow and Deny. In the first run, the test-sign gave no answer within the 20 s timeout. The next run, two
  minutes later, signed at once, while the Mac was in use: probably someone at the Mac answered the prompt, but nobody
  saw it. After `remove` and a new certificate, the test-sign waited the full 90 s that run allowed, with
  SecurityAgent's window on screen and nobody at the Mac.
- **Killing `codesign` doesn't close that prompt.** Its SecurityAgent window stayed up, and closed only when
  SecurityAgent itself was killed.
- `auto` now makes the certificate without a prompt but doesn't sign with it until `probe.sh cert` has signed once
  with you. That's why the self-signed table below waits for Try it.

### The Electron calls each check made

| Check | Calls |
| --- | --- |
| Build | `plutil -convert json -o - Contents/Info.plist`: `CFBundleName`, `CFBundleIdentifier`, `CFBundleShortVersionString`, `CFBundleVersion`, `CFBundleIconFile`, and the `.icns` in `Contents/Resources` |
| Signature | `codesign --verify --strict --verbose=2`, `codesign -dv --verbose=4` (kind, Authority, CDHash, TeamIdentifier), `codesign -d -r-` (designated requirement), and `spctl --assess --type execute -vv`, which is recorded only |
| Web Push | In the window's page, served by the app at `http://127.0.0.1:<free port>`: `navigator.serviceWorker.register('/sw.js')`, `navigator.serviceWorker.ready`, `registration.pushManager.permissionState({ userVisibleOnly: true })`, then `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` with the raw public key of a P-256 pair made by `crypto.subtle.generateKey` at each launch. On success it records `new URL(endpoint).origin`, then calls `unsubscribe()`. It never contacts the hive. `session.setPermissionRequestHandler` logs each request and grants it, as Electron's default does. |
| Idle time | `powerMonitor.getSystemIdleTime()` and `powerMonitor.getSystemIdleState(60)`, every second |
| Badge before | `app.dock.setBadge('3')` at launch, then `app.dock.getBadge()` |
| Permission, Shown | `new Notification({ title, body })` with no `icon`, held in a set so it isn't garbage-collected, then `show()`. Its `show`, `click`, `close`, `action`, `reply` and `failed` events, `Notification.isSupported()`, and the static members `Notification` exposes. Electron 45.8.2's `electron.d.ts` declares no notification permission member: its statics are `getHistory`, `handleActivation`, `isSupported`, `remove`, `removeAll` and `removeGroup`. |
| Click | On `click`: `win.show()`, `win.focus()`, `app.focus({ steal: true })`, then `win.isVisible()` and `win.isFocused()` 500 ms later |
| Badge after | `app.dock.setBadge('4')` once you answer Allow: Yes, then `getBadge()` |
| Rebuild | At launch, a build number above the last one recorded means a rebuild: the old and new build number, path, bundle id, CDHash, Authority and designated requirement. The next send's events go to this row. |
| Lock | `powerMonitor`'s `lock-screen` and `unlock-screen` events, and `getSystemIdleState(60)` every second while locked |

Electron's data goes to `.probe/data-<signing>[.auto]/`: `app.setPath('userData')` and `sessionData` point there
before the app is ready, `crashDumps` to its `Crashpad/` and `app.setAppLogsPath` to its `logs/`.

## The answers

Rows marked "auto" come from the developer's runs, in `.probe/results-<signing>.auto.json`, at the times given in
UTC on 20 December 2026. Your runs, in Try it, record the same auto rows again under your bundle ids.

### Ad-hoc: Hive Probe Ad-hoc

From `results-adhoc.auto.json`, build 6 of `local.claude-hive.probe.adhoc.auto`, saved 10:33:17Z.

| Check | Who | The probe recorded | Your answer |
| --- | --- | --- | --- |
| Build | auto | Passed, 10:33:17Z: “Hive Probe Ad-hoc”, local.claude-hive.probe.adhoc.auto, version 0.1.0 (6), icon electron.icns in Resources | – |
| Signature | auto | Passed, 10:33:17Z: codesign --verify --strict: valid; ad-hoc (Signature=adhoc); CDHash 73b209f1e6e4b9b5dacab5de3a01d42596bcbc95; TeamIdentifier not set; designated requirement cdhash H"73b209f1e6e4b9b5dacab5de3a01d42596bcbc95"; spctl (recorded only): exit 3, rejected | – |
| Web Push | auto | Failed, 10:33:17Z: PushManager in window: true; registration.pushManager: true; permissionState: granted; subscribe() threw AbortError: Registration failed - push service not available | – |
| Idle time | auto | Passed, 10:33:16Z: getSystemIdleTime() = 0 s, getSystemIdleState(60) = "active" at 11:33:16; read every second, shown live | – |
| Badge before | auto, you | Passed, 10:33:16Z: app.dock.setBadge("3"), then getBadge() = "3" | Not tried yet: waits for Try it |
| Permission | you | – | Not tried yet: waits for Try it |
| Shown | auto, you | Not tried yet: waits for Try it | Not tried yet: waits for Try it |
| Name and icon | you | – | Not tried yet: waits for Try it |
| Click | auto, you | Not tried yet: waits for Try it | Not tried yet: waits for Try it |
| Badge after | auto, you | Not tried yet: waits for Try it | Not tried yet: waits for Try it |
| Rebuild | auto, you | Passed, 10:33:17Z: Build 5 → 6, same path, same bundle id; CDHash 6f0012ec79e4f5cddf6fb8bd4c9d6bf70ac993a4 → 73b209f1e6e4b9b5dacab5de3a01d42596bcbc95 (changed); Authority none (ad-hoc) → none (ad-hoc) (same); designated requirement changed: cdhash H"6f0012ec79e4f5cddf6fb8bd4c9d6bf70ac993a4" → cdhash H"73b209f1e6e4b9b5dacab5de3a01d42596bcbc95" | Not tried yet: waits for Try it |
| Lock | you lock, auto records | Not tried yet: waits for Try it | Not tried yet: waits for Try it |
| Other prompts | you | – | Not tried yet: waits for Try it |

The `.auto` app was built six times at the same path, and every build had a new CDHash: `62405f70…`, `54b5da5f…`,
`3fd8a7ff…`, `4910751e…`, `6f0012ec…`, `73b209f1…`. The Idle time reading is the first one after launch, its "at" in local time (UTC+1): 0 s while
someone was using the Mac, and 207 s in an earlier run while nobody was.

### Self-signed: Hive Probe Self-signed

From `results-selfsigned.auto.json`, saved 10:33:18Z. The last run made no build: the certificate it found had never
been allowed to sign. So every row, and every hand part, reads the same, at 10:33:18Z: “Not tried yet: waits for Try
it: it needs .probe/probe.sh cert: codesign's first use of the key asks for your login keychain password”.

| Check | Who | The probe recorded | Your answer |
| --- | --- | --- | --- |
| Build | auto | Not tried yet: waits for Try it (the reason above) | – |
| Signature | auto | Not tried yet: waits for Try it (the reason above) | – |
| Web Push | auto | Not tried yet: waits for Try it (the reason above) | – |
| Idle time | auto | Not tried yet: waits for Try it (the reason above) | – |
| Badge before | auto, you | Not tried yet: waits for Try it (the reason above) | Not tried yet: waits for Try it (the reason above) |
| Permission | you | Not tried yet: waits for Try it (the reason above) | Not tried yet: waits for Try it (the reason above) |
| Shown | auto, you | Not tried yet: waits for Try it (the reason above) | Not tried yet: waits for Try it (the reason above) |
| Name and icon | you | Not tried yet: waits for Try it (the reason above) | Not tried yet: waits for Try it (the reason above) |
| Click | auto, you | Not tried yet: waits for Try it (the reason above) | Not tried yet: waits for Try it (the reason above) |
| Badge after | auto, you | Not tried yet: waits for Try it (the reason above) | Not tried yet: waits for Try it (the reason above) |
| Rebuild | auto, you | Not tried yet: waits for Try it (the reason above) | Not tried yet: waits for Try it (the reason above) |
| Lock | you lock, auto records | Not tried yet: waits for Try it (the reason above) | Not tried yet: waits for Try it (the reason above) |
| Other prompts | you | Not tried yet: waits for Try it (the reason above) | Not tried yet: waits for Try it (the reason above) |

**An earlier run, before `remove`.** That run's certificate signed without a prompt (see The certificate), and the
self-signed `.auto` app was built twice. Its rows (in `.probe/out/auto-run-3.log`, with the builds kept in the JSON's
`builds`) read:

- **Build:** passed, version 0.1.0 (2), `electron.icns` in Resources.
- **Signature:** passed, `Authority=Hive Probe Local Signing`, TeamIdentifier not set, `spctl` exit 3, "rejected ·
  origin=Hive Probe Local Signing".
- **Web Push:** the ad-hoc app's answer, word for word.
- **Idle time and Badge before:** passed.
- **Rebuild:** build 1 → 2 at the same path and bundle id, CDHash `109ba5b9…` → `dccd569a…` (changed), Authority Hive
  Probe Local Signing on both. The designated requirement was `identifier "local.claude-hive.probe.selfsigned.auto"
  and certificate leaf = H"3998853b577bc8ae1b4fb6024627492f5f8887d3"`, the same on both builds. Build 1's was read
  with `codesign -d -r-` by hand, since the probe recorded it only from build 2 on.

## What it means for phase 2

What the auto rows already show:

- **Web Push doesn't work inside an Electron window.** Electron 45.8.2 has `PushManager` and reports
  `permissionState: granted`, but `subscribe()` throws `AbortError: Registration failed - push service not
  available`. A Mac app built on Electron can't take the hive's notifications through the page's Web Push. They'd
  come from its main process, as native notifications.
- **An ad-hoc signature is a new identity on every build.** The CDHash changes with each build, and the designated
  requirement, `cdhash H"…"`, changes with it.
- **A certificate's identity stays the same across builds.** The designated requirement is the bundle id plus the
  certificate's leaf hash, so it changes only when the certificate does. `remove` and a new certificate would give
  a new one.
- **Signing with the certificate needs a person once.** The first `codesign` after the import opens a keychain
  prompt. Once it had been answered, every later signing went through without one, for as long as that certificate
  stayed.
- **`spctl` rejects both signings.** It doesn't stop a locally built app from opening, since such an app carries no
  quarantine.
- **`powerMonitor` reports idle time, and `setBadge` reads back.** Whether the badge is seen in the Dock, and what the
  lock events do, are your rows.

Whether the permission survives a rebuild, under either signing, is written after Try it.

## What's left on the Mac

`.probe/probe.sh remove` quits any running probe. It also deletes or unregisters these:

- the certificate and its key, from the login keychain, and its code-signing trust if `cert` added it;
- every probe app from Launch Services (`lsregister -u`), the ones in `.probe/out/`, `.probe/out/auto/`, and any other
  path `lsregister -dump` lists under a `local.claude-hive.probe.*` bundle id;
- `~/Library/Preferences/local.claude-hive.probe.*.plist`, the only thing the scan of `~/Library` found outside the
  worktree. Its domain is also dropped from `cfprefsd` with `defaults delete`;
- `~/Library/Saved Application State/local.claude-hive.probe.*`, `~/Library/Caches/local.claude-hive.probe.*`,
  `~/Library/HTTPStorages/local.claude-hive.probe.*`, `~/Library/WebKit/local.claude-hive.probe.*`, and
  `~/Library/Application Support`, `Logs` and `Caches` entries named "Hive Probe…". The developer's runs left none of
  these.

The developer ran `remove` once after the `.auto` runs:

- `security find-certificate` no longer found the certificate.
- None of the paths above was left.
- `lsregister -dump` listed no `local.claude-hive.probe` id.
- `.probe/results-*.json` were still there.

What stays:

- **`.probe/`, with its results files and Electron's data.** It goes with the worktree when the card lands.
- **npm's shared `~/.npm` cache,** with the `electron` and `@electron/packager` packages. Electron's own download
  went to `.probe/.cache`.
- **System Settings › Notifications** may keep the probe's entries after the apps are gone. You can turn them off
  there. Whether they stayed is written after Try it.
- **The certificate, until your `remove`.** The last developer run made it again, never used it, and left it in the
  login keychain for `probe.sh cert`.

## Not tried

- The hardened runtime (`--options runtime`) and entitlements.
- A certificate made in Keychain Access instead of with `openssl`.
- Everything the spec leaves out: a login item, a click on a notification from before the app quit, Xcode's personal
  team, the paid developer program, notarization, another Mac, Windows and Linux.
