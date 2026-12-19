# Every backend notifies every device over Web Push

Each backend now sends its own notifications as Web Push to every device that lists it: the iPhone's home-screen app,
and Chrome on the Mac at the hive's Tailscale address. One shared VAPID key, one shared set of settings and a list of
devices replace the Mac's `terminal-notifier` and the iPhone's single subscription. Stay quiet is reported by the
pages themselves, with Chrome's idle detection on the Mac. `terminal-notifier`, `afplay`, `ioreg` and the Sound panel
are gone.

## Detail
- Builds on `2026-12-03-iphone-app-notifications` (the subscription, now a list of devices), `2026-12-08-one-stay-quiet`
  (its 60 s and 35 s freshness rule, now for any number of devices) and `2026-12-19-several-backends-in-one-page` (the
  page's backend list, and `fromThisMachine`, which is gone since presence was its one reader).
- Rejected: a key per backend (a browser holds one push subscription per origin); "the key that has subscriptions now
  wins" (not monotonic, so it could flip); the oldest key by creation time (an unused older backend would end the
  iPhone's notifications elsewhere); keeping `terminal-notifier` as a fallback or beside Chrome (two notifications per
  wait); a backend reading `ioreg` and telling the others (needs backend-to-backend calls); ending devices that
  haven't registered for some days; pages relaying presence they know to every backend; merging the shared set field by
  field; a warning while a backend has no device (the silence after the upgrade is accepted).
- The build's choices where the spec left room: `PUT /api/push/devices` without an id for a known endpoint keeps the
  held name; `DELETE /api/push/devices/:id` answers 404 for an id the backend doesn't hold (so does the test route);
  the project switch's PATCH answers 400 "notifyDevice must be { device, on }: a device's id and true or false.".
- The page registers a device with its own backend first; until one backend has given it an id, no other backend is
  asked (each would make an id of its own). A 409 from one backend doesn't stop the PUTs to the others; the page syncs
  the keys and runs again.
- The Mac's own localhost page in Chrome counts for Stay quiet like any Chrome page: it offers Allow, runs the idle
  detector, and reports itself in front with no device id, which holds back every device for 35 s. Before this card it
  counted through `ioreg`; leaving it out would have let working in the hive at localhost notify every device.
- A subscription whose key the browser doesn't expose (`options.applicationServerKey` null) is kept and PUT as it is,
  as the old iPhone code did: making it again on every load would churn the endpoint, and a backend that's down
  meanwhile would end the device when it next sends.
- Known gap: two never-saved sets (`savedAt` null) that differ go to list order, as the spec says. A page served by a
  machine still on the defaults, listing the upgraded Mac second, restamps the defaults everywhere, and the migrated
  iPhone's switches and texts read as all on again. The iPhone app's own page lists the Mac first, so it doesn't.
- Constraints that still bind: `GET /api/push/key` hands the private key to any page that passes the guard, which
  opens nothing new. Two saves in the same moment still let the last one win. The upgrade only adds rows and the
  `notify_off` column; `phonePush`, `notifications`, `phoneNotifications`, `stayQuiet`, `pageOrigin`, `projects.notify`
  and `notify_phone` stay unread, so a revert finds them. The Mac's own switches and sound aren't carried over: Chrome
  on the Mac is a new device and starts with everything on, and the Mac gets nothing until Chrome turns notifications on.
- Not verified: real pushes to Apple's or Google's push service (the sends are tested against stubs), Chrome's
  `IdleDetector` on a real Mac, and whether Chrome on macOS always gives an `fcm.googleapis.com` endpoint (another
  Google origin would have to be added to the allowed list). Renaming a device and a `{machine}` placeholder in the texts are left for their own cards.
