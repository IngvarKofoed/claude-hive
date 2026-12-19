# Claude Hive — Architecture

The longer sections live in `docs/architecture/`, one file each, and aren't loaded with it: their headings stay here, each with a line on what its file holds. Read the file before you work on its area.

## Overview

Claude Hive is a web app with one page and several backends. A Node backend runs on each machine you work on and drives that machine's Claude sessions through the Claude Agent SDK, and a React page in your browser shows the board, from every backend it lists, each over its own REST and SSE (see Backends). The backend's parts split along one line: **plain code decides where things go, and Claude sessions do the work and the judging.**

- The **board engine** moves cards between lanes by fixed rules. No model routes work.
- Every Claude session, whether a lane's role or a manager, is started by the **session runner**. It runs on the Agent SDK as an ordinary Claude Code session.

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                             Browser (React)                                             │
│                               Home · Board · Card · Tokens · Lane history                               │
│                             Projects · Project chats · Role prompts · Usage                             │
└─────────────┬───────────────────────────────────────────────────────────────────────┬───────────────────┘
              │                                                                       ▲ SSE: live events
              ▼ REST: moves, chat, comments, answers, sign-off                        │
              │                                                                       │
┌─────────────┴───────────────────────────────────────────────────────────────────────┴───────────────────┐
│                                     Hive backend (Node, localhost)                                      │
│                                                                                                         │
│ ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  │
│ │ Board engine         │  │ Question router      │  │ Spec keeper          │  │ Review gate          │  │
│ │ lanes, moves,        │  │ chat lanes → page,   │  │ spec writer session, │  │ blind review,        │  │
│ │ loop guard           │  │ else manager ladder  │  │ one turn per batch   │  │ spec hash            │  │
│ └───────────┬──────────┘  └───┬──────────────────┘  └──────────────────────┘  └──────────────────────┘  │
│             │                 │                                                                         │
│             ├─────────────────┘                     every session goes through                          │
│             ▼                                       the session runner                                  │
│ ┌───────────┴──────────┐  ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  │
│ │ Session runner       │  │ Git service          │  │ Preview service      │  │ History              │  │
│ │ start · resume ·     │  │ worktrees,           │  │ ports, running apps, │  │ events, lane diffs,  │  │
│ │ stop · canUseTool    │  │ checkpoints, ship    │  │ local data set aside │  │ archive · SQLite     │  │
│ └───────────┬──────────┘  └───────────┬──────────┘  └──────────────────────┘  └──────────────────────┘  │
│             │                         │                                                                 │
│             │                         │             SQLite and archive: ~/.claude-hive/                 │
│             │                         │                                                                 │
└─────────────┼─────────────────────────┼─────────────────────────────────────────────────────────────────┘
              │                         │
              ▼                         ▼
 Claude Code sessions,            <repo>/.claude/worktrees/<card>
 one process per                  branch hive/<card>, one per card
 running turn
```

The diagram is one backend. Each machine runs its own, the same, and the page talks to each one in its list (see Backends).

| Part | What it does |
| --- | --- |
| **Board engine** | Lanes, card moves, round limits and the loop guard. It reads each role's fixed-format report and decides the next lane. |
| **Session runner** | Starts, resumes and stops sessions. Applies each role's instructions and model, and runs every session with full access in auto mode. Catches questions through `canUseTool`. Turns your words' `[[image:<id>]]` markers into the images themselves as it hands a message to Claude Code, and only it does (`docs/architecture/sessions.md`, Pasted images). |
| **Project chats** | A project's chat sessions, with no card and no lane: their own tables, turn loop and drafts. Runs in the project's own folder. A chat turn gets the hive's tools `list_cards`, `read_card`, `make_idea`, `make_phases`, `start_idea` and `edit_idea`, bound to the chat by `Hive.chatTools(chatId)` and handed to `ProjectChats` through its lazy `tools` dep; a Make it an idea or Make it phases draft turn gets none. |
| **Question router** | Questions in the chat lanes go straight to the page. Questions in hands-off lanes go to the manager ladder. |
| **Spec keeper** | Judges each batch of spec issues as a new turn in the spec writer's session, which carries on after sign-off. |
| **Review gate** | Runs the blind spec review and tracks the spec's hash, so sign-off is only possible on reviewed text. |
| **Git service** | Worktrees, setup, checkpoints, bringing in main, and Ship. |
| **Preview service** | Gives each card's app its own port, and starts and stops it: in Try it, after the seeder on the card's first visit when Check's seeder didn't run (`docs/specs/2026-12-03-test-data-for-try-it.md`), and for the tester's turn in Check, around which it sets the worktree's local data aside and puts it back, after the seeder before the first tester the reviewer passed (`docs/specs/2026-12-02-tester-in-check-for-web-apps.md`, `docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md`). For phones on the tailnet it proxies each running process over HTTPS at its port + 1000. |
| **Network and devices** | Listens on loopback and Tailscale's own addresses on one port, plain HTTP for the Mac's page and HTTPS for devices (`net/`); the hive's own certificate authority, and Tailscale's certificate for the Mac's Tailscale name, picked by SNI (`tls/`); the guard in front of every request (`security.ts`), which also lets in a page served by another hive on the tailnet, with CORS headers (see Backends). There's no pairing: the tailnet decides who gets in. See `docs/architecture/api.md`, The guard (`docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`) and Certificates (`docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md`). |
| **History** | Every event on every card, each lane's changes, and the archive at Done. |
| **Images** | Pasted images (`images/store.ts`, `docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md`): one file per image beside `hive.db`, owned by a card or a project chat, claimed by the send that carries its marker, cloned for a chat's copy on a card, and deleted with its owner. Uploaded and served by `POST` and `GET /api/images`; the page downscales before it uploads, the server never does. |
| **Notifier** | Sends each new Home entry, each project chat question, and the plan's usage limit while the limit hold offers it (`Hive.limitNotice()`, keyed `limit:<type>@<resetsAt>`, under its own Usage limit switch: `docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md`) as Web Push to every device the backend holds, and nothing macOS-only (`docs/specs/2026-12-19-notifications-from-every-backend-over-we.md`). A quiet hit, a chat reply's, a setup's or a project chat's, offers none (`docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md`). A For you entry whose kind maps to null in `NOTIFY_KIND_OF` (only `paused`) is left out of its waits. It reads `Hive.forYou()` after hub events, `usage.updated` included, seeds what was already waiting at startup, and waits 3 s before sending. `deliver(wait)` sends to every held device whose subscription hasn't ended, each on its own and not waited for, behind that device's gate in this order: its Send notifications switch, the wait's kind, the project's `notify_off`, Stay quiet, and a held subscription. A device with no entry in the shared set reads as all on. The text is filled from the shared texts through shared `fillNotification`, the same function the Settings page's examples use. **`PushDevices`** (`notifications/push.ts`) holds the shared key pair and the devices, sends through `webPush.ts` to Apple's or Google's push service, and names the service in what it says of an answer: 201 is sent, 404 or 410 ends the device on this backend, 403 is a key the service refuses, and 429, a 5xx, the network or the 10 s timeout are tried again. The note's path is `/` for a device that `opens` home (the installed app: `docs/specs/2026-12-04-iphone-notifications-open-home-not-the-c.md`), and otherwise `namedPath(<the backend's own first label>, wait.path)` while it has a Tailscale name, the unnamed path while it has none; the test is `/settings` with the tag `hive-test-<label>`. A send that may pass is tried again after 5 s, 30 s and 2 min (`PUSH_RETRY_MS`), on in-memory timers keyed `<wait>\|<device>`, each try dropped unless the wait is still current and the device's gate still passes; `close()` clears them. **The key:** `pushKey` is `{ publicKey, privateJwk, since }`, `since` null until the key's first device and stamped once; `keyWins` picks one key among backends (a `since` beats none, the older `since` beats the newer, a tie goes to the smaller public key), and `adoptKey` ends every held device, whose subscriptions were made with the old key. **The shared set:** `notifySettings` is `{ savedAt, texts, quiet, devices, removed }`, kept by `PUT /api/settings` only when `newerSet` says its `savedAt` beats the held one's; a kept set drops the devices in `removed`. **Stay quiet** asks `Presence.whereInFront(deviceId)`: the first tab in front whose report is under 60 s old (`APP_REPORT_FRESH_MS`) when it's that device's own tab, and under 35 s (`CROSS_DEVICE_FRESH_MS`) otherwise (`docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md`); the backend never reads the Mac, and the pages report themselves. Any device in front silences the wait for every device, for good, and the log names where. |

**REST** carries everything you do, and **SSE** (Server-Sent Events) pushes everything that happens. The page keeps one SSE connection open. Every list of projects stays current through `project.updated`, `project.deleted` and `projects.reordered`, the one event that carries the order: every project's id, in the new order, sent when `PUT /api/projects/order` changed it; each list applies them with `applyProjectEvent` (`components/projectList.ts`). Chat summaries on the board stay current through the `projectChat.updated` and `projectChat.deleted` events. The header's usage meter and the Usage page stay current through `usage.updated`, sent after every plan-usage read, whenever the limit hold, or how many cards wait for it, changes, and when a subscription is forgotten. The Settings page and the ☰ warning mark stay current through `settings.updated`, sent after every change to the shared set, a device's registration, removal or end, a key adopted, and whenever a device's last send or failure changes (`PushDevices.onChange`); it carries `SettingsResponse`'s shape. A card's Sessions page stays current through `session.updated` (a session's transcript grew, or its turn started or ended: at most once a second per session, and half a second after the message, so Claude Code has written it), `session.delta` (the text being written, for every session, quiet ones included) and `session.activity` (the activity line, background sessions included). A card's Tokens page refetches on `tokens.updated`, sent whenever a turn's row is inserted and whenever its usage is written, setup's and the committer's included, which send no `turn.started` or `turn.ended`; and on `turn.started` and `card.updated`, for a new running row or a new round. A project's Rulebook section on Projects refetches on `rulebook.updated { projectId }`, sent after a Save and whenever a read of the base finds a new blob for the file, unless you're editing it. A card's History page refetches its visits and tokens on `card.updated`, `chat.message`, `turn.started`, `turn.ended` and `tokens.updated`, one fetch at a time. Settings' Other devices panel refetches `GET /api/devices` on `devices.updated`, which has no payload: sent when the address set, the certificate, Tailscale's certificate or its problem, or the listen problems change. The Bin page and the ☰'s Bin count follow `bin.updated { count }`, sent after every stamp, Restore, Delete for good and hour; `card.deleted` also goes out when a card leaves the page for the bin. A card page's Test data section follows `seed.updated { cardId, seed }`, sent whenever `Card.seed` is written, in `CardDetail.seed`'s shape (`laterVisit` included), so the page replaces it whole (`docs/specs/2026-12-03-test-data-for-try-it.md`).

## Backends

Each machine you work on runs its own backend, which owns its projects, cards, sessions, worktrees, database, usage reads and notifications. No backend is a master, and none proxies another (`docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md`).

- **The page talks to every backend in its list,** `BACKENDS` in `api/backend.ts`, read once at load: the page's own first (`base` `/api`, labelled with its host's first label on a Tailscale name, unlabelled on plain HTTP or an IP address, where it's the only one), then `localStorage` `hive.backends`, other machines' Tailscale names at `https://<name>:<page's port>`, filtered by `tailnetName` and deduped. The last card's `hive.backend` moves into it once. `saveBackends` stores the list and reloads at `/`, so no cache, stream or card id outlives the list it was built for. The page's own files (`index.html`, `sw.js`, the icons) always come from the page's origin.
- **A backend scope** (`components/backendScope.tsx`): `<BackendScope backend>` gives everything under it one backend through `useBackend()`: `api` (`apiFor(backend)` in `api/client.ts`, the exported `api` for the page's own), `reach`, `cantReach` and `path()`, which names the machine (`namedPath` in `shared/addresses.ts`) when the backend has a label. `useHiveEvents` and `useStreamOpen` hear the scope's backend; `api/events.ts` opens one `EventSource` per backend, each with the same `?tab=`, and posts presence to each. Outside any scope it's the page's own backend. No component imports `api` from `api/client` but the merge layer and the page's own features (Role prompts, `device.tsx`, `push.ts`), which `styles/rules.test.ts` checks. The card frame, a project chat and the Ideas page sit in a page scope, under `/on/<label>/…` (`main.tsx`); `components/addressLookup.tsx` looks up an address that names no machine, or one the page doesn't have, on every backend at once and replaces it with that backend's own form.
- **One merge hook** (`components/everyBackend.ts`): `useEveryBackend(load, refetchOn)` gives a slice per backend in list order, loaded at mount, on that backend's stream open and on its matching events, newest load winning, its last data kept while unreachable. Home, the In progress column, the Board, the Projects selector, Projects, Bin, Stats, Settings and Usage are built on it, each row in a `<BackendScope rows>`, a `display: contents` wrapper that goes `inert` and `data-unreachable` while its backend can't be reached. Machine headings, labels and Add project's On show only with more than one backend.
- **The cross-origin rule** (`security.ts`): a device's Origin may also be `https://<one label>.<tailnet>:<hive port>`, the tailnet being the hive's own Tailscale name minus its first label, while it has one. Only such an Origin gets `Access-Control-Allow-Origin` echoed, and its preflight answered with a 204; `Allow-Credentials` is never sent, since the hive has no cookies. See `docs/architecture/api.md`, The guard.
- **Reach** (`components/backendReach.ts`), once per backend and only while the page has more than one: `GET /api/health` at load and on every stream open, unreachable after a failed read or 10 s of stream down. `BackendLine` in the header is one row per backend that can't be reached or runs another version. Push goes to every backend in the list: `PushStartup` registers the device on each and syncs the shared key (see `docs/architecture/frontend.md`).
- **The page's copy** (`public/sw.js`, `docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md`): only at a Tailscale name, the worker keeps the last page its backend served in one cache, `hive-page`. A navigation outside `/api/` goes to the network first and takes the copy after 3 s (`NAV_WAIT_MS`) or a failure; `/assets/` files come from the cache first, and an `/assets/` answer in `text/html` (the backend's fallback page) is never kept. A new `index.html` becomes the copy only once every `/assets/` file it names is cached, and its save drops the files neither it nor its stylesheets name. The copy keeps the answer's `X-Frame-Options` and `Content-Security-Policy`, or the backend's own deny values when it had none, so a page opened from it can't be framed either. HTML without `<meta name="hive-page" content="1">` makes the worker delete its cache and unregister. `registerPageWorker` (`components/pageWorker.ts`) registers it from `main.tsx` on every load at a Tailscale name, whatever the notification settings. The page renders without its own backend: `DeviceProvider` takes `device` from the address there, and each `useEveryBackend` slice's `settled` (its first load settled, or it read unreachable once, and sticky) is what Home, the Board, the In progress column and the Projects selector wait on. With more than one backend, Home's and the Board's error line shows the page's own failure only while it reads `ok`, and the In progress column's "Couldn't load" line counts only machines that read `ok`, so with every machine down each shows its own "Can't reach … yet."

## Project Structure

```
claude-hive/
├── docs/
├── roles/                     # One Markdown file per role: settings at the top, instructions below
├── packages/
│   ├── shared/                # Types shared by backend and frontend: API bodies, SSE events, role reports;
│   │                          #   prices.ts: the API price table and the Tokens view's types and sums
│   │                          #   stats.ts: the Stats view's types (a cell per project and week, every role's cost in `roles`, the rows in `SPEND_ROLES`) and the sums the page adds them up with: sumCells, dollarsOf, gapOf, perCatch, mondayOf
│   │                          #   specChapters.ts: a spec's chapters and its What you get
│   │                          #   waits.ts: what an idea waits for, Start's reason, and the chain that waits for a card; `planWaitWords`, the plan wait's words, shared by the backend's message and the page
│   │                          #   projectOrder.ts: fillSlots, which fits the shown projects' new order into the stored one
│   │                          #   images.ts: a pasted image's `[[image:<id>]]` marker line, joinImages, splitImages, imagesAsWords, the limits
│   │                          #   commands.ts: a `/` list's ClaudeCommand, commandWord, HIDDEN_COMMANDS, HIVE_COMMAND_NAME, takeFollowUp
│   │                          #   machine.ts: machineWords, the words for a backend's own machine ("this Mac", its label, or "this machine")
│   │                          #   projectIcons.ts: a project's icon (IconNode, ProjectIcon, ProjectIconCatalog), ICON_SHAPES, and the one sanitizer, plainIconNode and parseProjectIcon, that the catalog, the db and LucideIcon share
│   ├── backend/
│   │   └── src/
│   │       ├── server.ts      # Express app: REST, SSE, serves the built page
│   │       ├── needs.ts       # What the backend needs, looked for by file and logged once at startup
│   │       ├── machine.ts     # The backend's own OS and Tailscale label
│   │       ├── routes/
│   │       ├── projects/      # folders.ts: Add project's folder completion; files.ts: a box's @ list, `ProjectFiles` (each folder's or main's files from git, kept 10 s) and `searchFiles`;
│   │       │                  #   icons.ts: Lucide's catalog from `lucide-static`, read once on first use, for GET /api/project-icons and the icon a PATCH stores
│   │       ├── board/         # Lanes, moves, round limits, loop guard; waits.ts: the Waits for pick check; `parkWaitTarget`, built on `waitPickRefusal`, gives the card a plan's wait names unless it's gone, being deleted, of another project or would loop (a card in Done still counts)
│   │       ├── sessions/      # Session runner, role loading, canUseTool, transcript reader, feed builder;
│   │       │                  #   commands.ts: `SdkCommandLists`, a folder's commands read from Claude Code without a turn, kept 60 s;
│   │       │                  #   userContent.ts: a message's markers as image blocks, capped per message, as the runner sends it
│   │       ├── questions/     # Question router and manager ladder
│   │       ├── chats/         # Project chats: their turn loop, questions and drafts
│   │       ├── spec/          # Spec keeper, review gate, spec-format loading; reviewNote.ts: the blind review's Spec note, built and read back
│   │       ├── stats/         # statsView.ts: the Stats view, pure from rows, one cell per project and week
│   │       ├── git/           # Worktrees, setup, checkpoints, ship
│   │       ├── preview/       # Ports, running apps; localData.ts: the tester's set-aside of a worktree's local data;
│   │       │                  #   proxy.ts: a running app for phones at its port + 1000
│   │       ├── net/           # The address set (Tailscale's own addresses, name and CertDomains), the one-port listener, the ranges
│   │       ├── tls/           # The hive's certificate authority: its name-constrained root and the server certificate, via /usr/bin/openssl;
│   │       │                  #   tailscaleCert.ts: Tailscale's certificate for the Mac's name; deviceTls.ts: the choice by SNI
│   │       ├── history/       # Event log, lane diffs, archive; visits.ts: a card's lane history, built from its rows
│   │       ├── images/        # Pasted images: ImageStore, the files in <dataDir>/images and their rows; add, claim, cloneInto, read, the sweep
│   │       ├── usage/         # Plan usage: the /usage read, its tips parser, the service and its timer, the limit hold;
│   │       │                  #   subscriptions.ts: every subscription's last known usage, keyed by organization
│   │       ├── notifications/ # Notifications: the notifier, presence, the shared settings and their upgrade;
│   │       │                  #   push.ts: PushDevices, the shared key and the devices, with their sends;
│   │       │                  #   webPush.ts: Web Push's encryption and VAPID on node:crypto
│   │       ├── rulebook/      # Project rulebooks: the file's format, the rules block and riders, the cache and Save
│   │       └── db/            # SQLite schema and queries
│   └── frontend/
│       ├── public/            # Served at the page's root: favicon.svg, the hive's icon on its tile; app-icon.svg, its
│       │                      #   square-cornered twin, rendered to apple-touch-icon.png (180), apple-touch-icon-120.png,
│       │                      #   app-icon-192.png and app-icon-512.png; manifest.webmanifest, which makes the page
│       │                      #   installable; sw.js, the service worker: push, and the page's copy at a Tailscale name
│       └── src/
│           ├── styles/        # tokens.css: every color, font, size, spacing and radius, and nothing else
│           ├── pages/         # Home, Board, Card, Ideas, History, Sessions, Tokens, Lane, Projects, Role prompts, Stats, Usage, Settings;
│           │                  #   CardFrame and cardRoutes: the route frame around a card's four pages
│           ├── components/
│           │   ├── ui/        # Button, badge, panel, chip, chat bubble, text box, text field: the shared building blocks
│           │   └── ...        # Card tile, spec view with comments, mockup frame, version compare
│           └── api/           # REST client and SSE subscription
├── package.json               # npm workspaces
└── tsconfig.base.json
```

Runtime data lives outside the repo:

```
~/.claude-hive/
├── hive.db                    # SQLite
├── hive.db.lock               # Held by the one hive using hive.db
├── archive/<card>/            # Session files and lane diffs, saved at Done
├── set-aside/<card>/          # A worktree's local data while Check's tester runs its app; gone once put back
├── images/<id>                # Pasted images, each owned by a card or a project chat, deleted with it
└── logs/
```

Worktrees follow Claude Code's own convention: `<repo>/.claude/worktrees/<card>`.

## Roles

A role is a Markdown file in `roles/`: settings at the top, instructions below. It's the same shape as Claude Code's own agent files. Its front matter holds `name`, `lane`, `model`, `kind` and `description:`, one line on what the role does, which `parseRole` reads into `Role.description` and `GET /api/roles` sends as `RoleInfo.description`: the rulebook's Add rules for list (`components/RolePicker.tsx`) and group heads, and Role prompts, show it. A file without one still loads, and `roles.test.ts` fails on any file in `roles/` without one; `PLANNED_ROLES` entries carry theirs (`docs/specs/2026-12-03-test-data-for-try-it.md`, One line per role).

| Role | Lane | Model | May change (told in its instructions) | Session kind |
| --- | --- | --- | --- | --- |
| `product-owner` | Refine | Opus | Nothing in the repo; writes the card's brief | Conversation |
| `setup` | Refine, in the background | Sonnet | Only git-ignored local files, through the hive's copy tool, and dependencies; never tracked files | Work, new for each run |
| `designer` | Mockup | Opus | Only its mockup folder, `docs/mockups/<card>/` | Conversation |
| `spec-writer` | Spec | Opus | Only the spec file | Conversation, carried on after sign-off as the spec keeper |
| `spec-keeper` | Spec, then the lane the card is in | Opus | Only the spec file | Instructions that ride in the spec writer's session, sent at the top of each keeper message |
| `feedback-reader` | Try it | Opus | Nothing; reads your Send back feedback | Instructions that ride in the spec writer's session, sent at the top of the pick's message |
| `spec-amender` | Spec | Opus | Only the spec file | Instructions that ride in the spec writer's session, sent at the top of each amendment's message |
| `planner` | Plan | Opus | Nothing in the repo; writes the card's plan | Work |
| `developer` | Build | Opus, as the lead; each chunk on its own model through subagents | Code, in the card's worktree | Work |
| `reviewer` | Check | Opus | Nothing | Work, new for each round |
| `tester` | Check | Sonnet | Nothing; uses the app the hive runs for its turn, in a headless browser of its own, with none of your MCP servers; its questions are refused (`docs/specs/2026-12-02-tester-in-check-for-web-apps.md`) | Work, new for each round, after the reviewer, for a card whose setup has a page to open |
| `manager` | any hands-off lane | Sonnet | Nothing; uses the hive's lookup tools | One-off, one for each question |
| `project-chat` | A project's chat, not a lane | Opus | Nothing in the repo; reads the project's cards with `list_cards` and `read_card`, and makes, starts and changes ideas from this chat through the hive's tools | Conversation, one per chat, run in the project's folder |
| `idea-draft` | A project's chat, not a lane | Opus | Nothing | Instructions that ride in the chat's session, at the top of each draft message, with the report `IDEA_DRAFT_SCHEMA { status, reason, title, text }`, listed in `ROLE_TURNS` |
| `phases-draft` | A project's chat, not a lane | Opus | Nothing; plans nothing of its own | Make it phases: instructions that ride in the chat's session, at the top of the draft message, with the report `PHASES_DRAFT_SCHEMA { status, reason, phases: [{ title, text }] }`, listed in `ROLE_TURNS` |
| `spec-reviewer` | Spec | Fable | Nothing; reads only the spec file and `review.md` | One-off, blind; kept on disk for the card's Sessions page, never resumed |
| `seeder` | Check, before the tester of the first round the reviewer passes; else Try it, on its first visit | Sonnet | Only the app's data in the worktree: its `.hive-data/`, or a git-ignored data file setup copied; anything the data points at is a throwaway made there. Never a tracked file, your checkout, your home folder, `/tmp` or anything shared; its questions are refused (`docs/specs/2026-12-03-test-data-for-try-it.md`, `docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md`) | Work: one session per lane per start, labelled "Test data": Check's resumed by Check's Retry, Try it's by Try it's Retry and Prepare test data again |
| `committer` | Ship | Sonnet | Nothing; writes the commit message a card lands with | One-off; kept on disk for the card's Sessions page, never resumed |

- **One developer per card.** When the spec's Implementation strategy calls for several agents, the developer session runs them as its own subagents. So a card has one developer report, one session to resume, and one session committing in its worktree.
- **The developer is always Opus.** It does the plan's Opus chunks itself and gives each chunk on another model to a subagent on that model, through Claude Code's Agent tool. It merges, integrates, tests and reports on every card.
- **Every session has the same full access,** in Claude Code's auto mode, which the runner sets itself. A role's limits are only in its instructions: they say what the session is and whether it may change code. A reviewer doesn't edit because it's told not to, and nothing else stops it. A per-role permissions policy is parked.
- **What a role gets beyond its file** is in one table, `ROLE_TURNS` in `hive.ts`: the spec-format files appended after its instructions, the report schema its turns end with, the hive's own tools it's offered, whether Claude Code's task-list tools are switched on (the developer's are, for its checklist), and `browser`: a headless browser of its own, Playwright's MCP server run over stdio as `browser` with the hive's own Node, `--headless --isolated` and an output folder outside the worktree, with `strictMcpConfig` so none of your MCP servers reach the session (the tester's). The seeder's entry is its report alone, `SEEDER_SCHEMA`: no hive tools, no browser. Every turn is started from it, and the Role prompts page reads it too, so the page shows what sessions really get.
- **The six roles your words reach read the project's cards** (`docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md`): `product-owner`, `designer`, `spec-writer`, `planner`, `developer` and `reviewer` list `list_cards` and `read_card` in `ROLE_TURNS`. `hiveToolsFor` binds them to the card's project and the card itself, through the same `cardList(projectId, from)` and `readCardText(projectId, id)` a project chat's `chatTools` call: a card's own line is marked "this card" where a chat marks its ideas "from this chat", and no idea's text comes. A read writes nothing, so Park doesn't stop it, and a card deleted for good answers "Not done: this card is gone." The spec keeper, feedback reader and spec amender get them through the spec writer's session, as they get `set_status`; their own rows list none. `/hive:list` and `/hive:read` in your words ask for them, which the two tools' descriptions say.
- **Instructions are appended** to Claude Code's own system prompt. The project's `CLAUDE.md` and settings still apply (`settingSources: ["user", "project", "local"]`). They are recorded at a session's first turn, so a changed role file reaches only new sessions. A project's rules for every role and for the session's own role come last, after `ROLE_TURNS`' spec-format files, as a `# This project's rulebook` block in `extraInstructions`; with no rule, the request is as it was (see `docs/architecture/git.md`, Project rulebook). Every role is told to ask questions with `AskUserQuestion`, never in its reply: a question in prose ends a hands-off turn with nobody to answer it.
- **The spec format** is read from `~/.claude/skills/spec-format/`. `format.md` goes to the spec writer and the planner. The "For the reviewer" part of `review.md` goes to the spec reviewer.

## Sessions

In `docs/architecture/sessions.md`: how a turn runs, the kinds of session, counting tokens, narration, API failures and the limit hold, the current start, ready or waiting, and the role reports.

## Card Moves

In `docs/architecture/card-moves.md`: every move a card makes, as a table: the lane it's in, the event, and where it goes.

## Lane Actions

In `docs/architecture/lane-actions.md`: `LANE_ACTIONS` and `laneActions(input)`, the error lines' actions, Park on a plan's wait, Resume, Try it's primary, Pause before the planner, and going back to Home after a lane action.

## Questions and Permissions

In `docs/architecture/questions-and-permissions.md`: where a session's question goes in each lane, Chat about this, the permissions auto mode passes on, and the manager ladder.

## Restarts and Long Waits

In `docs/architecture/restarts-and-long-waits.md`: how the hive carries on after it stops: one hive per database, cut-off turns, set-aside data, landings, waits for Claude's API and pending retries.

## Spec Keeper and Review Gate

In `docs/architecture/spec-keeper-and-review-gate.md`: the blind review and the sign-off gate, Review & sign off and Send & sign off, the spec keeper's turns and verdicts, Send back and amendments.

## Git

In `docs/architecture/git.md`: what the git service does at each step of a card (worktrees, setup, checkpoints, bringing in main, Ship, Park, Drop, Delete), and the project rulebook in the repo.

## Preview Service

In `docs/architecture/preview-service.md`: each card's ports and run commands, the data folder, the app in Try it and for Check's tester, the local data set aside, what the hive stops, and the proxy for phones.

## Data Model

In `docs/architecture/data-model.md`: every SQLite table and its fields.

## API

In `docs/architecture/api.md`: every REST route, the guard in front of them, listening, and the certificates.

## Frontend

In `docs/architecture/frontend.md`: the pages and the card frame, the theme, the comb, the activity line and the last chat.

## Versioning

The version is `git describe --tags --long --always --dirty`, e.g. `v0.1.0-12-g3f9c2ab`: the last release tag, the number of commits since it, and the commit.

- **It's resolved once, at build time.** `scripts/gen-version.mjs` runs git inside the checkout and writes `packages/shared/src/version.ts` (`export const APP_VERSION = "…"`), which git ignores. An `APP_VERSION` environment variable overrides git.
- **Each package runs the script before it starts or builds:** `"predev"` and `"prebuild"` in its `package.json` call `node ../../scripts/gen-version.mjs`.
- **The running app never calls git.** Backend and frontend import `APP_VERSION` from the shared package. The backend reports it at `GET /api/health`, and the page shows it in the header. `0.0.0-unknown` means the build step never ran.
- **A release is an annotated tag** (`git tag -a v0.2.0 -m …`), with no code change. The first one is `v0.1.0`.
- **`package.json` `version` stays plain semver** (`0.1.0`), bumped to match a release tag. The git-describe string is never written back into it.
- **If CI is ever added,** its checkout must fetch the full history and tags (`fetch-depth: 0` on GitHub Actions). A shallow clone silently loses the version.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite, CSS Modules on design tokens (CSS custom properties); `react-markdown`, `remark-gfm` and `remark-breaks` render specs, chat messages, the Sessions feed and questions; Fontsource (`@fontsource/inter`, `@fontsource/jetbrains-mono`) bundles the fonts with the page |
| Backend | Node.js, Express, TypeScript |
| Claude | `@anthropic-ai/claude-agent-sdk` (tested with 0.3.332), on your Claude subscription login |
| Live updates | Server-Sent Events |
| Database | SQLite (`better-sqlite3`) |
| Git | `git` CLI |
| The tester's browser | `@playwright/mcp`, pinned to an exact version in `packages/backend`, run with the hive's own Node from its installed `cli.js` so nothing is fetched at run time; it opens the installed Google Chrome |
| Notifications | Web Push only, to Apple's and Google's push services (`https://web.push.apple.com`, `https://fcm.googleapis.com`): RFC 8291's `aes128gcm` encryption and RFC 8292's VAPID (ES256), written on `node:crypto` in `notifications/webPush.ts` and checked against RFC 8291's Appendix A vector; no `web-push` package, and nothing macOS-only. On the page, Chrome's `IdleDetector` says whether you're using the Mac |
| TLS | The hive's own certificate authority, made with `/usr/bin/openssl` through `execFile` (LibreSSL on macOS, OpenSSL 3 on Linux); no npm dependency. Tailscale's certificate for the Mac's Tailscale name, from `tailscale cert` (Let's Encrypt), while HTTPS Certificates are on for the tailnet |
| QR code | `uqr`, drawn as SVG cells in token colors |
| Project icons | `lucide-static`, pinned to exactly `1.92.0` in `packages/backend`, read from its `icon-nodes.json` and `tags.json`; nothing from Lucide in the page's bundle, which draws a stored icon's shapes as React elements (`components/ui/LucideIcon.tsx`) |
| Hosting | Each machine runs its own backend, on macOS or Linux (Ubuntu or Debian, x86_64). Your Mac: `127.0.0.1` and `::1` for the Mac's own page over plain HTTP, and Tailscale's own addresses over HTTPS for other devices, on the same port, which also let in a page served by another hive on the tailnet; never `0.0.0.0`, `::`, a local-network or a public address |

The page can start sessions that run commands on your machine, so nothing but the Mac's own page and devices on your tailnet may reach it, over HTTPS with the hive's own certificate, or Tailscale's for the Mac's Tailscale name. There's no pairing: Tailscale decides who that is (`docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`).

## Risks to Check First

1. **Subscription limits** with several sessions running at once. The header's usage meter and the Usage page show every window `/usage` reports (`docs/specs/2026-11-29-usage-status.md`), but how the hive should pace itself near the limits is still open.
2. **Several copies of one app running side by side:** ports, local databases, and file watchers that also see `.claude/worktrees`. Each card's own ports and copied local files cover the first two for apps whose ports can be set from outside; a port fixed in a tracked file, a server database and file watchers remain.
3. **Comparing screens with the mockup:** the tester opens a kept mockup's pages beside the app and reports the differences in words, as spec issues. Whether its judgment is reliable enough, or a pixel diff is needed, is still open.
4. **Session archive:** Claude Code deletes old session files after a while, so the archive at Done must run before that happens.
5. **Projects in folders nobody has trusted.** Sessions there run without the project's CLAUDE.md. Adding a project runs a trust probe, a throwaway Haiku session that reports which CLAUDE.md files load, and the project's row warns when the repo has one that doesn't load.
6. **Your own settings reach every session** through `settingSources: ["user", …]`, including all your MCP servers and plugins, which full access lets every role use. The tester is the exception: its turns run with `strictMcpConfig` and only the hive's own browser. The runner sets `permissionMode: "auto"` itself, so changing your own default doesn't change the hive. Your hooks run too: a UserPromptSubmit hook that blocks the hive's message fails the turn with its reason (`docs/changelog/2026-12-10-prompt-blocked-by-a-hook.md`).
7. **Other devices on your tailnet.** There's no pairing, so every device Tailscale lets reach the Mac on the hive's port gets its full access, and so does any node shared into your tailnet: who may reach the Mac is set in Tailscale's own access controls. `GET /api/push/key` gives the shared private push key to any such page, which opens nothing new. A page served on the hive's port by any machine on the tailnet is let in too, as another hive's page (see Backends), and gets the same full access through your browser, even where those access controls keep that machine itself out. The first visit's certificate warning is passed once before the root is trusted, over Tailscale, which already checks the other end, unless HTTPS Certificates are on and the phone opens the Mac's Tailscale name. See `docs/changelog/2026-12-02-mobile-portrait-version.md` and `docs/changelog/2026-12-03-iphone-app-notifications.md`.
8. **A question that waits for you for hours.** The turn that asked holds a `canUseTool` call open until you answer. Whether that holds for hours is untested. If it doesn't, the answer goes to the session as a new turn, as after a restart. The SDK's types also show that a question can resolve on its own after a stretch of idle time (`afkTimeoutMs`), which is untested too.

Copies from an earlier point, fixed-format reports and folder trust were checked on 2026-11-26; the results are in the Feasibility Notes of `CONCEPT.md`.
