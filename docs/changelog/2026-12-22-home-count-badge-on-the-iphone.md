# Home's count as a badge on the iPhone app

The installed iPhone or iPad app's icon now shows Home's count, across every hive it lists and narrowed by its Projects
filter, as the Mac app's Dock badge does. The open app sets it from `useForYou()`; while it's closed, every Web Push note
carries its backend's count for the device and `sw.js` sums the latest from each hive. A Badge row in What to notify
about switches it per device.

## Detail
- **Stale counts while closed:** the worker can't ask the other hives, so a hive's entry in `hive-badge` is whatever its
  last push or the open page wrote. Answering an entry on another device lowers the badge only at the next push or when
  the app opens.
- **No silent pushes:** iOS ends a subscription that gets pushes it doesn't show, so nothing is sent just to correct the
  badge, and a badge failure never stops the notification.
- **The filter isn't in the shared set:** each hive gets the ids of its own hidden projects on the device's `pushDevices`
  entry (`PUT /api/push/devices/:id/hidden`), sent by the open app on a filter change, a registration and a reconnect. Put
  in `notifySettings` it would rewrite the whole set on every filter change and race Settings edits from other devices.
- **Keyed by the hive's own label:** backend and page both use the label the backend knows (`SettingsResponse.label`,
  `"own"` without one), never the page's `Backend.label`, which is null at a Tailscale IP.
- **`ForYouValue.backends`** was added so the page can tell a hive that answered from one still loading or settled as
  unreachable: a loading hive keeps its stored count, an unreachable one's entry is dropped.
- **A hive removed from the list** loses its entry in `hive-badge` once the open app has every listed hive's settings,
  since only then are all current labels known; until it opens, a closed app keeps summing the removed hive's last count,
  and the removed hive, which still holds the device, keeps pushing it.
- **Not verified on a real iPhone:** the Badging API was checked only against fakes in `sw.test.ts` and
  `appBadge.test.tsx`.
