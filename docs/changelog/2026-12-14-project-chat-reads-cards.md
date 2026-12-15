# A project chat reads any card of its project

A project chat can now read a card through a new tool, `read_card`: its idea, brief, spec, plan, Check's last round,
spec issues with their verdicts, the decisions made for you, and the commit a landed card became. It reads whenever the
talk turns to a card, without asking and without leaving a line in the chat. `list_cards` now lists Done cards too, last,
each with the day it landed, so the chat can find a card that is already on main.

## Detail
- Reverses the default in `2026-12-14-project-chat-idea-tools`, where `list_cards` left Done out. Listing Done opens no
  new action: Waits for still refuses a card on main, and `start_idea` and `edit_idea` still refuse anything past Ideas.
- Check's round comes from the newest `check` event of the current start, never `card.check`, which a trip back to
  Build clears. A parked card reads as its idea plus one line naming its last start's branch and spec path.
- `READ_LIMIT` (60,000 characters, in `hive.ts`) keeps a read under Claude Code's MCP result cap. Past it, the spec's
  text is swapped for a summary from a one-off Haiku call (`SdkSpecSummary`, `sessions/specSummary.ts`, 90 s limit),
  kept in memory by card and the spec's hash. Everything else in the read stays exact. If there is no summary (no
  dep, the usage limit holds, the call fails or times out), the read gives the path or the `git show` command and says
  why. A failed call doesn't set the limit hold.
- What Claude Code does with a result past `MAX_MCP_OUTPUT_TOKENS` wasn't checked: the limit exists so the hive never
  finds out.
- The summary's tokens aren't counted on any page, as the trust probe's aren't.
- `read_card`'s description doesn't end with the idea tools' "only when asked" line: reading changes nothing.
