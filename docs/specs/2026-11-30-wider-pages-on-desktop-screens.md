# Wider pages on desktop screens

Seven pages stop at 1280px wide and centre themselves, so on a 2560px desktop monitor they fill only half the
window. Raising the one shared cap, `--page-max-width` in `tokens.css`, from 1280px to 1920px lets them grow with
the window up to 1920px, still centred. Every one of the seven pages already reads that token, so the change is one
value, and nothing below 1280px moves.

## Outcome

**What you get:**

- The card page, Sessions, Tokens, Projects, Role prompts, Settings and project chats grow with the window up to
  1920px, centred. On a 2560px monitor they fill three quarters of the window instead of half.
- On the card page, the chat and the lane's panel stay an even split as they grow: at 1920px each is 928px wide,
  where today each stops at 608px.
- A window 1280px wide or narrower shows every page exactly as today, and below 60rem the card page's columns still
  stack.

**How to verify:**

- At a 2560px-wide window, open a card in Spec: the page is 1920px wide with an even empty band either side, and
  the chat and spec columns are the same width.
- At the same width, open Sessions, Tokens, Projects, Role prompts, Settings and a project chat: each is 1920px
  wide and centred. The board still uses the full width, For you's list stays 760px and Usage stays 960px.
- At a 1440px window, the card page reaches the window's edges (less its padding) instead of stopping at 1280px.
- At 1280px, a screenshot of each of the seven pages matches one taken on main. At 900px, the card page's columns
  stack as today.

## Key decisions

- **One token, one value** (reuses). `--page-max-width` in `packages/frontend/src/styles/tokens.css` goes from
  `1280px` to `1920px`. All seven pages already cap their `.main` with `max-width: var(--page-max-width)`, so no
  page's CSS changes, and the cap stays changeable in one place.
- **Still centred** (reuses). The pages keep `margin: 0 auto`; on a window wider than 1920px the extra space stays
  as even bands left and right.
- **The card page's even split stays** (reuses). `.columns` in `Card.module.css` is already
  `minmax(0, 1fr) minmax(0, 1fr)`, so both halves grow together with no edit.
- **No separate reading width** (reuses). Spec, brief and chat text get no line-length limit of their own, as
  today: the page cap is the only limit, so a line in a 928px column can run to about 120 characters.
- **The narrower pages keep their own widths** (reuses). The board (full width), For you (`--for-you-width`,
  760px) and Usage (`--usage-page-width`, 960px) don't read `--page-max-width` and are untouched.
- **The 60rem breakpoint stays** (reuses). Every page's `@media (max-width: 60rem)` rule is unchanged, so narrow
  windows stack exactly as now.

## Goals

- Use most of a large desktop monitor on the pages that are capped today, above all the card page, where the spec
  or mockup sits beside the chat.
- Keep every window up to 1280px wide exactly as it is.

## Non-goals

- The board, For you and Usage.
- Changing the 50/50 split between the chat and the lane's panel.
- A line-length limit for spec, brief or chat text.
- Font sizes or zoom.
- The copies of `tokens.css` in kept mockups under `docs/mockups/<card>/`: they are snapshots of their card's day
  and keep 1280px.

## Design

### The cap

`tokens.css` sets `--page-max-width: 1280px` today, between the chat tokens and `--chat-list-width`. It becomes
`1920px`. Its readers, each on the page's `.main`:

| Page | File | Layout inside the cap |
| --- | --- | --- |
| Card | `pages/Card.module.css` | Two even columns, `minmax(0, 1fr)` each |
| Project chat | `pages/ProjectChat.module.css` | The chat list at `--chat-list-width` (300px), the chat takes the rest |
| Sessions | `pages/Sessions.module.css` | The session list at `--chat-list-width`, the feed takes the rest |
| Tokens | `pages/Tokens.module.css` | One column of tables |
| Projects | `pages/Projects.module.css` | One column of project panels |
| Role prompts | `pages/RolePrompts.module.css` | The role list (at most 1.5 × `--lane-width`), the instructions take the rest |
| Settings | `pages/Settings.module.css` | One column of panels |

Every `.main` is `width: 100%` with `box-sizing: border-box` (global), so the cap counts its padding. A window up
to 1280px gives a `.main` narrower than both the old cap and the new one, which is why those windows are unchanged.
Between 1280px and 1920px a page now fills the window, less its padding; above 1920px it stops and centres.

### What grows

Nothing inside the pages needs a new rule: each layout above already hands its spare width to one flexible part.

- **Card page:** at 1920px each column is (1920 − 2 × 24 padding − 16 gap) / 2 = 928px. The top band
  (`.top`, title group and end group) also gets more room. The title is already one line, cut with "…"
  (`2026-11-29-card-title-on-one-line`), so more of a long title shows before it is cut; a very long one is still
  cut at 1920px. The 2026-11-28 card-page spec's note that "an external monitor packs the band the same way" stops
  being true, as intended.
- **Project chat and Sessions:** the 300px list stays 300px; the chat or feed grows to about 1550px. Chat bubbles
  keep their `max-width: 85%`, so a long message runs wide.
- **Projects and Settings:** their panels are full-width rows of short content, so at 1920px each panel has a wide
  empty stretch inside it. The mockup showed this and the brief accepts it (see Open questions).

### What stays

The header, the board, For you and Usage don't read the token. Each page's 60rem breakpoint, and the chat log's
`--chat-log-max-height` (a `vh` value), are about window height or narrow windows and don't change.

## Open questions

- **Q:** Projects and Settings leave a wide empty stretch inside each panel at 1920px. Should they get a narrower
  cap of their own, like Usage's `--usage-page-width`? **Default:** no. The brief makes 1920px the only limit;
  a narrower cap for those two is a token of its own, easy to add later.
- **Q:** Should `docs/DESIGN-PRINCIPLES.md` name the page cap as a page-wide rule? **Default:** no. This changes a
  token's value, not a rule, and the docs don't mention the 1280px cap today.

## Alternatives considered

- **No cap at all** on the seven pages. You picked a larger cap in Refine instead. Without one, a 3440px window
  would give each card column about 1690px.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One value in `tokens.css` plus the changelog entry; the only real work is checking
  the seven pages in a browser at 2560, 1440, 1280 and 900px, which needs care but no design judgment. The hive's
  developer lead runs on Opus anyway, so it should do this itself rather than brief a subagent for it.

## Amendments

- 2026-11-30: Design › What grows, Card page: a long title now shows more before its "…" cut, instead of "stays on one line where today it wraps". The title has been one line, cut with "…", since 2026-11-29-card-title-on-one-line, so it never wrapped.
