# The / list opens at the start of any word

Typing `/` at the start of any word, in every box that has the list, opens it with the same entries as at the start of
the box. After each `/hive:read` the next word opens the card list. Partway through the text nothing is highlighted
until ↑ or ↓, so Enter still sends, adds or saves. An idea with `/hive:list` or `/hive:read` anywhere in its text has the
product owner list the cards or read each named card first.

## Detail
- **Revisits** `slash-commands-in-chats`, `hive-list-and-hive-read` and `hive-read-in-an-idea-s-text`, which kept the
  list and the card list to the first word (the idea's paragraph to an idea that started with the word).
- **Rejected:** Enter picking partway (a message ending in `/docs` or `/accept` would be rewritten or press a button),
  stricter matching partway, and openers like `(` or `"` before the word: whitespace alone, so the page and the
  backend's `readWordsIn` agree on what a word is.
- **Not changed:** the server, which reads a command only from a message's first word, so a Claude Code command picked
  partway reaches the session as words; and a pick writing over the whole word the cursor is in, text after the cursor
  included.
- **Not verified:** a live product owner acting on a partway `/hive:read`, checked only through the fake runner.
