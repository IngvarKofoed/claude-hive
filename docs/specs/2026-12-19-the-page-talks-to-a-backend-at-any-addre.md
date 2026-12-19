# The page talks to a backend at any address

Today the page talks only to the backend that served it. Every call goes to its own `/api` (`api/client.ts`,
`api/events.ts`), and the guard (`security.ts`) refuses an Origin that isn't one of its own names. This card lets a page
served at a Tailscale name talk to another hive's backend on the same tailnet. You set that backend's name in a new
Backend group in Settings, and it's kept in this browser. Every request, the event stream, images, mockups, Try it links
and the certificate download then go to `https://<name>:<port>`. Each backend lets in a page served by any hive on its
tailnet, through the guard and CORS headers. It's still one backend at a time. It's the first step towards a page that
doesn't care where its backends run, so CONCEPT.md and ARCHITECTURE.md are reworded for several backends before any
code changes.

## Outcome

**What you get:**

- CONCEPT.md and ARCHITECTURE.md describe one page and several backends. Each backend owns its own projects, sessions
  and worktrees, and none is a master. The later phases are marked Planned.
- A **Backend** group in Settings, on a page opened at a Tailscale name, takes another hive's machine name. Home, the
  Board, cards, chats, live updates, images, mockups, Try it app links and the certificate download then come from that
  backend.
- A line under the header when that backend can't be reached, or runs another version than the page. **Use this page's
  own backend** goes back in one press.
- The Mac's own page at `http://localhost` always shows its own backend. Its Backend group says where to open the hive
  to use another one.

**How to verify:**

In Try it, on the card's own app:

- At the app's `http://localhost` address, Settings' Backend group has no field. It names the Tailscale address to open
  the hive at.
- From a card's Try it app, opened from a phone at its port + 1000, a `fetch` to the hive's `/api/board` is refused.

After landing, once both machines run main. Before then these can't pass: a backend from before this card sends no
CORS headers, and the page and the other backend have to share a port, which the card's app in Try it doesn't.

- On the Mac, open the hive at its Tailscale name. In Settings → Backend, enter the name of another machine on the
  tailnet that runs the hive, and press Save. The page reloads on Home and shows that machine's projects and cards. A
  chat message, a pasted image and a card's live updates all work there.
- Press **Use this page's own backend**, or clear the field and press Save. The page shows the Mac's own projects again.
- Enter a machine on the tailnet with no hive running. The header line says it can't reach the backend, names its
  address, and offers Use this page's own backend, which brings the page back.

## Key decisions

- **Docs first** (extends). CONCEPT.md gets a **Backend** key concept and ARCHITECTURE.md a Backends section for the
  whole target, with the later phases marked Planned. Code follows the docs, as CLAUDE.md asks of the source-of-truth
  docs.
- **One base, read once at load** (new). `api/backend.ts` reads `localStorage` `hive.backend` once and gives every URL
  builder one base: `""` for the page's own backend, else `https://<name>:<page's port>`. Changing it reloads the page
  at Home (`location.assign("/")`), so module caches, the event stream and card ids never mix two backends.
- **A name on the page's own tailnet, on the page's own port** (new). The field takes `studio` or
  `studio.tail4a2b.ts.net`. A bare machine name gets the page's tailnet suffix, and a name on another tailnet is
  refused. There's no port field: the other backend's guard only lets in pages served on its own port, so the two
  ports have to match.
- **Own backend whenever the page can't be let in elsewhere** (new). A page served over plain HTTP, which is only ever
  the Mac's localhost page, or at an IP address always uses its own backend, whatever is stored.
- **The guard lets in another hive's page** (diverges). Today a device's Origin must be one of the hive's own names. It
  may now also be `https://<one label>.<this hive's tailnet suffix>:<hive port>`, where the suffix is the hive's own
  Tailscale name without its first part. The Host rule, the localhost rules and the `Origin: null` rule for mockups stay
  as they are. It applies on every hive as soon as it's updated, with nothing to turn on. A page served on the hive's
  port by any machine on the tailnet gets full access through your browser, even where Tailscale's access controls keep
  that machine itself out. The spec accepts that, and ARCHITECTURE.md's Risk 7 says so.
- **CORS headers only for those Origins, with no credentials** (new). The guard's verdict carries the accepted
  cross-origin Origin. Only then does the hive echo it in `Access-Control-Allow-Origin` and answer the preflight
  `OPTIONS`. The hive has no cookies, so `Allow-Credentials` is never sent.
- **Push stays with the page's own backend** (diverges). This is the one place where "everything goes to that backend"
  doesn't hold. While the page points elsewhere, it doesn't sync the iPhone's push subscription and doesn't offer Turn on
  notifications, because the app's one subscription belongs to the hive that serves it. Notifications are the Web Push
  card's.
- **The reach and version line lives in `Header`** (new). Every page has a header, and on the phone it's pinned. The
  line shows only while the page points at another backend.

## Goals

- The page you have open, on the Mac at its Tailscale name or as the iPhone app, can use a hive on another machine.
- A wrong address never locks you out.
- The docs describe the several-backend target, so the next cards build towards it.

## Non-goals

- Several backends in one page, merged lists, and addresses that name a backend. That's the next card, "Several
  backends in one page".
- A list of allowed pages on each backend. Any hive on the tailnet is let in.
- Changing notifications. Each backend notifies as it does today, and that's the "Notifications from every backend over
  Web Push" card.
- The page opening while its backend is down, running a backend on Linux, refusing a repo that's already on another
  backend, and a web server of its own for the page's files.

## Design

### Docs, first

Before any code, the implementer rewords the docs for the whole target. Each later phase is marked **Planned** under the
name of its card: Several backends in one page, Notifications from every backend over Web Push, The app opens with its
backend down, and Run a backend on Linux.

- **CONCEPT.md.**
  - The opening paragraph and Goal 2 say the one page spans backends on the machines you work on.
  - A new **Backend** key concept: the hive running on one machine, which owns its projects, cards, sessions,
    worktrees, database, usage reads and notifications. No backend is a master. The page talks to one backend at a
    time, set in Settings, and several at once are Planned.
  - The Page: Settings gains the Backend group, and From your phone says the page can point at another backend.
  - Out of Scope for Now drops "Sessions on other machines", which the Backend concept and its Planned phases replace.
- **ARCHITECTURE.md.**
  - The Overview says a backend runs on each machine and the page talks to one of them. The diagram gets a note to
    match.
  - A new short **Backends** section: what each backend owns, the base from `hive.backend`, the cross-origin rule, and
    the Planned phases.
  - The Network and devices row and the Tech Stack's Hosting row say a page from another hive on the tailnet is let in.
  - Risk 7 says that a page served on the hive's port by any machine on the tailnet gets full access through your
    browser, even where Tailscale's access controls keep that machine itself out.
- **`docs/architecture/api.md`** describes the guard's new Origin rule and the CORS headers, and
  **`docs/architecture/frontend.md`** gets a paragraph on `api/backend.ts` and the line in the header.
- A changelog entry, `docs/changelog/2026-12-19-page-talks-to-another-backend.md`.

### The base

`packages/frontend/src/api/backend.ts` is new. It reads its inputs once, at module load:

- `BACKEND_KEY = "hive.backend"`, a lowercase host name, in `localStorage` like `hive.theme`.
- `BACKEND: { kind: "own" } | { kind: "other"; name; origin }`. It's `own` when any of these holds:
  - the page isn't served over `https:`;
  - the page's host is an IP address;
  - nothing is stored, or what's stored is unreadable or no longer a valid name;
  - the stored name equals the page's own host.

  Otherwise `origin` is `https://<name>` plus `:<location.port>` when the page has a port.
- `API_BASE`: `"/api"`, or `` `${origin}/api` ``.
- `tailnetName(input, pageHost)`, which is pure. It trims and lowercases the input, takes the host out of a pasted URL,
  and gives a single label the page's suffix (the page's host minus its first label). It returns the name, or why not:
  "Give a machine on this tailnet: studio, or studio.<suffix>."

What moves onto the base:

- `request()` in `api/client.ts`.
- `mockupHref`, `imageUrl` and `CERTIFICATE_HREF`.
- The `EventSource` in `api/events.ts`.
- `appLink` (`components/appLink.ts`), which takes the backend's host instead of `window.location.hostname` for a
  device's Try it link.

`DeviceProvider` takes a failed read as `device` while `BACKEND` is `other`, since that backend always classifies the
page as a device. The page's own files (`index.html`, `sw.js`, the icons) still come from the page's own origin.

### Settings → Backend

A new first group, **Backend**, described as "Which hive this page talks to. Kept in this browser."

- **On a page that can point elsewhere** (`https:` at a name): a `TextField` labelled "Tailscale name", with the
  placeholder `studio, or studio.<suffix>`, and **Save** in a form, so Enter saves. A name that `tailnetName` refuses
  shows its reason under the field, and nothing is stored. A valid name is stored and the page reloads at Home. An
  empty field, or the page's own name, removes the key. While another backend is set, **Use this page's own backend**
  sits beside Save. The note under the field reads "Empty: the backend that served this page, <page host>."
- **On a page that can't** (localhost or an IP): there's no field. The group reads "This page always talks to the
  backend that served it. To use another backend, open the hive at <address>." The address comes from
  `GET /api/devices`, as Other devices shows it, and is a link. Without a Tailscale name, the last sentence reads "…,
  start Tailscale on this Mac and open the hive at its Tailscale name."
- While another backend is set, the Notifications and Other devices groups say "Saved in the backend at <name>."
  instead of "Saved in the hive."

### The line under the header

`components/backendReach.ts` holds `{ reach: "checking" | "ok" | "unreachable", version: string | null }` and only runs
while `BACKEND` is `other`. It reads `GET /api/health` at load and on every stream open. It counts as `unreachable` when
the last health read failed without an answer, or when the stream has been down for 10 s. A `request()` that fails
without an answer starts a health read, so one dropped request on a phone doesn't count as unreachable on its own.

`components/BackendLine.tsx` sits in `Header` under its bar. `Header` already measures itself into `--header-height`,
so the offsets below it follow. It shows one of:

- **Unreachable:** "Can't reach the backend at studio.tail4a2b.ts.net." A second, quieter line follows: "It may be off,
  off your tailnet, on a version from before this one, or using a certificate this device doesn't trust." Then **Open
  it**, a link to the backend's origin in a new tab, where the browser shows its certificate warning or the hive itself,
  and **Use this page's own backend**.
- **Another version:** "The backend at <name> runs <its version>, and this page <APP_VERSION>. Some things may not work
  until both run the same version." Then Use this page's own backend. The versions are compared as exact strings.

A backend from before this card sends no CORS headers, so the browser hides its answers and it reads as unreachable.
The second line's wording covers that case.

### The guard and CORS

`GuardOptions` gains `tailnet: () => string | null`. It's the hive's own Tailscale name without its first label, taken
from `snapshot().tailscaleName`, and null without one. In `classify` step 2, a device's Origin passes when it's:

- `https://` plus one of the hive's own Hosts, as before;
- `null` on a read of a mockup file, as before;
- new: `https://<label>.<tailnet>:<hivePort>`, where `<label>` is one DNS label (`[a-z0-9-]+`), and only while `tailnet`
  is known.

An Origin with no port, another port (a Try it app at port + 1000), an IP or another tailnet is still refused with
"Requests from other sites are refused." The localhost branch doesn't change.

A passing cross-origin Origin comes back as `{ client, corsOrigin }`. The `guard` middleware then sets
`Access-Control-Allow-Origin: <origin>`, and sets `Vary: Origin` on every device response. It answers a preflight
(`OPTIONS` with `Access-Control-Request-Method`) itself with a 204, before the JSON-body rule and the routes. That
answer carries:

- `Access-Control-Allow-Methods: GET, HEAD, POST, PUT, PATCH, DELETE`;
- `Access-Control-Allow-Headers: Content-Type`;
- `Access-Control-Max-Age: 600`;
- `Access-Control-Allow-Private-Network: true`, when the request asks for it.

The mockup route's own `Access-Control-Allow-Origin: *` still wins on its files. `X-Frame-Options: DENY` and
`frame-ancestors 'none'` stay as they are. A mockup's iframe still works across origins, because its route already takes
both off.

### Notifications left as they are

While the page points at another backend:

- `syncSubscription` doesn't run, and Your iPhone offers no Turn on notifications. In their place, a note reads "This
  app takes notifications from the backend that serves it, <page host>." Your iPhone's status and Send a test
  notification still show the other backend's state.
- Presence posts, and the stream's `?tab=`, go to the backend the page points at, so that backend's Stay quiet counts
  the app as in front, and the page's own backend no longer does.
- A notification from the page's own backend still opens `/`, which shows the backend the page points at. That's a
  known gap until the Web Push card.
- The presence post on going hidden is a `keepalive` fetch that now needs a preflight, and some browsers drop that. The
  60 s freshness on the backend covers it.

## Open questions

- **Q:** Should the header name the backend while it isn't the page's own? **Default:** yes. Its machine name (the
  first label) goes beside the version in the header, and in ☰'s sheet on the phone, so you always know which hive you
  press Land on main in.
- **Q:** When one tab changes the backend, should other open tabs of the same page follow? **Default:** no. They keep
  the backend they loaded with until they're reloaded, so no tab switches hives under an unsent reply.
- **Q:** Should the version line also show for the page's own backend, as in a stale tab after the hive was rebuilt?
  **Default:** no. Under `npm run dev` the `-dirty` suffix would show it constantly. It shows only for another backend.

## Alternatives considered

- **The page's own backend proxies `/api` to the other one.** That needs no CORS, but it makes the page's own backend a
  master that has to be up, which is the opposite of the target.
- **Allow Origins from Tailscale's peer list instead of the tailnet suffix.** That means parsing `Peer` on every read,
  and the person chose any hive on the tailnet, with nothing to set up.
- **An opt-in switch on each backend, off to start, to let other hives' pages in.** The person kept the tailnet-wide
  rule with nothing to set up, and the risk is written down in Risk 7 instead.
- **Spell out a two-machine setup on the card's branch and port in How to verify.** The person chose to try the
  cross-machine bullets after landing instead.
- **An optional port in the Backend field, with the guard accepting any port.** Rejected: it widens the guard, and the
  person chose to try the cross-machine bullets after landing.
- **Read `/api/health` at the new address before saving.** The header line already makes a wrong address a one-press
  fix, so the extra round trip and its "save anyway" path don't earn their place.
- **Swap the base live, without a reload.** Module caches (icon catalog, project lists), the one `EventSource` and every
  open card id belong to one backend. A reload clears them all at once.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead first rewords CONCEPT.md, ARCHITECTURE.md, `api.md` and
  `frontend.md`, and writes the changelog entry. Then it builds the guard and CORS change in `security.ts` and `app.ts`
  itself. That's the security surface, and the `(diverges)` Origin rule has to be read exactly. Once the docs are in, one
  subagent builds the page side, in parallel with the guard work: `api/backend.ts`, the client, events, `appLink`, the
  Backend group in Settings, `BackendLine` in `Header`, and the push gating in `phonePush.ts` and `YourIphonePanel`.
  The backend and frontend files are disjoint.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The page side follows the settled rules above and the design principles.
  The guard carries the risk.
