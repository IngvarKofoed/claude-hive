# Hive names, and the hives in your order

A hive can carry a name, kept on the hive itself, which every device that lists it shows wherever a machine is named;
addresses keep the Tailscale label. Settings' Backend group is now Hives, where you rename a hive and drag the hives
into any order, which Home, the Board and every page that groups by machine follow at once. The page says "hive"
where it said "backend"; code, API and ARCHITECTURE.md keep "backend".

## Detail

- Rejected keeping the name in each browser: you'd name every machine again on every device.
- Rejected reordering `BACKENDS` itself: the order would need a reload, and `ownBackend()`, push registration and the
  shared notification set's tie all rely on the page's own coming first. The order is `hive.backendOrder`, drawn
  through `useOrderedBackends()`. `notifySettings`' per-backend list now comes from the display-ordered merge hook, so
  push registration (`push.ts`) and the shared set's tie put it back with `inConnectionOrder`: a hive dragged above the
  page's own, such as one too old to know the Mac app, is never the one asked first.
- Rejected putting the name on `GET /api/health`: health is read only while a page has several hives, and the
  localhost page's Settings needs the name too.
- Names are unique per page, not per hive: Settings refuses a name another listed hive shows (an unnamed hive's label
  counts), but a rename from `localhost` or from a device with another list can still make two alike. Then each shows
  its label after the name, "Studio Mac (studio)", everywhere but Settings' rows, which show the full Tailscale name.
- The names store reads from `<BackendNamesStartup />` in `main.tsx`, not from the hooks: a component that names a hive
  starts no read and opens no stream, so tests that fake `api/events` with a few functions keep working.
- A Linux hive with neither a name nor a label still says "this machine" in Other devices; `DevicesPanel` passes the
  raw name or label to `machineWords`, not the shown name, which would say "this hive".
- A `PUT /api/backend` without `name` is a 400, so a stray request never clears the name.
- Verified by hand on one machine only: rename and clear from `localhost` and the Tailscale page, the live update
  between them, an offline second hive moved with the keys and a pointer drag, and the order surviving a reload. Two
  live hives renaming each other rest on the fixtures' tests.
