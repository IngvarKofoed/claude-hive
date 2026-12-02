# Chat replies, setups and project chats run again when the usage limit lifts

A Refine, Mockup or Spec reply, a worktree setup and a project chat that hit the plan's 5-hour or weekly limit now run
again by themselves once the limit lifts: the same session, the same message. Until then nothing you see changes: the
same limit line, the card ● needs you on Home. Each such hit also sets the hive's one limit hold, quietly, so hands-off
turns no longer start into a limit a chat reply just found. Spec: `docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md`.

## Detail
- **Revisits `2026-11-30-usage-limit-hold`:** the hold was set only by hands-off turns and the committer; now every turn
  sets it. A chat reply's, setup's or project chat's hit is quiet: it records the limit as notified and offers no Usage
  limit notification. A card's talk hit sends only its Stuck notification, and a limit a setup or a project chat finds
  first holds the hive with no notification at all, which is what the spec asked for.
- **A pending retry is a field, not a wait:** `Session.retryOnLift` and `Chat.retryOnLift`. `Card.waiting` was rejected
  because it makes the card ▶ working, takes it off Home, refuses messages and counts in the header.
- **Moving on clears it when it happens** (a turn starting, a lane change in `HiveDb.updateCard`, Review, a new setup,
  deletion), never by judging the chat at the lift. A setup's survives Refine, Mockup, Spec, Plan and Try it
  (`SETUP_RETRY_LANES` in `db/index.ts`), and goes on Build, where two sessions mustn't install into one worktree.
- **The kept-message line can be wrong, and that's accepted:** a message written while the retry waits rides in the
  session's `lastMessage`, and the line says it's sent at the reset. If Review or a lane change drops the retry first,
  the words never reach the session, and the line stays.
- **Startup order changed:** server.ts now recovers the chats before the hive, since the hive's `hold.start()` may lift
  a passed hold and retry a chat that the chats' cut-off sweep would then mark cut off.
- **Not verified against a live limit.** Every path was driven by the fake runner's scripted `rate_limit` failures; a
  real Claude Code limit wasn't hit.
- **Park isn't built** (`canMove` allows only Ideas → Refine), so "park drops the retry" is tested through the lane
  change to Ideas it will make.
- Cards already on the old limit line when this shipped have no pending retry, and still need Retry.
