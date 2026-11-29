# Chat about this

Every question a session asks with `AskUserQuestion` gets a **Chat about this** button, as Claude Code's own question
prompt has. Pressing it turns the question card into a message box. What you write goes to the session with the
question closed unanswered, in one step, and the session carries on the talk and can ask again. The reply box, while a
question waits, now does the same thing instead of answering every question with your text. Under the hood the
waiting `canUseTool` call returns a **deny without interrupt** whose message is your words. The session's turn keeps
running and reads them as the question's result, so a hands-off developer doesn't stop and a chat lane doesn't lose
its turn.

## Outcome

**What you get:**

- A **Chat about this** button on every session question: on the card page in Refine, Mockup, Spec, Plan, Build and
  Check, in For you, and in project chats. It isn't on the spec keeper's questions, on permission requests, or on a
  question the spec writer asks while it applies a review.
- Pressing it turns the question card into a message box. Send closes the question unanswered and gives your message
  to the session, which replies and can ask again. The chat shows a note naming the question as not answered, then
  your message as yours.
- Typing in the reply box while a question waits does the same as Chat about this. You answer a question only
  through its options and own-words fields. The exception is a question asked while a review is applied, which the
  reply box still answers.

**How to verify:**

- On a Refine card with a question waiting, press Chat about this, write "What would per printer mean here?" and
  Send. The question card goes, the chat shows the note and your message, and the product owner replies to what you
  wrote. Do the same by typing in the reply box instead: same result.
- On a Build card with a developer question, use Chat about this from For you. The entry leaves For you, the card
  shows ▶ working, and the developer asks again. Its new For you entry carries the developer's reply to what you
  wrote, in the question or its options. The card doesn't stop.
- In Spec, a question the spec writer asks while it applies a review shows no Chat about this, and the reply box
  answers it. During an amendment, outside a review, use Chat about this on the spec writer's question and let it
  finish. The amendment still signs off on its own, and no "Sign off is yours" note appears.
- Restart the hive while a question waits, then use Chat about this. The session gets your message as a new turn and
  replies to it.

## Key decisions

- **The open question returns a deny without interrupt** (extends). The waiting `canUseTool` call resolves with your
  message and returns `{ behavior: "deny", message }`, with no `interrupt`. The turn keeps running, and the session
  reads the message as the question's result. The hive already refuses the setup's and the blind reviewer's questions
  this way. Claude Code's own Chat about this also ends the question as a rejected tool use. Interrupting instead
  would end a Plan, Build or Check turn without its report, and the card would stop.
- **A third answer shape, `{ chat: string }`** (extends, shared type). `AnswerBody` becomes
  `{ answers } | { allow } | { chat }`, and `ChatAnswerBody` becomes `{ itemId, answers } | { itemId, chat }`. The
  routes stay the same (`POST /api/for-you/:itemId`, `POST /api/chats/:id/answer`), the way `good` carries its
  variants in its body. The pending row stores `{ chat }` as its answer, so it counts as answered.
- **The reply box talks; it no longer answers** (diverges). `docs/specs/2026-11-26-board-refine-chat.md` made a
  message typed while a question waits the answer to every question. Now it goes the Chat about this path, on cards
  (`Hive.sendMessage`) and in project chats (`ProjectChats.send`). Your text often isn't an answer to each question,
  and the model reads `answers` as settled choices.
- **What the session is told depends on whether it can wait for your reply** (new). Two wordings ride in the deny
  message. **Talk** is for Refine, Mockup, Spec and project chats: reply, and ask again once it's clear. **Ask again**
  is for Plan, Build and Check, and for an amendment's own turn. You can't answer the session's text there, and you
  often see only its next question, in For you. So the session asks again with `AskUserQuestion` and puts its reply
  into that question, in its text or its options' descriptions. It may carry on instead if your message settles it,
  and it doesn't end the turn to wait. An amendment turn counts as Ask again because it ends with a report, and
  writing in the Spec chat would take the amendment over. The wording lives in code, not in role files: a role file reaches only new sessions, and the
  session needs the words exactly when it reads your message.
- **A question whose turn is gone gets the message as a new turn** (reuses). Next to `answerAsMessage`, a
  `chatAsMessage(questions, text, wording)` repeats the question and its options, says you didn't answer yet, gives
  your words and the same guidance. `Hive.answer` and `ProjectChats.answerQuestion` send it with `deliver`, as they
  send a late answer today.
- **The spec keeper's questions and permissions don't get it** (extends). `PendingCard` shows the button only on a
  `question` item without `issueIds`. The server refuses `{ chat }` on a keeper item or a permission with a 400. No
  session waits on a keeper question, and an own-words answer already reaches the keeper.
- **No chat while a review is applied** (extends). A question the spec writer asks while `card.reviewApplying` is
  set is stamped `duringReview: true` when it opens, beside `issueIds` on the question item. It gets no button, the
  server refuses `{ chat }` on it, and the reply box answers it as today. Chatting would let the apply turn end with
  the decision open. The hive would then mark the review applied, or sign an amendment off and move it to Plan. The
  stamp is on the item, so the card page, For you and a restart all see it.
- **Chatting about an amendment's question doesn't take it over** (reuses). The reply box's chat path returns before
  `sendMessage` sets `takenOver`, as answering does today. The button's path never touches the amendment.
- **One component carries the button** (extends). `QuestionCard` in `PendingCard.tsx` gets the button and the
  message box, so the card page, For you and project chats all get it from the one change.

## Goals

- Let you talk a question over before you answer it, wherever a session asks one.
- Keep the question flow intact: the session's turn carries on, hands-off lanes don't stop, and amendments still sign
  off by themselves.
- Make the chat read right afterwards: a question you didn't answer doesn't look answered.

## Non-goals

- The spec keeper's questions in Check and on a blocked build (Keep it as built / Change the code).
- Changing how options, multi-select or own-words answers work on the question card.
- Permission requests (Allow / Deny).
- Chatting about a question the spec writer asks while it applies a review.
- The setup's, the blind reviewer's, the keeper's and the feedback reader's questions, which are refused today.
- The manager ladder, which isn't built. Once it is, a question it forwards to you is an ordinary question item and
  gets the button with no further change.

## Design

### The question card

`QuestionCard` gets a secondary **Chat about this** button beside Send. Pressing it swaps the card's body (the
options and own-words fields) for a textarea labelled "Your message". Below it are **Send** (primary, enabled once
there's text) and **Back to the question**, which restores the options with your picks as you left them. Enter sends
and Shift+Enter makes a new line, as in the reply box. Send calls the card's `AnswerFn` with `{ chat: text }`.
`ProjectChatPane`'s `answer` maps that to `api.answerChat(chatId, { itemId, chat })`. A failed send shows through
`onError` and keeps your text, as a failed answer does now.

`PendingCard.module.css` styles the message box with tokens only. The button is hidden when `item.issueIds` or
`item.duringReview` is set.
`PermissionCard` doesn't change.

### The reply box

The card's `Chat` and the project chat's composer don't change how they send. The server decides what a message
means. While a question you can chat about waits, the reply box's placeholder reads "Talk it over: the question stays
unanswered", so the change is visible before you press Send.

### On the server: cards

`canUseTool` stamps a question `duringReview: true` when the asking session is the spec writer and
`card.reviewApplying` is set. `Hive.answer(itemId, body)` accepts `{ chat: string }` (trimmed, non-empty) on a
question item without `issueIds` or `duringReview`, and refuses it otherwise. It stores the answer, emits `pending.updated` with `null`, and writes two chat lines in the
asking session's lane:

1. a hive note, `addNote`: "Not answered, to talk it over:" followed by each question's text on its own line;
2. your words, `addChat(…, "you", text)`.

Then it resolves the live waiter with the body and sets the card working, or, with no waiter (a restart, or an
aborted `canUseTool`), delivers `chatAsMessage(…)` to the session.

`canUseTool`, when the resolved body is `{ chat }`, returns:

```ts
{ behavior: "deny", message: chatResult(text, wording) }   // no interrupt: the turn carries on
```

`wording` is `"talk"` when `CHAT_LANES` includes the session's lane and `this.amending(card)` is null, otherwise
`"ask-again"`. The two texts:

- **talk:** "The person didn't answer. They want to talk it over first, and wrote: … Reply to them; they can answer
  you in the chat. Once it's clear, ask again with AskUserQuestion, with options that fit what you've learned."
- **ask-again:** "The person didn't answer. They want to talk it over first, and wrote: … They can't answer your
  text here, and they often see only your next question, in For you. So ask again with AskUserQuestion and put your
  reply to what they wrote into the question itself, in its text or its options' descriptions, with options that fit
  what you've learned. Or carry on if their message settles it. Don't end your turn to wait for them."

`Hive.sendMessage`, while a question waits that has neither `issueIds` nor `duringReview`, writes the same two lines
and goes through the same path as `answer(open.id, { chat })` (with `alreadyInChat` covering your line). It then
returns before the amendment takeover. A `duringReview` question is still answered with your text, as today. So the
Spec guard that lets a message through during a review's apply turn "when it answers a question" is unchanged: the
only question that turn can have open is a `duringReview` one.

### On the server: project chats

`ProjectChats.answer` accepts `{ chat }` beside `answers`. `send`, while a question waits, takes the chat path
instead of answering every question. Both write the same note (author `hive`) and your line. The waiter's `resolve`
takes the `AnswerBody`-shaped result, and the chat's `canUseTool` returns the deny with the **talk** wording. With no
waiter, `answerQuestion` delivers `chatAsMessage(…, "talk")`.

### What doesn't change

- A question still ends a Review & sign off request when it opens. Chatting about it doesn't start one again.
- Stop while a question waits still withdraws it (`dropOpenPending`).
- For you lists a question until it's answered or chatted about. The entry then leaves. A new question from the same
  session is a new entry, and in Plan, Build and Check it carries the session's reply, as the ask-again wording asks.
  For you itself doesn't change.

### Docs this changes

- `ARCHITECTURE.md`, Questions and Permissions: a bullet on Chat about this. It covers the deny without interrupt,
  the two wordings and when each applies, the reply box, the `duringReview` exception, and the turn-gone path. The API list adds "or chat about" to
  `POST /api/for-you/:itemId` and `{ itemId, chat }` to `POST /api/chats/:id/answer`.
- `CONCEPT.md`, Where You Come In: one line saying any session's question can be talked over with Chat about this, or
  by typing in the reply box, and that the session asks again. Amendment: "Answering its questions, or chatting about
  them, doesn't change that."
- A changelog entry, `chat-about-this`, citing `2026-11-26-board-refine-chat` for the reply box rule it reverses.

## Open questions

- **Q:** Should the note name the questions, or just say "You didn't answer the question"? **Default:** name them,
  one per line. The question card disappears once it's closed, and the note is the only place the history keeps what
  was asked.
- **Q:** In Plan, Build and Check, may the session carry on without asking again when your message settles the
  question ("just pick the one the spec says")? **Default:** yes, the ask-again wording allows it. Forcing a re-ask
  would only cost you a click.
- **Q:** After Chat about this from For you on a Refine, Mockup or Spec card, should the page jump to the card?
  **Default:** no, it stays on For you. When the session has replied, the card comes back as a "your turn" entry.

## Alternatives considered

- **Interrupt the turn and send your message as a new turn.** Simpler to reason about, but a Plan, Build or Check
  turn interrupted mid-run ends without its report and the card stops. In a chat lane it throws away the turn's work.
- **Answer the question with your words and a flag.** The model reads `answers` as decisions made, so a question you
  wanted to discuss would read as settled.
- **A separate route, `/for-you/:itemId/chat`.** It's the same item with a different body, so the existing route
  takes it as a third shape.
- **The guidance in each role file.** Seven roles would need it, a role file reaches only new sessions, and the
  session needs it at the moment it reads your message.
- **Chat during a review's apply turn, with the ask-again wording or an ended turn counted as unfinished.** You
  chose to leave chat out of the apply turn instead, so its question keeps today's behavior.
- **Show the session's reply on the For you entry, or open the card after Chat about this.** You chose to have the
  session carry its reply in the new question, which needs no page change.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead settles the `{ chat }` shape and the `duringReview` stamp in
  `packages/shared/src/index.ts`,
  then builds the backend: `canUseTool`, `answer` and `sendMessage` in `hive.ts`, `chatResult` / `chatAsMessage`,
  `chats/index.ts`, the routes, and their tests. In parallel, a subagent builds the frontend against the settled
  type: `PendingCard.tsx` and its CSS module, `ProjectChatPane.tsx`, the reply box placeholders, and their tests.
- **Opus 5.5 lead, Sonnet 5.5 for the frontend.** The lead carries the deny-without-interrupt and wording decisions.
  The frontend is a bounded component change with a settled API.
