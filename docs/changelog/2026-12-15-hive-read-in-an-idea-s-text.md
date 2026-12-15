# /hive:read in an idea's text

Typing `/` as the first word of an idea's text, in New idea, an idea's Edit and card page, Make it an idea and each phase
of Make it phases, lists `/hive:list` and `/hive:read` alone, and a pick of `/hive:read` writes a card's id after it.
When such an idea starts, the product owner's first message tells it to read that card, or list the cards, before it
writes the brief.

## Detail
- **Builds on `hive-list-and-hive-read`,** whose spec left the idea boxes out as another card. The boxes reuse its list,
  card list and keys through `ideaCommands`; New idea has none until a project is chosen.
- **Rejected:** relying on `read_card`'s description alone, since nothing put the read before the first brief.
  Rejected: Claude Code's commands in an idea, since they would reach the product owner as words and never run.
- **Not changed:** the designer's and spec writer's first messages, `make_idea` and `edit_idea`.
- **Not verified:** a live product owner acting on the sentence is checked only through the fake runner.
