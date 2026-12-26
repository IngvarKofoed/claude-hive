# Automatic project chat cleanup

Project chats are only ever removed by hand today, so a project's chat list fills with old, finished conversations, each with its scratch folder and images on disk. This adds a cleanup that runs on its own in each backend's `ProjectChats`: every project keeps at most 10 chats, and a chat with no activity for more than 5 days goes. A cleaned-up chat is deleted exactly as Delete deletes it, through the same `ProjectChats.delete`, so cards keep their own copy and open pages drop it live through the `projectChat.deleted` event they already handle. A chat that's busy (running a turn, waiting on your question, or waiting to retry when the usage limit lifts) is never touched.

## Outcome

**What you get:**

- No project ever lists more than 10 chats, unless busy chats alone push it past 10: making an 11th deletes the one with the oldest last activity.
- Chats with no activity for more than 5 days disappear by themselves, with their scratch folder and images, within an hour or at the next start of the hive.
- A chat that's replying, asking you a question, or waiting for the usage limit to lift is never cleaned up.
- Cards made from a cleaned-up chat still show their own copy of it.

**How to verify:**

- In a project with 10 chats, none busy, start a new chat: the chat list shows 10, the new one on top, and the one that was at the bottom is gone, on every open page, without a reload.
- Set one chat's last activity more than 5 days back in the database and restart the hive: the chat is gone from the list, and `~/.claude-hive/chats/<id>/` no longer exists.
- With that old chat open in a tab when it's cleaned up, the tab moves to a new chat for the project, as after Delete in another tab.
- Leave a chat waiting on a question, set its last activity 6 days back and restart: it's still there, still asking, and still on Home.
- Open a card that was made from a cleaned-up chat: its Ideas view still shows the chat it came from.

## Key decisions

- **Cleanup lives in `ProjectChats`** (extends). A new `cleanUp(projectId?)` method beside `delete` in `packages/backend/src/chats/index.ts`, which already owns the busy state (`turns`, `waiters`, `deleting`) a cleanup must respect. Not in `Hive` or the db layer, which can't see a running turn.
- **Each cleaned chat goes through `delete(chatId)`** (reuses). Same transaction (`Db.deleteChat`: rows, images, the cards' `chat_id` unlinked), same scratch folder removal, same `projectChat.deleted` event. No new deletion path, so the brief's "as Delete does today" holds by construction, and no frontend change is needed.
- **Last activity is `chats.updated_at`** (reuses). It already moves on every message and error line (`addChatEvent`) and is what the chat list sorts by, so "oldest last activity" is the bottom of the list you see. No new column.
- **Busy means three things** (new). A turn in `turns` or `row.turnRunning` (draft turns included), a `pending` question, or `retryOnLift` set. The brief named the first two; a message waiting for the limit to lift is a turn that hasn't started yet, and deleting it would drop words you sent. Busy chats still count toward the 10.
- **When it runs** (extends). At startup, after `chats.recoverAfterRestart()` so a cut-off turn's `turnRunning` is already cleared; hourly on an unref'd timer, as `ImageStore.start()` does; and at the end of `create(projectId)`, for that project only. No notification and no chat note: the `projectChat.deleted` event is the only trace.
- **The loss is accepted** (new). A cleaned-up chat is gone for good: its messages, scratch folder and images, with no bin, no warning and no trace. That includes the first run after the update, which on every hive deletes every existing chat idle over 5 days and everything past 10 per project. It also includes the count rule, which has no minimum age: an 11th chat can drop one written in an hour ago. Only a card made from a chat keeps a copy.
- **Fixed constants** (new). `MAX_CHATS_PER_PROJECT = 10` and `CHAT_IDLE_DAYS = 5` at the top of `chats/index.ts`, not settings.
- **A changelog entry, and CONCEPT's Project chat paragraph** (extends). "Chats are kept per project and can be deleted" becomes a sentence saying they're also cleaned up at 10 per project and after 5 days idle; ARCHITECTURE's Project chats row gets a clause.

## Goals

- Keep each project's chat list short and current without you tidying it.
- Free the disk the old chats' scratch folders and images take.
- Never lose a conversation that's in the middle of something.

## Non-goals

- Cards' Refine, Mockup and Spec chats.
- Settings for the limits, pinning a chat, a bin or undo for chats.
- Changing manual Delete, or warning before a cleanup.

## Design

### The cleanup

```ts
const MAX_CHATS_PER_PROJECT = 10;
const CHAT_IDLE_DAYS = 5;

/** Deletes the chats past 5 days idle, then the oldest past 10 per project. Busy chats are skipped. */
cleanUp(projectId?: string): void
```

It reads `db.listChats(projectId)` (newest `updated_at` first, already the order the list shows) and groups the rows by project. For each project:

1. **Age:** every chat whose `updatedAt` is more than `CHAT_IDLE_DAYS` before now, and isn't busy, is deleted.
2. **Count:** of what's left, while more than `MAX_CHATS_PER_PROJECT` remain, the not-busy chat with the oldest `updatedAt` is deleted. If only busy chats are left to drop, the project stays over 10 until one of them frees up and a later run takes it.

`busy(row)` is `this.turns.has(id) || this.deleting.has(id) || row.turnRunning || row.pending !== null || row.retryOnLift`. A chat already being deleted is skipped so a cleanup never calls `delete` twice on it. `now` comes from an injectable `deps.now?.()`, as `ImageStore` takes it, so tests can move the clock.

Each deletion is wrapped in its own try/catch that logs and carries on, so one chat that fails to delete doesn't stop the rest; the next run retries it.

### When it runs

- **Startup:** `claude-hive.ts` calls `chats.startCleanup()` right after `chats.recoverAfterRestart()` and `hive.recoverAfterRestart()`, before `chats.retryPendingIfNoHold()` would start any turn. Recovery clears `turnRunning` on turns the restart cut off, so those chats count by their age like any other; a chat with a pending retry keeps `retryOnLift` and is protected.
- **Hourly:** `startCleanup()` runs `cleanUp()` once, then sets an hourly `setInterval`, `unref`'d, cleared by a `close()` the tests call. A chat idle 5 days is gone at most an hour later.
- **On create:** the last line of `create(projectId, text)` before its return is `this.cleanUp(projectId)`. The new chat has `updated_at` = now and a turn running, so it's never the one dropped; the 11th chat's arrival takes the oldest.

The count is checked only on create and on the timer, not when a busy chat frees up. A project held over 10 by busy chats gets back to 10 within the hour, or at the next new chat. Running the count on every turn's end would mean a second hook in the turn loop for a state that's rare and harmless.

### What the page sees

Nothing new. Each deletion emits `projectChat.deleted { chatId }`, which `useProjectChatList`, `cardsInProgress`, `forYou` (Home's "Chat · question" entries, though a waiting chat is never cleaned) and `Ideas` already apply, and which sends an open `ProjectChat` page to a new chat for its project, as after Delete in another tab. A card's copy of the chat and its images are its own (`Db.deleteChat` only unlinks `cards.chat_id`), so a card page is unchanged. The Chat button's remembered chat in this browser falls back to the most recently active chat when the remembered one is gone, as it already does after Delete.

### Removing a project

Unchanged: `Hive.removeProject` still deletes every chat itself. A cleanup that runs during it skips chats in `deleting`.

## Open questions

- **Q:** Should a chat you merely open (without sending) count as activity, so a 4-day-old chat you're reading isn't cleaned up under you? **Default:** no. Activity stays `updated_at`, which only a message, an error line or a note moves; the chance of reading a chat in the hour it crosses 5 days is small, and Delete in another tab already does the same to an open chat.
- **Q:** Should a chat whose Add & start failed (`draft.status === "start-failed"`, its form waiting on a card) be protected too? **Default:** no. The card is already made; only the form's Start button is lost, and the card is on the board.

## Alternatives considered

- **Delete in SQL** (`DELETE FROM chats WHERE updated_at < …`). Cheaper, but skips the scratch folder, image files, the event, and the running-turn interrupt that `delete` handles. Rejected: two deletion paths would drift.
- **A `last_activity_at` column** separate from `updated_at`. Nothing else moves `updated_at`, so it would hold the same value.
- **Softening the loss** (from the blind review): a minimum age for the count rule, a log line per cleaned chat, a first run that applies only the count, or a grace period before the scratch folder goes. You chose to accept the loss as written.
- **Count on every turn end** to bring a project back to 10 the moment a busy chat frees up. Rejected for the extra hook; the hourly run covers it.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One method and a timer in `chats/index.ts`, one call in `claude-hive.ts`, tests in `chats.test.ts`, and the doc lines. Everything reuses `delete`, so there's no design to interpret and no chunk worth handing off.
