# Accept and the app's link on For you

A card in Try it shows on For you with no buttons and no way into its app, so testing it or accepting it means opening
the card first. That was on purpose: the For you actions spec (`docs/specs/2026-11-28-for-you-actions.md`) left Try it
off the list because "you test on the card page anyway". This revisits that choice. A Try it entry now offers
**Accept**, in one click, and one link to the card's running app. Where there's no running app to link to, the entry
says so instead. The setup session marks which of its processes is the one you open. A Try it card stuck on a failed
Send back pick gets its error line's buttons on the list too, like any other stuck card. Send back stays on the card
page, where you write the feedback.

## Outcome

**What you get:**

- **Accept on For you:** a Try it entry offers Accept, with no confirm step. It's greyed with the card page's reason
  while your Send back words are stored. Pressing it does what Accept on the card page does.
- **One link to the running app** on each Try it entry. It opens in a new tab, and it goes to the process the setup
  marked as the one you open, or, for a setup made before this change, the last process that has an address.
- **A state line instead of the link** while the app isn't running: "App starting…", "App stopped" or "App didn't
  start". The link and the line follow the app as it changes, without a page reload.
- **A stuck Try it card's error line actions on For you:** a failed Send back pick offers Retry, Back to Build and
  Back to Spec on the list.

**How to verify:**

- With a card in Try it whose app is running (a backend and a frontend), open For you. The entry shows Accept and the
  frontend's address as a link. Clicking the link opens the app in a new tab.
- Press **Accept** on the entry. The app's port stops answering, and the entry becomes the card's Ship entry ("Ready to
  land on main.", with Land on main) at the end of the list. The card page shows the card in Ship.
- With For you open in one tab and the Try it card's page in another, press Stop on the card page. Without a
  reload, the entry's link is replaced by "App stopped". Press Start: the entry reads "App starting…", then shows
  the link again.
- With a Try it card whose Send back pick failed, the entry offers Retry, Back to Build and Back to Spec, and Accept
  greyed with "Accept: Send your feedback, or edit it away first." Back to Build sends your stored words to the
  developer, as it does on the card page.

## Key decisions

- **Accept joins For you's entry actions** (extends; revisits `2026-11-28-lane-actions`). `forYouActions` in
  `backend/src/board/forYou.ts` drops its `input.lane === "tryit"` exclusion and adds `accept` to `ENTRY_ACTIONS`.
  Send back stays out, since its feedback box is on the card page. The shared definition in
  `packages/shared/src/laneActions.ts` is unchanged, so the button is enabled, greyed and labelled exactly as on the
  card page.
- **Try it's error line actions come with it** (reuses). With the exclusion gone, Retry, Back to Build and Back to
  Spec on a failed pick's error line pass through the same `ENTRY_ACTIONS` filter as every other lane's. No new rule.
- **The setup marks the process you open** (extends the setup report, `2026-11-27-worktree-setup-and-try-it`). Each
  `start` entry in `SETUP_SCHEMA` gets a required `open: boolean`, and `roles/setup.md` tells the session to set it on
  exactly one entry with an address: the page a person opens to try the app (a frontend, not its API).
  `StartCommand.open` is optional in `packages/shared`, because setups stored before this change don't have it.
- **The fallback is the last process with an address** (new). It covers a setup stored before this change, and a
  report that marks no entry with an address. Setups tend to list a backend before its frontend, so the last
  entry is usually the one you open. When more than one entry is marked, the first one with an address wins.
- **The server works out the link or the line** (extends `whatItWants`). `ForYouItem` gets `app`, computed in
  `board/forYou.ts` from `Card.appStopped`, the setup's status and the app runner's `status()`. It's plain code, like
  the entry's text line, and the page renders it without reading any app state of its own.
- **For you follows the app by reloading on real changes** (extends `ForYouProvider`). The provider reloads on
  `setup.updated`, and on `app.updated` only when a process's state or `appStopped` changed since that card's last
  event. Every reload of the list today comes from an event, but `app.updated` also fires up to once a second while
  the app prints output. A reload on each of those would refetch the whole list for nothing.
- **Accept's server side is untouched** (reuses). `Hive.accept` keeps its guards (a running turn, stored Send back
  words, a keeper question) and its move: it clears the app, stops what listens on the card's ports, and moves the card
  to Ship.

## Goals

- Try a card and accept it from For you, without opening its page.
- Unblock a Try it card stuck on a failed pick from the list, like any other stuck card.

## Non-goals

- Send back on For you: feedback is still written on the card page.
- A confirm step before Accept. Back to Try it in Ship undoes it.
- The rest of Try it's panel on the list: the test guide, what the checks covered, process output, and Start, Stop and
  Restart.
- More than one app link per entry, and showing the mark in Try it's panel.
- Running the setup again on existing cards to get the mark: they use the fallback.
- New actions, or any change to what Accept does or when the server allows it.
- Ship's Retry, Park and Delete.

## Design

### Accept and the error line actions

The change in `forYouActions` is two lines: the Try it exclusion goes, and `accept` joins `ENTRY_ACTIONS`. Questions
and permissions still get no actions. `Hive.forYou()` already passes `sendBack` and `hasFeedback: false`, so the
shared rules give Accept its reasons as they stand:

- **Your Send back words are stored** (the keeper is reading them, or its pick failed): "Send your feedback, or edit it
  away first." This is the case For you shows: a failed pick leaves the card ● needs you, with the error line.
- **A turn runs:** "The spec keeper is working. Wait for it to finish." The list never shows this one, because a card
  whose keeper is reading is ▶ working and isn't on For you.

`ForYouEntry` already presses actions through `LANE_ACTION_CALLS`, which has `accept`, `retry`, `back-to-build` and
`back-to-spec` with no body. After a press it calls `reload()`. Accept leaves the card ● needs you, now in Ship, and
`waitingSince` is reset by the lane change, so the entry comes back as a Ship entry at the end of the list.

### Which process is the one you open

The setup's report gains the mark:

```ts
// SETUP_SCHEMA, each start item; also listed in its `required`
open: { type: "boolean", description: "true for the one process a person opens in the browser to try the app, " +
  "e.g. the frontend; false for the rest" },
```

`parseSetupReport` accepts `open` as a boolean or missing, and stores it on the `StartCommand` when present. The
setup role's Running section gets one bullet: mark exactly one entry that has a URL as `open`, the page a person would
open to try the app.

The open entry is chosen by one function in `board/forYou.ts`, `openStart(start)`: the first entry with `open` and a
URL, or else the last entry with a URL, or else none. A setup whose processes have no address at all (a CLI, a worker)
has nothing to link to.

### The link or the line

`ForYouItem.app` is `{ url: string } | { line: string } | null`. It's null outside Try it. In Try it the rows below
are read in order, and the first match wins. The setup's status is read before `openStart`: a running setup is stored
with no start entries (`startSetup` replaces the card's setup with `noSetup()`, for Prepare it again too), and so is
a missing or failed first setup. `openStart` would find no entry in exactly those cases.

| Card | `app` |
| --- | --- |
| You stopped the app (`appStopped`) | line "App stopped" |
| The setup is running (Prepare it, or Prepare it again) | line "App starting…" |
| No setup, or it failed | line "App didn't start" |
| The setup is done, and `openStart` finds no entry with an address (a CLI or a worker) | null: no link and no line |
| The open entry has no process in the runner yet (the ports are being swept as the card enters Try it) | line "App starting…" |
| Its process is `starting` | line "App starting…" |
| Its process is `running` | url: the process's `url`, already rewritten to `localhost` by `openableUrl` |
| Its process is `stopped`: it crashed, was refused (a port outside the card's block), couldn't start, or never listened | line "App didn't start" |

The process is found among `apps.status(cardId)` by `what` and port, which is how the runner itself tells processes
apart when it starts them again. The port is the entry's `port`, or the one in its `url` for setups stored before
entries had a port, as `appEntries` does.

Between a stop and what follows it, the entry can show a wrong line for a moment, and the next `app.updated` corrects
it. These are accepted, since each lasts a fraction of a second and ends on the right line:

- **Prepare it again and Restart:** the runner still holds the old, stopped processes until the ports are swept and
  the new ones start, so the entry can read "App didn't start".
- **Stop:** `Hive.appStop` stores `appStopped` only once the processes have exited, and each exit sends an
  `app.updated`, so the entry can read "App didn't start" before "App stopped".
- **Accept:** the runner is cleared before the lane changes, so while the press runs the entry can read "App didn't
  start" or "App starting…" before it becomes the Ship entry.

### The entry

A Try it entry renders `app` on its own line, under the text line and above the buttons:

- **A link:** the address as its text, as Try it's panel shows it, with `target="_blank"` and `rel="noreferrer"`.
- **A line:** the state in the entry's muted style, with no link.

The styles go in `ForYouEntry.module.css`, on tokens only. Every other kind of entry renders exactly as today.

### Keeping it live

`ForYouProvider` in `frontend/src/components/forYou.tsx` keeps, for each card, a key of its last `app.updated`:
`appStopped` and each process's state. It reloads when an `app.updated` arrives with a different key, and on every
`setup.updated`. Output-only events keep the key and don't reload. Events are keyed for every card, listed or not: a
card's first `running` can arrive before the `card.updated` reload that lists it in Try it, and skipping it would leave
the entry on "App starting…". The page holds no process states to seed the keys from, so the first `app.updated` for
each card after the page loads reloads the list once.

The notifier also reads `Hive.forYou()`, but keys its waits on the card and `since`, so the new field sends no new
notification.

### Docs

- **CONCEPT.md, Lane Actions:** "For you leaves out Try it's, since you test on the card page" becomes "For you leaves
  out Send back, which you write on the card page".
- **CONCEPT.md, The Page, For you:** "except a card in Try it, which you test on the card page" becomes "except Send
  back. A Try it entry also links to the card's running app, or says it's starting, stopped or didn't start."
- **CONCEPT.md, Worktrees, Setup starts at once:** the setup also marks which of the app's processes is the one you
  open.
- **ARCHITECTURE.md:** the Git table's "Card enters Refine" row and `Card.setup` in the Data Model name the mark. The
  For you API line reads "each with its lane actions and, in Try it, its app".
- **The `ForYouItem.actions` doc comment** in `packages/shared` drops "or for a card in Try it".
- **A changelog entry,** e.g. `docs/changelog/2026-11-29-try-it-on-for-you.md`, that cites `2026-11-28-lane-actions`
  as the decision it revisits.

## Open questions

- **Q:** The entry's link to the card page reads "Try it" for a Try it entry. With the app's link beside it, should it
  read "Open the card", as stuck and Ship entries do? **Default:** yes, "Open the card". "Try it" now reads as
  though it opens the app.
- **Q:** A process that ran for a while and then crashed reads "App didn't start", since the runner doesn't remember
  that it ran. Should it read "App stopped"? **Default:** keep "App didn't start". It flags that something went wrong,
  and the card page shows the reason and the output.

## Alternatives considered

- **The page works out the link from live app events.** `ForYouItem` would carry the setup and the processes, and the
  provider would patch them from `setup.updated` and `app.updated`, as the card page does. Rejected: a reload that
  lands after a newer event would overwrite it, and For you's rule so far is that the server words every entry.
- **Reload on every `app.updated`.** Simplest, but it refetches the whole list up to once a second while any Try it
  app prints output.
- **Mark the open process on `AppProcess`.** Rejected: only the backend reads the mark, and matching by `what` and port
  needs no shared type change.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent: the hive's Opus 5.5 developer does it itself.** It's about nine small edits on one thread
  (`SETUP_SCHEMA` and its parser, the setup role, `board/forYou.ts`, `Hive.forYou`, the shared `ForYouItem`, the
  provider, the entry and the docs), tied together by the shape of `ForYouItem.app`. A subagent would need most of
  this spec to build any one part, so handing parts off would cost more than it saves.

## Amendments

- 2026-11-29: Keeping it live now says `app.updated` is keyed for every card, listed or not, and that the first one per card after the page loads reloads the list. The old sentence read as though unlisted cards' events could be skipped, which would leave a card that just entered Try it on "App starting…".
- 2026-11-29: The link or the line now accepts the brief wrong lines during Stop, Restart and Accept, beside the one already accepted after Prepare it again. They have the same cause, the runner's state between a stop and what follows, and each corrects itself within a fraction of a second.
