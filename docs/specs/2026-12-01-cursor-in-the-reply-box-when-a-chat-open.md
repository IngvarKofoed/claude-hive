# Cursor in the reply box when a chat opens

When you open a project chat, or a card whose lane has a reply box (Refine, Mockup, Spec), the cursor goes into the
reply box, so you can type without clicking first. This happens only when you arrive: opening the page, picking a chat,
or the card moving to a new lane while you're on its page. After that, nothing on the page takes focus from where you
put it. No focus moves while a session's question waits or while the box is greyed out. One small hook,
`useFocusOnArrival`, does this for the card page's `Chat` and the project chat's `ProjectChatPane`, and the rule is
added to DESIGN-PRINCIPLES.md's Keys section so new chat screens follow it.

## Outcome

**What you get:**

- The cursor is in the reply box when you open a project chat (Chat on Home or the Board, a chat picked in the list,
  New chat), or a card in Refine, Mockup or Spec, once it has loaded.
- A card that moves to Mockup or Spec while you're on its page (Good, Good · skip to Spec) puts the cursor in the new
  lane's reply box.
- Focus moves at no other time. A streamed reply, a new chat line, an answered question or a greyed box coming back
  never moves the cursor.
- DESIGN-PRINCIPLES.md's Keys section states the rule.

**How to verify:**

- Press Chat on a project's heading on Home when none of its chats asks: the new chat opens and you can type at once,
  without a click. Pick an earlier chat in the list: once it loads, typing goes into its box.
- Open a Refine card from the Board and start typing: the words go into the reply box. Press Good · on to Mockup: the
  Designer's reply box has the cursor.
- Open a card or chat where a question is waiting, or a Spec card while its review runs: the reply box doesn't have
  focus. Answer the question, or wait for the review to finish: it still doesn't.
- On a Refine card, click into the brief's text while the product owner is still replying: when the reply ends, focus
  is still where you clicked.
- Open a card in Plan, Build, Check, Try it, Ship or Done, or look back at a finished lane: no text box has focus,
  Try it's feedback box included.

## Key decisions

- **One hook, `useFocusOnArrival`** (new). A new hook in `components/focusOnArrival.ts`. It takes the box's ref, an
  arrival key, and whether the box may take focus now, and focuses the box at most once per key. `Chat` and
  `ProjectChatPane` call it, and a new chat screen calls it too. It is used in place of `autoFocus`, which can't wait
  for the chat to load and scrolls the page when it focuses.
- **An arrival is decided once** (new). The hook decides when the arrival key first appears. If the box mustn't take
  focus then, because a question waits or the box is greyed, nothing focuses until the next arrival. This is what
  keeps a review that ends, or a question you answer, from moving the cursor.
- **Any waiting item blocks focus** (new). The rule is `pending === null`, whatever the item's kind. Typing doesn't
  always mean Chat about this: a permission, or a question asked while a review is applied, takes the reply box's
  text as its answer. Either way, the question card is the thing to act on first.
- **Never from a field you're typing in** (new). The box doesn't take focus if another `input`, `textarea` or
  `select` already has it. For example, a lane change made in another tab won't pull the cursor out of New idea's
  title.
- **Focus without scrolling** (new). `focus({ preventScroll: true })`. In two columns, the reply box is already in
  view. Below 60rem, where the columns stack, scrolling to the box would hide the card's top band, and typing scrolls
  the box into view anyway.
- **On the card page, mounting the lane's chat is the arrival** (reuses). `Chat` is already keyed by lane
  (`key={detail.lane}`), and the Card page mounts it afresh for a new card and when you come back from a look-back. The
  key `${detail.id}/${detail.lane}` names the arrival, and nothing else needs to change.
- **The project chat pane sees only its own chat** (extends). `ProjectChat` passes `live` to the pane only when
  `live.detail.id === chatId`, and shows "Loading the chat…" until then. Today, for one render after you switch chats,
  the pane holds the previous chat's state. That would let the previous chat's question decide whether the new chat
  gets focus.
- **The rule is written in DESIGN-PRINCIPLES.md** (extends). It goes in the Keys section, beside the TextBox rule, and
  names the hook.

## Goals

- You can type straight away after opening a chat, from the keyboard alone.
- Focus never jumps while you're reading, answering a question, or working somewhere else on the page.
- A chat screen added later follows the same rule, because the doc and the hook make it easy to find.

## Non-goals

- Try it's Send back box, and every form that isn't a chat: New idea, the Ideas page, the Ideas lane's editor, Make it
  an idea, Settings, the rulebook editor.
- Focus on a question card while one waits, such as its first option or its own-words field.
- New keyboard shortcuts, such as a key that jumps to the reply box.
- How keys behave in the box. `TextBox` already settles that.
- Phones and touch screens.

## Design

### When you arrive

You arrive at a chat's reply box when:

- the card page shows a card's lane view: the card has just loaded, its lane has changed while you're on the page, or
  you're coming back from a look-back;
- the project chat page shows a chat, or a new chat, that it didn't show before: you opened the page, picked a chat in
  the list, pressed New chat, or the first message of a new chat made the chat and the page moved to its address.

The reply box takes focus when you arrive, unless one of these holds at that moment:

- a pending item waits (`detail.pending !== null`);
- the box is greyed: on a card, `replyHint(detail) !== null` (Spec's review is running or being applied); in a project
  chat, `drafting` (Make it an idea is drafting);
- another `input`, `textarea` or `select` has focus.

The hook only decides when you arrive. A turn starting or ending, a streamed reply, a chat line, `pending.updated`, a
review that finishes, a reconnect's refetch: none of these changes the arrival key, so none of them moves focus.

### `useFocusOnArrival`

```ts
export function useFocusOnArrival(
  ref: RefObject<HTMLTextAreaElement | null>,
  arrival: string | null, // what you arrived at; null until it has loaded
  allowed: boolean,       // nothing waits, and the box isn't greyed
): void
```

An effect keeps the last key it handled in a ref. When `arrival` is not null and differs from that key, it records the
new key first. Then, if `allowed` is true and focus isn't in another text field, it calls
`ref.current?.focus({ preventScroll: true })`. If `allowed` later turns true for the same key, the effect does
nothing. Without a box (`ref.current` null), nothing happens.

### Card page

`Chat` (`components/Chat.tsx`) gets a `replyRef`, passes it to its `TextBox` (React 19 passes `ref` as a prop, as
NewIdea's already does), and calls:

```ts
useFocusOnArrival(replyRef, `${detail.id}/${detail.lane}`, !closed && detail.pending === null);
```

`Chat` draws a reply box only in Refine, Mockup and Spec. Plan, Build, Check and Ship are `readOnly`, and Try it
replaces the form with `footer`. In those lanes the ref stays null and the hook does nothing. Ideas and look-backs
draw `PastChat`, which has no box. So no lane check is needed.

When the lane changes, `card.updated` takes `Chat` to the new lane before the refetch brings the new lane's chat. So
for a moment the hook reads the old lane's `pending`. Every move into these lanes happens with nothing pending (Good
and Start are greyed while a question waits, and Back to Spec and Send back come after a turn that has ended), so
this is safe.

### Project chat page

`ProjectChatPane` gets a ref on its `TextBox` and calls:

```ts
const arrival = chatId === undefined ? "new" : detail?.id === chatId ? chatId : null;
useFocusOnArrival(replyRef, arrival, !drafting && (detail?.pending ?? null) === null);
```

`ProjectChat` (`pages/ProjectChat.tsx`) works out `shown = live && live.detail.id === chatId ? live : null` and uses
it in two places: for `loading`, and as the pane's `live`. When you go from a chat to New chat, the pane then gets
`live: null` straight away, instead of the old chat's log and question for one render. The pane's key is unchanged.
When you switch from one chat to another, the pane already unmounts behind "Loading the chat…" and mounts again once
the chat has loaded.

Known limit: pressing New chat while you're already on an empty new chat changes nothing, so focus stays on the
button.

### DESIGN-PRINCIPLES.md, Keys

One bullet is added after the TextBox bullets:

> - **A chat's reply box takes the cursor when you arrive:** you open a project chat or a card whose lane has a reply
>   box, you pick a chat, or the card moves to a new lane while you're on its page. It doesn't while a question
>   waits, when the box is greyed out, when you're typing in another field, or on any live update afterwards. A chat
>   screen gets this from `useFocusOnArrival` (`components/focusOnArrival.ts`).

## Open questions

- **Q:** When a card moves to Spec for an amendment while you're on its page, should the box take focus? Writing in
  the chat takes the amendment over, and Sign off becomes yours. **Default:** yes. The box is the same box, focus sends
  nothing, and keeping one rule for Spec is simpler.
- **Q:** Should coming back from a look-back ("Back to Refine") count as arriving? **Default:** yes. You're opening
  the lane's chat again, and the card page mounts it afresh anyway.

## Alternatives considered

- **`autoFocus` on the `TextBox`.** This is the smallest change, and PendingCard already uses it for Chat about this.
  It was rejected because it fires when the box mounts, not once the chat has loaded, and it scrolls the page to the
  box.
- **A `focusOnArrival` prop on `TextBox`.** This would make the rule easier to find, but `TextBox` would then have to
  merge its own ref with the caller's ref (NewIdea passes one). A hook beside the two callers is simpler.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One hook, two call sites, a one-line gate in `ProjectChat`, and a doc bullet: one
  small thread with no chunk worth handing off. In the hive, this means the developer builds it itself, with no
  subagents.
