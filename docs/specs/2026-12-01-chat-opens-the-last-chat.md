# Chat opens the last chat

A project's Chat, on the Board's heading and on Home's, opens a new, empty chat unless one of the project's chats asks
you something, so carrying on a talk means picking it from the list every time. Chat now opens the chat of that project
you last opened in this browser, however old it is. The browser remembers it per project in `localStorage`, the way it
keeps the theme and the animation switch, and the chat page writes it once a chat has loaded, so every way into a chat
counts and the empty new-chat page doesn't. A chat that asks still wins, and with nothing remembered Chat falls back to
the most recently active chat, then to a new one.

## Outcome

**What you get:**

- Chat on a project's heading, on the Board and on Home, opens the chat of that project you last opened in this
  browser, even when another chat is newer.
- Opening a chat any way counts: from the chat list, Chat itself, a card's Open the chat, an idea's From the chat link,
  or a new chat once its first message makes it. The empty new-chat page doesn't count.
- A chat that asks you something still comes first. With no remembered chat, or a deleted one, Chat opens the most
  recently active chat; with no chats, a new chat.
- Another open tab follows at once, and New chat and deleting the open chat work as before.

**How to verify:**

- In a project with chats A (older) and B (newer), open A from the chat list, then go to the Board and press Chat: A
  opens. Do the same from Home's In progress column: A opens.
- From chat A press New chat, leave without sending, go to Home and press Chat: A opens, not a new chat.
- With A remembered, let chat B ask a question: Chat shows ● and opens B. Answer it: Chat still opens B, now as the
  chat you last opened.
- Open A, so it's remembered, then delete A while it's open: the page goes to the new-chat page. Press Chat on the
  Board: the chat with the latest activity opens, not A's address and not a new chat. Delete every chat of the project:
  Chat opens the new-chat page.
- With Home open in a second tab, open chat B in the first tab: hovering Home's Chat in the second tab shows B's
  address, without a reload.

## Key decisions

- **Kept in this browser, one key** (extends). `localStorage` key `hive.lastChat` holds a JSON object of project id to
  chat id. It follows the `hive.theme` / `hive.animation` convention: not sent to the hive, missing or unreadable means
  nothing remembered. One key with a map, as the Projects filter's `hive.projectFilter` holds a JSON value, rather than
  a key per project.
- **Hooks only, like the animation switch** (reuses). A new `components/lastChat.ts` copies the shape of
  `components/animation.ts`: read and write functions, a module-level fallback that holds a write storage refused for
  the rest of the visit, and a `useLastChat(projectId)` hook that follows `storage` events. No provider: the chat page
  and the headings are never on screen together, so reading on mount covers the same tab, and the `storage` event
  covers the others.
- **The chat page writes it, once the chat has loaded** (extends). `pages/ProjectChat.tsx` remembers the chat when
  `useProjectChatLive` has its detail, under the chat's own `projectId`. That one write point covers every way in (list,
  Chat, card and idea links, a new chat's first message, which navigates to its URL), and the new-chat page has no chat
  id, so it never writes. A URL that fails to load writes nothing.
- **`chatPath` stays the one rule for what Chat opens** (extends). It keeps its place in `ProjectHeading.tsx`, used by
  both headings, and gains the remembered id: a chat that asks, the remembered chat, the most recently active chat, a
  new chat, in that order.
- **Several chats asking: the remembered one first** (extends). Today `chatPath` takes the first asking chat in list
  order. It now takes the remembered chat when it's one of those asking, otherwise the most recently active one that
  asks.
- **The fallback sorts on `updatedAt` itself** (new). The Board's and Home's chat lists start newest first, but their
  `projectChat.updated` upserts keep each chat's position, so list order isn't a reliable "most recent". `chatPath`
  picks the largest `updatedAt`.
- **A deleted chat isn't cleared from storage** (new). The fallback reads past an id that's no longer in the project's
  chat list, so nothing has to listen for deletes or project removal to tidy the map.

## Goals

- Coming back to a project's chat carries on the talk you were having, in one click.
- Every way into a chat, except the empty new-chat page, counts as having opened it.

## Non-goals

- Remembering the last chat in the hive, across browsers or devices.
- Opening a new chat after the last one has been quiet for a while.
- Changing where deleting the open chat goes: it stays a new chat.
- Changes to the chat page itself: the list, its order, the draft form, Make it an idea.

## Design

### What's remembered

`components/lastChat.ts` (new):

- `LAST_CHAT_KEY = "hive.lastChat"`, a JSON object `{ [projectId]: chatId }`.
- `readLastChats()` returns the map: a missing key, JSON that isn't an object of strings, or storage that throws all
  read as `{}`, unless the module's fallback holds a map for this visit.
- `rememberChat(projectId, chatId)` reads the map, sets the one entry and writes it back. A write storage refuses keeps
  the new map in the module for the rest of the visit, so the Board and Home still read it, as `animation.ts` does with
  `refused`. A write storage takes clears the fallback. Nothing is written when the entry already holds that id.
- `useLastChat(projectId): string | null` reads the map on mount and again on a `storage` event for `LAST_CHAT_KEY`
  or a `null` key (storage cleared), and returns the project's entry.

Entries for removed projects and deleted chats stay in the map; they cost a few bytes and are never read as a target.

### Writing it

In `pages/ProjectChat.tsx`, one effect: when `live` is set and `live.detail.id === chatId`, call
`rememberChat(live.detail.projectId, live.detail.id)`. The effect depends only on `live?.detail.id`,
`live?.detail.projectId` and `chatId`, never on `live` itself: `live` is a new object on every stream delta, activity
line, `projectChat.updated` and refetch. So it writes once, when a chat finishes loading, and never again for later
events or refetches of the same chat. That matters across tabs: with chat A streaming in one tab and B opened in
another, A's next event must not write A back over B. A test pins it: a second `live` update for the same chat
doesn't write again after another tab changed the entry. `useProjectChatLive` resets `live` to null whenever the chat id
changes and sets it only after a load succeeds, so the effect never fires for the new-chat page, a chat that's gone,
or a load that failed. A new chat's first message already navigates to `/projects/:id/chat/:new`,
whose load writes it.

### What Chat opens

`chatPath(projectId, chats, lastId)` in `components/ProjectHeading.tsx`, over the project's `ProjectChatSummary` list:

1. Chats that ask: the remembered one if it asks, otherwise the asking chat with the largest `updatedAt`.
2. The remembered chat, if it's still in the list.
3. The chat with the largest `updatedAt`.
4. No chats: `/projects/:id/chat`, the new-chat page.

`ProjectHeading` (Board, both layouts) and `HomeProjectHeading` (Home's In progress column) each call
`useLastChat(project.id)` and pass the result to `chatPath`. The Board computes the path when Chat is pressed; Home's
`Link` computes it on render, and the hook's `storage` listener re-renders it when another tab opens a chat. Neither
the Board nor Home needs a new prop or a new fetch: both already hold every chat from `board.chats`, kept current by
`projectChat.updated` and `projectChat.deleted`.

The chat page's own navigation doesn't change: New chat goes to the new-chat page, deleting the open chat goes there
too, and so does a chat deleted in another tab.

### Docs

The Page's **Project chat** bullet in `docs/CONCEPT.md` says what Chat opens, along these lines: "a Chat button on each
project's heading opens the chat of that project you last opened in this browser, or the one that asks while one does;
with none remembered, the most recently active chat, and with no chats a new one. Beside the open chat the page lists
the project's chats, with a new chat and Delete." `docs/ARCHITECTURE.md`'s Frontend section gets one line for
`hive.lastChat`, next to `hive.theme` and `hive.animation`.

## Open questions

- **Q:** Should following a link to a chat that fails to load (a network error) still count as opening it?
  **Default:** no. Only a chat that loaded is remembered, so a broken link never replaces a chat you really had open.
- **Q:** Should the map be pruned when a project is removed or a chat deleted? **Default:** no. Stale entries are
  never used as a target, and pruning would need the page to listen for deletes it otherwise ignores.

## Alternatives considered

- **Remember it in the hive, on the project or the chat.** Would follow you across browsers, which the brief puts out
  of scope, and needs a route, a column and an event for something that's a per-browser habit, like the theme.
- **Record on the chat URL instead of on load.** Simpler, but a stale or mistyped URL would replace the remembered
  chat with one that doesn't exist.
- **A context provider above every page.** Would avoid the per-heading listener, but the chat page and the headings
  never share a screen, so the animation switch's hooks-only shape is enough.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Frontend only: one small new module copied from `animation.ts`, one effect in
  `ProjectChat.tsx`, `chatPath` and the two headings, their tests, and the CONCEPT and ARCHITECTURE lines. Every
  decision is settled here, and the pieces share one rule, so there's nothing to hand off.
