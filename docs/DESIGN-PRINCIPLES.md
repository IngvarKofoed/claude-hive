# Claude Hive — Design principles

This doc says how the page looks and behaves on every screen. New page-wide UI rules go here. Code that breaks one is a mismatch: point it out and ask which is right, as with `CONCEPT.md` and `ARCHITECTURE.md`.

## Look

The look comes from the mockup in `docs/mockups/`. The CSS is built so that the whole app can be restyled later without touching any component:

- **Design tokens are the only place a raw value lives.** Colors, fonts, font sizes, spacing, radii and shadows are CSS custom properties in one file, `packages/frontend/src/styles/tokens.css`. The starting values are listed in `docs/mockups/README.md`.
- **Tokens are named by role, not by look:** `--color-needs-you-bg`, not `--orange-100`. Restyling changes the values and never the names.
  - **The one exception is the project palette,** named by hue (`--color-project-blue` … `--color-project-slate`), since the Projects page names each color to you. A restyle still changes only the values: the shade changes, and blue stays blue.
  - **`[data-project-color="<key>"]` maps a project's key to its token** as `--project-color`, in `global.css`. A component sets the attribute on its root and styles with `var(--project-color)`.
- **Markdown takes its colors from where it sits:** its fill, border, quote text and link colors come from `--md-fill`, `--md-border`, `--md-quote-text` and `--md-link`, which the container sets, as your own bubble does with the `--color-on-primary-*` tokens. Left unset, they fall back to the usual tokens. `Markdown.module.css` never names another component's class.
- **Components are styled with CSS Modules:** one `.module.css` next to each component, using only `var(--…)` tokens. No hex codes, pixel font sizes or font names appear outside `tokens.css`.
- **No inline styles,** and no style objects in TSX. A state that changes the look (picked, needs you, stopped) is a class or a `data-` attribute that the CSS selects on. The one exception is a measured length (below), set with `style.setProperty`, never a `style` prop.
- **The hive's icon files keep fixed colors:** `packages/frontend/public/favicon.svg` holds its colors as raw values, since a tab strip doesn't know the theme. A notification's icon is `public/app-icon-192.png`, which `sw.js` sets on every notification. So do the home-screen icon, `public/app-icon.svg` (the favicon's tile with square corners, which iOS rounds itself) and its renders `apple-touch-icon.png`, `apple-touch-icon-120.png`, `app-icon-192.png` and `app-icon-512.png`, and `public/manifest.webmanifest`'s one color, `background_color` (the tile's orange). `index.html`'s pre-paint script holds the light and dark `--color-surface` as hex and sets `<meta name="theme-color">` to the resolved theme's before anything paints, and `pwa.test.ts` pins both values to `tokens.css`. Once the page runs, `components/theme.tsx` rewrites the meta from `--color-surface` whenever the resolved theme changes, or from `--color-page` while Home's header is clear on the phone. The header's mark, `components/HiveMark.tsx`, takes its colors from the `--color-logo` tokens like any component.
- **A project's mark is `ProjectMark`** (`components/ui/ProjectMark.tsx`): its Lucide icon in the project's color, or its dot when it has none. It's never drawn by hand, and only it imports `ProjectDot`, which `styles/rules.test.ts` checks.
- **Shared building blocks live in `components/ui/`:** button, badge, panel, chip, chat bubble, text box, text field. Pages are built from them.
- **A canvas reads its colors and sizes from tokens,** with `getComputedStyle` on its host element, and reads them again when `useTheme().resolved` changes, so the theme rule below holds for a canvas too. Its CSS size comes from its module; code sets only its backing size, from its CSS size. Home's backdrop, the comb (`components/Comb.tsx`), is the first: faint, masked and window-sized, it draws at 1 pixel per CSS pixel.
- **A length CSS can't know may be set by code,** as one custom property, with `style.setProperty` from an effect, never a `style` prop: a measured size that CSS needs to offset by. The card's band is the first: `pages/CardFrame.tsx` measures it with a `ResizeObserver` and sets `--card-band-height` on the frame's root, and History's visit list, Sessions' list and Tokens' round anchors stick or scroll below it with `calc(var(--card-band-height, 0px) + …)`. `Header` measures itself the same way and sets `--header-height` on `<html>`, for the phone's comb offset and scroll padding. A dragged element's place and a slide's offset are the same kind of length: Home's In progress column sets the lifted copy's `--lifted-top`, `--lifted-left` and `--lifted-width`, and each moving project's `--slide-from` (`components/useProjectReorder.ts`); Settings → Hives sets the dragged row's `--drag-y` and the others' `--slide-from` (`components/settings/useBackendReorder.ts`). The `/hive:read` card list's panel gets `--card-list-room` and `--card-list-shift` from a layout effect in `components/ui/CardPicks.tsx`, so above 40rem it grows past its box and stays inside the window. Colors, fonts and spacing stay tokens.
- **A backdrop takes no clicks itself:** it has no pointer events, so everything above it works as before, and the page hands it only the clicks that land on bare background, outside links, controls, headings and Home's entries and not ending a text selection.
- **A mask's `transparent` and `black` stops need no token:** a mask reads only alpha, so they aren't colors you see.
- **Motion follows macOS Reduce motion,** read live through `useReducedMotion()` (`components/animation.ts`). Anything that moves has a still form for it, and it isn't only slowed down: Home's comb becomes one still picture that ignores clicks. The second thing that moves is the activity line (`components/ActivityLine.tsx`): its still form is the logo standing at full strength and the words in plain grey. The third is a project moved on Home: the other headings slide out of the way and a dropped heading settles over `--reorder-slide`, and under Reduce motion the projects jump to their places while the lifted copy still follows the pointer. Settings → Hives' rows move the same way (`components/settings/useBackendReorder.ts`): the dragged row follows the pointer while the others slide, and under Reduce motion they jump. A CSS animation follows the hook through a `data-` attribute (`data-still`), never an `@media` query, so the hook stays the one place that decides.
- **The dark theme is a second set of token values,** in a `:root[data-theme="dark"]` block at the end of `tokens.css`. It redefines only names the light `:root` blocks already have, and no other stylesheet mentions `data-theme`: a component never gets dark styles of its own. A rule that must look different in dark uses a role token whose two values differ:
  - **`--font-chat`** is what a chat is written in: chat messages, the reply box and a question's text. The UI font in light, JetBrains Mono in dark. Bubble labels, buttons and a question card's chrome stay on `--font-ui`; inline code and tool calls on `--font-mono`.
  - **`--color-scheme`** is `light` or `dark`; `global.css` sets `color-scheme` from it, so native scrollbars, inputs and checkboxes follow.
  - **`--decoration-link`** is `none` in light and `underline` in dark, on every link and borderless button that colors its text with `--color-link` and has no underline of its own, since a soft white link would otherwise read as text. Card tile and mini tile titles go without: the whole tile is the click target.
  - **`--color-selected-bg` and `--color-selected-text`** fill what's selected: a pressed button, the current lane step, a picked answer in a Sessions feed, the picked sound in Settings. They're the primary pair in light, and soft white with dark text in dark, where the gray primary stands too close to the panels around it. Primary buttons, chat bubbles and Home's Open link keep the primary pair.
  - **`--color-control-accent`** is the accent of controls the browser draws itself, such as the Projects filter's checkboxes: `global.css` sets `accent-color` from it. It's `auto` in light, the browser's own, and the selected soft white in dark, where the browser's accent would be blue. Text selection keeps the system's highlight color, which is your own macOS setting.
  - **`styles/rules.test.ts` guards it:** it fails on a dark name the light set lacks, and on `data-theme` in any stylesheet but `tokens.css`.

## Keys

- **Every multi-line text box is a `TextBox`** (`components/ui/TextBox.tsx`), never a bare `<textarea>`. A frontend test fails on a `<textarea` anywhere else.
- **Every one-line text field is a `TextField`** (`components/ui/TextField.tsx`), never a bare `<input>`; checkboxes and radios stay native. A frontend test fails on a bare one.
- **Password managers stay off every text field:** `TextBox` and `TextField` carry LastPass's, 1Password's, Bitwarden's and Dashlane's ignore attributes, from `NO_PASSWORD_MANAGERS` (`components/ui/noPasswordManagers.ts`).
- **Enter, and Cmd+Enter / Ctrl+Enter, press the box's button.** Shift+Enter makes a new line. Shift is the only modifier that does: Alt+Enter sends too. On touch (`useTouch()`, see Phone) Enter makes a new line and only the button sends.
- **While the box's button is greyed out, Enter does nothing:** no send and no new line.
- **While an input method (IME) is picking a word,** Enter only picks the word.
- **One-line fields keep the browser's own Enter.**
- **Every box where you write to the hive takes images and files** (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, docs/specs/2026-12-27-attach-files-that-aren-t-images.md):
  Cmd+V and a drop from Finder go through `useImageTray()` (`components/useImageTray.ts`), and the images wait in
  `ImageTray`'s thumbnails above the box, each with ✕, until you send. Paste adds the clipboard's images unless it also
  holds both plain text and HTML, as a spreadsheet's copy does; then the text pastes as usual. A drag over the box rings
  it, dashed, with "Drop to add the image". Send is enabled with words, images or both, and greyed with "Wait for the
  images to finish." while one uploads. On touch, `PhotoButton` picks from Photos. Sent images show through
  `YourWords` wherever your words show, and open in `ui/ImageViewer`, which takes Esc first like any dialog.
  Any other file waits as a chip (icon, name, size) after the thumbnails, with the same ✕. A file over 30 MB, an eleventh
  file in one box or a dropped folder is refused with a line saying so; Send greys with "Wait for the attachments to
  finish." while one uploads. On touch, the photo button ("Add a photo or file") also picks files.
- **A chat's reply box takes the cursor when you arrive,** or when Esc puts your message back in it (below): you open
  a project chat or a card whose lane has a reply box, you pick a chat, or the card moves to a new lane while you're
  on its page. It doesn't while a question waits, when the box is greyed out, when you're typing in another field, or
  on any live update afterwards, and never on touch, where it would throw up the keyboard. A chat screen gets this from
  `useFocusOnArrival` (`components/focusOnArrival.ts`).
- **Esc stops a chat's reply,** as Stop does, on a card in Refine, Mockup or Spec and in a project chat, while Stop
  is shown. It doesn't stop anything while you're typing in another field, on a card whose reply box is greyed out,
  or on a card that waits for Claude's API. It works on the hive's page only, not in the mockup's own tab. If the
  reply was answering the message you last sent from the reply box, and the box is empty, that message comes back
  into it, with the cursor at its end. A chat screen gets this from `useEscToStop` (`components/escToStop.ts`).
- **Whatever closes on Esc takes it first.** While it's open, its root carries `data-takes-escape`, and Esc stops
  nothing. Menus, confirm rows, New idea, Delete questions and every dialog do this.
- **A box's @ list takes its keys first** (`TextBox`'s `files`): while it's open, Enter and Tab pick, ↑ and ↓ move;
  while it's still looking, they do nothing, so Enter never sends then; Esc closes the list before anything else, its
  wrapper carrying `data-takes-escape`. Shift+Enter is still a new line, and on touch Return still makes one.
- **A box's `/` list takes its keys first** (`TextBox`'s `commands`), as the @ list does. It follows the `/` word the
  cursor is in, which starts the text or follows whitespace and whose query is only name characters (letters, digits,
  `-`, `_`, `.`, `:`), and the @ list ignores an @ inside it, so at most one is open. Partway through the text it
  highlights nothing until ↑ or ↓, so Enter goes to the box (Send, Add, Save), Tab picks the best match, and hover never
  starts a highlight. At the start of the text, while it's still looking, Enter and Tab pick only a highlighted Hive
  entry and otherwise do nothing; Enter on a greyed entry does nothing; Esc closes it first.
- **The card list after `/hive:read` takes its keys after the `/` list and before the @ list** (`TextBox`'s
  `commands.cards`). It follows the word after any `/hive:read`, and leaves a word that starts with `/` or `@` to the
  other lists, so at most one list is open. While it's still looking, Enter and Tab do nothing; Enter and Tab pick, ↑
  and ↓ move, and Esc closes it first, for that word, so you can name the card in your own words.

## Card page

- **Left is where you talk:** the lane's chat, or in Try it your feedback box. **Right is what the lane is about,**
  under the lane bar. Each half is half the width, and below 60rem they stack.

| Lane | Left: where you talk | Right: what the lane is about, under the lane bar |
| --- | --- | --- |
| Ideas | The project chat the idea came from, if any | The idea, with Save |
| Refine | Product owner | The brief |
| Mockup | Designer | The mockup, then the brief |
| Spec | Spec writer | The spec |
| Plan | Planner | The plan |
| Build | Developer | What sent it back, Check's bugs, the checklist |
| Check | Reviewer | The Check round, the build |
| Try it | Your call: Try it's notes, the seeder's messages and your feedback box | Try it: the app, the test data and the test guide; then Check, Build, Plan |
| Ship | Landing | Ship: what Land on main will do; then Check, Build, Plan |
| Done | The exception: the landed commit | The spec, Check, Build, Plan |

A look-back at a finished lane follows the same table, with no lane bar and nothing to press.

**Where lane actions show:**

- **The lane bar,** at the top of the right column (`components/LaneBar.tsx`), shows every action on offer, Stop
  included. It sticks while its column scrolls, and isn't drawn when it has nothing to show. In Spec it shows only Stop
  and Retry, and Back to Refine and Back to Mockup, until the spec is written.
- **Next to Send** in Refine, Mockup and Spec, and **next to Send back** in Try it: the same list, but Stop, which
  sits beside Send. Each lane view calls `laneActionsFor` once and gives that list to every place.
- **Under a chat with no reply box** (Plan, Build, Check, Ship): Stop, beside the turn it stops. While a question there
  is `talking` (Chat about this pressed), a talk box with Send sits there too, and in the phone's dock.
- **An error line** keeps its own buttons.
- **Pause before the planner isn't a lane action** but shows wherever Sign off does: a line under the lane bar's buttons, a line under Send's buttons, a row in the phone's dock (folding with it), and in Home's Spec entry after Sign off.
- **Not lane actions,** so they stay with what they act on: Save, Keep it after all, the app's own buttons, Prepare test
  data again, Edit, and Park and Delete card, in the card's ☰. A plan that has to wait is the one exception: its line,
  lane bar, dock and Home entry offer Park first, as the main button until the card it names is on main, when Retry is.

- **The bar holds buttons, Spec's review state, its pause switch and the reason, never a prompt.** One reason line, from
  `greyedReason`, shows under the bar and under the Send row: why the main action is greyed, or nothing.
- **Each place presses on its own** (`useLaneActionPress`): its own error line, and all its buttons wait while its call
  runs. The bar's buttons are compact; next to Send they are full size.

## Phone

A phone held upright gets a layout of its own (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md); the
approved mockup, `docs/mockups/mobile-version-255764/`, is its visual reference. Above the breakpoint nothing changes.

- **The breakpoint is a width, written out:** `@media (max-width: 40rem)` in each module, like the `60rem` ones, and
  nothing else for the phone; `styles/phone.test.ts` checks every query under 60rem is written exactly so. A narrow Mac
  window gets the phone layout and keeps its keys.
- **Structure comes from two hooks** in `components/phone.ts`, read live through matchMedia like `useReducedMotion()`:
  `usePhone()` for the same width (tabs, sheets, the dock), and `useTouch()` for `(hover: none) and (pointer: coarse)`, an
  input check: Enter makes a new line, the reply box doesn't take the cursor on arrival, and nothing is shown only on
  hover. Text cut off with a `title` on a wide window wraps on the phone.
- **Menus and forms open as bottom sheets,** `components/ui/Sheet.tsx`: a `<dialog>` opened with `showModal()`, which
  brings the focus trap, Esc and an inert page. Open, it carries `data-takes-escape`; it slides up, and appears without
  sliding under Reduce motion (`data-still`); it pads its bottom by `--home-bar-inset`, and drops it while a text field
  in it has focus. A full-height sheet holds a form.
- **The dock,** `components/ui/Dock.tsx`, sits at the bottom of a card page and a project chat, in thumb reach: on a card
  it holds the lane's actions once, and while its text box has focus it folds to the box and Send (what carries
  `DOCK_FOLDS` hides). The card page puts it there through a portal into the frame's slot (`components/cardDock.tsx`),
  so it stays on both tabs. It pads its bottom by `--home-bar-inset`, the home bar's inset, at least `--home-bar-height`
  in the installed app (`global.css`), and drops it while its text box has focus, since the keyboard covers the home bar.
- **The visible screen is measured once, for every page:** `<VisibleScreen />` (`useVisibleScreen()` in
  `components/phone.ts`), mounted in `main.tsx`, writes `window.visualViewport.height` as `--viewport-height` and its
  `offsetTop` as `--viewport-top` on `<html>` with `style.setProperty`, again on the visual viewport's `resize` and
  `scroll`. Every sheet reads them, and so do the card's lane view and a project chat: in the 40rem block they're
  `position: fixed` at `--viewport-top` and `--viewport-height` tall, so they follow the keyboard's slide and the dock
  ends right on the keyboard on iOS, as a sheet's bottom edge ends on the visible screen's. The window has nothing to
  scroll on those two pages (docs/specs/2026-12-08-reply-box-stays-on-the-ios-keyboard.md). No page writes its own.
- **The status bar:** iOS draws it (`apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style` `default`,
  no `viewport-fit=cover`), in `theme-color`'s color, and the page starts under it. No page pads for it or draws behind
  it. A sheet's bottom edge is the visible screen's bottom edge (`top: calc(--viewport-top + --viewport-height)`, pulled
  up by its own height with `translate: 0 -100%`), and its top stays `--top-gap` below the edge of iOS's band, where the
  visible screen starts. A form sheet's fields scroll in their own box (`.fields`, `display: contents` above 40rem) above a button
  row that doesn't shrink, and once the visible screen settles the focused field is scrolled into view.
- **A text field in a shell's scrolling middle,** the card's lane view or a project chat's log, is scrolled into view
  as a sheet's is (`useRevealFocusedField` in `components/phone.ts`), and below the card's stuck tabs through `.main`'s
  `scroll-padding-top` (docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md).
- **Chat about this puts the cursor in the chat's reply box, or the talk box** under a Plan, Build or Check chat, the
  dock's on the phone; from Home, the card page opens and its box takes the cursor where focus on arrival allows.
- **The header is pinned at the top,** on every page, the shells included: sticky, `top: 0`, z-index 5 (above the
  pages' sticky layers, 3 at most, and below the popovers, 10), with a solid fill, since iOS 26 and later take the top's
  color from an element pinned to the top edge. On empty Home it's in `--color-page` with no line, and the comb's box
  starts at `--header-height`. `Header` measures that on `<html>`, and the root's `scroll-padding-top` keeps the
  window's scrolls clear of the header (docs/specs/2026-12-07-pin-the-iphone-header-to-the-top-as-cat.md).
- **Every control is at least `--target-min` (44px) tall,** and every text field is `--text-input-phone` (16px) on the
  phone, from `global.css`, since iOS zooms into a smaller one as it takes the cursor.
- **The header's machine load sits between the usage meter and Home** on the phone
  (docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md). To make room, the stacked meter and the readout are
  set at `--text-usage-phone`, with smaller `--usage-phone-bar-min` and `--usage-phone-bar-max`; Home, + and ☰ keep
  their size. The readout is the one exception to "nothing is shown only on hover": on the phone it's numbers only, and
  its reason for going grey and the machine's name are in its tooltip and spoken label alone.
- **The page's side margin is `--phone-gutter`.** The dock's and sheets' shadows and the scrim are tokens with dark
  values of their own.

