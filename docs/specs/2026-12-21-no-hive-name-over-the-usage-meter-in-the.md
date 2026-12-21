# No hive name over the usage meter in the phone header

When the page lists more than one hive, the phone header's usage meter (the `stacked` layout in
`components/UsageMeter.tsx`) puts the machine's name on a row of its own above the S and W bars. The meter then
takes three lines and no longer lines up with the logo and the header's buttons. The limit note starts
"Gespab: Weekly limit hit", which is too long for the narrow header. This change drops the visible name from
everything the `stacked` layout draws. The spoken label still names the machine, and so does ☰'s sheet (the `rows`
layout). The Mac's header (the `line` layout) is unchanged.

## Outcome

**What you get:**

- With two or more hives, the phone header's meter is two lines, session over week, with no machine name above it.
- While a limit holds, the phone header's note reads "Weekly limit hit" over "resets …", with no "<machine>: " in
  front. The short notes (Reading usage…, No plan limits, Usage unavailable, Usage) drop the name on the phone too.
- ☰'s sheet, the meter's spoken label and the Mac's header still name the machine as they do today.

**How to verify:**

- On a phone held upright (or a window under 40rem) with two hives in Settings' Hives: the header's meter shows only
  the S and W rows, level with the logo and buttons, and no hive name.
- Open ☰: its meter still shows the machine's name.
- With VoiceOver, or by reading the meter's accessible name in the browser's inspector: it still starts
  "Usage on <machine>: …" (or "<machine>: Weekly limit hit …" while a limit holds).
- Widen the window past 40rem: the Mac header's meter still puts the name first.
- With a limit holding on one of the hives, the phone header's red note reads "Weekly limit hit" over "resets …".

## Key decisions

- **Only the visible name goes, by layout** (extends). `UsageMeter` keeps working out `machine` as today
  (`all.length > 1 ? nameOf(backend) : null`). The three places that draw it as text (`Note`, the bar meter at the end
  of `meterFor`, and `LimitNote`) leave the text out when the layout is `stacked`. `LimitNote` is only ever drawn
  stacked, so it drops the visible prefix outright. Doing it at the render, not by passing `machine = null` for
  `stacked`, keeps `machine` in every `aria-label` and tooltip, so VoiceOver still says which hive it is.
- **Tooltips keep the name** (reuses). The `title` lines (`lines.unshift(machine)`) stay as they are. A touch screen
  never shows them, and a narrow Mac window, which gets the stacked layout, still has the name on hover.
- **The stacked `.machine` rule goes** (extends). With nothing stacked drawing `.machine`, the
  `.meter[data-layout="stacked"] .machine` rule in `UsageMeter.module.css` is dead and is removed. `.machine` itself
  stays for `line` and `rows`.
- **The machine shown doesn't change** (reuses). The meter still shows the hive closest to a limit, or the first
  holding one, as `UsageMeter` picks it today. The phone header just no longer says which one; ☰'s sheet does.
- **CONCEPT.md's Usage line** (extends). The line "the meter shows the machine closest to a limit, its name first"
  gains that on a phone held upright the name shows only in ☰'s sheet, and the phone's limit sentence keeps
  "Weekly limit hit" over "resets Sat 03:00" with no name.

## Goals

- Keep the phone header's meter at two lines, whatever the number of hives.
- Lose nothing for screen readers, and nothing on the Mac.

## Non-goals

- Changing which hive the meter shows.
- Any change to ☰'s sheet, the Usage page or the Mac header's meter.
- An abbreviated or shorter machine name in place of leaving it out.

## Design

All of it is in `packages/frontend/src/components/UsageMeter.tsx` and its CSS module.

- **`Note`**: render `<span className={styles.machine}>` only when `machine && layout !== "stacked"`. The
  `aria-label` stays `machine ? \`${machine}: ${text}\` : text`.
- **The bar meter** (the `NavLink` at the end of `meterFor`): the same condition on its `.machine` span, using the
  `stacked` boolean already there. `label` ("Usage on <machine>: …") and `lines` are untouched.
- **`LimitNote`**: drop `{machine ? \`${machine}: \` : ""}` from the first line. It keeps its `machine` prop for the
  `aria-label`.
- **CSS**: remove `.meter[data-layout="stacked"] .machine`. The stacked grid then holds only its two rows, which is
  the single-hive layout from `docs/specs/2026-12-06-usage-on-the-phone.md`, already known to line up.

The existing tests in `UsageMeter.backends.test.tsx` all render `<UsageMeter />`, the `line` layout, and stay as they
are. New stacked tests go in the same file, with two backends, giving its `setup` a layout: one for the bar meter, one
for a short note and one for the limit note. Each checks that the visible text has no machine name, and that the
accessible name still starts "Usage on <machine>: …" (the bar meter) or "<machine>: …" (the notes).

CONCEPT.md's Usage bullet, in The Page, changes to say the name shows first on the Mac's header and in ☰'s sheet, and
that on a phone held upright the header leaves it out. A changelog entry,
`docs/changelog/2026-12-21-no-hive-name-in-the-phone-usage-meter.md`, records the change. It cites
`2026-12-06-usage-meter-in-the-phone-header` and keeps the rejected abbreviated-name idea under Detail.

## Open questions

- **Q:** Should a narrow Mac window (under 40rem, which gets the stacked layout) keep the visible name, since it has
  room to hover but not width? **Default:** no, it follows the phone. Layout is decided by width alone
  (DESIGN-PRINCIPLES, Phone), and the tooltip still names the machine there.

## Alternatives considered

- **Pass `machine = null` for the stacked layout.** One line in `UsageMeter`, but it would also strip the name from
  the spoken label and the tooltip, which the brief keeps. Rejected.
- **Hide the stacked `.machine` with CSS only.** It would leave the "Gespab: " text in `LimitNote`, which isn't in a
  `.machine` span, and keep a hidden element in the DOM. Rejected for a render-time condition.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One component, its CSS module, one test file and two docs lines. It's all one small
  thread with nothing to interpret, so neither a second agent nor Opus would earn its cost.
