# Architecture — API

```
GET    /api/board                         Projects × lanes with their cards
POST   /api/cards                         New idea { projectId, title, text, chatId?, start?, id?, waitsFor? }; start: add, then Start's move, and a failed start answers 200 with the card in Ideas and its moveError; id: the page's own UUID for the card, so a lost answer can be looked up (409 when a card has it); an add from a chat whose form waits on a card is refused with 409; waitsFor: the card it waits for, refused with 409 when gone, in another project, in Done or in the idea's chain, and refused together with start
PATCH  /api/cards/:id                     Edit an idea { title, text, waitsFor? }, only in Ideas; waitsFor left out keeps the link, null clears it, and the current card is never refused
POST   /api/cards/:id/move                Drag { lane }
POST   /api/cards/:id/park                Park: send the card back to Ideas from Refine through Try it; answers the card's summary
DELETE /api/cards/:id?also=              Delete the card to the bin, with the ideas that wait for it: also names them, comma-separated, and must match the chain or it's 409; answers { entry: BinEntry }. Every /api/cards/:id route answers 404 "This card is in the bin." for a card on its way there or in it
GET    /api/bin                           The bin's entries, newest first: BinEntry { card { id, projectId, title, lane, branch }, binnedAt, goesAt, stopped, ideas }
POST   /api/bin/:id/restore               Restore an entry and its ideas: { restored: CardSummary[] }; 404 "It's gone for good.", 409 "Restore “B” first: this idea waits for it."
DELETE /api/bin/:id                       Delete an entry for good, as the hour does: { left }
DELETE /api/bin                           Empty the bin: every entry for good, each left line named by its card: { left }
GET    /api/cards/:id                     The card with every lane's history
GET    /api/cards/:id/sessions            Every session the card ran, oldest first, with its transcript's state and title
GET    /api/cards/:id/sessions/:sessionId One session's feed, built from its Claude Code transcript; another card's session is a 404
GET    /api/cards/:id/tokens              What the card's sessions and subagents used: its lanes in board order, each visit a round, each with its rows
GET    /api/cards/:id/visits              The card's lane history: every visit oldest first, with its times, what sent it back, its sessions, its chat and what it produced
POST   /api/cards/:id/messages            Chat in the current lane { text }
POST   /api/cards/:id/comments            Comment { on: spec | mockup, anchor, text }
POST   /api/cards/:id/good                Leave Refine { skipMockup? } or Mockup { keep }
GET    /api/cards/:id/mockup/<path>       A file of the card's mockup folder, sandboxed and never cached
POST   /api/cards/:id/keep-mockup         Commit a mockup you didn't keep, while the card is in Spec
POST   /api/cards/:id/review              Start the blind review of the spec { signoff? }
POST   /api/cards/:id/signoff             Leave Spec (refused unless the review is fresh); takes no options: a body that carries `pause` is 400 "Reload the page: pausing is now the Pause before the planner switch."
PUT    /api/cards/:id/pause-before-planner  Set the switch { on } on a card in Spec: 400 "on must be true or false." for anything but a boolean, 409 "Pause before the planner is set in Spec." outside Spec; sends `card.updated`, answers the card's summary
POST   /api/cards/:id/resume              Resume a paused card in Plan: the planner starts
POST   /api/cards/:id/back-to-spec        Send a paused card, a blocked plan or build, a Check stopped by a severe verdict, or a failed Send back pick, back to Spec
POST   /api/cards/:id/back-to-build       One more Check round for a card Check stopped, or a failed Send back pick to Build
POST   /api/cards/:id/move-on             Move a card Check stopped, couldn't review, or couldn't judge, on to Try it, or Ship for a card that skips Try it
POST   /api/cards/:id/versions/:v/pick    Pick a mockup version
POST   /api/cards/:id/feedback            Send back { text, lane? }: without a lane the keeper reads it and the card goes to Build or Spec; text is required
DELETE /api/cards/:id/send-back           Edit: clear your stored Send back words after a failed pick
POST   /api/cards/:id/stop                Stop the running turn, or end a wait for Claude's API as a stopped turn
POST   /api/cards/:id/retry               Send a failed turn's message again
POST   /api/cards/:id/accept              Accept in Try it { land?, discard? }: land true is Accept & land on main, which answers once the card lands or is queued; discard, only with land, throws away the worktree's uncommitted work first
GET    /api/cards/:id/ship                What Land on main would do now, for a card in Try it or Ship
POST   /api/cards/:id/land                Land on main { discard? }: answers once the card lands or is queued
POST   /api/cards/:id/leave-queue         Take a queued card out of its project's Land on main queue
POST   /api/cards/:id/back-to-tryit       Out of Ship, until Ship is built
POST   /api/cards/:id/setup               Set up the worktree (again)
POST   /api/cards/:id/seed                Prepare test data again: the seeder runs again in Try it, after seederPlan()
POST   /api/cards/:id/app/start           Start the card's app in Try it · /app/stop · /app/restart
GET    /api/for-you                       Everything waiting for you, each with its lane actions and, in Try it, its app, and in Mockup, its mockup, and in Refine and Spec, what you get
GET    /api/roles                         Every role: its file and its one-line description, and what its sessions get beyond it
GET    /api/stats                         The Stats view { weeks, cells, starts }: a cell per project and week with any figure, of what every role cost (`roles`, the spec writer's riders split by turn label) and what the four check roles cost and caught, every card outside the bin, every start; worked out from the rows on every GET, no table, no cache, no event
POST   /api/for-you/:itemId               Answer { answers, signoff? }, approve, decide, or chat about { chat }
GET    /api/projects/:id/chats            The project's chats, newest first
POST   /api/projects/:id/chats            New chat with its first message { text }
GET    /api/chats/:id                     One chat, with its messages, question and draft
POST   /api/chats/:id/messages            Chat { text }
POST   /api/chats/:id/answer              Answer the chat's question { itemId, answers }, or chat about it { itemId, chat }
POST   /api/chats/:id/stop                Stop the chat's turn
POST   /api/chats/:id/draft               Make it an idea, or Make it phases with { kind: "phases" }: start the draft turn
POST   /api/chats/:id/phases              Make it phases' Add { phases, waitsFor?, start? }: every phase an idea in one transaction, each waiting for the one before; { cards }
DELETE /api/chats/:id/draft               Close the draft
DELETE /api/chats/:id                     Delete the chat; ideas made from it keep their copy
POST   /api/images                        Upload a pasted image { data } in base64 as a pending image; { id }. Its own 6 MB JSON parser, mounted before the global 1 MB one; 400 when data isn't base64, 413 over 3.75 MiB, 415 "Only PNG, JPEG, GIF and WebP images go in." for anything else, read from the bytes
GET    /api/images/:id                    The image's bytes with its media type, `X-Content-Type-Options: nosniff` and `Cache-Control: private, max-age=31536000, immutable`; 404 for an unknown id or one whose card or chat is gone. No DELETE: a tray's ✕ only drops it from the box, and the sweep deletes it
GET    /api/lanes/:lane/history           A lane across all cards
GET    /api/projects/:id/rulebook        The project's rulebook from its base, read again first: { path, blob, groups, unread, changed }
PUT    /api/projects/:id/rulebook        Save { groups, seen, over? }: { kind: saved | same | moved }; 409 while a Save runs or git refuses
GET    /api/rules  · POST · PATCH         Planned: the shared rulebook and suggested rules
GET    /api/projects · POST               Projects in board order; POST { path, create? } adds one, and answers { missing } for a folder that doesn't exist
PUT    /api/projects/order                The order of projects { projectIds }: the shown projects in their new order, fitted into the places they hold with fillSlots, so a hidden one keeps its place; unknown ids skipped, 400 unless distinct strings; sends projects.reordered when the order changed; answers ProjectsResponse
PATCH  /api/projects/:id                  Change its color, its icon or its notifications { color?, icon?, notify?, notifyPhone? }; every field is checked before anything is saved, and one project.updated follows. icon is a Lucide name, stored with the catalog's shapes, or null to clear it: 400 "Lucide has no icon called “…”." for a name the catalog lacks, 400 "icon must be an icon's name or null." for anything else, 500 naming why when the catalog can't be read; an empty body is 400 "Send a color, an icon or a notify switch."
GET    /api/project-icons                 Lucide's icons for the picker (docs/specs/2026-12-15-icons-for-projects.md): ProjectIconCatalog { version, icons: [{ name, node, tags }] }, A to Z, from `lucide-static`, read on first use and serialized once; about 0.9 MB, not compressed, with Express's weak ETag so a second fetch is a 304; 500 naming why when the files can't be read
POST   /api/projects/:id/check            Run the trust probe again
GET    /api/projects/:id/removal          What removing it would delete: { cards, unlanded, chats }, counted without fetching
GET    /api/projects/:id/ideas            One project's ideas, oldest first, each with its text and the chat it came from: { project, ideas }
GET    /api/projects/:id/wait-options?for= The cards an idea may wait for: the project's cards not in Done or being deleted, in lane order then oldest first, without the idea, each with loop (picking it would make the ideas wait for each other); the idea's current card stays once in Done
DELETE /api/projects/:id                  Remove it: each card deleted for good, binned ones included, then its chats, then the project; { left }
GET    /api/folders?path=                 The folder names that complete a typed path, as whole field values
GET    /api/cards/:id/files?q=            A box's @ list: the best 15 matches for q, and how many more, in the card's worktree while it has one, else its project's main as last fetched: FileMatches { entries, more, from, projectName }; 404 for a card being deleted, 400 for a q that isn't one string
GET    /api/projects/:id/files?from=&q=   The same over the project's checkout (from=checkout, a project chat) or its main (from=base, an idea); 400 for any other from; 404 for a project being removed
GET    /api/cards/:id/commands            A box's / list: Claude Code's commands for the card's worktree, read without a turn and kept 60 s (docs/specs/2026-12-14-commands-in-all-chats.md): CommandList { commands: ClaudeCommand[] }, the hidden ones left out; [] while the card has no worktree; 404 for a card being deleted or in the bin, or whose project is being removed
GET    /api/projects/:id/commands         The same for the project's checkout, where its chats run; 404 for a project being removed
GET    /api/cards/:id/readable-cards      A box's card list after /hive:read (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md): ReadableCards { cards: { id, title, lane, at }[] }, list_cards' cards (Done included, the bin left out) without this card, newest first by `at` (a Done card's last landing, else when it was made; equal times in board order; docs/specs/2026-12-15-hive-read-card-list-newest-first-with-da.md); 404 for a card being deleted or in the bin, or whose project is being removed
GET    /api/projects/:id/readable-cards   The same for a project chat's box: every card of the project, in the same order; 404 for a project being removed
GET    /api/usage                         Plan usage: every window and the tips, as last read, the subscription they belong to, every other subscription's last known usage, and the limit hold with how many cards wait; starts no read; with a `fixed-usage.json` beside the database at startup, that file as it stands, `fixedFrom` naming it (`docs/architecture/sessions.md`, A fixed usage file)
POST   /api/usage/retry-all               Retry all: the limit hold lifts, and every waiting card carries on; answers the usage as it now stands
POST   /api/usage/refresh                 Refresh on the Usage page: a /usage read that starts after the request, waiting first for a read in flight; answers once it's applied (up to 30 s, or about 60 s behind a read in flight), after usage.updated; 200 with a failed read's state when it fails; in fixed mode the file as it stands
DELETE /api/usage/subscriptions/:organization  Forget a subscription's last known usage (organization URL-encoded); answers the usage as it now stands, or 404 "No such subscription."
GET    /api/health                        Status and the app's version
GET    /api/device                        Who the page is: { kind: mac } · { kind: device }
GET    /api/certificate                   The hive's root as DER (application/x-x509-ca-cert), for a phone to install
GET    /api/devices                       Settings' Other devices, the same on the Mac and on a device: the Tailscale address, the root's fingerprint and dates or its problem, the listen problems
GET    /api/settings                      The notification switches, sound and texts, whether a notification can reach you (looks for terminal-notifier afresh), the macOS sounds, phone: the iPhone's switches, its status and the hive's public VAPID key, and quiet: Stay quiet { on, idleMinutes }
PATCH  /api/settings                      Change any of the switches, the sound, the texts or Stay quiet { notifications?, phone?, quiet? }: any may be left out, and all are checked before any is saved; the old per-device Stay quiet switch is refused under either device
POST   /api/settings/test                 Send a test notification, whatever the switches say: { ok } or { ok: false, message }
POST   /api/settings/phone/test           Send the iPhone a test notification that opens Settings, whatever the switches say, tried once: { ok } or { ok: false, message }
PUT    /api/phone/subscription            The installed app's push subscription { endpoint, keys: { p256dh, auth } }, replacing the hive's one: 403 from the Mac's page, 400 off https://web.push.apple.com/ or with keys of the wrong length; stores the Origin (or https:// plus the Host) as the VAPID subject and clears ended; answers SettingsResponse
POST   /api/settings/sound                Play a macOS sound on the Mac { sound }: { ok } or { ok: false, message }
POST   /api/presence                      The page is in front or not { tab, inFront, app? }, app when it runs as the installed app; the Mac's page saves its Origin for links
GET    /api/events?tab=                   SSE stream; with the page's tab id, the tab counts as present while it's open
```

**The guard** (`security.ts`, `docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`). Every request passes `guard`, built around a pure `classify`, which sets `res.locals.client`:

- **The Mac's own page** is a loopback socket with a `localhost` or `127.0.0.1` Host on one of the page's ports, and no `x-hive-device-proxy` header (which the Try it proxy puts on everything it forwards, so an app that relays to the hive on loopback can't pass a device off as the Mac). A foreign Origin is refused; `Origin: null` reaches only a mockup file.
- **Anything else** is another device, which reaches the hive over Tailscale: the hive listens nowhere else. Over plain HTTP it gets only a bodyless `308` to `https://`. Over TLS the Host must be one of the certificate's names on the hive's port (so DNS rebinding fails), and the Origin, when sent, `https://` plus such a Host, or `null` on a read of a mockup file, as on the Mac. Nothing else is asked of it: there's no pairing, and the tailnet decides who gets in.
- **The JSON-body rule** holds for everyone, and every response but a mockup file's forbids framing (`X-Frame-Options: DENY`, `frame-ancestors 'none'`). A pasted image is JSON too, base64 in `{ data }`, so the rule needs no exception; only `POST /api/images` gets a larger body limit, 6 MB to the global 1 MB, and a body over its limit answers 413 (`docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md`).
- **Either device in front holds back both, under Stay quiet:** `?tab=` opens presence with the client's kind, and `POST /api/presence` takes a device's report too (`docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md`, Presence). `anyInFront()` counts Mac tabs only, so notification links only ever hear the Mac's origin. `appInFront(now, maxAgeMs)` counts device tabs that say `app: true` and in front, by a report under `maxAgeMs` old, since a suspended iOS app can leave its stream half open; the page reports again every 30 s while in front, and with `keepalive` as it goes hidden. Both gates ask `whereInFront(channel, idleLimitMs)` (`docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md`): the iPhone counts by a report under 60 s old (`APP_REPORT_FRESH_MS`) for the iPhone's gate and under 35 s (`CROSS_DEVICE_FRESH_MS`) for the Mac's; the Mac counts with a Mac tab in front, and only then reads the Mac's idle time and lock (`MacActivity`, `ioreg`): idle under the limit and not locked. No Mac tab in front means no read, and a read that fails counts the Mac as away.

The mockup route is the one exception to the origin rules: a sandboxed mockup page runs in an opaque origin, so its own module scripts, fonts and `fetch()` calls arrive with `Origin: null`. Only `GET` and `HEAD` of a mockup file are let through with it, on the Mac and on a device alike, and only that route sends `Access-Control-Allow-Origin: *`. It also takes the app's `X-Frame-Options` off, and its sandbox CSP replaces `frame-ancestors`, so the card page can frame the mockup as before. Every other route still refuses any Origin that isn't the hive's own.

**Listening** (`net/listener.ts`). One `net.Server` per address, at `127.0.0.1` and `::1` and at each address in the set (`net/addresses.ts`: Tailscale's own addresses on the Mac, `Self.TailscaleIPs` in 100.64/10 and fd7a:115c:a1e0::/48 matched against the network interfaces, and its name, `Self.DNSName`, from `tailscale status --json`, read every minute; a failed read keeps the last names, and with Tailscale not running the set is empty and the hive answers only the Mac. Local-network addresses and the Mac's `.local` name are never in it), never `0.0.0.0` or `::`, and listened on again as the set changes. Each connection's first byte decides: a TLS handshake goes to an HTTPS server, anything else to plain HTTP, both serving the same app. A socket that sends nothing is closed after 10 s; header and request time limits run on both servers; connections from the set's addresses are capped. An address that can't be listened on is logged and named in Settings; only a port taken on `127.0.0.1` ends the hive.

**Certificates** (`tls/index.ts`). In `dirname(HIVE_DB)/tls/`, a folder kept to the user. The root, "Claude Hive", is EC P-256 for 10 years, `CA:true, pathlen:0`, EKU `serverAuth`, with critical name constraints permitting DNS `ts.net`, Tailscale's IP ranges (100.64/10 and fd7a:115c:a1e0::/48) and only the mail subtree `.invalid`: nothing on the local network. It's made once with `/usr/bin/openssl` (LibreSSL 3.3.6, so `-config`/`-extfile` files, never `-addext`), and a root on disk that isn't one the hive made (other constraints, the earlier build's wider ones included, or a key that doesn't match) is made again. The server certificate is EC P-256 for 730 days, EKU `serverAuth`, with a SAN for every name in the set; it's made again when the set gains a name or less than 30 days are left, and swapped in with `setSecureContext()`. Keys are written at 0600.

**Tailscale's certificate** (`tls/tailscaleCert.ts`, `tls/deviceTls.ts`; `docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md`, which revisits `docs/changelog/2026-12-02-mobile-portrait-version.md`: iOS still warned with the hive's root fully trusted). `TailscaleCert` runs `tailscale cert --cert-file - --key-file - --min-validity 720h <name>` through `TAILSCALE_PATHS`, with a 2-minute limit, at startup without holding it up, on every change of the address set and every 12 hours, one run at a time. It runs only while `tailscale status --json`'s `CertDomains` lists the Tailscale name; otherwise its `problem()` is `CERTIFICATES_OFF`, and a held pair is dropped. It reads the PEM blocks by type, keeps the pair in memory only, and takes it only when the certificate names the name, has more than a day left and matches its key; a failed run is "tailscale cert failed: …" and keeps the last good pair for the same name. `DeviceTls` is what `listenOn` and `withDeviceProxies` take: its `tlsOptions()` and `subscribe()` are the hive's own pair and its `setSecureContext()` swaps, and `contextFor(servername)` gives the Tailscale pair's `SecureContext` for the name, built once per pair. `ListenTls.contextFor` makes the listener create each HTTPS server with an `SNICallback`: the name with a held pair gets Tailscale's certificate, on the hive's port and on each Try it proxy alike; an IP, which sends no SNI, and the name with no pair get the hive's own. Turning HTTPS Certificates on publishes the Mac's Tailscale name in public Certificate Transparency logs.
