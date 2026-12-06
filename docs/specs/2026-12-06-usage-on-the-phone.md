# Usage on the phone

On a phone held upright, the plan's usage today shows only inside ☰'s sheet, so you can't see at a glance how close
you are to a limit, or that the limit has been hit and cards are waiting. This card puts a small usage meter in the
phone's header, on every page, where the words "Claude Hive" are now: session over week, each with a slim bar, its
percentage and its countdown to reset, in the server's colours. To make room, New idea becomes a + icon and the
header's spacing tightens a little. While the limit holds, the same spot shows a short red note that opens ☰'s
sheet, where the full line and Retry all are. `UsageMeter` gains a third layout for this, so the phone's meter reads
the same state, clock and colours as the Mac's. Nothing changes above 40rem. So that the widest numbers and the limit
state can be seen in a real browser before a real limit hits, a test hive can show a fixed usage state from a file
next to its database.

## Outcome

**What you get:**

- On a phone held upright, every page's header shows the hive's mark, then a two-line meter (`S ▬ 42% 4h 41m` over
  `W ▬ 18% 3d 02h`), then Home with its count, a + for New idea, and ☰. The words "Claude Hive" are gone on the phone.
- Tapping the meter opens the Usage page. While the plan's limit holds, the spot is a red two-line note ("Weekly limit
  hit" over "resets Sat 03:00"), and tapping it opens ☰'s sheet, with the full line and Retry all. Reading,
  unavailable and no-limits show as one short note there, each a link to Usage.
- ☰'s sheet keeps its usage rows and Retry all, and gains a visible "Signed in to <organization>" line under them.
- Above 40rem the header, New idea's button and the meter look exactly as they do today.
- A hive with a `fixed-usage.json` next to its database shows that usage instead of reading `/usage`, and the Usage
  page says so. It's for checking a test hive; the real hive never has the file.

**How to verify:**

- Open the hive in a window 390px wide (or on the iPhone): on Home, a card page and Settings, the header shows the
  mark, the meter, Home, + and ☰ on one row, and the meter's numbers match ☰'s sheet and the Usage page. Tap the
  meter: Usage opens. Tap +: New idea's sheet opens, and VoiceOver names the button "New idea".
- With `fixed-usage.json` holding the widest numbers (both windows at 100%, the session resetting 10–59 minutes away,
  the week 6–7 days away) and 10 or more entries on Home, at 390px nothing in the header is cut off or overlapping,
  and the mark, the meter, Home, + and ☰ are each at least 44px tall.
- With `fixed-usage.json` holding a limit ("weekly Sonnet limit", cards waiting, a reset on another day), the meter's
  spot is the red note "Weekly Sonnet limit hit" over "resets" and a weekday and time. Tapping it opens ☰'s sheet,
  showing the full line with the cards waiting, and Retry all. The Usage page says the usage is fixed.
- Widen the window to 1280px: the header shows "Claude Hive", Board, the Projects filter, the version, the one-line
  meter and New idea in words, as before. Just past 640px (720px, say) the Mac's header already overflows on main,
  with the meter, New idea and ☰ past the right edge; this card leaves that as it is.

## Key decisions

- **One meter, a third layout** (extends). `UsageMeter`'s `rows` boolean becomes `layout: "line" | "rows" |
  "stacked"`: `line` is the Mac's header (the default), `rows` is ☰'s sheet, `stacked` is the phone's header. All
  three share `useUsage()`, `useCountdownNow()`, `countdownText()`, the severity colours and, but for the phone's red
  note, the link to `/usage`, so the header and the sheet can never disagree. `data-layout` replaces `data-rows` in the markup and CSS.
- **The meter takes the name's place on the phone** (diverges). This reverses the phone header the mobile portrait
  card set (`docs/changelog/2026-12-02-mobile-portrait-version.md`), which moved the meter into ☰. On the phone the
  header's link to Home shows the mark alone, still named "Claude Hive", and the meter follows it.
- **Two lines on one grid** (new). In the `stacked` layout each window is `display: contents` inside one four-column
  grid (label, bar, percentage, countdown), so the bars, percentages and countdowns line up in columns across the two
  lines. The bar column stretches between two new tokens, `--usage-phone-bar-min` (16px) and `--usage-phone-bar-max`
  (40px): the bars are what give way when the row is crowded.
- **The phone's red note is short, and opens ☰'s sheet** (new). Two lines: the limit's name with "hit", then
  "resets" and a short time: the clock alone for today, the weekday and clock for another day ("Sat 03:00"), from a
  new `limitResetShort()` in `usageTime.ts`. It's a button, not a link to Usage: the Usage page has neither the
  cards-waiting count nor Retry all, and ☰'s sheet has both, with its own link to Usage. Its spoken name is the Mac's
  full line. `Header` holds the phone sheet's open state, so the meter can open it (see The red note).
- **A fixed usage file for checking** (new). When `fixed-usage.json` sits next to the hive's database at startup,
  `UsageService` reads no `/usage` and sends the file's `UsageInfo` as it stands. A `limit` in it is only shown: the
  limit hold never hears of it, so no turn waits. The file is the only switch, so a test hive's seeder can write it in
  the worktree's data folder; `UsageInfo.fixedFrom` names the file, and the Usage page says so.
- **New idea is a + on the phone** (extends). `NewIdea` renders a + icon in place of its words under `usePhone()`,
  keeping `aria-label="New idea"`, its primary fill and the same sheet. The icon is an inline SVG like `HeaderMenu`'s
  `MenuIcon`, and the button is a square of `--target-min`, as ☰ is.
- **The phone header tightens** (extends). Under 40rem only: the header's gap goes from `--space-3` to `--space-2`,
  and Home's side padding from `--space-4` to `--space-3`. The mockup measured that this, with the bars giving way,
  fits every case at 390px.
- **"Signed in to …" shows in ☰'s sheet** (extends). The Mac names the signed-in subscription only in the meter's
  tooltip (`docs/specs/2026-12-06-last-known-usage-per-subscription.md`), and a phone never shows a tooltip. The
  `rows` layout adds a visible muted line under its block whenever the read names an account.

## Goals

- See session and week usage, and how long until each resets, at a glance on every phone page.
- See at once when the plan's limit holds, and reach Retry all in one tap.
- Keep the phone header on one row at 390px with nothing cut off and every control 44px tall.
- Let the worst case and the limit state be seen in a real browser before a real limit hits.

## Non-goals

- A phone layout for the Usage page: it already fits the width.
- Retry all outside ☰'s sheet on the phone.
- Landscape and iPad layouts: above 40rem they get the Mac's header, as today.
- Usage notifications beyond the existing Usage limit one, and any change to how or how often the real usage is read.
- The limit's line or Retry all on the Usage page.

## Design

### The phone header

`Header.tsx` already branches on `usePhone()`. On the phone it renders, in order: the link to Home with the mark
alone (`aria-label="Claude Hive"`, no visible name), `<UsageMeter layout="stacked" onOpenMenu={…} />`, the nav
with Home and its count, `<NewIdea />` and `<HeaderMenu open={…} onOpenChange={…} />`. Above 40rem the order and
markup stay as they are, with `<UsageMeter />` defaulting to `line`.

`Header` holds the phone sheet's open state, which `HeaderMenu`'s `PhoneMenu` keeps to itself today: `PhoneMenu`
takes `open` and `onOpenChange` instead, its Add project effect included, and the stacked meter's `onOpenMenu` sets
it to open. `DesktopMenu` keeps its own state.

In `Header.module.css`'s 40rem block, `.name` loses its `margin-right: auto` and its font size (it has no text there)
and gains `min-height: var(--target-min)`. The meter takes `margin-right: auto` instead, so Home, + and ☰ stay
right-aligned. The gap and Home's padding drop as the Key decisions say. The status-bar padding and
`StatusBarStrip` are untouched, and the header's height stays the same: the meter is `--target-min` tall like
everything else on the row.

The meter is the one item on the row that may shrink (`flex: 0 1 auto; min-width: 0; overflow: hidden`), and so are
the stacked notes and red note in its place. The grid can't get narrower than its content (its text columns are
`auto` and the bar has a 16px minimum), so without `overflow: hidden` a squeezed meter would spill over Home; with
it, the meter clips its own end. Home, + and ☰ keep their size at any width.

### The stacked meter

The `stacked` layout draws the same branches as the other two (limit, reading, no-limits, failed, no windows,
windows), each with the same `aria-label` and `title` as the Mac's. All but the limit's are still a `NavLink` to
`/usage`; the limit's is the red note below.

With windows, the root is a grid at `--text-xs` and tight leading:

```css
.meter[data-layout="stacked"] {
  display: grid;
  grid-template-columns: auto minmax(var(--usage-phone-bar-min), var(--usage-phone-bar-max)) auto auto;
  column-gap: var(--space-2);
  align-content: center;
}
.meter[data-layout="stacked"] .window { display: contents; }
```

- **Label** is a single letter, "S" for session and "W" for week, muted and semibold. The spoken name stays "Usage:
  session 42% used, week 18% used".
- **The bar** is `UsageBar` at `size="meter"`, widened to fill its column (`width: 100%`), the slim
  `--usage-meter-bar-height` tall.
- **Percentage** keeps the severity colours (`--color-usage-warning-text`, `--color-usage-critical-text`) and
  tabular figures.
- **Countdown** is `countdownText()` as on the Mac ("4h 41m", "3d 02h", "12m 05s", "now"), muted, with no "·" before
  it. The `stacked` rule shows it below 88rem, where the Mac's line layout hides it. A window with no readable reset
  still renders an empty countdown cell, so the next line's label doesn't slide into the fourth column.
- **One window only** (a plan with no weekly window, say) is one line, centred in the 44px spot.

The meter's clock is the one `UsageMeter` already runs. With ☰'s sheet open, the header's and the sheet's meters
each run one, fed the same resets, so they tick in step, as the meter and the Usage page do today.

### The notes and the red note

**Reading usage…**, **Usage unavailable** (in the stopped colour) and **No plan limits** render as the Mac's `Note`:
one line at `--text-sm` in the same spot, with the meter's padding and `margin-right: auto`. So does the bare "Usage"
fallback, shown when the read has neither a session nor a week window.

While the plan's limit holds, the `stacked` layout renders the red note and no Retry all: a
`<button type="button" aria-haspopup="dialog">` that calls `onOpenMenu`, a column of two lines at `--text-xs` in the
Mac's red-line colours (`--color-usage-critical-bg`, `--color-usage-critical-text`, `--color-stopped-border`). Its
spoken name is the Mac's full line ("Weekly limit hit · 2 cards wait · resets Sat 12 Dec 03:00"). The first line is
the capitalised limit name and "hit", semibold ("Weekly Sonnet limit hit"). The second is "resets" and
`limitResetShort(resetsAt, now)`, left out when the reset is unknown. Each line ends in an ellipsis rather than spill,
as a safety net; the mockup's longest case, "Weekly Sonnet limit hit" over "resets Wed 23:00", fits at 390px with a
count of 12. The sheet it opens shows the `rows` layout's red line (the link to Usage) and Retry all, as today.

`limitResetShort` gives "15:50" on the reset's own day and "Sat 03:00" on another day, on the 24-hour clock in
local time. A weekly limit resets within the week, so the weekday is enough; in the rare case of a reset on today's
weekday next week, the full date is in the note's spoken name and in ☰'s sheet.

### New idea's +

`NewIdea`'s trigger, under `usePhone()`, holds a + icon (`PlusIcon`, two strokes on a 20 × 20 grid in
`currentColor`) with `aria-label="New idea"`; above 40rem it holds the words, with no `aria-label`. A `data-icon`
attribute on the button lets `NewIdea.module.css` make it a `--target-min` square with no padding in the 40rem block.
`aria-expanded`, `aria-controls` and the sheet it opens are unchanged.

### ☰'s sheet

The sheet's call in `HeaderMenu.tsx` changes from `<UsageMeter rows />` to `<UsageMeter layout="rows" />`, and
`UsageMeter.test.tsx`, which renders the `rows` prop, follows. The `rows` layout is otherwise unchanged but for one
line: when `usage.account` is set, a muted "Signed in to <organization>"
under the rows, the note, or the red line and Retry all. It's plain text after the link, not part of it, so tapping
it does nothing and the link's spoken name is unchanged. While the first read is under way the account is null and
the line isn't drawn.

### The fixed usage file

`server.ts` passes `UsageService` the path `fixed-usage.json` in the folder of the hive's database (`HIVE_DB`'s
folder, `~/.claude-hive/` by default). A new `usage/fixed.ts` reads it.

- **Checked once, at startup.** With the file there, `start()` runs no `/usage` read and sets no timer, the limit
  hold gets no reads, and `afterTurn` reads nothing. Without it, nothing changes.
- **What it holds** is a `UsageInfo` as `GET /api/usage` returns it; missing fields take the quiet `reading`
  values. `info()` returns it as it stands, its own `limit` and `others` included, with `fixedFrom` set to the
  file's path. A file that doesn't parse is shown as a failed read whose error names the file.
- **While the hive runs,** the file is re-read every 2 s, and a change goes out as `usage.updated`, so a tester or
  the person can switch states without restarting. Its times are written as they are: tabular figures make any
  session reset 10–59 minutes away and any week 6–7 days away as wide as the widest.
- **The Usage page** shows one muted line at its top while `fixedFrom` is set: "Fixed usage from <path>, not read
  from Claude Code." The header shows nothing extra, so the layout being checked is the real one.

`UsageInfo` gains the optional `fixedFrom: string | null` in `packages/shared`. In a card's worktree the database
lives in `.hive-data/`, so the seeder can write the file there for the How-to-verify states.

### Docs

`CONCEPT.md`'s Usage bullet in The Page says that on a phone the meter takes the place of the hive's name, with the
red line as two short lines that open ☰'s sheet, where Retry all is; `Header.tsx`'s comment says the same.
`docs/architecture/` gets the fixed usage file next to the usage service. The change gets its own changelog entry
citing the mobile portrait entry it revisits.

## Open questions

- **Q:** Should the row also fit 375px (iPhone SE, 13 mini) in the worst case? **Default:** not a target. At 375px
  typical numbers fit with narrower bars; with a two-digit count and the widest numbers, the meter, the one item
  allowed to shrink, clips its own end (`overflow: hidden`), and Home, + and ☰ keep their place and size.
- **Q:** Should the phone's red line also say how many cards wait? **Default:** no. It doesn't fit beside the limit's
  name and reset at 390px; the count is in ☰'s sheet, which the note opens, and in the note's spoken name.

## Alternatives considered

- **The meter on a second header row, under the first.** Room for everything, Retry all included, but it costs a row
  of height on every phone page. Refine chose to give up the name instead.
- **Retry all beside the phone's red line.** No room at 390px without cutting the line to nothing; it stays one tap
  away in ☰'s sheet.
- **A separate phone meter component.** It would copy `UsageMeter`'s state branches and clock, and the two could
  drift; a third layout keeps one source.
- **Hiding the countdowns on the phone,** as the Mac's line layout does below 88rem. The countdown is half of what
  the brief asks to see at a glance.
- **The limit's line and Retry all at the top of the Usage page,** so the red note could stay a link to Usage.
  Rejected in review: it widens the card to `pages/Usage.tsx` and the Mac, when ☰'s sheet already has both.
- **Keeping the red note a link to Usage, with the wording corrected.** Rejected in review: its one tap would land
  on a page with no Retry all and nothing pointing to ☰.
- **Component tests alone for the worst case and the limit state.** Rejected in review: the frontend's tests run in
  jsdom, which has no layout, so they can't show whether the row fits 390px.
- **Checking the worst case and the limit state against the mockup only.** Rejected in review: the red note would go
  unseen in the app until a real limit hits.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk, in parallel.** The lead builds the header: `Header`, `UsageMeter`,
  `NewIdea` and their modules, `HeaderMenu.tsx`'s open state and call, `usageTime.ts`, `tokens.css`, their tests
  (`UsageMeter.test.tsx` among them) and docs. Every one of these depends on the room the others leave, so the 390px
  fit is built and checked in one place. A subagent builds the fixed usage file: `usage/fixed.ts`, `UsageService`,
  `server.ts`, `UsageInfo.fixedFrom` and the Usage page's line, with their tests. Its input, a `UsageInfo` in a file,
  is settled by the spec, and its check is `GET /api/usage` returning the file.
- **Opus 5.5 lead, Sonnet 5.5 for the fixed usage file.** The lead then uses the file to check every state at 390px
  in a real browser.

## Amendments

- 2026-12-06: The last How-to-verify bullet checks the Mac header at 1280px, not just past 640px, and says the header just past 640px overflows as it does on main. At 720px the unchanged Mac header already runs off the window, so a tester checking there would fail the bullet for something this card never touched.
