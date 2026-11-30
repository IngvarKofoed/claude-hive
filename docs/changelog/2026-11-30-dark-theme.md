# Dark theme, chosen in Settings

The hive has a charcoal dark theme, and Settings has a Theme choice of Light, Dark and Match system, kept in this
browser. The dark theme's highlights are neutral gray, with soft white links, focus and selection, and no blue outside
the working tint and the blue project color. A theme is only token values: `tokens.css` ends with a
`:root[data-theme="dark"]` block, and `<html>` always carries the resolved theme. In Dark, chats are written in
JetBrains Mono. Inter and JetBrains Mono now ship with the page, so a Mac without Inter installed sees Inter in the
light theme too.

## Detail
- Builds the second theme `2026-11-26-css-design-tokens` left room for, and extends
  `2026-11-26-frontend-style-rules-test`: the rules test now fails on a dark token name the light set lacks, and on
  `data-theme` in any stylesheet but `tokens.css`.
- Rejected Match system in CSS alone (`@media (prefers-color-scheme: dark)` around `[data-theme="system"]`): the
  whole dark set would be written twice. "system" never reaches CSS.
- Rejected keeping the choice in the hive's Settings table: the page can't read it before the first paint without a
  blocking request. It's `localStorage` `hive.theme`, per browser, like the board's layout.
- Rejected Google Fonts, which the mockup loads: the page is local-only and must work with no network. Rejected
  Fontsource's variable fonts: the family becomes "Inter Variable", so the font tokens would change for nothing seen.
- Rejected chats in Inter in the dark theme (the mockup's version B).
- No light first frame is promised only for the built page: the pre-paint script in `index.html` sets `data-theme`
  before the render-blocking stylesheet. Under `npm run dev` Vite adds the CSS from JavaScript, so the first frame is
  white. Loading `tokens.css` with a `<link>`, or setting `color-scheme` from the pre-paint script, was rejected to
  keep dev as it is.
- The pre-paint script and `components/theme.tsx` repeat how the choice is read and resolved; each names the other.
- Buttons (`ui/Button.module.css`), bubble labels and the question card set `--font-ui` themselves: global
  `button { font: inherit }` would otherwise pass a chat's `--font-chat` to the actions inside it.
- Amendment 1 replaced the mockup's blues after Try it: primary buttons and your chat bubbles are `#4a4a4a` with white
  text, and links, the focus ring and the recommended outline are soft white `#d4d4d4`. Here the spec's words win over
  `docs/mockups/new-theme-5b3f0d/`, which still shows the blue.
- Rejected for the highlight: soft white or a muted navy, with blue links and focus; a lighter `#6e6e6e` everywhere;
  and `#4a4a4a` for selected states too. That gray stands only 1.6–1.9:1 from the panels beside it, so what's selected
  (a pressed button, the current lane step, a picked feed answer) gets its own pair, `--color-selected-bg` and
  `--color-selected-text`: the primary pair in light, soft white with `#1f1f1f` text in dark.
- `--decoration-link` underlines links and borderless buttons in dark only, so soft white links still read as links.
  Card tile and mini tile titles stay without an underline, since the whole tile is the click target.
- The outline on a lane step you're looking back at takes `--color-lane-current`: the same near-black as before in
  light, soft white in dark, where a gray outline would hardly show.
- `--color-accent` keeps its light value in dark: white on it is 5.18:1. `--color-switch-thumb` stays white too, and so
  does `--color-primary-text`, so the For you count keeps white on the accent.
- Other open tabs follow a theme change at once through the `storage` event, while the board's layout and Compact
  still wait for a reload.
- The tests run in jsdom, which has no `matchMedia`: the provider renders without it, and Match system is then light.
  Following macOS and the pre-paint script are tested with a faked `matchMedia`.
- Verified on a scratch hive serving the built page, in Dark: Board by lane, Compact and by project, For you with its
  In progress column, a card in every lane with a question and the reply box, Sessions, Tokens, Usage, Projects, Role
  prompts, Settings, New idea and a project chat. No light surface was found, and no component's CSS needed a token
  swap. Not covered: the real macOS Appearance toggle (media emulation stood in for it); OS-drawn select popups and
  scrollbar thumbs; the dev server's first frame; the ◆ versions and ■ stopped badges as the board would show them,
  since no card state renders them yet (their tones were checked on a Badge instead); and a pixel diff against the
  mockup.
- Amendment 1 was checked on the same kind of scratch hive, by computed styles in Dark and Light. In Dark, primary
  buttons and your bubbles are rgb(74, 74, 74) with white. Pressed buttons, the current lane step, a question's picked
  option and a feed's picked answer are rgb(212, 212, 212) with rgb(31, 31, 31). Links and borderless buttons are soft
  white and underlined, while tile titles aren't, and the focus ring and both outlines are soft white. In Light every
  one of them computes as before. A scan for bluish colors on Board, For you, Card, Sessions, Tokens and Settings found
  only the working tint: the ▶ badges, the running lines, and the open and sent spec issue badges in Build's panel.
  Not covered: a drafting idea and the drag-over lane cell, which need a chat draft and a drag, and the Usage,
  Projects, Role prompts and project chat pages after the amendment.
- `.gitignore` now lists `.hive-data/`, the scratch database the hive's Try it start command gives this worktree's app.
  A Build checkpoint (`git add -A`) had committed it, which would have landed a binary SQLite file on main and left
  the worktree dirty after every Try it run, so Land on main would refuse.
- Browser-drawn controls take their accent from `--color-control-accent` through `accent-color` on `:root`. A ticked
  checkbox in the Projects filter was blue in Dark: Chromium's own accent under `color-scheme: dark`, and Safari's
  from macOS. In dark the token is the selected soft white, so a ticked box reads as selected. In light it's `auto`, so
  Light keeps the browser's accent as before. Text selection is left to the system highlight, since that's the
  person's own macOS setting; a `::selection` rule was rejected for that reason.
- Merged with main's notification sounds and texts (`2026-11-30-notification-sounds-and-texts`). The Sound picker's
  picked tile borders with `--color-selected-bg` instead of `--color-primary-bg`: the same near-black in light, and
  soft white in dark, where the gray primary border hardly stood apart from the other tiles'.
