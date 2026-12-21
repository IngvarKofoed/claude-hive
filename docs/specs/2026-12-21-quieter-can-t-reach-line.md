# Quieter "Can't reach …" line

A machine in the page's list that can't be reached (a Mac with its lid closed, say) today puts a full-width orange row
under the header on every page: "Can't reach studio.", a second line of reasons, and Open it and Settings. For a machine
that's routinely asleep that's a lot of space for something expected. This card replaces the row with a small grey
"studio offline" chip inside the header's bar, which links to Settings → Hives and adds no height. The row's reasons and
Open it move to that hive's row in Settings → Hives, where the chip lands. Home's In progress column's "Can't reach
studio yet. Its projects show once it answers." becomes the machine's name, greyed, with "offline". How reach is
detected, the greyed rows and buttons, and the version and Updating rows stay as they are.

## Outcome

**What you get:**

- No orange row under the header when a machine can't be reached: in its place, a quiet grey "studio offline" chip in
  the header's bar, one per machine that's down, which opens Settings → Hives.
- The header is as tall with a machine down as with every machine up, on the Mac and on the phone.
- In Settings → Hives, a hive that can't be reached says why it may not answer, with Open it to open its own page, so a
  hive that's up but untrusted from this device still has a way forward.
- Home's In progress column shows a down machine as its name, greyed, followed by "offline", with no sentence under it.

**How to verify:**

(Open the page at a hive's Tailscale address over HTTPS: only there does Settings → Hives list other hives; the
Mac's `http://localhost` page has only its own.)

- On a page listing two hives, stop one (or put its Mac to sleep) and wait about 10 s: a grey "studio offline" chip
  appears just left of the usage meter (on the phone, just after it), no orange row appears, and the header's height
  doesn't change. Clicking the chip opens Settings at Hives, where studio's row shows the reasons line and Open it,
  which opens studio's own page in a new tab.
- With two hives down, two chips show, one per machine, in the hives' order; on a 390px-wide phone this holds with the
  usage limit's two red lines showing, and Home, + and ☰ all stay on the bar. Where the bar is short of room (the
  phone, or a Mac window with several hives down) a chip may be cut to its hollow dot; hovering it on the Mac names the
  machine, and it still opens Settings → Hives.
- Home's In progress column shows "studio offline" as the machine's heading, greyed; its cards, if it had any, are
  still greyed and take no clicks, and an open card of that machine still greys its buttons with "Can't reach studio.".
- Start the hive again: the chip goes within seconds. A hive on another version still shows its version row, and
  Update still shows "Updating studio. It's back in a minute or so." with no chip and no "offline" for that machine
  meanwhile.

## Key decisions

- **A chip in the bar, not a row under it** (diverges). `BackendLine` keeps its version and Updating rows, but stops
  drawing an unreachable one; a new `OfflineChips` component in `components/OfflineChips.tsx` draws the chips inside
  `Header`'s `.bar`. Diverges from the row-per-problem shape of `docs/specs/2026-12-19-several-backends-in-one-page.md`
  (Reach and version) for this one problem, because it's the common, expected one; the version mismatch stays loud
  since it's rare and needs action.
- **Reach comes from `useEveryReach()`** (reuses). Same source and order `BackendLine` uses, so a chip shows exactly
  when the row used to: only while the page has more than one backend, only for `reach === "unreachable"`, and not for
  a backend in `useEveryUpdating()`.
- **The chip is a link to `BACKEND_SETTINGS`** (reuses). `/settings#hives`, the target of the old row's Settings link.
- **The reasons and Open it move to Settings → Hives** (extends). `HiveRow` in `components/settings/BackendPanel.tsx`
  shows, while its hive reads unreachable and isn't updating, the row's old reasons line and an Open it link to the
  hive's origin in a new tab. That's where the chip lands, so the certificate and old-version cases keep a path forward.
- **Small pill, full-height target** (extends). The pill is drawn small (`--text-sm`, `--radius-pill`,
  `--color-surface-muted` fill, `--color-text-muted` text, a hollow dot before the name), but the link is
  `--target-min` tall like every control in the bar, so it meets the phone's 44px rule without making the bar taller.
  The bar's items are already that tall.
- **In progress: "offline" on the heading** (extends). `InProgressColumn` puts an "offline" tag after the machine's
  `<h3>` under the chip's rule (unreachable and not updating), and drops the `notAnsweredWords` note for that case. It
  sits inside the machine's rows scope, so it greys with `--opacity-unreachable` like the rest.
- **Other "Can't reach … yet." lines stay** (reuses). Board, the Projects selector, New idea and Projects keep
  `notAnsweredWords`; Bin and Settings keep theirs. The brief asked only for the header and Home's column.

## Goals

- Stop a routinely sleeping machine from taking a row of every page.
- Keep a down machine visible at a glance, and one click from Settings → Hives, where it says why and offers Open it.

## Non-goals

- Changing how reach is detected (the health read, 10 s of stream down).
- Hiding a down machine's cards, or dismissing or snoozing the chip.
- The "Can't reach …" lines on Bin, Settings, the Board, the Projects selector, New idea and Projects.
- The version-mismatch and Updating rows.

## Design

### The header

`BackendLine` (`components/BackendLine.tsx`) loses its `reach.reach === "unreachable"` branch and its two-line copy;
the Updating row and the version row are untouched, and so is the rule that Updating wins over everything for its
backend. `BACKEND_SETTINGS` stays exported from it (`addressLookup.tsx` imports it).

`OfflineChips` reads `useEveryReach()`, `useEveryUpdating()` and `useBackendNames().nameOf`, and renders, for each
backend that reads unreachable and isn't updating, in the hives' order:

```tsx
<Link to={BACKEND_SETTINGS} className={styles.chip} title={`Can't reach ${machine}. Open Settings → Hives`}
      aria-label={`${machine} offline. Open Settings → Hives`}>
  <span className={styles.pill}>{machine} offline</span>
</Link>
```

The chips sit in one `<span className={styles.chips} role="status">`, so a machine going down is still announced, as
the row's `role="alert"` was. The span is `display: contents` and always rendered while the page has more than one
backend: the live region exists before the first chip arrives, an empty one costs the bar no gap, and the chips space
themselves with the bar's own gap. The name is the hive's shown name (its name, else its label), as `BackendLine` uses. The `title` is for the Mac
only; on touch nothing depends on hover.

`Header` places it:

- **Mac:** after the version, just before `<UsageMeter />`.
- **Phone:** just after the stacked `<UsageMeter layout="stacked" />`. In the 40rem block the pill is a step smaller
  (`--text-xs`, tighter padding) and each chip has `max-width: 6rem`.

**Sizing, at both widths:** each chip takes only the room the bar has left (`flex: 1 1 0`), up to its full name
(`max-width: max-content`), and shrinks down to `min-width: 1.5rem`: the hollow dot alone. The name is cut with an
ellipsis on the way (`white-space: nowrap`, `overflow: hidden`, `text-overflow: ellipsis` on the pill), and stays in
the link's `title` and `aria-label`. The stacked meter keeps `min-width: 6.5rem`. **The chips give way first:** they
shrink before the meter goes below its minimum, and the mark, Home, + and ☰ never shrink (as today). So one chip on a
Mac window reads "studio offline" in full (about 92px), while two on a 1280px window with the version and meter
beside them shrink to about 40px, the dot and "…"; on a 390px phone two chips come to about 24px each, the dot alone,
and the bar fits without scrolling sideways, the meter's two-line limit note ("Weekly limit hit" over "resets Sat
03:00") clipping at its `min-width` rather than wrapping.

Both widths keep `.bar` one row: the chip's link is `min-height: var(--target-min)` with the pill centred in it, no
taller than the bar's other items. `--header-height` therefore doesn't change when a machine goes down, so the phone's
comb offset and scroll padding don't jump. Hover darkens the pill's text to `--color-text` and its fill to
`--color-border`. All values are existing tokens or rem lengths in the module; the dark theme follows from the tokens.

### Settings → Hives

`HiveRow` (`components/settings/BackendPanel.tsx`) keeps its muted status "Can't be reached". While its hive reads
unreachable and isn't updating, and it isn't the page's own hive, it adds under the muted line:

- the old row's reasons, in `--text-sm` muted text: "It may be off, off your tailnet, on a version from before this
  one, or using a certificate this device doesn't trust. Its cards show as they were.";
- **Open it**, a link to `backend.origin` with `target="_blank"` and `rel="noopener noreferrer"`, styled as the row's
  other text links.

Both go as soon as the hive answers again.

### Home's In progress column

In `components/InProgressColumn.tsx`, the several-machines branch reads each machine's reach with
`useBackendReach(backend)` and `useHiveUpdating(backend)` (through a small per-machine component, since they're hooks).
"Offline" means unreachable and not updating. The full matrix:

| State | Under the heading |
| --- | --- |
| `loading` | nothing (as today) |
| Offline, never answered | heading + "offline" only |
| Offline, answered with projects | heading + "offline", then its sections, greyed and inert by the rows scope |
| Offline, answered with none | heading + "offline", then "No cards in progress." |
| Not offline, answered with projects | its sections (as today) |
| Not offline, answered with none | "No cards in progress." (as today) |
| Not offline, never answered, settled (an HTTP error while health reads ok, or still checking, or updating) | "Couldn't load studio's cards." |

`.offline` is `--color-text-muted`, regular weight, a step smaller than the heading.

### Docs

The change rewrites what the docs and comments say about the row:

- `docs/CONCEPT.md`, Backend: "a line under the header names it, with Open it and a link to Settings" becomes a grey
  "studio offline" chip in the header that opens Settings → Hives, where the hive's row says why it may not answer
  and offers Open it. The next sentence, "A machine on another version than the page says so on the same line",
  becomes: a machine on another version than the page says so on a line under the header. The Page, Home: the
  column's down machine shows its name and "offline".
- `docs/architecture/backends.md` (Reach) and `docs/architecture/frontend.md` (`BackendLine`): `BackendLine` is the
  version and Updating rows; `OfflineChips` is a chip per unreachable backend in the bar, in a `role="status"` region.
- The comments in `components/Header.tsx` (BackendLine's rows "one per backend that can't be reached or runs another
  version") and `components/backendReach.ts` that describe `BackendLine` as covering unreachable backends.
- A changelog entry, `docs/changelog/2026-12-21-offline-chip-in-the-header.md`, citing
  `2026-12-19-several-backends-in-one-page`.

## Open questions

- **Q:** Should the Board's "Can't reach studio yet. Its projects show once it answers." line get the same "offline"
  treatment, for consistency with Home's column? **Default:** no, keep this card to what the brief named; it's a
  one-line follow-up if it grates.
- **Q:** On the phone, with three or more machines down, should the chips collapse into one "3 offline"? **Default:**
  no; chips shrink to their hollow dot instead. Three hives down at once on a phone is rare.

## Alternatives considered

- **Nothing at all in the header.** Offered in Refine; the person chose the chip, so a down machine is still visible
  and one click from Settings.
- **Keep the row, dimmed and one line.** Still adds a row of height on every page, which was the complaint.
- **Reasons in the chip's tooltip only, or dropped altogether.** Rejected in review: the phone has no hover, and
  without Open it an untrusted or old hive would read "offline" with no way forward.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** A handful of frontend files on one path (`BackendLine`, a new `OfflineChips`,
  `Header`, `InProgressColumn`, `settings/BackendPanel`, their CSS modules and tests) plus the doc and comment lines;
  every decision is settled here and the existing `useEveryReach` / backend fixtures make the tests mechanical.
  Nothing worth handing off.

## Amendments

- 2026-12-21: How to verify now says to open the page at a Tailscale address first. A page at localhost lists only its own hive, so the bullets couldn't be set up there.
- 2026-12-21: The header's sizing now says chips shrink to `min-width: 1.5rem`, the hollow dot alone, at both widths, before the meter goes below 6.5rem; the phone's 3rem minimum is gone. Two 3rem chips didn't fit a 390px bar, and the person chose to keep the build as it is.
- 2026-12-21: The Mac's chips share the bar's free room the same way, so several down on a full bar cut their names to "…", with the name in the tooltip and label; How to verify says so. The person chose to keep it as built: one machine down, the common case, still reads in full.
