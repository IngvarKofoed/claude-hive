# Project Structure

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
