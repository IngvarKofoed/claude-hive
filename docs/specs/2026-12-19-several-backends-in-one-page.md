# Several backends in one page

Since the last card (`docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md`) a page can talk to another
machine's hive, but only one at a time. This card makes the page talk to all of them at once. Settings → Backend holds
a list of backends, kept in this browser, with the page's own always first. The page opens one live stream per backend.
Home, the Board, the Projects selector, Projects, Bin, Stats, Settings and Usage show every backend together, with
projects grouped under each machine's name. Everything that's about one card, project or chat goes to the backend that
owns it, and its address names that machine. The design has two parts: a **backend scope** that every component reads
its API, events and links from, and **one merge hook** that the page-wide lists are built on. No backend calls
another. On the Mac, the page at its Tailscale name also becomes the one that Stay quiet counts and that notifications
open.

## Outcome

**What you get:**

- Settings → Backend holds a list of backends: the page's own first, others added and removed by Tailscale name. Home,
  the Board, the Projects selector, Projects, Bin, Stats, Settings and Usage then show every backend together, with
  projects grouped under each machine's name. A page with only its own backend looks as it does today.
- A card's, project chat's and Ideas page's address names its machine (`/on/studio/cards/…`), and everything you do
  there goes to that machine's hive. Older addresses, such as a Mac notification's `/cards/<id>`, still open the card.
- A backend that stops answering greys its rows and turns their actions off, with a line under the header that names
  it. An open card, chat or Ideas page of that machine keeps scrolling and keeps your draft, with only its buttons
  off. A backend on another version than the page says so.
- On the Mac, the page at its Tailscale name counts as the Mac in front for Stay quiet. A Mac notification opens there,
  at the card's named address, while the hive holds Tailscale's certificate.
- The header's usage meter shows the machine closest to a limit, by name, and the Usage page shows every machine.

**How to verify:**

In Try it, on the card's app, which has one backend:

- At `http://localhost:<port>`, Home, the Board and the Projects selector look as before, with no machine names, and a
  card's address is `/cards/<id>`. Settings → Backend has no field, and names the address to open the hive at to see
  every backend.
- In this Mac's browser, open the card's hive at its own Tailscale address: `https://<this Mac's Tailscale
  name>:<the card's port>`. That's the address its log prints as "Other devices over Tailscale". The card's setup run
  shows it listening there with Tailscale's certificate. It isn't the Try it proxy at port + 1000, which the hive's
  guard sends back to https. There, a card's address is `/on/<this Mac's name>/cards/<id>`, and typing `/cards/<id>`
  opens the same card and changes the address to the named one.
- There, in Settings, Send a test notification. Clicking it opens `https://<this Mac's Tailscale name>:<the card's
  port>/settings`, not `localhost`.
- There, in Settings → Backend, add a machine on the tailnet that runs no hive on the card's port. The page reloads on
  Home. A line under the header says it can't reach that machine. The Board and Home's In progress column show the
  machine's name with one "Can't reach … yet" line, and Add project offers the machine, greyed. Removing the machine
  brings the page back as before.

After landing, once two machines run main on the same port:

- At one machine's Tailscale name, with the other added, Home and the Board show both machines' projects under their
  names. A lane action, a chat message and a pasted image on the other machine's card all work, and its address names
  that machine.
- Stopping the other machine's hive greys its rows within about 10 s, with a line that names it. An open card of that
  machine still scrolls, with its buttons greyed as "Can't reach <machine>." Starting the hive again brings them back.
- With Stay quiet on and only the Mac's page at its Tailscale name in front, a card that comes to need you sends no Mac
  notification.

## Key decisions

- **A list of backends, read once at load** (extends). `api/backend.ts` reads `localStorage` `hive.backends`, the other
  machines' Tailscale names, and puts the page's own backend first. The last card's `hive.backend` moves into it as its
  one entry. Adding or removing one reloads the page at Home, as the last card's switch did, so no cache or stream
  outlives the list it was built for.
- **A backend scope** (new). `<BackendScope>` gives everything under it one backend's API, event stream, reach and
  address builder, through `useBackend()`. The card frame, a project chat, the Ideas page and every row of a merged list
  sit in one. Outside any scope, `useBackend()` is the page's own backend, which is why the existing tests and a
  single-backend page work unchanged.
- **No component imports `api` directly** (new). Components call `useBackend().api`. A frontend test fails on any other
  file that imports `api` from `api/client`, as the `TextBox` rule does. The exceptions are the merge layer and the
  features that only the page's own backend has: Role prompts, `device.tsx` and `phonePush.ts`. The own backend's API
  object is still the exported `api`, so `vi.spyOn(api, …)` keeps working.
- **One merge hook for every page-wide list** (new). `useEveryBackend(load, refetchOn)` gives a slice per backend, in
  list order. Each slice loads at mount, again when its stream opens, and again on its own matching events. Home, the
  In progress column, the Board, the Projects selector, Projects, Bin, Stats, Settings and Usage are all built on it,
  in place of one fetch each.
- **Addresses name the machine under `/on/<machine>/`** (extends). Card, project chat and Ideas routes gain a named
  form, and every link the page builds goes through the scope's `path()`. An address that names no machine, or a
  machine the page doesn't have, is looked up on every backend at once and replaced with the page's own form. The
  `/on/` prefix keeps a machine named `board` or `projects` from clashing with a top-level route.
- **With one backend, nothing changes on screen** (reuses). Machine headings, machine labels and the Add project
  machine choice only show when the page has more than one backend. On the `http://localhost` page there is never more
  than one, and its addresses stay unnamed.
- **An unreachable backend's rows are `inert`; its pages keep reading** (diverges). In a merged list, the scope's
  wrapper makes the backend's rows inert and greyed: one rule, in place of a reason threaded into every button, with
  the header's line saying why. That goes against CONCEPT's "a greyed action says why" for those rows only, on
  purpose, since the whole row is out of reach. On a card, project chat or Ideas page, only its actions and Send turn
  off, each greyed as "Can't reach studio.". The lane actions get this through `laneActions`' input.
  The content still scrolls and can be selected, and a draft can still be edited.
- **The Mac's own Tailscale tab counts as the Mac** (extends). The guard marks a request that comes from one of the
  hive's own Tailscale addresses, and Presence counts that tab's stream as a Mac tab for Stay quiet. Nothing else about
  the request changes: it's still a device to the guard, CORS and the page.
- **Mac notifications open the Tailscale page** (diverges). While the hive holds Tailscale's certificate for its name,
  a Mac notification opens `https://<name>:<port>` with the named path, so it lands on the page that shows every
  machine. Today it opens the stored localhost origin. Without that certificate it still does, since the Mac's browser
  would otherwise meet a certificate warning.

## Goals

- One Home and one Board across every machine you run the hive on, from the page at a Tailscale name or the iPhone app.
- Every action reaches the machine that owns the card, without you choosing it.
- A machine that's down or out of date never blocks the others.
- On the Mac, the page that shows every machine is the one Stay quiet and notifications treat as yours.

## Non-goals

- Several backends on the Mac's `http://localhost` page.
- One project order across machines, or dragging a project from one machine to another.
- Notifications from every backend. Each backend notifies as today, apart from the Mac's Tailscale tab and where a Mac
  notification opens (below), and the iPhone app keeps push from the backend that serves it. That's the
  "Notifications from every backend over Web Push" card.
- Refusing a repo that's already a project on another machine. It gets its own card if it needs enforcing.
- The app opening while its own backend is down, and running a backend on Linux. Each has its own card.
- Moving a project between backends.
- One limit hold shared by backends that sign in to the same subscription.
- Waits for, the Land on main queue and `/hive:read` across backends. Each stays inside its own backend.
- Role prompts from other backends. The page shows its own backend's.
- A master backend, or one backend passing requests through to another.
- A second hive on this Mac, or a test-only opening in the guard, for trying two backends before landing.

## Design

### Docs first

Before any code, the docs are reworded for this phase as built:

- **CONCEPT.md.** The Backend concept's bullets describe the list, the page's own first, every backend shown together,
  addresses that name a machine, and rows that grey. "Several backends in one page" leaves Planned. The Page's Home,
  Board, Projects selector, Projects, Bin, Stats, Settings and Usage say how they show several machines. The header
  stops naming a machine. Hands Off and Settings' Stay quiet say the Mac's page at its Tailscale name counts as the
  Mac, and that a Mac notification opens there while the hive holds Tailscale's certificate.
- **ARCHITECTURE.md.** The Backends section describes the list, the scope, the merge hook and the addresses, and the
  Overview says the page talks to each backend. The Notifier row says where a Mac notification opens and which tabs
  count as the Mac.
- **`docs/architecture/frontend.md`** rewrites its backend paragraph. **`docs/architecture/api.md`**'s guard section
  says which requests it marks as coming from this machine.
- A changelog entry, `docs/changelog/2026-12-19-several-backends-in-one-page.md`, citing
  `2026-12-19-page-talks-to-another-backend`.

### The list

`api/backend.ts` replaces `BACKEND` and `API_BASE` with `BACKENDS: Backend[]`. Each entry is
`{ label: string | null; name: string | null; origin: string; base: string; own: boolean }`.

- **The page's own backend is always first.** Its `base` is `/api`. On a page at a Tailscale name, its `name` is the
  page's host and its `label` is that host's first label. On a page over plain HTTP or at an IP address, `name` and
  `label` are null, and it's the only entry, whatever is stored.
- **Then the stored ones,** in the order you added them, each at `https://<name>:<page's port>`. When the list is read,
  it drops any name that `tailnetName` refuses, any duplicate, and the page's own host. Labels are unique, because
  every name shares the page's tailnet suffix.
- **The last card's `hive.backend` moves into the list.** On the first load, a stored `hive.backend` with no
  `hive.backends` becomes a one-name list, and the old key is removed.
- **`saveBackends(names)`** stores the list and reloads at `/`. `switchBackend` goes.

### The backend scope

`components/backendScope.tsx` is new. `useBackend()` returns `{ backend, api, reach, path }`:

- **`api`** comes from `apiFor(backend)` in `api/client.ts`. That builds today's method set on the backend's base, and
  for the page's own backend it returns the existing `api` object. `mockupHref`, `imageUrl` and the certificate link
  take the base too, so mockups, pasted images and the certificate download come from the card's own machine.
  `appLink` takes the backend's host for a device's Try it link. `uploadImageFile` and the icon catalog take the
  scope's API, and the catalog is cached per backend.
- **Events.** `api/events.ts` opens one `EventSource` per backend, on its first listener, each with the same `?tab=`.
  `useHiveEvents` and `useStreamOpen` hear the enclosing scope's backend. The merge layer uses
  `subscribeEvery((event, backend) => …)`. Card, project and chat ids are UUIDs, so no event is ever about another
  backend's thing.
- **`path(p)`** gives `namedPath(label, p)`, or `p` as it is when the backend has no label. `namedPath` lives in
  `shared`, so the backend's Mac notifications build the same addresses.
- **A row's wrapper.** `<BackendScope rows>` wraps a row of a merged list in a `display: contents` element. While the
  backend is unreachable, it carries `data-unreachable` and `inert`, and its children take a new
  `--opacity-unreachable` token. It sits inside the rows of a grid or a list, so the layout doesn't change.
- **A page's scope** (the card frame, a project chat, the Ideas page) has no wrapper and never goes inert. While the
  backend is unreachable, `useBackend().reach` turns off these buttons, greyed as "Can't reach studio.": the lane
  actions (through a `reachable` input to `laneActions`, which every place showing them already reads), Send,
  answering a question, the ☰'s Park and Delete card, whose confirm rows then can't open, and the Ideas page's Start,
  Edit and Delete. The page's other buttons that call the backend, such as Pause before the planner, Keep it after
  all, Prepare test data again and the idea's Save, stay enabled, and a press shows the call's usual error. The two
  halves still scroll, text can be selected, and the reply box keeps taking your draft.

`DeviceProvider` stays on the page's own backend. Inside another backend's scope, `useDevice()` is `device`, since
that backend always counts the page as one.

### Merging

`components/everyBackend.ts` holds `useEveryBackend<T>(load, refetchOn)`. It returns
`{ backend, data: T | null, reach }[]` in list order, with the newest-load-wins counter the providers use today, per
backend. A slice keeps its last data while its backend is unreachable.

**Machine groups.** With more than one backend, each list of projects is grouped under the machine's label. The page's
own backend comes first, then the others in list order. Each group follows its backend's own project order and sits
in its scope. While a backend's first load runs, its group is the heading alone, and New idea's greyed option for it
reads "Reading studio…". Once that load fails, or the backend reads as unreachable, with no data yet, the heading
gets one line: "Can't reach studio yet. Its projects show once it answers." Where a project's name shows outside such a group, as on Home's
entries, the card band, Bin and Stats, the machine's label follows it.

- **Home.** `ForYouProvider` keeps a slice per backend. The entries are merged oldest first by `since`, each in its
  scope. `reload()` after a lane action reloads that entry's backend only. Home's count adds up the backends. The In
  progress column shows machine groups. A drag moves a project only within its own group, and the drop calls
  `PUT /api/projects/order` on that backend with that group's shown projects (`fillSlots` per backend). Every project
  still folds to its heading while you drag.
- **Board.** `GET /api/board` per backend. By lane: a machine heading row across the lanes, above that machine's
  swimlanes. By project: each machine's panels in their own balanced rows, under its heading.
- **Projects selector.** Rows under machine headings, each machine's projects in its order. The filter stays a list of
  hidden project ids. Add project… stays last.
- **Projects page.** Panels under machine headings. Each panel's color, icon, rulebook, trust check and Remove go to
  its backend.
- **New idea.** The project list is grouped by machine, and Add and Add & start go to the chosen project's backend. The
  image tray uploads to the chosen project's backend. Choosing a project on another machine uploads the tray's images
  again there, so the tray keeps each image's downscaled data until it's sent.
- **Bin.** Every backend's entries, merged newest first, each in its scope. Restore and Delete for good go to the
  entry's backend. Empty the bin empties every reachable backend's bin, after one question with the total of their
  entries; an unreachable backend's greyed entries aren't counted, since they aren't emptied. ☰'s Bin
  count adds up the backends.
- **Stats.** `GET /api/stats` per backend, merged on the page. Cells are concatenated, the weeks are the union, newest
  first with the gaps filled, and each `starts` date is the earliest of the backends'. Rows by project name the
  machine. A line names any backend left out.
- **Settings.** Notifications and Other devices each hold one part per backend, under its label. Each part reads and
  saves in its own backend: switches, Stay quiet, texts, sound, certificate and addresses. ☰'s warning mark shows while
  any backend's notifications have a problem.
- **Usage.** `UsageProvider` keeps a slice per backend. The header's meter shows the backend whose session or
  all-models week has the highest percentage, with its label before it. While any backend's limit holds, the red line
  is that backend's, naming its machine, with Retry all on that backend. When several hold, it's the first in list
  order. The Usage page has one section per backend under its label, each with what the page shows today, Refresh and
  Retry all included.

### Settings → Backend

On a page at a Tailscale name, the group lists every backend. The page's own comes first, marked "This page's own
backend", with no Remove. The others follow, each with its reach ("Answers · v0.4.0-…", "Can't be reached",
"Checking…") and **Remove**. Under the list are the Tailscale name field and **Add**, which uses `tailnetName` as
today. Add and Remove save and reload at Home.

On the `http://localhost` page, or at an IP address, there's no list. The group reads "This page shows only this Mac's
hive. To see every backend, open the hive at <address>." The address is the Tailscale address from
`GET /api/devices`, as today.

### Addresses

- **The named form.** `/on/<label>/cards/<id>/…` (History, Sessions and Tokens included),
  `/on/<label>/projects/<id>/chat[/<chatId>]` and `/on/<label>/projects/<id>/ideas`. A `<Route path="/on/:machine">`
  finds the backend with that label and renders the card and project routes inside its scope.
- **Every link the page builds** goes through `useBackend().path()`. That covers the 42 card and project links in 21
  files today, Home's entries, tiles and mini tiles among them.
- **An address that names no machine** (`/cards/<id>`, `/projects/<id>/…`) renders as today on a page whose backend has
  no label. On a page at a Tailscale name, the page looks it up.
- **An address that names a machine the page doesn't have** is looked up too. That covers any named address on the
  `http://localhost` page, this Mac's own included, and an address whose machine was removed from the list.
- **The lookup.** The page asks every backend at once (`GET /api/cards/:id`, or `GET /api/chats/:id`), with the
  10 s abort, and finds a project in the merged project list. Ids are UUIDs, so at most one has it. The page then
  replaces the address with its own form for that backend: named, or unnamed on a page with no labels. It keeps the
  location state that "back to Home" reads.
- **When none has it:** if every backend answered, the card page's usual not found shows, or "studio isn't one of
  this page's backends." with a link to Settings for an address that named a machine. If any backend didn't answer,
  the page says so in place of not found: "Not found on mac and laptop. studio couldn't be checked." It looks again
  when that backend's stream opens.
- **The card band** names the card's machine after its project, with more than one backend. The header no longer names
  a machine beside the version.

### Reach and version

`components/backendReach.ts` keeps the last card's rules, once per backend: a health read at load and on every stream
open, with a 10 s abort. A backend is unreachable when that read got no answer, or its stream has been down for 10 s. A
request to a backend that fails without an answer starts a health read of that backend. The checks run for every
backend while the page has more than one, and not at all for a page with only its own, as today.

`BackendLine` becomes one row per backend with a problem, in `Header`:

- **Can't reach it:** "Can't reach studio." A quieter line follows: "It may be off, off your tailnet, on a version from
  before this one, or using a certificate this device doesn't trust. Its cards show as they were." Then **Open it**,
  which opens the backend in a new tab, and a link to Settings → Backend.
- **Another version:** "studio runs <its version>, and this page <APP_VERSION>. Some things may not work until both run
  the same version." Its rows stay live.

Use this page's own backend goes: the page's own backend is always in the list.

### Add project

With more than one backend, the Add project dialog opens with **On**, a choice of machines. The page's own is first
and picked to start, and an unreachable machine is greyed. Folder completion and the add go to the machine that's
picked. Otherwise the dialog is as today.

### Notifications and presence

Each backend notifies as it does today, with two changes on the backend's side, for the Mac's page at its Tailscale
name:

- **The Mac's own Tailscale tab counts as the Mac.** The guard marks a TLS request whose remote address is one of the
  hive's own Tailscale addresses, and not one the Try it proxy forwarded, as `fromThisMachine` in `res.locals`. `Client`
  stays `device`, so the guard's other rules, CORS and what the page is told don't change. `GET /api/events` opens such
  a tab in `Presence` as a `mac` tab. The Mac's Stay quiet then counts it as it counts the localhost page: visible and
  focused, while `MacActivity` says you're at the Mac. Another backend sees the same tab come from another machine's
  address, and counts it as a device, as today.
- **A Mac notification opens the Tailscale page.** While the hive holds Tailscale's certificate for its name, a
  notification's `open` is `https://<name>:<hive port>` plus the named path. That's `namedPath(<first label>, …)` for a
  card or a chat, and `/settings` for the test notification. Without the certificate, it opens the stored page
  origin and the unnamed path, as today, since the Mac's browser would meet the hive's own certificate warning. The
  iPhone's notifications still open `/`.

On the page:

- **Push stays with the page's own backend.** Since that backend is now always in the list, the installed app syncs
  its subscription again even while other backends are listed. The last card's `elsewhere` state goes. The other
  backends' Your iPhone parts read "This app takes notifications from <own label>." and offer no Turn on
  notifications.
- **Presence goes to every backend,** on each stream. Every backend's Stay quiet counts the installed app as in front
  while it's open. The Mac's own backend also counts the Mac's Tailscale tab. A browser tab anywhere else counts for no
  backend, as today.

## Open questions

- **Q:** When the Mac's browser opens the hive at the Mac's own Tailscale name, does the connection arrive from one of
  the hive's own Tailscale addresses? **Default:** yes, since the browser connects to the Mac's own Tailscale IP. The
  build checks this first. If it doesn't hold, the tab counts as a device, as today, and the changelog says so.
- **Q:** When two machines' limits hold at once, should the header's red line name both? **Default:** no. It shows the
  first in list order, and the Usage page shows every machine. One line fits the phone's header.
- **Q:** Should a backend that answers again reload its slices at once, or wait for its next event? **Default:** at
  once, on its stream's open, as every provider does today after a reconnect.

## Alternatives considered

- **Refuse a repo that's already a project on another machine, by its first commit.** Dropped: it ran only from a page
  that lists that machine and while it answers, never on localhost, and it was a hard 409 for forks too. The merged
  lists already show the same project under two machines.
- **Leave Stay quiet and the notification click as they are.** The page that shows every machine would then be the
  one the Mac's notifications treat as absent.
- **Name the machine first in the address (`/studio/cards/…`).** It's shorter, but a machine named `board`, `projects`
  or `settings` would clash with a top-level route.
- **A query parameter (`/cards/<id>?on=studio`).** Every relative link inside the card frame would have to carry it
  along.
- **Route every call by a registry from id to backend,** filled from the lists. It means fewer call-site edits, but a
  call made before its id is registered, such as an image upload or a cold-opened address, has nowhere to go.
- **Grey each action with its own reason in merged lists** in place of `inert` rows. That threads the backend's reach
  into every row's buttons for a state the header already explains.
- **`inert` on a card, chat or Ideas page too.** One rule everywhere, but a drop of 10 s would stop you scrolling,
  selecting text or editing a draft.
- **Add or remove a backend without a reload.** The scopes, streams and per-backend caches are all built from the list
  at load. Reloading resets them in one step, as the last card did.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 4 chunks.** The lead first rewords the docs, then builds the core: `api/backend.ts`,
  `apiFor` in `api/client.ts`, the per-backend streams in `api/events.ts`, `backendScope.tsx`, `everyBackend.ts`,
  `backendReach.ts` with `BackendLine`, the `/on/:machine` routes in `main.tsx`, and the `api` import rule test.
- **In parallel from the start:** one subagent builds the backend's part, with tests: `namedPath` in `shared`, the
  `fromThisMachine` mark in `security.ts`, the Mac tab in `notifications/presence.ts` and `routes/api.ts`, and the
  notification's `open` in `notifications/index.ts`. The lead's `path()` uses its `namedPath`.
- **Once the core is in, in sequence:** a sweep moves every component and card page from `api` to `useBackend().api`
  and every link to `path()`. **Then, in parallel:** one chunk does Home, the In progress column, the Board, the
  Projects selector, New idea and Add project; another does Projects, Bin, Stats, Settings, Usage and the meter. The
  lead integrates and checks the How-to-verify bullets.
- **Opus 5.5 lead, Sonnet 5.5 for the four chunks.** The scope, the merge hook and the addresses are where the `(new)`
  and `(diverges)` decisions get interpreted. The chunks apply them to files they own.

## Amendments

- 2026-12-19: A machine's group shows its heading alone while its first load runs, and "Can't reach … yet" only once that load fails or the machine reads as unreachable. Read literally, the line would have flashed on every page load, the page's own machine included.
- 2026-12-19: Empty the bin's question counts only the reachable machines' entries. Only those are emptied, so a total that included the others would overstate what goes.
- 2026-12-19: On a card, chat or Ideas page, the actions, Send, answering, ☰'s Park and Delete card, and the Ideas page's Start, Edit and Delete grey while the machine is unreachable; the page's other buttons stay enabled and show their usual error. The spec said both "each button that calls the backend" and a shorter list, and the build followed the list, which matches the person's choice of "only the actions and Send turn off".
