# Claude Hive — Design principles

This doc says how the page looks and behaves on every screen. New page-wide UI rules go here. Code that breaks one is a mismatch: point it out and ask which is right, as with `CONCEPT.md` and `ARCHITECTURE.md`.

## Look

The look comes from the mockup in `docs/mockups/`. The CSS is built so that the whole app can be restyled later without touching any component:

- **Design tokens are the only place a raw value lives.** Colors, fonts, font sizes, spacing, radii and shadows are CSS custom properties in one file, `packages/frontend/src/styles/tokens.css`. The starting values are listed in `docs/mockups/README.md`.
- **Tokens are named by role, not by look:** `--color-needs-you-bg`, not `--orange-100`. Restyling changes the values and never the names.
  - **The one exception is the project palette,** named by hue (`--color-project-blue` … `--color-project-slate`), since the Projects page names each color to you. A restyle still changes only the values: the shade changes, and blue stays blue.
  - **`[data-project-color="<key>"]` maps a project's key to its token** as `--project-color`, in `global.css`. A component sets the attribute on its root and styles with `var(--project-color)`.
- **Components are styled with CSS Modules:** one `.module.css` next to each component, using only `var(--…)` tokens. No hex codes, pixel font sizes or font names appear outside `tokens.css`.
- **No inline styles,** and no style objects in TSX. A state that changes the look (picked, needs you, stopped) is a class or a `data-` attribute that the CSS selects on.
- **Shared building blocks live in `components/ui/`:** button, badge, panel, chip, chat bubble, text box. Pages are built from them.
- **A second theme,** such as dark mode, would be a second set of token values under `[data-theme="dark"]`. Nothing else would change.

## Keys

- **Every multi-line text box is a `TextBox`** (`components/ui/TextBox.tsx`), never a bare `<textarea>`. A frontend test fails on a `<textarea` anywhere else.
- **Enter, and Cmd+Enter / Ctrl+Enter, press the box's button.** Shift+Enter makes a new line. Shift is the only modifier that does: Alt+Enter sends too.
- **While the box's button is greyed out, Enter does nothing:** no send and no new line.
- **While an input method (IME) is picking a word,** Enter only picks the word.
- **One-line fields keep the browser's own Enter.**
