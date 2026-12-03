# Mobile portrait version, from your phone

The hive answers only `127.0.0.1` today, and its page is built for a Mac window, so nothing that waits for you can be
handled away from the desk. This card opens the hive to Tailscale, and to nothing else beyond localhost, on its usual
port, over HTTPS with the hive's own certificate. There's no pairing: your tailnet decides who gets in. A page that fits
a phone held upright covers Home, the card page in every lane, New idea and project chats, and the rest of the pages
are fitted to its width. The Mac's own page stays plain HTTP on localhost, and the desktop layout doesn't change above
the phone breakpoint. The look is the approved mockup, `docs/mockups/mobile-version-255764/index.html`.

## Outcome

**What you get:**

- The hive on your phone over Tailscale, at `https://<the Mac's Tailscale name>:4317`, with no pairing. A device
  that isn't on your tailnet can't reach it, one on the same Wi-Fi included.
- Settings has a new **Other devices** panel: the Tailscale address with a QR code, and how to trust the certificate
  once.
- On a phone held upright, Home, the card page in every lane (two tabs and a dock at the bottom), New idea and project
  chats are designed for the phone. The Board and the other pages fit the width.
- A card's running app in Try it opens from the phone too, over Tailscale and HTTPS.

**How to verify:**

- From the phone on Tailscale, open the address Settings shows. After the certificate warning, passed once, the phone
  lands on Home with no pairing, and `http://` gets only a redirect to `https://`. Install the certificate from
  Settings on the phone: its fingerprint matches the one on the Mac.
- From a device on the same Wi-Fi with Tailscale off, `https://<the Mac's Wi-Fi address>:4317` doesn't connect, and
  neither does a running Try it app's port + 1000.
- On the phone, held upright: answer a question on Home, say Good on a Mockup card and open its mockup (with its
  fonts and scripts working), talk in Refine
  with the keyboard open (the dock stays above it), and Send back and open the app in Try it. No page scrolls
  sideways.
- On the Mac, `http://localhost:4317` works as today, and a window wider than 40rem looks as it does today.
  With the phone's hive page open in front, a card that needs you still notifies on the Mac.

## Key decisions

- **One port, two protocols, on loopback and Tailscale only** (new). The hive always listens on its port at loopback
  and at Tailscale's own addresses on the Mac, never at a local-network or public address. It listens again whenever
  those change, with no switch. It reads each connection's first byte: a TLS handshake (`0x16`) goes to an HTTPS
  server, anything else to plain HTTP, and both servers run the same Express app. So the Mac keeps
  `http://localhost:4317`, and devices use `https://…:4317`, on one port.
- **The Mac's own page is a loopback socket with a localhost Host** (extends `localOnly`). Anything else is a
  device: it comes over Tailscale and must be HTTPS. The Host and Origin allowlists grow from
  `localhost`/`127.0.0.1` to the names in the hive's certificate. The JSON-body rule stays as it is, and so does the
  `Origin: null` mockup exception, for a device as for the Mac.
- **The hive's own certificate authority, limited by name constraints** (new). A root, "Claude Hive", is made once
  in `<data dir>/tls/`. The phone trusts it once: you pass Safari's warning once, install the root from Settings'
  Other devices on the phone, and compare its fingerprint with the one the Mac's Settings shows before you trust it.
  The server certificate it signs is made again whenever the Mac's Tailscale addresses or name change, with no new
  trust. The root only vouches for `.ts.net` names and Tailscale's own address ranges, nothing on the local network,
  so a leaked key can't be used against sites outside those on the phone. It's made with macOS's `/usr/bin/openssl` through `execFile`, as git and
  terminal-notifier are run, with no npm dependency.
- **No pairing: your tailnet decides who gets in** (diverges from the brief, which asked for a pairing code). Since
  the hive opens only to localhost and Tailscale, any device Tailscale lets reach the Mac on these ports gets the
  hive's full access, with no code, cookie or token. Tailscale already checks who each device is, so a first visit
  can't be taken over on the way, as one over local Wi-Fi could. Who's on your tailnet, and which of its devices may
  reach the Mac, is set in Tailscale.
- **Try it apps are reached through a device proxy on the app's port + 1000** (new; the mockup shows the app's own
  port). When the hive starts a card's app process on port P, it also listens at P + 1000 (6200–6999), on the same
  Tailscale addresses as its own port, over TLS with the same certificate, and forwards to `localhost:P`. It never
  binds a port the app might also bind.
- **Only the Mac's page counts for Stay quiet and for notification links** (extends). `POST /api/presence` and the
  event stream's `?tab=` are ignored for a device, so `pageOrigin` and `Presence` only ever hear the Mac.
- **The phone layout is a width breakpoint, and touch is an input check** (new). The phone layout applies at
  `max-width: 40rem`: CSS media queries in each module, written out like today's `60rem` ones, plus a `usePhone()` hook
  for structure (tabs, sheets, the dock). Touch is `useTouch()`, `(hover: none) and (pointer: coarse)`: Enter makes a
  new line, the reply box doesn't take the cursor on arrival, and nothing is shown only on hover. A narrow Mac window
  gets the phone layout and keeps its keys.
- **Bottom sheets on `<dialog>`, and the viewport height as a measured length** (new; extends DESIGN-PRINCIPLES'
  measured-length rule). `components/ui/Sheet.tsx` uses `showModal()`, which brings the focus trap, Esc and an inert
  page with it. The phone shell's height is `window.visualViewport.height`, written as `--viewport-height` with
  `style.setProperty`, so the dock sits right above the keyboard on iOS. The QR code comes from `uqr` (new frontend
  dependency, tiny, no dependencies), drawn as SVG cells in token colors.

## Goals

- Keep cards moving from the phone: answer, say Good, Review, Sign off, talk, add ideas, try the app.
- Nothing off the Mac in the clear, and nothing of the hive for a device outside your tailnet.
- The Mac's own page and the desktop layout unchanged.

## Non-goals

- A native app or a separate site, notifications on the phone, setting up Tailscale, and a certificate from a public
  authority.
- Reaching the hive over Wi-Fi or any other network without Tailscale.
- Landscape and tablet layouts. A phone design for the Board, Tokens, Sessions, History, Usage, Settings, Projects or
  Role prompts: they're fitted to the width only.
- The Vite dev server (5173) for devices: it stays on localhost, and a phone uses the built page on the hive's port.
- Several users: every device your tailnet lets reach the Mac is treated as yours, with the same full access as the
  Mac's page.
- Clicking or selecting in the mockup or the spec to comment. You comment by replying in the chat, on the phone as on
  the Mac today.

## Design

### Listening: one port, HTTP for the Mac, HTTPS for devices

`server.ts` listens on its port at `127.0.0.1` and `::1`, and at each address in the address set (see Certificates):
Tailscale's own addresses, never `::`, `0.0.0.0`, a local-network or a public address. It still probes `127.0.0.1` at
startup, as today. Each listener is a `net.Server` whose connection handler peeks the first byte and hands the socket
to an `http.Server` or an `https.Server` built from the same app (`net/listener.ts`).

- **When the set changes,** a new address gets a listener and a gone one's listener is closed. So the hive never
  listens on the local network, on home, café or office Wi-Fi alike, and never on a public address.
- **Tailscale not running** leaves the set empty: the hive answers only the Mac, and Settings says so.
- **An address that can't be listened on** is logged, and Settings names it. The Mac's page carries on.
- **Slow and crowded connections:** a socket that sends nothing is closed after 10 s, Node's header and request time
  limits run on both servers, and connections from the set's addresses are capped at 256.
- **With the macOS firewall on,** the first start asks to let node accept incoming connections. The panel's steps say
  so.

 Plain HTTP from a socket that isn't loopback, or with a Host that isn't local, gets a bodyless
`308` to `https://<host><path>` and nothing else. A TLS handshake while the hive has no certificate (openssl failed)
is closed. The Mac's page and everything else keep working, and Settings says why devices can't connect.

### Who's asking: the guard

`localOnly` becomes `guard` in `security.ts`. It sets `res.locals.client` to `{ kind: "mac" }` or
`{ kind: "device" }`:

1. **The Mac:** the socket's remote address is loopback (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`), and the Host is
   `localhost` or `127.0.0.1` on one of `ports`. The Origin rules are today's.
2. **Otherwise it's a device, and the request must be TLS.** The Host must be one of the certificate's names on the
   hive's port, and the Origin (when sent) `https://` plus such a Host, or `null` for a mockup read as on the Mac.
   Nothing else is asked of it: there's no pairing.

Around those steps:

- **The Mac is never a request that carries `x-hive-device-proxy`,** which the Try it proxy adds to everything it
  forwards, so an app that relays to the hive on loopback can't pass a device off as the Mac.
- **Every response but a mockup file's forbids framing** (`X-Frame-Options: DENY`, `frame-ancestors 'none'`), so no
  page, a Try it app's or another tailnet node's included, can clickjack Land on main. Mockup files keep their sandbox
  CSP, and may be framed as before.

`GET /api/device` answers `{ kind: "mac" }` or `{ kind: "device" }`, so the page knows where it runs.

### Certificates

`tls/` holds `ca.key`, `ca.crt`, `server.key` and `server.crt` under `dirname(HIVE_DB)/tls/`, keys at mode 0600, so a
test hive with its own database has its own root.

- **The root:** EC P-256, 10 years, CN "Claude Hive", `basicConstraints CA:true, pathlen:0`, EKU `serverAuth`. Its
  critical `nameConstraints` permit DNS `ts.net`, IP 100.64/10 and fd7a:115c:a1e0::/48 (Tailscale's ranges), and
  only the mail subtree `.invalid`, so it vouches for nothing on the local network, no mail address and no sub-CA.
  It's made once, the first time the hive starts without one, and again when the root on disk isn't one the hive made
  (other constraints, the earlier build's wider ones included, or a key that doesn't match). The `tls/` folder must be
  the user's.
- **What a leaked key could still do:** `ts.net` covers every tailnet's names and Tailscale Funnel's public sites, so
  a leaked `ca.key` could vouch for those to the phone too. Narrowing it to the tailnet's own name was left out: the
  root would have to be made and trusted again whenever that name appears or changes. The key is the user's own file,
  and whatever can read it can already run commands on the Mac.
- **The server certificate:** EC P-256, 730 days (iOS refuses more than 825), EKU `serverAuth`, and a SAN for every
  name in the current address set. It's made again when the set gains a name or less than 30 days are left, with the
  current set's names only, and swapped in with `setSecureContext()` with no restart.
- **The address set** (`net/addresses.ts`): Tailscale's own addresses on the Mac (`Self.TailscaleIPs`, in 100.64/10
  and fd7a:115c:a1e0::/48, matched against `os.networkInterfaces()`) and its name (`Self.DNSName`), from
  `tailscale status --json`, the CLI on PATH or inside `/Applications/Tailscale.app`. Local-network addresses and the
  Mac's `.local` name aren't in it. It's read at startup and every minute. A change updates the guard's allowlists
  and sends `devices.updated`. A name leaves the set only when a read succeeds and no longer finds it: a failed or
  timed-out read keeps the last names, so a blip never refuses a phone in use.
- `GET /api/certificate` serves the root as DER, `application/x-x509-ca-cert`, which iOS installs as a profile and
  Android as a CA certificate.
- **The first trust is a click-through you check.** The phone's first visit meets Safari's certificate warning, and you
  pass it once. Settings' Other devices on the phone offers Install the certificate, which downloads the root. That
  connection runs over Tailscale, which already checks that the other end is your Mac. Before you turn on full trust,
  you compare the root's SHA-256 fingerprint, which iOS shows in the profile's details, with the one in the Mac's
  Settings.

### Try it apps from a device

`preview/proxy.ts` (new): when `ProcessApps` starts a process with a port P, the hive listens at P + 1000 with an
`https.Server` on the shared secure context, and closes it when the process stops. It listens on the address set's
addresses only, as the hive's own port does, and follows the set's changes.

- **Who gets in:** any device that reaches it over Tailscale, as for the hive's own port.
- **Forwarding:** to `localhost:P` (both IPv4 and IPv6 tried, as in `2026-11-28-loopback-app-links`). Host is set to
  `localhost:P`, and Origin and Referer are rewritten only when they name the device's own address and port, so the
  app's own host and CSRF checks (Vite's allowed hosts, framework origin checks) see what they see on the Mac. A
  `Location` pointing at `localhost:P` is rewritten back, and `x-hive-device-proxy: 1` is added. WebSocket upgrades
  are piped, so HMR can work.
- **What comes back:** no `Clear-Site-Data`, upgrade answers included. A status the browser can't be sent is a 502,
  and the hive keeps running.
- **What the page sees:** each app process gains `devicePort: number | null`. It's null with a reason when P + 1000
  is taken on the Mac, also by a program that holds it on all addresses: "Can't open from other devices: port 6213
  is taken on the Mac."
- **`appLink(process)`** (`components/appLink.ts`): on the Mac it's today's link. On a device it's
  `https://${location.hostname}:${devicePort}` plus the path. Try it's panel and Home's Try it entry both use it.
- **Known gap:** an app whose page calls another of its ports at an absolute `localhost` address reaches the phone
  itself. Only the hive's own relative links, and apps that proxy their API, work.

### The phone layout

All of it is in the approved mockup, which is the visual reference. `usePhone()` and `useTouch()` live in
`components/phone.ts`, read live through `matchMedia` like `useReducedMotion()`. New tokens come from the mockup's
block (`--phone-gutter`, `--shadow-dock`, `--shadow-sheet`, `--color-scrim`, the grabber size), plus a
16px input size on the phone so iOS doesn't zoom into a field. `index.html`'s viewport meta gains `viewport-fit=cover`,
and the dock and sheets pad by `env(safe-area-inset-bottom)`. Every control on the phone is at least `--target-min`
tall. A sheet slides up, and under Reduce motion it appears without sliding.

- **Header:** the mark and name, Home with its count, **New idea** and ☰. ☰ opens a sheet with Board, Projects shown
  (the filter, opening in place), the usage meter's rows, then Projects, Role prompts, Settings and the version.
- **Home:** each entry reads in full, its buttons fill the width, and questions are answered in place (`PendingCard`,
  as today). **In progress** comes under the entries, with each project's Chat and Ideas and its mini tiles. Between
  40rem and 60rem it stays hidden, as today. Its headings have no grip on the phone: projects are moved on a wide
  window.
- **New idea:** a full-height sheet with Project, Title, Idea, Waits for, Add and Add & start.
- **Card page:**
  - **The band:** the project and the card's ☰, then the title, wrapping, then the thin lane strip with the lane's
    name as a button and the badge. The name opens a Lanes sheet: finished lanes open their look-back, and the
    current one closes the sheet. The card's ☰ sheet starts with the project, branch and path (the title's hover card
    on a wide window), then History, Sessions, Tokens and Delete card. The band scrolls away.
  - **The tabs** stay at the top: the left panel's title and the right column's ("Product owner | Brief",
    "Spec writer | Spec", "Your call | Try it", "Developer | Build"). A dot on the chat tab says a question waits
    there. The card opens on the chat tab, and a lane change goes back to it. A look-back has the tabs and no dock.
  - **The dock** sits at the bottom on both tabs, and holds the lane's actions once. In Refine, Mockup and Spec it's
    the chat's footer: the turn status line, the Send row's actions, the reply box, Send or Stop. In Try it it's
    `TryItFeedback`. In Plan, Build, Check, Ship and Ideas it's the lane bar's actions, and it isn't drawn when there
    are none. On the phone the right column draws no lane bar. Spec's review state stays at the top of the Spec tab.
    While the dock's text box has focus, the dock folds to the box with Send. The greyed reason line stays under it.
  - Panels stack inside their tab. The Mockup tab's **Open the mockup ↗** fills the width and opens in a new tab
    through the same address. Code blocks and tables scroll inside their own box.
- **Project chat:** the chat list folds into the title. Tapping it opens a Chats sheet with New chat, and + starts one
  as well. Make it an idea and Make it phases sit under the log, and their forms open as full-height sheets. The reply
  box is the dock.
- **Board:** By project only, one panel under another, tiles two across, with no Compact switch. By lane is greyed
  with "By lane needs a wider window."
- **Fitted pages:** Ideas, History, Sessions, Tokens, Usage, Settings, Projects and Role prompts take one column.
  Nothing overlaps, the page never scrolls sideways, and a wide table scrolls inside its own box.
- **Touch:** text that's cut off with a `title` on a wide window wraps on the phone, the card title's details live in
  the card's ☰, and greyed buttons keep their visible reason line. With `useTouch()`, `TextBox`'s Enter makes a new
  line, and `useFocusOnArrival` does nothing, so opening a card doesn't throw up the keyboard.

### Settings

`components/settings/DevicesPanel.tsx`, live on `devices.updated`, reads `GET /api/devices`: the addresses, the
certificate, and the addresses the hive couldn't listen on. The panel is as the mockup draws it, without its pairing
parts, and the same on the Mac and on a device:

- **Open the hive on your phone:** the Tailscale address with Copy (its name, else its IP), its QR code, and the note
  that this Mac's page stays on `http://localhost`. Without Tailscale running, it says the hive answers only this Mac.
- **Trust the certificate once:** the mockup's steps, with Install the certificate taken from this panel on the phone,
  and one more before full trust: compare the fingerprint. Then the root's SHA-256 fingerprint, when the certificate
  was made and until when it's valid, or why it couldn't be made. It also names any address the hive couldn't listen
  on, and says the macOS firewall may ask once.

Stay quiet's line adds "Only this Mac's page counts."

### Docs

CONCEPT's Out of Scope drops "Access from other devices", and The Page gains Other devices: the hive over Tailscale,
with no pairing, and the panel in Settings. ARCHITECTURE changes in these places:

- Hosting in Tech Stack, and the server comment.
- The guard, under API.
- `net/` and `tls/` in Project Structure.
- The new routes.
- The device proxy in Preview Service.

DESIGN-PRINCIPLES gains a **Phone** section: the breakpoint, the two hooks, sheets, the dock, 16px inputs, and touch
keys, which change the Keys section's Enter and arrival rules on touch. There's also a changelog entry,
`mobile-portrait-version`.

## Alternatives considered

- **The app's own port on the Mac's other addresses** (the mockup's `:5213`). Rejected: an app that binds all
  addresses would then clash with the hive, and could fail to start.
- **A self-signed server certificate with no root.** Rejected: every new Tailscale address or name would need trusting
  again on the phone.
- **A second port for HTTPS.** Rejected: two addresses to remember, and the mockup shows one port. Reading the first
  byte is a few lines.
- **Pairing with a one-time code from the Mac, a device cookie and mockup keys** (built first). Rejected by you after
  the build: the hive opens only to localhost and Tailscale, so your tailnet decides who gets in, and a first pairing
  over local Wi-Fi could have been taken over on the way.
- **Private local-network addresses as well as Tailscale** (built first). Rejected by you: the hive opens only to
  localhost and Tailscale, and café, hotel and office Wi-Fi hand out the same private ranges as home.
- **The root over plain HTTP, with no warning page.** Rejected by you: the fetch would be just as unchecked, and the
  fingerprint check covers both.
- **The root sent from the Mac by AirDrop, never over the network.** Rejected by you: an extra step for the one-time
  setup, when the fingerprint check catches a swapped root.
- **Listening on every address, public ones included.** Rejected by you: a café's Wi-Fi or a global IPv6 address
  would reach the hive and the proxy.
- **A switch in Other devices, off until you turn it on** (alone, or with private addresses only). Rejected by you:
  the hive opens only to Tailscale, with nothing to turn on.
- **A certificate library (`@peculiar/x509`, `node-forge`).** Rejected: macOS ships openssl, and the hive already runs
  system tools through `execFile`.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 3 chunks.** The lead (Opus 5.5) builds the network core: the listener in
  `server.ts` and `net/`, `security.ts`, `tls/`, the presence fix. It settles `GET /api/device`, `/api/devices` and
  `devicePort`. Then, in parallel:
  - the device proxy `preview/proxy.ts` (Sonnet 5.5);
  - the phone shell and card page (Opus 5.5, since it interprets the new layout calls): `phone.ts`, `ui/Sheet.tsx`,
    `Header`, `HeaderMenu`, `CardBand`, `CardMenu`, and the tabs and dock in `Card.tsx`, `Chat.tsx` and
    `TryItFeedback.tsx`.
- **Then (Sonnet 5.5)**, once the Sheet and hooks exist: Settings' `DevicesPanel`, Home, New idea, project chat, the
  Board and the fitted pages.
- **An adversarial pass on the network half before Check.** Finders attack the guard, the listener and the proxy:
  DNS rebinding, cross-site requests, reaching the hive off Tailscale, plain-HTTP leaks. Each finding is then verified.
  A hole here is remote command execution on the Mac.

## Amendments

- 2026-12-02: Pairing says why misses count per code, not per address. Anyone can use a code up, but counting per address would let many IPv6 addresses guess it.
- 2026-12-02: Pairing records that the device cookie reaches other HTTPS services on the Mac's name or address. Cookies ignore ports, and the event stream can't send a header token.
- 2026-12-02: The root's hardening as built (pathlen:0, EKU serverAuth, mail subtree .invalid, a foreign root made again), Tailscale's range only for its own addresses, and what a leaked key could still do under ts.net. The spec named only the DNS and IP constraints, and overstated what they keep a leaked key from.
- 2026-12-02: The guard, the listener and the Try it proxy record the hardening the adversarial pass added: the proxy header the Mac never carries, apiGate's second check, no framing but of mockup files, connection limits, and the proxy's answer filters. Built and tested, so Check shouldn't flag them as extra.
- 2026-12-02: No pairing: the pairing code, the device cookie, the Device table, the Pair page, mockup keys, Unpair, apiGate's second check and the Mac-only device routes are gone, and any device that reaches the hive over Tailscale gets in. You decided it: the hive opens only to localhost and Tailscale, where a first visit can't be taken over on the way as one over local Wi-Fi could.
- 2026-12-02: The hive and the Try it proxy listen on loopback and Tailscale's own addresses only; local-network addresses and the Mac's .local name are out of the address set, and the Outcome's checks say so. Your answer opens only localhost and Tailscale.
- 2026-12-02: The root is installed from Settings' Other devices on the phone, over Tailscale, instead of from the pairing page. The pairing page is gone.
- 2026-12-02: Settings' Other devices shows the Tailscale address, the certificate and the listen problems, the same on the Mac and on a device; Pair a device and Paired devices are gone. Nothing in it needs the Mac any more.
- 2026-12-02: The open questions about pairing (a separate pairing page, pairings expiring, pairing per address) are gone. Without pairing they have nothing to decide.
- 2026-12-02: The root vouches only for `ts.net` and Tailscale's ranges (100.64/10, fd7a:115c:a1e0::/48), no longer for `local` or the local network's private ranges, and a root with the earlier wider constraints is made again. Your Try it words, localhost and Tailscale and nothing else, and the hive no longer answers anywhere else.
