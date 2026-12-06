# Refresh usage now

The hive reads the plan's usage only at startup, every 5 minutes (every minute while the limit holds) and shortly
after turns end. After you switch account with `/logout` and `/login`, or after a read fails, the Usage page can show
the old subscription's numbers, or "unavailable", for up to 5 minutes, and nothing lets you ask for a fresh read. This
adds a **Refresh** button to the Usage page, right after "Read from Claude Code's /usage, updated N ago". It calls a new
route that runs `UsageService.read()`, the same read the timer runs. When a read is already running, it waits for that
one to end, then starts its own, so the answer always comes from after the press. So a refresh is an ordinary read in
every way: it's stored, it may lift the limit hold, and the next automatic read is counted from it.

## Outcome

**What you get:**

- A Refresh button on the Usage page, beside "updated N ago", that reads `/usage` at once. It's there in every state,
  a failed read included, so it's also the "Try again now" an earlier card left out.
- While the read runs, the button is greyed and says "Reading…". When the read ends, the Usage page and the header's
  meter on every open page show the new numbers.
- After an account switch, one press names the new subscription under Plan limits, and the old one moves to Other
  subscriptions.

**How to verify:**

- Open the Usage page in two tabs and press Refresh in one. The button turns into a greyed "Reading…" for a few
  seconds. Then both tabs say "updated just now", and both headers' meters show the same numbers as the page.
- In a terminal, `/logout` and `/login` to another subscription, then press Refresh once. Plan limits names the new
  subscription, with its windows, and the old one is listed under Other subscriptions.
- Turn the network off and wait for a read to fail. The Refresh button is still there, after the subtitle, and the red
  "Tries again in …" line shows below. Turn the network back on and press Refresh: the red line goes away and the
  numbers are no longer greyed.
- Start a test hive with `fixed-usage.json` beside its database: the Usage page has no Refresh button.

## Key decisions

- **A refresh is `UsageService.read()`, started after the press** (extends). `read()` already clears the timer,
  stores the signed-in subscription's windows, hands an `ok` read to the limit hold, and schedules the next read from
  its own result. A new `refresh()` adds one step in front of it. With a read in flight, it waits for that read to end,
  then reads, so a press right after an account switch never gets a read that started before it. Presses during the
  wait share the one follow-up read. This differs from the brief's "joins that read", but still never runs two reads
  at once.
- **`POST /api/usage/refresh` answers once the read is applied** (extends). Retry all and Forget answer at once. This
  route waits for the read, up to its 30 s deadline, or up to twice that when it first waits for a read in flight. So
  the button's "Reading…" lasts exactly as long as the request.
  The numbers still arrive through `usage.updated`, which goes out just before the answer, as they do after Retry all.
- **"Reading…" is the pressing page's own state, plus the startup read** (new). No event says a read has started
  (left out by the brief). So only the page that pressed shows "Reading…". Another page shows Refresh, and a press
  there waits for that read, then reads again. `status: "reading"`, which every page knows, greys the button everywhere until the first
  read ends.
- **Reverses the retry countdown's "no Try again now"** (diverges). `2026-12-01-usage-retry-countdown` left out a
  Try again now button. The Refresh is that button on a failed read. A press that fails follows the ordinary retry
  rule: after a failed read, the next try is the 5-minute tick.
- **The countdown says "Trying again…" while this page's refresh runs** (extends). It's the error line's existing
  words for a read under way. Without them, the line would still count down to the old retry time beside a greyed
  "Reading…".
- **No Refresh in fixed mode** (reuses). The page hides the button whenever `fixedFrom` is set. The route still answers
  the file as it stands, since `read()` reads nothing in fixed mode.
- **The button reuses the Forget and Retry all pattern** (reuses). A compact secondary `Button`, `disabled` while
  busy, a `busyRef` so a double click sends one request, and a failed request swallowed: `usage.updated` brings the
  state.

## Goals

- One press reads `/usage` now, from any state the Usage page can be in.
- A refresh behaves exactly as a read the hive started itself, so there's one set of rules for reads.
- A press always gets a read that started after it.
- Never two reads at once.

## Non-goals

- A Refresh in the header or in the phone's ☰ sheet.
- Changing when the hive reads by itself: startup, every 5 minutes, every minute under the limit, and after turns.
- Noticing an account switch by itself, or switching account automatically.
- Refreshing other subscriptions' stored usage: only the signed-in one can be read.
- Telling other open pages that a read has started.

## Design

### The refresh

In `usage/index.ts`, a new `UsageService.refresh()`, beside `read()`:

```ts
/** Refresh on the Usage page: a read that starts after the press. With a read in flight, wait for it, then read. */
refresh(): Promise<UsageInfo> {
  if (this.fixed) return Promise.resolve(this.info());
  if (!this.inFlight) return this.read();
  this.followUp ??= this.inFlight.then(() => {
    this.followUp = null;
    return this.read();
  });
  return this.followUp;
}
```

- **Presses during the wait share one follow-up read** (`followUp`), so three presses on a busy hive still make one
  extra read.
- **A press while the follow-up itself runs** waits for it and reads again, since that read may have started before
  that press too.
- **If another read starts first** in the moment between the two (a turn ending, say), `read()` joins it. That read
  also started after the press, so the promise holds.
- **The timer and `afterTurn` don't change.** They still call `read()` and join whatever is in flight.

In `routes/api.ts`, next to Retry all:

```ts
// Refresh on the Usage page: a read that starts after the press. Answers once it's applied.
r.post("/usage/refresh", route(() => usage.refresh()));
```

`read()` never rejects: a source error becomes a failed read. So the route always answers `200` with the `UsageInfo`.
A failed read is a `status: "failed"` in the body, not an HTTP error. `api/client.ts` gets
`refreshUsage: () => request<UsageInfo>("POST", "/usage/refresh")`.

### What the read does, unchanged

Everything below already happens in `UsageService.read()` and `apply()`. The spec lists it because the brief asks for
each item:

- **The timer.** `read()` clears the timer and `apply()` schedules the next read: 5 minutes out, every minute under the
  hold, or 30 s after a failure that follows a read that didn't fail. A refresh that fails right after a failed read
  puts the next try at the 5-minute tick. The countdown then reads "Tries again in 5m 00s", even if it said 20 s
  before the press.
- **Stored windows.** An `ok` read with an organization is stored under it. The held windows follow the signed-in
  subscription, so the old one shows under Other subscriptions.
- **The limit hold.** The hold gets the read's windows and lifts by its own rules: the matching window is below 100%,
  or its reset has moved. A read lifts a given reset only once, and a hold with no reset known at most once every
  15 minutes. Retry all still lifts it whatever a read says.
- **Turns.** The refresh covers every turn that ended before it started (`turnDue` is cleared), as any read does.

### The button

In `pages/Usage.tsx`, the subtitle becomes a row: the existing `<p className={styles.subtitle}>`, then the button.

- **Shown** unless `usage.fixedFrom` is set. With `fixedFrom`, the subtitle stays as it is today, with no row.
- **Label and state.** Let `reading = busy || usage.status === "reading"`. It shows "Refresh" with the tooltip "Read
  Claude Code's /usage now. The hive also reads it every 5 minutes.", or, while `reading`, "Reading…", disabled,
  with the tooltip "Reading Claude Code's /usage…".
- **Press.** As Forget does: return if `busyRef` is set, set it and `busy`, `await api.refreshUsage()`, ignore an
  error, then clear both. The page doesn't apply the answer itself: `UsageProvider` takes the same state from
  `usage.updated`, and reloads on reconnect if the stream was down.
- **Layout.** `.subtitleRow` is a wrapping flex row (`align-items: center`, gap `--space-2` by `--space-3`) and takes
  over the subtitle's `margin-top`. The button sits right after the words, not at the far right, and wraps under them
  when the line is too narrow, as it is on a phone. There the page's existing 40rem rule makes every compact button
  `--target-min` tall. No new tokens.

### The countdown while this page reads

`Limits` gets the page's `busy`. While `busy` and `status === "failed"`, the text after the error sentence is
"Trying again…" in place of `retryText(retryAt(usage), now)`. It stays outside the `role="alert"` span, as today. The
header's "Usage unavailable" tooltip doesn't know about the press, and goes on counting to the old time until the read
ends. That's the same gap `afterTurn` already has (see the retry countdown's changelog entry).

### Docs

- `CONCEPT.md`, The Page, Usage: the read times gain "and when you press Refresh on the Usage page, which first waits
  for a read under way".
- `docs/architecture/api.md`: a row for `POST /api/usage/refresh`.
- The changelog entry cites `2026-12-01-usage-retry-countdown`, whose Try again now non-goal this reverses.

## Open questions

- **Q:** Should the button keep keyboard focus while it reads, with `aria-disabled` in place of `disabled`?
  **Default:** no. Use `disabled`, as Forget and Retry all do. Focus can drop to the page while it reads, as it does
  on those buttons today.
- **Q:** Should a refresh that fails right after a failed read keep the 30 s retry, instead of the 5-minute tick?
  **Default:** no. The brief says a refresh counts as an ordinary read and fails as any read does. You can press again
  whenever you like.

## Alternatives considered

- **A route that answers at once, with "Reading…" ending on the next `usage.updated`.** A hold change or another
  page's Forget also sends `usage.updated`, and would end "Reading…" while the read still runs. Waiting on the request
  ties the button to this read alone.
- **Joining a read already running, as the brief had it**, with the Outcome softened to "one press usually does it",
  or with the page pressing again by itself when the answer's read predates the press. The person chose the wait,
  so that one press after a switch always shows the new subscription.
- **A `usage.reading` event, so every page greys the button.** The brief left this out. A press on another page still
  never starts a second read at once, so the only cost is that the other page's button doesn't look busy.
- **A Refresh beside the header's meter or in ☰'s sheet.** Left out by the brief. Switching account and reading why a
  read failed both happen on the Usage page.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** `UsageService.refresh()`, one route line and a client call, then `pages/Usage.tsx`,
  its CSS module, their tests and the docs. The page depends on the route's answer timing, the service change is a
  dozen lines whose shape the spec settles, and every decision is made here, so there's no chunk worth handing off.
