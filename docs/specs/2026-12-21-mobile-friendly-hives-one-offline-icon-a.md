# Mobile friendly hives: one offline icon and trimmer hive rows

On the phone, a hive that can't be reached shows in the header as a cut-off chip ("Mac o…") that crowds the usage
meter, and its row in Settings → Hives squeezes the name, Tailscale name and a long reason into a narrow column beside
three buttons, so it wraps word by word. This replaces the header's chips with **one** grey offline icon, with no text,
on every width, that names every hive that's down in its title and accessible label and opens Settings → Hives. In
Settings → Hives, each row on the phone puts its text at full width with Rename, Update and Remove in a row under it,
and an unreachable row says "Can't be reached" with a **Why?** toggle for the full reason, on every width.

## Outcome

**What you get:**

- One small grey offline icon in the header, on the phone and on the Mac, while at least one hive is down, however
  many are; no "studio offline" chips any more. It opens Settings → Hives.
- Its tooltip and accessible label name every hive that's down: "Can't reach Mac and studio".
- On the phone, each row in Settings → Hives reads at full width, with Rename, Update and Remove in a row under it.
- An unreachable hive's row says "Can't be reached", with **Open it** and **Why?**; Why? shows the full "It may be
  off, off your tailnet…" reason, and hides it again.

**How to verify:**

- On a 390px-wide iPhone with one hive down, then two: the header stays one row, with one icon between the usage meter
  and Home, and ☰ in its usual place at the right edge. Tapping the icon opens Settings → Hives.
- On the Mac at 1400px with two hives down: one icon just left of the usage meter, the header one row; hovering it
  shows "Can't reach Mac and studio. Open Settings → Hives". With every hive up, no icon.
- In Settings → Hives on the phone, the page's own hive and an unreachable one each show the name, Tailscale name and
  status at the row's full width, the buttons on a line below; the unreachable row reads "… · Can't be reached", then
  Open it and Why?. Why? shows the full reason, a second tap hides it.
- On the Mac, the same unreachable row keeps the buttons beside the text, with the short line and Why?.

## Key decisions

- **One icon for all down hives** (diverges). `OfflineChips` becomes `OfflineIcon`: one link for every unreachable,
  not-updating hive, where it drew a chip each. It undoes the per-hive name the Mac's chips carried in
  `docs/specs/2026-12-21-quieter-can-t-reach-line.md`, which had rejected "the names only in the tooltip" because the
  phone has no hover. That reason is met here by the Settings rows, one tap away, and by the accessible label; the
  person chose "Everywhere" in Refine.
- **Same place, same region** (reuses). The icon sits where the chips sat: after the stacked meter on the phone, just
  left of the meter on the Mac, taking the same auto-margin hand-off. The `role="status"` region stays mounted while the
  page has several backends, so a hive going down is still announced.
- **Drawn inline, like the header's other icons** (reuses). A small stroke SVG in the component, as `HeaderMenu`'s ☰
  and `NewIdea`'s + are, coloured with `currentColor` from `--color-text-muted`. No icon package: the page's bundle has
  nothing from Lucide (ARCHITECTURE, Tech Stack).
- **Names joined in words** (extends). "Mac", "Mac and studio", "Mac, studio and lab", in the hives' order, by a shared
  join moved out of `addressLookup.tsx`'s private `listWords` so both use one.
- **The row's phone layout is CSS only** (extends). Inside `BackendPanel.module.css`'s 40rem block the row becomes a
  two-column grid: the grip in the first column spanning both lines, the text and the buttons in the second. Above
  40rem the row is as today.
- **Why? on every width** (extends). The status line keeps "Can't be reached"; the long `UNREACHABLE_WHY` paragraph is
  shown only after **Why?**, a button with `aria-expanded`, closed by default. Applies on the Mac too, as the brief says.

## Goals

- A down hive costs the phone's header one icon's width, whatever the count.
- A hive row on the phone reads in full lines, not one word per line.

## Non-goals

- How reachability is checked, or what makes a hive unreachable (`backendReach.ts` is untouched).
- The version and Updating rows under the header (`BackendLine`).
- Home's In progress "studio offline" heading, and the Board's, Projects', Bin's and other pages' "Can't reach …" lines.
- Hiding the greyed Rename and Update on an unreachable hive, or shortening the Tailscale address.
- The row layout above 40rem, beyond the shorter reason.

## Design

### The header icon

`components/OfflineChips.tsx` is renamed `OfflineIcon.tsx` (with its module and test), and `Header.tsx` mounts it in
the two places the chips sit. It keeps today's rules for who counts: `useEveryReach()` entries whose reach is
`unreachable` and that aren't in `useEveryUpdating()`, in the hives' order, named by `useBackendNames().nameOf`. With
one backend it renders nothing; with several, the `role="status"` span is always there, and holds the link only while
the list is non-empty.

The link goes to `BACKEND_SETTINGS`, with:

- `title` and `aria-label`: `Can't reach Mac and studio. Open Settings → Hives`, i.e. `cantReachWords(names)` plus the
  destination, so the Mac's hover and a screen reader both name every hive;
- a visually hidden text inside it, "Can't reach Mac and studio", so the status region announces a change in words
  (an `aria-label` change alone isn't announced);
- the icon: a cloud with a slash, or a similar "not connected" stroke shape, in a pill the size of a target
  (`--target-min` square on the phone, the header's compact control size on the Mac), grey as the chips were
  (`--color-surface-muted` fill, `--color-text-muted` stroke, the hover and focus colours the chip used).

The CSS keeps the chips' placement rules — `margin-left: auto` on the icon on the Mac with the next element's auto
margin dropped (`:has`), and the nav keeping its auto margin on the phone — but drops the flex-shrink and ellipsis
machinery: the icon has a fixed width, `flex: none`. The phone's meter keeps its `min-width: 6.5rem`. A fixed 44px icon
is narrower than one chip was allowed to be (6rem), so 390px fits with room to spare.

### Settings → Hives rows

In `components/settings/BackendPanel.tsx`'s `HiveRow`, the unreachable part under the status line becomes one line:
**Open it** (unchanged link) and a **Why?** button styled as a link, with `aria-expanded` and `aria-controls` on the
paragraph. Pressing it shows `UNREACHABLE_WHY` in the existing `.why` paragraph under that line; pressing again hides
it. The open state is per row, starts closed, and isn't kept. Its own hive never shows the part, as today.

In `BackendPanel.module.css`'s `@media (max-width: 40rem)` block (new in this file, written exactly so for
`styles/phone.test.ts`):

- `.row` is a grid. A row with a grip (`.row:has(.grip)`) is `grid-template-columns: auto 1fr`, the grip in column 1
  spanning every line the row has (`grid-row: 1 / -1` over explicit lines, not a fixed `span 2`, so the rename form
  alone gets no empty second line), and `.who`, `.buttons`, the rename form, the error and the confirm row in column 2.
  A row without a grip (one hive, or This page's hive) is `grid-template-columns: 1fr`, one column, so no column gap
  applies and the text starts at the row's edge.
- `.buttons` sits under `.who`, left-aligned, its buttons in one row (they still wrap if they must).

Nothing changes above 40rem but the reason's toggle.

### Docs

CONCEPT.md's Backend bullet ("a grey "studio offline" chip in the header … names it"),
`docs/architecture/frontend.md`'s `OfflineChips` line and `docs/architecture/backends.md`'s mentions of `OfflineChips`
and the per-hive chips are updated to the one icon. So are the code comments that name `OfflineChips` or the "studio
offline" chip, with the rename: in `Header.tsx`, `Header.module.css`, `UsageMeter.module.css`, `backendReach.ts` and
`BackendLine.tsx` (and their tests). The change gets its changelog entry, citing
`2026-12-21-offline-chip-in-the-header` for the decision it revisits.

## Open questions

- **Q:** Should the icon show the count when two or more are down (a small "2")? **Default:** no; the brief says no
  text, and the label names them.
- **Q:** Which shape exactly? **Default:** a cloud with a slash; the implementer may pick another plain "offline" shape
  that reads at 20px in both themes.

## Alternatives considered

- **Keep the name on the Mac, icon only on the phone.** Offered in Refine; the person chose one icon everywhere.
- **Keep the full reason on the Mac.** The product owner asked; the brief settles Why? on every width.
- **Hide the greyed Rename and Update on an unreachable row.** Would trim the row further, but out of scope.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Two components with their modules and tests (`OfflineIcon`, `HiveRow`), plus a
  shared join and three doc lines; one coupled thread, every decision already settled, and the work is mostly CSS
  that has to be measured at 390px and 1400px as the brief asks.
