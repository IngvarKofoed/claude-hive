# The app opens with its backend down

The installed app, on the iPhone's home screen or in the Mac's Dock, and any tab at a Tailscale name, loads its page
from one backend. While that machine can't be reached, nothing opens, though the other backends in its list are up.
This card gives the service worker a saved copy of the page. Opening waits about 3 s for the backend that served it,
and uses the copy when that backend doesn't answer. The worker is registered on every load at a Tailscale name. The
page no longer waits on its own backend before it renders, and Home and the Board show its machine as down, like any
other.

## Outcome

**What you get:**

- The app, or a tab at a Tailscale name, opens within about 3 s while the machine it came from is down. It shows every
  other machine's projects, cards and chats as usual.
- While that machine answers, the app opens on its newest page, as today.
- The machine that's down looks like any other machine that's down. Its name is greyed, its heading says "Can't reach
  <machine> yet.", and the line under the header names it. Home and the Board show no error line. Its rows come back
  by themselves once it answers.
- A tapped notification opens the app where it does today while that machine is down: Home on the iPhone, and the
  card or chat on the Mac.

**How to verify:**

- Use a device at machine A's Tailscale name with machine B in Settings → Backend. Open the app once, close it, and
  stop A's hive. Open the app again. Within about 3 s it opens and Home lists B's entries. In In progress, A's heading
  reads "Can't reach A yet. Its projects show once it answers.", and the line under the header names A. Home and the
  Board show no error line.
- With the app still open, start A's hive again. A's rows and entries come back without reopening the app.
- Do the first check on a device that has never turned notifications on. The app opens the same way.
- With A down, tap a notification from B. The app opens: on the card on the Mac, and on Home on the iPhone.
- With A up and running a newer build than the app last saw, open the app. The header shows A's new version.
- Stop the Mac's hive and open `http://localhost:<port>`. The page doesn't open, as today: no copy is kept there.

## Key decisions

- **The copy lives in `public/sw.js`, written by hand** (extends). The push worker gets a `fetch` handler and one
  cache, `hive-page`. It uses no Workbox, no `vite-plugin-pwa` and no build step. The worker stays one plain file the
  backend serves at `/sw.js`, in the same spirit as Web Push, which was written on `node:crypto` without a package.
- **The page comes from the network first, then from the copy after 3 s** (new). A navigation outside `/api/` goes to
  the network. An answer within 3 s (`NAV_WAIT_MS`) is used as it is. A network failure, or 3 s with no answer, serves
  the copy. With no copy yet, the navigation waits for the network, as today.
- **Hashed files come from the cache first, and a copy is only ever saved whole** (new). An `/assets/` file name
  carries its content hash, so the worker serves it from the cache when it's there. A new `index.html` becomes the
  copy only once every `/assets/` file it names is in the cache. The backend answers a missing file with `index.html`,
  so an `/assets/` answer in `text/html` counts as missing: it's never cached. The copy is never a page whose script
  is missing.
- **Only at a Tailscale name, and only for the hive's own page** (new). The worker keeps a copy only when its origin
  is https at a name, the rule `canPointElsewhere` (`api/backend.ts`) applies to the page. At an IP address or
  localhost it passes every request through. A worker whose origin starts serving another app removes itself.
- **Registered on every load** (extends). `main.tsx` registers `/sw.js` before it renders, on a page at a Tailscale
  name, whatever the notification settings say. Push's `registration()` stays as it is and finds the same worker.
- **The client's kind comes from the address** (diverges). Today `DeviceProvider` renders nothing until the page's own
  `GET /api/device` answers, and takes a failure for the Mac. The guard (`security.ts`) calls only a loopback request
  with a localhost Host the Mac, so a page at a Tailscale name is always a `device`. There, `kind` is `device` at once
  and the backend isn't asked.
- **The page's own machine is down like any other** (extends). With more than one backend, Home and the Board show no
  load error line for the page's own backend while it can't be reached or hasn't answered yet. Its group says it can't
  be reached, as another machine's does. An error it answers with still shows the line, as today.
  `useEveryBackend` gets a `settled` flag per slice, which every "loaded" that waits on a backend uses. A page with
  only its own backend shows its error line as today.
- **Notification clicks are unchanged** (reuses). `notificationclick` still opens its path on the worker's own
  origin. With no window open, that navigation goes through the fetch handler and gets the copy.

## Goals

- The app opens, and works with every other backend, while the backend that served it can't be reached.
- Whenever that backend answers, the app gets its newest page, so an update reaches the app on its next open, as today.
- A device keeps a copy whether or not it ever turned notifications on.

## Non-goals

- Saving any backend's data on the device. A machine that's down shows no cards or Home entries until it answers.
- Doing anything on the machine that's down. Its rows stay greyed, as they are today.
- More than opening when every backend is down. The app opens with every machine greyed, and that's all.
- A copy for the Mac's page at `localhost`, the dev server, or a page opened by an IP address. Each lists only its
  own backend.
- A native app, and a backend on Linux. Each is its own card.

## Design

### The worker

`public/sw.js` keeps its install, activate, push and notificationclick handlers as they are, and adds a `fetch`
handler:

- **What it handles:** only `GET` requests to its own origin, and only while `self.location` is https at a name: not
  an IPv4 or IPv6 literal, and not `localhost`. It never handles `/api/…` or `/sw.js`. Those go to the network as
  today, so no backend data is kept on the device, and the browser's own update check of the worker is untouched.
  Requests to other backends are on other origins, so they pass through too.
- **Navigations** (`request.mode === "navigate"`): `fetch(request)` races a 3 s timer.
  - An answer in time is the page, whatever its status.
  - A failure, or the timer running out, serves the copy (`cache.match("/")`) if there is one. With no copy, the page
    waits for the network's answer or failure, as today.
  - A `200` `text/html` answer, whether in time or late, is saved as the copy (see below), inside `event.waitUntil`.
    A late answer becomes the copy for the next open. The page that's already open doesn't reload.
- **`/assets/…`** is served from the cache when the file is there. Otherwise it's fetched, and a `200` is put in the
  cache, unless its Content-Type is `text/html`. `packages/backend/src/app.ts` answers every path outside `/api/` that
  isn't a file with `index.html` and a `200`, an old hash's file included. Such an answer is the fallback page, not
  the file. Cached, it would stick under a script's, stylesheet's or font's name, since assets are served cache first.
- **The page's other files** (`favicon.svg`, `manifest.webmanifest` and the icons) are fetched like a navigation: from
  the network if it answers within 3 s, otherwise from the cache. A `200` is kept.
- **Saving a copy:**
  1. Read the `src` and `href` values under `/assets/` from the HTML.
  2. Fetch each one the cache lacks. An answer that isn't a `200`, or comes in `text/html`, fails the save, as when a
     rebuild dropped the file meanwhile.
  3. Once all of them are in the cache, put the HTML under the key `/`.
  4. Read the stylesheets the HTML names from the cache, and delete every cached `/assets/` file that neither the HTML
     nor those stylesheets name.

  Any failure leaves the old copy as it was. One save runs at a time, and a newer one waits for it.
- **The hive's page only:** a copy is saved only from HTML that carries a marker, a new
  `<meta name="hive-page" content="1">` in `index.html`. A `200` HTML navigation without it means the origin now
  serves another app, as when a port a card's Try it app had is used again. The worker then deletes its cache and
  unregisters itself, and the answer is used as it is. Without this, a phone that once opened a hive card's Try it
  app at its port + 1000 would keep serving that page's cached files to whatever app runs on the port later.
- **Install** saves a copy of `/` at once, so the first open with the new worker already leaves one. A failure there
  never fails the install. `skipWaiting` and `clients.claim` stay, so a device that already has the push worker gets
  the new one, and a copy, on its next open while the backend answers.

**Fonts.** Fontsource's CSS names 116 font files, every subset and weight, 2.9 MB in all. The browser fetches only the
ones the page's text needs, and the worker keeps those as they come. A font file the device never fetched isn't in the
copy. While the backend is down, text that would need it uses the next font in the stack.

### Registering it

A small module, `components/pageWorker.ts`, exports `registerPageWorker()`, which `main.tsx` calls before
`createRoot`. When `canPointElsewhere(window.location)` holds and `"serviceWorker" in navigator`, it calls
`navigator.serviceWorker.register("/sw.js")` and swallows a failure, such as a certificate the device doesn't trust or
a private window. Nothing waits on it. Push's `registration()`, `readLocal()` and This device's `worker-failed` keep
reading the same registration.

### Rendering without the page's own backend

- **`DeviceProvider`** (`components/device.tsx`): on a page where `canPointElsewhere(window.location)` holds, `kind`
  is `device` from the first render, and `GET /api/device` isn't read. Elsewhere it reads as today.
- **`useEveryBackend`** (`components/everyBackend.ts`) adds `settled` to each slice: true once its first load has
  settled, or once its backend reads unreachable.
- **Home** (`components/forYou.tsx`): with more than one backend, `loaded` is the page's own slice's `settled`, and
  `error` is the page's own slice's error only while its reach is `ok`. While that machine reads `checking` or
  `unreachable`, `error` is null. An own backend that's up but answers the load with an error then still shows the
  line, since nothing else would say why its entries are missing. With only its own backend, it works as today.
- **Board** (`pages/Board.tsx`): the same for `loaded` and `loadError`. The line for a failed move stays.
- **In progress column** (`components/cardsInProgress.ts`) and the **Projects selector**
  (`components/projectFilterContext.tsx`): their `loaded` waits on `settled`, not `loaded`. A backend whose request
  hangs then can't hold back "No projects yet" or the filter's label past the 10 s reach check. With more than one
  backend, the column's "Couldn't load the cards in progress." line counts only machines that read `ok`, as Home's
  error does for the page's own. A machine that can't be reached, or hasn't answered yet, says so in its own group, so
  with every machine down each shows "Can't reach <machine> yet. Its projects show once it answers." With only its own
  backend, the line works as today.
- **This device** (`components/push.ts`, `usePush`): it reads `on` when any backend that answered holds the device,
  not only the page's own. Settings then doesn't offer Turn on notifications just because the page's own machine is
  down.

The machine itself already shows as down, and none of that changes. `backendReach.ts` reads it unreachable once its
health read fails or its stream has been down for 10 s. Its rows grey through `BackendScope rows`, its group shows
`notAnsweredWords`, and `BackendLine` names it. When it answers, its stream opens and `useEveryBackend` loads its slice
again.

### A copy older than the backends

The copy is the page as it was on the last open its backend answered. When that's older than what the other backends
run, `BackendLine`'s version row says so ("studio runs …, and this page …"), as it does for any mismatch.

### Docs

- **CONCEPT.md, Backend:** the Planned bullet keeps only "Run a backend on Linux". A new bullet says the installed app,
  and a tab at a Tailscale name, opens on a saved copy of the page while its own machine is down, and shows that
  machine like any other that's down.
- **ARCHITECTURE.md, Backends:** the same change to Planned, and a bullet on `sw.js`'s copy and `registerPageWorker`.
- **`docs/architecture/frontend.md`, Push:** `public/sw.js` also keeps the page's copy, and is registered from
  `main.tsx` on every load at a Tailscale name.
- **`sw.js`'s header comment,** "No fetch handler and no cache", is rewritten.

## Open questions

- **Q:** When the page opened from the copy, should it mark its own machine down at once, instead of after the usual
  10 s reach check? **Default:** no. The page can't reliably tell that it came from the copy, and within 10 s it reads
  as down like any machine. Until then its heading shows alone, as any machine's does before its first answer.
- **Q:** When the page came from an older copy and its backend answers later with a newer version, should the page
  reload? **Default:** no. The version row under the header says so, the next open gets the newest page, and a reload
  could lose a draft.
- **Q:** Add project opens with the page's own machine picked in On, which is greyed while it's down. Should it pick
  the first machine that answers instead? **Default:** yes, the page's own while it answers, so the dialog doesn't
  open on a choice you can't use.

## Alternatives considered

- **Workbox or `vite-plugin-pwa`.** Rejected: a dependency for about a hundred lines, and the plugin generates its own
  `sw.js`, which would fight the hand-written push worker.
- **Fetching every built file into the cache ahead, from a list made at build time.** Rejected: it needs a Vite plugin
  and a list to keep in step, and costs 2.9 MB of fonts on the phone for every release, mostly for subsets the device
  never shows.
- **Serving the copy first and refreshing it in the background.** Rejected in Refine: every open would show the
  previous build first. The person chose about 3 s for the backend, then the copy.
- **Dropping the page's own load error line whenever there's more than one backend.** Rejected in review: an own
  backend that's up but answers with an error would have nothing saying why its entries are missing.
- **Showing every machine's answered load error in its group.** Rejected in review: the person kept the change to the
  page's own machine, and other machines' errors stay as they are.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk, in parallel.** The lead writes `public/sw.js` and `sw.test.ts` against the
  fake worker scope: the 3 s race, saving a whole copy, pruning, the marker and unregistering, which hold the `(new)`
  decisions and leave a blank app when wrong. A subagent does the page side: `components/pageWorker.ts`, `main.tsx`,
  `device.tsx`, `everyBackend.ts`'s `settled` and its four users, `usePush`'s `on`, Add project's On, and the
  `index.html` marker, with their tests. The lead then writes the docs and changelog and checks the app with a machine
  down.
- **Opus 5.5 for the lead, Sonnet 5.5 for the page side.** The page side is small edits on settled rules. The worker
  is where the timing and cache rules need judgment.

## Amendments

- 2026-12-19: The In progress column's "Couldn't load" line counts only machines that read ok when there are several backends. Without it, every machine down showed one error line and no machine headings, against the Non-goal's "every machine greyed".
