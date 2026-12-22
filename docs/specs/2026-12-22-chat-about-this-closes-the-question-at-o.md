# Chat about this closes the question at once

Today Chat about this swaps the question card's options for a message box inside the card, with Back to the question,
and the question stays open until you send. In Claude Code, Chat about this closes the question at the press and you
talk in the ordinary prompt. This makes the hive do the same, everywhere the button shows: the press alone closes the
question unanswered and puts the cursor in the chat's own reply box. Where the session can wait for you (Refine,
Mockup, Spec, project chats) it's told at once and ends its turn; where its turn must end with a report (Plan, Build,
Check, an amendment's own turn) the turn keeps waiting, and a reply box under the chat takes your words to it.

Revisits `docs/specs/2026-11-29-chat-about-this.md` and `docs/specs/2026-11-30-chat-about-this-works-like-claude-code-s.md`
(changelog `2026-11-29-chat-about-this`, `2026-11-30-chat-about-this-talk-wording`).

## Outcome

**What you get:**

- Chat about this closes the question at the press, on the card page, in a project chat and on Home. No message box
  opens inside the question card, and there's no Back to the question.
- In Refine, Mockup, Spec and project chats the session says it waits for your words and ends its turn; you then talk
  in the reply box as usual, and it asks again, reworded, once the talk has settled it.
- In Plan, Build, Check and an amendment's turn, a reply box shows under the chat while the turn waits for your words;
  what you send reaches the turn, which asks again or carries on, and still ends with its report.
- The chat's history keeps "Not answered, to talk it over:" with the question, written at the press.

**How to verify:**

- On a Refine card with a question, press Chat about this: the question card is gone, the note shows in the chat, the
  cursor is in the reply box, and the product owner's turn ends with Home saying it waits for your reply. Type a
  message: it goes as an ordinary message, and the product owner replies to it.
- On a Build card with a question, press Chat about this: the question card is gone, a reply box shows under the
  chat with the cursor in it, and the card still shows ● needs you. Send words: the box goes, and the developer asks
  again with its reply in the question, or carries on.
- On Home, press Chat about this on a Spec card's question: the card page opens with the question closed and the
  cursor in the reply box. (A project chat's questions never reach Home; its press is in the chat itself.)
- The spec keeper's questions, a question asked while a review is applied, and permissions still show no Chat about
  this; typing in the reply box while a question waits still talks it over with your words, as today.

## Key decisions

- **The press is its own request** (extends). `POST` answer takes a new body `{ talk: true }`, beside `{ chat }`,
  `{ answers }` and `{ allow }`. It carries no words; `canChatAbout` still decides where it's allowed, for server and
  page alike. `{ chat }` stays for the reply box while a question waits and for the reply box under a Plan, Build or
  Check chat.
- **Talk lanes end the turn at the press** (diverges from today's words-first path). `canUseTool` returns
  `{ behavior: "deny", message }` with no `interrupt`, as today, but with a new `talkResult` text: they want to talk it
  over and will write in the chat; say so in one line, call `set_status` waiting, end the turn, and don't ask again
  until the talk has settled it. Your next message is ordinary, through `sendMessage`. No interrupt, for the reason
  `2026-11-29-chat-about-this` gave: it would throw the turn's work away.
- **Ask-again lanes keep the question's waiter open** (new). The press stamps the pending row `talking: true` and
  leaves `canUseTool` waiting. The page reads the stamp: no question card, a reply box under the chat instead. There's
  no way back to the question, as in Claude Code, and its options are out of sight while you write. Your
  words resolve the waiter with `{ chat }` and today's `ask-again` text, byte for byte.
- **The note is written at the press** (extends). `chatNote` goes into the chat when the question closes, not when you
  send; your words show later as your own line, as any message does.
- **The card stays ● needs you while it talks in an ask-again lane** (reuses). A `talking` row is still open pending,
  so Home keeps the entry, and nothing about the card's state changes until you write.
- **The question card's own message box goes** (breaking, inside this repo). `PendingCard` loses its `chatting` state,
  the box, Back to the question, and the `files`, `commands`, `inHistory` and `talkInReplyBox` props that served it;
  every caller drops them. Chat about this's `/` list goes with the box: the reply box's own list is the one.

## Goals

- One press closes the question, as in Claude Code, and you talk in the box you always talk in.
- Hands-off turns still end with their report.

## Non-goals

- The spec keeper's questions, permissions and questions asked while a review is applied: they keep having no Chat
  about this.
- Typing in the reply box while a question waits: it keeps talking the question over with your words, as now.
- A code check that holds a re-ask back: when to ask again stays the model's call, as `2026-11-30-chat-about-this-talk-wording` settled.

## Design

### The press: `{ talk: true }`

`Hive.answer` routes `{ talk: true }` to a new `talkAbout(pending)`, beside `chatAbout`; `ProjectChats.answerQuestion`
does the same for a chat. Both refuse as `chatAbout` does (moving card, a question `canChatAbout` refuses: 400), and
refuse a second press on a row already `talking` (409, "You're already talking it over."). `{ answers }` on a
`talking` row is refused too, with a 409, "You chose to talk this over: write in the chat.", since a page that hasn't
seen the stamp yet (another device, Home) may still show the options; there's no way back to the question.

**Talk wording** (`chatWording` gives `talk`: Refine, Mockup, Spec outside an amendment; every project chat):

1. The row is answered with `{ talk: true }`, `pending.updated` (or `projectChat.pending`) sends `null`, and the chat
   gets `chatNote(questions)`.
2. With a waiter: it resolves, the card goes ▶ working, and `canUseTool` returns the deny with `talkResult()` plus
   `sayWaiting("talk")` for a card (not for a project chat, which has no `set_status`, as today).
3. With no waiter (a restart, an aborted call): nothing is delivered. The question is closed and the session idle;
   your next message starts a turn as any message does. A session that had asked and then lost its turn needs nothing
   more: your words follow its question in the transcript. The card stays ● needs you, with Home's usual line for
   its lane (it says neither ready nor waiting, since the question's arrival cleared `turnStatus`), so Good and the
   other buttons go ahead without asking, as on any turn that said neither.

`talkResult()` says, in Claude Code's own spirit: the person chose to talk these questions over instead of answering;
they'll write in the chat. Write one short line saying you're listening, call `set_status` waiting with what you're
waiting for, and end your turn. Don't use AskUserQuestion until the talk has settled things; then reformulate and ask
again, leaving out what's decided. Replying in prose is right here (the same carve-out the talk text has today).

The reply box needs nothing new: with no open question, `sendMessage` delivers your words as an ordinary message, and
one sent while the short closing turn still runs joins it as a follow-up, as today.

**Ask-again wording** (Plan, Build, Check, and an amendment's own turn):

1. The row gets `talking: true` (a column on `pending`, carried on the question item as `talking?: true`, so
   `pending.updated` and every reader of the item see it). It stays open; the waiter stays as it is.
2. The chat gets `chatNote(questions)`. The card stays needs-you.
3. Your words come through `{ chat }` on that row, the existing `chatAbout` path, minus its note (already written):
   with a waiter, today's deny with `chatResult(text, "ask-again")`; with none, `chatAsMessage(..., "ask-again")` as a
   new turn, as today. `chatAbout` accepts `{ chat }` on a `talking` row as before.
4. Commands stay refused there (`refuseCommand` with `ask-again`).

In an amendment the card is in Spec, which already has a reply box: `sendMessage` finds the open `talking` row,
`canChatAbout` allows it, and the existing chat path sends your words to it, before the takeover, so the amendment
still signs off on its own.

### The page

- **`PendingCard`**: Chat about this calls `answer(item.id, { talk: true })` and then the caller's `onTalk()`, which
  puts the cursor in the reply box (focused inside the tap, so iOS raises the keyboard). A `talking` item renders no
  question card at all.
- **Card page, talk lanes** (`Chat.tsx`): `onTalk` focuses `replyRef`, the dock's box on the phone, at the end of what
  it holds. The placeholder "Talk it over: the question stays unanswered" stays for a question that's still open.
- **Card page, Plan, Build, Check**: while `detail.pending?.talking`, the read-only footer shows a talk box: a
  `TextBox` with images and the @ list, placeholder "Your words for the <role>: the question stays unanswered", Send,
  and Stop where it shows today. Send posts `{ chat }` to the pending item. On the phone it sits in the dock, which
  otherwise holds no reply box in these lanes. `useFocusOnArrival` focuses it, as it does the reply box.
- **Project chat** (`ProjectChatPane.tsx`): `onTalk` focuses its reply box.
- **Home** (`ForYouEntry.tsx`): Chat about this posts `{ talk: true }`, then navigates to the card page (`FROM_FOR_YOU`
  state). Home has only cards' questions, never a project chat's, so it never opens a chat. Arrival focuses the reply box, or the talk box: `useFocusOnArrival`'s "while a question
  waits" condition reads "an open question that isn't `talking`". On touch the keyboard doesn't rise after a
  navigation; the box is there to tap.
- **Home's entry for a `talking` card** keeps its place and count, and its line reads "Not answered, to talk it over:
  <question>", with the card's title opening the card.

### Docs

- `CONCEPT.md`, Where You Come In's "Any session's question" paragraph: the press closes the question; chat lanes
  end the turn and wait for your words in the reply box; Plan, Build, Check and an amendment's turn keep waiting with
  a reply box under the chat.
- `docs/architecture/questions-and-permissions.md`, the Chat about this bullet: `{ talk: true }`, `talkResult`,
  `talking`.
- `DESIGN-PRINCIPLES.md`, Phone: "Chat about this puts the cursor in the dock's reply box where the dock has one;
  elsewhere it opens the question card's own box" becomes "puts the cursor in the chat's reply box, or the talk box";
  Card page's "Under a chat with no reply box" notes the talk box.
- `docs/architecture/data-model.md`: `pending.talking`. `docs/architecture/api.md`: the new body.
- A changelog entry, `chat-about-this-closes-at-once`, citing the two earlier entries.

## Open questions

- **Q:** What does Home's entry for a `talking` card say? **Default:** "Not answered, to talk it over: <question>",
  with no buttons of its own; the title opens the card, where the talk box takes the cursor.
- **Q:** Should a talk-lane press with no waiter (after a restart) tell the session anything? **Default:** no; your
  next message follows its question in the transcript, which is context enough.

## Alternatives considered

- **Interrupting the turn at the press** in talk lanes. Throws the turn's work away, as the first Chat about this spec
  found; a deny with "end your turn" keeps it.
- **Closing the question in Plan, Build and Check and sending your words as a new turn.** The turn would end without
  its report and the card would stop. Keeping the waiter open is what lets it carry on.
- **Showing the question and its options read-only above the talk box, with Back to the question** (from the blind
  review). Rejected by the person: no way back, as in Claude Code, and the options are out of sight while you write.
- **No `talking` state: in Plan, Build and Check the press only hides the card and focuses a page-side box, and the
  question closes when you send** (from the blind review). Rejected by the person in favour of the design as written.
- **Keeping the question card's box for Plan, Build and Check only.** Two behaviors for one button; the brief asked
  for the box to go everywhere.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk, then docs.** The lead builds the backend (`{ talk: true }`, `talkAbout`,
  `talkResult`, the `talking` column and item field, both in `hive.ts` and `chats/index.ts`) and settles the shared
  types in `packages/shared/src/index.ts`. Then one subagent builds the page against them: `PendingCard.tsx`,
  `Chat.tsx`'s talk box and dock, `ChatLog.tsx`, `ProjectChatPane.tsx`, `ForYouEntry.tsx`, `focusOnArrival.ts`.
  The lead writes the docs and changelog while it runs.
- **Opus 5.5 lead, Sonnet 5.5 for the page.** The backend carries the `(new)` waiter-stays-open decision and the
  wording; the page transcribes a settled API.
