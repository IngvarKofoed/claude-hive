# Remove the offline icon from the header

The grey offline icon in the header, `OfflineIcon`, goes, with nothing in its place. On the Mac a hive that's down
still shows in three other places: its greyed rows on the Board, "<name> offline" on Home's In progress heading, and
"Can't be reached" in Settings → Hives. On the phone it shows only on the Board and in Settings → Hives, both behind ☰:
Home's In progress column is hidden on a narrow window, and Home's list draws nothing for a hive it can't reach, so its
cards are missing and Home's count is short with no word why. That's accepted. The icon took a 44px square in a header
that's already crowded on the phone. The hidden screen-reader announcement inside it goes too. This drops the rule from
`one-offline-icon` and `offline-chip-in-the-header` that a hive that's down must stay visible in the header.

## Outcome

**What you get:**

- With a listed hive that can't be reached, the header shows nothing for it, on the Mac and on the phone. The usage
  meter, the machine load, Home, + and ☰ sit exactly where they do when every hive is up.
- On the phone, Home gives no sign of a hive that's down: its cards are missing from Home and the count is short. The
  Board and Settings → Hives, from ☰, still show it.
- Every other sign of a hive that's down stays as it is: greyed Board rows, Home's "<name> offline" heading (on a wider
  window), the
  "Can't reach …" lines on cards, chats, Ideas, Bin and the Board, and Settings → Hives' "Can't be reached" row with
  **Open it** and **Why?**.

**How to verify:**

- List a second hive that doesn't answer (Settings → Hives → Add a Tailscale name with nothing behind it). On a wide
  window, the header holds no offline icon and no "Can't reach …" link, and the usage meter sits at the bar's right
  just before the machine load, + and ☰, as with every hive up.
- Same at 390px wide: the header is one row with the mark, the stacked meter, the machine load, Home, + and ☰, and no
  icon between the readout and Home.
- With that hive still down, Home's In progress column shows its name greyed with "offline", and Settings → Hives shows
  its row with "Can't be reached", Open it and Why?.

**Nothing to try:**
The change is something taken away: with every hive up the header looks as it does today, and seeing the difference
takes a second hive that's down, which a card's test app doesn't have.

## Key decisions

- **Delete the component, don't hide it** (new). `OfflineIcon.tsx`, `OfflineIcon.module.css` and `OfflineIcon.test.tsx`
  are deleted, and `Header.tsx` drops its import and both uses (the phone branch after `<MachineLoad />`, the Mac branch
  before `<UsageMeter />`). No flag, no CSS `display: none`: the brief says nothing goes in its place.
- **No layout CSS to add** (reuses). On the Mac the icon carried `margin-left: auto` and zeroed the meter's through
  `.wrap:has(.link) + *`; without it, `UsageMeter.module.css`'s own `margin-left: auto` puts the meter where it is with
  every hive up. On the phone the nav already carries the auto margin (`Header.module.css`). Removing the icon is the
  whole layout change.
- **No status region for a hive going down** (diverges). The icon's `role="status"` region with hidden words was the
  only announcement of a hive going down; it goes with nothing in its place, as the person chose. Pages that act on a
  down hive keep their own visible "Can't reach …" words.
- **Shared helpers stay** (reuses). `useEveryReach`, `useEveryUpdating`, `cantReachWords`, `listWords` and
  `BACKEND_SETTINGS` all have other users (`BackendLine`, `AddProject`, `BackendPanel`, `addressLookup`,
  `hiveUpdates`), so only their comments that name `OfflineIcon` change. `backendReach` itself is untouched.
- **Docs follow the code** (extends). CONCEPT.md's Backend bullet, `docs/architecture/frontend.md`'s `OfflineIcon`
  entry and `docs/architecture/backends.md`'s Reach and display-order bullets stop naming the icon. A changelog entry
  cites `one-offline-icon` and `offline-chip-in-the-header` and says the header-visibility rule is dropped.

## Goals

- A header with no sign of a hive that's down, at every width.
- No dead code, styles, tests or doc text left about the icon.

## Non-goals

- Any other hint in the header in the icon's place.
- `BackendLine`'s version row and Updating row under the header.
- How hives are reached and checked (`components/backendReach.ts`).
- Settings → Hives' layout.

## Design

### Code

- **Delete** `packages/frontend/src/components/OfflineIcon.tsx`, `OfflineIcon.module.css`, `OfflineIcon.test.tsx`.
- **`components/Header.tsx`:** drop the import and the two `<OfflineIcon />` elements. Its doc comment changes in two
  places: the machine load sits "before Home on the phone" (not "before the offline icon"), and the paragraph on
  `BackendLine` ends at its rows: "A backend that can't be reached shows nothing in the header; the Board, Home's In
  progress and Settings → Hives show it" (citing this spec), keeping "Beyond those the header names no machine".
- **`components/Header.test.tsx`:** the three offline-icon tests ("shows two unreachable backends as one offline icon…",
  "shows no offline icon while every backend is up", "puts the offline icon after the stacked meter on the phone…")
  become one test per width that an unreachable backend leaves no `Can't reach` link and no `role="status"` region in
  the header, with `header.children` still 1 (no row under it). The machine-load test "sits between the stacked meter
  and the offline icon, before Home" is renamed to "sits between the stacked meter and Home"; its assertions already
  hold.
- **Comments only:** `components/backendReach.ts` (`useEveryReach`'s doc: BackendLine's rows, no longer "and
  OfflineIcon in its bar"), `components/BackendLine.tsx` (an unreachable backend draws nothing here, and nothing in the
  bar either), `components/BackendLine.test.tsx` (the test name "OfflineIcon shows it in the bar" becomes "the header
  shows nothing for it"), `components/UsageMeter.module.css` (the stacked-meter comment drops "beside the offline
  icon"; the rule itself, `min-width: 5.25rem` and `margin-left: 0`, stays, since the phone's nav still carries the
  auto margin). `styles/hivesRowLayout.test.ts` only cites the old spec's filename, which stays.

### Docs

- **CONCEPT.md, Backend, "A machine that's down never blocks the others":** drop the clause "and one grey offline icon
  in the header, whose label names every machine that's down and which opens Settings → Hives, says so"; the sentence
  becomes "Its rows grey and take no clicks, and on a wider window Home's In progress heading says it's offline; on a
  phone, Home shows nothing for it. In Settings → Hives each unreachable hive's row says "Can't be reached" with Open it
  and Why?, …".
- **`docs/architecture/frontend.md`:** remove the `OfflineIcon` sentence from the `backendReach.ts` entry, keeping the
  `HiveRow` clause.
- **`docs/architecture/backends.md`:** in Reach, remove the `OfflineIcon` sentence; in the display-order bullet,
  `useEveryReach` is "(so `BackendLine`)".
- **Changelog:** `docs/changelog/2026-12-24-no-offline-icon-in-the-header.md`. Lead: the header shows nothing for a
  hive that can't be reached. Detail: revisits `one-offline-icon` and `offline-chip-in-the-header`; the rule that a down
  machine stays visible in the header is dropped, so on the phone a down hive shows only on the Board and in Settings →
  Hives (Home's In progress column is hidden on a narrow window), and that's accepted; the `role="status"` announcement
  went with it and nothing replaces it.

## Open questions

- **Q:** Should the old specs that describe the icon (`2026-12-21-quieter-can-t-reach-line.md`,
  `2026-12-21-mobile-friendly-hives-one-offline-icon-a.md`) get a note that it's gone? **Default:** no; specs are
  records of their time, and the changelog entry is where the reversal is found.

## Alternatives considered

- **Keep the icon on the Mac only.** The Mac header has room, but the brief asks for it gone on every width, and the
  other three places already cover the Mac.
- **Keep a hidden status region with no icon.** Rejected in Refine: the person chose to drop the announcement too.
- **A quiet "Can't reach studio." line on Home's list on the phone.** Would explain Home's short count; rejected in
  review, the phone's Home showing nothing for a down hive is accepted.
- **Remove the icon on the phone only.** Rejected in review: it goes on every width.
- **Drop Nothing to try, or leave the down-hive checks for after landing.** Rejected in review: it's a deletion, the
  header with every hive up is unchanged, and the Header tests cover the down-hive case.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Three file deletions, one small edit in `Header.tsx`, a handful of test and comment
  edits, and four doc edits, all mechanical with no design call left to interpret.
