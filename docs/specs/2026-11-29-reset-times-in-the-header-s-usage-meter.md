# Reset times in the header's usage meter

The header's usage meter (`docs/specs/2026-11-29-usage-status.md`) shows how much of the session and the week is
used, but when each resets is only in its tooltip and on the Usage page. This card adds a short countdown after each
percentage, `Session ▬ 16% · 4h 41m` and `Week ▬ 2% · 6d`, on every view, with no hover needed. It's all frontend:
the meter already has each window's `resetsAt` and a clock that re-renders it every 30 s. The countdown uses the same
arithmetic as the Usage page's "in 4 h 41 min", so the two never disagree. A media query takes the countdowns out
first when the window gets narrow.

## Outcome

**What you get:**

- **A countdown after each percentage** in the header meter, on every view: `Session ▬ 16% · 4h 41m`,
  `Week ▬ 2% · 6d`. Hours and minutes under a day, whole days beyond it.
- **It stays current without a reload.** It counts down while the page is open, and follows every usage read as the
  percentages do.
- **Nothing made up.** A window with no known reset time shows its percentage and no countdown.
- **Countdowns go first on a narrow window.** Below 1,408px they drop out, and the percentages, bars and tooltip stay.
  The tooltip's clock times and the Usage page are as they are today.

**How to verify:**

- Open the board in a window at least 1,440px wide. The header shows both countdowns. They match the Usage page's
  "in 4 h 41 min" and "in 6 days" for Current session and Current week (all models).
- Leave the board open for a few minutes. The session countdown goes down without a reload.
- Narrow the window below 1,408px. Both countdowns go, while the percentages, the bars and the tooltip stay, and
  nothing else in the header changes. Widen it again, and they come back.
- With `/api/usage` mocked in the browser to send a window with `resetsAt: null`, that window shows its percentage
  and no countdown, and no stray "·".

## Key decisions

- **One countdown arithmetic for the header and the Usage page** (extends). A new `countdownText(iso, nowMs)` in
  `components/usageTime.ts` formats the time left. It shares the breakdown into days, hours and minutes with the
  existing `untilText`, which the Usage page's `resetText` uses. Both floor alike, so the header's `6d` is the
  page's "in 6 days" and never "7d" beside it. `untilText`'s own output doesn't change.
- **The meter's existing 30 s clock drives it** (reuses). `UsageMeter` already calls `useNow(30_000)` for the
  tooltip's "Updated N min ago". The countdown reads the same `now`, so there's no new timer. It shows minutes, so it
  is never more than 30 s behind. How and how often usage is read doesn't change.
- **Only a known reset gets a countdown** (reuses the server's data as sent). A `resetsAt` that's null or doesn't
  parse gives no countdown and no separator. A reset that has passed before the next read shows `now`, as the Usage
  page says "Resetting now".
- **Hidden below 1,408px by a viewport media query** (reuses the `@media (max-width: 60rem)` pattern in
  `Chat.module.css` and four other modules). `UsageMeter.module.css` hides the countdowns at `max-width: 88rem`. It
  can't be a token, since custom properties don't work in media queries, the same reason the existing 60rem
  breakpoints are written out.
- **Narrowness is the window's width, not the Compact switch** (new). The header doesn't know Board's Compact state,
  which lives in `Board` and `localStorage`. On a full-width 13" window (1,440–1,470px), where you'd use Compact,
  the header still has room for the countdowns, so they show.
- **The link's `aria-label` and tooltip stay as they are** (reuses). The tooltip, which is also the link's accessible
  description, already gives both reset times as clock times. The countdown is visual only, so the meter's tests for
  the label and title don't change.

## Goals

- See at a glance, on every view, when the session and the week free up.
- Never show a countdown that isn't backed by a reset time the server sent.
- Keep the header on one row: the countdowns give way before anything else does.

## Non-goals

- Clock times in the header. They stay in the tooltip and on the Usage page.
- Any change to the Usage page.
- More windows in the header, such as the per-model weeks.
- Warnings, notifications or pacing near a limit.
- Any change to how or how often usage is read.

## Design

### The countdown text

`countdownText(iso: string | null, nowMs: number): string | null` in `components/usageTime.ts`:

| Time left | Text |
| --- | --- |
| `iso` is null or doesn't parse | `null`: no countdown |
| 0 or less (the reset has passed, and the next read hasn't come yet) | `now` |
| under a minute | `<1m` |
| under an hour | `41m` |
| under a day | `4h 41m`, or `4h` on the hour |
| a day or more | `6d`, in whole days, rounded down |

The breakdown (whole minutes left, then hours and the remainder, then days) moves into one private helper.
`untilText` and `countdownText` both format from it, so "in 6 days" and `6d` always agree.

### The meter

In `UsageMeter.tsx`, each shown window gets one more span after its `.percent`:

```tsx
{countdown ? <span className={styles.reset}>· {countdown}</span> : null}
```

The "·" is inside the span, so hiding it leaves nothing behind. The `failed`, `reading` and `no-limits` notes are
unchanged, so "Usage unavailable" never shows a countdown.

In `UsageMeter.module.css`, `.reset` uses `--color-text-muted` at the meter's `--text-sm`, with `tabular-nums`, as
the window's `.label` does. It isn't coloured by severity: the percentage already carries the server's severity, and
a second orange or red number would read as a second warning. The window's `gap` sets the space before the "·".

```css
@media (max-width: 88rem) {
  .reset { display: none; }
}
```

### Why 88rem

Measured on the running hive on 2026-11-29, the header's content is about 1,105px wide today. The widest countdowns
come in the week's last day, when both windows count in hours and minutes. The session is a 5-hour window, so its
longest is `· 4h 59m`, beside the week's `· 23h 59m`. That makes the header about 1,229px wide, or 1,236px with
`· 23h 59m` twice. Below its content width the header doesn't overflow sideways. The name, the nav and the version
wrap to two lines, and the header grows to about 100px tall, while the meter stays whole because it doesn't wrap.
So the countdowns have to go above that width, or the name and nav would wrap first.

The rest of the header can be wider too. With those countdowns, a project filter label at its 200px cap
(`--project-filter-max-width`) brings the header to about 1,355px. A `-dirty` version string on top makes it about
1,394px, and a two-digit For you count about 1,400px. 85rem (1,360px) covers the countdowns and a capped filter
label, but not all three together. 88rem (1,408px) covers them all, and a full-width 13" window (1,440–1,470px)
still shows the countdowns.

### Docs

CONCEPT.md, The Page, the Usage bullet: the meter shows "the plan's session and weekly windows, colored as Claude
Code colors them, and how long until each resets". ARCHITECTURE.md doesn't describe the meter's contents, so it
doesn't change.

## Open questions

- **Q:** Should the countdowns also hide whenever Board's Compact switch is on, even if they fit? **Default:** no.
  They follow the window's width only. At a full-width 13" window they fit, and the header would need Board's state
  to do it.
- **Q:** Once a reset has passed and the next read hasn't come yet (up to 5 minutes), show `now` or no countdown?
  **Default:** `now`, as the Usage page's "Resetting now". The next read brings the new window's countdown.

## Alternatives considered

- **Measuring the header in JavaScript** (a `ResizeObserver` that hides the countdowns only when the header would
  wrap). It's exact whatever the filter label or version, but it's a new pattern for layout, and it needs guarding
  against a hide-fit-show loop. A fixed breakpoint with headroom does the job. Rejected.
- **A container query on a meter slot that takes the header's free space.** It's also exact, but it needs
  inline-size containment and a written-out minimum width for the meter, which depends on how the fonts render.
  Rejected as fragile.
- **The Usage page's wording in the header** ("in 4 h 41 min"). It's too long for the header. The brief chose the
  short form.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One component and its helper (`usageTime.ts`, `UsageMeter.tsx`,
  `UsageMeter.module.css`), their tests and one CONCEPT.md line. Every decision is settled here, and none of it
  needs interpreting. There's no chunk worth handing off.
