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
| **Project chats** | A project's chat sessions, with no card and no lane: their own tables, turn loop and drafts. Runs in the project's own folder, with a scratch folder of its own, `<dataDir>/chats/<chatId>/` (`chats/scratch.ts`: `listScratch`, `changedPaths`, `resolveScratch`), passed to the session as `addDirs` (the SDK's `additionalDirectories`) and named in a `# Your scratch folder` block before the rulebook block. The files of a reply come from a before and after listing of the folder. A chat turn gets the hive's tools `list_cards`, `read_card`, `make_idea`, `make_phases`, `start_idea` and `edit_idea`, bound to the chat by `Hive.chatTools(chatId)` and handed to `ProjectChats` through its lazy `tools` dep; a Make it an idea or Make it phases draft turn gets none. `ProjectChats.cleanUp` deletes chats idle over 5 days and the oldest past 10 per project, through `delete`, skipping busy ones (a turn, a pending question, `retryOnLift`, being deleted), at startup (`startCleanup`, which also runs it hourly until `close()`) and on create (`docs/specs/2026-12-26-automatic-project-chat-cleanup.md`). |
| **Question router** | Questions in the chat lanes go straight to the page. Questions in hands-off lanes go to the manager ladder. |
| **Spec keeper** | Judges each batch of spec issues as a new turn in the spec writer's session, which carries on after sign-off. |
| **Review gate** | Runs the blind spec review and tracks the spec's hash, so sign-off is only possible on reviewed text. |
| **Git service** | Worktrees, setup, checkpoints, bringing in main, and Ship. |
| **Preview service** | Gives each card's app its own port, and starts and stops it: in Try it, after the seeder on the card's first visit when Check's seeder didn't run (`docs/specs/2026-12-03-test-data-for-try-it.md`), and for the tester's turn in Check, around which it sets the worktree's local data aside and puts it back, after the seeder before the first tester the reviewer passed (`docs/specs/2026-12-02-tester-in-check-for-web-apps.md`, `docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md`). For phones on the tailnet it proxies each running process over HTTPS at its port + 1000. |
| **Network and devices** | Listens on loopback and Tailscale's own addresses on one port, plain HTTP for the Mac's page and HTTPS for devices (`net/`); the hive's own certificate authority, and Tailscale's certificate for the Mac's Tailscale name, picked by SNI (`tls/`); the guard in front of every request (`security.ts`), which also lets in a page served by another hive on the tailnet, with CORS headers (see Backends). There's no pairing: the tailnet decides who gets in. See `docs/architecture/api.md`, The guard (`docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`) and Certificates (`docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md`). |
| **History** | Every event on every card, each lane's changes, and the archive at Done. |
| **Images** | Pasted images and files (`images/store.ts`, `docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md`, `docs/specs/2026-12-27-attach-files-that-aren-t-images.md`): one file per image beside `hive.db`, and each attached file under `<dataDir>/files/<id>/<name>`. Both are one table, owned by a card or a project chat, claimed by the send that carries its marker, cloned for a chat's copy on a card, and deleted with its owner. `ImageStore.addFile` and `readFile` handle files; uploaded and served by `POST` and `GET /api/images` and `POST` and `GET /api/files`. The page downscales an image before it uploads, the server never does. |
| **Notifier** | Sends each new Home entry, each project chat question, each card that landed on main (`Hive.landedNotices()`, `docs/specs/2026-12-25-notification-when-a-card-lands-on-main.md`) and the plan's usage limit while the limit hold offers it (`Hive.limitNotice()`, keyed `limit:<type>@<resetsAt>`, under its own Usage limit switch: `docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md`) as Web Push to every device the backend holds, and nothing macOS-only (`docs/specs/2026-12-19-notifications-from-every-backend-over-we.md`). The rest (gates, retries, the shared key and settings, Stay quiet, the Mac app) is in `docs/architecture/notifier.md`. |

**REST** carries everything you do, and **SSE** (Server-Sent Events) pushes everything that happens. The page keeps one SSE connection open. The one thing the page polls is the header's machine load, `GET /api/load` every 5 s from the top hive alone while the page is in view: an event would make every backend sample all the time and reach every page with numbers only one hive's are shown for (`docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md`). Every list of projects stays current through `project.updated`, `project.deleted` and `projects.reordered`, the one event that carries the order: every project's id, in the new order, sent when `PUT /api/projects/order` changed it; each list applies them with `applyProjectEvent` (`components/projectList.ts`). Chat summaries on the board stay current through the `projectChat.updated` and `projectChat.deleted` events. The header's usage meter and the Usage page stay current through `usage.updated`, sent after every plan-usage read, whenever the limit hold, or how many cards wait for it, changes, and when a subscription is forgotten. The Settings page and the ☰ warning mark stay current through `settings.updated`, sent after every change to the shared set, a device's registration, removal or end, a key adopted, and whenever a device's last send or failure changes (`PushDevices.onChange`); it carries `SettingsResponse`'s shape. A card's Sessions page stays current through `session.updated` (a session's transcript grew, or its turn started or ended: at most once a second per session, and half a second after the message, so Claude Code has written it), `session.delta` (the text being written, for every session, quiet ones included) and `session.activity` (the activity line, background sessions included). A card's Tokens page refetches on `tokens.updated`, sent whenever a turn's row is inserted and whenever its usage is written, setup's and the committer's included, which send no `turn.started` or `turn.ended`; and on `turn.started` and `card.updated`, for a new running row or a new round. A project's Rulebook section on Projects refetches on `rulebook.updated { projectId }`, sent after a Save and whenever a read of the base finds a new blob for the file, unless you're editing it. A card's History page refetches its visits and tokens on `card.updated`, `chat.message`, `turn.started`, `turn.ended` and `tokens.updated`, one fetch at a time. Settings' Other devices panel refetches `GET /api/devices` on `devices.updated`, which has no payload: sent when the address set, the certificate, Tailscale's certificate or its problem, or the listen problems change. The Bin page and the ☰'s Bin count follow `bin.updated { count }`, sent after every stamp, Restore, Delete for good and hour; `card.deleted` also goes out when a card leaves the page for the bin. Every page's names for a hive stay current through `backend.updated { backend }`, sent when its name is set or cleared, which `components/backendNames.ts` applies; it's one of the notifier's `QUIET_EVENTS`. Every stream carries `notification.show { device, note }`, which only the Mac app whose device id it names acts on, through `DesktopStartup` (`components/desktop.ts`); it's one of the notifier's `QUIET_EVENTS`. So does `hive.updating { startedAt }`, sent as Update exits the hive, which `components/hiveUpdates.ts` takes; it's one of `QUIET_EVENTS` too. A project chat's Files list and the files under its replies follow `projectChat.files { chatId }`, sent at most once a second while a turn runs and at every turn's end; it's one of the notifier's `QUIET_EVENTS`. A card page's Test data section follows `seed.updated { cardId, seed }`, sent whenever `Card.seed` is written, in `CardDetail.seed`'s shape (`laterVisit` included), so the page replaces it whole (`docs/specs/2026-12-03-test-data-for-try-it.md`).

## Backends

In `docs/architecture/backends.md`: one backend per machine and none a master, the page's backend list, the backend scope, the merge hook, the cross-origin rule, reach, and the page's copy for a machine that's down.

## Project Structure

```
claude-hive/
├── docs/
├── roles/                     # One Markdown file per role: settings at the top, instructions below
├── scripts/                   # gen-version.mjs; run-hive.mjs, `npm run hive`: runs the backend, and updates it on exit 75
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
│   │       ├── claude-hive.ts      # The backend's entry: Express app, REST, SSE, serves the built page
│   │       ├── needs.ts       # What the backend needs, looked for by file and logged once at startup
│   │       ├── machine.ts     # The backend's own OS and Tailscale label
│   │       ├── update.ts      # Update from Settings: how far behind origin's main, the refusals, the exit with 75
│   │       ├── routes/        # sandboxed.ts: `sendSandboxed`, shared by the mockup and chat-file routes
│   │       ├── projects/      # folders.ts: Add project's folder completion; files.ts: a box's @ list, `ProjectFiles` (each folder's or main's files from git, kept 10 s) and `searchFiles`;
│   │       │                  #   icons.ts: Lucide's catalog from `lucide-static`, read once on first use, for GET /api/project-icons and the icon a PATCH stores
│   │       ├── board/         # Lanes, moves, round limits, loop guard; waits.ts: the Waits for pick check; `parkWaitTarget`, built on `waitPickRefusal`, gives the card a plan's wait names unless it's gone, being deleted, of another project or would loop (a card in Done still counts)
│   │       ├── sessions/      # Session runner, role loading, canUseTool, transcript reader, feed builder;
│   │       │                  #   commands.ts: `SdkCommandLists`, a folder's commands read from Claude Code without a turn, kept 60 s;
│   │       │                  #   userContent.ts: a message's markers as image blocks, capped per message, as the runner sends it
│   │       ├── questions/     # Question router and manager ladder
│   │       ├── chats/         # Project chats: their turn loop, questions and drafts; scratch.ts: a chat's scratch folder
│   │       ├── spec/          # Spec keeper, review gate, spec-format loading; reviewNote.ts: the blind review's Spec note, built and read back
│   │       ├── stats/         # statsView.ts: the Stats view, pure from rows, one cell per project and week
│   │       ├── git/           # Worktrees, setup, checkpoints, ship
│   │       ├── preview/       # Ports, running apps; localData.ts: the tester's set-aside of a worktree's local data;
│   │       │                  #   proxy.ts: a running app for phones at its port + 1000
│   │       ├── net/           # The address set (Tailscale's own addresses, name and CertDomains), the one-port listener, the ranges
│   │       ├── tls/           # The hive's certificate authority: its name-constrained root and the server certificate, via /usr/bin/openssl;
│   │       │                  #   tailscaleCert.ts: Tailscale's certificate for the Mac's name; deviceTls.ts: the choice by SNI
│   │       ├── history/       # Event log, lane diffs, archive; visits.ts: a card's lane history, built from its rows
│   │       ├── images/        # Pasted images: ImageStore, the files in <dataDir>/images and their rows; add, claim, cloneInto, read, the sweep;
│   │       │                  #   svgToPng.ts: an SVG to PNG with resvg-wasm and Inter, for make_idea and make_phases
│   │       ├── load/          # The header's machine load: a lazy sampler, CPU from `os.cpus()`, memory from /proc/meminfo or vm_stat
│   │       ├── usage/         # Plan usage: the /usage read, its tips parser, the service and its timer, the limit hold;
│   │       │                  #   subscriptions.ts: every subscription's last known usage, keyed by organization
│   │       ├── notifications/ # Notifications: the notifier, presence, the shared settings and their upgrade;
│   │       │                  #   push.ts: PushDevices, the shared key and the devices, with their sends;
│   │       │                  #   webPush.ts: Web Push's encryption and VAPID on node:crypto
│   │       ├── rulebook/      # Project rulebooks: the file's format, the rules block and riders, the cache and Save
│   │       └── db/            # SQLite schema and queries
│   ├── desktop/               # The Mac app, Electron: src/main.ts only wires Electron; src/main/ holds each part, tested with
│   │                          #   Electron faked; src/preload.cjs is window.hiveDesktop; src/install/ is `npm run mac-app`
│   │                          #   (build, sign, install, --remove); out/ is the build, git-ignored
│   └── frontend/
│       ├── public/            # Served at the page's root: favicon.svg, the hive's icon on its tile; app-icon.svg, its
│       │                      #   square-cornered twin, rendered to apple-touch-icon.png (180), apple-touch-icon-120.png,
│       │                      #   app-icon-192.png and app-icon-512.png; manifest.webmanifest, which makes the page
│       │                      #   installable; sw.js, the service worker: push, the app's badge, and the page's copy at a Tailscale name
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
├── files/<id>/<name>          # Attached files, each owned by a card or a project chat, deleted with it
├── chats/<chat>/              # A project chat's scratch folder, deleted with the chat
└── logs/
```

Worktrees follow Claude Code's own convention: `<repo>/.claude/worktrees/<card>`.

## Roles

In `docs/architecture/roles.md`: the role files and their front matter, every role's lane, model, what it may change and its session kind, `ROLE_TURNS`, the roles that read the project's cards, and how instructions are appended.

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

In `docs/architecture/versioning.md`: the version and `APP_COMMIT`, baked at build time by `gen-version.mjs`, releases as tags, and CI.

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
| The Mac app | Electron 45.8.2 and `@electron/packager` 20.3.1, pinned exactly in `packages/desktop`; only `npm run mac-app` fetches Electron's binary, so the tests, the typecheck and a Linux backend never need it. Signed with "Claude Hive Local Signing", a self-signed certificate made once with `/usr/bin/openssl` in the login keychain, so its identity stays across rebuilds. It carries the hive's root, read from `GET /api/certificate` and kept only when it's the fingerprint `GET /api/devices` names, and its `setCertificateVerifyProc` trusts a chain signed by it, else Chromium's verdict |
| SVG to PNG | `@resvg/resvg-wasm`, pinned to exactly `2.6.2` in `packages/backend`, with Inter's `.woff2` files from `@fontsource/inter` (a backend dependency too) as its only fonts, Inter for every generic family, no system fonts. For SVGs the chat attaches through its tools; the page's forms draw an SVG to a canvas themselves |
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
