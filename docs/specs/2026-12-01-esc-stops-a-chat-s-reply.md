# Esc stops a chat's reply

On a card in Refine, Mockup or Spec, and in a project chat, pressing Esc stops the running chat reply, as Stop does. It
works from anywhere on the page except another text field. On a card, it doesn't stop a turn while the reply box is
greyed out (Spec's blind review, or a review's findings being applied), or while the card waits for Claude's API. Those
are left to the Stop button. If the reply it stopped was answering the message you last sent from the reply box, that
message comes back into the box, as long as the box is empty, so you can fix it and send it again. The sent copy stays
in the chat. Anything that already closes on Esc (a menu, a confirm row, New idea, a Delete question) still gets the key
first, and then nothing is stopped. It's done in the page: one hook, `useEscToStop`, calls the same Stop route the
button calls, and a `data-takes-escape` mark on whatever is open tells it to leave the key alone. The server changes in
one place only: an amendment's takeover note is written before your message, so the page's walk back can find it.

## Outcome

**What you get:**

- In a project chat, and on a card in Refine, Mockup or Spec, Esc stops the running reply from anywhere on the page
  except another text field, just as Stop does. This includes while a question card waits. Spec's hands-off turns,
  while the reply box is greyed out, and a card waiting for Claude's API are left to the Stop button. It works on the
  card's page only: the mockup opens in
  a tab of its own (the card page has no mockup frame), and Esc pressed there doesn't reach the card.
- The message you just sent comes back into the empty reply box, with the cursor at its end, ready to fix and send. The
  sent copy stays in the chat.
- An open menu, confirm row, New idea form or Delete question still closes on Esc, and the reply keeps running. This
  includes a project chat's Delete question, which gains its own Esc to cancel.
- DESIGN-PRINCIPLES.md's Keys section describes the key.

**How to verify:**

- Start a new project chat, send a message, and press Esc while the reply streams. The reply stops, with the same line
  Stop leaves. Your message is back in the box with the cursor at its end, and the chat still shows the sent copy. Fix
  it and press Enter: it sends.
- On a Refine card, send a message, type "draft" in the box while the reply runs, then press Esc. The reply stops, and
  the box still says "draft".
- While a reply runs, open the header's New idea form, or the card's ☰ menu, and press Esc. The form or menu closes,
  and the reply keeps running. Press Esc again: now the reply stops.
- Press Esc in each of these cases: nothing happens. No reply is running. The card is in Build and the developer is
  working. The card is in Spec and its review is running. You're typing in a question card's own-words field while
  the reply runs.

## Key decisions

- **Esc presses Stop's own call** (reuses). On a card, Esc runs the same call as the Stop beside Send:
  `LANE_ACTION_CALLS.stop(detail.id)`, reported through `useLaneActionDone("stop")`. In a project chat, it calls
  `api.stopChat(chatId)`. The server, the line a stopped turn leaves, and Retry are all unchanged.
- **On only while a chat reply runs** (extends). On a card, Esc works only when all of these hold: `Chat` draws its own
  reply form (Refine, Mockup, Spec), the view's actions offer `stop`, the box isn't greyed out
  (`replyHint(detail) === null`), and the card isn't waiting for Claude's API (`detail.waiting === null`). So it
  works while a question waits. It doesn't work during Spec's blind review or while a review's findings are applied
  with nothing asked, and the Stop button still stops those. In a project chat, it works while the pane shows Stop
  (`detail.turnRunning && chatId`). It never works in Plan, Build, Check, Try it, Ship or a look-back.
- **Not while you type in another field** (new). Esc stops nothing while focus is in an `input`, `textarea` or
  `select` other than the chat's own reply box. Examples are a question card's own-words or Chat about this field, and
  Make it an idea's Title and Idea. In those fields, Esc is how you'd expect to back out, and none of them handles Esc
  today.
- **One hook, listening on `window` in the capture phase** (new). `useEscToStop` in `components/escToStop.ts`. Because
  it listens in the capture phase, it decides before any other Esc handler runs, and before a confirm row's Cancel can
  unmount it. It acts only on a plain Esc: no modifier key, not a repeat, and not while an input method is picking a
  word. When it acts, it calls `preventDefault()`, and it ignores Esc while its own stop call is still running.
- **Whatever closes on Esc marks itself with `data-takes-escape`** (new). Every component that closes something on Esc
  today puts the attribute on its root while it's open. While any element on the page has the attribute, Esc stops
  nothing. Today's handlers are a mix of `window` listeners and React handlers that call `stopPropagation`, so their
  order against a new listener can't be relied on. A mark in the DOM doesn't depend on that order.
- **What comes back is the last message this page sent from the box, if the stopped reply was answering it** (new).
  The page remembers the last text each chat's reply box sent, in a module-level map, so the memory survives the pane
  remounting after a new chat's first message. On a card, the text is forgotten when that lane's chat unmounts. A walk
  back from the end of the chat checks that this message is what the stopped reply was answering. Answers you picked on
  a question card, and messages the hive sent, never come back.
- **Put back only into an empty box that's open** (new). If the box holds anything other than whitespace when the stop
  call returns, it's left as it is. If the box was greyed out when you pressed Esc (Make it an idea drafting; on a
  card, Esc is off while the box is greyed), nothing is put back.
- **The box takes the cursor when your message comes back** (extends). The focus rule from
  `docs/specs/2026-12-01-cursor-in-the-reply-box-when-a-chat-open.md` gains its one exception, which follows your own
  key press: the box is focused without scrolling, with the cursor at the end. This doesn't happen if another `input`,
  `textarea` or `select` has focus.
- **The Stop buttons don't put anything back** (new). Only Esc brings your message back. The Stop buttons in the lane
  bar, beside Send and in project chats keep doing exactly what they do today.

## Goals

- Stop a reply you regret from the keyboard, without reaching for the mouse.
- Fix a mistyped message and send it again without retyping it.
- Never stop anything by surprise. Esc stops nothing when no reply is running, in a hands-off lane, during Spec's
  hands-off turns while the box is greyed, while a card waits for Claude's API, while a dialog is open, or while you
  type in another field.

## Non-goals

- Esc in Plan, Build, Check, Try it and Ship. Stray key presses there would throw away long turns.
- Esc stopping Spec's blind review, a review's findings being applied, or a wait for Claude's API. One stray key press
  would throw those away too, and a stopped review also ends Review & sign off's request. The Stop button still stops
  them.
- Putting back something the hive sent, such as a review's findings or an amendment's message.
- Any change to what Stop does on the server, or to the line a stopped turn leaves in the chat.
- Removing the sent message from the chat, or rewinding the session to before it.
- Making menus close on Esc when focus is outside them, which they don't do today.

## Design

### When Esc stops

`useEscToStop(replyRef, on, onEsc)` adds a `keydown` listener on `window`, in the capture phase, while `on` is true,
and removes it when `on` turns false. When a key goes down, the hook acts only if all of these hold:

- the key is `Escape`, with no Shift, Ctrl, Alt or Cmd held;
- it isn't `event.repeat`;
- no input method is picking a word (`event.isComposing`, or `keyCode` 229, the same check `TextBox` makes);
- focus isn't in an `input`, `textarea` or `select` other than `replyRef.current` (`document.activeElement`);
- no element on the page has `data-takes-escape` (`escapeTaken()`);
- `onEsc` from an earlier press has finished.

When the hook acts, it calls `event.preventDefault()` and then `onEsc()`. It keeps `onEsc` in a ref, so the listener
isn't added again on every render.

| Where | `on` | `onEsc` |
| --- | --- | --- |
| `Chat` (`components/Chat.tsx`) | the reply form is drawn (not `readOnly`, no `footer`), `stop` is on offer, `!closed` (`replyHint` is null), and `detail.waiting === null` | the Send row's Stop call, then put back |
| `ProjectChatPane` | `detail.turnRunning && chatId`, the same condition the Stop button uses | `api.stopChat(chatId)` through `run`, then put back |

If the stop call fails, its error shows where that component already shows a failed Stop, and nothing is put back.

The rule follows the box, not the kind of turn, so two hands-off turns in Spec still stop on Esc. One is an amendment
turn you haven't taken over, since its box stays open. The other is a review's findings being applied while the spec
writer asks you a question, since the box opens for your reply then. `CardDetail` doesn't say which turn is running,
and the Stop button stops both of them anyway.

### Marking what takes Esc first

`escapeTaken()` is `document.querySelector("[data-takes-escape]") !== null`. These components set
`data-takes-escape` on their root while they're open:

- the header: `NewIdea`, `ProjectFilter` and `HeaderMenu`, while open;
- the card page: `CardMenu` while open, and `DeleteCard`'s confirm row;
- the project chat page: `ProjectChatList`'s Delete confirmation while it shows. It also gains its own Esc to cancel,
  a `window` listener like `DeleteCard`'s that does nothing while the delete runs;
- `ConfirmRow`, whenever it's drawn, including while busy, when Esc does nothing at all;
- elsewhere, to keep the rule true on every page: `LandConfirm`, `CardTile`'s question, `IdeaItem` while editing or
  deleting, the remove confirmation on `Projects`, the missing-folder confirmation on `Board`, and `ProjectPathInput`'s
  folder list while it shows.

Apart from that new Esc, their own Esc handling stays as it is. For a menu, Esc while focus is inside it closes it, as before. If focus is
outside an open menu, Esc does nothing at all, which is safe. A component added later that closes on Esc sets the mark
too. DESIGN-PRINCIPLES.md says so.

### What comes back

`rememberSent(key, text)` stores the trimmed text a reply box has just sent, once the send call has succeeded. The key
is `card:<id>` or `chat:<id>`. For a new chat, `ProjectChatPane` stores it under the id that `newProjectChat` returns,
before `onCreated`, so it's still there after the pane remounts on the chat's own address. The map lives for the
page's lifetime and is lost on a reload.

On a card, `Chat` also forgets `card:<id>` when it unmounts (`forgetSent`, in an effect cleanup keyed on the card's id).
`Chat` is keyed by lane, so it unmounts when the card changes lane, when you open a look-back on the lane strip, and when
you leave the card page. The lane change is the case that matters. Back to Spec outside an amendment, and a parked card
started again, begin a talk turn that writes no chat line of its own, so without this the walk back would pass the old
replies and reach a message the new reply isn't answering. Leaving for a look-back or another page loses the text too,
as a reload does.

The walk relies on the hive's notes about your message coming before it. `Hive.sendMessage` writes an amendment's
takeover note, "You're in the chat, so Sign off is yours for Amendment n.", before your line. A note the hive writes on
its own clock can't be put before it (see the table).

`comesBack(key, chat)` is pure. It's called when you press Esc, before the stop call, and only while the box isn't
greyed:

1. If nothing was sent under `key`, nothing comes back.
2. Walk back from the chat's last line, past every message whose author is neither `you` nor `hive`. These lines are
   the stopped reply's text so far: product owner, designer, spec writer, or project chat. Text still streaming isn't
   a chat line yet.
3. The line reached must be a message from `you` whose text equals what was sent. Otherwise, nothing comes back. An
   error line (`kind: "error"`, which has no author) stops the walk too, so nothing comes back past one.

| Before Esc | Comes back |
| --- | --- |
| You sent A, and the reply is streaming | A |
| You sent A, then B while the reply ran | B |
| You sent A while a question waited, so A talks it over | A |
| You sent A as your first Spec message in an amendment you hadn't taken over | A: the takeover note comes before your line |
| You answered a question card, and the reply goes on | nothing: the answer line isn't what the box sent |
| You sent A, its reply failed or was stopped, and you pressed Retry | nothing: the error line is in the way |
| A's reply finished, and the review's findings are being applied while the spec writer asks you | nothing: the hive's note is in the way |
| You sent A, and a note the hive writes on its own clock, such as setup's "The worktree is set up." early in Refine, landed before the reply's text | nothing: the hive's note is in the way. The sent copy stays in the chat to copy from |
| You sent A on a card, then opened a look-back or left the card page, and came back while the reply still runs | nothing: the text was forgotten when the lane's chat went |
| The card left the lane after you sent A and came back (Back to Spec, a parked card started again) | nothing: the text was forgotten when the lane's chat went |
| You reloaded the page after sending A | nothing |

When the stop call succeeds, the component puts the text back with a functional update, so it sees the box as it is
at that moment: `setText(now => now.trim() === "" ? back : now)`. When the text did go back, the box takes the cursor
after the commit. It's focused with `focus({ preventScroll: true })`, and `setSelectionRange` puts the cursor at the
end. If another typing field has focus, the box isn't focused.

The sent copy stays in the chat, and the session has already read it. Sending the fixed text is an ordinary new
message.

### DESIGN-PRINCIPLES.md, Keys

Two bullets are added after the reply-box bullet, and that bullet gains one clause, "or when Esc puts your message
back in it (below)":

> - **Esc stops a chat's reply,** as Stop does, on a card in Refine, Mockup or Spec and in a project chat, while Stop
>   is shown. It doesn't stop anything while you're typing in another field, on a card whose reply box is greyed out,
>   or on a card that waits for Claude's API. It works on the hive's page only, not in the mockup's own tab. If the
>   reply was answering the message you last sent from the reply box, and the box is empty, that message comes back
>   into it, with the cursor at its end. A chat screen gets this from `useEscToStop` (`components/escToStop.ts`).
> - **Whatever closes on Esc takes it first.** While it's open, its root carries `data-takes-escape`, and Esc stops
>   nothing. Menus, confirm rows, New idea, Delete questions and every dialog do this.

## Open questions

- **Q:** Should the Stop buttons also put your message back? **Default:** no. The brief asked for it from Esc, and the
  lane bar's Stop sits outside `Chat`, which holds the box's text. Esc covers the case of a message you regret right
  after sending it.
- **Q:** Should what the box sent be kept in `sessionStorage`, so that it still comes back after a reload?
  **Default:** no. Reloading in the middle of a reply is rare, and the sent copy is still in the chat to copy from.

## Alternatives considered

- **Put back the chat's last line from you, with no memory of what the box sent.** This is simpler, but it would put
  back a question's answer summary. It would also put back an old message when the hive starts a turn that writes no
  chat line, such as Make it an idea's draft.
- **A bubble-phase listener that checks `defaultPrevented`.** Rejected, because the `window` listeners of the confirm
  rows run in the order they were added, and React's menus stop the key before it reaches `window`. Whether Esc
  stopped the reply would then depend on mount order.
- **A server field naming who started the running turn.** This would be exact, but it would mean changing the shared
  type, the backend and project chats. The walk back, forgetting on a card when the lane's chat goes, and the takeover
  note's order settle the cases found, and a note on its own clock is accepted as a case where nothing comes back.
- **Esc whenever Stop is shown, Spec's hands-off turns included.** Rejected in review: a stray press would throw away
  a review, a review's findings being applied, or a wait for Claude's API, and it would end Review & sign off's
  request.
- **Esc only when the running turn answers a message of yours** (the walk `comesBack` makes). Rejected in review in
  favour of the simpler rule: a greyed box, or a wait for Claude's API, means no Esc.
- **Esc from anywhere, even while you type in another field,** or **only from the reply box or the bare page.**
  Rejected in review. In the first, Esc in a question card's field stops the reply when you meant to back out. The
  second goes against "anywhere on the page", which you chose in Refine.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One new module (`escToStop.ts`, with its test), two call sites (`Chat` and
  `ProjectChatPane`), a one-attribute mark on about a dozen components, a small Esc-to-cancel on `ProjectChatList`'s
  Delete confirmation, and the doc bullets. It's one frontend thread
  whose edits depend on the hook's shape, and the marks are too small to be worth a brief to a subagent. In the hive,
  the developer builds it itself.

## Amendments

- 2026-12-01: What comes back gains a row: a hive note written on its own clock, such as setup's, landing between your message and the reply's text means nothing comes back. You chose to keep it as built: the walk stops at any hive line, and setup's note can't be moved before your message.
- 2026-12-01: What comes back says a card's sent text is forgotten when its lane's chat unmounts (a lane change, a look-back, leaving the card page), with two table rows. The keeper's fix for Back to Spec and a restarted parked card, whose turns write no chat line, needed it.
- 2026-12-01: The lead and What comes back say the hive writes an amendment's takeover note before your message, with a table row where A comes back. You chose this over letting the walk pass hive notes, which brought back an old message during a review.
