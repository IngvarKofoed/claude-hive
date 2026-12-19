# Notifications from every backend over Web Push

Today only the backend that serves the iPhone app reaches the iPhone, and the Mac hears only from a backend running on
the Mac, through `terminal-notifier`. A card on the always-on machine can need you and nothing tells you. This card
makes every backend send its own notifications over Web Push to every device that lists it: the iPhone's home-screen
app as today, and Chrome on the Mac at the hive's Tailscale address. All backends share one VAPID key pair, carried
between them by the page, since a device's browser holds one push subscription per origin. Notification settings become
one set, saved on every backend. Stay quiet is reported by the pages themselves: on the Mac, Chrome's idle detection
says whether you're using it. `terminal-notifier`, `afplay` and `ioreg` go, and with them the Sound panel.

## Outcome

**What you get:**

- Every backend in a device's list notifies that device of its own cards, chat questions and usage limit, whether or
  not the other backends are up. The iPhone app keeps notifications it already takes, with nothing to turn on again.
  Chrome on the Mac takes them too, at the hive's Tailscale address, in a tab or installed as an app.
- Settings' **Your devices** lists every device by name, with each backend's last send or what stops it, **Send a test
  notification** and **Remove**. **What to notify about** has a column per device.
- One set of notification settings: each device's switches, Stay quiet and the texts, saved on every backend at once.
  A backend that was down gets the newest set when it answers again.
- Stay quiet holds back a backend's notifications to every device while the hive is in front on any device that lists
  that backend. On the Mac that means Chrome's idle detection, once you allow it, says you're using the Mac and it
  isn't locked.

**How to verify:**

- Upgrade both machines, without opening Settings on the iPhone. A card on the Mac's backend that needs you
  notifies the iPhone, and a tap opens Home. Add the other machine in the app's Settings → Backend: its next waiting
  card notifies the iPhone too.
- On the Mac, open the hive in Chrome at its Tailscale address and press **Turn on notifications**, then **Allow** under
  Stay quiet. Your devices now lists "Mac · Chrome" beside "iPhone". Send a test notification shows one notification per
  backend. A card's notification, clicked, opens `/on/<machine>/cards/<id>`.
- Turn Stuck off in the Mac's column. A stuck card on either machine notifies only the iPhone, and the iPhone's own
  Settings shows the Mac's switch off. Stop the other machine, change a text, start it again: once the page shows it
  answering, its notifications use the new text.
- With Chrome in front on the Mac and you working, a card on either machine needs you: no device notifies. Lock the
  Mac, and the next one notifies both. Remove the iPhone in the Mac's Settings: no backend notifies it, and its own
  Settings offers Turn on notifications again.

## Key decisions

- **One key pair: the longest in use wins, and the page carries it** (new). Each backend's key carries `since`: when
  it got its first device, or null while it has none. A key with no devices loses to any key that has one, and among
  keys with devices the oldest `since` wins. `since` moves only once, from null to a time, so `PUT /api/push/key` taking
  only a winning key brings every backend to one key without a master, and never flips back. On every load with more
  than one backend, the page reads each backend's `{ publicKey, since }`, fetches the winning pair from the backend that
  holds it and PUTs it to the others. So a key that devices already depend on, the iPhone's above all, is never
  replaced by an unused one, and their notifications keep working.
- **The private key travels through the page** (new). `GET /api/push/key` gives the private JWK to any page that passes
  the guard. That opens nothing new: a page that passes the guard already has full access to the machine (ARCHITECTURE,
  Risks 7). And it's the only way to share a key when no backend may call another.
- **Devices, not the iPhone** (breaking). `phonePush`'s one subscription becomes a list of devices, each with an id
  that is the same on every backend, a name, its subscription and its push service, Apple's or Google's. `PhonePush`
  becomes `PushDevices`. `PUT /api/phone/subscription`, `POST /api/settings/phone/test`, `POST /api/settings/test` and
  `POST /api/settings/sound` go. `PUT /api/push/devices`, `DELETE /api/push/devices/:id` and `POST
  /api/push/devices/:id/test` replace them. Every caller is in this repo.
- **One shared set, the newest wins** (new). The texts, Stay quiet and each device's switches become one
  `notifySettings` row with a `savedAt`. Before each save, the page reads the set again from every reachable backend
  and applies the one change to the newest. Then it PUTs the whole set to every backend, and a backend keeps it only
  when it's newer than its own. When the page sees a backend holding an older set, it PUTs the newest one there. So a
  page's stale copy, such as the iPhone app's coming back from the background, never undoes another device's change.
  Only two saves in the same moment still let the last one win, which is enough for one person.
- **Remove leaves a tombstone in the shared set** (new). The removed device's id goes into the set's `removed` list.
  A backend that was down drops the device when the set reaches it, and the device's own page stops registering
  itself again.
- **Project switches per device, kept on the project** (breaking). The new `notify_off` column holds the ids of the
  devices switched off for that project. `projects.notify` and `notify_phone` are no longer read, but stay in the
  table so a revert finds them. `ProjectSummary.notifyOff` replaces `notify` and
  `notifyPhone`, and `PATCH /api/projects/:id` takes `{ notifyDevice: { device, on } }`.
- **The page decides whether it's in front** (diverges). The backend no longer reads the Mac. A page reports `inFront`
  only while it's visible and focused, and also either it's the installed app on a touch device, or Chrome's
  `IdleDetector` says you're active and the screen is unlocked. Every report counts only while it's fresh: 60 s for
  the reporting device's own notifications and 35 s for every other device's, which extends the 2026-12-08 rule from
  two devices to any number.
- **Web Push only, to Apple's and Google's push services** (breaking). `terminal-notifier`, `afplay` and `ioreg` leave
  the hive (`sender.ts`, `sounds.ts`, `activity.ts`), and with them `NotifyStatus`, the sound and `SettingsResponse
  .sounds`. A subscription's endpoint must be on `https://web.push.apple.com` or `https://fcm.googleapis.com`. The
  notifier has nothing macOS-only left. Until Chrome on the Mac turns notifications on, the Mac gets none: that's
  accepted, and you find it on your first visit to Settings.

## Goals

- Every backend reaches every device that lists it, with no master, no Apple developer account and no native app.
- Any number of devices, each with its own switches, the same on every backend.
- Stay quiet keeps a backend quiet while the hive is in front on any device that lists it.
- The iPhone's existing notifications survive the upgrade untouched.

## Non-goals

- The app opening while its backend is down, and a backend on Linux: each has its own card.
- Firefox's and Edge's push services, Safari on the Mac, a native app, APNs.
- A backend passing on another's notifications, or one sharing the usage-limit hold.
- A sound picker, and renaming a device.

## Design

### The shared key

The `pushKey` setting holds `{ publicKey, privateJwk, since }`. A backend with no key makes one the first time it needs
one, with `since` null. The first `PUT /api/push/devices` the key takes stamps `since` with that time, and it never
changes after. The upgrade moves `phonePush.vapid` into `pushKey`. Its `since` is the held subscription's `at` when
there is one, and null otherwise.

- **Which key wins:** a key with a `since` beats one without. Between two with a `since`, the older wins. A tie, or two
  keys with none, goes to the smaller `publicKey`.
- **`GET /api/push/key`** answers the whole pair. `SettingsResponse.key` carries only `{ publicKey, since }`, so the
  page fetches the private part only when a key has to move.
- **`PUT /api/push/key { publicKey, privateJwk, since }`** checks that the JWK's x and y make the public key, and
  always answers the `{ publicKey, since }` it holds afterwards. The same public key with a `since` the backend lacks
  only stamps it. Another key is adopted when it wins over the held one. Adopting ends every held device's
  subscription on this backend, because each was made with the old key. The ended line reads "The hive's key changed.
  <name> turns notifications on again by itself the next time it opens the hive." Adopting also sends
  `settings.updated`.
- **The page's key sync** runs in `PushStartup` once every reachable backend's settings have loaded, and again when a
  backend's stream opens. It picks the winning key among them. For each backend holding another key, or the same key
  without its `since`, it GETs the pair from the holder and PUTs it there. With one backend there's nothing to sync.

### Devices

Each backend keeps its devices in a `pushDevices` setting, an array of `{ id, name, opens, endpoint, p256dh, auth,
service, origin, since, ended }`. `origin` is the page's https origin, which stays the VAPID subject as today. `opens`
is `home` for the installed app on a touch device, which keeps the 2026-12-04 rule that a tap opens Home, and `card`
for any other device. The last send and the last failure stay in memory per device, as today.

- **`PUT /api/push/devices { id?, name, opens, key, endpoint, keys }`** registers the device and answers `{ id,
  settings }`.
  - Without an `id`, the backend answers the id of a held device with the same endpoint, or makes a new one.
  - A known endpoint held under another id is replaced: one row per endpoint.
  - The request is refused with 409 when `key` isn't the backend's public key, and the page then runs its key sync
    again. It's refused with 410 when the id is in the shared set's `removed`. It's refused with 400 for a page that
    isn't https, which includes the Mac's localhost page, for an endpoint on neither push service, and for keys of the
    wrong length, as today.
- **`DELETE /api/push/devices/:id`** drops the device, its in-memory status and its pending retries.
- **The upgrade** turns `phonePush.subscription` into a device named "iPhone", `opens: home`, with a new id. It only
  adds: `pushKey`, `pushDevices`, `notifySettings` and the `projects.notify_off` column. `phonePush`, `notifications`,
  `phoneNotifications`, `stayQuiet` and the `projects.notify` and `notify_phone` columns stay where they are, unread,
  so a revert finds every switch as it was.
- **Names** come from the page: "iPhone" or "iPad" for the installed app, and "<OS> · Chrome" otherwise, such as
  "Mac · Chrome". The page picks the name once, when it first gets its id. It checks the name against the devices of
  every reachable backend, merged, and adds a number when another device already has it ("iPhone 2"). It keeps the
  name with the id in `localStorage` `hive.pushDevice` and sends that same name to every backend, which stores it as
  given. A tab and the installed app on the same origin share one service worker, so they're one device.

### Sending

`Notifier.deliver(wait)` sends to every held device whose subscription hasn't ended, each on its own, not waited for,
with today's retries after 5 s, 30 s and 2 min, keyed by wait and device. Each device's gate keeps today's order:

1. its Send notifications switch;
2. the wait's kind for that device;
3. the project's switch for that device (`notify_off`);
4. Stay quiet;
5. a held subscription.

The shared set's switches for a device that has no entry read as all on. The log names the device.

- **The note** is today's `{ title, body, path, tag }`, filled from the shared texts. `path` is `/` for `opens: home`.
  Otherwise it's `namedPath(<the backend's own first label>, wait.path)` while the backend has a Tailscale name, and
  the unnamed path while it has none. The service worker opens the path on its own origin, so a Mac page at one
  machine's name opens another machine's card at `/on/<machine>/…`, as the page already routes.
- **Answers** are read the same way for both services, with the service named in the words ("Google's push service
  answered 403…"). 201 means sent. 404 or 410 ends the device on this backend. 403 is a key the service refuses, with
  the hint to open the hive on that device. 429, a 5xx, the network or the 10 s timeout are tried again.
- **The test**, `POST /api/push/devices/:id/test`, sends the card example with `path: /settings` and the tag
  `hive-test-<label>`, so each backend's test stays on screen beside the others'.
- **`sw.js`** adds `icon: /app-icon-192.png` to every notification, which Chrome shows and iOS ignores. Any page with a
  device id now listens for the worker's `hive-open` message, not only the installed app. Nothing else in the worker
  changes.
- **What stays:** one notification per wait, each backend for its own cards, seeded at startup as today. Each backend
  still offers its own usage-limit notice.

### The shared settings

`notifySettings` holds:

```ts
{ savedAt: string | null;                 // null: made by the upgrade, never saved from a page
  texts: NotifyTexts;
  quiet: { on: boolean; idleMinutes: number };
  devices: Record<string, { enabled: boolean; kinds: Record<NotifyKind, boolean> }>;
  removed: string[] }                     // device ids, the newest 50
```

- **`PUT /api/settings`** takes the whole set. It's checked as today's patches check each field, and kept when
  `savedAt` is newer than the held one's, `null` being the oldest. Either way it answers `SettingsResponse`. Keeping a
  set drops every held device listed in `removed` and its id from every project's `notify_off`. `PATCH /api/settings`
  goes.
- **The upgrade** builds the set from `notifications.texts`, `stayQuiet`, and `phoneNotifications` for the migrated
  iPhone. Each project with `notify_phone = 0` gets the iPhone's id in `notify_off`. The Mac's own switches, its sound
  and `projects.notify` aren't carried over, since Chrome on the Mac is a new device and starts with everything on.
- **On the page**, `notifySettings.tsx` shows the newest set among the backends that answered, a tie going to list
  order. A save first reads `GET /api/settings` again from every reachable backend and takes the newest set among the
  answers. It applies the one change, the switch or the texts you just changed, to that set. Then it PUTs the result,
  stamped `max(now, newest.savedAt + 1 ms)` so that it beats anything the page has seen, to every reachable backend. A
  Remove's change is its id added to `removed` and its entry dropped from `devices`. When a backend's slice loads
  holding a set that differs from the newest,
  the page PUTs the newest set there. The tie between two never-saved sets is the one case where the page restamps it
  first. A known gap follows from it: right after the upgrade, a page whose list puts a machine still holding the
  default set before the Mac restamps the defaults and PUTs them everywhere. The migrated iPhone's switches, the Stay
  quiet minutes and the texts then read as the defaults, and the iPhone gets every kind until its switches are set
  again. The iPhone app's own page and the Mac's page list the Mac first, so they never do this. The old rows stay, so
  a revert still finds the settings.
- **`SettingsResponse`** becomes `{ shared, devices: DeviceStatus[], key: { publicKey, since }, label }`. A
  `DeviceStatus` is a held device with its `since`, `ended`, `lastSentAt` and `lastFailure`. `label` is the backend's
  first label, or null. `settings.updated` carries the same shape.

### Stay quiet and presence

`POST /api/presence { tab, inFront, device? }` drops `app` and adds the page's device id when it has one. `Presence`
keeps each tab's last report and its time, and no longer reads the Mac. `whereInFront(deviceId)` answers the first tab
in front whose report is under 60 s old when it's that device's own tab, and under 35 s old otherwise. The log says
where: the device's name, or "a page with no notifications turned on".

On the page, `inFront()` in `api/events.ts` becomes visible, focused, and also either the installed app on a touch
device or the idle detector reading active and unlocked. Every page in front reports every 30 s, not only the iPhone
app's, and a change of the idle detector reports at once. `components/idle.ts` starts Chrome's `IdleDetector` on load
when the `idle-detection` permission is granted, with the shared `idleMinutes` × 60 000 as its threshold (its minimum is
60 s, which matches the field's minimum of 1), and restarts it when the minutes change. A browser without
`IdleDetector`, or one where it isn't allowed, never counts as in front, except the iPhone app. A Safari tab on the
iPhone still doesn't count, as today. Presence still goes to every backend in the page's list, so a device tells only
the backends it lists.

### On the page

- **`PushStartup`** replaces `PhonePushStartup` and runs on every page. It runs the key sync first. Then, when
  notification permission is granted and the worker holds a subscription:
  - If its device id is in the shared set's `removed`, it unsubscribes, forgets the id and stops.
  - If the subscription was made with another key, it subscribes again with the shared key.
  - Then it PUTs the subscription and the device's name to every reachable backend, the page's own first, which
    answers the id when the page has none. It PUTs again when a backend's stream opens.

  The iPhone's old subscription has no id yet, so it gets the migrated iPhone's id back from its own backend by its
  endpoint.
- **Settings → Backend's Remove** first sends `DELETE /api/push/devices/<this device>` to that backend, not waiting
  more than 3 s, then saves the list as today. When the backend doesn't answer in time, the removal waits in
  `localStorage` `hive.pushPendingRemovals` as `{ origin, device }`. `PushStartup` sends that DELETE again on every page
  load until the backend answers with a 2xx or 404, which drops the entry. The backend is no longer in the list, but its
  guard still lets in a page served by any hive on the tailnet. Adding that machine back to the list drops its pending
  removal.
- **Settings' Notifications group** is one part, no longer one per backend:
  - **This device** replaces Your Mac and Your iPhone. It shows Turn on notifications, or what stops this device: Safari
    instead of the app, unsupported, the worker that didn't start, or the browser or iOS refusing. On the Mac's
    localhost page it says notifications on this Mac come through Chrome at the Tailscale address, which it links from
    `GET /api/devices`. In Chrome it adds that Chrome must be running to show them, and that macOS may be blocking
    Chrome (System Settings › Notifications › Google Chrome).
  - **Your devices** lists every device the reachable backends hold, merged by id, oldest first, with this device
    marked. A device in `removed` isn't listed. Each device has one line per backend: the last send, nothing sent yet,
    the failure, ended, or "Not registered here". With one backend there's no machine name on the line. **Send a test
    notification** tests from every backend that holds the device, with one result line each. **Remove** asks first,
    then DELETEs the device everywhere and saves the set with its id in `removed`. Removing this very device also
    unsubscribes it.
  - **What to notify about** has a column per device: Send notifications, the six kinds, then every backend's projects
    under its machine's name when there are several. A project's switch saves on its own machine. With no device yet, it
    says to turn notifications on on a device first.
  - **Stay quiet** keeps its switch and minutes, and says how this device counts. In Chrome: **Allow** while it's not
    allowed, which calls `IdleDetector.requestPermission()`, with "Until you allow it, this computer counts as away". If
    Chrome blocks it, how to unblock it in the site settings. Once allowed, that Chrome tells the hive when you're away
    or locked. It greys while every device's Send notifications is off.
  - **What a notification says** stays as it is, without the Mac chip. The **Sound** panel goes.
- **☰'s warning mark** shows while any device whose Send notifications is on has a last failure, or an ended
  subscription, on any backend.

### What goes, and the docs

`notifications/sender.ts`, `sounds.ts`, `activity.ts` and their tests, `assets/hive-icon.png`, `savePageOrigin` and
the `pageOrigin` setting, the notifier's `tailscalePage` (replaced by its own `label`), `fromThisMachine`, whose one
reader was presence, `SoundPicker`, `YourIphonePanel` and the Mac problems in `notifyProblems.ts`. CONCEPT (Hands Off's
notification paragraph, Backend's Planned list, Settings in The Page), ARCHITECTURE (the Notifier row, Backends'
Planned list, Tech Stack's Notifications row, Project Structure), `docs/architecture/api.md`, `data-model.md` and
DESIGN-PRINCIPLES' icon-files line say how it works now. The changelog entry cites
`2026-12-03-iphone-app-notifications`, `2026-12-08-one-stay-quiet` and `2026-12-19-several-backends-in-one-page`.

## Open questions

- **Q:** Does Chrome on macOS always give an endpoint on `https://fcm.googleapis.com`? **Default:** yes. The build
  checks the real endpoint first, and if Chrome gives another Google origin, that origin is added to the allowed list.
- **Q:** Should a device be renamable in Your devices? **Default:** no. The name comes from the device, numbered when
  two would clash. Renaming can be its own card.
- **Q:** How long should a notification wait for a device that's off, or for Chrome while it's quit? **Default:** 12 h,
  today's TTL, for both services.
- **Q:** Should the texts get a `{machine}` placeholder, now that several machines notify? **Default:** no. The project
  name already says which repo it is, and `{project}` stays the title.

## Alternatives considered

- **A key per backend, and the device subscribing once per backend.** Impossible: a browser holds one push subscription
  per service worker, and so per origin.
- **"The key that has subscriptions now wins."** It isn't monotonic: devices come and go, so two pages with different
  backend lists could flip a backend between keys. Stamping `since` once, at a key's first device, keeps the intent and
  never flips.
- **The oldest key by when it was made, saying so when a sync ends devices.** Rejected in the review: an unused older
  backend added to a list would end the iPhone's notifications on every other backend until it opens the app.
- **A warning, and the requirements spelled out, while a backend has no device.** This would have meant ☰'s mark and a
  line in Settings, with This device naming a Tailscale name, a trusted certificate and Chrome running. Rejected in the
  review: the silence after the upgrade is accepted.
- **Keeping `terminal-notifier` as a fallback** on a Mac backend until Chrome on that Mac registers. Rejected in the
  review, as the brief has it gone.
- **Ending a device that hasn't registered again for some days,** so a backend nobody lists stops by itself. Rejected
  in the review: an iPhone app left unopened that long would stop everywhere.
- **Pages passing on the presence they know to every backend in their list.** Rejected in the review: more machinery,
  and it works only while such a page is open. A backend stays quiet only for devices that list it.
- **Sending only the change, refused by a backend holding a newer set,** or merging `removed` as a union on every PUT.
  Rejected in the review for reading the set again before each save.
- **A backend on the Mac reading `ioreg` and telling the others,** as the idea first had it. It needs one backend to
  call another, or the page to relay, and keeps a macOS-only part. Chrome's idle detection was chosen in Refine.
- **Keeping `terminal-notifier` on the Mac's own backend beside Chrome.** The Mac would get two notifications per wait.
- **Merging the shared set field by field.** It's more machinery than one person saving on two devices needs.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 3 chunks.** The lead settles the types in `packages/shared/src/notifications.ts` and the
  `usePush()` and merged-settings hook shapes. Then it builds the backend: `notifications/push.ts` (the key and
  devices, from `phone.ts`), the shared set and its upgrade in `notifications/settings.ts` and `db/`, `presence.ts`,
  the per-device notifier in `index.ts`, the routes in `routes/settings.ts`, and the removal of `sender.ts`, `sounds.ts`
  and `activity.ts`.
- **Then two chunks in parallel.** One builds the page's push and presence: `components/push.ts` (from
  `phonePush.ts`), `components/idle.ts`, `api/events.ts`, `api/client.ts`, `components/notifySettings.tsx`,
  `public/sw.js` and `BackendPanel`'s Remove. The other builds Settings' Notifications group: `pages/Settings.tsx`,
  `components/settings/` (This device, Your devices, `NotifyTable`, `StayQuietPanel`) and `notifyProblems.ts`. After
  the lead's integration pass, a third chunk writes the docs and the changelog.
- **Opus 5.5 lead, Sonnet 5.5 for all three chunks.** The key's convergence and the upgrade decide whether the iPhone
  silently stops, so they stay with the lead. The page chunks build against routes and hook shapes the lead has fixed.

## Amendments

- 2026-12-19: The shared settings now name the known gap of the never-saved tie, where a page listing a machine on the defaults before the Mac carries the defaults over the migrated iPhone's switches and texts. It happens only on that rare first load after the upgrade, and the old rows still let a revert find the settings.
