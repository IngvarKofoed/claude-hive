# Usage trim

The Usage page takes a lot of scrolling on the Mac. Each window's bar has a row of its own with wide gaps around it.
With several backends, each machine's "What's contributing to your usage?" sits between that machine's bars and the
next machine's. This change does three things on a wider-than-phone window. A subscription's windows sit side by side,
as many as fit. The page's gaps and panel padding get tighter. With several backends the page has three parts: one
Suggested subscription part with a line per machine, then every machine's usage, then one tips part with each machine's
tips under its name. Suggested subscription also drops its "Read … ago" line, and its reason line for every kind but
"No subscription has room right now", as asked in the Mockup chat. It's all in the page, in `pages/Usage.tsx` and its CSS module. The backend, the API and the
header's meter don't change.

## Outcome

**What you get:**

- On the Mac, a subscription's windows (session, week, per-model weeks) sit side by side, three to a row in the page's
  width. A fourth wraps to a second row. This holds for Plan limits and for each of Other subscriptions.
- Tighter gaps between panels and windows, and slimmer padding inside the Usage page's panels.
- With several backends, the page reads in this order: one Suggested subscription part with each machine's suggestion
  on a line under its name, then every machine's usage (name, Refresh, Plan limits, Other subscriptions), then one
  "What's contributing to your usage?" part with each machine's tips under its name.
- Suggested subscription shows only its headline ("Switch to Personal Max"), with one backend or several. The one
  exception is "No subscription has room right now", which keeps the line saying which subscription frees up first,
  and when.

**How to verify:**

- Open Usage on a Mac-wide window while the signed-in subscription has three windows. All three bars sit in one row,
  each with its name, percent and reset line. Give a subscription four windows (for example, a per-model week) and the
  fourth wraps alone to a second row, in Plan limits and in Other subscriptions alike.
- With two or more backends listed in Settings' Backend, scroll the page from top to bottom. First comes Suggested
  subscription, with one line per machine. Then each machine's own section. Then one "What's contributing to your
  usage?" panel with every machine's tips. No tips come between two machines' bars.
- With a single backend, the order is the same as before (Suggested subscription, Plan limits, Other subscriptions,
  tips). Suggested subscription reads "Stay on …", "Switch to …" or "Best right now: …" with no sentence or
  "Read … ago" under it. When every subscription is full, it reads "No subscription has room right now" with the
  line "… frees up first, today at 12:59" under it, and no "Read … ago".
- Narrow the window to phone width (40rem or less). Each window has its own row again, with the spacing as it was.
  Refresh, Forget, every reset line and a failed read's alert and greyed windows all still show.

## Key decisions

- **Windows in a grid** (extends). `.limits` changes from a flex column to a CSS grid,
  `repeat(auto-fill, minmax(min(var(--usage-window-min-width), 100%), 1fr))`, with a new token
  `--usage-window-min-width: 240px`. Three windows fit across the 960px page, and a narrower Mac window gets two, then
  one. The grid uses `auto-fill`, not `auto-fit`, so a subscription with two windows keeps the same column width as one
  with three, and bars stay comparable down the page. `WindowRows` already draws both Plan limits and each other
  subscription, so the two change together.
- **The tight values are the base, and the phone block restores today's** (reuses). The project writes its CSS for
  the desktop first, and the one `@media (max-width: 40rem)` block holds the phone's values (DESIGN-PRINCIPLES, Phone).
  The mockup used a `min-width` query for the Mac. This spec doesn't: today's values move into the existing phone
  block, and that block puts `.limits` back to one column.
- **Panel padding through Panel's `className`** (reuses). Usage passes its own class to every Panel it draws, as
  `ProjectPanel` and the Settings panels already do. `ui/Panel.module.css` stays as it is, so no other page tightens.
- **Three parts with several backends, and one backend as today** (extends). Today `UsageSection` draws all five
  pieces per machine. Its suggestion and tips move out into two page-level parts, `Suggestions` and `AllTips`, which
  loop over `useEveryUsage()`. With one backend, the page keeps today's single `UsageSection` order. This builds on the
  several-backends page (`docs/changelog/2026-12-19-several-backends-in-one-page.md`) and doesn't replace it.
- **Every machine piece stays in its own `BackendScope rows`** (reuses). Each machine's line in Suggested and its block
  in the tips part sit inside a `<BackendScope backend={…} rows>`, like its usage section. So an unreachable machine
  greys and goes inert in all three places, and `useBackend()` and `useUsage()` inside resolve to that machine.
- **Suggested subscription shows its headline only, but when none has room** (diverges). This goes against
  `docs/specs/2026-12-07-suggest-which-subscription-to-switch-to.md`, which showed the reason and the reads' age. The
  person asked in the Mockup chat to drop both, with one backend and several. The stay, switch and best kinds ("Stay
  on …", "Switch to …", "Best right now: …") show only `headline` from `suggestionWords`. The none kind ("No
  subscription has room right now") also keeps its `reason`, "… frees up first, today at 12:59", because nothing else
  on the page says when a subscription frees up. The person chose this in answer to the review. No kind shows `age`.
  `suggestionWords` and `suggestSubscription` don't change, and their unit tests still pin the words. Each other
  subscription already shows its own "Read … ago" line, so how old the reads are can still be seen.

## Goals

- See a machine's whole usage on the Mac with much less scrolling. The mockup's three-backend page went from about
  4,700px to about 3,100px tall.
- With several backends, compare machines' limits without scrolling past anyone's tips.

## Non-goals

- What the page reads, or how often. No backend, API or `@hive/shared` change.
- The header's usage meter and the phone's ☰ sheet.
- What Suggested subscription suggests, or how it picks. Each machine keeps its own suggestion, and nothing picks one
  across machines.
- A wider page. `--usage-page-width` stays at 960px.
- The phone's layout beyond the new order. Its windows stay stacked and its spacing stays as it is.

## Design

### The page's shape

`Usage()` in `pages/Usage.tsx` still branches on `several` (`useEveryUsage().length > 1`):

- **One backend:** `UsageSection label={null}`, as today. That's the `<h1>`, subtitle and Refresh, `Suggestion`,
  `Limits`, `Others` and `Tips`, in that order.
- **Several backends:** `<h1>Usage</h1>`, then `Suggestions`, then one machine section per backend, then `AllTips`.
  A machine section is today's `<section aria-label={label}>` in its `BackendScope rows`. It now holds only the `<h2>`
  machine name, subtitle and Refresh, `Limits` and `Others`. It gets a prop that leaves `Suggestion` and `Tips` out, or
  the several-backends path gets its own small component. The builder picks whichever reads better. Either way the
  Refresh, busy and clock logic stays in one place.

### Suggested subscription, several backends

`Suggestions` is one `Panel aria-label="Suggested subscription"` with the `<h2>` title. Under it comes one line per
machine that has a suggestion. Each line is a two-column grid: the machine's label in a column `--usage-machine-col`
wide (a new token, `7em`, with a long name wrapping inside it), then its headline in bold. For the none kind, the
reason follows the headline in the same column, in the secondary text color. A rule separates each line from the one
before. Each line sits in its machine's `BackendScope rows`.

- **Which machines get a line:** those whose `suggestSubscription(usage, now)` isn't null. A machine that's still
  reading, or compares fewer than two subscriptions, gets no line. When no machine has a suggestion, the part isn't
  drawn. That matches how one backend works today.
- **Its clock:** one `useCountdownNow` over every machine's `clockResets(usage)`. A line still changes on the second a
  reset passes, as the single panel does today.
- **On the phone:** a line stacks into one column, the machine's name above its headline.

With one backend, `Suggestion` keeps its panel and drops the age line. It drops the reason line too, except for the
none kind, which keeps it under the headline as today.

### What's contributing to your usage?, several backends

`AllTips` is one `Panel aria-label="What's contributing to your usage?"` with the `<h2>` title. Under it, each
machine's block sits in its `BackendScope rows`, with a rule between blocks. A block has a head row: the machine's name
as an `<h3>`, then that machine's parsed-tips note ("Approximate · sessions on this machine only · shares overlap") as a
panel note. Below the head is today's body for that machine: the spinner and skeletons while reading, "No tips have
been read since the hive started.", the raw block, or the periods. The body greys (`data-stale`) when that machine's
read failed. A block isn't a named region, so each machine's name still names exactly one region, its usage section.

`Tips` splits into its body and its panel, so the single panel and `AllTips` use the same body. Under `AllTips`, a
period's name drops from `<h3>` to `<h4>` so headings stay in order. `Period` takes the level.

### Spacing

Everything below is in `Usage.module.css`, using existing space tokens. The left column is today's value, which moves
into the `@media (max-width: 40rem)` block. The phone already uses `--space-5` for `.main`'s gap.

The phone block must come after every rule it overrides. A rule outside it has the same specificity, so a later one
wins. Today the block sits before the `.account`, `.subscriptions`, `.subscription`, `.subscription + .subscription`
and `.section` rules, which would give the phone the tight values. So the block moves to the end of
`Usage.module.css`, after every base rule, the new ones included.

| Where | Today, and on the phone | New base |
| --- | --- | --- |
| `.main` gap | `--space-6` | `--space-5` |
| `.main` padding | `--space-8` all round | `--space-7` top and bottom, `--space-8` sides |
| Usage's panel padding (the class passed to `Panel`) | `--space-6` (Panel's own) | `--space-5` top and bottom, `--space-6` sides |
| `.panelTitle` and `.panelHead` bottom margin | `--space-5` | `--space-3` |
| `.account` margin | minus `--space-2` top, `--space-5` bottom | minus `--space-1` top, `--space-4` bottom |
| `.limits` | flex column, gap `--space-7` | the grid above, gap `--space-6` rows, `--space-8` columns |
| `.limit` gap | `--space-2` | `--space-1` |
| `.subscriptions` gap, and `.subscription + .subscription` top padding | `--space-8` | `--space-5` |
| `.subscription` gap | `--space-5` | `--space-3` |
| `.section` gap | `--space-6` | `--space-5` |
| `.periods` gap | `--space-8` | `--space-7` |
| `.period` gap | `--space-4` | `--space-3` |
| `.tips` gap | `--space-4` | `--space-2` |

`.limit` gets `min-width: 0` so a long window name can't widen its grid column, and `.limitPercent` gets
`white-space: nowrap`. The machine `<h2>`, the subtitle row, the error line and the tips' inner layout keep their
looks.

### Docs

`docs/CONCEPT.md`'s Usage bullet (The Page) gets the new order and layout. With more than one backend, the page opens
with one Suggested subscription part with a line per machine, then a section per machine, each with its Refresh, Plan
limits and Other subscriptions, then one "What's contributing to your usage?" part with each machine's tips under its
name. A subscription's windows sit side by side on a wide window. The Suggested subscription sentence says it names
the subscription, which is still true. No reason sentence needs removing.

## Open questions

- **Q:** Should the dropped reason live on as a tooltip (`title`) on the headline? **Default:** no. The person asked
  for it gone, and the other subscriptions' own lines already show their usage and age.
- **Q:** With several backends, should a machine with nothing to suggest get a line, such as "Nothing to compare
  yet"? **Default:** no. It gets no line, as one backend shows no panel today, and the part is left out when no
  machine has a suggestion.

## Alternatives considered

- **A `min-width: 40.0625rem` block for the Mac's values,** as the mockup did. Rejected: DESIGN-PRINCIPLES keeps one
  phone breakpoint, written as `max-width: 40rem`, with phone values overriding the base.
- **Tighten `Panel` itself.** Rejected: every page's panels would change, which is out of this card's scope.
- **A fixed `repeat(3, 1fr)`.** Rejected: a narrow Mac window would squeeze three bars below a readable width, where
  `auto-fill` drops to two, then one.
- **Fold each machine's tips into a disclosure, in place.** Rejected in Refine: the person chose the three-part order.
- **Headline only for every kind, "No subscription has room right now" included.** Rejected by the person: it would
  leave no word on when a subscription frees up.
- **The free-up time folded into the none headline.** Rejected by the person: it changes `suggestionWords` and its
  tests, where keeping the reason line for that one kind doesn't.

## Implementation strategy

*Not part of the design: a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** The change is one page on one code path: `pages/Usage.tsx`, `Usage.module.css`, two
  tokens in `tokens.css`, `Usage.test.tsx` (the Suggested tests that checked the reason move to headline checks, but the none kind's,
  plus several-backends order checks), and CONCEPT's Usage bullet. The spec settles every value, so there's nothing
  to interpret that needs Opus, and no chunk that would stand alone.
