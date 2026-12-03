# Claude Hive — Architecture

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
| **Session runner** | Starts, resumes and stops sessions. Applies each role's instructions and model, and runs every session with full access in auto mode. Catches questions through `canUseTool`. |
| **Project chats** | A project's chat sessions, with no card and no lane: their own tables, turn loop and drafts. Runs in the project's own folder. |
| **Question router** | Questions in the chat lanes go straight to the page. Questions in hands-off lanes go to the manager ladder. |
| **Spec keeper** | Judges each batch of spec issues as a new turn in the spec writer's session, which carries on after sign-off. |
| **Review gate** | Runs the blind spec review and tracks the spec's hash, so sign-off is only possible on reviewed text. |
| **Git service** | Worktrees, setup, checkpoints, bringing in main, and Ship. |
| **Preview service** | Gives each card's app its own port, and starts and stops it: in Try it, and for the tester's turn in Check, around which it sets the worktree's local data aside and puts it back (`docs/specs/2026-12-02-tester-in-check-for-web-apps.md`). For phones on the tailnet it proxies each running process over HTTPS at its port + 1000. |
| **Network and devices** | Listens on loopback and Tailscale's own addresses on one port, plain HTTP for the Mac's page and HTTPS for devices (`net/`); the hive's own certificate authority (`tls/`); the guard in front of every request (`security.ts`). There's no pairing: the tailnet decides who gets in. See API, The guard (`docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`). |
| **History** | Every event on every card, each lane's changes, and the archive at Done. |
| **Notifier** | Sends a macOS notification, through `terminal-notifier`, for each new Home entry, each project chat question, and the plan's usage limit while the limit hold offers it (`Hive.limitNotice()`, keyed `limit:<type>@<resetsAt>`, under its own Usage limit switch: `docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md`). A quiet hit, a chat reply's, a setup's or a project chat's, offers none (`docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md`). It reads `Hive.forYou()` after hub events, `usage.updated` included, seeds what was already waiting at startup, waits 3 s before sending, and gates on the Settings switches and on whether the page is in front. At send time it fills the saved templates through shared `fillNotification`, the same function the Settings page's examples use, and plays the saved sound (`docs/specs/2026-11-30-notification-sounds-and-texts.md`). The sender attaches the hive's icon to every notification as its image (`-contentImage packages/backend/assets/hive-icon.png`), and sends without it when the file is missing (`docs/specs/2026-11-30-hive-icon-in-the-header-as-favicon-and-i.md`). |

**REST** carries everything you do, and **SSE** (Server-Sent Events) pushes everything that happens. The page keeps one SSE connection open. Every list of projects stays current through `project.updated`, `project.deleted` and `projects.reordered`, the one event that carries the order: every project's id, in the new order, sent when `PUT /api/projects/order` changed it; each list applies them with `applyProjectEvent` (`components/projectList.ts`). Chat summaries on the board stay current through the `projectChat.updated` and `projectChat.deleted` events. The header's usage meter and the Usage page stay current through `usage.updated`, sent after every plan-usage read and whenever the limit hold, or how many cards wait for it, changes. The Settings page and the ☰ warning mark stay current through `settings.updated`, sent after every change to the notification switches, sound or texts and whenever whether a notification can reach you changes. A card's Sessions page stays current through `session.updated` (a session's transcript grew, or its turn started or ended: at most once a second per session, and half a second after the message, so Claude Code has written it), `session.delta` (the text being written, for every session, quiet ones included) and `session.activity` (the activity line, background sessions included). A card's Tokens page refetches on `tokens.updated`, sent whenever a turn's row is inserted and whenever its usage is written, setup's and the committer's included, which send no `turn.started` or `turn.ended`; and on `turn.started` and `card.updated`, for a new running row or a new round. A project's Rulebook section on Projects refetches on `rulebook.updated { projectId }`, sent after a Save and whenever a read of the base finds a new blob for the file, unless you're editing it. A card's History page refetches its visits and tokens on `card.updated`, `chat.message`, `turn.started`, `turn.ended` and `tokens.updated`, one fetch at a time. Settings' Other devices panel refetches `GET /api/devices` on `devices.updated`, which has no payload: sent when the address set, the certificate or the listen problems change.

## Project Structure

```
claude-hive/
├── docs/
├── roles/                     # One Markdown file per role: settings at the top, instructions below
├── packages/
│   ├── shared/                # Types shared by backend and frontend: API bodies, SSE events, role reports;
│   │                          #   prices.ts: the API price table and the Tokens view's types and sums
│   │                          #   specChapters.ts: a spec's chapters and its What you get
│   │                          #   waits.ts: what an idea waits for, Start's reason, and the chain that waits for a card
│   │                          #   projectOrder.ts: fillSlots, which fits the shown projects' new order into the stored one
│   ├── backend/
│   │   ├── assets/            # hive-icon.png: the notification image, public/favicon.svg rendered at 256 × 256
│   │   └── src/
│   │       ├── server.ts      # Express app: REST, SSE, serves the built page
│   │       ├── routes/
│   │       ├── board/         # Lanes, moves, round limits, loop guard; waits.ts: the Waits for pick check
│   │       ├── sessions/      # Session runner, role loading, canUseTool, transcript reader, feed builder
│   │       ├── questions/     # Question router and manager ladder
│   │       ├── chats/         # Project chats: their turn loop, questions and drafts
│   │       ├── spec/          # Spec keeper, review gate, spec-format loading
│   │       ├── git/           # Worktrees, setup, checkpoints, ship
│   │       ├── preview/       # Ports, running apps; localData.ts: the tester's set-aside of a worktree's local data;
│   │       │                  #   proxy.ts: a running app for phones at its port + 1000
│   │       ├── net/           # The address set (Tailscale's own addresses and name), the one-port listener, the ranges
│   │       ├── tls/           # The hive's certificate authority: its name-constrained root and the server certificate, via /usr/bin/openssl
│   │       ├── history/       # Event log, lane diffs, archive; visits.ts: a card's lane history, built from its rows
│   │       ├── usage/         # Plan usage: the /usage read, its tips parser, the service and its timer, the limit hold
│   │       ├── notifications/ # macOS notifications: the notifier, the terminal-notifier sender, presence, settings, system sounds
│   │       ├── rulebook/      # Project rulebooks: the file's format, the rules block and riders, the cache and Save
│   │       └── db/            # SQLite schema and queries
│   └── frontend/
│       ├── public/            # Served at the page's root: favicon.svg, the hive's icon on its tile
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
└── logs/
```

Worktrees follow Claude Code's own convention: `<repo>/.claude/worktrees/<card>`.

## Roles

A role is a Markdown file in `roles/`: settings at the top, instructions below. It's the same shape as Claude Code's own agent files.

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
| `project-chat` | A project's chat, not a lane | Opus | Nothing; reads the person's checkout | Conversation, one per chat, run in the project's folder |
| `idea-draft` | A project's chat, not a lane | Opus | Nothing | Instructions that ride in the chat's session, at the top of each draft message, with the report `IDEA_DRAFT_SCHEMA { status, reason, title, text }`, listed in `ROLE_TURNS` |
| `phases-draft` | A project's chat, not a lane | Opus | Nothing; plans nothing of its own | Make it phases: instructions that ride in the chat's session, at the top of the draft message, with the report `PHASES_DRAFT_SCHEMA { status, reason, phases: [{ title, text }] }`, listed in `ROLE_TURNS` |
| `spec-reviewer` | Spec | Fable | Nothing; reads only the spec file and `review.md` | One-off, blind; kept on disk for the card's Sessions page, never resumed |
| `committer` | Ship | Sonnet | Nothing; writes the commit message a card lands with | One-off; kept on disk for the card's Sessions page, never resumed |

- **One developer per card.** When the spec's Implementation strategy calls for several agents, the developer session runs them as its own subagents. So a card has one developer report, one session to resume, and one session committing in its worktree.
- **The developer is always Opus.** It does the plan's Opus chunks itself and gives each chunk on another model to a subagent on that model, through Claude Code's Agent tool. It merges, integrates, tests and reports on every card.
- **Every session has the same full access,** in Claude Code's auto mode, which the runner sets itself. A role's limits are only in its instructions: they say what the session is and whether it may change code. A reviewer doesn't edit because it's told not to, and nothing else stops it. A per-role permissions policy is parked.
- **What a role gets beyond its file** is in one table, `ROLE_TURNS` in `hive.ts`: the spec-format files appended after its instructions, the report schema its turns end with, the hive's own tools it's offered, whether Claude Code's task-list tools are switched on (the developer's are, for its checklist), and `browser`: a headless browser of its own, Playwright's MCP server run over stdio as `browser` with the hive's own Node, `--headless --isolated` and an output folder outside the worktree, with `strictMcpConfig` so none of your MCP servers reach the session (the tester's). Every turn is started from it, and the Role prompts page reads it too, so the page shows what sessions really get.
- **Instructions are appended** to Claude Code's own system prompt. The project's `CLAUDE.md` and settings still apply (`settingSources: ["user", "project", "local"]`). They are recorded at a session's first turn, so a changed role file reaches only new sessions. A project's rules for every role and for the session's own role come last, after `ROLE_TURNS`' spec-format files, as a `# This project's rulebook` block in `extraInstructions`; with no rule, the request is as it was (see Git, Project rulebook). Every role is told to ask questions with `AskUserQuestion`, never in its reply: a question in prose ends a hands-off turn with nobody to answer it.
- **The spec format** is read from `~/.claude/skills/spec-format/`. `format.md` goes to the spec writer and the planner. The "For the reviewer" part of `review.md` goes to the spec reviewer.

## Sessions

Each turn of a session is one `query()` call. Its prompt is an input stream, so a message you send while a session is busy joins the running turn, and **Stop** calls `interrupt()`. When the turn ends, the Claude Code process exits. **Nothing runs between turns.**

```ts
query({
  prompt: inputStream,
  options: {
    cwd: card.worktreePath,
    sessionId,                       // first turn: chosen by the hive, so it can always be resumed
    resume,                          // every later turn
    systemPrompt: { type: "preset", preset: "claude_code", append: role.instructions },
    model: role.model,
    permissionMode: "auto",          // every session: full access; the role's instructions set its limits
    settingSources: ["user", "project", "local"],
    outputFormat: role.report,       // hands-off roles: a fixed-format report the board engine routes on
    includePartialMessages: true,    // text streams to the page as it's written
    forwardSubagentText: true,       // subagents' text-only messages too, so their usage is counted
    mcpServers: { hive },            // the hive's own tools, in-process: write_brief, copy_local_files, set_mockup, set_status
    allowedTools: hiveToolNames,     // the hive's own tools never wait on a permission check
    canUseTool,                      // questions, and anything auto mode passes on
  },
});
```

| Kind | Used for | How |
| --- | --- | --- |
| **Conversation** | Refine, Mockup, Spec: chats with you; the spec keeper after sign-off; project chats | One session per card per lane, resumed on every message, and again when feedback sends the card back. The designer builds mockup versions one after another in its session, resumed in each version's worktree. The spec writer's session carries on after sign-off, and each batch of spec issues is a new turn in it. A project chat has one session for its whole life, with no card, run in the project's own folder; `ProjectChats` drives the session runner itself. |
| **Work** | Plan, Build, Check | One session per card per lane. A card sent back resumes the same developer. Reviewer and tester start fresh each round. |
| **One-off** | Manager, spec reviewer, committer | A new session, never resumed after its one answer. Claude Code keeps its transcript, so the card's Sessions page lists the spec reviewer's and the committer's with their feeds |

**Counting tokens** (`docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md`). The runner feeds every SDK message of a turn, the subagents' included, to a `TokenCounter` (`sessions/tokenCounter.ts`). It counts each API response once, by `message.id`, at the largest figures seen for it, under `message.model`, and splits the session's own responses from each subagent's by `parent_tool_use_id`. An assistant message carries the figures from its response's start; the final ones come with the response's `message_delta` stream event, which the counter reads too. A subagent's stream events don't reach the host, so its output tokens are counted low (`docs/changelog/2026-11-29-card-token-usage.md`). An Agent or Task call names its subagent; Claude Code's `<synthetic>` messages are skipped. The turn's outcome carries the count, a stopped or failed turn's too, and `HiveDb.endTurn` stores it on the turn's row. Claude Code's calls outside the conversation (compaction, titles, auto mode's classifier) never arrive as messages, so they aren't counted. Dollars are worked out when the page reads them, from `PRICES` in `shared/prices.ts`, never stored.

**API failures** (`docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md`). The runner reads the turn's own messages for Claude's API failing it: an assistant message with `error` set (the `<synthetic>` failure, kept as the cause and never sent as a chat bubble), and the last `rate_limit_event` with `status: "rejected"` (its `rateLimitType` and `resetsAt`). A result with `is_error` ends the turn as an error at once; a later throw from the iterator doesn't replace it. The outcome carries `apiError`, from `classifyApiError()` in `sessions/apiError.ts`: `limit` (`rate_limit` and a rejected event, or the message's own `apiErrorParams`, or Claude Code's "You've hit your" words as the last fallback), `passing` (`overloaded`, `server_error`, or a rate limit that isn't the plan's) or `other`.

- **The limit hold** (`usage/limitHold.ts`) is one for the whole hive, stored in the `usageLimit` setting: the limit hit, when it resets (from the event, or the last usage read's matching window), and whether a read may lift it. Any limit a turn hits sets it, a project chat's included, and it keeps the later reset. A chat reply's, a setup's and a project chat's hit is quiet (`hit({ quiet: true })`, `docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md`): it records the limit as notified but offers no notification, so a later hands-off hit of the same limit and reset is silent too, and a quiet hit that moves a standing hold to a later reset keeps the notice it offers. It lifts at the reset plus 30 s, on a read whose matching window is below 100% or resets more than a minute away (once per reset; every 15 minutes at most with no reset known), and on Retry all (`POST /api/usage/retry-all`). The usage service reads every minute while it stands, and every 5 minutes after.
- **The wait** is `Card.waiting`. `waitsOnApi` decides which turns wait: the planner's, developer's, reviewer's, tester's and blind reviewer's, and the spec writer's while `judging`, while an amendment you haven't taken over is open, or while `reviewApplying` is set. At the top of `startTurn`'s end handler, before the per-role dispatch, such a turn that ended on a `limit` or `passing` failure goes to `waitOrStop()`, and the role's own handler doesn't run, so nothing it would clear is cleared. `startTurn` holds a hands-off turn back while the hold stands, after its message is stored and before its turn row exists; `review()` and Ship's committer check the same way. When the hold lifts, `carryOnAll` carries each waiting card on, oldest first: the same session's turn with Retry's options, told why it stopped through `carryOnMessage()` (the restart path's words), or its stored message for a turn that never started; the blind review as Review starts it; the landing as Retry starts it, one press at a time.
- **A pending retry** (`docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md`) is how a turn that isn't hands-off waits: `Session.retryOnLift` or `Chat.retryOnLift`, the time of the hit, and not `Card.waiting`, so the card stays ● needs you, on Home and open to messages, and isn't counted in the header. The `!handsOff` branch of `startTurn`'s end handler sets it on a limit, beside `plainLimitLine()`, and the role's handler runs as before; `ProjectChats.onTurnEnded` sets it for a chat turn, not a draft. `deliver()` and `ProjectChats.send()` append a message written meanwhile to `lastMessage`, with `heldMessageLine()`, while the hold stands. It's cleared when a turn starts on the session, in `HiveDb.updateCard` on a lane change (a setup's survives `SETUP_RETRY_LANES`: Refine, Mockup, Spec, Plan, Try it), by `review()` for the spec writer and `startSetup` for earlier setups, and with the card's or chat's rows. When the hold lifts, `carryOnAll` puts the sessions in the same list as the waiting cards, by their own time: a talk session runs `startTurn` with its `lastMessage` and Retry's options, after "`<why>` The product owner carries on." (`liftWhy()`), and a setup runs `startSetup` after "`<why>` The worktree's setup runs again." A last check (the card exists, isn't deleted or moving, is in the session's lane, nothing runs on the session) only guards against races. `ProjectChats` registers its own `onLift`, and runs `begin(chatId, lastMessage)` after "`<why>` The chat carries on."
- **A passing failure** waits 30 s, 2 min and 5 min (`API_RETRY_MS`) on an `api` wait, and the same turn runs again each time (the blind review as a new review, its count kept on the card). While the retried turn runs, the wait is `running` and the card is an ordinary running turn: your messages reach it, and a turn that stops being hands-off meanwhile (you took its amendment over) ends the wait; a fourth gives the role's own failure handler the line "The reviewer failed 4 times in 8 min: Claude's API is overloaded." The committer's retries run inside its landing instead, and its API failures no longer fall back to a message from the card.

**The current start** (`docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md`). `cards.parked_at` cuts the per-card reads that serve the card page and the roles to the rows strictly after it: `getSessionFor`, the chat reads (`chatsByLane`, `chatFor`, `lastChatItem`, except the Ideas lane's chat, which is the idea's), `eventsOf`, `issuesFor`, `amendmentsFor` and `decisionsFor`. The cut is in SQL, against `(SELECT parked_at FROM cards WHERE id = ?)`, so no caller passes the stamp. `{ all: true }` skips it; History, Tokens, Sessions and Delete read every row. Numbers (lane visits, amendments) keep counting across starts. A new start finds no earlier session, so it makes new ones.

- **Park holds the card's `moving` mark,** so messages, Retry and Review are refused. Answers to any question, Chat about this, Send back, Set up again and the app's Start and Restart are refused too, with "This card is moving. Try again in a moment." Stop does nothing meanwhile: Park is stopping everything, and a Park that fails ends it as Stop would. The hive's own starters stand down for a card being parked (`gone()` counts it): a hold lift's carry-on, pending retries, a setup still listing files and a tester's run beginning, which Park waits for and ends.
- **Park marks each session it stops** (`parkedSessions`). A marked session's mid-turn writes are dropped (chat lines, checklist, activity, pulse, and the hive tools `write_brief`, `set_mockup`, `set_status` and `copy_local_files`), `canUseTool` denies with interrupt, and its turn end stores the turn row and usage, clears `turnRunning` and stands down, however late. Park waits up to 30 s for the turns (`parkWaitMs` in `HiveDeps`, so tests can shorten it).

**Ready or waiting** (`docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md`). The three talk roles, product owner, designer and spec writer, end every turn with the `set_status` hive tool: `ready`, or `waiting` with `waitingFor`, a few words cut to one line of 120 characters. It's stored as `Card.turnStatus` and sent on `CardSummary`, so the page follows it live. The session judges and plain code only shows it: it never moves a card, and the confirmation it adds is the page asking, never a server guard.

- **It speaks only for the turn that said it.** `startTurn` clears it when a talk role's turn starts (not a keeper turn or the background setup), `canUseTool` when a question or permission opens, the turn's end handler when a talk turn fails or stops, and `HiveDb.updateCard` whenever the lane changes. A call during a keeper turn (`judging` set) isn't recorded.
- **Home:** `whatItWants` makes a `ready` status its own kind, `ready`, under the "Ready for you" notification switch; a `waiting` stays `your-turn` with "Waiting for your reply: …". A question, a permission, an error line and Spec's `sign-off` / `review-again` lines still come first. `waitingFor` is the session's words, but a tool field, as a question's text is: never a reading of chat prose.
- **The confirmation:** `laneActions` sets `confirm` on Good, Good · skip, Keep, Don't keep, Review, Review & sign off and Sign off while the status is `waiting`. The card page's `useLaneActionPress` and Home's `ForYouEntry` both open a confirm row for it.
- **The hive's own sign-off:** a spec writer turn that ends cleanly with `waiting` runs `waitingEndsSignoff` before the turn's handler: it clears `signoffAfterReview` and `signoffAfterAnswers`, takes an open amendment you haven't taken over (`takenOver`), and notes "The spec writer is waiting for your reply, so Sign off is yours." An amendment's own turn is taken over, with its note, in `onAmendmentEnded` instead, and only once its report arrived: a missing or blocked report still fails with Retry.
- **Chat about this** on a card's talk lane appends `sayWaiting()` to the talk text, so a session started before its role file said so still says `waiting`. Project chats share `chatResult` and have no `set_status`, so it isn't part of it.

**Role reports.** Each hands-off role ends its turn with a report checked against a JSON schema (`outputFormat`). The board engine routes on its fields, never on prose:

- **planner:** the steps, the chunks with the files each owns, the tests, and how each step is checked. The report is the plan: it's stored on the card, with no hive tool and no file in the repo;
- **spec reviewer:** findings, each a `decision` or a `fix`, with where, what's at stake, and the options;
- **developer:** what was built, departures from the plan, issues, and decisions made without you;
- **reviewer:** bugs, each with where in the code and what's wrong, which fail the round; and spec issues, in the developer's shape;
- **tester:** each How-to-verify bullet by the number the hive gave it in its message, marked `pass`, `fail` or `cant-verify`, with evidence in words; what comparing the kept mockup found; spec issues in the developer's shape; and what it changed in what's shared with your checkout. The hive joins the results to the bullets it read from the spec by number: an unknown number is dropped, a repeat keeps its first entry, and a missing one is `cant-verify`. A `fail`, and an app process that didn't come up, are bugs through `roundBugs()` in `board/moves.ts`, so `laneAfterCheck` counts them with the reviewer's;
- **spec keeper:** one judgment for each open issue, with `issueId`, `verdict` (`spec-wrong`, `code-wrong` or `no-change`), `level` (`minor`, `changes-signoff` or `severe`), `reason`, `recommendation` (for `changes-signoff` and `severe`), `repeats` (the earlier issue it's the same problem as, or null) and `plain` (`headline`, `spec`, `built`, `advice`, `specChanges`, `codeChanges`: the judgment again in plain words for you, while `reason` and `recommendation` stay the developer's; a malformed one is read as null and never fails the turn);
- **feedback reader:** each point of your Send back feedback, `bug` or `spec`, with why. `laneAfterSendBack` sends the card to Spec if any point is `spec`, otherwise to Build;
- **spec amender:** what the amendment changed, `review` (`true` or `false`), and why;
- **manager:** the ladder step, the answer or recommendation, and its source.

- **A report must be there to count.** The board engine routes only on `structured_output`. A turn that ends without one stops the card, even when its result says `success`: a session that can't satisfy the schema gives up in prose and still ends "successfully". `stop_reason` is no guide either, since a good report ends on `tool_use`.
- **Every report can say it's blocked:** a `status` of `done` or `blocked`, with a reason. Without it, a session that can't fill in a field makes up a value that passes the schema.

## Card Moves

| From | Event | To |
| --- | --- | --- |
| Ideas | You drag the card, or press Start, or press Add & start in New idea or a chat's Make it an idea form (one request: the add, then the same move; `docs/specs/2026-11-30-add-start-in-new-idea.md`) | Refine, and the worktree is created. The card gets its ports, and the worktree's setup starts in the background. An idea that waited for a card that still exists gets that card's spec path and your Try it feedback on it in the product owner's first message. |
| Ideas | You drag, Start or Add & start an idea whose `waitsFor` card exists and isn't in Done (`docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md`) | Stays in Ideas: `moveCard` refuses with 409 "Start waits until “<title>” is on main." before the move begins, so no `moveError` and no worktree. Add & start with a Waits for is refused before anything is added. |
| Ideas | The card an idea waits for lands (`finishLanding`) | Stays in Ideas, ready: in the same transaction `restartWaiting` sets its `waitingSince`, and the landed card's `emitCard` sends its `card.updated`. Home lists it as `ready` with Start, and the Notifier sends Ready for you. |
| Refine | You say **Good · on to Mockup** | Mockup. The hive makes the card's folder, `docs/mockups/<card>/`, sets `Card.mockup`, and starts the designer. A designer role that can't be loaded refuses the move. |
| Refine | You say **Good · skip to Spec** | Spec, with `Card.mockup` null: the lane strip shows "– Mockup". |
| Mockup | You say **Good · keep in docs/mockups** | Spec, after committing the folder alone as `Mockup: <title>`, with a `README.md` holding the link for a Claude Design mockup. Refused until the designer has named a mockup with `set_mockup`, for a folder of pages that's empty, and while the designer works or asks. A git error leaves the card in Mockup. |
| Mockup | You say **Good · don't keep** | Spec, with nothing committed. The folder stays in the worktree for the spec writer to read. |
| Spec | You press **Keep it after all**, for a mockup you didn't keep whose folder still has files | Stays in Spec. The folder is committed as Keep would, and a note goes in the chat. No turn starts, and the review isn't touched. |
| Spec | You **sign off** (only when the review is fresh) | Plan, and the spec writer's session carries on as the spec keeper. A mockup you didn't keep is deleted from the worktree after the spec is committed, so Build's checkpoint can't commit it; a failed delete refuses sign-off. |
| Spec | A review started with **Review & sign off** is fresh and asked you nothing | Plan, signed off through `Hive.signoff`'s auto path, with the same checks and a note that it signed off by itself. A sign-off that fails stays in Spec, with an error line for you to press Sign off. |
| Spec | You answered the review's question with **Send & sign off**, after Review or Review & sign off, and the review is fresh | Plan, signed off through `Hive.signoff`'s auto path with "Signed off by itself after your answers." (`docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md`). A sign-off that fails stays in Spec, with an error line for you to press Sign off. |
| Spec | A review started with Review & sign off asked you through a permission or a question that doesn't offer Send & sign off, you answered its question with Send, or it ended unfinished (stopped, failed, set aside, its spec changed, or the review itself cut off by a restart) | Stays in Spec. Sign off is yours. A cut-off review's line offers Review & sign off again. |
| Spec | An amendment's turn reports `review: false`, and you haven't written in the chat | Plan, signed off on its own. The planner gets the spec's diff since the amendment started and plans only what's left. |
| Spec | An amendment's turn reports `review: true` | Stays in Spec while the blind review runs by itself, told what the amendment changed. Once it's fresh, Plan, signed off on its own unless you took over. |
| Spec | You wrote in the chat while an amendment was open | Stays in Spec once its turn ends: you sign off. A review the spec writer skipped counts for the text it vouched for. Answering its questions doesn't count as writing. |
| Spec | An amendment's turn is `blocked`, has no report, or fails, or signing off on its own fails | Stays in Spec, with Retry for the turn, or an error line for you to press Sign off |
| Plan | The planner's report is `done` | Build. Its plan is stored on the card, Check's rounds start over, the hive merges main into the card's branch, and the developer starts, or is resumed after a revised spec. Build first waits for a setup that's running, or runs one for a worktree that never had one. |
| Plan | The planner's report is `blocked` or missing | Stays in Plan, with the reason, Retry and **Back to Spec** |
| Plan | You press **Back to Spec** on a blocked plan | Spec. The planner's reason goes to the spec writer, and the spec needs a new review and sign-off. |
| Build | The developer's report is `done` | Check, with the issues found so far still on the card. The report is stored first, then the hive commits a checkpoint, and a new reviewer starts the next round. |
| Build | The report is `blocked`, the first in this Build visit | Stays in Build while the spec keeper judges the block. If it's about the spec, the keeper settles it and the developer is resumed, or a question waits for you on the card in Build and the developer is resumed with your answer. |
| Build | The keeper judges the block `no-change`, or the report is `blocked` a second time in the visit, or missing, or `done` while a merge of main is unfinished | Stays in Build, with the reason, Retry and **Back to Spec** |
| Build | The keeper judges the block `severe`, or a keeper turn fails | Stays in Build, with an error line, **Back to Spec** (and Retry after a failed turn) |
| Build | You press **Back to Spec** on a blocked build | Spec, after aborting an unfinished merge and committing the partial work. The developer's reason goes to the spec writer; after a new sign-off the planner re-plans and the same developer carries on. |
| Plan, Build, Check | You press **Back to Spec** while an amendment is open | Spec, still the same amendment. Your words stay for the developer, and the amendment's turn and its sign-off rules apply again. |
| Check | The reviewer's report is `done` | Stays in Check: the report waits as `Card.checkRun`, with "Round 2: the reviewer found no bugs.", and `testerPlan()` picks the tester's part (`docs/specs/2026-12-02-tester-in-check-for-web-apps.md`) |
| Check | The reviewer's part is in, and the setup failed or never ran, has no entry to open, or there's nothing to check (no How-to-verify bullets and no kept mockup with pages) | No tester session: the round lands as below with the tester's outcome `setup-failed` (every bullet `cant-verify` with the setup's reason), `no-page` or `nothing-to-check`, with a note saying why |
| Check | The reviewer's part is in, and the setup is still running | Stays in Check, ▶ working: the tester waits, and the setup's end starts it |
| Check | You press **Stop** while the tester waits for the setup | The setup ends, as Build's Stop ends it (one still listing files ends before its turn). Once it has, "The tester was stopped." with Retry: the round doesn't land, and Retry starts the tester |
| Check | The tester's run begins | The card's ports swept from inside its worktree, its local data set aside in `<data dir>/set-aside/<card>/`, the app started with Try it's runner and waited for (`AppRunner.settled`), then a new `tester` session. Prepare it again is refused meanwhile. |
| Check | The entry to open doesn't come up, or is refused | No tester session: the run ends, and the round lands with the outcome `app-failed` and every bullet `cant-verify`. A process that didn't come up is a bug; a refused one isn't, and its reason says Prepare it again. Another entry that doesn't come up is a bug, and the tester still runs. |
| Check | The tester's turn ends, however it ends | The run ends first: the app is stopped and forgotten, the ports swept again, and the local data put back. A put back that fails keeps the copy, with a note, and the round still lands. |
| Check | The tester's report is `done` | The round lands in one transaction: both roles' issues with `foundIn: "check"`, `Card.check` with `tester` (the tester's own issues in `tester.issues`), the `check` event with the reviewer's issues as its own, `checkRun` cleared, and the move from `laneAfterCheck("done", roundBugs(check).length, …)`, as the rows below say. Entering Try it, a note says how many bullets the tester passed and how many are yours. |
| Check | The tester is stopped, or fails | Stays in Check: "The tester was stopped." or "The tester failed: …", with Retry |
| Check | The tester's report is `blocked` or missing | Stays in Check: "The tester couldn't check the bullets: …" or "The tester didn't return a report.", with Retry and **Move on** |
| Check | You press Retry while the reviewer's part waits for the tester's | A new tester for the same round, through its run; the reviewer doesn't run again |
| Check | You press **Move on** past a tester that didn't finish | The round lands as it stands first: the tester's outcome `didnt-finish`, every bullet `cant-verify` with the line's reason. Then as the Move on rows below. |
| Check | A restart finds the reviewer's part in and nothing running | Stays in Check: "The tester hasn't started yet.", with Retry |
| Check | The reviewer finds a bug in round 1, or the tester fails a bullet, or an app process doesn't come up for it | Build, counting one round. The hive merges main again and resumes the same developer with every bug of the round, told the tester checked them in a browser on the app started from the setup's commands. Spec issues wait on the card for the round that passes. |
| Check | Round 2 or later still finds bugs | Stays in Check, with **Back to Build** (one more round) and **Move on** (to Try it as built), until ■ stopped exists |
| Check | The reviewer's report is `blocked` or missing | Stays in Check, with Retry (a new reviewer for the same round) and **Move on** |
| Check | You press **Back to Build** or **Move on** | Build, with the last round's bugs, or Try it. Move on clears `shipAfterCheck`: it means "to Try it as built". |
| Check | Everything passes, and the card has open spec issues | Stays in Check while the spec keeper judges the batch |
| Check | Everything passes, and there are no open issues, or the batch has no issue that waits for you and needs no code fix | Try it, or Ship for a card that Ship sent back |
| Check | The batch has an issue that waits for you (`changes-signoff`, a repeat, or a code fix after the fix rounds are used up) | Stays in Check and asks: one question item holds every waiting issue, the batch's code fixes wait as `judged` with no round counted, and the card needs you. Check's chat says where the card will go after your answer. |
| Check | The batch has a `code-wrong` / `minor` issue that isn't a repeat, fewer than two keeper fix rounds have run since sign-off, and no issue waits for you | Build. The hive merges main again and resumes the same developer with the fixes, and Check starts again at round 1. |
| Check | The batch has a `severe` verdict | Stays in Check, with the keeper's finding, **Back to Spec** and **Move on** |
| Check | You press **Move on** after a `severe` verdict | Stays in Check and asks: the severe issue and every `code-wrong` issue in the batch become questions. Your answers then move the card as the rows below say. |
| Check | You press **Move on** after Check's round limit, with issues open | Stays in Check while the spec keeper judges them in an `as-built` turn, and asks as above. |
| Check | You answer a question with **Keep it as built**, or in your own words | Stays in Check. The spec keeper changes the spec in an `answers` turn, and the hive commits it. When the turn ends, the card moves by `laneAfterAnswers`. |
| Check | You answer, and any answer is **Change the code** or in your own words, or the batch has code fixes of its own | Build, at once when no spec edit is needed. The `held` issues and the batch's `judged` fixes go to the same developer in one `keeperFixes` list from `check`, and Check starts again at round 1. A keeper fix round counts only for the batch's own fixes. |
| Check | You answer, every answer is **Keep it as built**, and the batch has no code fixes | Try it, or Ship for a card that Ship sent back |
| Check | An `answers` turn fails or is stopped | Stays in Check, with Retry only: the card can't leave until the spec has your answers |
| Check | A keeper turn fails (an error, Stop, `blocked`, or a report that misses an issue) | Stays in Check, with Retry and **Move on**. Move on takes the card to Try it with its open issues marked "Not judged". |
| Check | You press **Back to Spec** after a `severe` verdict | Spec. The keeper's finding goes to the spec writer, and the spec needs a new review and sign-off. Every issue still open or waiting is closed as "Settled in Spec". |
| Try it | You press **Send back** with feedback | Stays in Try it while the spec keeper reads it, a `send-back` turn in `Card.judging` with your words in `Card.sendBack`. When it ends, the card moves without asking, by the rows below. |
| Try it | Every point of the keeper's reading is `bug` | Build. Your words go to the same developer, and Check starts again from round 1. |
| Try it | Any point is `spec` | Spec, as a new amendment. The app stops, unsettled issues are settled, your words wait for the developer, and the spec writer's amendment turn starts. |
| Try it | The pick fails: `blocked`, no report, stopped, or cut off twice | Stays in Try it, with Retry, **Back to Build** and **Back to Spec**, which send your stored words there. Accept waits until you send them or Edit them away. |
| Try it | You accept | Ship |
| Ship | You press **Back to Try it**, before landing starts | Try it, out of the queue if it was queued. Refused while Land on main is still checking the card. |
| Ship | You press **Land on main**, and the commit reaches main | Done, after removing the worktree and branch, and every branch of the card's `park` events that still exists; one that can't be removed is a Ship note (`docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md`) |
| Ship | You press **Land on main** while another card of the project lands or is queued | Stays in Ship, ▶ working with its place in the project's queue (`queueTicket`), after the checks and any discard. Not on Home. |
| Ship | The landing before it ends, however it ends | Its turn: the ticket is cleared, the lock claimed, the checks run again, then the landing starts |
| Ship | A check fails, or git throws, when its turn comes | Stays in Ship, out of the queue, with "Landing didn't start: …" and Retry. The next queued card starts. |
| Ship | You press **Leave the queue** | Stays in Ship, out of the queue, needing you. The cards behind it move up. |
| Build, Check, Try it | The card moves to another lane | That lane, after stopping what listens on the card's ports from inside its worktree |
| Ship | A conflict with the latest main | Build. After Check passes, it comes straight back to Ship. |
| Ship | A test fails on the squash, and you press **Back to Build** | Build, the same way, with the test output |
| Ship | A test fails, the push is refused, or main keeps moving | Stays in Ship, with the reason and Retry |
| Ship | It's on main | Done |
| Plan, Build, Check, Spec, Try it | A hands-off turn hits the plan's usage limit | Stays put, ▶ working and off Home, with `Card.waiting` `limit` and a Hive line saying when it carries on. The limit hold is set, or keeps the later reset. The role's handler doesn't run. |
| Plan, Build, Check, Spec, Try it | A hands-off turn would start while the hold stands (a sign-off's planner, the developer, a reviewer, a tester (with no app started), a keeper turn, an amendment, a review's apply turn, the blind review, a cut-off turn resumed at startup) | Stays put, ▶ working, its message stored, with `Card.waiting` `limit` (`started: false`) and "The 5-hour limit holds, so the planner doesn't start yet." |
| Plan, Build, Check, Spec, Try it | The hold lifts: its reset plus 30 s, a usage read, or **Retry all** | Each waiting card carries on, oldest first, with a Hive line saying why: the same session's turn, the blind review, or the landing |
| Plan, Build, Check, Spec, Try it | A hands-off turn fails as passing (overloaded, unreachable) | Stays put, ▶ working, with an `api` wait: the same turn runs again after 30 s, then 2 min, then 5 min, each with a Hive line |
| Plan, Build, Check, Spec, Try it | It fails as passing a fourth time | The role's own failure: its error line ("The reviewer failed 4 times in 8 min: Claude's API is overloaded.") and its usual actions, and it needs you |
| Plan, Build, Check, Spec, Ship | You press **Stop** on a waiting card | The wait ends, and the role's own handler for a stopped turn runs ("The reviewer was stopped." with Retry). Retry while the hold stands waits again. A message to a waiting card is refused with 409. |
| Refine, Mockup, Spec, setup | A chat reply or setup hits the limit | The plain line and Retry: "The product owner hit the 5-hour limit. It resets at 15:50. Retry then, or after you switch account." Setup puts it in its "didn't finish" note. The card needs you, as before. The limit hold is set quietly, so hands-off turns wait for it, and the session gets a pending retry (`Session.retryOnLift`; `docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md`). |
| Refine, Mockup, Spec | The hold lifts with a talk turn's pending retry, in one list with the waiting cards, oldest first | Stays put: "You pressed Retry all. The product owner carries on.", and the same session's turn runs with its `lastMessage` and Retry's options, the amendment's report for an amendment you took over. A turn that hits the limit again gets a new pending retry. |
| Refine, Mockup, Spec, Plan, Try it | The hold lifts with a setup's pending retry | Stays put: "… The worktree's setup runs again.", and a new setup session runs as Set up again does |
| Refine, Mockup, Spec | You write a message while a pending retry waits and the hold stands | Stays put, ● needs you, with no new notification: your words join the session's `lastMessage`, with "The 5-hour limit holds, so this is sent at 15:50, or as soon as the limit lifts. Retry all sends it now." No turn starts, and the retry sends them. |
| Refine, Mockup, Spec | You press Retry, Review or Review & sign off, or the card changes lane (Good, sign-off, park), or is deleted, before the lift | The pending retry goes, and nothing runs at the lift. A setup's stays while the card moves among Refine, Mockup, Spec, Plan and Try it, and goes when a new setup starts. |
| Ship | The committer hits the limit, or the hold stands when the committer would start | Stays in Ship, ▶ working, with a `landing` wait: nothing pushed, the worktree back on its branch, the project's lock released, so the next queued card's turn comes and waits too. Once the hold lifts, the landings press Land on main again, in the order they waited. |
| Ship | The committer fails as passing | Run again inside the landing after 30 s, 2 min and 5 min, keeping the lock. A fourth: "Landing didn't finish: the committer failed 4 times in 8 min, Claude's API is overloaded. Nothing reached main." and Retry. |
| Ship | The committer fails on another API error | Stops with "Landing didn't finish: the committer failed: …" and Retry. Only a missing report, a broken role file and the 3-minute limit still fall back to a message from the card. |
| any | A severe issue, or a round limit or the loop guard trips | Stays put, marked ■ stopped, with a card waiting for you. Until ■ stopped exists, a severe issue is an error line with buttons, as above. |
| Refine, Mockup, Spec, Plan, Build, Check, Try it | You press **Park** (`docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md`) | Ideas. Every running turn on every session of the card is interrupted and waited for, up to 30 s; the app, the port listeners and the spec watch are stopped; an unfinished merge is aborted, a checkpoint "Parked (unfinished): <title>" is committed, the worktree is removed and the branch kept. Then one transaction: the note "Parked. The work is kept on hive/<slug>.", a `park` event, open questions closed `{ withdrawn: true }`, unsettled issues `parked`, and the card reset to its idea with `parkedAt` set. |
| Ship, Done, Ideas | You press Park | Refused with 409 "Park sends a card back to Ideas from Refine through Try it." |
| Refine to Try it | You press Park while another move runs | Refused with 409 "This card is already moving." |
| Build | You press Park while Build brings in main | Refused with 409 "Build is bringing in main. Park once the developer runs." |
| Refine to Try it | The git step of Park fails | Stays in its lane: the note "Park didn't finish: <reason>. The card's work is still on its branch and in its worktree.", then each stopped role's own stopped line with its Retry, Back to Spec or Move on, and the route answers 409. |
| Ideas | You Start a card that was parked | Refine, on a new branch `hive/<slug>-<n+1>` (or the next free number) from the latest main, with a fresh port block and new sessions. The product owner reads only the idea; nothing from the earlier start is carried. |
| any | You delete it | Gone, after everything it runs is stopped: its worktree and branch are removed and its rows deleted. A queued card leaves the queue first. Refused while it lands on main, moves, or Land on main is still checking it. A card outside Done takes its waiting chain (`waitingChain`: the ideas that wait for it, directly or through other ideas) in the same transaction, with a `card.deleted` each; refused with 409 unless `also` names exactly that chain. A Done card leaves its ideas, which read ready. |
| any | Its project is removed | Gone, as when you delete it. The removal is refused while a card of the project lands on main, moves, or is being deleted. |

## Lane Actions

What you can do to a card in a lane (CONCEPT.md, Lane Actions) is defined once, in `packages/shared/src/laneActions.ts`. `LANE_ACTIONS` lists each lane's actions in display order, and the pure `laneActions(input)` returns the ones on offer, each with its label, whether it's enabled, and why not. It has two readers: the card page runs it on the live `CardDetail`, and `Hive.forYou()` runs it for each listed card, which gives every Home entry its `actions`. An error line's `actions` say which error actions it offers, and only the lane's last chat line offers them. While the card waits for Claude's API (`waiting`), only Stop and Park are on offer, in a lane that lists them; the server refuses Retry, a message and the other moves with "Stop it first." `addError` is typed so that a literal lane accepts only the actions it lists. The definition decides only what the page offers: the server's guards (`Hive.good`, `signoff`, `retry` and the rest) are unchanged and still decide, from state the page never sees, such as a move under way or git at the moment of landing. The card page's components report each lane action they press, once its call succeeds, through a context in `frontend/src/components/laneActions.ts`; the Card page goes back to Home after any but Stop when the card was opened from there. That's read from the location state (React Router's, set by the Home entry's links (its title and its Open link) and by the mini tiles of its In progress column) when the card's frame mounts or its card changes, and the frame remembers it while it stays mounted, through History, Sessions and Tokens. A reload keeps it only on the history entry Home opened: a reload while on History, Sessions or Tokens, or on the card page after a detour through them, forgets it (see Frontend, The card frame).

## Questions and Permissions

`canUseTool` catches **questions** (`AskUserQuestion`). Permission requests are decided by Claude Code's auto mode, which every session runs in.

- **In a chat lane,** a question goes straight to the page as part of the conversation.
- **In a hands-off lane,** a question goes to the manager ladder. Until the manager exists, the planner's, the developer's and the reviewer's questions come straight to you on the card page, like a chat lane's. The setup's questions are refused: it runs in the background with nobody to ask. So are the tester's: an app running with nobody watching shouldn't wait on a person, and what it would ask is a `cant-verify` or a spec issue. So are the spec keeper's, during its turns, and the feedback reader's. A question the spec keeper's judgment raises in Check goes straight to the page, like a blocked build's in Build. It isn't a session's question, so the manager never sees it. An amendment's spec writer may ask you: the card is in Spec, so its questions are Spec chat.
- **In a project chat,** a question goes to the chat's page, kept on the chat's row, and puts a ● on the project's Chat, on the Board and on the project's heading on Home. It never becomes a Home entry or counts in the header's count. A permission request auto mode passes on is denied, since a chat never needs to change anything.
- **Chat about this** (`docs/specs/2026-11-29-chat-about-this.md`, `docs/specs/2026-11-30-chat-about-this-works-like-claude-code-s.md`) closes a question unanswered and gives the session your words. The waiting `canUseTool` call returns `{ behavior: "deny", message }` with no `interrupt`, so the turn carries on and reads your words as the question's result: a Plan, Build or Check turn doesn't end without its report. The message says what to do with them. The **talk** wording (Refine, Mockup, Spec, project chats) follows Claude Code's own: reply to your words in plain words, end the turn and wait for you, and ask again, reformulated, only once the talk has settled it. Nothing in code holds a re-ask back. The **ask-again** wording (Plan, Build, Check, and an amendment's own turn) says to ask again with `AskUserQuestion` with its reply in the question, or carry on if your words settle it, and not to end the turn to wait. The reply box takes the same path while a question waits, on cards and in project chats, so typing there no longer answers. Excluded: the spec keeper's questions (`issueIds`), permissions, and a question the spec writer asks while a review is applied, stamped `duringReview` when it opens, which the reply box still answers. The server refuses `{ chat }` on those with a 400, and shared `canChatAbout` decides for both server and page. A question whose turn is gone gets `chatAsMessage` as a new turn, as a late answer gets `answerAsMessage`.
- **A permission request auto mode passes on** to `canUseTool` instead of deciding goes to the page in a chat lane, and becomes an Approve item in a hands-off lane. None was passed on in our tests, so in practice the only Approve item is the push at Ship.

```
    Build session          Session runner          Manager session                Page
    (a developer)                                   (short-lived)                 (you)
          │                       │                       │                         │
          │ AskUserQuestion       │                       │                         │
          │ "Round font size      │                       │                         │
          │ up or down?"          │                       │                         │
          │──────────────────────>│                       │                         │
          │                       │ canUseTool():         │                         │
          │                       │ Build is hands-off    │                         │
          │                       │──────────────────────>│                         │
          │                       │                       │ 1 rulebook, spec,       │
          │                       │                       │   earlier answers       │
          │                       │                       │ 2 spec? → spec keeper   │
          │                       │                       │ 3 minor, invisible?     │
          │                       │                       │ 4 otherwise: ask        │
          │                       │<──────────────────────│                         │
          │                       │ verdict, source,      │                         │
          │                       │ recommendation        │                         │
          │                       │                       │                         │
  ── steps 1-3: answered ───────────────────────────────────────────────────────────│
          │<──────────────────────│                       │                         │
          │ tool result,          │                       │                         │
          │ carries on            │                       │                         │
          │                       │ logged on the card    │                         │
          │                       │                       │                         │
  ── step 4: forwarded ─────────────────────────────────────────────────────────────│
          │                       │────────────────────────────────────────────────>│
          │                       │                       │                         │ question, original options,
          │                       │                       │                         │ card and lane, recommendation
          │                       │<────────────────────────────────────────────────│
          │                       │ your answer,          │                         │
          │                       │ logged on the card    │                         │
          │<──────────────────────│                       │                         │
          │ carries on            │                       │                         │
```

- **Options are never retyped.** The runner keeps the session's original question and options, and the manager's reply only adds a recommendation.
- **When you answer a forwarded question,** a one-off manager session suggests a rule from your answer. The suggestion waits for you to accept or drop.

## Restarts and Long Waits

The backend can stop at any time: the Mac sleeps, it crashes, or you restart it. Everything needed to carry on is in SQLite, never only in memory.

- **One hive per database** (`docs/changelog/2026-12-02-one-hive-per-database.md`). Before it opens the database, `server.ts` claims it with `claimDatabase` (`db/lock.ts`): an exclusive SQLite lock on `<db>.lock`, held by an open connection for the life of the process, which the system lets go of however the process ends. A second hive on the same database waits up to 5 s, so a `tsx watch` reload gets it, then exits with "Another hive is already using …" before anything below runs. A hive whose port is taken exits too, before it opens the database: it tries the port first, and Express 5 hands a later listen error to its callback, which ends the process.
- **One turn at a time per session.** A turn the hive starts for a session that is already busy waits in a queue for that session. An example is two spec questions for the spec keeper, one from the reviewer and one from the tester. A message you type still joins the running turn.
- **A cut-off turn is resumed once in a hands-off lane.** At startup, a card marked working with no live turn has its session resumed and told that its last turn was cut off. If that turn also ends without a report, the card stops. A chat lane's cut-off turn is not resumed: the chat says the reply was cut off and waits for your next message, since a retry would only talk over you.
- **A chat's cut-off turn isn't resumed.** The chat gets an error line and waits for your next message. A draft left drafting becomes failed.
- **Answers outlive the turn that asked.** A question or Approve item waiting for you is a `PendingItem` row. If the turn that asked is gone when you answer, the answer goes to that session as a new turn, together with the question and options it asked.
- **The card apps the hive runs end with it.** At startup it sweeps a Try it card's ports and starts its app again, unless you stopped it: your Stop is stored on the card. So does a landing's test run (`killRunsToEnd`), which runs in a process group of its own that a Ctrl+C in the hive's terminal doesn't reach.
- **Local data the tester set aside goes back first** (`docs/specs/2026-12-02-tester-in-check-for-web-apps.md`). Before anything resumes, every folder under `set-aside/` is handled: a card that still has a worktree gets its ports swept from inside it and its data put back, and nothing starts on that card until it's done: Try it's app, Build's developer, a resumed tester, a cut-off turn, a wait for Claude's API that carries on (a limit that lifted while the hive was down, an API wait that's due), a pending retry, and any other turn (`afterPutBack`, also checked at the top of `startTurn`), the card ▶ working meanwhile. A put back that fails writes its note and lets them go on; Stop meanwhile ends a waiting turn as a stopped one, a wait as Stop ends a wait, and drops a pending retry. Any other folder is deleted. A cut-off tester turn is resumed once, outside `recoverAfterRestart`'s loop since its run is async: the run is registered at once, so the card reads ▶ working, then it begins again (the app started, the data set aside) and the same session carries on, told the app was started again.
- **A landing survives a restart.** The hive stores the squash commit before the push. At startup, one whose commit is on main is finished; any other is undone, the worktree goes back to its branch, and Retry starts the landing over. A Ship card left working with no ticket and no stored landing gets the same "Landing was cut off. Nothing reached main." line.
- **A wait for Claude's API survives a restart.** `Card.waiting` and the limit hold are stored. The startup sweeps that give a ▶ working card with nothing running a cut-off line pass a waiting card by: Build's, Check's, Spec's and Ship's "Landing was cut off." The hold's timer is set again, and a hold whose reset passed lifts at once; an `api` wait's timer is set again for its `at`. A retried turn that was running is resumed by the cut-off path, its attempt kept; one that isn't resumed (a review's apply turn, a blind review, a resume that can't start) ends its wait, so its cut-off line's Retry works. A cut-off turn resumed while the hold stands waits, keeping its "cut off" message (`docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md`).
- **A parked card's lingering session is only cleared.** One still marked `turn_running` whose `startedAt` is at or before the card's `parkedAt` has `turnRunning` cleared at startup; it isn't resumed and gets no line. A Park cut off by a restart is finished by pressing Park again: the card is still in its lane, and Park prunes the missing worktree folder.
- **A pending retry survives a restart** (`docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md`). The startup sweeps pass it by, since nothing runs on its session. server.ts recovers the chats first, then the hive, whose `hold.start()` may lift a hold whose reset passed and retry a chat, which the chats' own sweep would otherwise mark cut off. A pending retry with no hold standing after that (the hive stopped partway through a lift) runs at once, as at a lift on its timer: `Hive` checks its sessions at the end of `recoverAfterRestart()`, and `ProjectChats.retryPendingIfNoHold()` its chats, called after it.
- **The Land on main queue survives a restart, and recovery comes first.** Queued cards keep their tickets and ▶ working. For each project, the cut-off landing is finished or undone under the project's lock, and only then does the queue start again.

## Spec Keeper and Review Gate

**Review gate.**

1. **Review** is a button you press when you think the spec is ready.
   - It stores the spec's hash and starts the blind spec reviewer, a one-off Fable session that is never resumed. Its transcript is kept, so the card's Sessions page shows it.
   - The reviewer is given only the spec path and `review.md`, and returns a fixed-format report of findings.
   - While it runs, you can't message the spec writer.
2. **The findings go to the spec writer as one message.** It applies the fixes, and puts each decision to you with `AskUserQuestion`, using the reviewer's options. A decision you already settled is noted, not asked again.
3. **When that review turn finishes, the file's hash is recorded as the reviewed text,** so the answers you gave during it count as reviewed.
   - A review turn that is stopped, cut off or fails leaves the review unfinished, and Retry re-sends the findings.
   - Findings from a spec that changed during the review are dropped.
4. **Sign off** is enabled only while the spec on disk matches that hash. A changed spec greys it out until a new review has read it.
   - The hive reads the spec from disk, never from a session: after every turn, on every fetch, and by watching the spec's folder.
   - Signing off commits only the spec file on the card's branch.
5. **Review & sign off** starts the same review with a sign-off request, `Card.signoffAfterReview` (`docs/specs/2026-11-29-review-sign-off.md`).
   - Every review start writes it: true from Review & sign off, false from anything else, so it belongs to that one review. It also writes `Card.signoffAfterAnswers` false.
   - A permission, or a question that doesn't offer Send & sign off, that `canUseTool` opens on the card ends it, with a note that Sign off is yours, left out during an open amendment you haven't taken over, which still signs off on its own. So do a Stop, a failed review or apply turn, findings from a changed spec, and a set-aside review. Plain code reads the pending row, never prose; the findings message tells the spec writer the card signs off on its own if it asks nothing, and a Retry after the request has ended sends the findings without that line.
   - **Send & sign off** (`docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md`). A question the spec writer asks while a review is applied carries `offersSignoff` when Sign off would be yours (`signoffIsYours`: no open amendment, or one you took over or that signed off). It leaves the request to its answer and writes no note. `{ answers, signoff: true }` sets the request and `signoffAfterAnswers`, after plain Review too; Send, or a reply typed in the box, clears both, with "You answered without Send & sign off, so Sign off is yours." when a request was set. The last answer decides. `signoff: true` is refused with a 409 unless the item offers it and the review is still being applied. After a restart, Send & sign off that starts a new turn sends the findings again (the writer's `lastMessage`) before the answers, and the cut-off line leaves out "It still signs off by itself if it asks you nothing." while such a question waits. Every findings message asks for the review's decisions in one `AskUserQuestion` call, so the last card offers both buttons.
   - When the review turns fresh with the request still set, `autoSignoff` signs off through `Hive.signoff`'s auto path and clears the request when the sign-off settles. A failed sign-off leaves an error line and doesn't retry.
   - A restart that cuts off the apply turn keeps it, so Retry still signs off. A restart that cuts off the review itself ends it once the cut-off line is written, since a review can't be resumed; the line offers Review & sign off again. At startup a Spec card with the request set, a fresh review and nothing running signs off: a sign-off the restart interrupted. So does a Spec card left ▶ working with nothing running and a fresh or skipped review, whose open amendment you haven't taken over (`docs/specs/2026-11-29-card-popping-in-and-out-of-for-you.md`). Any other Spec card left ▶ working with nothing running turns ● needs you, with "The review didn't start: the hive stopped first. Press Review." when its review isn't fresh or skipped.

**Spec keeper.**

- After sign-off, the spec writer's session carries on as the spec keeper. Nothing is frozen and nothing is copied.
- Its instructions live in `roles/spec-keeper.md` and are sent at the top of each keeper message, with the report format. The session's system prompt stays the spec writer's, because it is recorded at the first turn. `ROLE_TURNS` has a `spec-keeper` entry with its report, so the Role prompts page shows what the keeper gets.
- Judgments are batched: issues from Build and Check collect on the card and are judged in one batch once Check passes, while the card stays in Check. A blocking issue is judged at once, once per Build visit, while the card stays in Build. Each batch is a new turn in that session, given the open issues, the issues judged earlier on the card, and how to read the branch (`git diff <base>...HEAD`). The session remembers its earlier verdicts.
- `Card.judging` records which kind of turn is under way (`batch`, `as-built`, `blocking`, `answers` or `send-back`), so a restart, Retry and the end of the turn all know. A cut-off keeper turn is resumed once, like any hands-off turn.
- **The report must judge every open issue exactly once.** Anything else is a failed turn.
- **`spec-wrong`:** the session edits the spec in the worktree, and adds a dated line to `## Amendments` at the end of the spec. A repeat, or a level above `minor`, isn't edited.
- **`code-wrong`:** the card goes to Build with the issue in `Card.keeperFixes`, and the same developer is resumed. Check starts again at round 1, and its reviewer is asked to verify those fixes. An unfixed one is a bug, and goes through Check's usual round limit. `keeperRounds` counts these rounds since sign-off, and at two, further code fixes come to you as questions.
- **`no-change`:** nothing is edited.
- **`changes-signoff`, and any repeat:** the verdict becomes the recommendation on a question to you: keep it as built, or change the code. The card stays in Check and asks.
- **`severe`:** the card stays where it is, with an error line and Back to Spec (and Move on in Check, which asks the batch's questions there).
- **After each keeper turn,** the hive commits the spec file alone as `Spec keeper: <title>`, if it changed. While a merge of main is unfinished, git refuses a single-file commit, so the hive skips it, and the edit goes in with the developer's merge commit or the next checkpoint.
- **The keeper can't use `AskUserQuestion`** during its turns: `canUseTool` refuses it, because the session's lane is Spec and the question would reach the page as a Spec-chat question. Anything for you goes into the judgment.
- **Questions are ordinary `question` pending items** that carry `issueIds`, aligned with their questions. The item hangs on the spec writer's session, and the hive routes your answer itself: no session reads it. The card is asked in Check, when the batch (or its `as-built` turn after Move on) is judged: one item holds every waiting issue, including those from earlier batches.
- **Your answers.** Keep it as built, and answers in your own words, go to the keeper in one `answers` turn at once, while the card stays in Check. For your own words the keeper writes your decision into the spec without judging it again. A `no-change` issue answered Keep it as built needs no turn. Change the code answers, and your own words, are held on the issue until the card moves. `laneAfterAnswers` in `board/moves.ts` picks the lane when the turn ends, or at once when no turn is needed: Build for anything held or any code fix of the batch's own, otherwise Try it, or Ship for a card with `shipAfterCheck`.
- **The loop guard** is the `repeats` link, which any repeat sends to you whatever its verdict, plus the cap of two keeper fix rounds. `Issue.flips` counts the repeats in a chain, for history.

**Send back and amendments** (`docs/specs/2026-11-28-try-it-send-back.md`).

- **The pick** is a `send-back` keeper turn, with `roles/feedback-reader.md` at the top of its message. It reads your Try it words, edits nothing, and its questions are refused like the keeper's. `laneAfterSendBack` picks the lane from its points, and the card moves when the turn ends: nobody confirms it.
- **An amendment** is an `Amendment` row, opened by a pick that says Spec and closed when the card next enters Try it. `Card.amendment` points at it while it's open. Its `base` is the branch's head when it opened, and every "diff since the amendment started" is `git diff <base> -- <spec>`, so the keeper's earlier spec commits aren't counted as the amendment.
- **The amendment turn** is a spec writer turn with `roles/spec-amender.md` at the top of its message, ending with the amendment report. Its questions reach the page as Spec chat. It's resumed once after a restart, unless you took over.
- **After it,** plain code goes on: a `review: false` report records the spec's hash as `Amendment.skippedHash`; a message you write in the Spec chat sets `takenOver` and leaves Sign off to you; otherwise `review: true` starts the blind review, its brief adding the amendment's summary and diff, and a fresh review or a skipped one signs off on its own through `Hive.signoff`'s path.
- **The Sign off gate** is open while the review is fresh, or while the spec on disk matches `Amendment.skippedHash` (review state `skipped`). The automatic sign-off uses the same gate, and a failed one leaves an error line for you to press Sign off.
- **The planner and the developer** get the amendment's own messages: the spec's diff and "plan only what's left", then the new plan with your words. `Amendment.step` says how far the amendment is (`amending`, `spec`, `plan`, `build`, `after`), so only its first Build visit gets the amendment's message.
- **Check's reviewer and the keeper** are told every piece of your Try it feedback, oldest first. A difference you asked for is still reported, so the spec catches up, and the keeper judges it `spec-wrong` and `minor` where the spec doesn't already settle the point.

## Git

| When | What the git service does |
| --- | --- |
| Project added | Only a repo's top folder is added as it is. An empty folder (`.DS_Store` doesn't count), a new one you confirmed, or a repo's top with no commits and no files gets `git init -b main` (skipped when there's already a `.git`, where `HEAD` is pointed at `main`) and an empty first commit in your own git identity; a failed commit leaves the folder as it was. A folder with files that isn't a repo, a folder inside a repo, a worktree and git's own data are refused, naming the repo by its main checkout (by its bare repo or git dir when git knows no checkout) |
| Card enters Refine | `git worktree add <repo>/.claude/worktrees/<card> -b hive/<card> <base>`, where the base is a freshly fetched `origin/main`, or main without a remote; then the worktree's setup in the background. A setup session picks the git-ignored local files the app needs, and the hive copies them: never over an existing file, as copy-on-write clones, never from outside the checkout. The session installs dependencies and works out how to start the app and its tests on the card's ports, marking the one process you open to try the app. |
| Card enters Mockup | The card's folder `docs/mockups/<card>/` is made, named after the worktree. Keep commits it alone with `commitFile`; sign-off deletes one you didn't keep. |
| Mockup versions | One worktree per version, branched from the card's. The designer builds them one after another. The ones you don't pick are removed. |
| Each lane exit | A checkpoint commit on `hive/<card>` of everything left (`git add -A`, with `--no-verify`, since a checkpoint never lands on main), never over an unfinished merge. The lane's diff is saved to the card's history. Check, which changes nothing, makes none. |
| Build starts | Merge the base into `hive/<card>`: a freshly fetched `origin/main`, or local main without a remote (a merge, never a rebase). A merge that stops on conflicts, or that git refuses, is told to the developer as its first job. The card shows how many commits it's behind. |
| Ship | One card per project at a time, the others waiting in the project's queue in the order you pressed: Land on main (the approval) → fetch → squash onto the base with `merge-tree` and `commit-tree`, touching no working folder; a conflict goes to Build → the message from the `committer` session, with `Spec:` and `Hive-Card:` lines → switch the worktree to the commit and run the setup's test command → `git push origin <commit>:refs/heads/main`, never forced (squash again if main moved, up to 3 times), or a fast-forward of local main without a remote → update your checkout's main only when it's safe → remove the worktree and branch, and every branch of the card's `park` events, a failure a Ship note |
| Park / Drop | Park commits the checkpoint "Parked (unfinished): <title>", removes the worktree and keeps the branch. Drop (unbuilt) removes the worktree and keeps every branch the card has had for a while |
| Delete | `git worktree remove --force`, or `git worktree prune` when the folder is already gone, then `git branch -D hive/<card>`, and every branch of the `park` events of the card and of the ideas in its waiting chain that still exists, each failure reported in `left`. A step that fails is reported, and the card is deleted anyway. |

Ship never touches uncommitted work in your checkout. It updates your checkout's main only when main isn't checked out there, or it is and the checkout is clean. Otherwise it tells you, and in a project with no remote it waits.

**Project rulebook** (`docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md`). A project's rules live in its repo, in `docs/hive/rulebook.md` on the base: `## Every role` and `## <role>` headings with `- ` rules (`rulebook/format.ts`). They aren't in SQLite.

- **`Rulebooks`** (`rulebook/index.ts`) holds each project's parsed rulebook in memory, so `startTurn` and its callers stay synchronous: the file's blob id, its groups, the lines that aren't rules, and its last commit on the base. It reads `git rev-parse <base>:docs/hive/rulebook.md` against the base as last fetched, never fetching, and reads the file only when the blob changed; a git error keeps the last value. It reads at startup before `recoverAfterRestart`, for a project when it's added, after each Save, on every `GET` of a rulebook, and once a minute. A push from elsewhere arrives once some fetch (a card's, Ship's, a Save's) brings it in.
- **What sessions get.** `startTurn` appends `rulesBlock()` for the card's project and `session.role` after the role's spec-format files, and so do the committer's turn and project chats. The block says a rule wins on how the work is done, never over which files the role may change, its report, or asking through `AskUserQuestion`, and tells the session to put the rules that bear on a subagent's work in that subagent's brief, since subagents don't get the block. A role that rides in another session's message (spec keeper, feedback reader, spec amender, idea draft) gets `riderRules()`, its own rules only, right after its instructions in that message. The keeper's `answers` turn gets none.
- **Save** (`PUT /api/projects/:id/rulebook`) makes one commit on the base that changes only the file, with `commitFileOnBase` in `git/rulebook.ts`: a temporary `GIT_INDEX_FILE` loaded with `read-tree <base>`, the new blob added or the path removed, `write-tree`, `commit-tree`. No working folder, HEAD or index is touched. It's refused when the file's blob on the base isn't the one the page started editing from (`moved`, with **Save over it**), and without a remote while main is checked out with uncommitted changes. Then it pushes with `pushMain` (or moves local main without a remote), building the commit again up to 3 times if main moved, and your checkout's main follows with `moveLocalMain` when that's safe, as after a landing: a clean checkout on main is fast-forwarded and gains the file, and uncommitted work is never touched. A local main ahead of origin doesn't stop it, since nothing local is pushed with it. One Save per project at a time; it doesn't take Ship's landing lock.

## Preview Service

- **Each project sets a run command** that takes its port from an environment variable.
- **Each card has a block of 10 ports** from 5200–5999, assigned when its setup starts and checked free. The setup works out how to start the app on them: each process's command, folder and port.
- **In Try it the hive runs the app** from those commands, as its own child processes, each in its own process group: it starts when the card enters Try it, and stops on Stop, when the card leaves Try it, and when the hive exits. Each command is checked first: its port must be the card's, its folder inside the worktree. The page shows each process's state, link and last output lines.
- **In Check it runs the app for the tester's turn only** (`docs/specs/2026-12-02-tester-in-check-for-web-apps.md`), with the same runner and checks: every path that starts or resumes a tester turn begins the run first (ports swept, local data set aside, app started and waited for), and every path that ends one, or makes it wait for Claude's API, ends the run (app stopped and forgotten, ports swept, data put back). The run counts as the tester working, turn or no turn: Stop during its begin ends it, Prepare it again is refused, and Delete stops a set-aside under way or waits for a put back, then drops the copy. Try it still starts its own app afresh.
- **The local data** is the worktree's git-ignored entries, junk left out, as `listLocalFiles` lists them for setup (`preview/localData.ts`). `setAside` clones them into `<data dir>/set-aside/<card>/files/` and writes `entries.json` last; `putBack` removes git-ignored entries that appeared meanwhile, replaces each listed one with its copy, and deletes the folder, never touching junk, tracked paths, `.git` or `.claude/worktrees`. The folder on disk is the record, so a restart puts the data back too.
- **It keeps a list of what it started** and only ever stops those processes. Besides those, when a card leaves Build, Check or Try it, the hive stops what listens on the card's ports from inside its worktree, whoever started it.
- **For a phone** (`preview/proxy.ts`, `docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`) each process that starts or runs on port P gets an HTTPS listener at P + 1000 (6200–6999), on the set's Tailscale addresses only, never loopback, closed when it stops. Any device that reaches it over Tailscale gets in. It forwards every request and WebSocket upgrade to `localhost:P` (`::1`, then `127.0.0.1`) with Host set to `localhost:P`, Origin and Referer rewritten from the device's own page to `http://localhost:P`, and `x-hive-device-proxy: 1` added. The app's answers come back with a Location at `localhost:P` pointed at the device's host and P + 1000, and with no Clear-Site-Data, upgrade answers included. A status the browser can't be sent is a 502. `AppProcess.devicePort` says where a device opens it, or null with "Can't open from other devices: port … is taken on the Mac.", also when another program holds the port on all addresses, which `lsof` tells (`heldOnAllAddresses` in `preview/ports.ts`): the hive binds loopback and Tailscale's addresses, nothing else, not even to check a port.

## Data Model

| Table | Key fields |
| --- | --- |
| **Project** | name, path, trustWarning, color (a key of shared `PROJECT_COLORS`, never a hex value; picked when the project is added, and backfilled on open for older rows), notify (its cards send macOS notifications; on by default, and for older rows), position (the board order: `listProjects()` sorts by `position, created_at, rowid`; a new project gets one more than the highest, a reorder rewrites every row as 0…n−1, and older rows are backfilled on open in `created_at` order; `docs/specs/2026-12-02-project-sorting-order.md`). The setup session decides each card's local files, install, start commands and test command, so there's no project-level run or test command. |
| **Card** | project, chatId (the project chat it came from; null for a typed idea, and nulled when the chat is deleted), title (starts as the idea's title; the brief's title replaces it in Refine), ideaTitle, ideaText, lane, state (working / needs-you / stopped), branch, worktreePath, brief, mockup (the card's mockup once it has entered Mockup: its folder `docs/mockups/<card>`, what the designer last named with `set_mockup`, a page or a link, and whether you kept it; null for a card that skipped Mockup. The folder's files are read from disk on each fetch), moveError, port (the first of the card's 10), setup (the worktree's setup: what was copied, how to start the app and its tests, and which process is the one you open, which Home's Try it entry links to; a setup stored before that mark existed links to its last process with an address), feedback (your Try it words, until the developer's next `done` report), appStopped (you stopped its app in Try it), landing (a landing under way: base, commit, pushed), landed (the commit it landed as, and whether your checkout's main followed), shipAfterCheck (Ship sent it back to Build, so after Check it returns to Ship, and after your answers in Check; Move on clears it), specPath (always under `docs/specs/` in the worktree), reviewedSpecHash, reviewApplying (a review's findings sent but not yet applied in full), signoffAfterReview (Review & sign off: the current review signs the card off by itself if it asks you nothing; written at every review start, set by a Send & sign off answer, cleared by a permission, a question that doesn't offer Send & sign off, an answer with Send, a Stop or a failure, kept across a restart of the apply turn), signoffAfterAnswers (the request was set by your Send & sign off answer: it picks the sign-off note and the Review bar's wording; read only while signoffAfterReview is set, and written false at every review start), plan (the planner's report), build (the developer's last `done` report, with the files changed against main; cleared each time the card enters Build), check (Check's last finished round: its number, the reviewer's summary and the bugs, and `tester`, the tester's part: its outcome, why it didn't run, its summary, each bullet's result, what the kept mockup comparison found, the app's processes that didn't come up, what it changed in what's shared, and the spec issues it reported, kept apart from the reviewer's so the page shows each under its own part; null on a round from before the tester. Cleared when a new plan is done), checkRun (the Check round under way: its number, the reviewer's `done` report, the bullets as numbered for the tester and the address it opens; cleared when the round lands and whenever the card leaves Check; `docs/specs/2026-12-02-tester-in-check-for-web-apps.md`), judging (which keeper turn is under way: batch / as-built / blocking / answers / send-back, and its issue ids), sendBack (your Send back words while the keeper reads them, or after its pick failed; cleared when the card leaves Try it), amendment (the open amendment, from Send back until the card next enters Try it), keeperFixes (the issues going to the developer, and the lane they came from; cleared on the developer's next `done` report), keeperRounds (keeper fix rounds since sign-off; cleared at sign-off), blockJudged (this Build visit has had its keeper turn; cleared when the card enters Build), checklist (the developer session's own task list, read from its `TaskCreate` / `TaskUpdate` calls and shown live in Build; emptied only when a new developer session starts), waitingSince (when the card started waiting for you: set when it starts needing you, or changes lane while it does; Home sorts on it), queueTicket (the card's ticket in its project's Land on main queue: one more than the highest any card holds when you press; held only in Ship while it waits, never while it lands. Its place, `CardSummary.queuePlace`, is worked out from the tickets and never stored), parkedAt (when the card was last parked; null for a card never parked; every row of the card from at or before it belongs to an earlier start; `CardSummary.parkCount` says how many times it was parked and `CardDetail.parks` lists `{ lane, branch, at }`, oldest first), waitsFor (the id of the card this one waits for, or null; kept after Start, no foreign key. An idea still waits while that card exists and isn't in Done; nothing is stored at landing. `CardSummary.waitsFor` carries it as a `WaitLink` built from the named card now, with title and lane null once it's deleted, and `CardDetail.waitedBy` the card's waiting chain. `emitCard` also sends each card whose link names the card, one level), waiting (the card waits for Claude's API, and stays ▶ working: `limit`, with what carries on, the turn, the blind review or the landing, its session, whether it ever started, and since when; or `api`, with its attempt 1–3, when it runs again, the first failure's time, the cause and whether the retried turn is running. `CardSummary.waiting` shows it to the page, named from the limit hold; an `api` wait whose turn runs shows as null), turnStatus (what the talk lane's session said through `set_status` as its last turn ended: `ready`, or `waiting` with what it waits for; cleared when the role's next turn starts, when a question opens, when a talk turn fails or stops, and when the lane changes) |
| **LaneVisit** | card, lane, n (1, 2… per card and lane: the round on the Tokens page), enteredAt, leftAt, amendment (the card's open amendment when the visit opened, for its "Amendment n" chip), outcome (unused for now). `HiveDb.updateCard` closes the open visit and opens the next whenever the lane changes, in the same transaction; `insertCard` opens Ideas. At startup a card outside Ideas and Done with no open visit gets one for its lane. So a card whose first visit isn't Ideas, or that has none, began before visits were recorded: History lists its earlier lanes as unrecorded, and that first visit as "came in before" it (`docs/specs/2026-12-01-a-card-s-lane-history-with-times.md`). |
| **Session** | card, lane, role, kind, sessionId, startedAt, turnRunning, existsYet (a first turn created it, so later turns `resume`), lastMessage (what Retry sends again), cwd (the folder its first turn ran in, where Claude Code files its transcript; the card's worktree path, taken when the row is inserted), label (the round or review it belongs to: `round 2`, `review 1`, `Amendment 1 review`), retryOnLift (a chat reply or setup that hit the plan's usage limit runs again once it lifts: the time of the hit, or null; cleared when the session's next turn starts, when the card changes lane (a setup's survives Refine, Mockup, Spec, Plan and Try it), by Review for the spec writer and by a new setup) |
| **Turn** | session, n (from 1 per session), startedAt, endedAt, origin (`you` for your message or answer, and a Retry of one; `hive` otherwise), label (a turn that rides in another role's session: `Spec keeper · batch`, `Feedback reader · Send back`, `Spec amender · Amendment 1`, `Review findings`; `· resumed after a restart` added to a turn the hive resumes at startup), outcome (`report: done`, `report: blocked`, `no report`, `stopped`, `failed: <message>`, `ended`, or `cut off` for a turn still open at startup). visitId (the card's lane visit open when the turn started, taken in the same INSERT, so a turn counts in the round it started in; null for a turn from before visits were recorded), usage (what the turn used: the session's own tokens by model, and each subagent's with its label and type; empty for a turn whose runner never started, null while it runs and for a turn ended without a count, such as one cut off by a restart). One row for every turn the hive runs, inserted before the runner starts it (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md) |
| **Version** | card, label, worktreePath, screenshot, picked |
| **Amendment** | card, n, words (your Try it feedback), points (the keeper's reading), base (the branch's head when it opened), step (amending / spec / plan / build / after), takenOver (you wrote in the Spec chat), summary, review and reason (the spec writer's report), skippedHash, signedOff (auto / you), reviewed |
| **Issue** | card, foundIn, where (the spec's section), problem, guess (what was built instead), status (open, spec-fixed, no-change, sent, fixed, judged, severe, waiting, held, kept, settled, parked: closed by Park, shown as "Settled by Park"), the keeper's judgment (verdict, level, reason, recommendation, repeats, plain: its plain words for you as JSON, null for a judgment from before them), answer (yours; `held` lasts only from your answer to the move), flips (the repeats in a chain) |
| **Decision** | card, lane, what, alternative, sessionId, source |
| **PendingItem** | card, session (where the answer goes), kind (question / permission / approve / severe / loop), payload, recommendation, answer. `permission` is a request auto mode passed on in a chat lane. A question the spec writer asks while a review is applied carries `duringReview` in its payload, so it gets no Chat about this, and `offersSignoff` when Sign off would be yours, so it offers Send & sign off. An answer of `{ answers, signoff: true }` is Send & sign off. An answer of `{ chat }` is Chat about this: the question closed unanswered. A spec keeper question carries `explained`, aligned with its questions: a copy of each issue when it was asked, the recommended option's label, and for a repeat the earlier issue in words; an entry is null for an issue judged before plain words, and an item with none leaves `explained` out (`docs/specs/2026-11-29-readable-spec-keeper-questions.md`). |
| **Chat** | project, title, sessionId, existsYet, turnRunning, lastMessage, pending (the question waiting for you), draft (the idea-draft turn's state and result; `start-failed` with its `cardId` while the form waits on a card Add & start added: an empty reason while the start runs, the card's moveError once it failed), retryOnLift (a chat turn that hit the plan's usage limit runs again once it lifts: the time of the hit, or null; cleared when the chat's next turn starts, a draft's included), createdAt, updatedAt |
| **ChatEvent** | chat, at, type (`chat` or `error`), data. The chat page shows its messages from these rows. A "Made an idea" note's data also holds the card's id, which the chat page links to; a note whose card no longer exists shows as plain text. |
| **Rule** | Planned, for the shared rulebook and suggested rules only: text, origin card, status (active / suggested). A project's own rules live in its repo, `docs/hive/rulebook.md` (see Git, Project rulebook). |
| **Setting** | key, value (JSON). `notifications`: the notification switches, the sound (`none`, `default` or a macOS sound's name; the old `false` and `true` read as `none` and `default`) and the texts (`title`, `subtitle`, `message` templates), every switch on, macOS default and today's texts when the row is missing. `pageOrigin`: the origin the page last reported through `POST /api/presence`, which notification links use; dropped at startup when its port isn't one of this run's. `usageLimit`: the limit hold (type, resetsAt, since, readLifts, lastReadLift, firstCardId and the notification key it offers), the limit last notified (kept after a lift until its reset passes, so a re-hit doesn't notify again) and the reset a read last lifted. |
| **Event** | card, at, type, data. Every row of a card's history: `chat` (a message, yours or a session's text block), `error` (a failed or cut-off turn), `brief` (every version of the brief), `plan` (every plan), `build` (every `done` report), `check` (every finished round, with its spec issues), `judged` (every keeper turn's judgments), `feedback` (your Try it words), `accept`, `landed`, `setup`, `spec` (the spec's path and text at every sign-off, written with the move to Plan) and `park` (`{ lane, branch, specPath, mockup }`, one per Park: History reads an earlier start's spec and mockup from it, Delete the branches, the card page its "kept on" line) so far. The page shows the chat from these rows, never from Claude Code's transcripts, which Claude Code deletes after a while, and a card's history of plans, builds, Check rounds and feedback from them too. |

## API

```
GET    /api/board                         Projects × lanes with their cards
POST   /api/cards                         New idea { projectId, title, text, chatId?, start?, id?, waitsFor? }; start: add, then Start's move, and a failed start answers 200 with the card in Ideas and its moveError; id: the page's own UUID for the card, so a lost answer can be looked up (409 when a card has it); an add from a chat whose form waits on a card is refused with 409; waitsFor: the card it waits for, refused with 409 when gone, in another project, in Done or in the idea's chain, and refused together with start
PATCH  /api/cards/:id                     Edit an idea { title, text, waitsFor? }, only in Ideas; waitsFor left out keeps the link, null clears it, and the current card is never refused
POST   /api/cards/:id/move                Drag { lane }
POST   /api/cards/:id/park                Park: send the card back to Ideas from Refine through Try it; answers the card's summary
DELETE /api/cards/:id?also=              Delete the card and the ideas that wait for it: also names them, comma-separated, and must match the chain or it's 409; { left } lists anything git left behind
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
POST   /api/cards/:id/signoff             Leave Spec (refused unless the review is fresh)
POST   /api/cards/:id/back-to-spec        Send a blocked plan or build, a Check stopped by a severe verdict, or a failed Send back pick, back to Spec
POST   /api/cards/:id/back-to-build       One more Check round for a card Check stopped, or a failed Send back pick to Build
POST   /api/cards/:id/move-on             Move a card Check stopped, couldn't review, or couldn't judge, on to Try it
POST   /api/cards/:id/versions/:v/pick    Pick a mockup version
POST   /api/cards/:id/feedback            Send back { text, lane? }: without a lane the keeper reads it and the card goes to Build or Spec; text is required
DELETE /api/cards/:id/send-back           Edit: clear your stored Send back words after a failed pick
POST   /api/cards/:id/stop                Stop the running turn, or end a wait for Claude's API as a stopped turn
POST   /api/cards/:id/retry               Send a failed turn's message again
POST   /api/cards/:id/accept              Accept in Try it
GET    /api/cards/:id/ship                What Land on main would do now
POST   /api/cards/:id/land                Land on main { discard? }: answers once the card lands or is queued
POST   /api/cards/:id/leave-queue         Take a queued card out of its project's Land on main queue
POST   /api/cards/:id/back-to-tryit       Out of Ship, until Ship is built
POST   /api/cards/:id/setup               Set up the worktree (again)
POST   /api/cards/:id/app/start           Start the card's app in Try it · /app/stop · /app/restart
GET    /api/for-you                       Everything waiting for you, each with its lane actions and, in Try it, its app, and in Mockup, its mockup, and in Refine and Spec, what you get
GET    /api/roles                         Every role: its file, and what its sessions get beyond it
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
GET    /api/lanes/:lane/history           A lane across all cards
GET    /api/projects/:id/rulebook        The project's rulebook from its base, read again first: { path, blob, groups, unread, changed }
PUT    /api/projects/:id/rulebook        Save { groups, seen, over? }: { kind: saved | same | moved }; 409 while a Save runs or git refuses
GET    /api/rules  · POST · PATCH         Planned: the shared rulebook and suggested rules
GET    /api/projects · POST               Projects in board order; POST { path, create? } adds one, and answers { missing } for a folder that doesn't exist
PUT    /api/projects/order                The order of projects { projectIds }: the shown projects in their new order, fitted into the places they hold with fillSlots, so a hidden one keeps its place; unknown ids skipped, 400 unless distinct strings; sends projects.reordered when the order changed; answers ProjectsResponse
PATCH  /api/projects/:id                  Change its color or its notifications { color?, notify? }
POST   /api/projects/:id/check            Run the trust probe again
GET    /api/projects/:id/removal          What removing it would delete: { cards, unlanded, chats }, counted without fetching
GET    /api/projects/:id/ideas            One project's ideas, oldest first, each with its text and the chat it came from: { project, ideas }
GET    /api/projects/:id/wait-options?for= The cards an idea may wait for: the project's cards not in Done or being deleted, in lane order then oldest first, without the idea, each with loop (picking it would make the ideas wait for each other); the idea's current card stays once in Done
DELETE /api/projects/:id                  Remove it: each card deleted as Delete card does, then its chats, then the project; { left }
GET    /api/folders?path=                 The folder names that complete a typed path, as whole field values
GET    /api/usage                         Plan usage: every window and the tips, as last read, and the limit hold with how many cards wait; starts no read
POST   /api/usage/retry-all               Retry all: the limit hold lifts, and every waiting card carries on; answers the usage as it now stands
GET    /api/health                        Status and the app's version
GET    /api/device                        Who the page is: { kind: mac } · { kind: device }
GET    /api/certificate                   The hive's root as DER (application/x-x509-ca-cert), for a phone to install
GET    /api/devices                       Settings' Other devices, the same on the Mac and on a device: the Tailscale address, the root's fingerprint and dates or its problem, the listen problems
GET    /api/settings                      The notification switches, sound and texts, whether a notification can reach you (looks for terminal-notifier afresh), and the macOS sounds
PATCH  /api/settings                      Change any of the switches, the sound or the texts { notifications }
POST   /api/settings/test                 Send a test notification, whatever the switches say: { ok } or { ok: false, message }
POST   /api/settings/sound                Play a macOS sound on the Mac { sound }: { ok } or { ok: false, message }
POST   /api/presence                      The page is in front or not { tab, inFront }; saves the page's Origin for links
GET    /api/events?tab=                   SSE stream; with the page's tab id, the tab counts as present while it's open
```

**The guard** (`security.ts`, `docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`). Every request passes `guard`, built around a pure `classify`, which sets `res.locals.client`:

- **The Mac's own page** is a loopback socket with a `localhost` or `127.0.0.1` Host on one of the page's ports, and no `x-hive-device-proxy` header (which the Try it proxy puts on everything it forwards, so an app that relays to the hive on loopback can't pass a device off as the Mac). A foreign Origin is refused; `Origin: null` reaches only a mockup file.
- **Anything else** is another device, which reaches the hive over Tailscale: the hive listens nowhere else. Over plain HTTP it gets only a bodyless `308` to `https://`. Over TLS the Host must be one of the certificate's names on the hive's port (so DNS rebinding fails), and the Origin, when sent, `https://` plus such a Host, or `null` on a read of a mockup file, as on the Mac. Nothing else is asked of it: there's no pairing, and the tailnet decides who gets in.
- **The JSON-body rule** holds for everyone, and every response but a mockup file's forbids framing (`X-Frame-Options: DENY`, `frame-ancestors 'none'`).
- **Only the Mac's page counts:** a device's `POST /api/presence` and its stream's `?tab=` change nothing, so Stay quiet and notification links only ever hear the Mac.

The mockup route is the one exception to the origin rules: a sandboxed mockup page runs in an opaque origin, so its own module scripts, fonts and `fetch()` calls arrive with `Origin: null`. Only `GET` and `HEAD` of a mockup file are let through with it, on the Mac and on a device alike, and only that route sends `Access-Control-Allow-Origin: *`. It also takes the app's `X-Frame-Options` off, and its sandbox CSP replaces `frame-ancestors`, so the card page can frame the mockup as before. Every other route still refuses any Origin that isn't the hive's own.

**Listening** (`net/listener.ts`). One `net.Server` per address, at `127.0.0.1` and `::1` and at each address in the set (`net/addresses.ts`: Tailscale's own addresses on the Mac, `Self.TailscaleIPs` in 100.64/10 and fd7a:115c:a1e0::/48 matched against the network interfaces, and its name, `Self.DNSName`, from `tailscale status --json`, read every minute; a failed read keeps the last names, and with Tailscale not running the set is empty and the hive answers only the Mac. Local-network addresses and the Mac's `.local` name are never in it), never `0.0.0.0` or `::`, and listened on again as the set changes. Each connection's first byte decides: a TLS handshake goes to an HTTPS server, anything else to plain HTTP, both serving the same app. A socket that sends nothing is closed after 10 s; header and request time limits run on both servers; connections from the set's addresses are capped. An address that can't be listened on is logged and named in Settings; only a port taken on `127.0.0.1` ends the hive.

**Certificates** (`tls/index.ts`). In `dirname(HIVE_DB)/tls/`, a folder kept to the user. The root, "Claude Hive", is EC P-256 for 10 years, `CA:true, pathlen:0`, EKU `serverAuth`, with critical name constraints permitting DNS `ts.net`, Tailscale's IP ranges (100.64/10 and fd7a:115c:a1e0::/48) and only the mail subtree `.invalid`: nothing on the local network. It's made once with `/usr/bin/openssl` (LibreSSL 3.3.6, so `-config`/`-extfile` files, never `-addext`), and a root on disk that isn't one the hive made (other constraints, the earlier build's wider ones included, or a key that doesn't match) is made again. The server certificate is EC P-256 for 730 days, EKU `serverAuth`, with a SAN for every name in the set; it's made again when the set gains a name or less than 30 days are left, and swapped in with `setSecureContext()`. Keys are written at 0600.

## Frontend

How the page looks and behaves, the styling rules and the keys, is in `docs/DESIGN-PRINCIPLES.md`.

**Pages.** Home is at `/` and the Board at `/board`; `/for-you` is replaced by `/` (`<Navigate to="/" replace />` in `main.tsx`), so Back can't return to it. Home's code keeps the name ForYou (`ForYou.tsx`, `ForYouProvider`, `Hive.forYou()`, `/api/for-you`) (`docs/specs/2026-11-30-for-you-is-the-main-page.md`).

**The card frame** (`docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md`): `/cards/:id` is a parent route, the app's first nested one, written in `pages/cardRoutes.tsx` and mounted in `main.tsx`'s `<Routes>`, so the page tests mount the same tree.

- **`pages/CardFrame.tsx` is its element:** `Header`, `main`, the card's band (`components/CardBand.tsx`: project, title, badge, lane strip, ☰ and Delete card) and an `<Outlet>`. Its children are the lane view (`Card`, the index route), `history`, `history/:visitId`, `sessions`, `sessions/:sessionId` and `tokens`. It stays mounted while you move between them, so it calls `useCardLive(id)` once for all four, and the band never reloads or blinks.
- **The outlet context** is `{ live, reload, gone, viewing, fromForYou }`, read with `useCardFrame()` from `components/cardFrame.ts` (its own module, so the pages never import the frame). `viewing` is the look-back lane from `?lane=`; `fromForYou` is `cameFromForYou(location.state)` taken when the frame mounts or `id` changes, so the ☰ links, History's and Sessions' redirects and their own links carry no state. The pages render fragments below the band and read no card of their own.
- **The page** comes from `useMatch` on `/cards/:id/history/*`, `/cards/:id/sessions/*` and `/cards/:id/tokens`, anything else being the lane view (`useMatches` needs a data router, and the app is on `BrowserRouter`). It sets the shell (`data-page` on the frame's root: the lane view fits the window, the other three scroll it), the ☰'s marked item, and whether the strip's current lane is a link.
- **The band sticks** on History, Sessions and Tokens above 60rem (`data-sticky`), with a line drawn as a shadow while the window is scrolled (`data-stuck`). A `ResizeObserver` writes its height as `--card-band-height` on the frame's root, with `style.setProperty`, so History's visit list, Sessions' list and Tokens' round anchors offset by it.

**The theme** (`docs/specs/2026-11-29-dark-theme-chosen-in-settings.md`): Light, Dark or Match system, picked on Settings.

- **`<html>` always carries the resolved `data-theme="light"` or `"dark"`,** which the dark block at the end of `tokens.css` keys on. Match system never reaches CSS.
- **The choice is kept in this browser,** in `localStorage` key `hive.theme` (`light`, `dark` or `system`; missing, unknown or unreadable is `system`). It isn't sent to the hive.
- **`ThemeProvider`** (`components/theme.tsx`, outermost in `main.tsx`) holds the choice, writes `data-theme` in the same call as a pick, follows `prefers-color-scheme` the whole time it's mounted, and follows `storage` events for `hive.theme`, so other open tabs change too. `useTheme()` gives `{ choice, resolved, systemDark, setChoice }`.
- **A pre-paint script** at the top of `index.html`'s `<head>`, inline and not a module, reads `hive.theme` and resolves Match system before the stylesheet loads, so the built page's first paint is already in the right theme. It's the theme module's twin: a change to how the choice is read or resolved goes in both. Under `npm run dev`, Vite adds the CSS from JavaScript, so a white first frame there is expected.
- **The fonts ship with the page:** `main.tsx` imports Inter and JetBrains Mono from Fontsource, weights 400 to 700 and 400 italic, under the family names the font tokens already use. Nothing loads from the network.

**The comb** (`docs/specs/2026-11-30-empty-home-animation.md`, `docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md`, `docs/specs/2026-12-01-animation-off-when-nothing-waits-always.md`, `docs/specs/2026-12-01-a-few-orange-cells-in-home-s-comb.md`): with nothing waiting, or all the time under Always, Home's backdrop is a Game of Life on hexagonal cells.

- **The rules are a pure module,** `components/combLife.ts`: the grid in odd-r offset rows, wrapping at all four edges, a generation (2 to 4 live neighbours survive, exactly 4 are born), seeding, the live-set hash and its history of 12 generations for the stall check, a click, a resize that keeps the live cells centred, the still picture, and the geometry. No DOM and no timers; every random draw is injected. A few cells are orange: `Grid.accent` is a flag beside age, set only at birth and cleared at death, so it never changes which cells live (`step`, `seed`, `clickAt`, `liveHash` and `stalled` don't know it). A seeding makes 12 cells orange; a birth takes orange with the chance (its orange parents) / 4, in random order; while fewer than 8 are orange, up to 2 of a generation's grey births turn orange at random (sparks); 15 is the cap. All are counted over the whole grid, not per window size. A click wakes grey cells only. The still picture is topped up to at least 8 orange among its live cells.
- **`components/Comb.tsx` draws it** on two canvases, the empty comb (drawn once per size and theme) and the live cells, through one imperative controller (`createComb`) that a single effect keyed on Reduce motion creates and destroys, so React never re-renders per generation. A theme change calls its `recolor()`: the same cells, the tokens read again. It takes no clicks itself: `Comb`'s `clicksFrom` names the element whose clicks it hears (Home's `<main>`), with one native listener that goes with the controller, and hands the controller's `click(x, y)` window coordinates only when `bareBackground()` says the click landed outside every link, control, label, summary, `article` (Home's entries), heading and `[role]`, and didn't end a text selection. A still or leaving comb ignores `click()`. Each cell has a `tone`, grey or orange, set from `Grid.accent` when a live cell's change starts and kept while it fades out; orange cells are drawn on a second ramp from `--color-comb-accent-new` and `--color-comb-accent-old`, with up to 2 × `RAMP_STEPS` whole-cell groups, falling back to the grey ramp when an accent token is missing.
- **It draws only while something moves.** Generations are a `setTimeout` chain at `--comb-generation`; frames run on `requestAnimationFrame`, at most one per 33 ms, only while a cell is still growing or fading (70% of a generation), and stop between fades. A frame repaints only the cells still changing: each one's full-size tile is erased with `destination-out`, then the cell is drawn as it is now; a new size, `recolor()` and a tab coming back repaint it whole. The canvases hold 1 pixel per CSS pixel, whatever `devicePixelRatio` says, and cells are traced without `closePath()`, which in Chrome measures the whole path each time. A stall (nothing lives, or a live set from the last 12 generations) stops the generations and reseeds 20% of the empty cells after 4 s. A hidden tab stops both, and a visible one waits a whole interval. A `ResizeObserver` rebuilds after 120 ms of quiet, except while the comb leaves.
- **The choice is `localStorage` `hive.animation`** (`components/animation.ts`): `off`, `empty` (When nothing waits for you) or `always`; the old switch's `on`, a missing key, an unknown value and an unreadable storage read as `empty`. `useAnimation()` returns an `AnimationChoice` and follows other tabs through `storage` events. With no provider above Home and Settings, a choice storage refuses is kept in the module for the rest of the visit, so every page's hook reads it; a write storage takes clears it. `useReducedMotion()` follows `(prefers-reduced-motion: reduce)` live; under it the comb is `stillPattern`, drawn once, with no timers and no clicks. Neither is in the hive's Setting table.
- **Home places it** (`pages/ForYou.tsx`) while `want` holds: the choice is Always, or When nothing waits for you while the list is loaded, empty and error-free. Under Always the one comb carries on as entries come and go, and shows while the list loads and behind a failed load. It sits in a box that is `.page`'s first child, before the header: fixed to the window (`inset: 0`) under all of Home's content (`isolation: isolate` on `.page`, `z-index: -1` on the box), with no pointer events and no layout space. Nothing between it and the body may set `transform`, `filter`, `backdrop-filter` or `contain`, which would pin it to that element. `.page` fills the window and `<main>` reaches its bottom, so every click below the header lands in `<main>`. `Header`'s `clear` prop is true while a comb shows, isn't leaving and Home is empty: `data-clear` makes Home's header transparent, with no bottom line, and every other page's header renders no `data-clear`. A comb that should go fades its box over `--comb-leave` while the header fills back in over the same time, then unmounts; under Reduce motion it unmounts at once. Each time it should show again, a new comb mounts under a new key.

**The activity line** (`docs/specs/2026-12-01-a-thinking-line-that-moves.md`): the line under a chat or a session's feed ("Thinking…", a tool's line) moves while a session works.

- **One component,** `components/ActivityLine.tsx`, shared by `ChatLog` and `SessionFeed`. It draws the logo from `HIVE_CELLS` (exported by `HiveMark.tsx`) in front of the words, and the words in one `<span>`, so the elements survive a text change and the band doesn't restart.
- **When it moves:** unless the line is a wait. `ChatLog` passes `working` false for `waitLine`, for a `chat.activity` with `wait: true`, which only the committer's retry sends, kept as `CardLive.activityWait` and cleared by the next activity and by `turn.ended`, and while a question or permission waits (`pending`), which leaves a tool's line above a permission card. `SessionFeed` passes it false while `SessionSummary.asking`, an unanswered question or permission of that session, and `useSessionFeedLive` refetches on `pending.updated` so it follows.
- **CSS `@keyframes` only,** on the cells' `opacity` and the words' `background-position`, with no timers. `useReducedMotion()` sets `data-still`, which stops both. Settings' Animation choice is the comb's alone and isn't read.

**The last chat** (`docs/specs/2026-12-01-chat-opens-the-last-chat.md`): `localStorage` `hive.lastChat`, a JSON map of project id to chat id, kept in this browser like `hive.theme` and `hive.animation` and not in the hive's Setting table. `pages/ProjectChat.tsx` writes it once a chat has loaded, through `rememberChat` in `components/lastChat.ts`, so every way into a chat counts and the new-chat page doesn't. `useLastChat()` reads it, follows `storage` events, and keeps a map storage refused for the rest of the visit. `chatPath` in `components/ProjectHeading.tsx` opens the chat that asks (the remembered one first), then the remembered chat, then the largest `updatedAt`, then a new chat. Stale entries aren't pruned.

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
| Notifications | `terminal-notifier` 3.x from Homebrew, not bundled: run with `execFile` and an argument array, no shell. macOS's own `afplay` plays a sound from `/System/Library/Sounds` for Settings' ▶, the same way |
| TLS | The hive's own certificate authority, made with macOS's `/usr/bin/openssl` (LibreSSL) through `execFile`; no npm dependency |
| QR code | `uqr`, drawn as SVG cells in token colors |
| Hosting | Your Mac: `127.0.0.1` and `::1` for the Mac's own page over plain HTTP, and Tailscale's own addresses over HTTPS for other devices, on the same port; never `0.0.0.0`, `::`, a local-network or a public address |

The page can start sessions that run commands on your machine, so nothing but the Mac's own page and devices on your tailnet may reach it, over HTTPS with the hive's own certificate. There's no pairing: Tailscale decides who that is (`docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`).

## Risks to Check First

1. **Subscription limits** with several sessions running at once. The header's usage meter and the Usage page show every window `/usage` reports (`docs/specs/2026-11-29-usage-status.md`), but how the hive should pace itself near the limits is still open.
2. **Several copies of one app running side by side:** ports, local databases, and file watchers that also see `.claude/worktrees`. Each card's own ports and copied local files cover the first two for apps whose ports can be set from outside; a port fixed in a tracked file, a server database and file watchers remain.
3. **Comparing screens with the mockup:** the tester opens a kept mockup's pages beside the app and reports the differences in words, as spec issues. Whether its judgment is reliable enough, or a pixel diff is needed, is still open.
4. **Session archive:** Claude Code deletes old session files after a while, so the archive at Done must run before that happens.
5. **Projects in folders nobody has trusted.** Sessions there run without the project's CLAUDE.md. Adding a project runs a trust probe, a throwaway Haiku session that reports which CLAUDE.md files load, and the project's row warns when the repo has one that doesn't load.
6. **Your own settings reach every session** through `settingSources: ["user", …]`, including all your MCP servers and plugins, which full access lets every role use. The tester is the exception: its turns run with `strictMcpConfig` and only the hive's own browser. The runner sets `permissionMode: "auto"` itself, so changing your own default doesn't change the hive.
7. **Other devices on your tailnet.** There's no pairing, so every device Tailscale lets reach the Mac on the hive's port gets its full access, and so does any node shared into your tailnet: who may reach the Mac is set in Tailscale's own access controls. The first visit's certificate warning is passed once before the root is trusted, over Tailscale, which already checks the other end. See `docs/changelog/2026-12-02-mobile-portrait-version.md`.
8. **A question that waits for you for hours.** The turn that asked holds a `canUseTool` call open until you answer. Whether that holds for hours is untested. If it doesn't, the answer goes to the session as a new turn, as after a restart. The SDK's types also show that a question can resolve on its own after a stretch of idle time (`afkTimeoutMs`), which is untested too.

Copies from an earlier point, fixed-format reports and folder trust were checked on 2026-11-26; the results are in the Feasibility Notes of `CONCEPT.md`.
