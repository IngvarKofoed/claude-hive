# Usage retry counts down

When a plan-usage read fails, the Usage page says "Claude Code couldn't fetch the plan usage. Tries again in 9 s.",
but the number only moves when the page's clock ticks: every second while a plan window resets within the hour, every
30 s otherwise. So "9 s" sits still and then jumps, and you can't tell whether the hive is about to try again. This
card makes "Tries again in …" count down every second, in the same form as the reset countdowns ("4m 59s" … "9s"),
and say "Trying again…" once it reaches zero, until the new read arrives. It's all frontend: the page already has
`nextReadAt`, and the countdown clock both views share takes it as one more time to tick towards. The header meter's
"Usage unavailable" tooltip says the same words from the same clock.

## Outcome

**What you get:**

- **A retry countdown that moves.** While a read has failed, the Usage page's error line ends with "Tries again in
  4m 59s." down to "Tries again in 1s.", changing every second, whenever the plan windows reset.
- **The same form as the reset countdowns,** changing on the same second as them.
- **"Trying again…" at zero,** until the new read arrives. Then the line goes and the new numbers show, or the
  countdown starts again from the next wait.
- **The header's "Usage unavailable" tooltip** says the same words from the same clock. With no failed read, the page
  and the meter look and tick as they do today.

**How to verify:**

- Turn the Mac's network off and wait for a read to fail (at most 5 minutes, or sooner after a session's turn ends).
  The Usage page shows the error, then "Tries again in 29s.", and the number goes down by one every second, also when
  no plan window resets within the hour. A reset countdown under an hour on the same page changes on the same second.
- Leave it at zero. The line ends "Trying again…" and stays so until the read's answer: with the network still off,
  a new countdown starts from about "Tries again in 4m 59s."; with the network back on, the line goes and the numbers
  are no longer greyed.
- Hover the header's "Usage unavailable" while the read has failed. The tooltip ends with the same "Tries again in …"
  or "Trying again…" as the Usage page; hovering again a few seconds later shows a smaller number.
- With VoiceOver on, the error is read once when it appears, and the countdown isn't read out as it changes.
- With a good read, the Usage page and the header look and tick exactly as before.

## Key decisions

- **The reset countdowns' format** (reuses). The retry text uses `countdownText` in `components/usageTime.ts`, the
  same function behind the header's `· 4h 41m` and the page's "· in 4h 41m". So it reads "4m 59s", "59s", "9s",
  and rounds `nextReadAt` to the whole second as it rounds a reset, so both change on the same tick.
  `nextReadText` ("in 30 s", "in 5 min") is deleted; nothing else uses it.
- **One retry sentence for both views** (extends). A new `retryText(retryAt, now)` in `usageTime.ts` returns
  `"Tries again in 4m 59s."`, `"Trying again…"` or `""`. The Usage page and the meter's tooltip both append it after
  `errorSentence`, so they can't drift. The tooltip loses its "The hive" ("The hive tries again in 30 s.").
- **The retry time joins the shared clock** (extends). `useCountdownNow(resetsAt, retryAt)` gets a second argument.
  Both callers pass the same `retryAt(usage)`: `nextReadAt` while the read has failed, else null. A `retryAt` in the
  future makes the clock tick every second, just as a reset under an hour does. So the page and the meter still switch
  to second ticks at the same moment and stay in phase, which is why `UsageMeter` already feeds its clock windows it
  doesn't show.
- **A new retry time reads the clock afresh** (new). When `retryAt` changes to a new time, the hook takes `Date.now()`
  before that render paints. Otherwise the first frame of a new countdown is worked out from a `now` up to 30 s old
  ("59s", then "29s" a frame later). Today's reset countdowns live with that catch-up tick; a retry countdown appears
  exactly when the read fails, where the jump would show. A `retryAt` that is null, or turns null, does nothing new.
- **"Trying again…" from the time alone** (reuses). Once `retryAt` has passed and no new state has come, the read is
  under way or about to be. The page says so until `usage.updated` brings the read. No backend change, and no
  extra ticks while it waits: the clock goes back to whatever the windows ask for.
- **The countdown sits outside the alert** (diverges). The error line is `role="alert"`, which is assertive and
  atomic: a text that changes every second inside it would be read out every second. The alert keeps the error
  sentence; the retry text follows it in the same paragraph, outside the live region. Today it's inside.

## Goals

- See the retry coming: a number that moves every second, down to the moment the hive reads again.
- Use one time form across the Usage page and the header, for resets and retries alike.
- Change nothing, tick for tick, while no read has failed.

## Non-goals

- A "Try again now" button.
- Changing when the backend reads: 30 s after the first failure, then the 5-minute tick (or every minute while the
  limit hold stands).
- A backend signal for when a read starts.
- The usage-limit line's "resets 15:50" and the reset countdowns, which already tick.
- A tooltip that redraws while it's open (see Open questions).

## Design

### The retry text

In `components/usageTime.ts`:

```ts
/** When the next read runs, while the read has failed: the clock's and the retry text's input. */
export const retryAt = (usage: UsageInfo) => (usage.status === "failed" ? usage.nextReadAt : null);

/** "Tries again in 4m 59s." down to "Tries again in 1s.", then "Trying again…"; "" for no or an unreadable time. */
export function retryText(iso: string | null, nowMs: number): string
```

`retryText` is `countdownText(iso, nowMs)` with words around it: null gives `""`, `"now"` gives `"Trying again…"`,
anything else `Tries again in ${text}.`. With `"Trying again…"` the sentence has no full stop of its own.

- **Usage page** (`pages/Usage.tsx`, `Limits`): `<p className={styles.error}>` holds
  `<span role="alert">{errorSentence(error)}</span>` and then, when `retryText` isn't empty, a space and the retry text
  in a plain span. It reads as one line, as today: "Claude Code couldn't fetch the plan usage. Tries again in 29s."
- **Header meter** (`components/UsageMeter.tsx`, the `failed` branch): the `title` is
  `Usage unavailable: ${errorSentence(error)} ${retry}` when there's a retry text, else as today without it. The
  `aria-label` stays "Usage unavailable".

### The clock

`useCountdownNow(resetsAt: (string | null)[], retryAt: string | null = null)`:

- **Live:** the existing check, with `retryAt` added to the times it looks at. A `retryAt` up to 5 minutes out is
  always under the 61-minute line, so the clock ticks every second until it passes. The ticks land as today, 5 ms
  after each whole second, and the retry flips on the same tick as every reset countdown on the page.
- **A new retry time:** the hook keeps the `retryAt` it last saw. When the new one differs and isn't null, it sets
  `now` to `Date.now()` before paint (React's "adjust state while rendering", or a layout effect), then carries on.
  That covers both ways a countdown appears: a first failure, when the clock may be on its 30 s tick, and a failed
  retry after "Trying again…", when it may be too.
- **Passed:** a passed `retryAt` isn't live, so while "Trying again…" shows, the clock ticks as the windows say. The
  text doesn't change until new state arrives, and new state brings a new `retryAt` or none.

`Usage` and `UsageMeter` both call `useCountdownNow(usage.windows.map((w) => w.resetsAt), retryAt(usage))`. The
meter's comment about feeding its clock the same input as the page grows to name the retry time.

### What the page can't see

The countdown aims at the read the backend has scheduled. Two things start a read sooner without telling the page,
and neither is changed here:

- **A session turn ends** and `UsageService.afterTurn` reads at once, or pulls the timer forward. `scheduleAt` updates
  `nextReadAt` without sending `usage.updated`. The page keeps counting to the old time, and the read's answer arrives
  before it gets there: the line goes, or a new countdown starts.
- **A read takes up to 30 s** (`USAGE_TIMEOUT_MS`), so "Trying again…" can stand that long before the error comes
  back.

If the event stream is down at zero, "Trying again…" stays until it reconnects and `useStreamOpen` loads the usage.

## Open questions

- **Q:** The meter's tooltip is the browser's own `title`. Browsers don't redraw a tooltip that's already open, so a
  hover shows the count as it was when the tooltip appeared, and hovering again shows the current one. Build a tooltip
  that redraws? **Default:** no. Every tooltip in the header is a `title`, and the Usage page, one click away, is where
  the countdown moves.
- **Q:** Should a screen reader hear "Trying again…" or the new countdown? **Default:** no. The error is announced when
  it appears, as today; the countdown and "Trying again…" are on the page for anyone who reads it.

## Alternatives considered

- **A separate one-second timer for the retry line.** It would tick out of phase with the reset countdowns and the
  meter, which the shared clock exists to prevent.
- **Keeping "in 30 s" / "in 5 min" and only ticking it.** "5 min" would sit still for a minute; the brief chose the
  reset countdowns' form.
- **A backend `retrying` status sent when a read starts.** Exact, but it changes the service and its event, which the
  brief kept out. The time alone is right except after a turn end, where the answer comes before zero anyway.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Three source files on one path (`usageTime.ts`, `Usage.tsx`, `UsageMeter.tsx`) and
  their tests; the hook change and the two callers depend on each other, and none of it needs a judgment call the
  spec doesn't already make.
