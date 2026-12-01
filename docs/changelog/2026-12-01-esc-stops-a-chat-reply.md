# Esc stops a chat's reply

Esc now stops the running reply on a Refine, Mockup or Spec card and in a project chat, as Stop does. The message you
last sent comes back into the empty reply box, if the stopped reply was answering it. Whatever closes on Esc (a menu, a
confirm row, New idea, a Delete question) takes the key first: it carries `data-takes-escape` while open, and Esc then
stops nothing. Spec: `docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md`.

## Detail
- **Capture phase, plus a mark in the DOM.** `useEscToStop` (`components/escToStop.ts`) listens on `window` in the
  capture phase, so it decides before any other Esc handler runs and before a confirm row's Cancel unmounts its mark.
  Today's Esc handlers are a mix of `window` listeners (ConfirmRow, DeleteCard, LandConfirm, CardTile, IdeaItem,
  Projects, Board) and React handlers that `stopPropagation` (NewIdea, HeaderMenu, ProjectFilter, CardMenu), so their
  order against a bubble-phase listener depends on mount order. Rejected: checking `defaultPrevented` in the bubble
  phase.
- **A guard test** in `escToStop.test.tsx` fails on any non-test `.ts` or `.tsx` that compares a key with `"Escape"`
  and has no `data-takes-escape`. A component that closes on Esc later must set the mark.
- **Kept out:** Plan, Build, Check, Try it, Ship and look-backs (Chat draws no reply form there); Spec while the box is
  greyed (`replyHint`: the blind review running, or a review's findings applied with nothing asked); a card waiting
  for Claude's API (`detail.waiting`); focus in any `input`, `textarea` or `select` but the reply box (a question card's
  own words, Chat about this, Make it an idea's Title and Idea); modifier keys, key repeat and an IME picking a word;
  a second Esc while the stop call runs. Two Spec hands-off turns still stop on Esc, since their box is open: an
  amendment you haven't taken over, and a review applied while the spec writer asks you something.
- **What comes back** is the last text the box sent (`rememberSent`, after the send call succeeds), and only if the
  walk back from the chat's end, past the reply's own lines, reaches a `you` line with exactly that text (`comesBack`).
  A question card's answer, a hive note or an error line in the way means nothing comes back. A new project chat
  remembers its text under the id `newProjectChat` returns, before the pane remounts on the chat's address. While Make
  it an idea drafts, nothing comes back.
- **`Hive.sendMessage` now writes an amendment's takeover note before your line** ("You're in the chat, so Sign off
  is yours for Amendment n."), where it used to follow it, so the walk reaches your message. A message that answers a
  review's question still doesn't take the amendment over. Rejected: letting the walk pass hive notes. Only a session's
  text blocks become chat lines, so a reply of tool calls alone, then Review's "The review found …" note and the apply
  turn's question, looks the same as your line, a takeover note and the writer's reply. The walk then put an old
  message back. Matching the note's words on the page would tie the page to the backend's text.
- **The Stop buttons put nothing back.** Only Esc does, since only `Chat` and `ProjectChatPane` hold the box's text.
- **The sent-text memory is a module-level map,** lost on a reload. Rejected: `sessionStorage`.
- **A card forgets its sent text when its lane's chat unmounts** (`Chat` is keyed by lane, and a cleanup effect calls
  `forgetSent("card:<id>")`). Back to Spec outside an amendment, and a parked card started again, start a talk turn
  that writes no chat line, so the walk back would pass the earlier visit's replies and bring back an old message the
  reply wasn't answering. Leaving the card page or opening a look-back forgets it too. Rejected: a hive note on those
  paths, which would mean server changes. Project chats keep their memory across the new-chat remount and have no such
  turn apart from Make it an idea's draft, which is already left out.
- **ProjectChatList's Delete question gained an Esc to cancel** (a `window` listener like DeleteCard's, off while the
  delete runs). Its Cancel now clears a failed delete's error too.
- **A lane-action ConfirmRow can't show beside a running reply on the card page:** every action with a confirm line is
  greyed while a turn runs, and the row drops when its action greys. Its mark matters on Home and between turns.
  `Chat.test.tsx` puts a row beside a running Chat to test the mark itself.
- **Verified in a browser** on a scratch hive (port 5220, its own database) with a real project chat in a scratch repo.
  Esc while a reply streamed stopped it, leaving no line, as Stop leaves none in a project chat. The message came back
  focused with the cursor at its end, the sent copy stayed in the log, and the fixed text sent on Enter. With a long
  reply running, Esc closed New idea (focus on its button) and then the header's ☰ menu without stopping it, and the
  next Esc stopped it. **Covered only by component tests:** everything on a card (How to verify 2 and 4: a Refine
  card's "draft", Build, Spec's review running or applied, the API wait, a question card's field), a card back in Spec
  after Plan putting nothing back, the card's ☰ menu and Delete card question, ConfirmRow, a project chat's Delete
  question, Make it an idea's Title and a drafting turn.
  A real card needs a worktree and starts product owner and setup sessions.
