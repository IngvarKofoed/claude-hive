# Chat about this: talk a session's question over before you answer it

Every session question has a **Chat about this** button, on the card page, in For you and in project chats. Your
message closes the question unanswered and reaches the session as the question's result, through a deny without
interrupt, so the turn carries on and asks again. The reply box does the same while a question waits: typing there
no longer answers it. Spec: `docs/specs/2026-11-29-chat-about-this.md`.

## Detail
- **Reverses the reply-box rule** of `docs/specs/2026-11-26-board-refine-chat.md` (changelog
  `2026-11-26-board-refine-chat-slice`), where a message typed while a question waits became the answer to every
  question. The model reads `answers` as settled choices, and your text often isn't one.
- **The one exception:** a question the spec writer asks while a review is applied is stamped `duringReview` on its
  pending item and still takes the reply box as its answer. It gets no button, and `{ chat }` on it is refused with a
  400. Chatting would let the apply turn end with the decision open, and the hive would mark the review applied or
  sign an amendment off. The keeper's questions (`issueIds`) and permissions are refused too; shared `canChatAbout`
  decides for both the server and the page.
- **Rejected: interrupting the turn** and sending your words as a new one. A Plan, Build or Check turn interrupted
  mid-run ends without its report and the card stops; in a chat lane it throws the turn's work away.
- **Rejected: answering with your words and a flag.** The session would still read the question as settled.
- **Two wordings ride in the deny message, chosen in code** (`chatResult` in `hive.ts`), not in role files, which
  reach only new sessions. `talk` for Refine, Mockup, Spec and project chats; `ask-again` for Plan, Build, Check and
  an amendment's own turn, which ends with a report and would be taken over by writing in the chat. Ask-again tells
  the session to put its reply into the next question, since in For you you often see only that.
- **Chatting doesn't take an amendment over.** The reply box's chat path returns before `sendMessage` sets
  `takenOver`, so an amendment still signs off on its own.
- **A question whose turn is gone** (a restart, an aborted `canUseTool`) gets `chatAsMessage` as a new turn on the
  same session, beside `answerAsMessage` for a late answer.
- **The chat's record:** a hive note, "Not answered, to talk it over:" with each question on its own line, then your
  words as yours, so a closed question never looks answered.
