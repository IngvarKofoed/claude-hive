# Capped pages grow to 1920px on wide windows

The card page, Sessions, Tokens, Projects, Role prompts, Settings and project chats grow with the window up to 1920px,
centred, through the one token `--page-max-width` (was 1280px). Windows up to 1280px wide are unchanged.
Spec: `docs/specs/2026-11-30-wider-pages-on-desktop-screens.md`.

## Detail
- Revisits `2026-11-28-card-page-top-band`: its spec, `docs/specs/2026-11-28-more-room-for-the-card-page-s-columns.md`,
  says the 1280px cap makes an external monitor pack the band the same way. No longer: on a wide window the title
  group gets more room, so more of a long title shows before `2026-11-29-card-title-on-one-line` cuts it with "…".
- Kept mockups' copies of `tokens.css` under `docs/mockups/<card>/` stay at 1280px on purpose: they record their
  card's day.
- Rejected for now: a narrower cap of its own for Projects and Settings, like Usage's `--usage-page-width` (their
  panels have a wide empty stretch at 1920px), and a line-length limit or reading width for spec, brief and chat text
  (a 928px card column runs to about 120 characters a line).
- Rejected: no cap at all. A 3440px window would give each card column about 1690px.
- The board, For you (`--for-you-width`) and Usage (`--usage-page-width`) don't read the token and are unchanged.
- `styles/pageWidth.test.ts` pins the CSS the widths come from. jsdom has no layout, so the widths themselves were
  measured in Chromium through Playwright, on scratch data:
  - 2560×1440: each capped page's `<main>` 1920px at x = 320 with 320px either side; the card page's columns 928px
    each; the project chat's list 300px and its chat 1556px; the board 2560px, For you's tracks 272px + 760px,
    Usage 960px;
  - 1440px: all seven fill the window, the card columns 688px each;
  - 1280px and the card page at 900px: every element under `<main>` has the same box as before the change, and the
    screenshots differ only in the Tokens page's "since …" clock text.
- Not checked: windows wider than 2560px, Retina or other device-pixel scaling, browser zoom, Safari and Firefox.
