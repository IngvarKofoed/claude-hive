# Notifications when a card needs you

The hive works hands-off, but when a card starts waiting for you the only sign is the For you count in the page's
header. A page in the background, or a closed one, leaves the card waiting unseen. This card makes the backend send a
macOS notification each time a card joins For you, and each time a project chat asks a question, whether or not the
page is open. Each notification says what the card wants in For you's own words, and a click opens the card or the
chat. A new **Settings** page behind ☰ turns them on and off: all at once, by kind, by project, with or without sound,
and "Stay quiet while the hive's page is in front of you". The settings are saved in the hive's database. The
notifications go through `terminal-notifier` 3.x from Homebrew. It's the one helper that can open a URL on click.

There's no mockup. The Settings page follows the Projects page's look: panels, `ProjectDot`, the shared buttons.

## Outcome

**What you get:**

- **A macOS notification for every new wait:** a card that joins For you, or a project chat that asks you something.
  It arrives with the page closed too. It names the project and the card (or chat), says what it wants in For you's
  words, and opens that card's page, or the chat, when you click it.
- **One notification per wait.** A card that stays waiting doesn't notify again, and a restart doesn't notify what was
  already waiting.
- **A Settings page behind ☰**, saved in the hive: one switch for all notifications, one for each of five kinds, one
  per project, Sound, and Stay quiet while the hive's page is in front of you. All start on.
- **Settings says when notifications can't reach you:** not on macOS, `terminal-notifier` missing or too old, or the
  last send failed. Each problem comes with its fix, and a **Send a test notification** button lets you check. While
  notifications are on and there's a problem, ☰ and its Settings item carry a warning mark on every page.

**How to verify:**

- Install `terminal-notifier` with `brew install terminal-notifier`. In Settings, press **Send a test notification**
  and allow terminal-notifier when macOS asks, or in System Settings › Notifications › terminal-notifier. Then move a
  card to Refine and switch to another app. When the product owner's first turn ends, a notification shows: the
  project as its title, the card's title below that, and "Reply to the product owner, or say Good." Clicking it opens
  the card's page in the browser.
- With the hive's page in front, send the product owner a message and wait for its reply: no notification. Turn Stay
  quiet off and do it again: one arrives. Leave the card waiting a few minutes: no second notification.
- Restart the hive while two cards wait: nothing arrives. In a project chat, ask Claude to ask you a question, then
  close the page: a notification arrives, and clicking it opens that chat.
- In Settings, turn off Your turn in a chat, or the card's project. The next Refine reply sends nothing, and a
  question from a card in another project still notifies. Uninstall `terminal-notifier` and press Check again in
  Settings: ☰ shows a warning mark on every page, and Settings says nothing can be sent and shows `brew install
  terminal-notifier`.

## Key decisions

- **For you decides what notifies** (reuses). The notifier reads `Hive.forYou()` and sends for entries it hasn't seen
  before, using the entry's own `text` line. A notification exists exactly when a For you entry does: same cards, same
  words, never a second reading of the card. Events on the `EventHub` only tell it when to look again.
- **A wait is the card plus its `waitingSince`** (reuses). `HiveDb.updateCard` already restarts `waiting_since`
  whenever a card starts needing you or changes lane while it does, so a new value is a new wait. A chat question is
  its pending item's id. The set of waits already seen lives in memory. At startup it's filled from For you and the
  chats' open questions before `recoverAfterRestart()` runs, so what was waiting stays quiet, while a turn the restart
  cut off, which stops a card, still notifies. No new column.
- **A wait must last 3 seconds before it notifies** (new). Some waits end almost at once: Review & sign off's
  automatic sign-off, or a question answered at once. Those send nothing. The delay also lets the error line or pending
  row land first, so the notification's text is the final one.
- **Silenced is never sent later** (new). Whether a wait is silenced depends on the switches and the page as they are
  when it would be sent, once the settle delay is over. A silenced wait is then marked as seen and dropped. Turning a
  switch back on, or leaving the page, doesn't send a pile of old waits.
- **`terminal-notifier` 3.x from Homebrew, with no fallback** (new dependency, outside npm). It's the only helper that
  opens a URL on click (`-open`) and replaces a card's earlier notification (`-group`). Version 3.0 was rebuilt on
  Apple's UserNotifications framework, because the old API's clicks fail on macOS 26. It isn't bundled: 3.x is an
  `.app` built with Xcode, and npm's `node-notifier` vendors the old 2.0.0. It sits behind a `NotificationSender`
  interface, so tests never send. See Alternatives for `osascript`.
- **Being in front is tied to the event stream** (extends the `/api/events` route). Each page load picks a tab id and
  opens `/api/events?tab=<id>`. It posts `POST /api/presence { tab, inFront }` whenever that changes. A tab counts only
  while its stream is open, so a closed or crashed tab can never keep the hive quiet. This needs no heartbeat.
- **Settings in a new key/value `settings` table, the project switch on the project row** (new table; extends
  `projects` the way `color` did). Notification settings are one JSON row, with defaults when it's missing. `notify`
  is a column on `projects`, default 1, saved through the existing `PATCH /api/projects/:id`. A new project starts on,
  and a removed project takes its switch with it.
- **Links use the page's own origin** (new). The `Origin` header of each `POST /api/presence`, which `localOnly`
  already checks, is saved as `pageOrigin`. So a click opens the port you actually use: Vite's in `npm run dev`, the
  hive's own otherwise. At startup, a saved origin whose port isn't one of this run's ports (`localOnly`'s list: the
  hive's own and Vite's) is dropped. Until a page reports, or when none ever has, links use
  `http://127.0.0.1:<HIVE_PORT>`. A switch from `npm run dev` to a built hive, or to other ports, so never leaves a
  dead link.
- **A problem shows on ☰, on every page** (extends the header's ☰). While notifications are on and Settings lists a
  problem, the ☰ button and its Settings item carry a warning mark. Without it, a missing helper or failing sends would
  leave the feature off without a word, and you'd have no reason to open Settings.

## Goals

- A card waiting for you is noticed when the page is in the background or closed.
- One notification per wait, with the words For you uses.
- Notifications stay easy to tune down, and quiet while you're already looking at the hive.

## Non-goals

- Browser notifications from the page itself.
- Phone, email, Slack or any other device.
- Ideas cards: they wait by design and aren't in For you.
- The header's Projects filter: it lives in one browser, so it doesn't silence notifications.
- Pacing or alerts about plan usage limits, and any setting besides notifications.
- Answering from the notification, or reusing an open hive tab on click: a click opens a new tab.

## Design

### What notifies, and under which switch

| For you `kind` | Switch |
| --- | --- |
| `question`, `permission` | **Questions:** a session asks you something, or asks to do something |
| `stuck`, `waiting` | **Stuck:** a turn failed or stopped, or nothing runs and the card needs you to carry on |
| `your-turn` | **Your turn in a chat:** Refine, Mockup or Spec waits for your reply |
| `sign-off`, `review-again`, `try-it`, `land` | **Ready for you:** a spec to sign off or review again, an app to try, a card to land |
| a project chat's open question | **Project chat questions** |

`NOTIFY_KINDS` in `packages/shared` lists the five keys (`questions`, `stuck`, `your-turn`, `ready`,
`chat-questions`), with their labels and descriptions, in this order. The map from `ForYouKind` sits next to it.
Settings and the notifier both read it.

### The notifier

`packages/backend/src/notifications/index.ts` holds `Notifier`, built in `server.ts` with the hive, the chats, the
database, the hub, the sender and the presence. It's built after `Hive` and `ProjectChats`, and before either
recovers after the restart.

- **Seeding.** The constructor puts every current For you entry (`card:<id>@<since>`) and every chat's open question
  (`chat:<chatId>@<pendingId>`) in `seen`. It sends nothing.
- **Looking again.** It subscribes to the hub. Every event except the streaming ones (`chat.delta`,
  `projectChat.delta`, the two `activity` events, `usage.updated`, `settings.updated`) schedules one check in 3 s, if
  none is scheduled. So a busy stretch costs at most one `forYou()` call every 3 s.
- **A check** builds the current keys from `hive.forYou()` and the chats' open questions:
  - A key it hasn't met gets a first-seen time, and a check is scheduled for 3 s later.
  - A key first seen at least 3 s ago moves to `seen` and goes through the gate below.
  - A key that's no longer current is dropped from both maps, so a later wait with a new `since` is new.
- **The gate**, checked at the moment of sending:
  1. notifications are on;
  2. the wait's kind is on;
  3. its project's `notify` is on;
  4. Stay quiet is off, or no tab is in front;
  5. the sender is available: macOS, and the helper was found.

  A wait that fails any step stays in `seen`, and nothing is sent.
- **The notification:**
  - title: the project's name;
  - subtitle: the card's title, or `Chat: <chat title>`;
  - message: the For you line, or for a chat, the same question line For you builds: the first question, then
    "(and N more)". The line moves out of `whatItWants` into a helper both can call, capped at 200 characters;
  - click: `<pageOrigin>/cards/<id>`, or `<pageOrigin>/projects/<projectId>/chat/<chatId>`;
  - group: `hive-<id>`, so a card's newer notification replaces its older one in Notification Center;
  - sound: the system default when Sound is on, and none otherwise.

### Sending

`notifications/sender.ts` implements `NotificationSender` with two methods. `send(note)` resolves to `{ ok: true }` or
`{ ok: false, message }`. `status()` reports what Settings shows.

- **Finding the helper.** It looks for `/opt/homebrew/bin/terminal-notifier`, then `/usr/local/bin/terminal-notifier`,
  then `PATH`, since the hive may be started without Homebrew on its `PATH`. It also reads the helper's version.
  `status()` always looks afresh, so `GET /api/settings`, Check again and the test send see an install or uninstall
  at once. Before an ordinary send it looks again at most once a minute.
- **A send** is `execFile` with an argument array (`-title`, `-subtitle`, `-message`, `-open`, `-group`, and `-sound
  default` when Sound is on), with no shell and a 10 s timeout. A card title can't inject anything that way.
- **The outcome.** A non-zero exit, a timeout or stderr output becomes the last failure, with its time and text. The
  next good send clears it. Both go to the hive's log. Whenever a send's outcome or a fresh look for the helper
  changes the status, the hive emits `settings.updated`, so the warning on ☰ follows at once.
- **A version below 3.0** still sends, but Settings warns that clicks may not open the card on macOS 26.

### Presence

`notifications/presence.ts` keeps `Map<tab, { streams: number; inFront: boolean }>`.

- **The streams.** The `/events` route reads `tab` from the query, counts the stream in, and counts it out on
  `close`. The last stream out removes the tab.
- **The page's reports.** `POST /api/presence { tab, inFront }` sets `inFront` only for a tab that has a stream open.
  For any other tab the request is accepted and changes nothing. The request also saves its `Origin` as `pageOrigin`,
  when that differs from the one stored.
- **`anyInFront()`** is true if any tab is in front.

On the page, `api/events.ts` picks the tab id when the module loads (`crypto.randomUUID()`) and puts it on the
EventSource's URL. It reports `document.visibilityState === "visible" && document.hasFocus()` each time the stream
opens, and on every `visibilitychange`, `focus` and `blur`.

### Settings, stored and served

- **Storage.** A `settings` table (`key TEXT PRIMARY KEY, value TEXT NOT NULL`, JSON). Its rows are `notifications`
  and `pageOrigin`. A missing `notifications` row means every switch on, Stay quiet included. At startup, a
  `pageOrigin` whose port isn't the hive's own or Vite's in this run is deleted. `projects` gains
  `notify INTEGER NOT NULL DEFAULT 1` through `ADDED_COLUMNS`, and `ProjectSummary` gains `notify: boolean`.
- **Shared types:**
  - `NotificationSettings { enabled, kinds: Record<NotifyKind, boolean>, sound, quietInFront }`;
  - `NotifyStatus { macos, helper: { path, version } | null, helperTooOld, lastFailure: { at, message } | null,
    lastSentAt }`;
  - `SettingsResponse { notifications, status }`.
- **API:**
  - `GET /api/settings` returns `SettingsResponse`, re-checking the helper.
  - `PATCH /api/settings { notifications }` takes any subset of the switches, `kinds` too. It refuses anything that
    isn't a boolean, saves, and emits `settings.updated`. That event always carries the whole `SettingsResponse`,
    status included.
  - `POST /api/settings/test` sends "Test notification" / "Notifications reach you." with a click to `/settings`. It
    ignores the switches, and answers with the send's outcome.
  - `PATCH /api/projects/:id` accepts `{ notify }` beside `{ color }`, and emits `project.updated` as it does today.

### The Settings page

`pages/Settings.tsx` at `/settings`. ☰ gets a third item, **Settings**, noted "Notifications". The page is built from
`Panel`s, top to bottom:

1. **Can notifications reach you?** It shows one line per problem, each with its fix:
   - "Notifications need macOS."
   - "terminal-notifier isn't installed, so nothing is sent," with `brew install terminal-notifier`.
   - "terminal-notifier <version> is too old: clicking may not open the card," with `brew upgrade
     terminal-notifier`.
   - "The last notification didn't go out: <message>," with its time.

   With no problems it says "Notifications reach you", and when the last one was sent. Below it come **Send a test
   notification**, which shows the outcome in a line, and **Check again**, which reloads the status. A note says that
   if the test doesn't show, macOS may be blocking it: System Settings › Notifications › terminal-notifier › Allow
   notifications. A Focus mode holds them back too.
2. **Notifications:** one switch, "Send notifications".
3. **What to notify about:** the five switches with their descriptions, from `NOTIFY_KINDS`.
4. **Projects:** a switch per project, with its `ProjectDot` and name, in board order.
5. **How:** Sound, and Stay quiet while the hive's page is in front of you.

- **Saving.** Every switch saves the moment you flip it. As with the Projects page's color swatch, it shows the new
  state while the save runs, puts the old one back if the save fails, and shows the error.
- **When notifications are off,** the switches in panels 3–5 are greyed and keep their values.
- **Staying current.** The page follows `settings.updated` and `project.updated`, so two tabs agree.
- **The switch.** It's a new `components/ui/Switch`: a checkbox with `role="switch"`, styled through tokens.
- **The warning on ☰.** `HeaderMenu` reads a small hook that loads `GET /api/settings` when the page loads and each
  time the stream opens, then follows `settings.updated`. While `enabled` is on and any problem from panel 1 applies,
  the ☰ button and its Settings item carry a warning mark. The button's label then says that notifications can't
  reach you.

### Docs

- **CONCEPT.md:**
  - The Page gains Settings.
  - Hands Off notes that what reaches you also arrives as a macOS notification.
  - Out of Scope's "notifications outside the page" becomes "notifications on other devices".
- **ARCHITECTURE.md:**
  - the Notifier, in the Overview table;
  - `notifications/`, in the Project Structure;
  - the new routes and `?tab=` on `/api/events`, in the API;
  - `settings` and `Project.notify`, in the Data Model;
  - `settings.updated`, in the event list;
  - `terminal-notifier`, in the Tech Stack.

## Open questions

- **Q:** Should a card's notification be removed from Notification Center when its wait ends (`terminal-notifier
  -remove hive-<id>`)? **Default:** no. `-group` already keeps one notification per card, and removing costs a
  helper run on every card that stops waiting.
- **Q:** Should a page left in front with nobody at the Mac stop counting as in front after some idle minutes, so
  waits still collect in Notification Center? **Default:** no. Turn off Stay quiet if you often walk away from the
  page.
- **Q:** `terminal-notifier` 3.0 added exit codes 2–6 and a `-diagnose` flag. Can either tell "macOS blocks
  notifications" apart from other failures? **Default:** the build checks on this Mac. If one can, Settings names it
  as its own problem, with the System Settings path. If not, the test button and its note cover it.
- **Q:** What if `-open` doesn't open the URL on click on macOS 26, even in 3.x? **Default:** the build tries
  `-execute "open <url>"` instead. If that fails too, it's a severe issue for the spec keeper, not a quiet switch to
  another helper.

## Alternatives considered

- **`osascript -e 'display notification …'` as the sender, or as a fallback without the helper.** It's always there,
  but a click can't open the card. The notification is filed under Script Editor. And on macOS 26 it's reported to do
  nothing and still exit 0, so a fallback would look as if it worked while dropping everything.
- **Bundling a notifier** (`node-notifier`, or our own Swift helper). `node-notifier` vendors `terminal-notifier`
  2.0.0, whose clicks fail on macOS 26. Our own `.app` needs Xcode to build and signing to keep macOS happy. Homebrew
  already ships 3.x for Tahoe.
- **Hooking `HiveDb.updateCard`, where `waiting_since` is set, instead of watching For you.** It catches the moment
  exactly, but not what the card wants: the error line and the pending row are written around it. It would also
  repeat For you's rules a second time.
- **Saving the notified waits in SQLite.** It would survive a restart by itself. But seeding from For you at startup
  gives the same "don't notify what was already waiting" with no column and no backfill.
- **A presence heartbeat** (the page posts every 20 s, and the hive forgets a tab after 45 s). It needs no change to
  `/events`, but a closed page keeps the hive quiet for up to 45 s, and there's one more timer on each side.
- **A For you banner on top of the ☰ mark, or problems only on the Settings page.** You picked the ☰ mark alone.
- **`pageOrigin` in memory only, or saved with no startup check.** You picked saving it and dropping a port this run
  doesn't use, so a mode or port change can't leave a dead link.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead first adds the shared types (`NotifyKind`, `NOTIFY_KINDS`,
  `NotificationSettings`, `NotifyStatus`, `SettingsResponse`, `ProjectSummary.notify`, `settings.updated`), which
  settle the API. It then builds the backend: `notifications/` (notifier, sender, presence), the `settings` table and
  `projects.notify`, the routes, the `server.ts` wiring, and the docs and changelog. Once the types are in, a subagent
  builds the page in parallel: `pages/Settings.tsx`, `components/ui/Switch`, the ☰ item and its warning mark, the API
  client methods, and presence reporting with the tab id in `api/events.ts`.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The notifier's seeding, settle delay and gate are where the `(new)`
  decisions get interpreted. The page is a form over a settled API, with the Projects page as its model.

## Amendments

- 2026-11-29: How to verify's first bullet now allows terminal-notifier's notifications in macOS, through a test
  notification, before checking a card's notification. After a fresh install macOS refuses the first sends until you
  allow them, so the bullet failed as written.
