# Two units in every reset countdown

Once a usage window's reset is a day or more away, both countdowns cut the time left down to whole days. On Sunday
afternoon the weekly reset on Tuesday at 13:00 reads `· 1d` in the header and "in 1 day" on the Usage page, when it's
nearly 48 hours away. This card makes every countdown show the two largest units, rounded down, with the second always
there and padded to two digits: `1d 23h`, `4h 00m`, `12m 05s`, `45s`. The header and the Usage page share one
formatter and one short form, and under an hour the seconds tick live. It's all frontend, in
`components/usageTime.ts` and its two callers. The look is the approved mockup,
`docs/mockups/the-reset-time-for-week-d945a2/index.html`.

## Outcome

**What you get:**

- **Two units in every countdown,** in the header and on the Usage page: `· 1d 23h` in the header and
  "Resets Tue 1 Dec at 13:00 · in 1d 23h" on the page for the Sunday-afternoon case, `4h 00m` on the hour, `12m 05s`
  under an hour, `45s` under a minute.
- **Live seconds under an hour.** Both views count the seconds down every second while a countdown is under an hour,
  and go back to every 30 s once nothing is.
- **Everything else as today:** a passed reset reads `now` in the header and "Resetting now" on the page, the
  tooltip, the screen-reader label and the clock times don't change, and the header stays one row from 1,409px.

**How to verify:**

- With the weekly reset 47½ hours away, the header's Week reads `· 1d 23h` and the Usage page's Current week
  line ends "· in 1d 23h". For every window, the page's text after "· in " is the header's countdown, character for
  character.
- With `/api/usage` mocked in the browser so the session resets 12 minutes out, the header and the page both go
  `12m 05s`, `12m 04s`, … together, once a second without a reload, never skipping or repeating a second. With it 4 hours and 30 seconds out, both read `4h 00m`.
- With a reset 20 seconds out, both count `20s` down to `1s`, then read `now` and "Resetting now".
- At a 1,409px window, with the session 59 minutes and the week 23 hours 59 minutes away, the header is one row. At
  1,408px the countdowns are gone, as today.

## Key decisions

- **One formatter, one form, for both views** (extends). `untilText` and the `timeLeft` breakdown go. A private
  `timeLeftText(ms)` in `usageTime.ts` gives the two-unit text, `countdownText` returns it, and `resetText` writes
  `in ${it}` after the date. Today the two only share numbers ("4h 41m" beside "in 4 h 41 min"). Now the page's
  countdown is the header's string, so they can't drift apart.
- **The two largest units, floored, the second padded** (diverges). It replaces the earlier spec's form
  (`docs/specs/2026-11-29-reset-times-in-the-header-s-usage-meter.md`): whole days beyond a day, the minutes dropped
  on the hour (`4h`), and `<1m`. The first unit is never padded (`4h 00m`, not `04h 00m`). Padding the second keeps
  each countdown's width steady while it ticks.
- **The Usage page takes the header's short form** (diverges). "in 4 h 41 min", "in 6 days" and "in under a minute"
  become "in 4h 41m", "in 6d 04h" and "in 45s". Chosen in Refine: one form is easier to compare at a glance, and the
  date and clock time in front of it already read as a sentence.
- **A clock that ticks every second only when a countdown needs it, on the second** (extends). A new
  `useCountdownNow(resetsAt)` replaces `useNow(30_000)` at both call sites. It ticks every second while any reset
  it's given is under 61 minutes away and not passed, and every 30 s otherwise. Each live tick is a `setTimeout` set
  for just after the next whole second, not a `setInterval`. So the header and the Usage page, each with its own
  hook, flip together, and no second is skipped or shown twice. `useNow` has no callers left and goes.
- **Under a second left counts as passed** (extends). The countdown is `now` / "Resetting now" once the whole
  seconds left reach 0, so a floored `0s` never shows for the last moment.
- **The 88rem breakpoint stays** (reuses). The widest new countdowns, `23h 59m` and `59m 59s`, are 7 characters, as
  today's widest. The earlier measurement already budgeted `· 23h 59m` in both slots, and the mockup was checked at
  1,409px with about 190px to spare.
- **Tooltip, `aria-label` and clock times stay as they are** (reuses). The countdown stays visual only, as the
  brief scopes it.

## Goals

- A countdown that never understates the wait by most of a unit: always one unit finer than the largest.
- The header and the Usage page say the same thing in the same words.
- Seconds that move when seconds matter, without re-rendering every second all day.

## Non-goals

- The reset's date and clock time ("Resets Tue 1 Dec at 13:00"), and the tooltip's "resets today 18:00".
- A countdown in the screen-reader label.
- How or how often usage is read, the colours, and the breakpoint.
- Other relative times: "Updated 2 min ago", "Tries again in 5 min".

## Design

### The countdown text

`timeLeftText(ms)` in `components/usageTime.ts` floors the time left to whole seconds, then:

| Time left | Header (`countdownText`) | Usage page (`resetText`) |
| --- | --- | --- |
| `resetsAt` null or unparseable | no countdown (`null`), as today | "Reset time unknown", as today |
| under a second, or passed | `now` | "Resetting now" |
| under a minute | `45s` | "Resets today at 18:00 · in 45s" |
| under an hour | `12m 05s` | "Resets today at 18:00 · in 12m 05s" |
| under a day | `20h 05m`, `4h 00m` | "Resets tomorrow at 03:00 · in 20h 05m" |
| a day or more | `1d 23h`, `6d 04h` | "Resets Tue 1 Dec at 13:00 · in 1d 23h" |

Units are elapsed time, as today: a day is 24 hours, worked out from milliseconds, not from calendar dates. The
date and clock part of `resetText` and all of `resetShort` are unchanged. The header keeps its `·` inside
`.reset`, and `UsageMeter.module.css` keeps its `tabular-nums` on it, so the meter doesn't jitter as seconds tick.

### The clock

```ts
export function useCountdownNow(resetsAt: (string | null)[]): number {
  const [now, setNow] = useState(() => Date.now());
  const live = resetsAt.some((iso) => {
    const left = iso ? Date.parse(iso) - now : NaN;
    return left > 0 && left < LIVE_MS; // 61 min; NaN is never live
  });
  useEffect(() => {
    // Live: just after the whole second that follows the rendered `now`, so every countdown on the page flips
    // together and none skips a second. A `now` already past that point ticks at once.
    const wait = live ? Math.max(0, Math.floor((now - 5) / 1000) * 1000 + 1005 - Date.now()) : 30_000;
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [live, now]);
  return now;
}
```

- **Ticks on the second.** Each new `now` schedules the next tick, so the timeouts chain. A live tick lands a few
  milliseconds after a whole second of the wall clock. Two hooks on one page (the header's and the Usage page's)
  land on the same second and floor to the same countdown. A timer is only ever late, never early, so a tick can't
  slip back across the boundary and show a second twice. The wait is timed from the `now` the countdowns were drawn
  with, not from when the effect runs, so a slow render, or a clock that goes live with a `now` up to 30 s old,
  ticks at once instead of a second late and skipping one.
- **Reset times are rounded to the whole second** before the time left is worked out. The server's `resetsAt`
  carries milliseconds (`09:59:59.731Z`), and the rounding makes every countdown change exactly on a whole second,
  just before the tick that shows it. It moves `now` and "Resetting now" by under half a second, which nobody sees.
- **The extra minute** in `LIVE_MS` means the clock is already ticking by the second when a countdown drops under
  an hour, instead of catching up at the next 30 s tick. Above that, a countdown can be up to 30 s behind, as today.
- **`UsageMeter`** gives it every window's `resetsAt`, in every status, exactly as the Usage page does, though it
  shows countdowns only for the session and the week, and none in its failed, reading and no-limits notes. With the
  same input, the two clocks switch between 30 s and second ticks at the same moment and stay in phase: a Fable week
  under an hour, or a failed read that keeps the last windows, ticks the header too. The hook is called before the
  early returns, as `useNow` is today. Below 1,408px the countdowns are hidden by CSS but the clock still ticks; one small re-render a
  second for at most an hour isn't worth coupling the hook to the breakpoint.
- **The Usage page** gives it every listed window's `resetsAt`, in every status, since a failed read still shows
  the last windows' reset lines. Its one `now` also drives "updated N min ago" and "Tries again in 30 s", which
  then count by the second too while a countdown is live. That's harmless, and they read better for it.
- The 5-hour session window is under an hour for one hour in five, so the header ticks every second about a fifth of
  the time. The last hour of the week, and of any other window, adds one more.

### Docs

CONCEPT.md says only "how long until each resets", and ARCHITECTURE.md doesn't give the format, so neither changes.
The usage-status spec's "relative times re-render every 30 s while shown" is no longer true for a countdown under an
hour. The changelog entry cites `usage-meter-countdowns`, whose "whole days beyond it" this replaces.

## Open questions

- **Q:** Should the Usage page's reset line get `tabular-nums`, so the ticking seconds don't nudge its last
  characters? **Default:** no. The mockup was approved without it, only the end of a left-aligned line moves, and
  tabular digits would also change how the date and clock time look.
- **Q:** At exactly a whole unit, is `4h 00m` right, or should it drop to `4h`? **Default:** `4h 00m`. The brief
  says the second unit is always shown, and it keeps the width steady.

## Alternatives considered

- **A decimal** ("in 1.9 days", `1.9d`), as the idea first suggested. Refine chose two units: a tenth of a day is
  2.4 hours, which nobody reads at a glance.
- **Ticking every second all the time.** Simpler, but it re-renders the header on every view, all day, for a text
  that changes once a minute or once an hour. The live check is two lines.
- **Scheduling each tick for the moment the text next changes** (a `setTimeout` to the next minute or hour
  boundary). Exact, but more code to get right. 30 s behind above an hour is what the meter has always had. Under an
  hour the ticks do land on the second, which is the simple case of it.
- **One shared clock** (a module-level ticker that every countdown subscribes to), suggested by the review. It keeps
  the header and the page in step, but on its own it still skips a second now and then. Aligned ticks fix both.
- **Accepting up to a second's mismatch** between the header and the page, suggested by the review. It breaks "the
  same thing in the same words" just when the seconds tick.
- **Keeping the page's long form** ("in 1 day 23 h"). The person chose the short form in Refine.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5** (the hive's developer, doing it itself). Three source files on one path
  (`usageTime.ts`, `UsageMeter.tsx`, `pages/Usage.tsx`), their tests and a changelog entry. Every decision is
  settled here, and briefing a Sonnet subagent would cost about what it saves.

## Amendments

- 2026-11-29: The clock sketch times the live wait from the rendered `now`, and "Ticks on the second" says why. It brings the spec in line with the code-wrong ruling that stops a second being skipped when a clock starts ticking by the second.
- 2026-11-29: The header's clock gets every window's reset in every status, as the Usage page's does, and the line on how often the header ticks counts every window. It brings the spec in line with the two code-wrong rulings that keep the header's and the page's clocks in phase.
