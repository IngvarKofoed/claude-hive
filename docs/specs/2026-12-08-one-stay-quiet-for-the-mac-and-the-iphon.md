# One Stay quiet for the Mac and the iPhone

Each device has its own Stay quiet switch today, and each counts only itself. So with the hive's page in front on the
Mac, the iPhone still buzzes, and the other way round. This replaces the two switches with one, in a Stay quiet panel
of its own: while it's on, the hive in front on either device holds back the notifications of both. So that a Mac left
on with the page focused can't silence the phone after you've walked away, the Mac counts as in front only while you've
used it within an idle limit (3 minutes to start with, set in the panel), read from macOS's own idle time, and never
while its screen is locked. The iPhone counts as it does today. This reverses the decision in
`docs/changelog/2026-12-03-iphone-app-notifications.md` that a device never silences the other.

## Outcome

**What you get:**

- One **Stay quiet** panel in Settings, right after Your iPhone, on the Mac and on the phone, with one switch and a
  minutes field starting at 3. The Mac's How panel and Your iPhone no longer have a Stay quiet switch.
- While it's on, the hive in front on either device holds back both devices' notifications: the Mac's page while
  you're using the Mac, or the hive's app on the iPhone.
- The Mac stops counting once you haven't touched it for longer than the minutes in the field, or when it's locked.
  Then both devices notify again.
- The hive's log says, for each notification held back, on which device the hive was in front.

**How to verify:**

- Open Settings on the Mac and on the phone: Stay quiet comes right after Your iPhone, its field reads 3, and there's
  no other Stay quiet switch. Turn Send notifications off for both devices: the panel greys. Turn one back on and turn
  Stay quiet off: only the minutes field greys.
- With the hive's page in front on the Mac and you working at it, let a card come to need you (send a Refine reply and
  wait for it): neither the Mac nor the iPhone notifies, and the log says the page is in front on the Mac.
- With the Mac's page in the background and the hive's app open on the iPhone, do the same: neither notifies. With the
  hive in Safari on the iPhone instead, both do.
- Set the field to 1, leave the Mac's page in front and don't touch the Mac for 2 minutes while a reply runs: both
  devices notify. Set it back to 3, send a reply with the page in front and lock the Mac straight away: when the reply
  ends, within the 3 minutes, both devices notify.

## Key decisions

- **One setting of its own** (breaking). A new `stayQuiet` row in the `settings` table, `{ on, idleMinutes }`, served
  as `SettingsResponse.quiet` and patched with `PATCH /api/settings { quiet }`. `quietInFront` leaves both
  `NotificationSettings` and `PhoneNotificationSettings`, so a patch of it is refused with 400. It belongs to neither
  device, so it sits in neither device's object. Every reader is in this repo.
- **Either device in front holds back both** (diverges). Both gates, `toMac` and `phoneGate`, ask the same question at
  the same step of their order as today: "is the hive in front on the Mac or on the iPhone?". This reverses the
  2026-12-03 decision that a device counts only for itself, as the brief asks.
- **The Mac counts only while you've used it recently** (new). A Mac tab in front counts only while macOS's
  `HIDIdleTime` (time since the last keyboard, mouse or trackpad input) is under the limit.
- **The iPhone holds back the Mac on a fresher report** (extends). The iPhone counts as today, the installed app in
  front, but by a report under 35 s old (`CROSS_DEVICE_FRESH_MS`: the page's 30 s beat plus slack) for the Mac's
  notifications, and under 60 s (`APP_REPORT_FRESH_MS`) for its own. A phone put away whose "hidden" report got lost
  then silences the Mac for at most 35 s, and a wait held back is never sent later.
- **The lock flag is always read** (new). A locked Mac never counts, read from `ioreg` alongside the idle time, rather
  than first locking a real Mac to see whether the browser hides the page (the brief's plan). The build can't lock the
  Mac and watch a real browser, a headless one can't tell, and the answer may differ between Chrome and Safari. The
  read costs about 20 ms, made only when a Mac tab says it's in front.
- **Read with `/usr/sbin/ioreg` through `execFile`** (reuses). The way the sender runs `terminal-notifier` and the
  sounds run `afplay`: an argument array, no shell, a timeout. No native module and no Swift helper.
- **A failed read counts the Mac as away** (new). If `ioreg` fails, times out, or the hive isn't on macOS, the Mac's
  page doesn't hold anything back: a notification you get twice beats one you never get.
- **The panel sits after Your iPhone on both layouts** (extends). It greys only while both devices' Send notifications
  switches are off, since it acts on both.

## Goals

- One notification for one wait while you're at either device, not one on the screen you're looking at and one in your
  pocket.
- No silenced phone because of a Mac left on, focused, in an empty room.

## Non-goals

- Counting a phone's Safari tab as in front.
- Sending a held-back notification later, once you've stepped away: one held back is never sent, as today.
- A per-device choice between the old rule and the new one.
- Other ways to tell you're there: camera, Bluetooth, the phone's distance from the Mac.

## Design

### The setting

`notifications/settings.ts` gets `readStayQuiet(db)`, `applyQuietPatch(current, patch)` and `saveStayQuiet(db, …)`,
alongside the Mac's and the iPhone's. The shared type, in `packages/shared/src/notifications.ts`:

```ts
export interface StayQuietSettings {
  /** Hold back both devices' notifications while the hive is in front on either. */
  on: boolean;
  /** How long after the Mac's last keyboard, mouse or trackpad input its page still counts: whole minutes, 1–60. */
  idleMinutes: number;
}
```

A missing row, key or a value of the wrong type reads as its default, `on: true` and `idleMinutes: 3`, as every
notification setting does. A patch takes any subset; `on` must be a boolean and `idleMinutes` a whole number from 1 to
60, or the whole patch is refused with 400. `Notifier.patchSettings` accepts `quiet` beside `notifications` and
`phone`, checks all three before saving any, and sends `settings.updated` as now. `TOP_KEYS` loses `quietInFront`, so
the stored key in the old rows is no longer read and is gone from them at their next save.

### What counts as in front

`Presence` gets one question for the gates, async because the Mac's read is:

```ts
/** Where the hive counts as in front now, for Stay quiet, as the given channel's gate sees it. */
whereInFront(channel: "mac" | "iphone", idleLimitMs: number, now?: number): Promise<{ mac: boolean; iphone: boolean }>;
```

- **The iPhone** is `appInFront(now, maxAgeMs)`: a device tab with `app: true`, in front, reported under `maxAgeMs`
  ago. The iPhone's own gate asks with `APP_REPORT_FRESH_MS` (60 s, as today); the Mac's with `CROSS_DEVICE_FRESH_MS`
  (35 s), so a lost "hidden" report holds back the Mac for less time than the iPhone.
- **The Mac** is `anyInFront()` (a Mac tab visible and focused, as today), and then a read of the Mac's activity:
  idle under `idleLimitMs` and not locked. No Mac tab in front means no read.

The read is a new `MacActivity` in `notifications/activity.ts`, injected into `Presence` so tests use a fake, as
`SystemSounds` is:

```ts
interface MacActivity {
  /** Time since the last input, and whether the screen is locked; null when it can't be told. */
  read(): Promise<{ idleMs: number; locked: boolean } | null>;
}
```

Its real form runs two `ioreg` calls in parallel, each with a 2 s timeout:

- `ioreg -c IOHIDSystem -d 1 -r -k HIDIdleTime`: the first `HIDIdleTime`, in nanoseconds.
- `ioreg -n Root -d 1`: locked when the root's `IOConsoleLocked` is `Yes`, or the console user's entry in
  `IOConsoleUsers` (`kCGSSessionOnConsoleKey`) has `CGSSessionScreenIsLocked` `Yes`. macOS leaves the key out while
  unlocked, so a missing key reads as unlocked.

Off macOS, a failed or timed-out call, or output it can't parse, gives null, logged as "Stay quiet: couldn't read the
Mac's idle time: …". The result is kept for 1 s, so both channels of one wait, and waits ready together, share one read
and so decide alike.

### The gates

`Notifier` reads `readStayQuiet(db)` in each gate, at the step where it reads `quietInFront` today: after the project's
switch, before the helper or the subscription. While `on`, it asks `whereInFront(<its channel>, idleMinutes × 60 000)`, and either
device in front silences the wait for that channel, for good, as today. `phoneGate` becomes async, and so its callers in
`toPhone`, retries included: the Mac's page coming to the front now stops a retry too.

Each line names where the hive was in front, with one reason clause per case that both channels use after their own
prefix (`Notification for "<card>" not sent: `, `iPhone notification for "<card>" not sent: `, or, for a retry,
`iPhone notification for "<card>" not tried again: `):

- The Mac alone: `the hive's page is in front on the Mac.`
- The iPhone alone: `the hive's app is in front on the iPhone.`
- Both at once: `the hive is in front on the Mac and on the iPhone.`

### Settings

A new `components/settings/StayQuietPanel.tsx`, built like `YourIphonePanel` on `useNotifySettings()`, titled
**Stay quiet**:

- A switch, "Stay quiet while the hive is in front of you", described as "On either device, it holds back both
  devices' notifications."
- What counts, as two lines, the same on both layouts: "On the Mac: the hive's page, visible and focused, while you've
  used the Mac in the last N minutes and it isn't locked." and "On your iPhone: the hive's app in front. Safari doesn't
  count." N is the stored value.
- A minutes field: "The Mac counts as away after [3] minutes without keyboard, mouse or trackpad." A `TextField` with
  `inputMode="numeric"`, in a form, saved when it loses focus or on Enter (the form's submit, the browser's own Enter).
  A value that isn't a whole number from 1 to 60 shows "Type whole minutes, from 1 to 60." under it and isn't saved;
  the field keeps what you typed until you fix it or leave it, when it goes back to the stored value.
- The whole panel is greyed while both `notifications.enabled` and `phone.notifications.enabled` are off; the field is
  greyed too while the switch is off.

`pages/Settings.tsx` puts the panel right after Your iPhone in both layouts: on the Mac at the end of the notification
panels, before Other devices; on the phone after Theme, Animation and Your iPhone. It needs the settings loaded, so on
the phone it shows once they are, as Your iPhone does. The How panel keeps only the sound, under its title; Your
iPhone loses its Stay quiet switch. `api/client.ts` gains `patchQuietSettings(patch)`, sending `{ quiet: patch }`.

### Docs

- **CONCEPT.md:** the notification paragraph under Hands Off, and Settings under The Page: the Mac's and the iPhone's
  Stay quiet become one, in its own panel after Your iPhone, with the idle limit and the lock.
- **ARCHITECTURE.md:** the Notifier row's two gates; `docs/architecture/api.md`'s presence bullet ("Each page counts
  for its own device" becomes the shared rule) and `PATCH /api/settings`; `docs/architecture/data-model.md`'s
  `stayQuiet` setting, and `quietInFront` gone from the other two.
- **A changelog entry,** `docs/changelog/2026-12-08-one-stay-quiet.md`, citing
  `2026-12-03-iphone-app-notifications` as the decision it reverses.

## Open questions

- **Q:** Should the new switch start from the two old ones, off when both were off? **Default:** no. It starts on, at
  3 minutes, like every notification setting with no row; the old values are dropped.
- **Q:** Should Settings show, live, whether each device counts as in front right now? **Default:** no. The log says
  where the hive was in front for each wait held back, which is what Try it needs.
- **Q:** Is 1–60 the right range for the minutes? **Default:** yes. 1 makes the walk-away case quick to try; past an
  hour the limit no longer guards anything.

## Alternatives considered

- **Lock a real Mac first, and read the lock flag only if the browser doesn't hide the page** (the brief's plan).
  Replaced by always reading it: the hands-off build can't lock the Mac and watch your browser, the answer may differ by
  browser and version, and the read is one more ~20 ms call.
- **The page measuring its own idle time** from its input events, reported with its presence. It works on any OS, but
  can't see a lock, misses input outside the page itself, and the brief picked macOS's idle time.
- **A native module or a small Swift helper** (`CGEventSourceSecondsSinceLastEventType`, `CGSessionCopyCurrentDictionary`).
  The same answers with a build step or a dependency; `ioreg` is on every Mac.
- **The iPhone's 60 s window for both devices, or sending a held-back wait once the other device stops counting.**
  Rejected for a 35 s window on the Mac's side: the first leaves a phone just put away silencing the Mac for a minute,
  the second undoes "never sent later", which the brief keeps out of scope.
- **Polling the idle time on a timer.** It would read every minute of the day; reading at the gate, only while a Mac
  tab is in front, reads only when it can change an answer.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead settles `StayQuietSettings` and `SettingsResponse.quiet` in
  `packages/shared/src/notifications.ts` first, then builds the backend (`notifications/activity.ts`, `presence.ts`,
  `settings.ts`, `index.ts`, and their tests) and the docs. Once the shared types are in, one subagent builds the panel
  in parallel: `components/settings/StayQuietPanel.tsx`, `pages/Settings.tsx`, `YourIphonePanel.tsx`,
  `api/client.ts` and the frontend tests and fixtures that name `quietInFront`.
- **Opus 5.5 lead, Sonnet 5.5 for the panel.** The gate and the `ioreg` read carry the `(new)` and `(diverges)`
  decisions; the panel transcribes a settled shape and wording.
