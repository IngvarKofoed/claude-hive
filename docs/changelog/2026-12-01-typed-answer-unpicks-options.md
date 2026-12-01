# A typed answer un-picks a question's options

Typing your own words in a question un-picks its options, and clicking an option empties its words, so what looks
pressed is what Send sends. It holds on the card page, Home, project chats, spec keeper questions and Send & sign off.
Built to `docs/specs/2026-12-01-a-typed-answer-no-longer-leaves-an-optio.md`.

## Detail
- Blank words (spaces only) don't un-pick, matching the trim in `buildAnswers`.
- Cleared picks don't come back when the field is emptied again.
- An input method's (IME) composing text un-picks like any typing.
- `buildAnswers` keeps "your own words win" as the tie-break, so the `{ answers }` body and what the session gets are
  unchanged.
- Rejected working out "pressed" at render: the state would still hold both, and emptying the field would re-press a
  pick.
- Rejected greying out options while the field has words: a click should win and clear the words.
- Verified with unit tests (`answers.test.ts`) and component tests (`PendingCard.test.tsx`). Not checked: the chat
  bubble after Send in the running app, left to Check's tester, since the body posted is the same as a typed
  answer's today.
