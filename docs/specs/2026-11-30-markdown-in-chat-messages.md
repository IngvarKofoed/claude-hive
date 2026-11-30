# Markdown in chat messages

Sessions write their replies in Markdown, but chat bubbles show the raw text, the Sessions page renders only `**bold**`
and `` `code` ``, and question cards show plain text. This renders every chat message, the Sessions page feed and the
questions sessions ask as Markdown with GitHub's extensions. It reuses `components/ui/Markdown`, the component the spec
view already uses, with a compact `chat` variant sized for a bubble and an `inline` variant for a question's text and
its options' descriptions. The look is the approved mockup in `docs/mockups/chat-md-formatting-cca17e/`.

## Outcome

**What you get:**

- Session replies, your own messages and the reply still being written render as Markdown in card chats, finished
  lanes' chats and project chats: headings, lists, bold and italic, code, tables, links and quotes.
- The Sessions page feed renders a session's text, the prompts it got and its thinking the same way.
- Questions sessions ask render Markdown in their text and their options' descriptions, on the card and in For you.
- Links open in a new tab, so the hive page stays put.

**How to verify:**

- In a project chat, ask Claude to reply with a heading, a list, a table and a long one-line code block. While it's
  written, the formatting already shows. Once it's done, each part renders formatted, the code block scrolls sideways
  inside the bubble, and the bubble stays within its column.
- Send `**bold**`, a list, a `> quote`, a link, `` `code` ``, two lines split by a single line break, and
  `<b>tag</b>`. Your bubble shows each formatted, the two lines on separate lines, and `<b>tag</b>` as text. Click the
  link: it opens in a new tab. With Dark picked in Settings, the bubble's link is white and its quote gray, never blue,
  and its code still reads clearly.
- Open a card's Sessions page: the prompts, the thinking and the session's text render as Markdown, and a long prompt
  is cut short with a fade above Show all.
- A question with `**bold**` and `` `code` `` in its text and descriptions renders both on the card and in For you. A
  spec keeper's question looks as it does today.

## Key decisions

- **One Markdown component, two new variants** (extends). `ui/Markdown` takes `variant?: "chat" | "inline"`. Left out,
  it renders as today apart from the link and image rules below, so the spec view, the reports' summaries, the Try it
  guide (`TryItPanel`) and Role prompts change only in their links and images. `chat` is the bubble
  size; `inline` is the same size flowing inline after a chip or a label. One component keeps one renderer and one set
  of rules for everything a session writes.
- **Line breaks kept with `remark-breaks`** (new). A single line break in a message stays a line break, as the raw
  text shows today, through a new dependency from the same remark family as `remark-gfm`. It's added to the `chat` and
  `inline` variants only: specs and role files are often hard-wrapped, so the page look keeps Markdown's usual rule.
  ARCHITECTURE.md's Tech Stack row is updated to name it and to say Markdown renders chats too.
- **Links open in a new tab, and only real addresses are links** (extends). A link to `http`, `https` or `mailto`
  opens in a new tab with `rel="noopener noreferrer"`; any other address, a relative file path included, shows as its
  text, since from the hive page it would lead nowhere. This applies to every variant, the spec view included.
- **Raw HTML shows as text** (reuses). react-markdown 10 already turns raw HTML into text when no `rehype-raw` is
  installed. The spec pins that: no plugin that renders HTML is added.
- **Colors come from where the Markdown sits** (extends). The component reads four context properties, `--md-fill`,
  `--md-border`, `--md-quote-text` and `--md-link`, with today's tokens as their fallbacks. The container sets them:
  your dark bubble to four new `--color-on-primary-*` tokens, the hive's prompt and the question card to the surface.
  This is the `[data-project-color]` → `--project-color` pattern in `global.css`, and it keeps `Markdown.module.css`
  free of other components' classes. In the dark theme, two of the four new tokens get dark values, so your gray
  bubble carries no blue and no warm gray. DESIGN-PRINCIPLES.md's Look gets a bullet on the `--md-*` properties beside
  the `--project-color` one.
- **Markdown is memoized** (new). `Markdown` is wrapped in `memo`. `ChatLog` and `SessionFeed` re-render their whole
  list on every streamed delta, and without it every message would be re-parsed each time.
- **What the hive writes stays plain** (reuses). Hive notes, error lines, the "Made an idea" link, and the spec
  keeper's questions stay plain text. A keeper question is the hive's own `1. <headline>`, which Markdown would read as
  an ordered list, and the keeper's plain words are plain by rule. Plain code tells them apart by `issueIds`, which only
  keeper questions carry.
- **Long prompts are cut by height** (diverges). The feed's five-line `-webkit-line-clamp` can't cut through lists and
  code blocks, so a long prompt is held to `--md-clamp-height` (about five lines) and fades out above Show all. What
  counts as long (`isLong`) is unchanged, but it's now only the first test: the fade and Show all appear only when the
  rendered prompt is taller than the clamp. A long prompt that fits isn't clamped at all, so nothing is ever hidden
  without Show all.

## Goals

- Make long session replies (a draft brief, a spec summary, a findings list) readable in the chat.
- One rendering of what sessions write, wherever it shows: chats, the Sessions feed and question cards.
- A plain message with no Markdown looks as it does today, line breaks included. Text that only looks like Markdown is
  read as Markdown, your own messages and prompts included: in a log or code pasted without a code fence, indentation
  and runs of blank lines collapse, `__init__` turns bold, `*` and `_` pairs turn italic, a line starting with `#`,
  `-`, `>` or `1.` becomes a heading, list or quote, and four-space-indented lines become a code block. The session
  still gets the raw text; only what you see changes.

## Non-goals

- A Markdown toolbar or preview in the reply box.
- Syntax highlighting in code blocks.
- Changing how sessions write: role instructions, the spec keeper's plain-words rule.
- The hive's notes and error lines, idea text, the brief panel, and other fields outside chats, the feed and questions.
- Turning file paths in messages into links.
- Tool calls, tool results and notices in the Sessions feed.

## Design

### The look

The mockup is the reference: `card.html` (a chat, your own bubble, the live reply and a question card),
`sessions.html` (the feed) and `foryou.html`. Its `markdown.css` holds the bubble sizes and `tokens.css` its six new
tokens. Headings are never bigger than a panel title (`--text-lg`): `h1` and `h2` at `--text-lg`, `h3` to `h6` at
`--text-base`. Blocks are spaced by the root's `gap`, with no margins of their own. Code blocks and tables have
`max-width: 100%`, scroll sideways (`overflow-x: auto`) and don't inherit the bubble's `overflow-wrap: anywhere`.

### `ui/Markdown`

```tsx
<Markdown variant="chat">{text}</Markdown>     // a bubble, a feed entry
<Markdown variant="inline">{text}</Markdown>   // a question's text, an option's description
```

- **Root and data attribute.** `chat` renders a `<div data-variant="chat">`, `inline` a `<span data-variant="inline">`.
  `Markdown.module.css` styles both under those attributes. Both set `white-space: normal`, so the line breaks
  react-markdown leaves between blocks don't show inside a bubble that still has `white-space: pre-wrap` for plain
  children and error lines.
- **Plugins.** Both variants use `remark-gfm` with `singleTilde: false`, so only `~~text~~` strikes through and
  "takes ~5 min, costs ~10 tokens" stays as written, and `remark-breaks`. The page look keeps `remark-gfm` alone, as
  today.
- **`inline` unwraps paragraphs** with `disallowedElements={["p"]}` and `unwrapDisallowed`, so a one-paragraph question
  sits on the line after its header chip, and a description after its bold label. Two paragraphs run on with a space
  between them. Lists and code blocks still render as blocks; a question rarely has them.
- **Links and images**, in every variant, through react-markdown's `components`. `a`: an `http:`, `https:` or
  `mailto:` href gets `target="_blank"` and `rel="noopener noreferrer"`; anything else renders its children as a
  `<span>`. react-markdown's default URL transform has already emptied `javascript:` and the like. `img`: a link to
  its address with the alt text as the link text, under the same rule. An image is never loaded, so a message makes
  no request of its own and can't widen its bubble.
- **Colors.** Fills (inline code, code blocks, table headers) use `var(--md-fill, var(--color-surface-muted))`;
  borders of code blocks, table cells and `hr` use `var(--md-border, var(--color-border))`, and a quote's bar
  `var(--md-border, var(--color-border-strong))`; a quote's text uses
  `var(--md-quote-text, var(--color-text-muted))`; links use `var(--md-link, var(--color-link))`. Code and code blocks
  set `font-style: normal`, so code in an italic aside (thinking) stays upright.
- **`markdownToPlain(text)`**, exported from the same file: the text without `**`, `*`, `` ` `` and link syntax
  (`[x](y)` → `x`), for a `title` tooltip.

New tokens in `styles/tokens.css`, with the mockup's values: `--color-on-primary-code-bg`,
`--color-on-primary-border`, `--color-on-primary-muted`, `--color-on-primary-link`, `--md-quote-bar-width` and
`--md-clamp-height`.

### Card chats and project chats

`ChatItems` in `components/ChatLog.tsx` renders a message's text as `<Markdown variant="chat">` unless it's from
`hive` or carries a `cardId`; those keep today's rendering. Error lines are unchanged. The streaming bubble in
`ChatLog` renders `streaming` the same way, so it re-renders as each delta arrives. Half-written syntax shows as it
stands: an unclosed code fence is code to the end, and a table is a paragraph until its delimiter row arrives. This
covers card chats in every lane, `PastChat` on finished lanes, and project chats, which all go through `ChatItems` and
`ChatLog`.

`ui/ChatBubble.module.css`: `.bubble[data-from="you"]` sets `--md-fill`, `--md-border`, `--md-quote-text` and
`--md-link` to the four `--color-on-primary-*` tokens. Nothing else in the bubble changes.

### The Sessions page feed

`Rich` in `FeedEntryBubble.tsx` is removed. `FeedEntryText`, `FeedEntryStreaming`, `FeedEntryPrompt` and
`FeedEntryThinking` render `<Markdown variant="chat">`, which covers a session's text, its subagents' text, the
prompts from the hive, from you and from an Agent call, and thinking. `FeedEntryBubble.module.css` drops its own
`code` rules, sets the `you` colors as `ChatBubble` does, and sets `--md-fill: var(--color-surface)` on the `hive`
bubble, whose ground is already muted. `FeedEntryThinking` wraps the Markdown in a `<div>` in place of its `<p>`, and
keeps its italic, muted aside.

A clamped prompt (`FeedEntryPrompt.module.css`, `.body[data-clamped]`) becomes `max-height: var(--md-clamp-height)`,
`overflow: hidden` and a mask that fades its bottom, in place of `-webkit-line-clamp`. `isLong` stays the cheap first
test. A prompt that passes it renders clamped with Show all, and `FeedEntryPrompt` measures the clamped body before
paint:

- **It overflows** (`scrollHeight` more than `clientHeight`): it stays clamped, with the fade and Show all.
- **It fits**, as 400 characters in one paragraph may: it drops `data-clamped`, so it has no `max-height`, no fade and
  no Show all, and shows whole. A prompt shown whole can later only grow (a narrower column, a font that loads late),
  which hides nothing.
- **Measured again** whenever the clamped body's size changes, through a `ResizeObserver` on it, so a column that
  widens until the prompt fits drops the clamp.
- **While expanded** the body can't be measured, so the last result is kept, and Show less stays.

The rule this keeps: nothing is ever hidden without Show all. Show all and Show less work as today. The tests stub
`scrollHeight` and `clientHeight`, since jsdom gives 0 for both.

### Question cards

In `PendingCard`'s `QuestionCard`, for a question item without `issueIds`:

- the question's text renders as `<Markdown variant="inline">`, keeping the legend's semibold;
- each option's description in the list under the buttons renders as `<Markdown variant="inline">`, after its bold
  label;
- an option button's `title` is `markdownToPlain(description)`.

An item with `issueIds` (the spec keeper's) renders exactly as today, `IssueParts` included. The legend shown while
you chat about a question becomes a `<div>`, since a `<p>` can't hold a description's blocks.
`PendingCard.module.css` sets `--md-fill: var(--color-surface)` on `.card`, so code stands out on the needs-you ground.
For you's entries use `PendingCard`, so they change with it.

### In the dark theme

The dark theme is on main (`docs/specs/2026-11-29-dark-theme-chosen-in-settings.md`, `docs/DESIGN-PRINCIPLES.md`
Look). Most of this card follows it with nothing added:

- **Colors.** The Markdown's fallbacks are tokens the theme's `:root[data-theme="dark"]` block redefines, so the spec
  view, the chat bubbles, the feed and the question card turn dark by themselves.
- **Font.** Every place that holds chat Markdown is already set in `--font-chat`: `ChatLog.module.css` `.log`,
  `FeedEntryBubble.module.css` `.bubble`, `FeedEntryThinking.module.css` `.text`, and `PendingCard.module.css` `.text`
  and `.descriptions`. The Markdown inherits it, so in dark it's in JetBrains Mono, headings and tables included, and
  inline code stands out by its fill alone. Thinking's new `<div>` keeps the `.text` class.
- **Links.** Markdown links keep the browser's own underline in both themes. They have an underline of their own, so
  they don't take `--decoration-link`.

Your bubble needs two dark values. In dark it's gray `#4a4a4a` with white text. The four `--color-on-primary-*` light
values all pass 4.5:1 on it, but two don't fit the dark set: the light link is blue, which the dark theme keeps out of
its highlights, and the light quote text is a warm gray in a neutral set. So the dark block also gets:

- `--color-on-primary-link: var(--color-primary-text)`. White, the bubble's own text color plus the underline, as dark
  links elsewhere are the text color plus the underline.
- `--color-on-primary-muted: var(--color-text-secondary)`, `#bdbdbd`, at 4.7:1 on the gray.

The code fill and the border are white tints, which suit both grays, so they keep one value. All four are defined in
the light `:root` first, as `rules.test.ts` requires of every name in the dark block.

## Open questions

- **Q:** Should images load in a bubble, at most the bubble's width? **Default:** no. They show as links, so a
  message never fetches from the network on its own, and a relative image path doesn't show a broken image.
- **Q:** Should a keeper question's text render Markdown once the leading `1.` is escaped? **Default:** no. The
  keeper's words are plain by rule, and the brief leaves that rule alone.

## Alternatives considered

- **Keep line breaks with CSS** (`white-space: pre-line` on paragraphs). No new dependency, but the breaks are lost
  when `inline` unwraps paragraphs, and they'd show between blocks inside quotes and list items. Rejected for
  `remark-breaks`, which makes them real `<br>` elements.
- **A second Markdown component for chats.** Two renderers would drift apart on links, HTML and plugins. Rejected for
  variants on the one component.
- **Style your dark bubble's Markdown from `ChatBubble.module.css` with `:global` selectors.** It would tie the
  bubble's CSS to the Markdown's inner elements. Rejected for context properties.
- **Extend `Rich` with more syntax.** A hand-rolled parser that never quite matches GFM. Rejected.
- **Keep paragraph breaks in a question's text,** or show the question's text as its own `chat` block under the
  chip. Suggested by the review for multi-paragraph questions. You kept paragraphs running on with a space.
- **Your own messages as plain text, or Markdown with a narrower rule set.** Suggested by the review for pasted logs
  and code. You chose in Refine to render your messages the same way as the sessions'.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds the core in `components/ui/Markdown.tsx` and
  `Markdown.module.css` (variants, `remark-breaks`, link and image rules, context properties, `memo`), the tokens and
  their two dark values, then the chat bubbles (`ChatLog.tsx`, `ChatBubble.module.css`) and the question card (`PendingCard.tsx` and its CSS).
  Once the variant API is in, one subagent moves the Sessions feed (`FeedEntryBubble`, `FeedEntryText`,
  `FeedEntryPrompt`, `FeedEntryThinking` and their CSS and tests) to it in parallel.
- **Opus 5.5 lead, Sonnet 5.5 for the feed.** The core holds the design calls; the feed transcribes a settled API.
  The lead then checks all three surfaces in the browser against the mockup.
