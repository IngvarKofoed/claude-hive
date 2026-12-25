# Notification when a card lands on main

Landing a card can take a while after you press Land on main: it may wait in the project's queue, the setup may run
again, and the tests may run for up to 20 minutes. Today nothing tells you when it's done, because the notifier only
sends things that wait for you, and a landed card waits for nothing. This adds a seventh kind of notification, **Landed
on main**, sent once each time a card reaches Done, over the same routes and behind the same gates as every other one.
The notifier stays wait-based: a card that landed in the last 12 hours is a "wait" of its own kind, keyed by its landing,
so the notifier's existing seen-set, settle delay, retries, Mac app hold and restart seeding all apply unchanged.

## Outcome

**What you get:**

- Every time a card reaches Done, each device gets one notification: the project, the card, and "Landed on main as
  abc1234." in the shared texts.
- A **Landed on main** row in Settings' What to notify about, with a switch per device, on to start.
- A tap on the iPhone opens Home; a click on the Mac (Chrome or the Mac app) opens the Done card.
- Home, Home's count and the iPhone badge don't change: a landed card is never an entry and never counted.

**How to verify:**

- Press Land on main on a card and walk away from the hive (or lock the Mac): when the card reaches Done, the iPhone
  and the Mac each show one notification naming the project and card, saying it landed on main.
- Turn the Landed on main switch off for one device and land another card: that device gets nothing, the others do.
- Land a card while the hive is in front of you with Stay quiet on: no notification on any device.
- Restart the hive after a landing: no second notification for that card.

## Key decisions

- **A landing is a wait in the notifier's sense** (extends). `Notifier.current()` gains one source next to For you's
  items, the limit notice and the chats: cards that landed in the last 12 h, keyed `landed:<cardId>@<landed event's at>`.
  Everything downstream (seen set, 3 s settle, `deliver`, retries that check the wait is still current, the Mac app's
  12 h hold, startup seeding) works on keys and needs no change. Rejected a direct "send now" call from
  `finishLanding`: it would need its own dedupe, restart rule and Mac app hold, duplicating the notifier.
- **The window is 12 h, `APP_HOLD_MS`** (reuses). A landed wait stays current exactly as long as the Mac app may hold a
  note, so a Mac that slept through the landing still gets it on wake, and Web Push retries (at most 2 min 35 s) always
  find the wait current. After 12 h it leaves `current()` and is forgotten, as any ended wait is.
- **The source is a database query on `landed` events** (new). `HiveDb.landedSince(cutoff)` reads the `events` rows of
  type `landed` at or after the cutoff, joined to cards in Done and not in the bin, so the check doesn't walk every Done
  card. A new index, `events_type (type, at)`, keeps it from scanning the whole events table on every check.
  `finishLanding` already writes that event in the same transaction that moves the card to Done.
- **Seventh `NotifyKind`, `"landed"`** (extends). Added last to `NOTIFY_KINDS` in `shared/src/notifications.ts`, label
  "Landed on main", so it gets its Settings row, its per-device switch defaulting to on, and the existing gate order
  (Send notifications, kind, project's `notify_off`, Stay quiet, subscription). It isn't in `NOTIFY_KIND_OF`, which maps
  For you kinds only.
- **Not in the badge** (reuses). `badgeFor` counts `forYou()` only; the landed note carries the current count like the
  usage-limit notice does, but adds nothing to it.
- **Unknown kinds are kept, not refused** (diverges). `checkShared` today answers 400 for a kind it doesn't know, so a
  newer page saving the shared set to an older backend fails for every notification setting there. From this change,
  `checkShared` stores an unknown kind as given when its value is a boolean, and the page passes kinds it doesn't know
  through untouched when you flip a switch. The set then survives a round trip between versions: an older page no longer
  turns a newer kind's switch back on, and the next new kind doesn't hit this. Backends older than this change still
  answer 400 for "landed", and so refuse every notification save, until they're updated.

## Goals

- Tell you when a card you sent to land is on main, wherever you are.
- Let you switch it off per device like every other kind.

## Non-goals

- Notifications for other lane moves (into Check, Try it and so on).
- A "didn't land" notification: a failed landing keeps sending today's Stuck notification.
- Notifying only slow or queued landings.
- A Home entry or badge count for landed cards.
- Changing how ideas that wait for the landed card notify: they already join Home as Ready for you, a separate
  notification.

## Design

### The landed waits

`Hive` gets `landedNotices(): LandedNotice[]`, beside `limitNotice()`: for each row from
`db.landedSince(now − APP_HOLD_MS)`, the card id, project id and name, title, landing time and short commit (from
`card.landed.commit`). The query is served by a new index, `CREATE INDEX IF NOT EXISTS events_type ON events(type, at)`,
added to the schema beside `events_card`; without it every check would scan every card's every event. The notifier's deps widen to `hive: Pick<Hive, "forYou" | "landedNotices">`. In `current()`:

```ts
for (const l of this.deps.hive.landedNotices()) waits.push({
  key: `landed:${l.cardId}@${l.at}`,
  kind: "landed",
  projectId: l.projectId,
  values: { project: l.project, card: l.card, what: `Landed on main as ${l.commit}.`, lane: "Done", kind: kindLabel("landed") },
  path: `/cards/${encodeURIComponent(l.cardId)}`,
  group: `hive-${l.cardId}`,
});
```

The group is the card's own tag, so the landed note replaces a still-showing "Land on main" (Ready for you) note for the
same card rather than stacking beside it. The path opens the Done card on a device that opens cards; the installed
iPhone app gets `/` through the existing `pathFor`.

A `card.updated` follows every landing, and the notifier already schedules a check on it, so no new event is needed.

### Edge cases

- **Restart.** The notifier is built before recovery and seeds every current wait as seen, so landings from the last 12 h
  don't notify again. A landing that `recoverLanding` finishes after the restart writes a new `landed` event and does
  notify, as a cut-off turn does.
- **Deleted within 12 h.** A binned card drops out of `landedSince`, its wait ends, and pending retries and the Mac app's
  held note are dropped by the existing "still current" checks. Restore brings it back into the window, but its key is
  already forgotten, so it would notify again; acceptable for an undo inside the hour, and noted here so it isn't a
  surprise.
- **Stay quiet.** Unchanged: a device in front when the landed wait settles silences it for every device, for good.
  Unlike other kinds, a landing isn't on Home, so with the hive in front only the tile moving to Done shows it. That's
  deliberate: the hive in front means you can see the Board, and the notification is for when you've walked away.

### Settings and the texts

`NotifyTable` lists `NOTIFY_KINDS`, so the row appears with no frontend change beyond its description ("A card you
landed is on main"). `NOTIFY_EXAMPLES` gets a fourth example, "A card lands on main", so What a notification says shows
it. CONCEPT's "the six kinds" becomes seven.

### Docs

CONCEPT's Hands Off notifications paragraph adds "each time a card lands on main" to what each backend sends.
ARCHITECTURE's Notifier row and `docs/architecture/notifier.md` name the landed waits, their key and 12 h window. A
changelog entry, `landed-on-main-notification`.

## Open questions

- **Q:** Should the message name the commit, or just say "Landed on main."? **Default:** name the short commit; it's how
  Ship's own note says it, and it's the one fact you'd look for.

## Alternatives considered

- **Send from `finishLanding` directly.** Simpler to read, but needs its own dedupe, restart rule and Mac app hold;
  the wait model gives all three free.
- **Exempt Landed on main from Stay quiet,** or keep it quiet and add a line on Home. Rejected: with the hive in front
  the Board shows the landing, and a Home line goes past the brief's "no Home entry".
- **Drop unknown kinds, and have the page leave them out for older hives.** Rejected for keeping them: dropping lets an
  older page turn a newer kind's switch back on.
- **Scan Done cards' events in `current()`.** No new query, but runs per Done card on every check, and Done only grows.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One code path (shared kind and example, a db query, `Hive.landedNotices`, one block in
  `Notifier.current()`, keeping unknown kinds in `checkShared` and the page's switches, and docs), every decision settled here and nothing to interpret
  that would need Opus; a subagent would have to re-read the notifier to do any part of it.
