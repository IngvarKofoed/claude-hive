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
| Try it | Your call: Try it's notes and your feedback box | Try it: the app and the test guide; then Check, Build, Plan |
| Ship | Landing | Ship: what Land on main will do; then Check, Build, Plan |
| Done | The exception: the landed commit | The spec, Check, Build, Plan |

A look-back at a finished lane follows the same table, with no lane bar and nothing to press.

**Where lane actions show:**

- **The lane bar,** at the top of the right column (`components/LaneBar.tsx`), shows every action on offer, Stop
  included. It sticks while its column scrolls, and isn't drawn when it has nothing to show. In Spec it shows only Stop
  and Retry until the spec is written.
- **Next to Send** in Refine, Mockup and Spec, and **next to Send back** in Try it: the same list, but Stop, which
  sits beside Send. Each lane view calls `laneActionsFor` once and gives that list to every place.
- **Under a chat with no reply box** (Plan, Build, Check, Ship): Stop, beside the turn it stops.
- **An error line** keeps its own buttons.
- **Not lane actions,** so they stay with what they act on: Save, Keep it after all, the app's own buttons, Edit.

- **The bar holds buttons, Spec's review state and the reason, never a prompt.** One reason line, from
  `greyedReason`, shows under the bar and under the Send row: why the main action is greyed, or nothing.
- **Each place presses on its own** (`useLaneActionPress`): its own error line, and all its buttons wait while its call
  runs. The bar's buttons are compact; next to Send they are full size.
