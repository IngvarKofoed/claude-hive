# Waiting project chats on Home and in the badge

A project chat whose question waits for you is now a Home entry, "Chat · question", and counts 1 in Home's count, so
the header, the iPhone app's badge and the Mac app's Dock badge say a chat waits until it's answered, closed with Chat
about this, or deleted. `GET /api/for-you` answers `chats` beside `items`, and the notifier reads its chat waits from
it, so Home, the badges and the one notification per question share one rule.

## Detail
- Rejected chat entries inside `items` as a union: every reader of `item.card` would need a guard. The page merges the
  two lists into `entries` (`kind: "card" | "chat"`) and reads `count`; `items` stays cards only.
- When a chat started waiting is the new `chats.pending_since`, stamped by `updateChat` only as `pending` turns from
  null to an item. `updated_at` isn't it: it moves with every message and turn end. A question from before the column
  reads `updated_at`.
- A backend on an older version answers without `chats`, which the page reads as none, so its chats don't count there.
- The spec named a new `isDeleting` on Hive's `chats` dep; it was already there (Hive's chat tools use it). The
  notifier's own `chats` dep went instead, since it no longer reads chats itself.
- With chats, the provider always sorts entries oldest first, ties cards first, even with one backend; before, a single
  backend's list was taken as it came.
- Not covered by the tests: the closed iPhone app's badge with a real push, and the Mac app's Dock with a real
  Electron build.
- ARCHITECTURE.md's Roles section moved to `docs/architecture/roles.md`, its heading left with a line, to keep
  CLAUDE.md and the docs it loads under 150k chars after this change's CONCEPT lines.
