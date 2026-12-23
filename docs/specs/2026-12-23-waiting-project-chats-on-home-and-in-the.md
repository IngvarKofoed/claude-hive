# Waiting project chats on Home and in the badge

A project chat whose question waits for your answer becomes an entry on Home, oldest first with the cards, and counts 1
in Home's count. So the header, the iPhone app's badge and the Mac app's Dock badge all say a chat waits, and stay one
number. Today a chat's question is only a ● on the project's Chat button and one notification; once that's cleared,
nothing on the icon says the chat still waits. `GET /api/for-you` gains a `chats` list beside its `items`, and
everything that counts Home counts both.

## Outcome

**What you get:**

- A Home entry for each project chat that waits for your answer, tagged "Chat · question": the project (and machine
  with several hives), the chat's title, how long it has waited, its question read-only, and **Open the chat**, which
  opens the chat where you answer.
- Home's count includes it: the header's number, the iPhone app's badge (open, and in each push while it's closed) and
  the Mac app's Dock badge all go up by one per waiting chat.
- It leaves Home and every count as soon as the question is answered, closed with Chat about this, or the chat is
  deleted.
- Still one notification per question, under Project chat questions, as today.

**How to verify:**

- Ask a project chat something that makes it ask you a question, then open Home: the chat's entry is there, in its
  place by time among the cards, and the header's count is one higher than before it asked.
- Click the entry's title or Open the chat: the chat opens on its question. Answer it and go back to Home: the entry is
  gone and the count is one lower. Do the same with Chat about this, and with Delete on a waiting chat: same result.
- Untick the chat's project in the Projects filter: the entry leaves Home and the count drops; tick it again and it's back.
- On the installed iPhone app with a chat waiting, the icon's badge equals the header's count; with the app closed, the
  next notification from that hive carries a count that includes the chat. The Mac app's Dock badge matches the header.
- Only one notification arrives for the chat's question, as before, and none when the entry appears on Home.

## Key decisions

- **A separate `chats` list in For you's answer** (extends). `ForYouResponse` gets `chats: ForYouChat[]` beside
  `items`, rather than chat entries inside `items`. `ForYouItem` is a card's entry through and through (its `card`,
  lane actions, app, mockup, what you get), and every consumer reads `item.card`; a union there would touch them all
  for nothing. A backend on an older version answers without `chats`, which the page reads as none.
- **One source for the chat's wait** (extends). `Hive.forYou()` builds `chats` from `db.listChats()`: a chat whose
  `pending` is a question and that isn't being deleted, exactly the rule the notifier's `current()` uses now. The
  notifier then reads its chat waits from `forYou().chats` instead of its own loop, with the same key
  (`chat:<chatId>@<pendingId>`), group, path and texts, so Home, the badge and the notification can't disagree, and no
  question already notified notifies again after the upgrade.
- **When a chat started waiting is stored** (new). A new nullable `chats.pending_since` column, written by
  `db.updateChat` whenever `pending` is patched: the time when it turns from null to an item, null when it's cleared.
  The chat's `updated_at` isn't it: it moves on with every message and turn end. A row that already waits from before
  the column (no value) reads its `updated_at`.
- **Home's count is the number of entries, cards and chats** (breaking, inside the page). `ForYouValue` keeps `items`
  (cards only) and gains `chats` and `count`; `entries` becomes the merged list, each entry a card or a chat with its
  backend. The header, `DesktopStartup` and `pages/ForYou.tsx` read `count` instead of `items.length`; in Home,
  `empty` becomes `loaded && count === 0 && !error`, so a chat entry ends the empty state (the comb under "When
  nothing waits for you", the clear header) as a card does. `appBadge` already counts
  `entries` per backend, so it follows without change. The backend's `badgeFor` adds the device's shown chats to the
  shown cards.
- **The entry is read-only, its own component** (new). `ForYouChatEntry`, beside `ForYouEntry`: the question is shown
  but not answerable on Home, and Open the chat is the entry's one, primary, link. Answering in two places would need
  the chat's turn plumbing on Home; the brief keeps that out.
- **Questions only, never permissions** (reuses). A project chat's `pending` is always a question today; the rule is
  `pending.kind === "question"`, as the notifier's and the Chat ●'s already are.

## Goals

- A waiting chat is visible on Home and on the app's icon until it's answered.
- Home's count, the header, both badges and each push's count stay one number.

## Non-goals

- Answering a chat's question from Home.
- Changing which events notify, or the Project chat questions switch.
- Counting the usage-limit notice.
- Lowering a closed iPhone app's badge other than with the next push.
- Taking you back to Home after you answer in the chat: answering isn't a lane action, so the chat page stays as it is.

## Design

### The backend

`packages/shared/src/index.ts` gets the entry and the field:

```ts
/** A project chat whose question waits for you, as Home lists it. */
export interface ForYouChat {
  chat: { id: string; projectId: string; title: string };
  projectName: string;
  projectColor: ProjectColor;
  projectIcon: ProjectIcon | null;
  /** When the question was asked (ISO time). */
  since: string;
  /** questionLine(pending.questions): the notification's line too. */
  text: string;
  pending: Extract<PendingItem, { kind: "question" }>;
}
export interface ForYouResponse { items: ForYouItem[]; chats: ForYouChat[]; }
```

`Hive.forYou()` adds `chats`, sorted oldest first on `since` on their own; the page merges them with the cards. It
skips a chat being deleted through a new `isDeleting(chatId)` on Hive's `chats` dep, which `claude-hive.ts` wires to
`ProjectChats.isDeleting`, as it already is for the notifier. A removed project's chats go with it, so nothing else
filters them. `questionLine` stays in `board/forYou.ts`.

`db/index.ts`: `pending_since TEXT` added to `chats` through the existing `ADD COLUMN` upgrade; `ChatRow.pendingSince`;
`updateChat` sets it in the same statement as `pending`. Every place that sets or clears a chat's pending already goes
through `updateChat`, so no caller changes.

The notifier (`notifications/index.ts`): `current()` calls `forYou()` once and maps `chats` to waits as its loop does
today; `badgeFor` counts `items` and `chats` whose project the device doesn't hide. `NOTIFY_KIND_OF` is untouched: a
chat's wait is always `chat-questions`, never a `ForYouKind`.

### Keeping Home live

`ForYouProvider`'s `refetchOn` adds `projectChat.pending`, `projectChat.updated` and `projectChat.deleted`: the
question is set and cleared with `projectChat.pending`, a title or delete comes with the other two. The merged
`entries` are filtered by `isShown(projectId)` like the cards, and sorted oldest first across cards and chats (today a
single backend's list is taken as it comes; with chats it's always sorted, ties keeping cards first, then list order).

### The entry

`ForYouChatEntry` (`components/ForYouChatEntry.tsx`, styled from `ForYouEntry.module.css`'s classes so the two look
one family), in the mockup's layout:

- **Top row:** the tag "Chat · question"; the project's mark and name, the machine's name with several hives, " · ",
  and the chat's title as a link; how long ago, from `since`.
- **The question,** read-only in a grey panel: for each question its header as a chip, its text, and a line of its
  option labels joined with " · ", ending "or your own words". No form, no Chat about this.
- **Open the chat,** a link styled as the entry's primary, the only action.

Both links go to `path("/projects/<projectId>/chat/<chatId>")` in the entry's `BackendScope`, so a chat on another
machine opens there, and the link greys while that hive can't be reached. `pages/ForYou.tsx` renders a chat entry with
`ForYouChatEntry`, keyed `chat:<id>`, cards keyed by their id as now. Its `empty`, which decides the comb and the
clear header, reads `count` instead of `items.length`, so a Home whose only entry is a waiting chat isn't empty.

### Docs

CONCEPT's Project chat paragraph ("never becomes a Home entry or counts in Home's count"), its Home bullet and the
badge paragraph say the new rule; `docs/architecture/api.md`'s `GET /api/for-you` line, `data-model.md`'s chat row and
`notifier.md` follow. The badge spec (`2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md`) gets a dated line in
its Amendments pointing here, rather than its body rewritten. A changelog entry,
`docs/changelog/2026-12-23-waiting-chats-on-home.md`.

## Open questions

- **Q:** Should the entry's ago count from when the question was asked, or from when the chat was last active?
  **Default:** when it was asked (`pending_since`), so the entry sorts by how long it has waited, as a card's does.
- **Q:** With several questions in one ask, show all of them in the panel, or the first with "(and N more)"?
  **Default:** all of them; they're short, and the panel is read-only.

## Alternatives considered

- **Count chats on the badge only, not in Home's count.** Rejected in Refine: the header and the badge would show
  different numbers.
- **Chat entries inside `items` as a union.** Every reader of `item.card` would need a guard; a separate list touches
  only what counts or lists.
- **Answer the question on Home.** Out of scope per the brief; the entry opens the chat.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead (Opus 5.5) settles `ForYouChat` in `shared`, then builds the
  backend (`hive.ts`, `db/index.ts`, `notifications/index.ts`, `claude-hive.ts`), the provider and counts
  (`components/forYou.tsx`, `Header.tsx`, `desktop.ts`, and `pages/ForYou.tsx`'s `empty`) and the docs.
- **In parallel, one Sonnet 5.5 subagent** builds `ForYouChatEntry.tsx`, its CSS and its use in `pages/ForYou.tsx`
  against the settled type and the mockup's layout described above, with its tests.
