# /hive:list and /hive:read in every chat box

Every box where you write to a session lists `/hive:list` and `/hive:read` after the place's own buttons. Picking
`/hive:read` opens a list of the project's cards, and a pick writes the card's id after it. Both go into your message as
words, asking the session to call `list_cards` or `read_card`, which the product owner, designer, spec writer (and the
keeper in its session), planner, developer and reviewer now have for their card's project. This narrows
`2026-12-14-slash-commands-in-chats`, where every `/hive:` word was a button and refused as text: these two are words.

## Detail
- **Words, not commands:** `commandWord` answers null for them (`readWord` in `shared/commands.ts`) and
  `hiveWordRefusal` lets them through. So they talk a question over, join a running turn, clear ready or waiting, may
  carry images, and go through Chat about this in Plan, Build and Check and through Send back, where any other command
  or `/hive:` word is still refused.
- **The lead line:** Claude Code reads a prompt starting with `/hive:read` as an unknown command, so `InputQueue.push`
  puts `READ_WORDS_LEAD` before such a message, on the way to Claude Code only. Rejected: rewriting the stored message,
  which would put words you didn't type in the chat, Esc's put-back and Retry.
- **The meaning lives in the two tools' descriptions,** not in six role files. It's the only thing that reaches a
  session where no lead line goes: Chat about this answering a waiting turn (a tool result), a project chat's first
  message (wrapped as words), words joined ahead of it by `takeFollowUp`, and Try it feedback quoted inside the feedback
  reader's, amender's and developer's messages.
- **Rejected:** the hive reading the card and pasting its text into your message (sends a large card twice when the
  session reads it again); reusing `wait-options` for the card list (it leaves Done out and flags loops); taking the
  cards from `api.board()` (every box would fetch the whole board).
- **One list and one read for chats and cards:** `cardList(projectId, from)` and `readCardText(projectId, id)`; a
  project chat's results are byte for byte as before. A card's session sees its own card marked "this card", and no
  idea's text.
- **Not verified:** whether a session acts on the two words when they arrive quoted inside another message (Try it
  feedback in the feedback reader's or amender's message) is left to the model. Nothing makes one of them read the card.
  No live session was run against Claude Code here: that Claude Code passes the lead-lined message through as a prompt,
  and that a session then calls the tools, is checked only through the fake runner.
