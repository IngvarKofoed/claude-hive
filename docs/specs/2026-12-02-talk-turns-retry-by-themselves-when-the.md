# Talk turns retry by themselves when the limit lifts

Hands-off turns already wait out the plan's 5-hour or weekly limit and carry on by themselves (`docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md`). A Refine, Mockup or Spec reply, a worktree setup and a project chat still end on the limit with a line, and stay that way until you press Retry. On 1 Dec at 21:33 the designer's first mockup turn and a spec writer's first draft both stopped like this, and were still stopped long after the 23:40 reset. With this change, such a turn still ends exactly as it does today, but it leaves a **pending retry** on its session and sets the hive's one limit hold. When the hold lifts, the hive runs each pending retry as Retry would: the same session, the same message. A message you write meanwhile is kept and goes in with the retry. Anything you do that moves on from the turn drops its pending retry.

## Outcome

**What you get:**

- A Refine, Mockup or Spec turn, a setup or a project chat that hits the 5-hour or weekly limit runs again by itself once the limit lifts, so you come back to a finished reply, mockup, spec or setup and not a Retry button.
- Until the limit lifts, the card looks as it does today: the same limit line with Retry, ● needs you on Home. The header shows its red limit line, and hands-off turns that would start meanwhile wait for the limit.
- A message you write to that session meanwhile starts no turn. A line says when it will be sent, and it goes in with the retry.
- A pending retry survives a restart. Once you've moved on (pressed Retry, changed lane, pressed Review, parked or deleted the card, deleted the chat), nothing is retried.

**How to verify:**

- Make a Refine card's product owner hit the 5-hour limit (a scripted limit failure from the fake runner, or a real one). The chat shows today's limit line with Retry, Home lists the card ● needs you, and the header reads "5-hour limit hit · resets …". Press Retry all, or let the reset pass. A Hive line says why, and the product owner's turn runs with the same message.
- Do it again, and write a message before the limit lifts. Your message and a line saying it's kept appear, and no turn starts. When the limit lifts, the product owner gets the first message and yours in one turn.
- Do it again, and press Good, or Retry, before the limit lifts. When it lifts, nothing new runs on that card.
- Make a setup and a project chat hit the limit, then restart the hive and press Retry all. Setup runs again as Set up again runs it, and the chat's last message is sent again.

## Key decisions

- **Retried as Retry would** (reuses). A card's talk turn runs again with its session's `lastMessage` and the options `retry()` uses for that lane: `amendmentOptions()` for an amendment you took over, otherwise `turnOptions(role)`, plus `lastOrigin`. Setup runs through `startSetup`, Set up again's path, and a project chat through its own `begin`. It isn't told why it stopped (`carryOnMessage`): these are conversations, and the brief asks for the same message.
- **A pending retry is a field on the session, not a wait** (new). `Session.retryOnLift` and `Chat.retryOnLift` hold the time of the hit, or null. `Card.waiting` isn't used: it would make the card ▶ working, take it off Home, refuse your messages and count in the header, and the brief rules out all of that. It's per session because one card can have two at once, its product owner's and its setup's.
- **Every limit a turn hits sets the one hold, quietly** (extends). The talk and setup branch of `startTurn`'s end handler, and `ProjectChats`' turn end, call `LimitHold.hit()`, as hands-off turns do, but with `quiet: true`. A quiet hit records the limit as `notified` and offers no "Usage limit" notification. A card's talk hit sends only its own "Stuck" notification. A setup or chat hit sends none, so a limit first found by a setup or a project chat holds the hive with no notification, and a later hands-off hit of the same limit and reset is silent too. A project chat's draft turn sets the hold too, but isn't retried. A talk turn that starts while the hold stands isn't held back: you started it, and the limit may already have lifted (another account, say).
- **Moving on clears the pending retry when it happens** (new). The hive doesn't judge it at the lift. `startTurn` clears it once the session's turn has started, `HiveDb.updateCard` on a lane change, `review()` for the spec writer, and deleting a card or chat removes its rows. At the lift, a last check (the card is there, in the same lane, with nothing running on the session, and isn't moving) only guards against races.
- **Kept messages ride in `lastMessage`** (extends). With a pending retry and no running turn, `deliver()` appends your words to the session's `lastMessage` instead of starting a turn. The hive's retry and Retry all then send them with no store of their own.
- **One Hive line when the retry runs, and nothing while it waits** (new). "The 5-hour limit has reset. The product owner carries on." uses `carryOn()`'s words, so the reply under a limit line that says "Retry then" doesn't read as a mystery. The limit line, Home and the tiles stay as they are.
- **Setup's pending retry lasts until Build** (extends). It survives moves among Refine, Mockup, Spec and Plan, and lives in Try it for a setup Set up again started there. Entering Build or any later lane drops it. There the developer goes ahead on the failed setup, as it does today, and two sessions mustn't install into one worktree at once.
- **Project chats listen to the hold themselves** (reuses). `ProjectChats` gets the `LimitHold` and registers its own `onLift`, so `chats/` still knows nothing about cards. Cards go oldest first, chats go oldest first, and neither waits on the other.

## Goals

- A limit hit while you're away from a conversation costs you nothing once it lifts.
- Nothing you see changes until the retry runs.
- Hands-off turns don't start into a limit that a talk turn has just found.

## Non-goals

- Any change to the card, its tiles or Home while the retry waits: no wait line, no ▶ working, no new words in the limit line.
- Cards already sitting on the old line when this ships. Their sessions have no pending retry, so you still press Retry on those.
- When the hold lifts: reset + 30 s, usage reads and Retry all stay as they are.
- Retrying talk turns after passing API failures (overloaded, unreachable).
- Pacing before a limit is hit (CONCEPT Open Question 5).

## Design

### When a talk turn hits the limit

`startTurn`'s end handler already has a branch for turns that aren't hands-off (`!handsOff`), where `apiError.kind === "limit"` gets `plainLimitLine()`. That branch covers the product owner, the designer, the spec writer outside `judging`, `reviewApplying` and an amendment you haven't taken over, and setup. A limit there now also:

- calls `this.hold.hit({ type, resetsAt, cardId, quiet: true })`, so the header's red line shows, hands-off turns that would start are held back, and usage is read every minute;
- sets the session's `retryOnLift` to now.

**`quiet`** is new on `LimitHold.hit()`. A quiet hit that sets the hold records its type and reset as `notified`, as `set()` does, but leaves `notice` null, so the hold offers no notification. The limit's notification goes out once per hit, and for a talk hit the card's own Stuck notification is that one. A hands-off hit of the same limit and reset afterwards sends nothing, by the existing `notified` rule. For a setup or chat hit, that means no notification at all for that limit. A hands-off hit of a later reset still sends its own. A quiet hit on a hold that already stands, with a later reset, moves the hold to that reset and records it as `notified`, but leaves `notice` as it was, so it offers no new notification.

The line, the error item's Retry and the role's handler (`dispatchTurnEnd`, `onSetupEnded`) run exactly as today, word for word. The card turns ● needs you and joins Home as `stuck`. A stopped turn has no `apiError`, so it never leaves a pending retry.

`limitWaiting()`, the header's "· N cards wait", still counts only `Card.waiting`. A card with a pending retry is on Home, not waiting.

### What clears it

Each of these is "you moved on", and clears the field when it happens:

- **A turn starts on the session:** your Retry, from the card or from Home, a review's findings, or the hive's own retry. `startTurn` clears it once the runner has started.
- **The card changes lane:** good, sign-off, park, a send-back. `HiveDb.updateCard` clears it in the same transaction as the lane change, as it already closes the lane visit and clears `turnStatus`. A setup session keeps its pending retry when the new lane is Refine, Mockup, Spec, Plan or Try it.
- **Review or Review & sign off:** `review()` clears the spec writer's pending retry, including a review the hold holds back. You judged the spec ready, and the writer's retry must not run beside the review.
- **A new setup starts:** `startSetup` clears it on the card's earlier setup sessions.
- **The card or chat is deleted:** its rows go.

### A message meanwhile

`deliver(cardId, sessionId, message)` is the one funnel for your messages to a session: the reply box, a comment, an answer whose turn is gone. When the session has a pending retry and no running turn, it:

- appends the message to `lastMessage`, after a blank line;
- adds a Hive line after your message: "The 5-hour limit holds, so this is sent at 23:40, or as soon as the limit lifts. Retry all sends it now." (`limitWords` and `whenItLifts` from the standing hold);
- starts no turn. The card stays ● needs you.

The limit line is no longer the lane's last line, so its Retry button goes, as for any line that isn't the newest. Home's entry falls back to the lane's usual talk line ("Reply to the product owner, or say Good."), since nothing on Home changes. `waitingSince` doesn't move, so no second notification goes out.

A kept message goes only with the retry. If something else clears the pending retry first (Review, a lane change), the kept words stay in the chat but never reach the session, and the Hive line that promised to send them stays too. This is accepted: the line can then be wrong.

### When the hold lifts

`carryOnAll(reason, lifted)` builds one list from the cards that wait (`Card.waiting.kind === "limit"`, as today) and the card sessions with `retryOnLift`. It orders that one list by each entry's own time, `waiting.since` for a waiting card and `retryOnLift` for a pending retry, oldest first, and handles each one:

- **A card's talk session:** it runs only if the card exists and isn't being deleted or moving, the card is in the session's lane, and no turn runs on the session. If so, a Hive line goes in that lane, `${why} The ${who} carries on.` (`why` as `carryOn()` words it), and then `startTurn` runs as described under Key decisions. A start that throws becomes the usual error line with Retry.
- **A setup session:** it runs only if the card exists and isn't being deleted, has a worktree, its setup isn't running, and it's in Refine, Mockup, Spec, Plan or Try it. If so, a Hive line goes in the card's lane, `${why} The worktree's setup runs again.`, and then `startSetup(cardId)` runs.
- Either way the field is cleared first. A retry that fails its check is simply dropped.

A retried turn that hits the limit again ends on the limit line again and gets a new pending retry. The hold's existing rules already stop a read lift from retrying every minute: a hit with the same reset after a read lift sets `readLifts` false.

### Project chats

`ProjectChatsDeps` gains `limit?: LimitHold`, which server.ts passes.

- **The hit.** In `onTurnEnded`, an error with `apiError.kind === "limit"` that wasn't stopped calls `limit.hit({ type, resetsAt, cardId: null, quiet: true })`. For a chat turn, not a draft, it also sets `Chat.retryOnLift`. The error line stays what it is today: `outcome.message`, Claude Code's own words, with no actions. The code is right here, and CONCEPT's "one line and Retry" for project chats is corrected (see Docs).
- **Cleared** by `startTurn` (any turn: your message after the lift, a Make it an idea or Make it phases draft) and by deleting the chat.
- **A message meanwhile.** `send()` with a pending retry and no running turn adds your line, appends it to `lastMessage`, adds the same Hive line as on a card, and starts nothing.
- **The lift.** The constructor registers `limit.onLift`. Chats with `retryOnLift`, oldest first, that aren't being deleted, have no running turn and no draft drafting get the Hive line `${why} The chat carries on.` and `begin(chatId, lastMessage)`.

### Restarts

The fields are stored, so a pending retry survives a restart. The startup sweeps don't touch it: its session isn't running.

- **The order.** `hive.recoverAfterRestart()` ends with `hold.start()`, which lifts a hold whose reset passed while the hive was down. A chat retried by that lift would then be marked cut off by `chats.recoverAfterRestart()`. So server.ts recovers the chats first.
- **A pending retry with no hold standing** after `hold.start()` (the hive stopped partway through a lift) runs at once, as at a lift with reason `timer`. `Hive` checks its own sessions at the end of `recoverAfterRestart()`, after `hold.start()`. `ProjectChats` makes the same check for `Chat.retryOnLift`, since its `onLift` doesn't fire when no hold stands. server.ts calls that check after `hive.recoverAfterRestart()`. A retry the startup lift already ran has had its field cleared, so neither check runs it twice.

### Docs

The build updates:

- **CONCEPT.md, The plan's usage limit.** "Chats aren't hands-off" now says such a turn ends with the same line, sets the hold, and runs again by itself, the same message, once the limit lifts. It adds a message written meanwhile and what drops the retry, and "Every waiting card carries on" gains the pending retries. It also says what the code already does: a project chat shows Claude Code's own line, with no Retry, and setup's line goes in its "didn't finish" note. And it says that a limit first found by a setup or a project chat holds the hive without a notification, beside "One notification says the limit is hit" in Hands Off.
- **CONCEPT.md, Sessions.** The "runs again in the same session" bullet gains the talk turns.
- **ARCHITECTURE.md, Sessions → API failures.** "Any limit a hands-off turn or the committer hits" becomes any turn's limit, a project chat's included. A talk, setup or chat hit is quiet: it offers no notification.
- **ARCHITECTURE.md, Card Moves.** The "Refine, Mockup, Spec, setup" row loses "The hold isn't set", and new rows cover the lift, a message meanwhile, and moving on. The Notifier row says a quiet hit offers no notification.
- **ARCHITECTURE.md, Data Model.** It gains `Session.retryOnLift` and `Chat.retryOnLift`.
- **ARCHITECTURE.md, Restarts.** It gains the recovery order.
- **A changelog entry** citing `2026-11-30-usage-limit-hold`.

## Open questions

- **Q:** Should the kept-message line mention Retry all? **Default:** yes. Once your message is the newest line, the limit line's Retry is gone, and Retry all is the way to send it before the reset.

## Alternatives considered

- **Use `Card.waiting` with a new kind.** It would reuse `carryOnAll` as it is, but makes the card ▶ working and off Home, refuses messages with 409 and counts in the header. Rejected: the brief keeps the card exactly as today.
- **Call `retry()` at the lift.** It's literally "press Retry", but it requires the limit line to be the lane's newest line, which a kept message breaks, and setup and project chats have no `retry()`. The talk lanes' part of its dispatch is two lines, which the retry repeats.
- **Judge "moved on" at the lift** by comparing the lane's last line with the limit line. Rejected: a kept message and the hive's own notes move the last line, and a parked card that came back to Refine would match a new session. Clearing the field when the move happens is exact.
- **Hold back talk turns while the hold stands.** Rejected: that's a wait with ▶ working, which the brief rules out, and you may have switched account.
- **Let a talk hit send the hold's "Usage limit" notification, as a hands-off hit does.** Rejected: a card's talk hit already sends its Stuck notification with the same words, and you asked for an automatic retry, not a second notification.
- **Give project chats the hive's limit line, as CONCEPT says.** Rejected: the code's line, Claude Code's own words with no button, stays, and the docs are corrected.
- **Make only a card's talk hit quiet, so a setup or chat hit notifies as a hands-off hit does** (the review's suggestion). Rejected: every such hit stays quiet.
- **Quiet hits that don't record `notified`, so the first hands-off turn that hits or is held back still sends Usage limit** (the review's suggestion). Rejected for the same reason.
- **Say when kept words are dropped, and send only your words after a message to an idle amendment** (the review's suggestion). Rejected: the kept-message line can be wrong, and that's accepted.
- **Keep kept words in a field of their own, so they go in with the session's next turn** (the review's suggestion). Rejected: they ride in `lastMessage`.
- **Let a project chat's draft turn leave its pending retry alone** (the review's suggestion). Rejected: any turn on the chat's session clears it, a draft's included.

## Implementation strategy

*Not part of the design: a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead (Opus 5.5) adds the two columns in `db/`, the card side in `hive.ts` (the hit, the clearing, `deliver`, `carryOnAll`, setup, restart order in `server.ts`), their tests against the new Card Moves rows, and the docs and changelog.
- **Once `Chat.retryOnLift` and `ProjectChatsDeps.limit` exist,** one Sonnet 5.5 subagent builds the project chat side in `chats/index.ts` with its tests in `chats.test.ts`. It has its own files, a settled `LimitHold` interface, and the project-chat Outcome check as its finish line.
