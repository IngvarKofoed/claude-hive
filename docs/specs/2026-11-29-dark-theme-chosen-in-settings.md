# Dark theme, chosen in Settings

The hive gets a dark theme in VS Code's neutral gray, and Settings gets a Theme choice of Light, Dark and Match system.
A theme is only a set of token values: `tokens.css` keeps today's values as the light set and adds a dark set under
`:root[data-theme="dark"]`, and a small theme module puts the resolved `light` or `dark` on `<html>`. The choice is
kept in this browser's `localStorage`, read by a script in `index.html` before the first paint so the built page never
flashes the light theme. Inter and JetBrains Mono are bundled with the page, so both themes look as the mockup does with no network.
The look is the approved mockup in `docs/mockups/new-theme-5b3f0d/`: `card.html`, `board.html`, `settings.html`, and
`palette.html` for light beside dark, except its blues, which Amendment 1 replaces with gray and soft white.

## Outcome

**What you get:**

- ☰ → Settings has a Theme panel with Light, Dark and Match system. Picking one restyles the page at once. Match
  system follows macOS appearance live, and it's what a browser that never chose gets.
- A charcoal dark theme with soft white text and neutral gray highlights on every page: Board in both layouts, For you, Card,
  Sessions, Tokens, Usage, Projects, Role prompts, Settings and project chats.
- In the dark theme, every chat (card chats, project chats, Sessions transcripts, the reply box and a question's text)
  is written in JetBrains Mono. The light theme keeps them in Inter.
- Inter and JetBrains Mono ship with the hive. On a Mac without Inter installed, the light theme now shows Inter where
  it fell back to the system font before.

**How to verify:**

- On Settings, press Dark, then Light, then Dark again: the whole page changes each time, with no reload, and the
  pressed button follows.
- With Dark on, open each page listed above: nothing stays light, every status badge a card shows (● ▶ ✓), project
  color and usage meter state can be told apart, and text, scrollbars and form fields are dark too. No card shows
  ◆ versions or ■ stopped yet, so those two tones are checked on a badge set to each.
- With Dark on, primary buttons and your chat bubbles are mid gray with white text. A pressed button, the card page's
  current lane step and the picked answer in a Sessions feed question are soft white with dark text, and the picked
  sound in Settings has a soft white border, so what's selected stands out from its neighbours. Links and borderless
  buttons are soft white and underlined, and the focus ring and a question's recommended option are soft white. Blue
  shows only in the working tint, wherever the page uses it (for example the ▶ badge, running lines on Sessions and
  Tokens, a drafting idea, a lane cell while you drag a card over it, Build's "Waiting for the spec keeper" and "Sent
  to the developer" issue badges, and the sound tile that's playing in Settings), and on the blue project color. A ticked
  box in the header's Projects filter is soft white. Selected text keeps macOS's own highlight color.
- Pick Match system, then switch macOS between Light and Dark in System Settings › Appearance: the open page follows
  within a second. Clear the site's data and reload: the page opens in macOS's appearance.
- On the built hive (`npm start`), pick Dark and reload, or open the hive in a new tab: the page opens dark with no
  light frame first. Under the dev server a white first frame is expected.
- On a card page in Dark, the chat's messages and the reply box are in JetBrains Mono, while the brief, the spec and
  the buttons stay in Inter. The browser's Network tab shows both fonts served by the hive itself.

## Key decisions

- **A theme is token values on `<html>`** (extends). Today's `:root` blocks stay the light set. A dark block at the end
  of `tokens.css`, `:root[data-theme="dark"]`, redefines only names the light set already has. `<html>` always carries
  the resolved `data-theme="light"` or `"dark"`: "Match system" never reaches CSS. This builds the second theme
  DESIGN-PRINCIPLES' Look section already plans, and no component gets dark styles of its own.
- **The dark values are the mockup's, except its blues** (extends). The dark block is copied from the mockup's
  `tokens.css`, value for value, except the blues you turned down in Try it (Amendment 1). Primary buttons and your
  chat bubbles are a neutral gray, `#4a4a4a` with white text (8.86:1). What's selected (a pressed button, the current
  lane step, a picked option, the picked sound) is soft white with dark text, since the gray stands only 1.6–1.9:1 apart from the
  panels around it. Links, the focus ring and the recommended outline are soft white.
  Where the two differ, these words win over the mockup. Every text pair passes 4.5:1 on its own background, the
  lowest being subtle text on a muted surface (4.67).
- **Seven new role tokens** (new). `--font-chat` is what a chat is written in: `var(--font-ui)` in light,
  `var(--font-mono)` in dark (version A on the mockup's Card page, which you picked over B, Inter).
  `--color-recommended` outlines a question's recommended option: `var(--color-primary-bg)`
  in light, as today, and `#d4d4d4` in dark, where the gray primary on the needs-you background would hardly show.
  `--color-scheme` is `light` or `dark`, and `global.css` sets `color-scheme: var(--color-scheme)` on `:root` so native
  scrollbars, inputs and checkboxes follow. This keeps `tokens.css` to custom properties alone. `--decoration-link`
  is `none` in light and `underline` in dark, so a link in soft white still reads as a link. `--color-selected-bg`
  and `--color-selected-text` fill what's selected: the primary pair in light, so it looks as today, and `#d4d4d4`
  with `#1f1f1f` text in dark (11.12:1), which stands 9.55:1 apart from the muted surface beside a current lane step.
  `--color-control-accent` tints controls the browser draws itself, such as the Projects filter's checkboxes:
  `global.css` sets `accent-color` from it on `:root`. It's `auto` in light, the browser's own as today, and
  `var(--color-selected-bg)` in dark, where the browser's accent would be blue. Text selection keeps the system's
  highlight color, with no `::selection` rule, since that's your own macOS setting.
- **The choice lives in this browser** (reuses). `localStorage` key `hive.theme`, `light`, `dark` or `system`, read and
  written in try/catch like the Board's `hive.boardLayout`. Missing, unknown or unreadable means `system`. It isn't
  sent to the hive.
- **A pre-paint script in `index.html`** (new). An inline, non-module script at the top of `<head>` reads `hive.theme`,
  resolves `system` with `matchMedia("(prefers-color-scheme: dark)")`, and sets `data-theme` on `<html>` before the
  stylesheet loads. The built page's stylesheet blocks rendering, so the first paint is already in the right theme.
  Under `npm run dev`, Vite adds the CSS from JavaScript, so the first frame is white before the theme lands: that's
  accepted, and the promise is for the built page. It repeats a few lines of the theme module's logic, since it must run before any module loads, and a comment on each
  side names the other.
- **`ThemeProvider` owns the theme while the page runs** (reuses). It sits in `main.tsx` beside the other providers,
  in a new `components/theme.tsx`. It holds the choice, writes `data-theme` on every change, follows the
  `prefers-color-scheme` media query while the choice is `system`, and follows `storage` events for `hive.theme`, so
  other open tabs change too.
- **Fonts bundled through Fontsource** (new dependency). `@fontsource/inter` and `@fontsource/jetbrains-mono`,
  imported in `main.tsx`. Both families get weights 400, 500, 600 and 700 plus 400 italic, since in Dark the
  italic thinking entries and chat emphasis are set in JetBrains Mono. Their family names are the ones
  `--font-ui` and `--font-mono` already name, so no token changes. This was settled in Mockup ("Bundle both").
- **The rules test guards the theme** (extends). `styles/rules.test.ts` also fails when the dark block defines a name
  the light set lacks, and when any CSS file but `tokens.css` mentions `data-theme`.

## Goals

- A dark theme for someone who keeps the hive beside a dark editor or terminal all day.
- Switching it costs one click and never a reload, and the built page never flashes the wrong theme.
- Prove the token setup: the second theme changes values only.

## Non-goals

- Other dark variants, custom themes or color pickers.
- Monospace outside the chats in the dark theme.
- The designer's mockup pages, which are sandboxed HTML with their own look.
- Layout, spacing or size changes.
- Sharing the choice across browsers through the hive.
- The look of macOS notifications.

## Design

### Tokens

`tokens.css` gains two things:

- in its first `:root` block, the seven new tokens with their light values (`--font-chat`, `--color-recommended`,
  `--color-scheme: light`, `--decoration-link: none`, `--color-selected-bg: var(--color-primary-bg)`,
  `--color-selected-text: var(--color-primary-text)`, `--color-control-accent: auto`);
- after its last `:root` block, a `:root[data-theme="dark"]` block holding the mockup's dark set: surfaces, text, links, primary and focus,
  the five status pairs, the tile shadows, the lane strip, the eight project colors, the usage meter, the switch and
  the warning mark, `--font-chat: var(--font-mono)` and `--color-scheme: dark`. The mockup-only
  `[data-chat-font="inter"]` rule is left out. `--color-accent` keeps its light value: white on it is 5.18:1.
  Amendment 1's values replace the mockup's blues: `--color-primary-bg: #4a4a4a`, `--color-link: #d4d4d4`,
  `--color-link-hover: #ffffff`, `--color-focus` and `--color-recommended` both `#d4d4d4`, and
  `--decoration-link: underline`, with `--color-selected-bg: #d4d4d4`, `--color-selected-text: #1f1f1f` and
  `--color-control-accent: var(--color-selected-bg)`.
  `--color-primary-text` stays `#ffffff`, so the For you count keeps white text on
  the accent.

Blue stays only in the ▶ working tint, which running lines on Sessions and Tokens, a drafting idea, a lane cell you
can drop a card on, Build's open and sent issue badges and the Settings sound tile that's playing share with the badge,
and in the blue project color. Any other use of the working tint is blue too.
Browser-drawn controls take `--color-control-accent`, and text selection keeps macOS's highlight color.

The selector's extra `:root` keeps the dark block ahead of any `:root` block added below it later, whatever the order.

### Components

Only which token a few rules use changes, never how they look in light:

- `--font-chat` on the chat's text: `ChatLog.module.css` (`.log`, used by card chats and project chats), the reply box
  in `Chat.module.css` and `ProjectChatPane.module.css`, and in `PendingCard.module.css` the question's text, its
  option descriptions, the free-text field and the Chat about this box. On the Sessions page, the feed's message,
  text and thinking entries. Bubble labels ("Spec writer", "You"), buttons and the legend's chrome stay on
  `--font-ui`. Inline code and tool calls stay on `--font-mono`.
- `--color-recommended` replaces `--color-primary-bg` in `PendingCard.module.css`'s `.recommended`.
- `text-decoration-line: var(--decoration-link)` on every rule that colors text with `--color-link` and has no
  underline today: the For you entry's title and app links, the Sessions and Tokens back links, the Tokens page's
  session names, the Sessions feed's toggles and Show more buttons, and the ghost `Button`. Links that already
  underline keep the browser's underline. Card tile and mini tile titles stay without one: the whole tile is the
  click target.
- `--color-lane-current` replaces `--color-primary-bg` on the outline of the lane strip step you're looking back at
  (`LaneSteps.module.css`, `[data-viewing]`): the same near-black in light, soft white in dark, where the gray
  outline would hardly show.
- `--color-selected-bg` and `--color-selected-text` replace the primary pair on what's selected: the `Button`'s
  `[aria-pressed="true"]` (the Theme, By lane / By project and Compact buttons, and a question's picked option), the
  lane strip's current step (`LaneSteps.module.css`, `[data-status="current"]`) and a Sessions feed question's picked
  answer (`FeedEntryTool.module.css`, `.askOption[data-picked]`). The Settings Sound picker's picked tile, which came
  from main, takes `--color-selected-bg` for its border (`settings/SoundPicker.module.css`, `.tile[data-picked]`).
  Primary buttons, chat bubbles and For you's Open link keep the primary pair.

### The theme module

`components/theme.tsx` exports `THEME_KEY = "hive.theme"`, the `ThemeChoice` type, `readTheme()`, `storeTheme()`,
`resolveTheme(choice, systemDark)`, `ThemeProvider` and `useTheme()`, which gives `{ choice, resolved, systemDark,
setChoice }`. `matchMedia` is reached through a guard, since jsdom has none and the tests render without it.
`setChoice` stores the choice and writes `document.documentElement.dataset.theme` in the same call, so the page
changes in the click's frame.

### Settings

The Theme panel comes first on the page, outside the notification settings' loading and error states, since it needs
nothing from the server. It's a group of three `Button`s with `aria-pressed` (`role="group"`, `aria-label="Theme"`),
the pattern of the Board's By lane / By project. Under it, one note:

- for Light or Dark: "Kept in this browser, like the board's layout."
- for Match system: "Follows macOS, and switches when macOS does. macOS is dark now." (or "light"), live.

The page's subtitle becomes "How the hive looks, and notifications when a card needs you." The ☰ menu's Settings note
becomes "Theme and notifications".

### Docs

DESIGN-PRINCIPLES' Look section replaces its "would be" bullet with the built theme's styling rules: the dark block,
the seven tokens and what the rules test guards. ARCHITECTURE's Frontend section describes how it runs (`hive.theme`,
`ThemeProvider`, the pre-paint script, the bundled fonts), and its Tech Stack row names Fontsource.
CONCEPT's Settings bullet under The Page names the Theme choice.

## Open questions

- **Q:** Should other open tabs follow a theme change at once? **Default:** yes, through the `storage` event, while the
  Board's layout and Compact stay per tab until a reload.

## Alternatives considered

- **Match system in CSS alone,** with `@media (prefers-color-scheme: dark)` around `[data-theme="system"]`. It needs
  the whole dark set written twice. Rejected for one dark block and a resolved attribute.
- **The choice in the hive's Settings table,** beside the notification switches. The page can't read it before the
  first paint without a blocking request, and the brief keeps it per browser.
- **Google Fonts,** as the mockup loads them. The page is local-only and must work with no network. Rejected in
  Mockup.
- **Variable fonts (`@fontsource-variable/*`).** Fewer files, but the family becomes "Inter Variable", so the font
  tokens would change for no visible gain.
- **No flash under the dev server too,** by loading `tokens.css` and `global.css` with `<link>` in `index.html`, or by
  setting `color-scheme` inline from the pre-paint script. You chose to accept the white first frame in dev.
- **Chats in Inter in the dark theme** (version B in the mockup). You picked A, JetBrains Mono.
- **Soft white or a muted navy for the highlight, and blue links and focus ring** (Amendment 1). You picked a neutral
  gray, with no blue outside the working tint and the project colors.
- **A lighter gray (#6e6e6e) for every highlight, or #4a4a4a for selected states too with a check that they show**
  (Amendment 1's review). You picked soft white for what's selected.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk, in sequence.** The lead builds the theme on one thread: `tokens.css`,
  `global.css`, `index.html`, `components/theme.tsx`, `main.tsx` with the fonts, Settings and the ☰ note, the
  `--font-chat` and `--color-recommended` swaps, the rules test and the docs.
- Then one subagent audits every page in Outcome in Dark on a scratch hive with Playwright, against the mockup. It
  fixes what stays light or misreads by changing which token a component's CSS uses, never by adding dark-only CSS,
  and it keeps its screenshots out of the lead's context.
- **Opus 5.5 lead, Sonnet 5.5 for the audit.** The audit has settled values and a clear check.
- **Amendment 1: the lead alone.** A few token values and a handful of one-line rule swaps, then a look at each page
  in Dark. No chunk is worth a subagent.

## Amendments

- 2026-11-30: Design › Docs and the first Key decision now name DESIGN-PRINCIPLES' Look section for the "would be" theme bullet and the styling rules, with ARCHITECTURE's Frontend section for how the theme runs. Main moved those rules into DESIGN-PRINCIPLES after the spec was written.
- 2026-11-30: The second How-to-verify bullet checks the badges a card shows (● ▶ ✓), and ◆ versions and ■ stopped on a badge set to each tone. No card state shows those two yet, so the check couldn't be done as written.
- 2026-11-30: Amendment 1 replaces the dark theme's blues. The highlight on primary and pressed buttons, the current lane step and your chat bubbles is a neutral gray (#4a4a4a, white text). Links, the focus ring and the recommended outline are soft white, and a new --decoration-link token underlines links in dark. The looked-back lane step's outline takes --color-lane-current. You disliked the blue highlight in Try it, and picked gray with no blue outside the working tint and the project colors.
- 2026-11-30: In Amendment 1, what's selected in dark (a pressed button, the current lane step, a picked feed answer) is soft white with dark text, through two new tokens, --color-selected-bg and --color-selected-text, while primary buttons and chat bubbles stay #4a4a4a. The gray stood only 1.6–1.9:1 apart from its neighbours, so a selection was hard to see.
- 2026-11-30: The "blue only in the working tint" check and the Tokens sentence now name Build's "Waiting for the spec keeper" and "Sent to the developer" issue badges among its uses. They're in the working tint, and a tester reading the old list would have failed them.
- 2026-11-30: A seventh role token, --color-control-accent, sets accent-color on :root: auto in light, the selected soft white in dark, so the Projects filter's ticked boxes show no blue. Text selection keeps macOS's highlight color. You chose Change the code on the native-accent issue, and the spec now describes the token that fix built.
- 2026-11-30: The Settings Sound picker, merged in from main, is covered: its picked tile's border takes --color-selected-bg (soft white in dark, as before in light), and its playing tile keeps the working tint, now among the check's examples of where blue shows. The list of working-tint places is now examples, so a later use of that tint doesn't fail the check. The picker arrived after the last amendment, and the build applied the spec's own rule for selected states.
