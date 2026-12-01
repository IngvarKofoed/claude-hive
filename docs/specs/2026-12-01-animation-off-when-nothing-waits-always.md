# Animation: Off, When nothing waits, Always

Home's comb (`docs/specs/2026-11-30-empty-home-animation.md`, `docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md`)
runs only while nothing waits for you, and Settings' Animation switch is just on or off. This spec turns the switch
into a three-way choice, drawn like the Theme picker: **Off**, **When nothing waits for you** (the default, exactly
today's On) and **Always**. Under Always, one comb keeps running behind Home while entries come and go, and Home's
header is solid whenever entries are listed, see-through only while Home is empty, as today. The choice stays in
`localStorage` `hive.animation`, the comb itself doesn't change, and Reduce motion still makes it one still picture.

## Outcome

**What you get:**

- Settings' Animation panel has three buttons, like Theme's: Off, When nothing waits for you, Always, with a note under
  them saying what the pick does. The choice is kept in this browser and followed across tabs.
- When nothing waits for you is the default and behaves exactly as the switch's On does today. A browser that had the
  switch off opens on Off.
- Always keeps one comb running behind Home while entries are listed too: an entry that arrives or goes doesn't fade it
  out or start it over. Home's header is solid while entries are listed and see-through only while Home is empty.
- Clicks on bare background between entries still wake cells, and macOS Reduce motion makes the comb one still picture
  in every mode.

**How to verify:**

- In a browser that never set the choice, open Settings: When nothing waits for you is pressed. Home behaves as today:
  the comb with nothing waiting, and it fades out while the header fills in when a card starts waiting.
- Pick Always and open Home with cards waiting: the comb plays behind the entries and the In progress column, and the
  header is solid with its bottom line. Click bare background between two entries: cells grow in there. Click an
  entry's text: no cells.
- Under Always, answer the last waiting card: the same comb carries on (its cells don't reset) and the header turns
  see-through. Make a card wait again: the entry takes the top, the comb carries on, and the header fills in.
- With `hive.animation` set to `off` before loading the page, Settings opens on Off and Home shows no comb. With macOS
  Reduce motion on and Always picked, Home shows a still picture behind the entries, and Settings' note says so.
- Pick Always in one tab while another tab shows Home with entries: the other tab's comb starts.

## Key decisions

- **One key, three values** (extends). `hive.animation` holds `off`, `empty` or `always`. `on`, a missing key, an
  unknown value and a storage that throws read as `empty`, so a browser that had On gets When nothing waits for you
  and one that had Off keeps Off. `useAnimation()` returns an `AnimationChoice` instead of a boolean; its only callers
  are `pages/ForYou.tsx` and `pages/Settings.tsx`. The module-held fallback for a refused write and the `storage`
  events stay as they are.
- **Home's rule for wanting a comb** (extends). `want = choice === "always" || (choice === "empty" && empty)`, where
  `empty` is today's "loaded, no entries, no error". The mount-and-leave logic in `ForYou.tsx` is untouched: a new comb
  mounts only when `want` turns true, so under Always the one comb runs as entries come and go.
- **The header follows the list, not the comb** (extends). `Header`'s `clear` becomes `hasComb && !leaving && empty`.
  Under Always it fills in when an entry arrives and clears when Home empties, over the same `--comb-leave` transition
  the `[data-clear]` header already has.
- **An entry owns its clicks** (extends). `bareBackground()`'s `OWN_CLICKS` in `components/Comb.tsx` gains `article`,
  the root of every Home entry, so a click on an entry's text or padding never wakes cells hidden behind it. Mini tiles
  are links already, and the error line has a role.
- **Settings' picker reuses the Theme's** (reuses). Three `Button`s with `aria-pressed` in a `role="group"` labelled
  Animation, the Theme's group class renamed `.choice` and shared by both. The `Switch` and its description go; the
  note under the group carries what the description said.
- **The comb itself doesn't change** (reuses). `Comb.tsx` (but its click filter), `combLife.ts`, the drawing, the
  timers and the tokens stay as they are. Reduce motion's still picture under Always comes from the `still` prop Home
  already passes.

## Goals

- Let you keep the comb behind Home while cards wait for you, without changing it for anyone who doesn't ask.
- Keep Home with entries reading as it does today: entries on top, header solid.

## Non-goals

- The comb on any page but Home.
- The activity line: the Animation choice doesn't control it.
- New controls for the comb, such as speed or intensity, or a different look behind entries.
- Saving the choice in the hive rather than the browser.
- Keeping the comb's cells when you leave Home and come back: a visit to Home starts a new comb, as today.

## Design

### The choice (`components/animation.ts`)

`export type AnimationChoice = "off" | "empty" | "always"`. `readAnimation()` returns the stored value when it's `off`
or `always`, and `empty` for anything else, including `on`, a missing key and a storage that throws. `storeAnimation`
writes the choice's own name. The module's `refused` holds an `AnimationChoice | null`, so a choice storage refuses
still reaches Home for the rest of the visit, as today. `useAnimation()` returns `[choice, setChoice]`.

Writing `empty` rather than keeping `on` means the stored value is named for what it does. An older build of the hive
reading `empty` or `always` reads anything but `off` as on, so going back loses nothing.

### Home (`pages/ForYou.tsx`)

Only two expressions change:

```ts
const want = choice === "always" || (choice === "empty" && empty);
// …
<Header clear={hasComb && !leaving && empty} />
```

What follows from the existing logic, unchanged:

- **Under Always**, `want` stays true whatever the list does, so the comb never gets `leaving` and never remounts while
  you're on Home. It also shows while the list first loads and behind a failed load's error line; the header stays
  solid in both, since `empty` is false.
- **Switching the choice** in another tab: When nothing waits for you → Always with entries listed mounts a new comb
  under a solid header; Always → When nothing waits for you or Off with entries listed fades the comb out over
  `--comb-leave` (at once under Reduce motion), the header already solid; Always ↔ When nothing waits for you on an
  empty Home keeps the same comb.
- **Under When nothing waits for you**, `want` is exactly today's `empty && animationOn`, so nothing changes.

The comb's cost is unchanged per second of running (about 1% of the main thread once started, near 0 in a hidden tab,
per `docs/changelog/2026-12-01-home-comb-backdrop.md`); under Always it runs whenever Home is open and in front.

### Clicks behind entries (`components/Comb.tsx`)

Entries have a solid `--color-surface` background, so today's filter would let a click on an entry's plain text wake
cells nobody can see, which then spread out from under it. Adding `article` to `OWN_CLICKS` makes the whole entry its
own click target. The In progress column's blank space and the gaps between entries stay bare background, as the
column is today on an empty Home.

### Settings (`pages/Settings.tsx`)

The Animation panel, still right under Theme and shown while the notification settings load:

- A `role="group"` with `aria-label="Animation"` holding three `Button`s, in this order: **Off**, **When nothing waits
  for you**, **Always**, each `aria-pressed` when it's the choice. A press calls `setChoice`. They wrap on a narrow
  window, as Theme's do. `.themeChoice` in `Settings.module.css` is renamed `.choice` and used by both groups.
- The note under the group:
  - Off: "No animation on Home. Kept in this browser, like the theme."
  - When nothing waits for you: "A Game of Life on a honeycomb plays behind Home while nothing waits for you, and fades
    out when something does."
  - Always: "A Game of Life on a honeycomb plays behind Home all the time, behind what waits for you too."
  - The two last are followed by " Click bare background to add cells. Kept in this browser, like the theme.", or by
    " macOS Reduce motion is on, so Home shows it as a still picture." while Reduce motion is on.

### Docs

The source-of-truth docs say the comb runs only while nothing waits and that Animation is a switch. They change with
the code: CONCEPT.md's Home paragraph (the comb, and the header over it) and its Settings line; ARCHITECTURE.md's comb
section (the stored values, when Home places a comb, `Header`'s `clear`, `article` among the own clicks) and the
activity line's "Settings' Animation switch"; DESIGN-PRINCIPLES.md's backdrop line, which adds entries to what keeps
its own clicks. A changelog entry, `docs/changelog/2026-12-01-home-comb-always.md`, cites `home-comb-backdrop`.

## Open questions

- **Q:** Under Always, should the comb wait until the list has loaded, and go behind a failed load's error line?
  **Default:** no: Always means the comb is there whenever Home is open, loading or failed included, with the header
  solid until Home is known to be empty.
- **Q:** Should a click in an entry's blank padding count as bare background, since it's not text? **Default:** no:
  the entry is one solid panel, and cells woken behind it can't be seen.

## Alternatives considered

- **A second switch under the existing one** ("Also while cards wait"). Rejected: the brief asks for one three-way
  choice drawn like Theme, and two switches allow a meaningless "off, but also while cards wait".
- **Keeping `on` as the stored value for When nothing waits for you.** Saves one read rule, but leaves a value named
  for a switch that no longer exists; reading `on` as `empty` keeps every browser's choice anyway.
- **A see-through header under Always with entries listed.** Settled in Refine: solid, as Home with entries is today.
- **Restarting or fading the comb when entries arrive under Always.** Rejected by the brief: one comb keeps running.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** Five small frontend files on one thread (the choice's hook, Home, Settings and its
  stylesheet, one selector in the comb) plus their tests and the docs; each edit builds on the hook's new type, and no
  chunk is big enough that briefing a subagent would cost less than doing it.
