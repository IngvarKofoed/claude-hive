# Reply box takes the cursor when you arrive at a chat

The cursor is now in the reply box when you open a project chat (Chat on Home or the Board, a chat picked in the list,
New chat), or a card in Refine, Mockup or Spec, and when the card moves to a new lane while you're on its page. Nothing
else moves focus. One hook, `useFocusOnArrival` (`components/focusOnArrival.ts`), does it for the card's `Chat` and
the project chat's `ProjectChatPane`, and DESIGN-PRINCIPLES.md's Keys section states the rule. Spec:
`docs/specs/2026-12-01-cursor-in-the-reply-box-when-a-chat-open.md`.

## Detail
- **An arrival is decided once, when its key first appears** (`<card>/<lane>` on the card page, the chat's id or
  `new` in a project chat). A key that arrives while a question waits or the box is greyed is used up, so answering
  the question, a review that ends, a streamed reply, a chat line or a refetch never focuses the box.
- **Any pending item blocks focus, whatever its kind:** a permission, and a question asked while a review is applied,
  take the reply box's text as their answer, so the question card comes first.
- **A focused `input`, `textarea` or `select` elsewhere blocks it,** so a focused checkbox in the Projects filter
  does too. A focused button or link doesn't: the link or New chat you pressed loses focus to the box.
- **`ProjectChat` now hands the pane only its own chat** (`shown`): for one render after New chat, `live` still held
  the previous chat, and its question would have used up the new chat's arrival. Its test fails without the gate.
- **Rejected:** `autoFocus` on the box, which fires on mount before the chat has loaded and scrolls the page; a
  `focusOnArrival` prop on `TextBox`, which would have to merge its own ref with the caller's (New idea passes one).
- **Known gaps:** New chat pressed while already on an empty new chat changes nothing, so focus stays on the button.
  On a lane change the old lane's `pending` is read for one render before the refetch, so a move made while something
  was pending would skip focus (it never focuses wrongly). Try it's Send back box is left alone, as are forms that
  aren't chats.
- **Verified in a browser** on a scratch hive with seeded cards and chats, no session started: Home's Chat (new chat,
  typing without a click), Chat opening a chat whose question waits (not focused), New chat from there (focused), an
  earlier chat picked in the list (typing goes in), a Refine card from the Board (typing goes in, no scroll), a look-back
  at Ideas (nothing focused) and Back to Refine (focused), a Refine card with a question (not focused), Spec (focused),
  Plan and Try it (nothing focused). Covered only by component tests: Good · on to Mockup and Good · skip to Spec (a
  real move needs a worktree and starts a designer session), a Spec review running or applying, a question answered,
  a drafting Make it an idea, live updates after you move focus, Build, Check, Ship and Done.
