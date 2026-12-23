# Home's count as a badge on the iPhone app

The Claude Hive app on the iPhone's home screen gets a badge with Home's count, as the Mac app's Dock icon already has.
While the app is open, the page sets the badge itself from the same list the header counts. While it's closed, every
push a backend sends carries that backend's count for this device, and the service worker adds up the latest count it
has from each backend. A new Badge row in Settings' What to notify about switches it per device; it only applies to the
installed app on a touch device.

## Outcome

**What you get:**

- The iPhone app's home-screen icon shows Home's count: the header's number, across every hive in the app's list,
  narrowed by the Projects filter. Nothing waiting, no badge.
- While the app is open, the badge follows the count as entries come and go. While it's closed, each notification
  brings its hive's count, and the badge shows the sum of the latest count from each hive until you open the app again.
- A **Badge** row in Settings → What to notify about, on to start, with a switch per device. Only the iPhone (or iPad)
  app's cell can be switched; the Mac app's and Chrome's are greyed. Off clears the badge and stops setting it.
- Safari, Chrome on the Mac and the Mac app's Dock badge behave as today.

**How to verify:**

- With the app installed and notifications on, open it with two entries on Home, then leave it: the icon shows 2.
- Close the app, make a card need you on one hive: a notification arrives and the icon shows 3.
- Answer entries elsewhere so Home has none, then open the app: the badge goes.
- Hide a project with waiting entries in the app's Projects filter, close the app, and trigger a new entry in a shown
  project: the badge counts only shown projects.
- Switch the iPhone's Badge off in Settings (from any device): the badge clears the next time the app opens or a
  notification arrives, and stays clear. The Mac app's and Chrome's Badge cells are greyed with a reason.

## Key decisions

- **The open app sets the badge from `useForYou()`** (reuses). The same `items` the header counts, already narrowed by
  the Projects filter, the way `DesktopStartup` (`components/desktop.ts`) drives the Dock badge. The page calls
  `navigator.setAppBadge(n)` / `clearAppBadge()` only in the installed touch app (`isTouchApp()`), with the device's
  push state `on`, since iOS badges only with notification permission.
- **The count rides on every push** (extends). `PushNote` (`backend/src/notifications/push.ts`) gains
  `badge: { backend, count } | null`, filled per device at send time, retries included. A note without the field
  (an older backend) leaves the badge alone. No extra or silent pushes are sent: iOS shows every push.
- **The service worker adds up per backend** (new). `sw.js` keeps `{ <backend label>: count }` in a cache of its own,
  `hive-badge`, so it survives the worker being killed; a push sets its backend's entry and sets the badge to the sum.
  The open page writes the same map whenever it sets the badge, so the first push after closing adds to the right
  numbers. Both sides key a hive by the label the backend itself knows: the backend by its own `label()`, the page by
  the `label` that hive's `GET /api/settings` answers (`SettingsResponse.label`), never by its own `Backend.label`,
  which is null at a Tailscale IP. `"own"` stands only for a backend that has no label itself. A worker can't ask the other backends, so their counts are whatever was last stored: it can go stale until
  the app opens, as the brief accepts.
- **Each backend learns the device's Projects filter** (new). The filter lives in the browser (`hive.projectFilter`,
  the ids you've hidden), but a closed app's count is made on the backend. The installed app sends each backend the
  ids of *that backend's* projects the filter effectively hides (what `isShown` uses, not the raw stored list),
  `PUT /api/push/devices/:id/hidden { hidden }`, once it has a device id, on every filter change, when the device
  registers on a backend and when a backend becomes reachable again; the backend keeps them on the device's
  `pushDevices` entry. A project added later isn't in
  the list, so it counts, as it shows on Home.
- **Badge is a device switch in the shared set** (extends). `DeviceSwitches` gains `badge: boolean`; `deviceSwitches()`
  reads a missing one as on, like the kinds, and it syncs to every backend with the rest of `notifySettings`. A backend
  sends `badge: null` to a device whose switch is off, so the worker clears the badge and its map.
- **The backend's count is `forYou()` narrowed by the device's hidden projects** (reuses). It counts every For you
  item, paused cards included, as the header does; chat questions and the usage-limit notice aren't on Home and don't
  count. The kind switches and a project's `notify_off` change which pushes go out, never the number in them.

## Goals

- See at a glance on the iPhone's home screen whether anything waits, and how much.
- Keep the badge the same number as Home's count whenever the app has been opened since the last change.

## Non-goals

- Badges in Safari tabs or Chrome on the Mac; a switch for the Mac app's Dock badge.
- Lowering the badge while the app is closed, other than with the next push.
- A count different from Home's, or any change to which events send notifications.

## Design

### On the page

A new `AppBadgeStartup` (`components/appBadge.ts`), mounted beside `DesktopStartup` in `main.tsx`, renders nothing and
does nothing outside the installed touch app. In it, with `usePush().state === "on"` and `navigator.setAppBadge`
present:

- From `useForYou().entries` it builds the per-backend map, keyed by the label each hive's `GET /api/settings`
  answers (`"own"` when that is null), and the total. When the device's Badge switch is on (read with
  `deviceSwitches(shared, deviceId).badge` from `useSharedNotifySettings`), it sets the badge to the total (clears it
  at 0) and writes the map to the `hive-badge` cache under `/badge`. When off, it clears the badge and deletes the map.
- It leaves the badge and a hive's map entry untouched until that hive has answered or settled as unreachable, so an
  app opened and closed again before the hives answer keeps the counts it had. A hive that answered writes its count;
  one settled as unreachable writes nothing (see Open questions), but only when its settings loaded earlier in this
  open, since its key is that hive's own label: a hive that was already down when the app opened keeps its stored
  count in the sum until its next push or until it answers. The badge is set from the merged map, so hives still
  loading keep their stored counts in the sum.
- It reports the filter: for each backend, the ids of that backend's projects the filter effectively hides (those
  `isShown` says no to, via `useProjectFilter()`; empty when the filter shows everything), sent with
  `PUT /api/push/devices/:id/hidden` once the device has an id there, whenever the filter changes, when the device
  registers on a backend, and when a backend becomes reachable again. A failed send waits for the next of these.

### On the backend

- `pushDevices` entries gain `hidden: string[]`, empty for older rows. The route takes `{ hidden }` (an array of up to
  500 strings) for a `kind: "push"` device the backend holds, 404 otherwise, 400 for another shape. It changes no
  `settings.updated`: nothing on the page shows it.
- Every Web Push note gets `badge` in one shared place, where the note for a `kind: "push"` device is built, so
  `toDevice`, its retries and `testDevice` (which builds its own `pushNote` and calls `push.send` directly) all carry
  it: `null` when `deviceSwitches(...).badge` is false, else `{ backend: label() ?? "own", count }` with `count` the
  number of `hive.forYou().items` whose project isn't in the device's `hidden`. It's counted at the moment of each try,
  so a retry carries the count as it is then.
- The Mac app's `AppNote` is untouched.

### In the service worker

The `push` handler, before `showNotification`, in the same `waitUntil`: when `note.badge` is an object with a string
`backend` and a whole `count ≥ 0`, it reads the map from `hive-badge`, sets the entry, writes it back and calls
`self.navigator.setAppBadge(sum)` (`clearAppBadge()` at 0). When `note.badge === null` it deletes the map and clears.
When absent, nothing. Any failure here is swallowed: the notification always shows, since iOS ends a subscription that
gets pushes it doesn't show. `forget()` deletes `hive-badge` too.

### Settings

`NotifyTable` gets a **Badge** row after the six kinds, before the projects. A device's cell is a switch only when it's
a `push` device that `opens: "home"` (the installed app on a touch device); every other cell is greyed with the title
"Only the iPhone or iPad app shows a badge." Like every row, it greys when the device's Send notifications is off.

### Docs

CONCEPT's notifications paragraph and Settings' What to notify about name the Badge row and the iPhone's badge;
`docs/architecture/notifier.md`, `api.md` (the new route) and `data-model.md` (`hidden` on `pushDevices`, `badge` in
`DeviceSwitches`) follow, with a changelog entry `home-count-badge-on-the-iphone`.

## Open questions

- **Q:** Does Send notifications off also stop the badge? **Default:** yes. The column greys as a whole, no pushes go
  out, and the backend sends nothing; the open app clears the badge, as it does for Badge off.
- **Q:** A hive the page has settled as unreachable while open: what does its entry in the map hold? **Default:** what
  Home shows for it, which is nothing; its next push puts its count back. A hive still loading, or one down since the
  app opened, whose label the page never learned, keeps its stored entry.

## Alternatives considered

- **Silent pushes to lower the badge while closed.** iOS shows every push and ends subscriptions that don't, so
  ruled out in Refine.
- **Keeping the filter in the shared settings set.** It would sync for free, but every filter change would rewrite the
  whole set, newest wins, and race a Settings edit on another device. A per-backend device field doesn't.
- **The unfiltered count while closed.** Simpler, but the badge would jump when the app opens; the brief asks for
  Home's count.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead settles the shared contract first (`badge` in `DeviceSwitches`,
  `PushNote.badge`, the `hidden` route body), then builds the backend side (`notifications/push.ts`, `index.ts`, the
  route, the `pushDevices` field) and `sw.js`. In parallel, one subagent builds the page side against those types:
  `components/appBadge.ts`, its mount, the filter report and the Badge row in `components/settings/NotifyTable.tsx`.
  The lead writes the docs and changelog at the end.
- **Opus 5.5 lead, Sonnet 5.5 for the page side.** The `(new)` per-backend sum and filter report carry the design risk;
  the page side transcribes settled types and an existing pattern.

## Amendments

- 2026-12-22: A hive already down when the app opens keeps its stored count in the badge until its next push or until it answers. The page keys a hive only by the label that hive's own settings give, so it can't name the entry of a hive it never reached.
- 2026-12-23: Home's count, and with it this badge, now counts each project chat whose question waits, as an entry of its own (`docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md`).
