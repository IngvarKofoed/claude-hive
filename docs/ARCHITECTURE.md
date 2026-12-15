# Claude Hive — Architecture

The longer sections live in `docs/architecture/`, one file each, and aren't loaded with it: their headings stay here, each with a line on what its file holds. Read the file before you work on its area.

## Overview

Claude Hive is a local web app. A Node backend runs on your Mac and drives every Claude session through the Claude Agent SDK, and a React page in your browser shows the board. The backend's parts split along one line: **plain code decides where things go, and Claude sessions do the work and the judging.**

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
| **Network and devices** | Listens on loopback and Tailscale's own addresses on one port, plain HTTP for the Mac's page and HTTPS for devices (`net/`); the hive's own certificate authority, and Tailscale's certificate for the Mac's Tailscale name, picked by SNI (`tls/`); the guard in front of every request (`security.ts`). There's no pairing: the tailnet decides who gets in. See `docs/architecture/api.md`, The guard (`docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`) and Certificates (`docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md`). |
| **History** | Every event on every card, each lane's changes, and the archive at Done. |
| **Images** | Pasted images (`images/store.ts`, `docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md`): one file per image beside `hive.db`, owned by a card or a project chat, claimed by the send that carries its marker, cloned for a chat's copy on a card, and deleted with its owner. Uploaded and served by `POST` and `GET /api/images`; the page downscales before it uploads, the server never does. |
| **Notifier** | Sends a macOS notification, through `terminal-notifier`, for each new Home entry, each project chat question, and the plan's usage limit while the limit hold offers it (`Hive.limitNotice()`, keyed `limit:<type>@<resetsAt>`, under its own Usage limit switch: `docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md`). A quiet hit, a chat reply's, a setup's or a project chat's, offers none (`docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md`). A For you entry whose kind maps to null in `NOTIFY_KIND_OF` (only `paused`) is left out of its waits, so neither the Mac nor the iPhone hears of it. It reads `Hive.forYou()` after hub events, `usage.updated` included, seeds what was already waiting at startup, waits 3 s before sending, and gates on the Settings switches and on Stay quiet (below). At send time it fills the saved templates through shared `fillNotification`, the same function the Settings page's examples use, and plays the saved sound (`docs/specs/2026-11-30-notification-sounds-and-texts.md`). The sender attaches the hive's icon to every notification as its image (`-contentImage packages/backend/assets/hive-icon.png`), and sends without it when the file is missing (`docs/specs/2026-11-30-hive-icon-in-the-header-as-favicon-and-i.md`). A second channel sends each ready wait to the iPhone too (`docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md`): `deliver` runs `toMac` (the gate and send above, one try) and `toPhone`, not waited for, behind its own gate in this order: the `phoneNotifications` switch, the wait's kind, the project's `notifyPhone`, Stay quiet, and a subscription. Both gates ask Stay quiet at the same step, after the project's switch (`docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md`): while the `stayQuiet` setting is on, `Presence.whereInFront(channel, idleMinutes × 60 000)` says whether the hive is in front on the Mac, a Mac tab visible and focused while `MacActivity` (`notifications/activity.ts`, two `/usr/sbin/ioreg` calls through `execFile`, each read kept 1 s) says you've used the Mac within the limit and it isn't locked, a read that can't tell counting as away; and on the iPhone, the installed app in front by a report under 60 s old (`APP_REPORT_FRESH_MS`) for the iPhone's gate and under 35 s (`CROSS_DEVICE_FRESH_MS`) for the Mac's. Either one silences the wait on both channels, for good, and the log line names where the hive was in front. `PhonePush` (`notifications/phone.ts`) sends the same filled texts as Web Push to the one subscription the installed app PUT, the title as it is and the subtitle above the message in the body, the path to open, and the Mac's group as its tag. The path is Home's, `/`, for every wait (`PHONE_OPENS`; the Mac's opens the card or chat), and `/settings` for the test notification (`docs/specs/2026-12-04-iphone-notifications-open-home-not-the-c.md`). A send that may pass (the network, the 10 s timeout, 429, a 5xx) is tried again after 5 s, 30 s and 2 min (`PHONE_RETRY_MS`), on in-memory timers keyed by the wait, each try dropped unless the wait is still current and the gate still passes; `close()` clears them. |

**REST** carries everything you do, and **SSE** (Server-Sent Events) pushes everything that happens. The page keeps one SSE connection open. Every list of projects stays current through `project.updated`, `project.deleted` and `projects.reordered`, the one event that carries the order: every project's id, in the new order, sent when `PUT /api/projects/order` changed it; each list applies them with `applyProjectEvent` (`components/projectList.ts`). Chat summaries on the board stay current through the `projectChat.updated` and `projectChat.deleted` events. The header's usage meter and the Usage page stay current through `usage.updated`, sent after every plan-usage read, whenever the limit hold, or how many cards wait for it, changes, and when a subscription is forgotten. The Settings page and the ☰ warning mark stay current through `settings.updated`, sent after every change to the notification switches, sound or texts and whenever whether a notification can reach you changes, the iPhone's status (`PhonePush.onChange`) included. A card's Sessions page stays current through `session.updated` (a session's transcript grew, or its turn started or ended: at most once a second per session, and half a second after the message, so Claude Code has written it), `session.delta` (the text being written, for every session, quiet ones included) and `session.activity` (the activity line, background sessions included). A card's Tokens page refetches on `tokens.updated`, sent whenever a turn's row is inserted and whenever its usage is written, setup's and the committer's included, which send no `turn.started` or `turn.ended`; and on `turn.started` and `card.updated`, for a new running row or a new round. A project's Rulebook section on Projects refetches on `rulebook.updated { projectId }`, sent after a Save and whenever a read of the base finds a new blob for the file, unless you're editing it. A card's History page refetches its visits and tokens on `card.updated`, `chat.message`, `turn.started`, `turn.ended` and `tokens.updated`, one fetch at a time. Settings' Other devices panel refetches `GET /api/devices` on `devices.updated`, which has no payload: sent when the address set, the certificate, Tailscale's certificate or its problem, or the listen problems change. The Bin page and the ☰'s Bin count follow `bin.updated { count }`, sent after every stamp, Restore, Delete for good and hour; `card.deleted` also goes out when a card leaves the page for the bin. A card page's Test data section follows `seed.updated { cardId, seed }`, sent whenever `Card.seed` is written, in `CardDetail.seed`'s shape (`laterVisit` included), so the page replaces it whole (`docs/specs/2026-12-03-test-data-for-try-it.md`).

## Project Structure

```
claude-hive/
├── docs/
├── roles/                     # One Markdown file per role: settings at the top, instructions below
├── packages/
│   ├── shared/                # Types shared by backend and frontend: API bodies, SSE events, role reports;
│   │                          #   prices.ts: the API price table and the Tokens view's types and sums
│   │                          #   specChapters.ts: a spec's chapters and its What you get
│   │                          #   waits.ts: what an idea waits for, Start's reason, and the chain that waits for a card; `planWaitWords`, the plan wait's words, shared by the backend's message and the page
│   │                          #   projectOrder.ts: fillSlots, which fits the shown projects' new order into the stored one
│   │                          #   images.ts: a pasted image's `[[image:<id>]]` marker line, joinImages, splitImages, imagesAsWords, the limits
│   │                          #   commands.ts: a `/` list's ClaudeCommand, commandWord, HIDDEN_COMMANDS, HIVE_COMMAND_NAME, takeFollowUp
│   ├── backend/
│   │   ├── assets/            # hive-icon.png: the notification image, public/favicon.svg rendered at 256 × 256
│   │   └── src/
│   │       ├── server.ts      # Express app: REST, SSE, serves the built page
│   │       ├── routes/
│   │       ├── projects/      # folders.ts: Add project's folder completion; files.ts: a box's @ list, `ProjectFiles` (each folder's or main's files from git, kept 10 s) and `searchFiles`
│   │       ├── board/         # Lanes, moves, round limits, loop guard; waits.ts: the Waits for pick check; `parkWaitTarget`, built on `waitPickRefusal`, gives the card a plan's wait names unless it's gone, being deleted, of another project or would loop (a card in Done still counts)
│   │       ├── sessions/      # Session runner, role loading, canUseTool, transcript reader, feed builder;
│   │       │                  #   commands.ts: `SdkCommandLists`, a folder's commands read from Claude Code without a turn, kept 60 s;
│   │       │                  #   userContent.ts: a message's markers as image blocks, capped per message, as the runner sends it
│   │       ├── questions/     # Question router and manager ladder
│   │       ├── chats/         # Project chats: their turn loop, questions and drafts
│   │       ├── spec/          # Spec keeper, review gate, spec-format loading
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
│   │       ├── notifications/ # Notifications: the notifier, the terminal-notifier sender, presence, settings, system sounds;
│   │       │                  #   activity.ts: the Mac's idle time and lock for Stay quiet, read with ioreg;
│   │       │                  #   webPush.ts: Web Push's encryption and VAPID on node:crypto; phone.ts: the iPhone's subscription and sends
│   │       ├── rulebook/      # Project rulebooks: the file's format, the rules block and riders, the cache and Save
│   │       └── db/            # SQLite schema and queries
│   └── frontend/
│       ├── public/            # Served at the page's root: favicon.svg, the hive's icon on its tile; app-icon.svg, its
│       │                      #   square-cornered twin, rendered to apple-touch-icon.png (180), apple-touch-icon-120.png,
│       │                      #   app-icon-192.png and app-icon-512.png; manifest.webmanifest, which makes the page
│       │                      #   installable; sw.js, the service worker the installed app registers, for push alone
│       └── src/
│           ├── styles/        # tokens.css: every color, font, size, spacing and radius, and nothing else
│           ├── pages/         # Home, Board, Card, Ideas, History, Sessions, Tokens, Lane, Projects, Role prompts, Usage, Settings;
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
- **Instructions are appended** to Claude Code's own system prompt. The project's `CLAUDE.md` and settings still apply (`settingSources: ["user", "project", "local"]`). They are recorded at a session's first turn, so a changed role file reaches only new sessions. A project's rules for every role and for the session's own role come last, after `ROLE_TURNS`' spec-format files, as a `# This project's rulebook` block in `extraInstructions`; with no rule, the request is as it was (see Git, Project rulebook). Every role is told to ask questions with `AskUserQuestion`, never in its reply: a question in prose ends a hands-off turn with nobody to answer it.
- **The spec format** is read from `~/.claude/skills/spec-format/`. `format.md` goes to the spec writer and the planner. The "For the reviewer" part of `review.md` goes to the spec reviewer.

## Sessions

In `docs/architecture/sessions.md`: how a turn runs, the kinds of session, counting tokens, narration, API failures and the limit hold, the current start, ready or waiting, and the role reports.

## Card Moves

In `docs/architecture/card-moves.md`: every move a card makes, as a table: the lane it's in, the event, and where it goes.

## Lane Actions

What you can do to a card in a lane (CONCEPT.md, Lane Actions) is defined once, in `packages/shared/src/laneActions.ts`. `LANE_ACTIONS` lists each lane's actions in display order, and the pure `laneActions(input)` returns the ones on offer, each with its label, whether it's enabled, and why not. It has two readers: the card page runs it on the live `CardDetail`, and `Hive.forYou()` runs it for each listed card, which gives every Home entry its `actions`. An error line's `actions` say which error actions it offers, and only the lane's last chat line offers them. While the card waits for Claude's API (`waiting`), only Stop is on offer, in a lane that lists it; the server refuses Retry, a message and the other moves with "Stop it first." `addError` is typed so that a literal lane accepts only the actions it lists. Park is a lane action in one place only, a plan that has to wait (`docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md`): Plan lists it first after Resume, which only a paused card offers, it's an `ErrorAction`, and it's offered only on a line that carries it, which only the wait line (an error line with `wait`, actions `["park", "retry", "back-to-spec"]`) does, as the main button until the card it names is in Done: then `retry` is primary, since every planner turn brings in the latest main (`docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md`). Its question there is `parkQuestion` with `parkWaitCard` from `shared/park.ts`, the same words ☰'s Park asks, naming the card the idea will wait for. Home's `whatItWants` gives such a line its own kind, `plan-waits` (tag "Plan · waits"), under the Stuck notification switch. Resume (`docs/specs/2026-12-03-pause-before-build.md`) is a lane action that isn't an `ErrorAction`: `resume` first in Plan, offered only while `paused`, primary and never greyed. In Try it, `primary` follows the feedback box: `send-back` while `hasFeedback`, `accept-land` (Accept & land on main, `POST /api/cards/:id/accept { land: true }`) otherwise, and plain `accept` never (`docs/specs/2026-12-08-accept-land-on-main-in-try-it.md`). Pausing is the per-card switch Pause before the planner, not a lane action (`docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md`): `Card.pauseBeforePlanner`, set through `PUT /api/cards/:id/pause-before-planner`, shown by `components/PauseSwitch.tsx` wherever the place's list holds `signoff`, and read by `Hive.signoff` at the move. `back-to-spec` is also offered, enabled, while `paused`. Home's kind `paused` ("Plan · paused") comes from `whatItWants` right after the question and permission checks. The definition decides only what the page offers: the server's guards (`Hive.good`, `signoff`, `retry` and the rest) are unchanged and still decide, from state the page never sees, such as a move under way or git at the moment of landing. The card page's components report each lane action they press, once its call succeeds, through a context in `frontend/src/components/laneActions.ts`; the Card page goes back to Home after any but Stop when the card was opened from there, and so does Park, which isn't a lane action but a card control in the band's ☰ (`docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md`): `shared/park.ts`'s `canPark` decides whether ☰ lists it, mirroring the server's `laneAfter(lane, "park")`, and both go back through `useBackToHome` in `frontend/src/components/fromForYou.ts`. That's read from the location state (React Router's, set by the Home entry's links (its title and its Open link) and by the mini tiles of its In progress column) when the card's frame mounts or its card changes, and the frame remembers it while it stays mounted, through History, Sessions and Tokens. A reload keeps it only on the history entry Home opened: a reload while on History, Sessions or Tokens, or on the card page after a detour through them, forgets it (see `docs/architecture/frontend.md`, The card frame).

## Questions and Permissions

In `docs/architecture/questions-and-permissions.md`: where a session's question goes in each lane, Chat about this, the permissions auto mode passes on, and the manager ladder.

## Restarts and Long Waits

In `docs/architecture/restarts-and-long-waits.md`: how the hive carries on after it stops: one hive per database, cut-off turns, set-aside data, landings, waits for Claude's API and pending retries.

## Spec Keeper and Review Gate

In `docs/architecture/spec-keeper-and-review-gate.md`: the blind review and the sign-off gate, Review & sign off and Send & sign off, the spec keeper's turns and verdicts, Send back and amendments.

## Git

| When | What the git service does |
| --- | --- |
| Project added | Only a repo's top folder is added as it is. An empty folder (`.DS_Store` doesn't count), a new one you confirmed, or a repo's top with no commits and no files gets `git init -b main` (skipped when there's already a `.git`, where `HEAD` is pointed at `main`) and an empty first commit in your own git identity; a failed commit leaves the folder as it was. A folder with files that isn't a repo, a folder inside a repo, a worktree and git's own data are refused, naming the repo by its main checkout (by its bare repo or git dir when git knows no checkout) |
| Card enters Refine | `git worktree add <repo>/.claude/worktrees/<card> -b hive/<card> <base>`, where the base is a freshly fetched `origin/main`, or main without a remote; then the worktree's setup in the background. A setup session picks the git-ignored local files the app needs, and the hive copies them: never over an existing file, as copy-on-write clones, never from outside the checkout. The session installs dependencies, points the app's data into the worktree's `.hive-data/` (made by the hive at every setup start), and works out how to start the app and its tests on the card's ports, marking the one process you open to try the app. |
| Card enters Mockup | The card's folder `docs/mockups/<card>/` is made, named after the worktree. Keep commits it alone with `commitFile`; sign-off deletes one you didn't keep. |
| Mockup versions | One worktree per version, branched from the card's. The designer builds them one after another. The ones you don't pick are removed. |
| Each lane exit | A checkpoint commit on `hive/<card>` of everything left (`git add -A`, with `--no-verify`, since a checkpoint never lands on main), never over an unfinished merge. The lane's diff is saved to the card's history. Check, which changes nothing, makes none. |
| A planner turn starts (sign-off, Resume, Retry), outside an amendment | The same merge of the base as Build's, before the turn, by `bringInMainForPlan` (`docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md`). A merge that stops on conflicts is aborted, and an unfinished merge already there is left alone: the planner reads the branch as it was, and Build brings the base in. What it did is a note in Plan and the paragraph the planner's message opens with, which Retry replaces. An amendment's planner plans from the branch Check passed. |
| Build starts | Merge the base into `hive/<card>`: a freshly fetched `origin/main`, or local main without a remote (a merge, never a rebase). A merge that stops on conflicts, or that git refuses, is told to the developer as its first job. The card shows how many commits it's behind. |
| Ship | One card per project at a time, the others waiting in the project's queue in the order you pressed: Land on main (the approval) → fetch → squash onto the base with `merge-tree` and `commit-tree`, touching no working folder; a conflict goes to Build → the message from the `committer` session, with `Spec:` and `Hive-Card:` lines → switch the worktree to the commit and run the setup's test command → `git push origin <commit>:refs/heads/main`, never forced (squash again if main moved, up to 3 times), or a fast-forward of local main without a remote → update your checkout's main only when it's safe → remove the worktree and branch, and every branch of the card's `park` events, a failure a Ship note |
| Park / Drop | Park commits the checkpoint "Parked (unfinished): <title>", removes the worktree and keeps the branch. Drop (unbuilt) removes the worktree and keeps every branch the card has had for a while |
| Delete | Nothing: the card is stopped and stamped binned (`cards.binned`), its worktree and branches kept (`docs/specs/2026-12-14-bin-for-deleted-cards.md`). |
| Delete for good (the bin's hour, Delete for good, Empty the bin, a project's removal) | `git worktree remove --force`, or `git worktree prune` when the folder is already gone, then `git branch -D hive/<card>`, and every branch of the `park` events of the card and of the ideas in its waiting chain that still exists, each failure reported in `left`. A step that fails is reported, and the card is deleted anyway. |

Ship never touches uncommitted work in your checkout. It updates your checkout's main only when main isn't checked out there, or it is and the checkout is clean. Otherwise it tells you, and in a project with no remote it waits.

**Project rulebook** (`docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md`). A project's rules live in its repo, in `docs/hive/rulebook.md` on the base: `## Every role` and `## <role>` headings with `- ` rules (`rulebook/format.ts`). They aren't in SQLite.

- **`Rulebooks`** (`rulebook/index.ts`) holds each project's parsed rulebook in memory, so `startTurn` and its callers stay synchronous: the file's blob id, its groups, the lines that aren't rules, and its last commit on the base. It reads `git rev-parse <base>:docs/hive/rulebook.md` against the base as last fetched, never fetching, and reads the file only when the blob changed; a git error keeps the last value. It reads at startup before `recoverAfterRestart`, for a project when it's added, after each Save, on every `GET` of a rulebook, and once a minute. A push from elsewhere arrives once some fetch (a card's, Ship's, a Save's) brings it in.
- **What sessions get.** `startTurn` appends `rulesBlock()` for the card's project and `session.role` after the role's spec-format files, and so do the committer's turn and project chats. The block says a rule wins on how the work is done, never over which files the role may change, its report, or asking through `AskUserQuestion`, and tells the session to put the rules that bear on a subagent's work in that subagent's brief, since subagents don't get the block. A role that rides in another session's message (spec keeper, feedback reader, spec amender, idea draft) gets `riderRules()`, its own rules only, right after its instructions in that message. The keeper's `answers` turn gets none.
- **Save** (`PUT /api/projects/:id/rulebook`) makes one commit on the base that changes only the file, with `commitFileOnBase` in `git/rulebook.ts`: a temporary `GIT_INDEX_FILE` loaded with `read-tree <base>`, the new blob added or the path removed, `write-tree`, `commit-tree`. No working folder, HEAD or index is touched. It's refused when the file's blob on the base isn't the one the page started editing from (`moved`, with **Save over it**), and without a remote while main is checked out with uncommitted changes. Then it pushes with `pushMain` (or moves local main without a remote), building the commit again up to 3 times if main moved, and your checkout's main follows with `moveLocalMain` when that's safe, as after a landing: a clean checkout on main is fast-forwarded and gains the file, and uncommitted work is never touched. A local main ahead of origin doesn't stop it, since nothing local is pushed with it. One Save per project at a time; it doesn't take Ship's landing lock.

## Preview Service

- **Each project sets a run command** that takes its port from an environment variable.
- **Each card has a block of 10 ports** from 5200–5999, assigned when its setup starts and checked free. The setup works out how to start the app on them: each process's command, folder and port.
- **The data folder** is `<worktree>/.hive-data/`, made by `ensureDataFolder` in `git/index.ts` at every setup start and every seeder start, with a `.gitignore` of `*` written only when it's missing, so the folder is git-ignored in any project without touching a tracked file or `.git/info/exclude`. Setup's message names it by its absolute path, and setup points the app's own data there where a variable or flag allows; a git-ignored data file copied from your checkout stays where it is. Being git-ignored, the tester's set-aside carries it as one entry, Park's checkpoint leaves it out, and the worktree's removal takes it (`docs/specs/2026-12-03-test-data-for-try-it.md`).
- **In Try it the hive runs the app** from those commands, as its own child processes, each in its own process group: it starts when the card enters Try it, or once the seeder has ended on the card's first visit, and stops on Stop, when the card leaves Try it, when Retry or Prepare test data again runs the seeder again, and when the hive exits. The hive doesn't run the app during the seeder's turn: the seeder may start it briefly with setup's commands on the card's ports, and the ports are swept from inside the worktree before Try it's app starts. Each command is checked first: its port must be the card's, its folder inside the worktree. The page shows each process's state, link and last output lines.
- **In Check it runs the app for the tester's turn only** (`docs/specs/2026-12-02-tester-in-check-for-web-apps.md`), with the same runner and checks. The seeder before the first tester the reviewer passed runs before the set-aside, with no app of the hive's running, so the put back restores its data, not the empty data (`docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md`): every path that starts or resumes a tester turn begins the run first (ports swept, local data set aside, app started and waited for), and every path that ends one, or makes it wait for Claude's API, ends the run (app stopped and forgotten, ports swept, data put back). The run counts as the tester working, turn or no turn: Stop during its begin ends it, Prepare it again is refused, and Delete stops a set-aside under way or waits for a put back, then drops the copy. Try it still starts its own app afresh.
- **The local data** is the worktree's git-ignored entries, junk left out, as `listLocalFiles` lists them for setup (`preview/localData.ts`). `setAside` clones them into `<data dir>/set-aside/<card>/files/` and writes `entries.json` last; `putBack` removes git-ignored entries that appeared meanwhile, replaces each listed one with its copy, and deletes the folder, never touching junk, tracked paths, `.git` or `.claude/worktrees`. The folder on disk is the record, so a restart puts the data back too.
  - **The data folder is the exception to junk:** `.hive-data/` is always one entry, even when a junk-named folder inside it would have made `listLocalFiles` split it up or leave it out, and it's put back exactly, junk names inside it removed or replaced like anything else, its `.gitignore` made again first when the run deleted it. A test repo's `.claude/worktrees/` inside it is the app's data (`docs/changelog/2026-12-03-data-folder-put-back-exactly.md`).
- **It keeps a list of what it started** and only ever stops those processes. Besides those, when a card leaves Build, Check or Try it, the hive stops what listens on the card's ports from inside its worktree, whoever started it.
- **For a phone** (`preview/proxy.ts`, `docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`) each process that starts or runs on port P gets an HTTPS listener at P + 1000 (6200–6999), on the set's Tailscale addresses only, never loopback, closed when it stops. Any device that reaches it over Tailscale gets in. It forwards every request and WebSocket upgrade to `localhost:P` (`::1`, then `127.0.0.1`) with Host set to `localhost:P`, Origin and Referer rewritten from the device's own page to `http://localhost:P`, and `x-hive-device-proxy: 1` added. The app's answers come back with a Location at `localhost:P` pointed at the device's host and P + 1000, and with no Clear-Site-Data, upgrade answers included. A status the browser can't be sent is a 502. `AppProcess.devicePort` says where a device opens it, or null with "Can't open from other devices: port … is taken on the Mac.", also when another program holds the port on all addresses, which `lsof` tells (`heldOnAllAddresses` in `preview/ports.ts`): the hive binds loopback and Tailscale's addresses, nothing else, not even to check a port.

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
| Notifications | `terminal-notifier` 3.x from Homebrew, not bundled: run with `execFile` and an argument array, no shell. macOS's own `afplay` plays a sound from `/System/Library/Sounds` for Settings' ▶, the same way. The iPhone's go out as standard Web Push through Apple's push service: RFC 8291's `aes128gcm` encryption and RFC 8292's VAPID (ES256), written on `node:crypto` in `notifications/webPush.ts` and checked against RFC 8291's Appendix A vector; no `web-push` package |
| TLS | The hive's own certificate authority, made with macOS's `/usr/bin/openssl` (LibreSSL) through `execFile`; no npm dependency. Tailscale's certificate for the Mac's Tailscale name, from `tailscale cert` (Let's Encrypt), while HTTPS Certificates are on for the tailnet |
| QR code | `uqr`, drawn as SVG cells in token colors |
| Hosting | Your Mac: `127.0.0.1` and `::1` for the Mac's own page over plain HTTP, and Tailscale's own addresses over HTTPS for other devices, on the same port; never `0.0.0.0`, `::`, a local-network or a public address |

The page can start sessions that run commands on your machine, so nothing but the Mac's own page and devices on your tailnet may reach it, over HTTPS with the hive's own certificate, or Tailscale's for the Mac's Tailscale name. There's no pairing: Tailscale decides who that is (`docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`).

## Risks to Check First

1. **Subscription limits** with several sessions running at once. The header's usage meter and the Usage page show every window `/usage` reports (`docs/specs/2026-11-29-usage-status.md`), but how the hive should pace itself near the limits is still open.
2. **Several copies of one app running side by side:** ports, local databases, and file watchers that also see `.claude/worktrees`. Each card's own ports and copied local files cover the first two for apps whose ports can be set from outside; a port fixed in a tracked file, a server database and file watchers remain.
3. **Comparing screens with the mockup:** the tester opens a kept mockup's pages beside the app and reports the differences in words, as spec issues. Whether its judgment is reliable enough, or a pixel diff is needed, is still open.
4. **Session archive:** Claude Code deletes old session files after a while, so the archive at Done must run before that happens.
5. **Projects in folders nobody has trusted.** Sessions there run without the project's CLAUDE.md. Adding a project runs a trust probe, a throwaway Haiku session that reports which CLAUDE.md files load, and the project's row warns when the repo has one that doesn't load.
6. **Your own settings reach every session** through `settingSources: ["user", …]`, including all your MCP servers and plugins, which full access lets every role use. The tester is the exception: its turns run with `strictMcpConfig` and only the hive's own browser. The runner sets `permissionMode: "auto"` itself, so changing your own default doesn't change the hive. Your hooks run too: a UserPromptSubmit hook that blocks the hive's message fails the turn with its reason (`docs/changelog/2026-12-10-prompt-blocked-by-a-hook.md`).
7. **Other devices on your tailnet.** There's no pairing, so every device Tailscale lets reach the Mac on the hive's port gets its full access, and so does any node shared into your tailnet: who may reach the Mac is set in Tailscale's own access controls. The first visit's certificate warning is passed once before the root is trusted, over Tailscale, which already checks the other end, unless HTTPS Certificates are on and the phone opens the Mac's Tailscale name. See `docs/changelog/2026-12-02-mobile-portrait-version.md` and `docs/changelog/2026-12-03-iphone-app-notifications.md`.
8. **A question that waits for you for hours.** The turn that asked holds a `canUseTool` call open until you answer. Whether that holds for hours is untested. If it doesn't, the answer goes to the session as a new turn, as after a restart. The SDK's types also show that a question can resolve on its own after a stretch of idle time (`afkTimeoutMs`), which is untested too.

Copies from an earlier point, fixed-format reports and folder trust were checked on 2026-11-26; the results are in the Feasibility Notes of `CONCEPT.md`.
