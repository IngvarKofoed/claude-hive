# Turns that hit the plan's usage limit

Today a turn that hits the plan's 5-hour or weekly limit fails like any other error: each card stops with its own Retry, the limit's text shows twice in its chat, and a committer that hits it lands the card with a fallback message. This happened 15 times in three days, on five cards at once on 29 Nov. With this change, the session runner tells a limit or a passing API failure apart from an ordinary failure by the Agent SDK's own fields. A limit puts the card in a **wait**: it stays ▶ working and off Home, and its turn runs again by itself when the limit lifts. One hive-wide **limit hold** knows which limit is hit and when it resets. It ends at the reset time, when a usage read shows the limit lifted, or on **Retry all**. While the hold stands, it holds back new hands-off turns too. A passing failure (overloaded, unreachable) is tried again three times before the card stops as it does today.

## Outcome

**What you get:**

- A hands-off card whose turn hits the 5-hour or weekly limit no longer stops. It stays ▶ working and off Home, shows "Waiting for the limit · resets 15:50" on its tile, mini tile and chat, and carries on by itself at the reset. It carries on sooner when a usage read (every minute while the limit holds) shows the limit lifted, for example after you switch account.
- While the limit holds, the header's usage meter becomes one line, "5-hour limit hit · 3 cards wait · resets 15:50", with **Retry all**. Hands-off turns that would start meanwhile wait instead of failing. One macOS notification goes out per hit, under its own **Usage limit** switch in Settings.
- An overloaded or unreachable API gets three more tries (after 30 s, 2 min and 5 min) before the card stops with Retry, as it does today. Ship never lands a card with a fallback message because its committer hit the limit or a passing failure.
- Each API failure shows as one plain line in the chat, not twice, and a single Retry press never also shows "A turn is already running."

**How to verify:**

- Let a Check card's reviewer hit the 5-hour limit (a scripted limit failure from the fake runner, or a real one). The card shows ▶ working with the wait line and the reset time, Home doesn't list it, the header shows the hit line with "1 card waits", and one notification arrives. The chat shows the hive's limit line once, with no bubble repeating Claude Code's text.
- While it waits, sign off another card. Its planner doesn't start: the card waits too, and the header says "2 cards wait". No second notification arrives.
- Press Retry all, let the reset time pass, or let a usage read show the window below 100%. Both cards' turns start, the meter shows its bars again, and the next read comes 5 minutes later.
- Make the reviewer's turn fail as overloaded four times. Three Hive lines say "Trying the reviewer again in 30 s, retry 1 of 3", then 2 min, then 5 min. Then the card stops with "The reviewer failed 4 times in 8 min: Claude's API is overloaded." and its usual Retry, and shows on Home.
- Press Land on main on a card whose committer hits the limit. Nothing reaches main, and the card waits in Ship. Once the limit lifts it lands with a message the committer wrote.

## Key decisions

- **Recognised from the SDK's fields, never from text** (new). The runner reads the `error` field on an assistant message (`rate_limit`, `overloaded`, `server_error`, …) and `rate_limit_event` messages whose `rate_limit_info.status` is `rejected`, which carry `rateLimitType` and `resetsAt`. It returns them on the outcome as `apiError`. The `<synthetic>` message that carries the error is no longer passed on as a chat bubble.
- **One hive-wide limit hold** (new). `usage/limitHold.ts` holds which limit is hit, when it resets, and whether a read may lift it. It's stored in the `Setting` row `usageLimit`, so a restart keeps it. The plan is one account, so one hold serves every card. Every limit sets it, a one-model weekly limit included: a committer that hits the weekly Sonnet limit, or a blind reviewer that hits a Fable week, pauses all hands-off work, Opus turns too, until that limit resets or you press Retry all.
- **A waiting card is ▶ working with `Card.waiting` set** (extends). This is not a new `CardState`. Home, the badges and `waitingSince` work as they do today. The shared `laneActions` gets a `waiting` input and offers only Stop.
- **Carrying on runs the same session's turn again** (reuses). It doesn't go through Retry's per-lane dispatch, which would, for example, start a new reviewer. The message is the one the restart path already gives a cut-off turn (`RESUMED`, the keeper's and the amendment's words), or `lastMessage` where Retry would send that.
- **Hands-off turns only** (new). The planner, developer, reviewer, spec keeper, amendment, blind review, review apply turn and committer wait. Chat replies in Refine, Mockup and Spec, setup, and project chats end with the plain limit line and Retry, as today: you're in those conversations, or they run in the background.
- **The hold holds back new turns in `startTurn`** (extends). A hands-off turn that would start while the hold stands stores its message and waits, without calling the runner. This is the same place a turn's message is stored for Retry today.
- **Passing failures are tried again three times, on top of Claude Code's own retries** (new). Claude Code already retries an API request up to 10 times before a turn fails. The hive's tries come after that, minutes apart, so a network drop or a busy hour doesn't stop a card.
- **The committer's API failures don't fall back** (diverges). `docs/specs/2026-11-27-ship-lane.md` falls back to a message from the card on any committer failure. A limit or passing failure now stops the landing before anything is pushed, and the card waits or stops with Retry. The fallback stays for a failure that isn't an API error, a missing report, a broken role file and the 3-minute timeout.

## Goals

- A limit hit while you're away costs you nothing: no card to restart by hand, no turn that starts only to fail.
- You can see at a glance that the limit is hit, how many cards wait for it, and when it resets.
- Passing API failures stop no card that a few minutes' patience would have saved.
- Settle part of CONCEPT.md's open question 5: what the hive does once a limit is hit.

## Non-goals

- Pacing work to stay under the limits before they're hit (the rest of open question 5).
- Budgets or per-card caps.
- Detecting an account switch other than through the usage read.
- The Usage page itself.
- Project chats: a chat turn that hits the limit still ends with an error line.

## Design

The look is the approved mockup, `docs/mockups/api-failure-bug-ccaea0/index.html`. It has four pages (Home, Board, Card and Settings) and states for Today, 5-hour limit, Weekly limit, Carried on, API: trying again and API: gave up. Dashed outlines mark what's new.

### Recognising the failure (`sessions/sdkRunner.ts`)

The runner watches the turn's own messages (`parent_tool_use_id === null`):

- **An assistant message with `error` set** is the failure itself: model `<synthetic>`, its text Claude Code's own words ("You've hit your 5-hour limit · resets 3:50pm"). It is kept as the outcome's cause and not sent to `onTextBlock`. This removes the duplicated chat line.
- **A `rate_limit_event` with `status: "rejected"`** gives the limit's `rateLimitType` and `resetsAt` (epoch seconds). The last one seen in the turn counts.
- **A result with `is_error: true`** ends the turn as an error with the result's text, at once. A later throw from the iterator ("Claude Code returned an error result: …") doesn't replace an outcome that already has its cause.

`TurnOutcome`'s error case gains `apiError?: { kind: "limit" | "passing" | "other"; error: SDKAssistantMessageError; text: string; limit?: { type: string; resetsAt: string | null } }`, made by one pure `classifyApiError()`:

- **`limit`:** `error` is `rate_limit` and a rejected `rate_limit_event` came. Without the event it's also a limit when the text starts "You've hit your", the one place text is read, as a fallback only.
- **`passing`:** `overloaded` or `server_error` (connection failed, computer slept, stream idle), or a `rate_limit` that isn't a plan limit.
- **`other`:** everything else (`authentication_failed`, `billing_error`, `invalid_request`, `unknown`, …). It fails as today, with one line: "The reviewer failed: Not logged in · Please run /login".

When the event gives no reset time, the hold takes `resetsAt` from the matching window of the last usage read (`five_hour` ↔ `session`, `seven_day` ↔ `weekly_all`, `seven_day_opus` and `seven_day_sonnet` ↔ the `weekly_scoped` window naming that model). Without that either, the reset is unknown, and the hold works as "A hold with no reset time" below says.

### Words

One shared helper, `limitWords(type)`, names the limit: "5-hour limit", "weekly limit", "weekly Opus limit", "weekly Sonnet limit", and "usage limit" for anything else. `resetWords(resetsAt, now)` writes the reset in 24-hour time, "15:50" today and "Sat 6 Dec 03:00" on another day. Both live in `packages/shared`, so the backend's chat lines and the page's tiles and header say the same thing.

### The limit hold (`usage/limitHold.ts`)

`LimitHold` keeps `{ hold: { type, resetsAt, since, readLifts, lastReadLift, firstCardId } | null, notified: { type, resetsAt } | null }` in the `Setting` row `usageLimit`.

- **Set** when a hands-off turn ends with a `limit` failure, whatever the limit's type. A one-model weekly limit holds back every hands-off turn, on every model, just as the 5-hour limit does. If one already stands, it keeps whichever limit resets later, and the header names that one. A timer is set for `resetsAt` plus 30 s, so the server's window has turned before the cards carry on.
- **Lifted** by three things:
  - **the timer;**
  - **a usage read** whose matching window is below 100%, or whose `resetsAt` is more than a minute away from the hold's (a new window, or another account);
  - **Retry all,** `POST /api/usage/retry-all`, which works even while a read says the limit still holds.
- **A read lifts it at most once per reset time.** If the cards a read carried on hit the same limit, with the same reset, again, `readLifts` turns false. From then on the timer, Retry all, and a read of another window lift that hold: one whose matching window resets more than a minute from the hold's (another account, or a new week), and not the window the last read lift showed (`readLift.window`). A percentage that rounds down to 99% can't start and fail every card every minute, and neither can reads and turns that see different accounts.
- **A hold with no reset time** has no timer, so reads never stop lifting it: `readLifts` stays true, and a read lifts it at most once every 15 minutes (`lastReadLift`). The first later usage read or limit failure that gives a reset time sets `resetsAt` and the timer. From then on the hold works as any other.
- **When it lifts:** `hold` is cleared, every card waiting on the limit carries on (see below), and `usage.updated` is sent. `notified` stays (see The notification).
- **Usage reads:** `UsageService` reads every minute while a hold stands (`USAGE_LIMIT_REFRESH_MS`) and every 5 minutes again after it lifts. Each read is handed to the hold. A `/usage` read calls no model and costs nothing.
- **For the page:** `UsageInfo` gains `limit: { name, resetsAt, waiting } | null`, where `waiting` counts the cards waiting on the limit. `usage.updated` is also sent whenever the hold or that count changes.

### The wait (`Card.waiting`)

`Card.waiting` is null, or one of:

```ts
{ kind: "limit"; what: "turn" | "review" | "landing"; sessionId: string | null; started: boolean; since: string }
{ kind: "api"; what: "turn" | "review"; sessionId: string; attempt: 1 | 2 | 3; at: string; firstAt: string; cause: string; running: boolean }
```

- **`started`** is false for a turn the hold held back before it ran (see Holding back new turns), and true for a turn that ran and hit the limit.
- **`running`** is true while an `api` wait's retried turn runs. The retry count and the first failure's time stay on the card for as long as the retry runs, and a restart keeps them. Meanwhile the card shows an ordinary running turn, with no wait line.

At the top of `startTurn`'s end handler, before the per-role dispatch, a hands-off turn whose outcome has a `limit` or `passing` `apiError`, and wasn't stopped, goes to `waitOrStop()`. The role's own `on…Ended` handler then doesn't run, so nothing it would clear is cleared: `signoffAfterReview`, `judging`, and the amendment's step all survive the wait.

- **`limit`:** the hold is set or updated, and `Card.waiting` is set. The card stays `working`, and a Hive line goes in its lane: "The reviewer hit the 5-hour limit. The card waits, and the reviewer carries on by itself at 15:50, or as soon as the limit lifts." The words follow the mockup's chat. With the reset unknown, it says "as soon as the limit lifts".
- **`passing`:** retries 1 to 3 wait 30 s, 2 min and 5 min. Each one adds a Hive line ("Claude's API is overloaded. Trying the reviewer again in 30 s, retry 1 of 3.") and a timer for the wait's `at`.
  - The first failure sets `attempt: 1` and `firstAt`. A failure while an `api` wait is `running` reads the wait: it sets the next `attempt` and `at`, with `running` false again.
  - A `passing` failure after retry 3 runs the role's own failure handler with "The reviewer failed 4 times in 8 min: Claude's API is overloaded.", worked out from `firstAt`. The card stops with its usual actions and `Card.waiting` is cleared.
  - A turn that ends without an API failure clears `Card.waiting`, and the role's handler runs as usual. A `limit` failure replaces the `api` wait with a `limit` one.

**Which turns wait** is decided by `waitsOnApi(card, session)`:

- the planner, developer, reviewer and blind spec reviewer;
- the spec writer's session while `judging`, while an amendment you haven't taken over is open, or while `reviewApplying` is set.

Every other card turn shows the plain line and Retry: "The product owner hit the 5-hour limit. It resets at 15:50. Retry then, or after you switch account."

**Carrying on** (`carryOn(cardId)`) clears a `limit` wait, or sets an `api` wait's `running` to true and keeps it. It then starts again by `what`:

- **`turn`:** `startTurn` on the same session, with the options Retry would use (`keeperOptions`, `amendmentOptions` or `turnOptions`, and `lastOrigin`). The message:
  - **A held-back turn** (`started: false`) always gets its stored `lastMessage`. Its message was never delivered: the developer's bugs, the keeper's batch, the amendment or the review findings. A turn resumed after a restart and then held back keeps its "cut off" message the same way, since `startTurn` stores the message before the hold looks.
  - **A turn that ran and failed,** on a session Claude Code created and in a role the restart path resumes, is told "Your last turn stopped at the plan's usage limit." (or "…on an API error."), followed by the role's carry-on words: the same words as `RESUMED`, the keeper's and the amendment's. The restart path and this share one `carryOnMessage()`.
  - **Any other session** gets its `lastMessage`, as Retry sends it.

  A Hive line says why it carried on: "Usage shows the 5-hour limit has lifted. The reviewer carries on.", or "You pressed Retry all."
- **`review`:** the review starts again as Review starts it, with `signoff` set from the card's `signoffAfterReview`.
- **`landing`:** `land(cardId, {})`, Retry's path in Ship, so the card goes through the project's queue.

When the hold lifts, the waiting cards carry on oldest `since` first. A card that hits the limit again waits again.

**Stop** on a waiting card clears the wait and runs the role's own handler for a stopped turn ("The reviewer was stopped." with Retry and Move on, and so on), the same as stopping a running turn. Retry after that, while the hold stands, makes the card wait again. While a card waits it offers only Stop, as the mockup shows. A message you type to a waiting card is refused with 409 "The card waits for the 5-hour limit. Stop it first."

### Holding back new turns

In `startTurn`, after `lastMessage` is stored and before the turn row exists: if the hold stands and `waitsOnApi` is true, the turn doesn't start. The card gets `waiting: { kind: "limit", what: "turn", sessionId, started: false }` and the Hive line "The 5-hour limit holds, so the planner doesn't start yet. It starts by itself at 15:50, or as soon as the limit lifts." `review()` and the committer check the same way. Recovery after a restart goes through `startTurn` too, so a cut-off turn resumed while the hold stands waits as well.

### Ship's committer

`commitMessage` gets the committer's `apiError`:

- **`limit`:** the hold is set, and `landFlow` stops through its `stop` path (worktree back on the branch, `landing` null) without an error line. The card gets `waiting: { kind: "limit", what: "landing" }` and the line "The committer hit the 5-hour limit, so nothing has reached main. Landing carries on by itself at 15:50, or as soon as the limit lifts." The project's lock is released, so the next queued card's landing starts. While the hold stands, that one waits too, without starting its committer.
- **`passing`:** the committer is run again inside the landing, after 30 s, 2 min and 5 min, while the landing keeps the project's lock. After that, the landing stops with "Landing didn't finish: the committer failed 4 times in 8 min, Claude's API is overloaded. Nothing reached main." and Retry.
  - The count and the first failure's time are local to `commitMessage`, not on `Card.waiting`. The retries live inside one landing, and a restart cuts that landing off as today ("Landing was cut off. Nothing reached main.").
  - Meanwhile the Ship card shows ▶ working, as while it lands. Ship's chat gets a Hive line for each retry, and a fixed activity line naming the whole wait, "Trying the committer again in 30 s" (then 2 min, then 5 min), cleared when the retry starts. It doesn't count down: the retry's time isn't on the card for the page to count from. As in any landing, there's nothing to stop.
- **`other`:** the landing stops with the line and Retry.
- **A committer failure that isn't an API error** (the Claude Code process exits, or the turn throws with no failed API message to read), a missing report, a broken role file and the 3-minute timeout still fall back to the message from the card, as `docs/specs/2026-11-27-ship-lane.md` has it.

### The page

- **Card tile, mini tile, card page chat.** `CardSummary.waiting` is `{ kind: "limit"; name; resetsAt } | { kind: "api"; attempt; of: 3; at } | null`. A limit wait shows "Waiting for the limit · resets 15:50" under the badge on both tiles. On the card page it shows in the chat where "thinking…" sits. Stop stays where it is for any running turn: under the chat and in the lane bar (DESIGN-PRINCIPLES, Card page), not in a place of its own beside the wait line. An API wait shows "Trying again in 24 s" there.
- **Header meter** (`UsageMeter.tsx`). While `usage.limit` is set, the meter becomes one red line, "5-hour limit hit · 3 cards wait · resets 15:50", linking to the Usage page, with a compact **Retry all** beside it. The count is left out at 0 waiting. Its tooltip says when the limit resets, that cards carry on by themselves, and that usage is read every minute.
- **Settings.** A sixth kind, **Usage limit**, comes after Stuck: "The plan's usage limit stops your cards: once each time it's hit, with when it resets." An example notification reads "5-hour limit hit · resets 15:50".

### The notification

`NotifyKind` gains `usage-limit`. While a hold stands, the notifier's `current()` can add one wait for it, keyed `limit:<type>@<resetsAt>`. The wait is named after `firstCardId`'s project and card, with `{what}` "5-hour limit hit · resets 15:50" and `{kind}` "Usage limit".

**The hold decides whether the wait is offered,** because the notifier forgets a key once its wait has ended:

- When a hold is set with a type and reset other than `notified`, it records them as `notified` and offers the wait while it stands.
- A hold set again with the `notified` type and reset offers none. That happens after Retry all pressed too early, or a read lift the cards hit again.
- `notified` stays in the `usageLimit` setting after the hold lifts, and through a restart. It's dropped once its reset time has passed. With no reset known, it's dropped when a hands-off turn ends without a limit failure.

The notifier's own rules give the rest: a key is sent once while it stands, a restart seeds what was already waiting, and the switches and the per-project switch apply.

### "A turn is already running." after one Retry

Reading the code doesn't show where the second request comes from. The builder reproduces it first. Either way:

- **The error line's buttons** (`Chat.tsx`'s `run`) press through `useLaneActionPress`, so they grey while their call runs, like the lane bar's. Both guards check a ref as well as state, so a double click sends one request.
- **On the server,** `retry()` answers 200 and does nothing when the card already has a running turn and its lane's last line no longer offers Retry. The press's aim, the turn running again, already holds.

### Restarts

- `Card.waiting` and the hold are stored. At startup the hold's timer is set again, and a hold whose reset has passed lifts at once. An `api` wait's timer is set again for its `at`.
- The startup sweeps that give a ▶ working card with nothing running a "cut off" line skip cards with `waiting` set: `offerBuildWayOn`, `offerCheckWayOn`, the Spec sweep, and Ship's "Landing was cut off."
- A committer retry under way when the hive stops ends as any cut-off landing does today.

### Docs

The build updates CONCEPT.md: "Hands Off" (the limit notification), Lane Actions (a waiting card offers only Stop), The Page (the meter's hit line and Retry all, the sixth notification kind), Sessions, and open question 5, now partly settled. It updates ARCHITECTURE.md: Card Moves rows for wait, carry on and stop-while-waiting, the Data Model (`Card.waiting`, the `usageLimit` setting), the API, Sessions (the runner's `apiError`), Restarts and Notifier. It also writes a changelog entry.

## Open questions

- **Q:** Should chat replies in Refine, Mockup and Spec (the spec writer's first draft included) also wait for the limit, rather than end with the plain line and Retry? **Default:** no. You're in those conversations, and a turn that starts by itself hours after your message would talk over you.
- **Q:** Does a real limit failure always send the `rate_limit_event` before the error message, in SDK 0.3.332? The transcripts show `apiErrorParams.rate_limit_info` on the message, which the SDK's type doesn't declare. **Default:** rely on the event, with the usage read's window, then the "You've hit your" text, as fallbacks. The builder checks one real stream and adds a Feasibility note.
- **Q:** Are 3 retries after 30 s, 2 min and 5 min right for passing failures? **Default:** yes, fixed constants. Claude Code has already retried for about a minute before any of them.
- **Q:** Should a limit hit during setup wait too? **Default:** no. Setup ends failed with the plain limit line, and **Set up again** stays the way on.

## Alternatives considered

- **Re-run through `retry()`'s dispatch.** It already knows every lane, but it starts a new reviewer, re-merges main in Build, and needs an error line on the card. Rejected: a wait is the same turn paused, not a new attempt.
- **Read the limit from Claude Code's text.** Rejected as the main path: the wording changes between releases, and the SDK gives `error` and `rate_limit_event`. It is kept only as the last fallback.
- **A new `CardState` "waiting".** Rejected: every consumer of `state` (Home, badges, `waitingSince`, the notifier) would need a case, and ▶ working with a line is what the mockup asks for.
- **A hold per model** (the review's suggestion). A one-model weekly limit would hold back only turns on that model, and the 5-hour and all-models limits every turn. Rejected in favour of one hold for every limit. Only the card that hit a one-model limit waiting, with other turns starting normally, was rejected too.
- **Keep the committer's fallback for limit failures.** Rejected: the card lands with a worse message only because the limit happened to be hit at that moment.

## Implementation strategy

*Not part of the design: a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead (Opus 5.5) builds the shared types (`CardWait`, `UsageInfo.limit`, `limitWords` and `resetWords`, `laneActions`' `waiting`) first. It then builds the backend core: `apiError` in `sdkRunner.ts`, `usage/limitHold.ts`, the wait, carry-on, holding back and committer paths in `hive.ts`, restarts, and their tests against the Card Moves rows.
- **Once the shared types are settled, in parallel:** one Sonnet 5.5 subagent builds the page in `packages/frontend` (`UsageMeter`, `CardTile`, `MiniTile`, the chat's wait line, the error line's press guard, Settings' sixth kind) against the mockup. Another Sonnet 5.5 subagent adds the `usage-limit` kind and its wait in `backend/src/notifications/` and `shared/src/notifications.ts`.
- **The lead integrates, runs the Outcome checks and updates the docs.** The core interprets the `(new)` and `(diverges)` decisions; the two chunks only build against settled types.

## Amendments

- 2026-11-30: On the card page, Stop for a waiting card stays under the chat and in the lane bar, as for any running turn, not beside the wait line. The app already puts Stop there for Plan, Build, Check and Ship, and a second, waiting-only place would differ from every other running turn.
- 2026-11-30: The committer's retry shows a fixed activity line ("Trying the committer again in 30 s", then 2 min, 5 min), not a countdown. Its retry time lives only inside the landing, so the page has nothing to count down from.
- 2026-11-30: A committer failure that isn't an API error (the process exits, or the turn throws with no failed API message) still falls back to the message from the card. The change was about API failures; other failures keep the Ship lane's existing fallback.
- 2026-12-13: A read of another window lifts a hold whose `readLifts` is false, once per window. Before, switching account after the cards had hit the same limit again left them waiting for the first account's reset (`docs/changelog/2026-12-13-read-of-another-window-lifts-the-limit-hold.md`).
