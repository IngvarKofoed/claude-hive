# The hive as an iPhone app, with notifications

Away from the Mac you can open the hive on your iPhone over Tailscale, but nothing tells you a card needs you: the
notifier sends only to macOS. Safari also still warns about the hive's own certificate, even with its root installed
and fully trusted, so a service worker, and with it push, can't run.

This card does three things:

- **A trusted certificate.** The Mac's Tailscale name gets a publicly trusted certificate from Tailscale, so the iPhone
  opens the hive with no warning and nothing to install.
- **An app on the home screen.** The hive becomes installable as a web app (PWA), with the hive's tile as its icon,
  and opens full screen.
- **Notifications.** Once you turn them on in the app, the notifier sends the iPhone the same notifications as the Mac,
  in the same words. They go through Apple's push service as standard Web Push, with the text encrypted for the iPhone
  alone. The iPhone has its own switches.

The Mac's notifications work as they do today.

## Outcome

**What you get:**

- Once HTTPS Certificates are on for your tailnet, the iPhone opens the hive at its Tailscale name with no certificate
  warning and no profile to install. A card's Try it app opens the same way.
- On the iPhone, Add to Home Screen gives you a "Claude Hive" app. Its icon is the hive's honeycomb tile on orange, and
  it opens full screen with no Safari bars. Settings' Other devices says how to add it.
- Once you turn notifications on in the app, the iPhone gets the same kinds of notification as the Mac, in the same
  words. Tapping one opens the card or chat in the app.
- Settings has a **Your iPhone** panel. It has the iPhone's own switches (all, per kind, per project, and stay quiet
  while the app is in front), says what stops notifications reaching it, and can send it a test. The Mac's
  notifications and their panels work as they do today.

**How to verify:**

- With HTTPS Certificates off, Other devices says to turn them on in Tailscale's admin console, and the hive serves its
  own certificate as today. Turn them on, and within a minute Other devices says the address has Tailscale's
  certificate. On the iPhone, `https://<Tailscale name>:4317` then opens with no warning, and so does a running Try it
  app at its port + 1000.
- In Safari on the iPhone, use Share › Add to Home Screen. The icon is the orange honeycomb tile, sharp on the home
  screen and in Spotlight, and the app opens with no Safari bars.
- In Safari, the Your iPhone panel says notifications need the app on the home screen. In the app, **Turn on
  notifications** asks iOS for permission. Allow it, and the panel says the iPhone gets notifications. **Send a test
  notification** then arrives with the card example's words, and tapping it opens Settings in the app.
- Close the app and let a card ask a question. The iPhone and the Mac each get one notification, with the same title
  and text, and tapping the iPhone's opens that card in the app. Ask again with the app in front on the iPhone: the
  iPhone gets none, and the Mac still does. Turn Questions off under Your iPhone, and the next question notifies only
  the Mac.

## Key decisions

- **The Tailscale name is served with Tailscale's certificate** (diverges). Until now every device got the hive's own
  name-constrained root (`docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`), and iOS still warns with
  it fully trusted. Now the hive asks `tailscale cert` for a Let's Encrypt certificate for the Mac's Tailscale name, and
  serves it to any device that asks for that name. Tailscale IPs, and the name while there's no Tailscale certificate,
  still get the hive's own certificate as today. The cost, which you accepted: turning on HTTPS Certificates publishes
  the Mac's Tailscale name in public Certificate Transparency logs.
- **One certificate choice for every device listener** (extends). A new `tls/deviceTls.ts` combines the hive's own
  certificates and the Tailscale one behind the `ListenTls` that `net/listener.ts` and `preview/proxy.ts` already take,
  and picks by SNI. So the hive's port and the Try it proxy agree.
- **Standard Web Push, written on `node:crypto`** (new). The payload is encrypted as RFC 8291 says (`aes128gcm`, to the
  subscription's `p256dh` and `auth` keys) and signed with a VAPID JWT, as RFC 8292 says (ES256). It's about 150 lines
  in `notifications/webPush.ts`, tested against RFC 8291's Appendix A vector. This avoids the `web-push` package, as the
  TLS card avoided a certificate library.
- **The notifier gets a second channel** (extends). The wait list, the settle delay and the seen set stay as they are,
  so each wait still notifies once. When a wait is ready, `deliver` runs two gates on their own, the Mac's (unchanged)
  and the iPhone's. The iPhone's channel tries a failed send again after 5 s, 30 s and 2 min, because its sends cross
  the internet. The Mac's channel keeps its one attempt.
- **One iPhone, one subscription** (new). The hive keeps one push subscription, in the `phonePush` setting, and each new
  one replaces it. Only a device's page may register it, and only with an endpoint on Apple's push host,
  `https://web.push.apple.com/`.
- **The iPhone's switches sit beside the Mac's** (extends). A `phoneNotifications` setting holds the all switch, the
  kinds and Stay quiet. The per-project switch is a `notify_phone` column on `projects`, a twin of `notify`. The texts
  are shared (`notifications.texts`, through `fillNotification`). There's no sound setting: iOS plays its own sound.
- **Presence counts the iPhone's app, but only while its reports are fresh** (extends). A device tab now counts too, but
  only when its page runs as the installed app and has said it's in front within the last 60 s: a suspended iOS app can
  leave its event stream half open for minutes. The Mac's rule is unchanged, and a device still never silences the Mac.
- **A service worker only for push, and an icon rendered once** (new / extends). `public/sw.js` handles `push` and
  `notificationclick` and nothing else: no fetch handler and no cache. Only the installed app registers it. A new
  `public/app-icon.svg` is the favicon's tile with square corners, because iOS rounds the corners itself and turns
  transparent ones black. It's rendered with `rsvg-convert` and committed, as `hive-icon.png` is.

## Goals

- Know on the iPhone, away from the Mac, that a card or chat needs you, and get there in one tap.
- An app on the home screen that looks like the hive's own, and opens without certificate warnings.
- The iPhone's notifications switched on their own, so the Mac's stay as they are.

## Non-goals

- Android, iPad, a Mac Dock app, a native app or an App Store build.
- A new icon design. The favicon and the Mac's notification image stay as they are.
- A sound picker for the iPhone, a badge count on the icon, and taking back a notification once its wait ends. On iOS,
  every push must show a notification, so a silent "clear" push isn't possible.
- Using the app offline. It needs the tailnet to load, though notifications arrive without it.
- More than one phone. A second device that turns notifications on takes over from the first.
- Removing the hive's own root, or turning HTTPS Certificates on for you: only Tailscale's admin console can do that.

## Design

### The certificate for the Tailscale name

- **`tls/tailscaleCert.ts`, `TailscaleCert`.** It runs
  `tailscale cert --cert-file - --key-file - --min-validity 720h <name>`, through the same CLI paths as `readTailscale`,
  with `execFile` and a 2-minute limit (the first issue waits on Let's Encrypt). It reads the PEM blocks from stdout by
  their type. It keeps the pair in memory only, and never writes the key: tailscaled keeps its own copy. A pair counts
  only if its certificate names the Tailscale name and has more than a day left. `--min-validity` makes tailscaled renew
  it with 30 days to go.
- **When it runs:** at startup, whenever the address set's Tailscale name changes, and every 12 hours. It runs only
  while `tailscale status --json`'s `CertDomains` lists the name. `readTailscale` now returns `CertDomains` too.
- **What it reports:** `problem()` is one of:
  - "HTTPS Certificates are off for your tailnet. Turn them on in Tailscale's admin console, under DNS, so a phone
    trusts the hive without installing anything."
  - "tailscale cert failed: …"

  A failure keeps the last good pair.
- **`tls/deviceTls.ts`, `DeviceTls`**, is what the listener and the Try it proxy take. Both create their HTTPS servers
  with an `SNICallback`. A client whose SNI is the Tailscale name, while a good pair is held, gets that pair's
  `SecureContext`. Anything else gets the hive's own, as today: an IP address (which sends no SNI), or the name with no
  Tailscale pair. A swap of either pair builds new contexts, so open connections keep theirs.
- `deviceAddresses` already prefers the name, so the address Settings shows is the one with the trusted certificate.

### The app on the home screen

- **`public/manifest.webmanifest`**, linked from `index.html`: `name` and `short_name` "Claude Hive", `id`, `start_url`
  and `scope` `/`, `display: "standalone"`, and icons at 192 and 512 px. Its two colors are raw values, the same exception
  DESIGN-PRINCIPLES already makes for the icon files.
- **`index.html`** adds:
  - `apple-touch-icon` links at 180 px (@3x) and 120 px (@2x), which the home screen, Spotlight and the app switcher
    all use;
  - `apple-mobile-web-app-title` "Claude Hive";
  - a `theme-color` meta, which the theme module writes from the header's background token whenever the resolved theme
    changes.
- **The icon:** `public/app-icon.svg` draws the favicon's tile, cells and colors, with no `rx` and the mark at the
  favicon's proportions. `rsvg-convert -w N -h N` renders it to:
  - `public/apple-touch-icon.png` (180)
  - `public/apple-touch-icon-120.png`
  - `public/app-icon-192.png`
  - `public/app-icon-512.png`

  All of them are committed. Each SVG's comment names the other and the renders, as `favicon.svg` does today.

### Turning notifications on, on the iPhone

`components/phonePush.ts` holds the page's side. `usePhonePush()` reads one state:

| State | When |
| --- | --- |
| `mac` | the Mac's page (`useClient()`) |
| `in-safari` | a device, not running as the app (`display-mode: standalone` doesn't match) |
| `unsupported` | the app, but no `PushManager` or `serviceWorker` (iOS before 16.4) |
| `worker-failed` | `navigator.serviceWorker.register("/sw.js")` threw: its message is kept |
| `denied` | `Notification.permission` is `denied` |
| `ask` | permission not asked yet, or granted but the hive holds no subscription from this device (none, or another device's) |
| `on` | this device's subscription endpoint, hashed, equals the hive's `PhoneStatus.endpointHash` |

**Turn on notifications** is a button, because iOS asks only on a tap. It calls `Notification.requestPermission()`,
then `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` with the hive's public VAPID key, then
`PUT /api/phone/subscription`. That moves the notifications to this device, even when another device had them.

Each time the app starts with permission granted, it registers the worker again and gets its subscription:

1. **The key changed.** If the subscription's `options.applicationServerKey` isn't the hive's `publicKey` (a new or
   restored `hive.db`), the page calls `unsubscribe()`, subscribes again with the hive's key, and PUTs. A subscription
   made with another key can't take the hive's pushes, and `subscribe` throws until the old one is gone.
2. **Otherwise,** it PUTs only while the hive holds no subscription, or holds this one. That PUT is idempotent, and it
   brings back a subscription Apple ended (404/410) once the app is opened again. A device that isn't the hive's
   doesn't take over by itself: it stays `ask` until you press Turn on notifications.

**`public/sw.js`**, plain JavaScript served at `/sw.js` with scope `/`:

- `push` shows the payload `{ title, body, path, tag }` with `showNotification(title, { body, tag, data: { path } })`.
  It always shows one, because iOS ends a subscription that receives pushes it doesn't show.
- `notificationclick` opens `path` on the worker's own origin, and refuses any other origin. If a window of the app is
  open, it posts the path to that window, and the page navigates with its router. Otherwise it calls
  `clients.openWindow`.

### Sending to the iPhone

- **`notifications/webPush.ts`**, pure functions. It makes the VAPID key pair (P-256) and exports the public key raw, in
  base64url. `encrypt(payload, p256dh, auth)` produces the `aes128gcm` body, with a fresh ECDH key and salt on each
  call. `vapidAuth(endpoint, subject, keys, now)` gives the `Authorization: vapid t=…, k=…` header, with `aud` set to the
  endpoint's origin and `exp` 12 hours ahead (Apple refuses anything over a day). The subject is the origin the iPhone
  subscribed from, `https://<Tailscale name>:<port>`. Apple wants a real `https:` or `mailto:` subject, and already
  knows that origin from the subscription, so it names nobody.
- **`notifications/phone.ts`, `PhonePush`**, keeps the `phonePush` setting:
  `{ vapid, subscription: { endpoint, p256dh, auth, origin, at } | null, ended: { at, message } | null }`. The key pair
  is made the first time it's needed and kept. `send(note)` POSTs the encrypted body to the endpoint with
  `Content-Encoding: aes128gcm`, `TTL: 43200`, `Urgency: high` and a 10 s timeout, through an injected `fetch`. The
  answers:
  - **201** sets `lastSentAt`.
  - **404 or 410** mean the subscription is gone (the app was removed, or its notifications turned off). The
    subscription is cleared, and `ended` keeps when and why.
  - **403** means Apple refused the hive's key, as after the key changed under a subscription made with the old one. It
    is `lastFailure`, and isn't tried again. Its text ends "Open the hive from your iPhone's home screen to turn
    notifications on again."
  - **A network error, the 10 s timeout, 429 or a 5xx** may pass, so the notifier tries it again (below). The last try
    that fails is `lastFailure`, with Apple's status and `reason`.
  - **Any other answer** is `lastFailure` at once.

  `lastSentAt` and `lastFailure` live in memory, as the Mac's sender's do. Every change sends `settings.updated`.
- **The note:** the title as filled. The body is the filled subtitle and message on two lines, or just the message when
  the subtitle is empty: a web notification has no subtitle of its own. The `tag` is the Mac's `group`, and the path is
  the wait's `path`. Each text is already capped at 200 characters, well under Web Push's 4 KB.

### The notifier's second channel

`Notifier.deliver(wait)` becomes `toMac(wait)` (today's body, unchanged) and `toPhone(wait)`, both run on every ready
wait. `toPhone`'s gate reads, in order:

1. `phoneNotifications.enabled`
2. the wait's kind
3. the project's `notifyPhone`
4. `quietInFront && presence.appInFront()`
5. a subscription exists

Each "not sent" reason is logged, as the Mac's are.

**Trying again.** A send that fails in a way that may pass is tried again after 5 s, 30 s and 2 min, on a timer keyed
by the wait's key. Before each try, the wait must still be in `current()`, and `toPhone`'s gate must still pass. If
either fails, the try is dropped and logged. A wait that ends meanwhile, a switch turned off, or the app coming to the
front all stop it. The last try that fails sets `lastFailure`. The timers live in memory and end with `close()`: a
restart seeds what's waiting as seen, as today, so nothing is tried again after it.

The test, `POST /api/settings/phone/test`, sends the card example
with path `/settings`, whatever the switches say. Without a subscription it answers `{ ok: false }` with "No iPhone has
turned notifications on yet."

**Presence** (`notifications/presence.ts`). `open(tab, kind)` takes the client's kind. `report(tab, inFront, app)` adds
whether the page runs as the installed app, and when. The checks:

- `anyInFront()` keeps counting Mac tabs only.
- `appInFront()` counts device tabs with `app: true` whose in-front report is under 60 s old.

While it's in front, the page sends its report again every 30 s. The report it sends on going hidden uses
`fetch(…, { keepalive: true })`, so it still goes out as iOS suspends the app. `POST /api/presence` and `?tab=` accept
device tabs from now on, and only the Mac's report saves `pageOrigin`, as today.

### Settings

**Your iPhone**, a new panel, comes after What a notification says on the Mac. On a device it comes first, after Theme
and Animation, since that's what you're there for. From the top:

- **The state line and its buttons.** On a device, the local state comes first:
  - `in-safari`: "Notifications go to the hive's app, not to Safari. Add it to your home screen (Share › Add to Home
    Screen), then open it from there."
  - `unsupported`: "This iPhone can't take notifications from a web app. It needs iOS 16.4 or later."
  - `worker-failed`: "The iPhone couldn't start the hive's notification worker: …. Open the hive at the address under
    Other devices, which has Tailscale's certificate."
  - `denied`: "iOS doesn't allow the hive's notifications: Settings › Notifications › Claude Hive."
  - `ask`: **Turn on notifications**.

  After that, and on the Mac, the hive's status:
  - No subscription: "No iPhone gets notifications yet. Add the hive to your iPhone's home screen, open it from there,
    and turn notifications on here."
  - On: "Your iPhone gets notifications. Turned on …, the last one sent …." On a device in `ask` while the hive holds
    another device's subscription, it says instead: "Another device gets the hive's notifications. Turn them on here to
    move them to this iPhone."
  - Ended: "Your iPhone stopped taking notifications …: Apple says its subscription is gone. Open the hive from its home
    screen to turn them on again."
  - A last failure: "The last notification didn't reach your iPhone: …".

  **Send a test notification** and **Check again** sit under the line, as in the Mac's first panel.
- **Send notifications to your iPhone**, then **What to notify about** (the six `NOTIFY_KINDS`, with their
  descriptions), **Projects** (each project's `notifyPhone`), and **Stay quiet while the hive is in front on your
  iPhone** ("Only the hive's app on the iPhone counts."). The all switch greys out the others, as on the Mac.
- A note: "Your iPhone uses the texts under What a notification says, and plays its own sound."

**The ☰ warning mark** also shows while `phone.notifications.enabled` and the iPhone's last send failed (`cantReach` in
`notifyProblems.ts`). A hive that never had an iPhone isn't marked. Neither is a subscription Apple ended (a 404 or
410, which sets `ended`, not `lastFailure`): it follows your own step on the iPhone, removing the app or turning its
notifications off, and the Your iPhone panel's "stopped taking notifications" line says so.

**Other devices** changes in three places:

- **Under the address,** one line says which certificate it has:
  - "Tailscale's certificate, from Let's Encrypt, valid until …: the phone needs nothing installed."
  - Or `TailscaleCert`'s problem, with "Until then, the phone has to trust the hive's own certificate (below)."
- **Trust the certificate once** shows only while the name has no Tailscale certificate, or the set has no name.
- **Add the hive to your home screen** is a new step, with a note that it needs iOS 16.4 or later:
  1. In Safari, open the address, tap Share › Add to Home Screen, keep Open as Web App on, and tap Add.
  2. Open Claude Hive from the home screen.
  3. In its Settings, under Your iPhone, tap Turn on notifications and allow them.

### API and data

- `GET /api/settings` and `settings.updated` gain
  `phone: { notifications: PhoneNotificationSettings, status: PhoneStatus, publicKey }`. The Mac's fields are unchanged.
  `PATCH /api/settings` takes `{ phone }` beside `{ notifications }`, checked the way `applyPatch` checks the Mac's.
  `PhoneStatus` has these fields:
  - `since`: when the stored subscription was PUT (ISO), or null;
  - `endpointHash`: SHA-256 of its endpoint, base64url, or null. The page hashes its own endpoint with
    `crypto.subtle` to tell `on` from `ask`;
  - `lastSentAt`: ISO, or null;
  - `lastFailure`: `{ at, message }`, or null;
  - `ended`: `{ at, message }`, or null.
- `PUT /api/phone/subscription { endpoint, keys: { p256dh, auth } }`. A 403 from the Mac's page, and a 400 for an
  endpoint that isn't `https://web.push.apple.com/…` or keys that aren't base64url of the right length. It stores the
  request's Origin, which the guard has already checked, as the VAPID subject, and clears `ended`.
- `POST /api/settings/phone/test`. `PATCH /api/projects/:id` takes `notifyPhone`. `ProjectSummary.notifyPhone` is on
  unless you turn it off.
- `DevicesInfo` gains `tailscaleCertificate: { validUntil } | null` and `tailscaleCertificateProblem`, and
  `devices.updated` is sent whenever either changes.
- `Setting` rows `phoneNotifications` and `phonePush`, and the `projects.notify_phone` column (`INTEGER NOT NULL
  DEFAULT 1`, by the existing column migration).

### What's still unchecked, and where it shows

The build can't drive an iPhone, so Try it checks these first, on the iPhone:

- whether Apple accepts the VAPID subject;
- whether the worker registers, and push arrives, on a port other than 443.

Each one fails where you can see it. Apple's refusal shows as the last failure, with Apple's status and reason. A
worker that won't register shows its error in Your iPhone.

### Docs

- **CONCEPT.md:**
  - "What reaches you" names the iPhone beside macOS.
  - Settings and Other devices describe Your iPhone, the home-screen step and Tailscale's certificate.
  - From your phone says the phone trusts the hive's certificate only while HTTPS Certificates are off.
  - Out of scope keeps only "sessions on other machines".
- **ARCHITECTURE.md:** the Notifier and Network and devices rows, Certificates, the Data Model, the API list, Tech
  Stack (Web Push, `tailscale cert`), and `public/`'s new files.
- **A changelog entry,** which cites `2026-12-02-mobile-portrait-version` for the certificate choice it revisits.

## Open questions

- **Q:** Should the Mac's page in front also hold back the iPhone's notifications, so you aren't notified twice at your
  desk? **Default:** no. As the brief says, each device's Stay quiet counts only its own page, and you can switch the
  iPhone off while you're at the Mac.
- **Q:** Once Tailscale's certificate works, should Other devices still offer the hive's root for IP addresses?
  **Default:** no. Trust the certificate once is hidden while the name has Tailscale's certificate, and comes back while
  it doesn't, or while the set has no name, as Other devices says. A phone that opens the hive by IP while the name has
  Tailscale's certificate gets the hive's own certificate and a warning.

## Alternatives considered

- **Fixing the hive's own root so iOS trusts it.** Rejected by you: it keeps the Mac's name out of public logs, but why
  iOS refuses the root is unknown. A root without name constraints would let a stolen `ca.key` vouch for any site to
  the phone.
- **The `web-push` package.** Rejected: it brings `asn1.js`, `jws`, `http_ece` and a proxy agent for what `node:crypto`
  does in about 150 lines. RFC 8291's test vector covers the hand-written code.
- **A third-party push app (ntfy, Pushover, Telegram).** Rejected: it's another app and another account, and the text
  passes through a service that can read it. Apple's push service with Web Push encryption keeps the text end to end.
- **One push attempt per wait, as the Mac does, or one catch-up notification after a failure.** Rejected by you in
  favour of trying again after 5 s, 30 s and 2 min.
- **One set of switches with a This Mac / iPhone toggle.** Rejected: it hides which set you're editing.
- **The iPhone's per-project switches inside the `phoneNotifications` setting.** Rejected: the Mac's live on the project
  row, and a removed project takes its column with it.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 3 chunks.** The lead builds the push core: `notifications/webPush.ts` against RFC 8291's
  vector, `notifications/phone.ts`, the notifier's second channel, presence, the settings routes and the shared types.
  It then writes the docs.
- **In parallel from the start:**
  - One subagent makes the icon, its PNGs, `manifest.webmanifest` and `index.html`'s meta.
  - Another builds the certificate: `tls/tailscaleCert.ts`, `tls/deviceTls.ts`, the SNI choice in `net/listener.ts` and
    `preview/proxy.ts`, `readTailscale`'s `CertDomains`, `DevicesInfo`'s fields, and the wiring in `server.ts`.
- **Once those types are settled:** a third subagent builds `public/sw.js`, `components/phonePush.ts`, the Your iPhone
  panel and the Other devices changes.
- **Models:** Opus 5.5 for the lead and the certificate chunk, which carry the crypto, the gate and the `(diverges)`
  TLS choice. Sonnet 5.5 for the icon and the page.

## Amendments

- 2026-12-03: The ☰ warning mark doesn't show for a subscription Apple ended (404 or 410), only for a failed send. An ended subscription follows the person's own step on the iPhone, and the Your iPhone panel already says it.
