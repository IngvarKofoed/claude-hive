# Chats, the Sessions feed and questions render Markdown

Card chats, finished lanes' chats, project chats, the reply being written, the Sessions page feed, and the questions
sessions ask now render GitHub-flavoured Markdown through `components/ui/Markdown`'s new `chat` and `inline` variants.
Links open in a new tab, and only `http`, `https` and `mailto` addresses are links, everywhere Markdown renders.
Spec: `docs/specs/2026-11-30-markdown-in-chat-messages.md`.

## Detail
- Line breaks are kept with `remark-breaks`, in the `chat` and `inline` variants only. Rejected: `white-space: pre-line`
  on paragraphs, which loses the breaks once `inline` unwraps paragraphs and shows stray ones between blocks inside
  quotes and list items. The page look (spec view, reports, Try it guide, Role prompts) keeps Markdown's usual soft
  breaks, since specs and role files are hard-wrapped.
- Your own messages render too, the same way as a session's, so a log or code pasted without a code fence reflows:
  indentation and blank lines collapse, `__init__` turns bold, a line starting `#`, `-`, `>` or `1.` becomes a heading,
  list or quote. The session still gets the raw text.
- Images show as a link to their address, named by the alt text (or the address when there is none), and are never
  loaded: a message makes no request of its own and can't widen its bubble.
- The spec keeper's questions stay plain text, picked out by `issueIds`: their text is the hive's own `1. <headline>`,
  which Markdown would read as an ordered list. Hive notes, error lines and the "Made an idea" link stay plain too.
- `remark-gfm` runs with `singleTilde: false` in chats, so "~5 min" stays as written; only `~~text~~` strikes through.
- The feed's long prompts are clamped by height (`--md-clamp-height`, about five lines) with a fade, in place of
  `-webkit-line-clamp`, which can't cut through lists and code blocks. `isLong` is only the first test: the prompt is
  measured before paint and again on resize, and one that fits shows whole with no Show all, so nothing is hidden
  without Show all. Once a prompt fits it isn't measured again; it can only grow, which hides nothing.
- Relative links in the spec view, such as a path to another doc, are now plain text: from the hive page they led
  nowhere.
- Colors come from the container through `--md-fill`, `--md-border`, `--md-quote-text` and `--md-link`, set by your
  bubble (to the new `--color-on-primary-*` tokens), the hive's feed prompt and the question card. In dark, your
  bubble's link is white and its quote text `--color-text-secondary`; the code fill and border keep one value.
- `Markdown` is wrapped in `memo`, with its plugin and component lists at module level, since `ChatLog` and
  `SessionFeed` re-render every message on each streamed delta.
- Checked in Chromium through Playwright, in light and dark, on the built page from a scratch database, with the card,
  For you, the Sessions feed and a project chat's streamed reply served as fixtures (no live session ran): every
  How-to-verify bullet held, a link opened a new tab, no image was requested, and a 400-character one-paragraph prompt
  showed whole. React's DOM-nesting warnings only print in development, so they're covered by the jsdom tests alone.
