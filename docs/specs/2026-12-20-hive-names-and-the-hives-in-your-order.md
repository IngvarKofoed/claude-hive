# Hive names, and the hives in your order

Each hive gets an optional display name, such as "Studio Mac", kept on the hive itself, so every device that lists
it shows the name in place of its Tailscale label. Addresses keep the label. Settings' Backend group becomes **Hives**:
you rename a hive there and drag the hives into any order, the page's own included. Every page that groups by machine
follows that order at once, and this browser keeps it. The page's text says "hive" where it says "backend" today; the
code, the API and ARCHITECTURE.md keep "backend".

## Outcome

**What you get:**

- **Rename** on every hive in Settings → Hives, from any device, the Mac's `localhost` page included. The name shows
  on every device that lists that hive, everywhere a machine is named today; a hive with no name still shows its
  Tailscale label.
- Hives you can drag, or move with Space and the arrow keys, into any order in Settings. Home, the Board and every
  other page that groups by machine follow it at once, with no reload, and this browser keeps it.
- Page text that says "hive" where it said "backend": the Hives group, "This page's own hive", "No hive answered".

**How to verify:**

- On a page at the Mac's Tailscale name with a second hive in its list (a live one, or one added while it's offline),
  rename the page's own hive "MacBook". Home's In progress heading, the Board's heading, the Projects selector and a
  card's band read "MacBook", and the card's address still reads `/on/<label>/cards/…`.
- Open the Mac's `localhost` page, or the hive in another browser: Settings shows "MacBook" without setting it there.
  Rename it from `localhost`, and the Tailscale page's headings change without a reload.
- Clear the name and save: every heading reads the Tailscale label again.
- Drag the second hive above the page's own. Home's column and the Board list it first at once; after a reload it's
  still first; another browser keeps its own order.
- Settings says "Hives", and none of the page's own labels, headings, buttons or error lines says "backend" (role
  instructions, specs and chats are content and may).

## Key decisions

- **The name lives in the hive's `Setting` table** (extends). A new key, `backendName`, read with `GET /api/backend`,
  set with `PUT /api/backend`, and announced to every open page as `backend.updated`. It's on the hive, as the brief
  asks, so a name set from any device shows on all of them.
- **A names store on the page, built like reach** (extends). `components/backendNames.ts`, a module store like
  `backendReach.ts`: for each backend in the list, it reads `GET /api/backend` at first use and on every stream open, and
  takes in `backend.updated`. It keeps what each hive last said in `localStorage`, so a hive that can't be reached, and
  the page's first paint, show the name and not the label.
- **One shown name, falling back to the label** (reuses). `useBackend().machine` and a `useBackendNames()` lookup
  replace every `backend.label ?? "this backend"`. Addresses, `backendByLabel` and `namedPath` keep the label.
  `machineWords` still names a Linux hive by its label, but every call now passes the name first.
- **The display order is kept apart from the connection list** (new). `BACKENDS` stays as it is, the page's own
  first: `ownBackend()`, push registration and the shared notification set's tie all depend on that. A new
  `localStorage` key, `hive.backendOrder`, orders only what's drawn.
- **`useEveryBackend` returns its slices in the display order** (breaking, inside the page). Every merged page follows
  the order with no code of its own. The four reads that take `slices[0]` as the page's own (`forYou.tsx`,
  `cardsInProgress.ts`, `Board.tsx`, `Stats.tsx`) switch to `sliceOf(slices, ownBackend())`.
- **Reorder with Home's grip and keys, in a small hook of its own** (extends). The same six-dot grip, pointer drag,
  Space, arrows and Esc as moving a project on Home, but not `useProjectReorder`, which is built around the column's
  folding, edge scrolling and saves to the hive. No new package.
- **Names are kept unique on the page, not on the hive** (new). Settings refuses a name that another hive in this
  page's list already shows. A hive can't know about the others, so two can still end up alike, after a rename from the
  `localhost` page or from a device with another list. Then the page shows each one's Tailscale label after its name,
  "Studio Mac (studio)", wherever a machine is named.
- **"Hive" in the page's text, "backend" in code** (diverges). The page has said "backend" since the several-backends
  card. Only the words people read change, and Settings' anchor becomes `#hives`; identifiers, routes, events and
  ARCHITECTURE.md keep "backend".

## Goals

- A name you'd recognise for each machine, set once, the same on every device.
- Machines shown in the order you choose on every page that groups by them.
- Plain wording: "hive" for what the page used to call a backend.

## Non-goals

- Renaming "backend" in code, the API or ARCHITECTURE.md.
- Changing addresses or Tailscale names: `/on/<label>/…` stays.
- Naming the hive in notifications.
- Sharing the order between devices, or reordering anywhere but Settings (no drag on Home's machine headings).
- Sorting Home's waiting entries by hive: they stay oldest first.

## Design

### The name, on the hive

- **Storage:** `Setting` key `backendName`, a string; absent or null means no name.
- **`GET /api/backend`** answers `BackendInfo { name: string | null, label: string | null }`, with `label` being the hive's
  own Tailscale first label (`ownLabel`), or null without Tailscale. On the localhost page, `label` is how the page
  learns its own hive's label.
- **`PUT /api/backend { name }`** sets it. The name is trimmed, runs of whitespace become one space, and it may be at
  most 40 characters with no control characters; an empty string or null clears it. A bad value is a 400 with words
  ("A hive's name is at most 40 characters."). It answers `BackendInfo` and emits
  `backend.updated { backend: BackendInfo }`, which goes in the notifier's `QUIET_EVENTS`.
- **The hive's own sentences:** every `machineWords(os, label)` call on the backend passes `name ?? label`, through one
  getter, so on Linux "port 5301 is taken on Build box." and the refused `tailscale cert` line use the name. A sentence
  already made, such as a held certificate problem, takes the new name the next time it's made.

### The name, on the page

`components/backendNames.ts` holds, for each backend in `BACKENDS`, what it last said (`BackendInfo`):

- **It reads** `GET /api/backend` at first use and on every stream open (`onStreamOpen(…, backend)`), and applies
  `backend.updated` from that backend's stream. A read that fails changes nothing.
- **It keeps** each hive's last `BackendInfo` in `localStorage` `hive.backendNames`, keyed by the backend's origin, and
  starts from that copy. So a hive that can't be reached shows the last name this browser saw, and a page that opens
  doesn't flash the label first.
- **The shown name** is `shownName(backend, info)`: the hive's name, else `backend.label`, else `info.label` (the
  localhost page's own hive), else "this hive".
- **Two hives with the same name:** when two or more hives in the page's list would show the same name, compared
  without case, each of them shows its label after it, "Studio Mac (studio)", everywhere the shown name is used.
  Settings' rows already show the full Tailscale name, so they show the name alone.
- **`useBackendName(backend)`** gives one hive's shown name, and **`useBackendNames()`** gives a `nameOf(backend)` for
  lists. `useBackend().machine` becomes the scope's shown name, so `cantReach` ("Can't reach Studio Mac.") and every
  lane action's greyed reason follow.

It shows everywhere a machine is named today, which is every place that reads `backend.label` for words:

- **Home:** the In progress column's machine headings and an entry's machine after its project.
- **Pages:** the Board's headings, the Projects selector's groups, Projects' `MachineSection` and "No projects on … yet.",
  Bin's rows, line and error, Stats' rows by project and its Left out line, and Usage's sections.
- **Settings:** its per-machine parts (`PerBackend`), Your devices' prefixes and "Can't reach …".
- **Elsewhere:** the card's band, New idea's machine groups and "Reading …", Add project's On, the usage meter and its
  red line, `BackendLine` ("Can't reach …", "… runs v…"), and the address lookup's "not found on" line.
- **`DevicesPanel`'s `machineWords`** gets the hive's name, else its label, else null, not the shown name: a Linux
  hive is named by its name, and one with neither still reads "this machine", never "this hive".

The address lookup's "studio isn't one of this page's hives." keeps the label from the address, since it names no hive
the page has.

### The order

- **Storage:** `localStorage` `hive.backendOrder`, a list of full Tailscale names, the page's own host included,
  written only when you move a hive. A page that can't list others (localhost, an IP) has one hive and no order.
- **`orderBackends(list, stored)`**, pure, in `api/backend.ts`: the hives named in `stored`, in that order, then every
  other one in list order. Unknown names are skipped. With nothing stored, the order is today's: the page's own first.
- **`useOrderedBackends()`** gives `BACKENDS` in that order through `useSyncExternalStore`. A move notifies at once, and
  the `storage` event brings another tab's move on the same origin.
- **`useEveryBackend`** keeps loading by connection list, but returns its slices in the display order, so Home's
  column, the Board in both layouts, the Projects selector and New idea's list, Projects, Bin, Stats and Usage follow
  with no change of their own. Nothing may read a slice by its index; the page's own slice is `sliceOf(slices,
  ownBackend())`.
- **The lists that map `BACKENDS` for display** take `useOrderedBackends()` instead: Settings' `PerBackend` and the
  Hives list, Add project's On, New idea's machine groups, and `useEveryReach`, so `BackendLine`'s rows follow. The
  usage meter's "first on a tie" and the red line's "first that holds" are first in your order.
- **What keeps the connection order:** `ownBackend()`, the `BACKENDS` array itself, push registration and its "page's
  own first", and `notifySettings`' tie between equally new shared sets. None of these is drawn.
- **Add and Remove** still save `hive.backends` and reload at Home. Add puts the new hive last; Remove drops it from
  `hive.backendOrder` too.

### Settings → Hives

The group is titled **Hives**. On a page at a Tailscale name, its description is "Which hives this page shows, their
names and their order." Its panel, **Hives on this page**, has one row per hive, in your order:

- **A row** shows the grip (with two or more hives), the shown name in bold, then a muted line with the hive's full
  Tailscale name and "This page's own hive", or its reach ("Answers · v…", "Can't be reached", "Checking…"). Then come
  **Rename**, and **Remove** on every hive but the page's own.
- **Rename** swaps the row's name for a `TextField` holding the hive's name (empty when it has none), with a placeholder
  of its label, a 40-character limit, and **Save** and **Cancel**. Under it: "Kept on studio, so every device shows it.
  Leave it empty to show studio." Enter saves. Esc or Cancel puts the row back, and the form carries
  `data-takes-escape` while open. Save reads "Saving…" while the PUT runs; a failure shows its words under the field and
  keeps the draft. A `PUT` answered 404 comes from a hive on an older version, with no such route, and says "studio
  runs an older version of the hive. Update it to rename it." Once saved, the row's line says "Saved on studio" for a few seconds, and Rename takes the focus back.
- **A name another hive in the list already shows**, compared without case and counting an unnamed hive's label, is
  refused before any request: "studio is already called “Studio Mac”. Pick another name."
- **Rename is greyed** while the hive can't be reached, with "Can't reach Studio Mac.".
- **Moving:** drag a row by its grip, and the row follows the pointer while the others slide out of its way. Or focus
  the grip: Space picks the hive up, ↑ and ↓ move it, Space puts it down, and Esc puts it back. A live region says
  "Studio Mac, 1 of 3.", and the grip's label is "Move Studio Mac". Under Reduce motion the rows jump and don't slide.
  A drop writes `hive.backendOrder`, and every page follows at once.
- **Under the list:** "Drag a hive by its handle to change the order. Home, the Board and every list on this page
  follow it, and this browser keeps it. A name is kept on its hive, so every device shows it." The first two
  sentences, both about the order, are left out with one hive. Then the Tailscale name field and Add, as today, with "Adding or removing a hive reloads the
  page on Home."

On the Mac's `localhost` page, the description is "This page's hive, and its name." and the panel, **This page's
hive**, has the one row, with no grip and no Remove, its Tailscale name taken from `GET /api/devices` as the panel does
today, and Rename as above. Under it: "This page shows only this Mac's hive. To see every hive, open the hive at <its
address>."

### Words

The page's text says "hive" for a backend:

- **Settings:** the group "Backend" becomes "Hives", with its anchor `#hives` (`BACKEND_SETTINGS`); "This page's
  backend" becomes "This page's hive"; "To see every backend," becomes "To see every hive,"; "That's this page's own
  backend, …" becomes "That's this page's own hive, …"; "Adding or removing a backend …" becomes "Adding or removing a
  hive …"; and Your devices' "on every backend." becomes "on every hive.".
- **Errors:** "No backend answered. Try again." (`push.ts`, both), and `notifySettings`' "No backend answered, so nothing
  was saved." and "No backend took the change.", become "No hive …".
- **The address lookup:** "Looking for it on every hive…" and "… isn't one of this page's hives."
- **☰'s Settings item** reads "Hives, theme and notifications".

The docs change with it: CONCEPT.md's Backend section and Settings' Backend group, `docs/architecture/backends.md` (the
names store, the order), `api.md`, the `Setting` row in `data-model.md`, and ARCHITECTURE.md's events paragraph.

## Open questions

- **Q:** How long may a name be? **Default:** 40 characters, enough for "Studio Mac (upstairs)" and short enough for a
  machine heading and the usage meter.
- **Q:** Should headings elsewhere show the Tailscale label beside a name, say as a tooltip, so you can tell which
  address a name points to? **Default:** no. Settings' rows show the full Tailscale name, which is where you'd look.
- **Q:** Should a rename from another device show in Settings while you're editing that hive's name? **Default:** the
  field keeps your draft, and the row shows the new name once you Save or Cancel.

## Alternatives considered

- **A name kept in each browser.** Rejected in Refine: you'd name each machine again on every device.
- **Reordering `BACKENDS` itself.** Rejected: the order would need a reload, so every drag in Settings would throw you
  to Home, and `ownBackend()`, push registration and the shared set's tie all rely on the page's own coming first.
- **The name on `GET /api/health`.** Rejected: health is read only while a page has several hives, for reach, and
  Settings needs the name on a page with one too.
- **Leaving duplicate names as they are,** with Settings' rows to sort them out. Rejected by you at the review: outside
  Settings you couldn't tell which machine a heading or a "Can't reach …" line means.
- **Dropping Settings' duplicate check** and relying on the label alone. Rejected by you at the review: the check still
  catches the common case before it happens.
- **Making `useProjectReorder` generic.** Rejected: most of it is the column's folding, edge scrolling and one save at
  a time to the hive, none of which a list of two to five rows in this browser needs.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead and 2 chunks.** At the start, a subagent builds the backend half against the `BackendInfo`,
  routes and event this spec pins down: the shared types, `Setting` `backendName`, `GET`/`PUT /api/backend`,
  `backend.updated` in `QUIET_EVENTS`, `machineWords`' callers, and the two client methods. Meanwhile the lead builds
  `components/backendNames.ts`, the order (`orderBackends`, `useOrderedBackends`, `useEveryBackend`, the four
  `slices[0]` reads) and Settings → Hives with its reorder hook. Once the hooks are settled, a second subagent sweeps
  the call sites in Design's lists and the words.
- **Opus 5.5 lead, Sonnet 5.5 for both chunks.** The backend half transcribes a settled interface. The sweep is
  mechanical across about twenty files, but each site has to pick between the scope's name and the lookup.

## Amendments

- 2026-12-20: With one hive, Settings' line under the list leaves out both order sentences, not only the first. The second one's "it" pointed at the order sentence that was gone.
- 2026-12-20: Other devices' `machineWords` gets the hive's name, else its label, else null, not the shown name. The shown name's "this hive" fallback would have replaced Linux's "this machine".
