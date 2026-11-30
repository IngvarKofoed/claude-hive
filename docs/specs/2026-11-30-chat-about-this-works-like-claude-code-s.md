# Chat about this works like Claude Code's

In Refine, Mockup, Spec and project chats, Chat about this should start a conversation: the question goes away, the
session answers what you wrote in plain words, and then it waits for you. Today it asks again straight away. The
**talk** text the hive returns as the closed question's result says "Reply to them… Once it's clear, ask again with
AskUserQuestion". It never tells the session to end its turn, and the role files say "never in your reply". On the
dark theme card the product owner called `AskUserQuestion` six seconds after your "All chats, what is the
compare?", writing nothing in between, and then did it again. The fix is wording. The talk text takes Claude Code's
own Chat about this sentences, says to reply and end the turn, and drops "ask again" as the next step. The four
talk-lane role files say that their asking rule doesn't stop a session from answering you. No code holds a re-ask
back, just as Claude Code has none.

## Outcome

**What you get:**

- In Refine, Mockup, Spec and project chats, Chat about this (or typing in the reply box while a question waits)
  gets a plain-words reply to what you wrote, in the chat, and no new question card in that turn. The card then
  waits for you as "your turn".
- You can keep talking for as many messages as you like. The session asks again, reworded to fit what it learned,
  once the talk has settled things.
- Plan, Build and Check, and an amendment's own turn, behave as they do today: the session asks again at once, with
  its reply in the question.

**How to verify:**

- On a Refine card with a product owner question waiting, press Chat about this and write "What does the second
  option mean?". The question card goes, and the product owner explains in the chat with no new question card. For
  you shows the card as "your turn" with "Reply to the product owner, or say Good.".
- Write a follow-up in the reply box ("How is that different from the first?"). It answers again without asking.
  Then write "OK, that's clear, ask me again". A question card comes back, reworded to fit the talk.
- On that card's Sessions page, the result under the closed question begins "The person wants to clarify these
  questions". On a Build card, the result of a Chat about this still carries today's ask-again text.
- Restart the hive while a Refine question waits, then use Chat about this. The product owner replies in the chat
  as a new turn and doesn't ask a question in that turn.

## Key decisions

- **The talk text follows Claude Code's own** (extends). `chatResult(text, "talk")` in
  `packages/backend/src/hive.ts` uses Claude Code's sentences: the person "wants to clarify these questions", may
  have "additional information, context or questions for you", and the session should "take their response into
  account and then reformulate the questions if appropriate". Claude Code's last line, "Start by asking them what
  they would like to clarify", becomes "Start by replying to what they wrote", because the hive's Chat about this
  already carries the person's words. The text ends with an explicit next step: end the turn and wait, with no
  `AskUserQuestion` in this turn.
- **Waiting is asked for in words, not enforced** (reuses). The waiting `canUseTool` call still returns
  `{ behavior: "deny", message }` with no `interrupt`, as Claude Code's own Chat about this returns a deny with
  feedback. No code refuses a re-ask. In Refine the person chose Claude Code's behavior over a block. The old text
  didn't fail for lack of a block: it had no "end your turn".
- **The asking rule in the talk-lane role files says that answering is different** (extends).
  `product-owner.md`, `designer.md`, `spec-writer.md` and `project-chat.md` keep "Ask questions with the
  `AskUserQuestion` tool, never in your reply". A sentence after it says the rule is about asking: when the person
  writes to you, including about one of your questions, answer in plain words in your reply, unless the message
  that carries their words says where to put the answer. A role file reaches only new
  sessions, so the talk text says the same thing for sessions already running.
- **The ask-again text doesn't change** (reuses). Plan, Build, Check and an amendment's own turn keep it word for
  word, and `chatWording` keeps choosing between the two texts as it does now. The new role-file sentence gives way
  whenever the message carrying your words says where to put the answer. So an amendment turn's ask-again text in
  the spec writer's session still decides that the reply goes into the next question.
- **The new-turn path gets the new text for free** (reuses). `chatAsMessage(questions, text, "talk")` appends
  `chatResult`, so a question whose turn is gone (after a restart, on a card or in a project chat) gets the same
  instructions with no change of its own.
- **No "Questions asked:" list in the closed question's result** (diverges from Claude Code). Claude Code lists each
  question with "Answer:" or "(No answer provided)". In the hive the result comes right after the tool call that
  holds the questions, and Chat about this closes every question unanswered, so the list would only repeat them.
  `chatAsMessage` keeps its own list, because a new turn needs it.

## Goals

- In the talk lanes, Chat about this gets you an answer to what you wrote before any new question.
- Talk goes on for as long as you want, and the session judges when it has settled things.
- Match Claude Code's behavior and, as far as it fits, its wording.

## Non-goals

- A check in code that blocks or delays a re-ask.
- Plan, Build, Check and an amendment's own turn, and their ask-again text.
- Questions that can't be chatted about: the spec keeper's, permissions, and those asked while a review is applied.
- The Chat about this button, the reply box, the "Not answered, to talk it over" note, and For you.
- Showing the talk text on the Role prompts page. It lives in code, like the ask-again text, and the page shows
  only `ROLE_TURNS`.

## Design

### The talk text

`chatResult` keeps its signature `(text, wording)`. Only the `talk` branch changes, to:

> The person wants to clarify these questions, so they didn't answer them. This means they may have additional
> information, context or questions for you. They wrote:
>
> {their words}
>
> Take their response into account. Start by replying to what they wrote, in plain words in your reply. Answering
> them in prose is right here: your instructions to ask questions only with AskUserQuestion are about asking, and
> they read your reply in the chat. You may act on anything their words settle. Then end your turn and wait for them
> to write back. Don't use AskUserQuestion in this turn. The talk can go on for as many messages as they like. Once
> it has settled things, reformulate the questions if appropriate and ask again with AskUserQuestion, leaving out
> what is already decided.

A session reads it in each of the four places that use the talk text today, none of which changes:

- `Hive.canUseTool`, when `chatWording` returns `talk` (a Refine, Mockup or Spec session outside an amendment's own
  turn);
- `Hive.chatAbout`'s new-turn path, through `chatAsMessage`;
- `ProjectChats.canUseTool` and `ProjectChats.answerQuestion`, which always use `talk`.

The SDK passes the deny's `message` to the session word for word as the tool's result. The dark theme card's
transcript shows the hive's text unwrapped. So what the session reads is exactly this text, and the Sessions page
shows it under the closed question.

### After the reply

Nothing new happens in code. The session's reply streams into the chat, and the turn ends with no question open.
A card in a chat lane turns ● needs you with the `your-turn` For you entry, as after any reply. Your next message
goes through `Hive.sendMessage`, or `ProjectChats.send` in a project chat, as an ordinary message, because no
question waits. It starts a new turn. The talk text from the earlier tool result is still in the session's context,
so the session goes on talking or asks again, by its own judgment. A message you type while the reply is still
being written joins the running turn, as today.

No state records that a talk is under way. The person can say Good, Review or Stop at any point, as in any chat.

### Role files

In the four talk-lane roles, the asking rule gets one sentence after "…doesn't reach the person as a question.":

> That rule is about asking. When the person writes to you, including about one of your questions instead of
> answering it, answer them in plain words in your reply, unless the message that carries their words says where
> to put your answer.

The "unless" clause leaves the choice to the text that comes with each message. The talk text says to answer in
the reply. The ask-again text, which an amendment's own turn gets in the spec writer's session, says to put the
answer into the next question.

`developer.md` and `planner.md` are left alone: their lanes use the ask-again text, where the reply goes into the
next question. The new sentence reaches only sessions started after the change, so cards already in Refine, Mockup
or Spec rely on the talk text alone.

### Docs this changes

- `ARCHITECTURE.md`, Questions and Permissions, the Chat about this bullet: the talk wording "follows Claude Code's
  own: reply to your words in plain words, end the turn and wait for you, and ask again, reformulated, only once the
  talk has settled it. Nothing in code holds a re-ask back." Cite this spec beside `2026-11-29-chat-about-this.md`.
- `CONCEPT.md`, Where You Come In: "The question closes unanswered, and the session replies to what you wrote. In
  Refine, Mockup, Spec and project chats it then waits for you: talk as long as you like, and it asks again,
  reworded, once the talk has settled it. In Plan, Build and Check, and an amendment's own turn, it asks again at
  once, with its reply in the question."
- A changelog entry, `chat-about-this-talk-wording`, citing `2026-11-29-chat-about-this`. It records the transcript
  finding (no text between the tool result and the re-ask) and the code check that was dropped.

## Open questions

- **Q:** If your words settle the question outright ("All chats"), may the session ask its next, different question
  in the same turn? **Default:** no. It replies, acts on what you settled (updating the brief, for example) and
  waits, and the next question comes after your next message. Claude Code always talks first, and any "carry on
  once it's clear" let-out is what the old text had and the session over-used.
- **Q:** Should your later messages in the talk carry a reminder that a question is still being talked over?
  **Default:** no. The talk text stays in the session's context, the brief leaves the timing to the session, and a
  reminder would need state that records the talk.

## Alternatives considered

- **A code check that refuses `AskUserQuestion` after Chat about this until you write again.** The product owner
  proposed it in Refine as a guarantee. You dropped it: Claude Code has no such check, and you want Chat about this
  to work as it does there.
- **Interrupt the turn on Chat about this.** It would end the turn without a reply, so the hive would have to send
  your words as a new turn. That loses the turn's work in progress and gains nothing over a deny without interrupt.
- **Keep Claude Code's "Start by asking them what they would like to clarify" word for word.** The hive's Chat
  about this already carries your words, so asking what you want to clarify would ignore them.
- **Change the role files only.** A role file reaches only new sessions, and the session needs the instruction at
  the moment it reads your words.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One string in `hive.ts` whose text the spec gives, four one-sentence role-file
  edits, the talk-text assertions in `hive.test.ts`, `chats.test.ts` and `spec-plan.test.ts`, two doc lines and a
  changelog entry. Nothing needs design judgment, and nothing is big enough to hand off. Last comes the Refine
  check by hand, with the worktree's hive running beside the person's own.
