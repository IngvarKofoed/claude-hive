# Chat about this closes the question at once

Chat about this is now one press, `{ talk: true }`, as in Claude Code: the question closes unanswered, the chat notes
it, and the cursor goes to the box you always write in. The question card's own message box and Back to the question
are gone. Refine, Mockup, Spec and project chats end the turn at the press (`talkResult`); Plan, Build, Check and an
amendment's own turn stamp the question `talking` and keep waiting, with a talk box under the chat for your words.
Revisits `2026-11-29-chat-about-this` and `2026-11-30-chat-about-this-talk-wording`.

## Detail

- Rejected interrupting the turn at the press in talk lanes: it throws the turn's work away, as
  `2026-11-29-chat-about-this` found. The deny with "end your turn" keeps it.
- Rejected closing the question in Plan, Build and Check and sending your words as a new turn: the turn would end
  without its report and the card would stop. The waiter stays open, so `{ chat }` on a `talking` row still gets
  `chatResult(…, "ask-again")` byte for byte, minus the note, which went in at the press.
- Rejected, by the person, showing the question's options read-only above the talk box with Back to the question, and
  a page-only "talking" state with no column: there's no way back to a question, so `{ answers }` on a `talking` row is
  a 409, as is a second press.
- A talk-lane press with no turn waiting (after a restart) tells the session nothing: the question closes, the card
  stays needs-you with Home's usual line, and your next message follows the question in the transcript.
- `talkResult` doesn't name `set_status`: a card's press appends `sayWaiting("talk")`, which does, and a project chat
  has none.
- A `talking` question keeps its Home entry and its notification key (the card's needs-you `since` doesn't change), so
  the press notifies nothing again; the entry reads "Not answered, to talk it over: …".
