# A session's narration reaches the chat, and talk roles reply after set_status

What a session writes before a tool call can arrive only as the API's summary of it, a `thinking` block tagged
narration, and the chat dropped those: a product owner's answers never reached you, and all you saw was the closing
line it added after `set_status`. Narration now reaches every lane's chat and project chats as the session's words.
The talk roles now call `set_status` just before their reply, so the reply comes last and arrives whole.

## Detail
- **Revisits `2026-11-30-talk-lane-ready-or-waiting`**: "end every turn with `set_status`" put every talk reply
  before a tool call. 20 talk-lane replies were lost that way from 2026-11-30 to 2026-12-02, one of them a question
  in prose. Hands-off sessions lost 921 narration blocks, mostly progress notes, which the chat now shows too.
- **How a narration block is known:** Claude Code lists them in `narration_block_indexes` on each SDK `assistant`
  message, beside `message`. The SDK's public type doesn't declare it (`@internal` in the CLI's frame schema), so
  the runner reads it defensively: a missing or malformed list means no narration. Claude Code itself decodes the
  block's signature envelope (block kind `narration`). Rejected: decoding the signature in the hive, which is
  internal and undocumented.
- **Transcripts don't carry the list**, so the Sessions feed still shows narration as thinking, and the chat lines
  of past turns stay lost. Nothing was backfilled.
- **Shown as plain words, with no "summarized" mark** as Claude Code's terminal adds: it would need a new chat
  message field. A narration line is the API's summary of what the session wrote, so it can be shorter than the text.
- **The order reaches old sessions only partly:** the role files reach new sessions. The `set_status` tool's
  description and the Chat about this sentence (`sayWaiting`) reach running ones from their next turn. Whether a
  session follows the order is the model's judgment, and no test covers it.
- **Not changed:** the `set_status` result text. Telling a session "your reply comes next" after it already wrote
  one invites it to say it again.
