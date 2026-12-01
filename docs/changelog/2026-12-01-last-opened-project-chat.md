# Chat opens the project's last opened chat

Chat on a project's heading, on the Board and on Home, now opens the chat of that project you last opened in this
browser. It used to open a new chat unless one asked. A chat that asks still comes first; with nothing remembered it
opens the most recently active chat, and with no chats a new one. Spec: `docs/specs/2026-12-01-chat-opens-the-last-chat.md`.

## Detail
- Revisits what Chat opens, set in `2026-11-28-project-chat` (its spec's "the chat that's asking you, if there is one.
  Otherwise it opens a new chat") and kept on Home by `2026-11-30-home-project-headings`.
- Kept in `localStorage` `hive.lastChat`, one JSON map of project id to chat id. Rejected storing it in the hive: it's a
  per-browser habit, like the theme, and would need a route, a column and an event. Rejected recording it from the chat
  URL alone: a stale or mistyped link would replace a chat you really had open, so only a chat that loaded counts.
- Rejected a context provider: the headings and the chat page are never on screen together, so hooks that read on
  mount and follow `storage` events are enough, as with the animation switch. A map storage refuses is kept in the
  module for the rest of the visit.
- The chat page's write is keyed on the loaded chat's id and project, never on its `live` state, which is new on every
  stream delta and refetch: a chat streaming in one tab must not write itself back over a chat another tab just opened.
  `ProjectChat.test.tsx` pins it, and fails when the effect depends on `live`.
- The fallback sorts on `updatedAt` itself, because the Board's and Home's lists keep each chat's place on
  `projectChat.updated` upserts, so list order isn't recency. A tie keeps list order. Several chats asking: the
  remembered one if it asks, otherwise the latest that asks.
- Entries for deleted chats and removed projects stay in the map on purpose: they're never used as a target, and
  pruning would need the page to listen for deletes it otherwise ignores.
- Verified in the dev page on a scratch database with two chats seeded straight into SQLite, so no Claude session ran:
  A remembered over a newer B on the Board and on Home; New chat left unsent keeps A; deleting the open A lands on the
  new-chat page and Chat then opens B; no chats opens the new-chat page; a second tab's Chat link follows to B without
  a reload. The asking bullet was checked with a question written into the chat's `pending` column and then cleared,
  not with a real question and answer, which would need a live session; `chatPath`'s tests cover its ordering. Not seen
  in a browser: storage that refuses writes, and opening a chat from a card's or an idea's link (the chat page's one
  write covers every way in, and its tests cover a list open and a new chat's first Send).
